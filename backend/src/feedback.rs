//! Ratings for delivered orders. Only the website uses this. The MCP tools do not, because a
//! comment is free text and must not reach an AI client.

use crate::{
    auth::AuthUser,
    commerce::{self, OrderStatus},
    error::{AppError, Body},
    http::AppState,
};
use axum::{
    Json,
    extract::{Path, State},
};
use serde::{Deserialize, Serialize};
use sqlx::FromRow;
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
    let order = commerce::track_order(&s.pool, user.id, Some(&id)).await?;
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
    .fetch_one(&s.pool)
    .await?;
    Ok(Json(saved))
}
