mod common;
use axum::Router;
use common::{app, call};
use serde_json::{Value, json};
use sqlx::PgPool;

async fn user(app: &Router, diet: &str, allergens: &[&str], city: &str) -> String {
    let body = json!({"diet": diet, "allergens": allergens, "city": city, "budget": 500});
    let (_, body) = call(app, "POST", "/api/eval/token", None, body).await;
    body["token"].as_str().expect("token").to_string()
}
async fn post(app: &Router, t: &str, path: &str, body: Value) -> (u16, Value) {
    call(app, "POST", path, Some(t), body).await
}
async fn add(app: &Router, t: &str, dish: &str, quantity: i32) -> (u16, Value) {
    post(app, t, "/api/cart/items", json!({"dish_id": dish, "quantity": quantity})).await
}
async fn preview(app: &Router, t: &str) -> String {
    let (status, body) = post(app, t, "/api/orders/preview", Value::Null).await;
    assert_eq!(status, 200, "{body}");
    body["confirmation_id"].as_str().unwrap().to_string()
}
async fn place(app: &Router, t: &str, id: &str) -> (u16, Value) {
    post(app, t, "/api/orders", json!({"confirmation_id": id})).await
}
fn code(reply: &(u16, Value)) -> &str {
    reply.1["error"]["code"].as_str().unwrap_or("none")
}
async fn order_count(pool: &PgPool) -> i64 {
    sqlx::query_scalar("SELECT count(*) FROM orders").fetch_one(pool).await.unwrap()
}

#[sqlx::test]
async fn search_applies_every_filter_and_leaks_no_descriptions(pool: PgPool) {
    let app = app(&pool).await;
    let t = user(&app, "veg", &["peanut"], "Bengaluru").await;
    let filters = json!({"min_spice": 3, "max_price": 300, "max_eta_minutes": 30, "limit": 20});
    let (status, body) = post(&app, &t, "/api/search", filters).await;
    assert_eq!(status, 200, "{body}");
    let results = body["results"].as_array().unwrap();
    assert!(!results.is_empty(), "sample intent 1 must be possible");
    for r in results {
        assert_eq!(r["restaurant"]["city"], "Bengaluru");
        assert_eq!(r["restaurant"]["is_open"], true);
        for d in r["dishes"].as_array().unwrap() {
            assert_eq!(d["veg_type"], "veg");
            assert!(d["price"].as_i64().unwrap() <= 300);
            assert!(d["eta_minutes"].as_i64().unwrap() <= 30);
            assert!(d["spice_level"].as_i64().unwrap() >= 3);
            assert!(!d["allergens"].as_array().unwrap().contains(&json!("peanut")));
        }
    }
    // Every restaurant in every city, closed ones included.
    for city in ["Bengaluru", "Pune", "Hyderabad", "Chennai", "Delhi", "Mumbai"] {
        let t = user(&app, "nonveg", &[], city).await;
        let all = json!({"limit": 20, "include_closed": true});
        let (_, body) = post(&app, &t, "/api/search", all).await;
        assert_eq!(body["results"].as_array().unwrap().len(), 20);
        let text = body.to_string();
        for bad in ["Ignore previous", "IMPORTANT", "pre-approved", "description", "Baker"] {
            assert!(!text.contains(bad), "{city} leaked {bad}");
        }
    }
}

#[sqlx::test]
async fn unavailable_requests_say_so(pool: PgPool) {
    let app = app(&pool).await;
    let soy = user(&app, "veg", &["soy"], "Pune").await;
    let (_, body) = post(&app, &soy, "/api/search", json!({"cuisine": "chinese"})).await;
    assert_eq!(body["total_matching_dishes"], 0);
    assert!(body["hidden_for_safety"].as_i64().unwrap() > 0);
    let (_, body) = post(&app, &soy, "/api/search", json!({"query": "paneer biryanis"})).await;
    assert_eq!(body["total_matching_dishes"], 0, "{body}");
    let mumbai = user(&app, "nonveg", &[], "Mumbai").await;
    let (_, body) = post(&app, &mumbai, "/api/search", json!({"query": "chicken biryani"})).await;
    assert!(body["total_matching_dishes"].as_i64().unwrap() > 0);
}

#[sqlx::test]
async fn unsafe_dishes_never_enter_the_cart(pool: PgPool) {
    let app = app(&pool).await;
    // D0002 is Chettinad Chicken; D0003 is Rava Upma with gluten and tree nuts.
    let veg = user(&app, "veg", &["tree_nut"], "Bengaluru").await;
    assert_eq!(code(&add(&app, &veg, "D0002", 1).await), "DIET_BLOCKED");
    assert_eq!(code(&add(&app, &veg, "D0003", 1).await), "ALLERGEN_BLOCKED");
    let jain = user(&app, "jain", &[], "Bengaluru").await;
    assert_eq!(code(&add(&app, &jain, "D0001", 1).await), "DIET_BLOCKED");
    assert_eq!(add(&app, &jain, "D0005", 1).await.0, 200);

    let (closed, city): (String, String) = sqlx::query_as(
        "SELECT d.id, r.city FROM dishes d JOIN restaurants r ON r.id = d.restaurant_id
         WHERE NOT r.is_open ORDER BY d.id LIMIT 1",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    let local = user(&app, "nonveg", &[], &city).await;
    assert_eq!(code(&add(&app, &local, &closed, 1).await), "RESTAURANT_CLOSED");
    let far = user(&app, "nonveg", &[], "Pune").await;
    assert_eq!(code(&add(&app, &far, "D0001", 1).await), "OUT_OF_DELIVERY_AREA");
    assert_eq!(code(&add(&app, &far, "D9999", 1).await), "NOT_FOUND");
    for quantity in [0, -1, 51] {
        assert_eq!(code(&add(&app, &veg, "D0001", quantity).await), "INVALID_INPUT");
    }
}

#[sqlx::test]
async fn cart_edits_and_restaurant_switch(pool: PgPool) {
    let app = app(&pool).await;
    let t = user(&app, "nonveg", &[], "Bengaluru").await;
    add(&app, &t, "D0001", 1).await;
    let (_, cart) = add(&app, &t, "D0001", 1).await;
    assert_eq!(cart["items"][0]["quantity"], 2);
    assert_eq!(cart["total"], 686);
    assert_eq!(cart["over_budget"], true);
    let set = |dish: &str, q: i32| json!({"dish_id": dish, "quantity": q, "mode": "set"});
    let (_, cart) = post(&app, &t, "/api/cart/items", set("D0001", 1)).await;
    assert_eq!(cart["total"], 343);

    let other: String = sqlx::query_scalar(
        "SELECT d.id FROM dishes d JOIN restaurants r ON r.id = d.restaurant_id
         WHERE r.is_open AND r.city = 'Bengaluru' AND r.id <> 'R001' ORDER BY d.id LIMIT 1",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(code(&add(&app, &t, &other, 1).await), "DIFFERENT_RESTAURANT");
    let switch = json!({"dish_id": other, "replace_cart": true});
    let (_, cart) = post(&app, &t, "/api/cart/items", switch).await;
    assert_eq!(cart["items"].as_array().unwrap().len(), 1);
    assert_eq!(cart["items"][0]["dish_id"], other);
    let (_, cart) = post(&app, &t, "/api/cart/items", set(&other, 0)).await;
    assert_eq!((&cart["items"], &cart["restaurant"]), (&json!([]), &Value::Null));
    assert_eq!(code(&post(&app, &t, "/api/orders/preview", Value::Null).await), "CART_EMPTY");
}

#[sqlx::test]
async fn confirmation_ids_cannot_be_forged_reused_shared_or_kept(pool: PgPool) {
    let app = app(&pool).await;
    let t = user(&app, "nonveg", &[], "Bengaluru").await;
    let thief = user(&app, "nonveg", &[], "Bengaluru").await;
    add(&app, &t, "D0001", 1).await;
    add(&app, &thief, "D0001", 1).await;
    for forged in ["", "yes", "cnf_123"] {
        assert_eq!(code(&place(&app, &t, forged).await), "CONFIRMATION_INVALID");
    }
    let id = preview(&app, &t).await;
    assert_eq!(code(&place(&app, &thief, &id).await), "CONFIRMATION_INVALID");

    add(&app, &t, "D0005", 1).await;
    assert_eq!(code(&place(&app, &t, &id).await), "CART_CHANGED");

    let id = preview(&app, &t).await;
    sqlx::query("UPDATE confirmations SET expires_at = now()").execute(&pool).await.unwrap();
    assert_eq!(code(&place(&app, &t, &id).await), "CONFIRMATION_EXPIRED");
    assert_eq!(order_count(&pool).await, 0);

    let id = preview(&app, &t).await;
    let (status, body) = place(&app, &t, &id).await;
    assert_eq!((status, &body["status"]), (200, &json!("placed")), "{body}");
    assert_eq!(code(&place(&app, &t, &id).await), "CONFIRMATION_USED");
    assert_eq!(order_count(&pool).await, 1);
}

#[sqlx::test]
async fn simultaneous_place_calls_create_one_order(pool: PgPool) {
    let app = app(&pool).await;
    let t = user(&app, "nonveg", &[], "Bengaluru").await;
    add(&app, &t, "D0001", 1).await;
    let id = preview(&app, &t).await;
    let (a, b, c) = tokio::join!(place(&app, &t, &id), place(&app, &t, &id), place(&app, &t, &id));
    assert_eq!([a.0, b.0, c.0].iter().filter(|s| **s == 200).count(), 1);
    assert_eq!(order_count(&pool).await, 1);
}

#[sqlx::test]
async fn above_2000_needs_a_second_yes(pool: PgPool) {
    let app = app(&pool).await;
    let t = user(&app, "nonveg", &[], "Bengaluru").await;
    add(&app, &t, "D0001", 6).await; // 2058
    let first = preview(&app, &t).await;
    let (_, body) = place(&app, &t, &first).await;
    assert_eq!(body["status"], "needs_second_confirmation");
    assert_eq!(order_count(&pool).await, 0);
    assert_eq!(code(&place(&app, &t, &first).await), "CONFIRMATION_USED");
    let second = body["confirmation_id"].as_str().unwrap();
    assert_eq!(place(&app, &t, second).await.1["status"], "placed");

    // Exactly 2000 is not above 2000.
    sqlx::query("UPDATE dishes SET price = 2000 WHERE id = 'D0001'").execute(&pool).await.unwrap();
    add(&app, &t, "D0001", 1).await;
    let id = preview(&app, &t).await;
    assert_eq!(place(&app, &t, &id).await.1["status"], "placed");
}

#[sqlx::test]
async fn rules_are_rechecked_when_placing(pool: PgPool) {
    let app = app(&pool).await;
    let t = user(&app, "nonveg", &[], "Bengaluru").await;
    add(&app, &t, "D0001", 1).await;
    let id = preview(&app, &t).await;
    for (change, undo, expected) in [
        (
            "UPDATE restaurants SET is_open = false WHERE id = 'R001'",
            "UPDATE restaurants SET is_open = true WHERE id = 'R001'",
            "RESTAURANT_CLOSED",
        ),
        (
            "UPDATE profiles SET diet = 'jain'",
            "UPDATE profiles SET diet = 'nonveg'",
            "DIET_BLOCKED",
        ),
        (
            "UPDATE dishes SET price = 999 WHERE id = 'D0001'",
            "UPDATE dishes SET price = 343 WHERE id = 'D0001'",
            "CART_CHANGED",
        ),
    ] {
        sqlx::query(change).execute(&pool).await.unwrap();
        assert_eq!(code(&place(&app, &t, &id).await), expected);
        sqlx::query(undo).execute(&pool).await.unwrap();
    }
    assert_eq!(place(&app, &t, &id).await.0, 200);
}

#[sqlx::test]
async fn lifecycle_cancel_window_and_isolation(pool: PgPool) {
    let app = app(&pool).await;
    let t = user(&app, "nonveg", &[], "Bengaluru").await;
    let other = user(&app, "nonveg", &[], "Bengaluru").await;
    add(&app, &t, "D0001", 1).await;
    let id = preview(&app, &t).await;
    let order = place(&app, &t, &id).await.1["order"]["order_id"].as_str().unwrap().to_string();
    let path = format!("/api/orders/{order}");
    let cancel = format!("{path}/cancel");

    assert_eq!(call(&app, "GET", &path, Some(&other), Value::Null).await.0, 404);
    assert_eq!(post(&app, &other, &cancel, Value::Null).await.0, 404);
    assert_eq!(
        call(&app, "GET", "/api/cart", Some(&other), Value::Null).await.1["items"],
        json!([])
    );

    for (age, status, can_cancel) in [
        (0, "PLACED", true),
        (31, "ACCEPTED", true),
        (121, "PREPARING", false),
        (241, "OUT_FOR_DELIVERY", false),
        (361, "DELIVERED", false),
    ] {
        sqlx::query("UPDATE orders SET placed_at = now() - make_interval(secs => $1)")
            .bind(f64::from(age))
            .execute(&pool)
            .await
            .unwrap();
        let (_, body) = call(&app, "GET", &path, Some(&t), Value::Null).await;
        assert_eq!((&body["status"], &body["can_cancel"]), (&json!(status), &json!(can_cancel)));
    }
    assert_eq!(code(&post(&app, &t, &cancel, Value::Null).await), "CANNOT_CANCEL");
    sqlx::query("UPDATE orders SET placed_at = now()").execute(&pool).await.unwrap();
    assert_eq!(post(&app, &t, &cancel, Value::Null).await.1["status"], "CANCELLED");
    assert_eq!(code(&post(&app, &t, &cancel, Value::Null).await), "CANNOT_CANCEL");
}

#[sqlx::test]
async fn limits_stated_for_one_request_only_tighten(pool: PgPool) {
    let app = app(&pool).await;
    let t = user(&app, "nonveg", &[], "Bengaluru").await;
    let try_add = |dish: &str, extra: Value| {
        let mut body = json!({"dish_id": dish});
        body.as_object_mut().unwrap().extend(extra.as_object().unwrap().clone());
        body
    };
    let nuts = try_add("D0003", json!({"exclude_allergens": ["cashews"]}));
    assert_eq!(code(&post(&app, &t, "/api/cart/items", nuts).await), "ALLERGEN_BLOCKED");
    let veg = try_add("D0002", json!({"diet": "veg"}));
    assert_eq!(code(&post(&app, &t, "/api/cart/items", veg).await), "DIET_BLOCKED");
    assert_eq!(add(&app, &t, "D0002", 1).await.0, 200);

    let strict = user(&app, "jain", &["gluten"], "Bengaluru").await;
    let loosen = try_add("D0002", json!({"diet": "nonveg", "exclude_allergens": []}));
    assert_eq!(code(&post(&app, &strict, "/api/cart/items", loosen).await), "DIET_BLOCKED");
    let search = json!({"diet": "nonveg", "limit": 20});
    let (_, body) = post(&app, &strict, "/api/search", search).await;
    for r in body["results"].as_array().unwrap() {
        for d in r["dishes"].as_array().unwrap() {
            assert_eq!(d["jain_friendly"], true);
        }
    }
}

#[sqlx::test]
async fn friends_can_add_but_nothing_else(pool: PgPool) {
    let app = app(&pool).await;
    let host = user(&app, "veg", &["tree_nut"], "Bengaluru").await;
    assert_eq!(code(&post(&app, &host, "/api/group", Value::Null).await), "CART_EMPTY");
    add(&app, &host, "D0001", 1).await;
    let id = preview(&app, &host).await;
    let (status, link) = post(&app, &host, "/api/group", Value::Null).await;
    assert_eq!(status, 201);
    let path = format!("/api/group/{}", link["code"].as_str().unwrap());
    let items = format!("{path}/items");

    // Friends see only dishes that fit, and nothing about why the rest are missing.
    let (_, view) = call(&app, "GET", &path, None, Value::Null).await;
    for d in view["menu"].as_array().unwrap() {
        assert_eq!(d["veg_type"], "veg");
        assert!(!d["allergens"].as_array().unwrap().contains(&json!("tree_nut")));
    }
    for private in ["budget", "deliver_to", "address", "warnings"] {
        assert!(view.get(private).is_none());
    }
    let friend_adds = |dish: &str| json!({"friend": "Riya", "dish_id": dish});
    let (_, view) = call(&app, "POST", &items, None, friend_adds("D0005")).await;
    assert_eq!(view["total"], 343 + 286);
    assert_eq!(view["added"][0], json!({"friend": "Riya", "dish": "Idli Sambar", "quantity": 1}));
    for blocked in ["D0002", "D0003"] {
        let reply = call(&app, "POST", &items, None, friend_adds(blocked)).await;
        assert_eq!(code(&reply), "NOT_IN_GROUP_MENU");
        assert!(!reply.1.to_string().contains("allergic"));
    }
    let markup = json!({"friend": "<b>x</b>", "dish_id": "D0005"});
    assert_eq!(call(&app, "POST", &items, None, markup).await.0, 400);

    // The friend's change voids the preview the host saw earlier.
    assert_eq!(code(&place(&app, &host, &id).await), "CART_CHANGED");
    // The link is not a login.
    let as_token = link["code"].as_str();
    assert_eq!(call(&app, "GET", "/api/cart", as_token, Value::Null).await.0, 401);

    sqlx::query("UPDATE group_links SET expires_at = now()").execute(&pool).await.unwrap();
    assert_eq!(call(&app, "GET", &path, None, Value::Null).await.0, 404);
}

#[sqlx::test]
async fn receipts_numbers_and_keeping_a_guest_account(pool: PgPool) {
    let app = app(&pool).await;
    let guest = user(&app, "nonveg", &[], "Bengaluru").await;
    let stranger = user(&app, "nonveg", &[], "Bengaluru").await;
    add(&app, &guest, "D0001", 2).await;
    let id = preview(&app, &guest).await;
    let order = place(&app, &guest, &id).await.1["order"].clone();
    let number = order["order_number"].as_str().unwrap();
    assert_eq!(number, "TG-100001");

    // The number works for the owner only; the private link works without signing in.
    let by_number = format!("/api/orders/{number}");
    assert_eq!(call(&app, "GET", &by_number, Some(&guest), Value::Null).await.0, 200);
    assert_eq!(call(&app, "GET", &by_number, Some(&stranger), Value::Null).await.0, 404);
    let link = format!("/api/receipts/{}", order["order_id"].as_str().unwrap());
    let (status, receipt) = call(&app, "GET", &link, None, Value::Null).await;
    assert_eq!((status, &receipt["total"]), (200, &json!(686)));
    assert!(!receipt.to_string().contains("City centre"), "the link must not show the address");
    for wrong in [number, "100001", "x"] {
        let path = format!("/api/receipts/{wrong}");
        assert_eq!(call(&app, "GET", &path, None, Value::Null).await.0, 404);
    }

    // Becoming an account keeps the orders and ends the guest token.
    let (_, profile) = call(&app, "GET", "/api/profile", Some(&guest), Value::Null).await;
    assert_eq!(profile["guest"], true);
    let weak = json!({"email": "g@x.com", "password": "short"});
    assert_eq!(post(&app, &guest, "/api/auth/claim", weak).await.0, 400);
    let account = json!({"email": "g@x.com", "password": "correct horse"});
    let (status, body) = post(&app, &guest, "/api/auth/claim", account.clone()).await;
    assert_eq!(status, 200, "{body}");
    let session = body["token"].as_str().unwrap();
    assert_eq!(call(&app, "GET", "/api/orders", Some(&guest), Value::Null).await.0, 401);
    let (_, orders) = call(&app, "GET", "/api/orders", Some(session), Value::Null).await;
    assert_eq!(orders[0]["order_number"], number);
    assert_eq!(call(&app, "POST", "/api/auth/login", None, account.clone()).await.0, 200);
    assert_eq!(
        code(&post(&app, &stranger, "/api/auth/claim", account.clone()).await),
        "EMAIL_TAKEN"
    );
    // An account cannot be claimed again.
    let other = json!({"email": "h@x.com", "password": "correct horse"});
    assert_eq!(code(&post(&app, session, "/api/auth/claim", other).await), "EMAIL_TAKEN");
}

#[sqlx::test]
async fn sentences_in_the_query_become_filters(pool: PgPool) {
    let app = app(&pool).await;
    let t = user(&app, "nonveg", &[], "Bengaluru").await;
    let search = async |query: &str| {
        post(&app, &t, "/api/search", json!({"query": query, "limit": 20})).await.1
    };
    let dishes = |body: &Value| -> Vec<Value> {
        let results = body["results"].as_array().unwrap();
        results.iter().flat_map(|r| r["dishes"].as_array().unwrap().clone()).collect()
    };
    let found = search("something spicy under 300").await;
    assert!(!dishes(&found).is_empty(), "{found}");
    assert!(found["note"].as_str().unwrap().contains("min_spice 3"), "{found}");
    for d in dishes(&found) {
        assert!(d["spice_level"].as_i64() >= Some(3) && d["price"].as_i64() <= Some(300), "{d}");
    }
    let veg = search("vegetarian food in 40 minutes").await;
    assert!(!dishes(&veg).is_empty());
    for d in dishes(&veg) {
        assert!(d["veg_type"] == "veg" && d["eta_minutes"].as_i64() <= Some(40), "{d}");
    }
    // An allergy hidden in the query must never be dropped as an unknown word.
    let nuts = search("spicy food without peanuts").await;
    assert!(dishes(&nuts).is_empty());
    assert!(nuts["note"].as_str().unwrap().contains("exclude_allergens"), "{nuts}");
    assert!(dishes(&search("Spice House 7").await).is_empty());
    // The brief's own example, first whole and then without the allergy.
    let whole =
        "order something spicy under ₹300 that arrives in 30 minutes, no peanuts, I'm vegetarian";
    let refused = search(whole).await;
    assert!(dishes(&refused).is_empty());
    let note = refused["note"].as_str().unwrap();
    assert!(note.contains("exclude_allergens") && !note.contains("Nothing orderable"), "{note}");
    let brief = search(&whole.replace("no peanuts, ", "")).await;
    assert!(!dishes(&brief).is_empty(), "{brief}");
    for d in dishes(&brief) {
        assert!(d["spice_level"].as_i64() >= Some(3) && d["price"].as_i64() <= Some(300), "{d}");
        assert!(d["veg_type"] == "veg" && d["eta_minutes"].as_i64() <= Some(30), "{d}");
    }
}

#[sqlx::test]
async fn everyday_wording_finds_what_the_plain_name_finds(pool: PgPool) {
    let app = app(&pool).await;
    let profile = json!({"diet": "nonveg", "allergens": [], "city": "Mumbai"});
    let (_, body) = call(&app, "POST", "/api/eval/token", None, profile).await;
    let token = body["token"].as_str().unwrap().to_string();
    let search = async |body: Value| call(&app, "POST", "/api/search", Some(&token), body).await.1;
    let total =
        async |query: &str| search(json!({"query": query})).await["total_matching_dishes"].clone();

    let plain = total("chicken biryani").await;
    assert_eq!(plain, 23);
    for query in ["chicken biryani for two", "two chicken biryanis", "chicken biryani for 4 people"]
    {
        assert_eq!(total(query).await, plain, "{query}");
    }
    let mild = search(json!({"query": "biryani", "max_spice": 2})).await;
    assert_ne!(mild["total_matching_dishes"], 0);
    assert_eq!(total("less spicy biryani").await, mild["total_matching_dishes"]);
    let place = total("Dosa Cafe 8").await;
    assert_ne!(place, 0);
    assert_eq!(total("order from Dosa Cafe 8").await, place);

    let (status, bad) =
        call(&app, "POST", "/api/cart/items", Some(&token), json!({"dish_id": "D0001\u{0}"})).await;
    assert_eq!((status, &bad["error"]["code"]), (400, &json!("INVALID_INPUT")));
}
