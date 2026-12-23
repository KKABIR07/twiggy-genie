//! Group orders: friends add dishes to the host's cart from a shared link.
//! The link can only read the menu and add dishes. It can never order, remove or see the profile.

use crate::{
    auth::{AuthUser, hash_secret},
    commerce::{self, AddToCartInput, CartItem, Dish},
    error::{AppError, Body},
    http::AppState,
};
use axum::{
    Json,
    extract::{Path, State},
    http::StatusCode,
};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

const LINK_HOURS: i32 = 3;
const MAX_PER_ADD: i32 = 5;

#[derive(Serialize)]
pub struct Link {
    code: String,
    expires_at: DateTime<Utc>,
}

/// Starts sharing the current cart. A new link turns off the previous one.
pub async fn create(
    State(state): State<AppState>,
    user: AuthUser,
) -> Result<(StatusCode, Json<Link>), AppError> {
    if commerce::view_cart(&state.pool, user.id).await?.items.is_empty() {
        return Err(AppError::rule(
            "CART_EMPTY",
            "Add your first dish, then share the cart. That decides the restaurant.",
        ));
    }
    let bytes: [u8; 12] = rand::random();
    let code: String = bytes.iter().map(|b| format!("{b:02x}")).collect();
    let mut tx = state.pool.begin().await?;
    sqlx::query("DELETE FROM group_links WHERE host_id = $1")
        .bind(user.id)
        .execute(&mut *tx)
        .await?;
    let expires_at = sqlx::query_scalar(
        "INSERT INTO group_links (code_hash, host_id, expires_at)
         VALUES ($1, $2, now() + make_interval(hours => $3)) RETURNING expires_at",
    )
    .bind(hash_secret(&code))
    .bind(user.id)
    .bind(LINK_HOURS)
    .fetch_one(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok((StatusCode::CREATED, Json(Link { code, expires_at })))
}

async fn host(state: &AppState, code: &str) -> Result<(Vec<u8>, Uuid), AppError> {
    let hash = hash_secret(code);
    let host = sqlx::query_scalar(
        "SELECT host_id FROM group_links WHERE code_hash = $1 AND expires_at > now()",
    )
    .bind(&hash)
    .fetch_optional(&state.pool)
    .await?
    .ok_or_else(|| {
        AppError::NotFound("This group link has ended. Ask your friend for a new one.".into())
    })?;
    Ok((hash, host))
}

#[derive(Serialize, sqlx::FromRow)]
pub struct Added {
    friend: String,
    dish: String,
    quantity: i32,
}

/// What a friend may see: no profile, address, budget or reasons for hidden dishes.
#[derive(Serialize)]
pub struct GroupView {
    restaurant: Option<String>,
    items: Vec<CartItem>,
    total: i32,
    menu: Vec<Dish>,
    added: Vec<Added>,
}

async fn load(state: &AppState, hash: &[u8], host: Uuid) -> Result<GroupView, AppError> {
    let cart = commerce::view_cart(&state.pool, host).await?;
    let menu = match &cart.restaurant {
        Some(place) => commerce::menu(&state.pool, host, &place.id).await?.dishes,
        None => vec![],
    };
    let added = sqlx::query_as(
        "SELECT a.friend, d.name AS dish, a.quantity
         FROM group_adds a JOIN dishes d ON d.id = a.dish_id
         WHERE a.code_hash = $1 ORDER BY a.id DESC LIMIT 20",
    )
    .bind(hash)
    .fetch_all(&state.pool)
    .await?;
    Ok(GroupView {
        restaurant: cart.restaurant.map(|r| r.name),
        items: cart.items,
        total: cart.total,
        menu: menu.into_iter().filter(|d| d.allowed_for_you).collect(),
        added,
    })
}

pub async fn view(
    State(state): State<AppState>,
    Path(code): Path<String>,
) -> Result<Json<GroupView>, AppError> {
    let (hash, host) = host(&state, &code).await?;
    Ok(Json(load(&state, &hash, host).await?))
}

#[derive(Deserialize)]
pub struct FriendAdd {
    friend: String,
    dish_id: String,
    #[serde(default)]
    quantity: Option<i32>,
    /// The friend's own allergens. They are checked on top of the host's rules.
    #[serde(default)]
    exclude_allergens: Option<Vec<String>>,
}

pub async fn add_item(
    State(state): State<AppState>,
    Path(code): Path<String>,
    Body(input): Body<FriendAdd>,
) -> Result<Json<GroupView>, AppError> {
    let (hash, host) = host(&state, &code).await?;
    state.limiter.check(format!("group:{host}"), 40)?;
    let friend = input.friend.trim();
    if friend.is_empty()
        || friend.chars().count() > 30
        || !friend.chars().all(|c| c.is_alphanumeric() || " .'-".contains(c))
    {
        return Err(AppError::Invalid("enter your name using letters, up to 30".into()));
    }
    let quantity = input.quantity.unwrap_or(1);
    if !(1..=MAX_PER_ADD).contains(&quantity) {
        return Err(AppError::Invalid(format!("add 1 to {MAX_PER_ADD} at a time")));
    }
    let dish_id = input.dish_id.trim().to_uppercase();
    // Same path as everyone else: host's rules, closed restaurants, one restaurant per cart.
    // The change also voids any preview the host has not yet confirmed.
    commerce::add_to_cart(
        &state.pool,
        host,
        AddToCartInput {
            dish_id: dish_id.clone(),
            restaurant_id: None,
            quantity: Some(quantity),
            mode: None,
            replace_cart: None,
            diet: None,
            exclude_allergens: input.exclude_allergens,
        },
    )
    .await
    .map_err(|e| match e {
        // Do not reveal the host's diet or allergies.
        AppError::Rule { code: "DIET_BLOCKED" | "ALLERGEN_BLOCKED", .. } => {
            AppError::rule("NOT_IN_GROUP_MENU", "That dish does not fit this group's rules.")
        }
        other => other,
    })?;
    sqlx::query(
        "INSERT INTO group_adds (code_hash, friend, dish_id, quantity) VALUES ($1, $2, $3, $4)",
    )
    .bind(&hash)
    .bind(friend)
    .bind(&dish_id)
    .bind(quantity)
    .execute(&state.pool)
    .await?;
    Ok(Json(load(&state, &hash, host).await?))
}
