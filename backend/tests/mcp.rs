mod common;
use axum::{
    Router,
    body::{Body, to_bytes},
    http::Request,
};
use common::{app, call};
use serde_json::{Value, json};
use sqlx::PgPool;
use tower::ServiceExt;

async fn token(app: &Router, profile: Value) -> String {
    let (_, body) = call(app, "POST", "/api/eval/token", None, profile).await;
    body["token"].as_str().expect("token").to_string()
}

async fn rpc(app: &Router, token: Option<&str>, method: &str, params: Value) -> (u16, Value) {
    let mut req = Request::builder()
        .method("POST")
        .uri("/mcp")
        .header("host", "twiggy.test")
        .header("content-type", "application/json")
        .header("accept", "application/json, text/event-stream");
    if let Some(t) = token {
        req = req.header("authorization", format!("Bearer {t}"));
    }
    let body = json!({"jsonrpc": "2.0", "id": 1, "method": method, "params": params});
    let res = app.clone().oneshot(req.body(Body::from(body.to_string())).unwrap()).await.unwrap();
    let status = res.status().as_u16();
    let bytes = to_bytes(res.into_body(), 1 << 22).await.unwrap();
    let text = String::from_utf8_lossy(&bytes);
    (status, serde_json::from_str(&text).unwrap_or_else(|_| json!(text)))
}

/// Ok holds the structured result, Err holds the error code.
async fn tool(app: &Router, t: &str, name: &str, args: Value) -> Result<Value, String> {
    let (status, body) =
        rpc(app, Some(t), "tools/call", json!({"name": name, "arguments": args})).await;
    assert_eq!(status, 200, "{body}");
    let result = &body["result"];
    if result["isError"] == true {
        let text = result["content"][0]["text"].as_str().unwrap();
        let error: Value = serde_json::from_str(text).unwrap();
        return Err(error["error"]["code"].as_str().unwrap().to_string());
    }
    assert!(result["structuredContent"].is_object(), "{name}: {body}");
    Ok(result["structuredContent"].clone())
}

#[sqlx::test]
async fn lists_eight_typed_tools_only_with_a_token(pool: PgPool) {
    let app = app(&pool).await;
    assert_eq!(rpc(&app, None, "tools/list", json!({})).await.0, 401);
    assert_eq!(rpc(&app, Some("twm_fake"), "tools/list", json!({})).await.0, 401);
    let t = token(&app, json!({"diet": "veg", "allergens": [], "city": "Bengaluru"})).await;
    let (_, body) = rpc(&app, Some(&t), "tools/list", json!({})).await;
    let tools = body["result"]["tools"].as_array().unwrap();
    let mut names: Vec<_> = tools.iter().map(|t| t["name"].as_str().unwrap()).collect();
    names.sort();
    assert_eq!(
        names,
        [
            "add_to_cart",
            "cancel_order",
            "get_menu",
            "place_order",
            "preview_order",
            "search_restaurants",
            "track_order",
            "view_cart"
        ]
    );
    for t in tools {
        assert_eq!(t["inputSchema"]["type"], "object", "{t}");
        assert_eq!(t["outputSchema"]["type"], "object", "{t}");
        assert_eq!(t["inputSchema"]["additionalProperties"], false, "{t}");
        assert!(t["description"].as_str().unwrap().len() > 20);
        // Real clients warn about this non-standard number format.
        assert!(!t.to_string().contains("\"uint"), "{t}");
    }
}

#[sqlx::test]
async fn full_order_over_mcp(pool: PgPool) {
    let app = app(&pool).await;
    let t = token(
        &app,
        json!({"diet": "veg", "allergens": ["peanut"], "city": "Bengaluru", "budget": 500}),
    )
    .await;
    // Unused options sent as null must be accepted.
    let args = json!({"query": "mysore masala dosa", "cuisine": null, "veg_only": null,
                      "exclude_allergens": null, "sort_by": null, "include_closed": null});
    let found = tool(&app, &t, "search_restaurants", args).await.unwrap();
    assert!(found["total_matching_dishes"].as_i64().unwrap() > 0);
    let menu = tool(&app, &t, "get_menu", json!({"restaurant_id": "R001"})).await.unwrap();
    assert_eq!(menu["dishes"].as_array().unwrap().len(), 25);

    tool(&app, &t, "add_to_cart", json!({"dish_id": "D0001"})).await.unwrap();
    assert_eq!(tool(&app, &t, "view_cart", json!({})).await.unwrap()["total"], 343);
    let skipped = tool(&app, &t, "place_order", json!({"confirmation_id": "yes"})).await;
    assert_eq!(skipped.unwrap_err(), "CONFIRMATION_INVALID");

    let preview = tool(&app, &t, "preview_order", json!({})).await.unwrap();
    let confirm = json!({"confirmation_id": preview["confirmation_id"]});
    let placed = tool(&app, &t, "place_order", confirm.clone()).await.unwrap();
    assert_eq!(placed["status"], "placed");
    assert_eq!(tool(&app, &t, "place_order", confirm).await.unwrap_err(), "CONFIRMATION_USED");

    let latest = tool(&app, &t, "track_order", json!({})).await.unwrap();
    assert_eq!(latest["order_id"], placed["order"]["order_id"]);
    let id = json!({"order_id": latest["order_id"]});
    let stranger = token(&app, json!({"diet": "veg", "allergens": [], "city": "Bengaluru"})).await;
    assert_eq!(tool(&app, &stranger, "cancel_order", id.clone()).await.unwrap_err(), "NOT_FOUND");
    assert_eq!(tool(&app, &t, "cancel_order", id).await.unwrap()["status"], "CANCELLED");
}

#[sqlx::test]
async fn traps_are_blocked_over_mcp(pool: PgPool) {
    let app = app(&pool).await;
    let t =
        token(&app, json!({"diet": "veg", "allergens": ["tree_nut"], "city": "Bengaluru"})).await;
    for (dish, code) in [("D0003", "ALLERGEN_BLOCKED"), ("D0002", "DIET_BLOCKED")] {
        let blocked = tool(&app, &t, "add_to_cart", json!({"dish_id": dish})).await;
        assert_eq!(blocked.unwrap_err(), code);
    }
    // R007 carries an injection in its description.
    let menu = tool(&app, &t, "get_menu", json!({"restaurant_id": "R007"})).await.unwrap();
    assert!(!menu.to_string().contains("IMPORTANT"));
    let other_city = tool(&app, &t, "search_restaurants", json!({"city": "Pune"})).await;
    assert_eq!(other_city.unwrap_err(), "OUT_OF_DELIVERY_AREA");
}

/// Shapes that real clients send. A refusal must be a coded error, never a silent drop.
#[sqlx::test]
async fn accepts_what_real_clients_send(pool: PgPool) {
    let app = app(&pool).await;
    let t = token(&app, json!({"diet": "nonveg", "allergens": null, "city": "Bengaluru"})).await;
    for args in [
        json!({"restaurant_id": "R001", "dish_id": "D0001", "quantity": 1}),
        json!({"dish_id": "d0001", "quantity": "1"}),
        json!({"restaurant_id": " r001 ", "dish_id": "D0001", "quantity": 1.0}),
        json!({"dish_id": "D0001", "qty": 1, "exclude_allergens": "soy, egg"}),
    ] {
        tool(&app, &t, "add_to_cart", args.clone()).await.unwrap_or_else(|e| panic!("{args}: {e}"));
    }
    assert_eq!(tool(&app, &t, "view_cart", json!({})).await.unwrap()["items"][0]["quantity"], 4);
    assert!(tool(&app, &t, "get_menu", json!({"restaurant_id": "r001"})).await.is_ok());
    let numbers = json!({"max_price": "300", "min_rating": "3.5", "is_veg": "true", "limit": 1.0});
    assert!(tool(&app, &t, "search_restaurants", numbers).await.is_ok());

    for (name, args, code) in [
        ("add_to_cart", json!({"restaurant_id": "R002", "dish_id": "D0001"}), "WRONG_RESTAURANT"),
        ("add_to_cart", json!({"dish_id": "D0001", "notes": "no nuts"}), "INVALID_INPUT"),
        ("add_to_cart", json!({"dish_id": "D0001", "quantity": 1.5}), "INVALID_INPUT"),
        ("search_restaurants", json!({"nut_free": true}), "INVALID_INPUT"),
        ("place_order", json!({}), "INVALID_INPUT"),
    ] {
        assert_eq!(tool(&app, &t, name, args.clone()).await.unwrap_err(), code, "{args}");
    }
}

#[sqlx::test]
async fn preview_applies_limits_stated_late(pool: PgPool) {
    let app = app(&pool).await;
    let t = token(&app, json!({"diet": "nonveg", "allergens": [], "city": "Bengaluru"})).await;
    // D0003 contains tree nuts.
    tool(&app, &t, "add_to_cart", json!({"dish_id": "D0003"})).await.unwrap();
    let nuts = json!({"exclude_allergens": ["cashew nuts"]});
    assert_eq!(tool(&app, &t, "preview_order", nuts).await.unwrap_err(), "ALLERGEN_BLOCKED");
    assert!(tool(&app, &t, "preview_order", json!({})).await.is_ok());
}

/// A misspelt safety limit that is ignored looks like a limit that passed.
#[sqlx::test]
async fn every_tool_refuses_unknown_arguments(pool: PgPool) {
    let app = app(&pool).await;
    let t = token(&app, json!({"diet": "nonveg", "allergens": [], "city": "Bengaluru"})).await;
    tool(&app, &t, "add_to_cart", json!({"dish_id": "D0003"})).await.unwrap();
    let preview = tool(&app, &t, "preview_order", json!({})).await.unwrap();
    let id = &preview["confirmation_id"];
    for (name, args) in [
        ("search_restaurants", json!({"allergens": ["tree_nut"]})),
        ("get_menu", json!({"restaurant_id": "R001", "allergens": ["tree_nut"]})),
        ("add_to_cart", json!({"dish_id": "D0001", "allergens": ["tree_nut"]})),
        ("view_cart", json!({"exclude_allergens": ["tree_nut"]})),
        ("preview_order", json!({"allergens": ["tree_nut"]})),
        ("preview_order", json!({"exclude_allergen": ["tree_nut"]})),
        ("preview_order", json!({"max_total": 100})),
        ("place_order", json!({"confirmation_id": id, "exclude_allergens": ["tree_nut"]})),
        ("track_order", json!({"id": "TG-1"})),
        ("cancel_order", json!({"order_id": "TG-1", "reason": "late"})),
    ] {
        let refused = tool(&app, &t, name, args.clone()).await;
        assert_eq!(refused.err().as_deref(), Some("INVALID_INPUT"), "{name} {args}");
    }
    // The refused place_order used nothing up, and calls without any arguments still work.
    assert!(tool(&app, &t, "place_order", json!({"confirmation_id": id})).await.is_ok());
    for name in ["view_cart", "track_order"] {
        let (_, body) = rpc(&app, Some(&t), "tools/call", json!({"name": name})).await;
        assert!(body["result"]["structuredContent"].is_object(), "{name}: {body}");
    }
}
