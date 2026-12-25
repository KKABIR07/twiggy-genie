use crate::{
    auth::{self, AuthUser, RateLimiter},
    commerce::{self, AddToCartInput, SearchInput},
    contact,
    error::{AppError, Body},
    feedback, group, mcp,
};
use axum::{
    Json, Router,
    extract::{Path, State},
    http::StatusCode,
    middleware,
    routing::{get, post},
};
use serde::Deserialize;
use serde_json::{Value, json};
use sqlx::PgPool;
use std::sync::Arc;

#[derive(Clone)]
pub struct AppState {
    pub pool: PgPool,
    pub limiter: Arc<RateLimiter>,
}

pub fn router(pool: PgPool) -> Router {
    let state = AppState { pool, limiter: Arc::default() };
    let mcp = Router::new()
        .nest_service("/mcp", mcp::service(state.pool.clone()))
        .layer(middleware::from_fn_with_state(state.clone(), mcp::require_token));
    Router::new()
        .route("/health", get(health))
        .route("/api/auth/signup", post(auth::signup))
        .route("/api/auth/login", post(auth::login))
        .route("/api/auth/logout", post(auth::logout))
        .route("/api/auth/claim", post(auth::claim))
        .route("/api/auth/guest", post(auth::guest))
        .route("/api/contact", get(contact::get).put(contact::put))
        .route("/api/receipts/{id}", get(receipt))
        .route("/api/profile", get(auth::get_profile).put(auth::put_profile))
        .route("/api/mcp-token", post(auth::create_mcp_token))
        .route("/api/eval/token", post(auth::eval_token))
        .route("/api/search", post(search))
        .route("/api/restaurants/{id}/menu", get(menu))
        .route("/api/cart", get(cart))
        .route("/api/cart/items", post(add_item))
        .route("/api/group", post(group::create))
        .route("/api/group/{code}", get(group::view))
        .route("/api/group/{code}/items", post(group::add_item))
        .route("/api/orders/preview", post(preview))
        .route("/api/orders", get(orders).post(place))
        .route("/api/orders/{id}", get(order))
        .route("/api/orders/{id}/cancel", post(cancel))
        .route("/api/orders/{id}/feedback", post(feedback::save))
        .route("/api/feedback", get(feedback::list))
        .route("/api/rate/{token}", get(feedback::view_link).post(feedback::save_link))
        .with_state(state)
        .merge(mcp)
}

async fn health(State(state): State<AppState>) -> (StatusCode, Json<Value>) {
    match sqlx::query("SELECT 1").execute(&state.pool).await {
        Ok(_) => (StatusCode::OK, Json(json!({ "status": "ok" }))),
        Err(error) => {
            tracing::error!(%error, "health check failed");
            (StatusCode::SERVICE_UNAVAILABLE, Json(json!({ "status": "unavailable" })))
        }
    }
}

type Reply<T> = Result<Json<T>, AppError>;

async fn search(
    State(s): State<AppState>,
    user: AuthUser,
    Body(input): Body<SearchInput>,
) -> Reply<commerce::SearchResults> {
    commerce::search(&s.pool, user.id, input).await.map(Json)
}

async fn menu(
    State(s): State<AppState>,
    user: AuthUser,
    Path(id): Path<String>,
) -> Reply<commerce::Menu> {
    commerce::menu(&s.pool, user.id, &id).await.map(Json)
}

async fn cart(State(s): State<AppState>, user: AuthUser) -> Reply<commerce::Cart> {
    commerce::view_cart(&s.pool, user.id).await.map(Json)
}

async fn add_item(
    State(s): State<AppState>,
    user: AuthUser,
    Body(input): Body<AddToCartInput>,
) -> Reply<commerce::Cart> {
    commerce::add_to_cart(&s.pool, user.id, input).await.map(Json)
}

async fn preview(State(s): State<AppState>, user: AuthUser) -> Reply<commerce::Preview> {
    commerce::preview_order(&s.pool, user.id, Default::default()).await.map(Json)
}

#[derive(Deserialize)]
struct PlaceInput {
    confirmation_id: String,
}

async fn place(
    State(s): State<AppState>,
    user: AuthUser,
    Body(input): Body<PlaceInput>,
) -> Reply<commerce::PlaceResult> {
    commerce::place_order(&s.pool, user.id, &input.confirmation_id).await.map(Json)
}

async fn orders(State(s): State<AppState>, user: AuthUser) -> Reply<Vec<commerce::Order>> {
    commerce::list_orders(&s.pool, user.id).await.map(Json)
}

async fn order(
    State(s): State<AppState>,
    user: AuthUser,
    Path(id): Path<String>,
) -> Reply<commerce::Order> {
    commerce::track_order(&s.pool, user.id, Some(&id)).await.map(Json)
}

async fn receipt(State(s): State<AppState>, Path(id): Path<String>) -> Reply<commerce::Receipt> {
    commerce::receipt(&s.pool, &id).await.map(Json)
}

async fn cancel(
    State(s): State<AppState>,
    user: AuthUser,
    Path(id): Path<String>,
) -> Reply<commerce::Order> {
    commerce::cancel_order(&s.pool, user.id, &id).await.map(Json)
}
