//! Ratings for delivered orders. Only the website uses this. The MCP tools do not, because a
//! comment is free text and must not reach an AI client.

use crate::{
    auth::{AuthUser, hash_secret, random_secret},
    commerce::{self, OrderStatus},
    error::{AppError, Body},
    http::AppState,
};
use axum::{
    Json,
    extract::{Path, State},
};
use serde::{Deserialize, Serialize};
use sqlx::{FromRow, PgPool};
use uuid::Uuid;

const MAX_COMMENT: usize = 500;

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Input {
    stars: i16,
    #[serde(default)]
    comment: String,
}

#[derive(Debug, Serialize, FromRow)]
pub struct Feedback {
    order_id: Uuid,
    stars: i16,
    comment: String,
}

/// The user's ratings, newest first.
pub async fn list(
    State(s): State<AppState>,
    user: AuthUser,
) -> Result<Json<Vec<Feedback>>, AppError> {
    let rows = sqlx::query_as(
        "SELECT f.order_id, f.stars, f.comment FROM feedback f JOIN orders o ON o.id = f.order_id
         WHERE o.user_id = $1 ORDER BY o.placed_at DESC LIMIT 20",
    )
    .bind(user.id)
    .fetch_all(&s.pool)
    .await?;
    Ok(Json(rows))
}

/// Saves or replaces the rating of one of the user's own delivered orders.
pub async fn save(
    State(s): State<AppState>,
    user: AuthUser,
    Path(id): Path<String>,
    Body(input): Body<Input>,
) -> Result<Json<Feedback>, AppError> {
    store(&s.pool, user.id, &id, input).await.map(Json)
}

/// Makes the secret for the link in a delivered email.
pub async fn new_link(pool: &PgPool, order: Uuid) -> Result<String, AppError> {
    let token = random_secret("rate");
    sqlx::query("INSERT INTO rate_links (token_hash, order_id) VALUES ($1, $2)")
        .bind(hash_secret(&token))
        .bind(order)
        .execute(pool)
        .await?;
    Ok(token)
}

/// The order a link belongs to, and its owner.
async fn linked(pool: &PgPool, token: &str) -> Result<(Uuid, Uuid), AppError> {
    sqlx::query_as(
        "SELECT o.id, o.user_id FROM rate_links l JOIN orders o ON o.id = l.order_id
         WHERE l.token_hash = $1",
    )
    .bind(hash_secret(token))
    .fetch_optional(pool)
    .await?
    .ok_or_else(|| AppError::NotFound("This rating link does not work.".into()))
}

#[derive(Debug, Serialize)]
pub struct Linked {
    order_id: Uuid,
    given: Option<Feedback>,
}

/// What the page behind an emailed link needs. Works on any device, without signing in.
pub async fn view_link(
    State(s): State<AppState>,
    Path(token): Path<String>,
) -> Result<Json<Linked>, AppError> {
    let (order_id, _) = linked(&s.pool, &token).await?;
    let given = sqlx::query_as("SELECT order_id, stars, comment FROM feedback WHERE order_id = $1")
        .bind(order_id)
        .fetch_optional(&s.pool)
        .await?;
    Ok(Json(Linked { order_id, given }))
}

pub async fn save_link(
    State(s): State<AppState>,
    Path(token): Path<String>,
    Body(input): Body<Input>,
) -> Result<Json<Feedback>, AppError> {
    let (order, owner) = linked(&s.pool, &token).await?;
    store(&s.pool, owner, &order.to_string(), input).await.map(Json)
}

async fn store(pool: &PgPool, user: Uuid, id: &str, input: Input) -> Result<Feedback, AppError> {
    if !(1..=5).contains(&input.stars) {
        return Err(AppError::Invalid("stars must be from 1 to 5".into()));
    }
    // PostgreSQL text cannot hold a zero byte.
    let comment = input.comment.replace('\0', "").trim().to_string();
    if comment.chars().count() > MAX_COMMENT {
        return Err(AppError::Invalid(format!(
            "the comment can have at most {MAX_COMMENT} characters"
        )));
    }
    let order = commerce::track_order(pool, user, Some(id)).await?;
    if order.status != OrderStatus::Delivered {
        return Err(AppError::rule("NOT_DELIVERED", "Only a delivered order can be rated."));
    }
    let id: Uuid = order.order_id.parse().map_err(|_| AppError::Internal("order id".into()))?;
    let saved = sqlx::query_as(
        "INSERT INTO feedback (order_id, stars, comment) VALUES ($1, $2, $3)
         ON CONFLICT (order_id) DO UPDATE
         SET stars = EXCLUDED.stars, comment = EXCLUDED.comment, updated_at = now()
         RETURNING order_id, stars, comment",
    )
    .bind(id)
    .bind(input.stars)
    .bind(comment)
    .fetch_one(pool)
    .await?;
    Ok(saved)
}
