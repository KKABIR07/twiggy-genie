//! Email and phone for order updates. Only the website asks for them. The MCP tools and
//! `/api/eval/token` do not know about them, and they are never put in a tool result.

use crate::{
    auth::{self, AuthUser},
    error::{AppError, Body},
    http::AppState,
    profile,
};
use axum::{Json, extract::State, http::HeaderMap};
use serde::{Deserialize, Serialize};
use sqlx::{FromRow, PgConnection};
use std::time::Duration;
use uuid::Uuid;

/// Someone could type another person's address, so one visitor cannot use many of them.
const CHANGES_PER_DAY: u32 = 100;

#[derive(Debug, Deserialize)]
pub struct ContactInput {
    pub email: String,
    pub phone: String,
}

#[derive(Debug, Serialize, FromRow)]
pub struct Contact {
    email: String,
    phone: String,
}

fn check_email(raw: &str) -> Result<String, AppError> {
    let email = raw.trim().to_lowercase();
    let valid = email.len() <= 254
        && email
            .parse::<lettre::Address>()
            .is_ok_and(|a| a.domain().split('.').count() > 1 && !a.domain().ends_with('.'));
    valid.then_some(email).ok_or_else(|| AppError::Invalid("enter a valid email address".into()))
}

/// Returns the number with its country code. Ten digits alone are an Indian mobile number.
fn check_phone(raw: &str) -> Result<String, AppError> {
    let bad = || {
        AppError::Invalid(
            "enter a 10-digit mobile number, or one that starts with + and its country code".into(),
        )
    };
    let plain: String = raw.chars().filter(|c| !matches!(c, ' ' | '-' | '.' | '(' | ')')).collect();
    let (abroad, digits) = match plain.strip_prefix('+') {
        Some(rest) => (true, rest),
        None => (false, plain.as_str()),
    };
    if !digits.chars().all(|c| c.is_ascii_digit()) {
        return Err(bad());
    }
    let indian = |d: &str| d.len() == 10 && d.starts_with(['6', '7', '8', '9']);
    if abroad && !digits.starts_with("91") {
        let fits = (8..=15).contains(&digits.len()) && !digits.starts_with('0');
        return if fits { Ok(format!("+{digits}")) } else { Err(bad()) };
    }
    let local = match digits.len() {
        12 => digits.strip_prefix("91"),
        11 => digits.strip_prefix('0'),
        _ => Some(digits),
    };
    local.filter(|d| indian(d)).map(|d| format!("+91{d}")).ok_or_else(bad)
}

pub async fn save(
    conn: &mut PgConnection,
    user: Uuid,
    input: &ContactInput,
) -> Result<Contact, AppError> {
    let contact = sqlx::query_as(
        "INSERT INTO contacts (user_id, email, phone) VALUES ($1, $2, $3)
         ON CONFLICT (user_id) DO UPDATE
         SET email = EXCLUDED.email, phone = EXCLUDED.phone, updated_at = now()
         RETURNING email, phone",
    )
    .bind(user)
    .bind(check_email(&input.email)?)
    .bind(check_phone(&input.phone)?)
    .fetch_one(conn)
    .await?;
    Ok(contact)
}

pub fn limit(state: &AppState, headers: &HeaderMap) -> Result<(), AppError> {
    let key = format!("contact:{}", auth::client_ip(headers));
    state.limiter.check_for(key, CHANGES_PER_DAY, Duration::from_secs(24 * 60 * 60))
}

/// A token given to an outside assistant must not read or change an account's contact.
async fn owner(state: &AppState, user: AuthUser) -> Result<AuthUser, AppError> {
    let guest = profile::load(&mut *state.pool.acquire().await?, user.id).await?.guest;
    if guest { Ok(user) } else { user.require_session() }
}

/// The saved contact, or null.
pub async fn get(
    State(state): State<AppState>,
    user: AuthUser,
) -> Result<Json<Option<Contact>>, AppError> {
    let user = owner(&state, user).await?;
    let row = sqlx::query_as("SELECT email, phone FROM contacts WHERE user_id = $1")
        .bind(user.id)
        .fetch_optional(&state.pool)
        .await?;
    Ok(Json(row))
}

pub async fn put(
    State(state): State<AppState>,
    user: AuthUser,
    headers: HeaderMap,
    Body(input): Body<ContactInput>,
) -> Result<Json<Contact>, AppError> {
    let user = owner(&state, user).await?;
    limit(&state, &headers)?;
    save(&mut *state.pool.acquire().await?, user.id, &input).await.map(Json)
}

/// Copies the user's contact to a new order and queues its emails. Without a contact it does nothing.
pub async fn attach(
    conn: &mut PgConnection,
    order: Uuid,
    user: Uuid,
    delivered_after_seconds: i64,
) -> Result<(), AppError> {
    let found = sqlx::query(
        "INSERT INTO order_contacts (order_id, email, phone)
         SELECT $1, email, phone FROM contacts WHERE user_id = $2",
    )
    .bind(order)
    .bind(user)
    .execute(&mut *conn)
    .await?
    .rows_affected();
    if found == 0 {
        return Ok(());
    }
    sqlx::query(
        "INSERT INTO order_mail (order_id, kind, due_at, next_try_at)
         SELECT $1, kind, at, at FROM (VALUES
           ('placed', now()), ('delivered', now() + make_interval(secs => $2::float8))) AS m(kind, at)",
    )
    .bind(order)
    .bind(delivered_after_seconds as f64)
    .execute(conn)
    .await?;
    Ok(())
}

/// Queues the email that confirms a cancellation. Does nothing for an order without a contact.
pub async fn cancelled(conn: &mut PgConnection, order: Uuid) -> Result<(), AppError> {
    sqlx::query(
        "INSERT INTO order_mail (order_id, kind, due_at, next_try_at)
         SELECT order_id, 'cancelled', now(), now() FROM order_contacts WHERE order_id = $1",
    )
    .bind(order)
    .execute(conn)
    .await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn phones_get_a_country_code() {
        for raw in ["9876543210", "098765 43210", "+91 98765-43210", "919876543210"] {
            assert_eq!(check_phone(raw).unwrap(), "+919876543210", "{raw}");
        }
        assert_eq!(check_phone("+1 (312) 555-0142").unwrap(), "+13125550142");
    }

    #[test]
    fn bad_phones_are_refused() {
        for raw in ["", "12345", "1234567890", "+91 12345 67890", "98765abcde", "+0123456789", "+"]
        {
            assert!(check_phone(raw).is_err(), "{raw}");
        }
    }

    #[test]
    fn emails_are_checked_and_lowercased() {
        assert_eq!(check_email(" Asha@Example.com ").unwrap(), "asha@example.com");
        for raw in
            ["", "asha", "asha@home", "a b@example.com", "a@b.com\nBcc: c@d.com", "a@b.com,c@d.com"]
        {
            assert!(check_email(raw).is_err(), "{raw}");
        }
    }
}
