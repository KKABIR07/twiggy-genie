mod common;
use common::{app, call};
use serde_json::{Value, json};
use sqlx::PgPool;
use std::{future::ready, sync::Mutex};
use twiggy_backend::mail::{Kind, OrderMail, SendError, send_due};

const EMAIL: &str = "asha@mail-check.in";
const PHONE: &str = "+919876543210";

fn guest(email: &str) -> Value {
    json!({"diet": "nonveg", "allergens": [], "city": "Bengaluru", "email": email, "phone": "98765 43210"})
}

async fn join(app: &axum::Router, email: &str) -> String {
    let (status, body) = call(app, "POST", "/api/auth/guest", None, guest(email)).await;
    assert_eq!(status, 201, "{body}");
    body["token"].as_str().unwrap().to_string()
}

async fn order(app: &axum::Router, pool: &PgPool, token: &str) -> String {
    let t = Some(token);
    call(app, "POST", "/api/cart/items", t, json!({"dish_id": "D0001"})).await;
    let (_, preview) = call(app, "POST", "/api/orders/preview", t, Value::Null).await;
    let confirm = json!({"confirmation_id": preview["confirmation_id"]});
    let (status, placed) = call(app, "POST", "/api/orders", t, confirm).await;
    assert_eq!((status, &placed["status"]), (200, &json!("placed")));
    assert!(!placed.to_string().contains(EMAIL) && !placed.to_string().contains(PHONE));
    // Docker Desktop's clock steps back by seconds now and then, so "due now" needs a margin.
    sqlx::query(
        "UPDATE order_mail SET next_try_at = next_try_at - interval '30 seconds'
         WHERE kind = 'placed' AND attempts = 0",
    )
    .execute(pool)
    .await
    .unwrap();
    placed["order"]["order_id"].as_str().unwrap().to_string()
}

/// Moves the clock on by pulling every waiting email closer.
async fn later(pool: &PgPool, seconds: f64) {
    sqlx::query(
        "UPDATE order_mail SET due_at = due_at - make_interval(secs => $1),
         next_try_at = next_try_at - make_interval(secs => $1)",
    )
    .bind(seconds)
    .execute(pool)
    .await
    .unwrap();
}

/// Sends what is due and lists it.
async fn outbox(pool: &PgPool) -> Vec<(String, Kind, String)> {
    let seen = Mutex::new(Vec::new());
    send_due(pool, |m: OrderMail| {
        seen.lock().unwrap().push((m.to, m.kind, m.order.order_id));
        ready(Ok(()))
    })
    .await
    .unwrap();
    seen.into_inner().unwrap()
}

#[sqlx::test]
async fn website_guests_must_leave_a_working_contact(pool: PgPool) {
    let app = app(&pool).await;
    for (field, bad) in [
        ("email", json!(null)),
        ("email", json!("")),
        ("email", json!("asha@home")),
        ("phone", json!("")),
        ("phone", json!("12345")),
    ] {
        let mut body = guest(EMAIL);
        body[field] = bad.clone();
        assert_eq!(call(&app, "POST", "/api/auth/guest", None, body).await.0, 400, "{field} {bad}");
    }
    let mut missing = guest(EMAIL);
    missing.as_object_mut().unwrap().remove("phone");
    assert_eq!(call(&app, "POST", "/api/auth/guest", None, missing).await.0, 400);
    let left: i64 =
        sqlx::query_scalar("SELECT count(*) FROM users").fetch_one(&pool).await.unwrap();
    assert_eq!(left, 0, "a refused guest leaves nothing behind");

    let token = join(&app, " Asha@Mail-Check.in ").await;
    let t = Some(token.as_str());
    let (_, saved) = call(&app, "GET", "/api/contact", t, Value::Null).await;
    assert_eq!(saved, json!({"email": EMAIL, "phone": PHONE}));
    // Still a guest: a contact is not an account.
    let (_, profile) = call(&app, "GET", "/api/profile", t, Value::Null).await;
    assert_eq!(profile["guest"], true);
    assert!(!profile.to_string().contains(EMAIL));
}

#[sqlx::test]
async fn test_tokens_work_as_before_and_get_no_mail(pool: PgPool) {
    let app = app(&pool).await;
    let profile = json!({"diet": "nonveg", "allergens": [], "city": "Bengaluru"});
    let (status, body) = call(&app, "POST", "/api/eval/token", None, profile).await;
    assert_eq!(status, 200);
    let token = body["token"].as_str().unwrap();
    order(&app, &pool, token).await;
    assert_eq!(call(&app, "GET", "/api/contact", Some(token), Value::Null).await.1, Value::Null);
    assert_eq!(outbox(&pool).await, []);
    // A guest from before contacts were asked for can add one, and it counts from the next order.
    let contact = json!({"email": EMAIL, "phone": PHONE});
    assert_eq!(call(&app, "PUT", "/api/contact", Some(token), contact).await.0, 200);
    order(&app, &pool, token).await;
    assert_eq!(outbox(&pool).await.len(), 1);
}

#[sqlx::test]
async fn an_order_is_mailed_when_placed_and_when_delivered_once_each(pool: PgPool) {
    let app = app(&pool).await;
    let token = join(&app, EMAIL).await;
    let id = order(&app, &pool, &token).await;
    // A later change of contact does not redirect an order that was already placed.
    let other = json!({"email": "someone@mail-check.in", "phone": PHONE});
    assert_eq!(call(&app, "PUT", "/api/contact", Some(&token), other).await.0, 200);
    assert_eq!(outbox(&pool).await, [(EMAIL.into(), Kind::Placed, id.clone())]);
    later(&pool, 300.0).await;
    assert_eq!(outbox(&pool).await, []);
    later(&pool, 100.0).await;
    assert_eq!(outbox(&pool).await, [(EMAIL.into(), Kind::Delivered, id.clone())]);
    later(&pool, 3600.0).await;
    assert_eq!(outbox(&pool).await, []);

    let (_, receipt) = call(&app, "GET", &format!("/api/receipts/{id}"), None, Value::Null).await;
    assert!(!receipt.to_string().contains(EMAIL) && !receipt.to_string().contains(PHONE));
}

#[sqlx::test]
async fn a_cancelled_order_is_never_called_delivered(pool: PgPool) {
    let app = app(&pool).await;
    let token = join(&app, EMAIL).await;
    let id = order(&app, &pool, &token).await;
    assert_eq!(outbox(&pool).await.len(), 1);
    let path = format!("/api/orders/{id}/cancel");
    assert_eq!(call(&app, "POST", &path, Some(&token), Value::Null).await.0, 200);
    later(&pool, 400.0).await;
    assert_eq!(outbox(&pool).await, []);
}

#[sqlx::test]
async fn a_failed_email_is_tried_again_later_but_not_for_ever(pool: PgPool) {
    let app = app(&pool).await;
    let token = join(&app, EMAIL).await;
    order(&app, &pool, &token).await;
    let tries = Mutex::new(0);
    let fail = async |permanent: bool| {
        let failing = |_: OrderMail| {
            *tries.lock().unwrap() += 1;
            ready(Err(SendError { permanent, reason: "test".into() }))
        };
        send_due(&pool, failing).await.unwrap()
    };
    fail(false).await;
    fail(false).await; // Too soon.
    assert_eq!(*tries.lock().unwrap(), 1);
    later(&pool, 100.0).await;
    fail(false).await;
    assert_eq!(*tries.lock().unwrap(), 2);
    later(&pool, 220.0).await;
    fail(true).await;
    later(&pool, 3600.0).await;
    // The first was refused for good. This one is the delivered email.
    assert_eq!(outbox(&pool).await.iter().map(|m| m.1).collect::<Vec<_>>(), [Kind::Delivered]);
}

#[sqlx::test]
async fn nobody_is_flooded_and_old_or_reserved_addresses_get_nothing(pool: PgPool) {
    let app = app(&pool).await;
    let reserved = join(&app, "e2e@example.com").await;
    order(&app, &pool, &reserved).await;
    assert_eq!(outbox(&pool).await, []);

    let token = join(&app, EMAIL).await;
    for _ in 0..22 {
        order(&app, &pool, &token).await;
    }
    assert_eq!(outbox(&pool).await.len(), 20);
    // Sending was off for a day: what was missed stays unsent.
    let late = join(&app, "late@mail-check.in").await;
    order(&app, &pool, &late).await;
    later(&pool, 90_000.0).await;
    assert!(outbox(&pool).await.iter().all(|m| m.0 != "late@mail-check.in"));
}

#[sqlx::test]
async fn an_outside_assistant_cannot_read_an_accounts_contact(pool: PgPool) {
    let app = app(&pool).await;
    let mut account = guest(EMAIL);
    account["password"] = json!("correct horse");
    let (status, body) = call(&app, "POST", "/api/auth/signup", None, account).await;
    assert_eq!(status, 201, "{body}");
    let session = body["token"].as_str();
    let (_, saved) = call(&app, "GET", "/api/contact", session, Value::Null).await;
    assert_eq!(saved["phone"], PHONE);
    let (_, made) = call(&app, "POST", "/api/mcp-token", session, Value::Null).await;
    let outside = made["token"].as_str();
    assert_eq!(call(&app, "GET", "/api/contact", outside, Value::Null).await.0, 401);
    let contact = json!({"email": EMAIL, "phone": PHONE});
    assert_eq!(call(&app, "PUT", "/api/contact", outside, contact).await.0, 401);
}
