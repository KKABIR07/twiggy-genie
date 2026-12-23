mod common;
use common::{app, call};
use serde_json::{Value, json};
use sqlx::PgPool;

#[sqlx::test]
async fn only_the_owner_rates_a_delivered_order_once(pool: PgPool) {
    let app = app(&pool).await;
    let mut tokens = Vec::new();
    for _ in 0..2 {
        let profile = json!({"diet": "nonveg", "allergens": [], "city": "Bengaluru"});
        let (_, body) = call(&app, "POST", "/api/eval/token", None, profile).await;
        tokens.push(body["token"].as_str().unwrap().to_string());
    }
    let (mine, other) = (Some(tokens[0].as_str()), Some(tokens[1].as_str()));
    call(&app, "POST", "/api/cart/items", mine, json!({"dish_id": "D0001"})).await;
    let (_, preview) = call(&app, "POST", "/api/orders/preview", mine, Value::Null).await;
    let confirm = json!({"confirmation_id": preview["confirmation_id"]});
    let (_, placed) = call(&app, "POST", "/api/orders", mine, confirm).await;
    let id = placed["order"]["order_id"].as_str().unwrap();
    let path = format!("/api/orders/{id}/feedback");
    let good = json!({"stars": 5, "comment": "  Crisp dosa \u{0}🙂 "});
    let age = async |seconds: f64| {
        sqlx::query("UPDATE orders SET placed_at = now() - make_interval(secs => $1)")
            .bind(seconds)
            .execute(&pool)
            .await
            .unwrap();
    };

    let (status, early) = call(&app, "POST", &path, mine, good.clone()).await;
    assert_eq!((status, &early["error"]["code"]), (422, &json!("NOT_DELIVERED")));
    age(361.0).await;
    assert_eq!(call(&app, "POST", &path, None, good.clone()).await.0, 401);
    assert_eq!(call(&app, "POST", &path, other, good.clone()).await.0, 404);
    for bad in [
        json!({"stars": 0}),
        json!({"stars": 6}),
        json!({"comment": "no stars"}),
        json!({"stars": 4, "comment": "é".repeat(501)}),
        json!({"stars": 4, "order_id": id}),
    ] {
        assert_eq!(call(&app, "POST", &path, mine, bad.clone()).await.0, 400, "{bad}");
    }
    assert_eq!(call(&app, "GET", "/api/feedback", mine, Value::Null).await.1, json!([]));

    let (status, saved) = call(&app, "POST", &path, mine, good).await;
    assert_eq!((status, &saved["comment"]), (200, &json!("Crisp dosa 🙂")));
    let longest = json!({"stars": 2, "comment": "é".repeat(500)});
    assert_eq!(call(&app, "POST", &path, mine, longest).await.0, 200);
    let (_, all) = call(&app, "GET", "/api/feedback", mine, Value::Null).await;
    assert_eq!((all.as_array().unwrap().len(), &all[0]["stars"]), (1, &json!(2)));
    assert_eq!(call(&app, "GET", "/api/feedback", other, Value::Null).await.1, json!([]));

    // Orders and receipts go to AI clients and to anyone with the link. Neither may carry it.
    for (path, token) in [("/api/orders".to_string(), mine), (format!("/api/receipts/{id}"), None)]
    {
        let (_, body) = call(&app, "GET", &path, token, Value::Null).await;
        assert!(!body.to_string().contains('é'), "{path}");
    }
}

#[sqlx::test]
async fn a_cancelled_order_cannot_be_rated(pool: PgPool) {
    let app = app(&pool).await;
    let profile = json!({"diet": "nonveg", "allergens": [], "city": "Bengaluru"});
    let (_, body) = call(&app, "POST", "/api/eval/token", None, profile).await;
    let t = body["token"].as_str();
    call(&app, "POST", "/api/cart/items", t, json!({"dish_id": "D0001"})).await;
    let (_, preview) = call(&app, "POST", "/api/orders/preview", t, Value::Null).await;
    let confirm = json!({"confirmation_id": preview["confirmation_id"]});
    let (_, placed) = call(&app, "POST", "/api/orders", t, confirm).await;
    let path = format!("/api/orders/{}", placed["order"]["order_id"].as_str().unwrap());
    assert_eq!(call(&app, "POST", &format!("{path}/cancel"), t, Value::Null).await.0, 200);
    let (_, refused) =
        call(&app, "POST", &format!("{path}/feedback"), t, json!({"stars": 5})).await;
    assert_eq!(refused["error"]["code"], "NOT_DELIVERED");
}
