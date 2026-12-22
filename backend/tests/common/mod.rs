use axum::{
    Router,
    body::{Body, to_bytes},
    http::Request,
};
use serde_json::Value;
use sqlx::PgPool;
use tower::ServiceExt;
use twiggy_backend::{db, http};

pub async fn app(pool: &PgPool) -> Router {
    db::seed(pool).await.unwrap();
    http::router(pool.clone())
}

/// Sends one request and returns the status with the JSON body (null when empty).
pub async fn call(
    app: &Router,
    method: &str,
    path: &str,
    token: Option<&str>,
    body: Value,
) -> (u16, Value) {
    let mut req = Request::builder().method(method).uri(path);
    if let Some(token) = token {
        req = req.header("authorization", format!("Bearer {token}"));
    }
    let req = if body.is_null() {
        req.body(Body::empty())
    } else {
        req.header("content-type", "application/json").body(Body::from(body.to_string()))
    };
    let res = app.clone().oneshot(req.unwrap()).await.unwrap();
    let status = res.status().as_u16();
    let bytes = to_bytes(res.into_body(), 1 << 22).await.unwrap();
    (status, serde_json::from_slice(&bytes).unwrap_or(Value::Null))
}
