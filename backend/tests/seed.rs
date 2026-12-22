use sqlx::PgPool;
use twiggy_backend::db;

async fn count(pool: &PgPool, sql: &'static str) -> i64 {
    sqlx::query_scalar(sql).fetch_one(pool).await.unwrap()
}

#[sqlx::test]
async fn seed_is_complete_and_repeatable(pool: PgPool) {
    db::seed(&pool).await.unwrap();
    db::seed(&pool).await.unwrap();

    assert_eq!(count(&pool, "SELECT count(*) FROM restaurants").await, 120);
    assert_eq!(
        count(&pool, "SELECT count(*) FROM restaurants WHERE NOT is_open").await,
        9
    );
    assert_eq!(count(&pool, "SELECT count(*) FROM dishes").await, 3000);

    let (restaurant, allergens): (String, Vec<String>) =
        sqlx::query_as("SELECT restaurant_id, allergens FROM dishes WHERE id = 'D0003'")
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(restaurant, "R001");
    assert_eq!(allergens, ["gluten", "tree_nut"]);
}
