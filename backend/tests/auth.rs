mod common;
use common::{app, call};
use serde_json::{Value, json};
use sqlx::PgPool;

fn signup(email: &str) -> Value {
    json!({"email": email, "password": "correct horse", "diet": "veg",
           "allergens": ["Peanuts"], "city": "bangalore", "address_line": "12 MG Road"})
}

#[sqlx::test]
async fn signup_login_logout(pool: PgPool) {
    let app = app(&pool).await;
    let (status, body) = call(&app, "POST", "/api/auth/signup", None, signup("A@x.com")).await;
    assert_eq!(status, 201, "{body}");
    let first = body["token"].as_str().unwrap();

    let (status, profile) = call(&app, "GET", "/api/profile", Some(first), Value::Null).await;
    assert_eq!(status, 200);
    assert_eq!(profile["city"], "Bengaluru");
    assert_eq!(profile["allergens"], json!(["peanut"]));
    assert_eq!(profile["budget"], 500);

    let (status, body) = call(&app, "POST", "/api/auth/signup", None, signup("a@X.com")).await;
    assert_eq!((status, &body["error"]["code"]), (409, &json!("EMAIL_TAKEN")));

    let good = json!({"email": "a@x.com", "password": "correct horse"});
    let (status, body) = call(&app, "POST", "/api/auth/login", None, good).await;
    assert_eq!(status, 200);
    assert_ne!(body["token"].as_str().unwrap(), first);

    let wrong_password = json!({"email": "a@x.com", "password": "nope"});
    let unknown_email = json!({"email": "b@x.com", "password": "nope"});
    let a = call(&app, "POST", "/api/auth/login", None, wrong_password).await;
    let b = call(&app, "POST", "/api/auth/login", None, unknown_email).await;
    assert_eq!(a.0, 401);
    assert_eq!(a, b, "login must not reveal which emails exist");

    assert_eq!(call(&app, "POST", "/api/auth/logout", Some(first), Value::Null).await.0, 204);
    assert_eq!(call(&app, "GET", "/api/profile", Some(first), Value::Null).await.0, 401);
}

#[sqlx::test]
async fn failed_signup_leaves_no_account(pool: PgPool) {
    let app = app(&pool).await;
    let mut bad = signup("c@x.com");
    bad["city"] = json!("Atlantis");
    assert_eq!(call(&app, "POST", "/api/auth/signup", None, bad).await.0, 400);
    let mut short = signup("c@x.com");
    short["password"] = json!("short");
    assert_eq!(call(&app, "POST", "/api/auth/signup", None, short).await.0, 400);
    assert_eq!(call(&app, "POST", "/api/auth/signup", None, signup("c@x.com")).await.0, 201);
}

#[sqlx::test]
async fn eval_tokens_are_fresh_isolated_users(pool: PgPool) {
    let app = app(&pool).await;
    for diet in ["veg", "jain", "eggetarian", "nonveg"] {
        let body = json!({"diet": diet, "allergens": ["shellfish"], "city": "Pune", "budget": 700});
        let (s1, one) = call(&app, "POST", "/api/eval/token", None, body.clone()).await;
        let (s2, two) = call(&app, "POST", "/api/eval/token", None, body).await;
        assert_eq!((s1, s2), (200, 200), "{one}");
        assert_ne!(one["token"], two["token"]);
        let (_, profile) =
            call(&app, "GET", "/api/profile", one["token"].as_str(), Value::Null).await;
        assert_eq!(profile["diet"], diet);
        assert_eq!(profile["budget"], 700);
    }
    let users: i64 =
        sqlx::query_scalar("SELECT count(*) FROM users").fetch_one(&pool).await.unwrap();
    assert_eq!(users, 8);
}

#[sqlx::test]
async fn tokens_are_hashed_scoped_and_expire(pool: PgPool) {
    let app = app(&pool).await;
    let (_, body) = call(&app, "POST", "/api/auth/signup", None, signup("d@x.com")).await;
    let session = body["token"].as_str().unwrap();
    let (status, body) = call(&app, "POST", "/api/mcp-token", Some(session), Value::Null).await;
    assert_eq!(status, 201);
    let mcp = body["token"].as_str().unwrap();

    // An outside client may read the profile, but not change it or mint tokens.
    assert_eq!(call(&app, "GET", "/api/profile", Some(mcp), Value::Null).await.0, 200);
    let edit = json!({"diet": "nonveg", "city": "Pune"});
    assert_eq!(call(&app, "PUT", "/api/profile", Some(mcp), edit.clone()).await.0, 401);
    assert_eq!(call(&app, "POST", "/api/mcp-token", Some(mcp), Value::Null).await.0, 401);
    assert_eq!(call(&app, "PUT", "/api/profile", Some(session), edit).await.0, 200);

    let raw: i64 = sqlx::query_scalar("SELECT count(*) FROM tokens WHERE token_hash = $1")
        .bind(mcp.as_bytes())
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(raw, 0, "raw tokens must not be stored");

    sqlx::query("UPDATE tokens SET expires_at = now() - interval '1 second'")
        .execute(&pool)
        .await
        .unwrap();
    assert_eq!(call(&app, "GET", "/api/profile", Some(mcp), Value::Null).await.0, 401);
    assert_eq!(call(&app, "GET", "/api/profile", None, Value::Null).await.0, 401);
}

#[sqlx::test]
async fn login_attempts_are_limited(pool: PgPool) {
    let app = app(&pool).await;
    let body = json!({"email": "e@x.com", "password": "guess"});
    for _ in 0..10 {
        assert_eq!(call(&app, "POST", "/api/auth/login", None, body.clone()).await.0, 401);
    }
    assert_eq!(call(&app, "POST", "/api/auth/login", None, body).await.0, 429);
}
