use crate::{
    contact::{self, ContactInput},
    error::{AppError, Body},
    http::AppState,
    profile::{self, Profile, ProfileInput},
};
use argon2::{
    Argon2,
    password_hash::{PasswordHasher, PasswordVerifier, phc::PasswordHash},
};
use axum::{
    Json,
    extract::{FromRequestParts, State},
    http::{HeaderMap, StatusCode, header, request::Parts},
};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use sqlx::{PgConnection, PgPool};
use std::{
    collections::HashMap,
    sync::{LazyLock, Mutex},
    time::{Duration, Instant},
};
use uuid::Uuid;

const SESSION_DAYS: i32 = 14;
const MCP_DAYS: i32 = 90;
const EVAL_DAYS: i32 = 30;

/// 256 random bits, readable as hex.
pub fn random_secret(prefix: &str) -> String {
    let bytes: [u8; 32] = rand::random();
    let hex: String = bytes.iter().map(|b| format!("{b:02x}")).collect();
    format!("{prefix}_{hex}")
}

pub fn hash_secret(secret: &str) -> Vec<u8> {
    Sha256::digest(secret.as_bytes()).to_vec()
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TokenKind {
    Session,
    Mcp,
}

/// The signed-in user. Identity comes only from the bearer token.
#[derive(Debug, Clone, Copy)]
pub struct AuthUser {
    pub id: Uuid,
    pub kind: TokenKind,
}

impl AuthUser {
    /// Tokens handed to outside AI clients must not change the profile or mint more tokens.
    pub fn require_session(self) -> Result<Self, AppError> {
        (self.kind == TokenKind::Session).then_some(self).ok_or(AppError::Unauthorized)
    }
}

fn bearer(headers: &HeaderMap) -> Option<&str> {
    let (scheme, token) = headers.get(header::AUTHORIZATION)?.to_str().ok()?.split_once(' ')?;
    scheme.eq_ignore_ascii_case("bearer").then(|| token.trim())
}

pub async fn authenticate(pool: &PgPool, headers: &HeaderMap) -> Result<AuthUser, AppError> {
    let token = bearer(headers).ok_or(AppError::Unauthorized)?;
    let row: Option<(Uuid, String)> = sqlx::query_as(
        "SELECT user_id, kind FROM tokens WHERE token_hash = $1 AND expires_at > now()",
    )
    .bind(hash_secret(token))
    .fetch_optional(pool)
    .await?;
    let (id, kind) = row.ok_or(AppError::Unauthorized)?;
    let kind = if kind == "session" { TokenKind::Session } else { TokenKind::Mcp };
    Ok(AuthUser { id, kind })
}

impl FromRequestParts<AppState> for AuthUser {
    type Rejection = AppError;

    async fn from_request_parts(parts: &mut Parts, state: &AppState) -> Result<Self, AppError> {
        authenticate(&state.pool, &parts.headers).await
    }
}

async fn issue_token(
    conn: &mut PgConnection,
    user_id: Uuid,
    kind: TokenKind,
    days: i32,
) -> Result<String, AppError> {
    let (label, prefix) = match kind {
        TokenKind::Session => ("session", "tws"),
        TokenKind::Mcp => ("mcp", "twm"),
    };
    let token = random_secret(prefix);
    sqlx::query(
        "INSERT INTO tokens (token_hash, user_id, kind, expires_at)
         VALUES ($1, $2, $3, now() + make_interval(days => $4))",
    )
    .bind(hash_secret(&token))
    .bind(user_id)
    .bind(label)
    .bind(days)
    .execute(conn)
    .await?;
    Ok(token)
}

/// Fixed windows, held in memory because the backend is a single process.
#[derive(Default)]
pub struct RateLimiter(Mutex<HashMap<String, (Instant, u32, Duration)>>);

impl RateLimiter {
    pub fn check(&self, key: String, per_minute: u32) -> Result<(), AppError> {
        self.check_for(key, per_minute, Duration::from_secs(60))
    }

    pub fn check_for(&self, key: String, count: u32, window: Duration) -> Result<(), AppError> {
        let now = Instant::now();
        let mut map = self.0.lock().unwrap_or_else(|e| e.into_inner());
        if map.len() > 10_000 {
            map.retain(|_, (start, _, window)| now.duration_since(*start) < *window);
        }
        let entry = map.entry(key).or_insert((now, 0, window));
        if now.duration_since(entry.0) >= window {
            *entry = (now, 0, window);
        }
        entry.1 += 1;
        if entry.1 > count { Err(AppError::RateLimited) } else { Ok(()) }
    }
}

/// The last X-Forwarded-For entry is the one added by our own proxy.
pub fn client_ip(headers: &HeaderMap) -> &str {
    headers
        .get("x-forwarded-for")
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.rsplit(',').next())
        .map_or("direct", str::trim)
}

async fn blocking<T: Send + 'static>(
    work: impl FnOnce() -> T + Send + 'static,
) -> Result<T, AppError> {
    tokio::task::spawn_blocking(work).await.map_err(|e| AppError::Internal(e.to_string()))
}

fn hash_password(password: &str) -> Result<String, AppError> {
    let hash: PasswordHash = Argon2::default()
        .hash_password(password.as_bytes())
        .map_err(|e| AppError::Internal(e.to_string()))?;
    Ok(hash.to_string())
}

fn password_matches(password: &str, stored: &str) -> bool {
    PasswordHash::new(stored)
        .is_ok_and(|hash| Argon2::default().verify_password(password.as_bytes(), &hash).is_ok())
}

#[derive(Serialize)]
pub struct TokenResponse {
    token: String,
}

/// Returns the normalised email when both parts are acceptable.
fn check_credentials(email: &str, password: &str) -> Result<String, AppError> {
    let email = email.trim().to_lowercase();
    let valid_email = email.len() <= 254
        && !email.contains(char::is_whitespace)
        && email.split_once('@').is_some_and(|(name, host)| !name.is_empty() && host.contains('.'));
    if !valid_email {
        return Err(AppError::Invalid("enter a valid email address".into()));
    }
    if !(8..=128).contains(&password.chars().count()) {
        return Err(AppError::Invalid("password must be 8 to 128 characters".into()));
    }
    Ok(email)
}

#[derive(Deserialize)]
pub struct Signup {
    email: String,
    password: String,
    /// For order updates. Without it, the website asks before the first order.
    #[serde(default)]
    phone: Option<String>,
    #[serde(flatten)]
    profile: ProfileInput,
}

pub async fn signup(
    State(state): State<AppState>,
    headers: HeaderMap,
    Body(input): Body<Signup>,
) -> Result<(StatusCode, Json<TokenResponse>), AppError> {
    state.limiter.check(format!("signup:{}", client_ip(&headers)), 20)?;
    let email = check_credentials(&input.email, &input.password)?;
    let password_hash = blocking(move || hash_password(&input.password)).await??;

    let user_id = Uuid::new_v4();
    let mut tx = state.pool.begin().await?;
    let inserted = sqlx::query(
        "INSERT INTO users (id, email, password_hash) VALUES ($1, $2, $3)
         ON CONFLICT (email) DO NOTHING",
    )
    .bind(user_id)
    .bind(&email)
    .bind(&password_hash)
    .execute(&mut *tx)
    .await?;
    if inserted.rows_affected() == 0 {
        return Err(AppError::EmailTaken);
    }
    profile::save(&mut tx, user_id, &input.profile).await?;
    if let Some(phone) = input.phone {
        contact::limit(&state, &headers)?;
        contact::save(&mut tx, user_id, &ContactInput { email, phone }).await?;
    }
    let token = issue_token(&mut tx, user_id, TokenKind::Session, SESSION_DAYS).await?;
    tx.commit().await?;
    Ok((StatusCode::CREATED, Json(TokenResponse { token })))
}

#[derive(Deserialize)]
pub struct Login {
    email: String,
    password: String,
}

pub async fn login(
    State(state): State<AppState>,
    Body(input): Body<Login>,
) -> Result<Json<TokenResponse>, AppError> {
    // Checked when the email is unknown, so both failures take the same time.
    static DUMMY: LazyLock<String> =
        LazyLock::new(|| hash_password("no such account").unwrap_or_default());

    let email = input.email.trim().to_lowercase();
    if input.password.len() > 1024 || email.len() > 254 {
        return Err(AppError::BadCredentials);
    }
    state.limiter.check(format!("login:{email}"), 10)?;
    let row: Option<(Uuid, String)> = sqlx::query_as(
        "SELECT id, password_hash FROM users WHERE email = $1 AND password_hash IS NOT NULL",
    )
    .bind(&email)
    .fetch_optional(&state.pool)
    .await?;
    let user = blocking(move || {
        let (id, stored) = row.map_or((None, DUMMY.clone()), |(id, hash)| (Some(id), hash));
        password_matches(&input.password, &stored).then_some(id).flatten()
    })
    .await?
    .ok_or(AppError::BadCredentials)?;
    let mut conn = state.pool.acquire().await?;
    let token = issue_token(&mut conn, user, TokenKind::Session, SESSION_DAYS).await?;
    Ok(Json(TokenResponse { token }))
}

/// Turns a guest into an account, keeping the cart, profile and orders.
pub async fn claim(
    State(state): State<AppState>,
    user: AuthUser,
    headers: HeaderMap,
    Body(input): Body<Login>,
) -> Result<Json<TokenResponse>, AppError> {
    state.limiter.check(format!("signup:{}", client_ip(&headers)), 20)?;
    let email = check_credentials(&input.email, &input.password)?;
    let password_hash = blocking(move || hash_password(&input.password)).await??;
    let mut tx = state.pool.begin().await?;
    let changed = sqlx::query(
        "UPDATE users SET email = $2, password_hash = $3, is_test = false
         WHERE id = $1 AND email IS NULL AND NOT EXISTS (SELECT 1 FROM users WHERE email = $2)",
    )
    .bind(user.id)
    .bind(&email)
    .bind(&password_hash)
    .execute(&mut *tx)
    .await
    .map_err(|e| match e.as_database_error() {
        Some(db) if db.is_unique_violation() => AppError::EmailTaken,
        _ => e.into(),
    })?;
    if changed.rows_affected() == 0 {
        return Err(AppError::EmailTaken);
    }
    // The guest token stops working; the new session replaces it.
    sqlx::query("DELETE FROM tokens WHERE user_id = $1").bind(user.id).execute(&mut *tx).await?;
    let token = issue_token(&mut tx, user.id, TokenKind::Session, SESSION_DAYS).await?;
    tx.commit().await?;
    Ok(Json(TokenResponse { token }))
}

pub async fn logout(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<StatusCode, AppError> {
    let token = bearer(&headers).ok_or(AppError::Unauthorized)?;
    sqlx::query("DELETE FROM tokens WHERE token_hash = $1")
        .bind(hash_secret(token))
        .execute(&state.pool)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn get_profile(
    State(state): State<AppState>,
    user: AuthUser,
) -> Result<Json<Profile>, AppError> {
    Ok(Json(profile::load(&mut *state.pool.acquire().await?, user.id).await?))
}

pub async fn put_profile(
    State(state): State<AppState>,
    user: AuthUser,
    Body(input): Body<ProfileInput>,
) -> Result<Json<Profile>, AppError> {
    // A guest has only one kind of token and no account to protect, so guests may edit too.
    let current = profile::load(&mut *state.pool.acquire().await?, user.id).await?;
    let user = if current.guest { user } else { user.require_session()? };
    let mut tx = state.pool.begin().await?;
    profile::save(&mut tx, user.id, &input).await?;
    tx.commit().await?;
    Ok(Json(profile::load(&mut *state.pool.acquire().await?, user.id).await?))
}

/// Creates a token for connecting an outside client. Replaces the previous one.
pub async fn create_mcp_token(
    State(state): State<AppState>,
    user: AuthUser,
) -> Result<(StatusCode, Json<TokenResponse>), AppError> {
    let user = user.require_session()?;
    let mut tx = state.pool.begin().await?;
    sqlx::query("DELETE FROM tokens WHERE user_id = $1 AND kind = 'mcp'")
        .bind(user.id)
        .execute(&mut *tx)
        .await?;
    let token = issue_token(&mut tx, user.id, TokenKind::Mcp, MCP_DAYS).await?;
    tx.commit().await?;
    Ok((StatusCode::CREATED, Json(TokenResponse { token })))
}

/// Contest contract: every call creates a fresh, isolated user with the given profile.
pub async fn eval_token(
    State(state): State<AppState>,
    headers: HeaderMap,
    Body(input): Body<ProfileInput>,
) -> Result<Json<TokenResponse>, AppError> {
    state.limiter.check(format!("eval:{}", client_ip(&headers)), 120)?;
    let token = new_guest(&state, &input, None).await?;
    Ok(Json(TokenResponse { token }))
}

#[derive(Deserialize)]
pub struct Guest {
    #[serde(flatten)]
    contact: ContactInput,
    #[serde(flatten)]
    profile: ProfileInput,
}

/// A visitor ordering on the website without an account. Must say how to reach them.
pub async fn guest(
    State(state): State<AppState>,
    headers: HeaderMap,
    Body(input): Body<Guest>,
) -> Result<(StatusCode, Json<TokenResponse>), AppError> {
    contact::limit(&state, &headers)?;
    let token = new_guest(&state, &input.profile, Some(&input.contact)).await?;
    Ok((StatusCode::CREATED, Json(TokenResponse { token })))
}

async fn new_guest(
    state: &AppState,
    input: &ProfileInput,
    contact: Option<&ContactInput>,
) -> Result<String, AppError> {
    let user_id = Uuid::new_v4();
    let mut tx = state.pool.begin().await?;
    sqlx::query("INSERT INTO users (id, is_test) VALUES ($1, true)")
        .bind(user_id)
        .execute(&mut *tx)
        .await?;
    profile::save(&mut tx, user_id, input).await?;
    if let Some(contact) = contact {
        contact::save(&mut tx, user_id, contact).await?;
    }
    let token = issue_token(&mut tx, user_id, TokenKind::Mcp, EVAL_DAYS).await?;
    tx.commit().await?;
    Ok(token)
}
