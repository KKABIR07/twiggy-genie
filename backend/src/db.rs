use sqlx::{PgPool, postgres::PgPoolOptions};
use std::time::Duration;

const RESTAURANTS: &str = include_str!("../data/restaurants.json");
const DISHES: &str = include_str!("../data/dishes.json");

/// Connects and applies any pending migrations.
pub async fn connect(url: &str) -> Result<PgPool, Box<dyn std::error::Error + Send + Sync>> {
    let pool = PgPoolOptions::new()
        .max_connections(10)
        .acquire_timeout(Duration::from_secs(10))
        .connect(url)
        .await?;
    // An older release must still start after a rollback, when the database has newer migrations.
    sqlx::migrate!().set_ignore_missing(true).run(&pool).await?;
    Ok(pool)
}

/// Loads the contest dataset with its original ids. Safe to run repeatedly.
pub async fn seed(pool: &PgPool) -> Result<(), sqlx::Error> {
    let mut tx = pool.begin().await?;
    sqlx::query(
        "INSERT INTO restaurants
         SELECT * FROM jsonb_to_recordset($1::text::jsonb) AS r(
           id text, name text, city text, cuisine text, description text,
           lat float8, lng float8, rating float8, open_hours text, is_open bool, price_band int)
         ON CONFLICT (id) DO UPDATE SET
           name = EXCLUDED.name, city = EXCLUDED.city, cuisine = EXCLUDED.cuisine,
           description = EXCLUDED.description, lat = EXCLUDED.lat, lng = EXCLUDED.lng,
           rating = EXCLUDED.rating, open_hours = EXCLUDED.open_hours,
           is_open = EXCLUDED.is_open, price_band = EXCLUDED.price_band",
    )
    .bind(RESTAURANTS)
    .execute(&mut *tx)
    .await?;
    sqlx::query(
        "INSERT INTO dishes
         SELECT * FROM jsonb_to_recordset($1::text::jsonb) AS d(
           id text, restaurant_id text, name text, veg_type text, jain_friendly bool,
           spice_level int, allergens text[], price int, prep_minutes int, rating float8)
         ON CONFLICT (id) DO UPDATE SET
           restaurant_id = EXCLUDED.restaurant_id, name = EXCLUDED.name,
           veg_type = EXCLUDED.veg_type, jain_friendly = EXCLUDED.jain_friendly,
           spice_level = EXCLUDED.spice_level, allergens = EXCLUDED.allergens,
           price = EXCLUDED.price, prep_minutes = EXCLUDED.prep_minutes,
           rating = EXCLUDED.rating",
    )
    .bind(DISHES)
    .execute(&mut *tx)
    .await?;
    tx.commit().await
}
