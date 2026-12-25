//! Search, carts and orders. The REST API and the MCP server both call these functions,
//! so neither can skip a rule.

use crate::{
    auth::{hash_secret, random_secret},
    contact,
    error::AppError,
    profile::{self, Profile},
    rules::{self, DishFacts, MAX_QUANTITY, SECOND_CONFIRMATION_ABOVE},
};
use chrono::{DateTime, Duration, Utc};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use sqlx::{FromRow, PgConnection, PgPool};
use uuid::Uuid;

const CONFIRMATION_MINUTES: i64 = 10;
const DISHES_PER_RESTAURANT: usize = 5;

// ---------- menus and search ----------

#[derive(Debug, FromRow)]
struct DishRow {
    id: String,
    restaurant_id: String,
    name: String,
    veg_type: String,
    jain_friendly: bool,
    spice_level: i32,
    allergens: Vec<String>,
    price: i32,
    prep_minutes: i32,
    rating: f64,
}

impl DishRow {
    fn facts(&self) -> DishFacts<'_> {
        DishFacts {
            name: &self.name,
            veg_type: &self.veg_type,
            jain_friendly: self.jain_friendly,
            allergens: &self.allergens,
        }
    }

    fn view(&self, profile: &Profile, travel: i32) -> Dish {
        let blocked = rules::check(profile, &self.facts()).err();
        Dish {
            id: self.id.clone(),
            name: self.name.clone(),
            veg_type: self.veg_type.clone(),
            jain_friendly: self.jain_friendly,
            spice_level: self.spice_level,
            allergens: self.allergens.clone(),
            price: self.price,
            rating: self.rating,
            prep_minutes: self.prep_minutes,
            eta_minutes: self.prep_minutes + travel,
            allowed_for_you: blocked.is_none(),
            blocked_reason: blocked.map(|b| b.reason),
        }
    }
}

/// The description column is deliberately absent: it is untrusted text.
#[derive(Debug, FromRow)]
struct RestaurantRow {
    id: String,
    name: String,
    city: String,
    cuisine: String,
    lat: f64,
    lng: f64,
    rating: f64,
    open_hours: String,
    is_open: bool,
    price_band: i32,
}

const RESTAURANT_COLUMNS: &str =
    "SELECT id, name, city, cuisine, lat, lng, rating, open_hours, is_open, price_band
     FROM restaurants WHERE id = $1";

impl RestaurantRow {
    fn travel(&self, profile: &Profile) -> i32 {
        rules::travel_minutes((self.lat, self.lng), (profile.lat, profile.lng))
    }

    fn view(&self, profile: &Profile) -> Restaurant {
        Restaurant {
            id: self.id.clone(),
            name: self.name.clone(),
            city: self.city.clone(),
            cuisine: self.cuisine.clone(),
            rating: self.rating,
            open_hours: self.open_hours.clone(),
            is_open: self.is_open,
            price_band: self.price_band,
            travel_minutes: self.travel(profile),
        }
    }
}

#[derive(Debug, Clone, Serialize, JsonSchema)]
pub struct Restaurant {
    pub id: String,
    pub name: String,
    pub city: String,
    pub cuisine: String,
    pub rating: f64,
    pub open_hours: String,
    /// Closed restaurants cannot take orders.
    pub is_open: bool,
    /// 1 (cheap) to 4 (expensive).
    pub price_band: i32,
    pub travel_minutes: i32,
}

#[derive(Debug, Clone, Serialize, JsonSchema)]
pub struct Dish {
    pub id: String,
    pub name: String,
    /// veg, egg or nonveg.
    pub veg_type: String,
    pub jain_friendly: bool,
    /// 0 (none) to 5 (very hot).
    pub spice_level: i32,
    pub allergens: Vec<String>,
    /// Rupees.
    pub price: i32,
    pub rating: f64,
    pub prep_minutes: i32,
    /// Preparation plus travel to the user's address.
    pub eta_minutes: i32,
    /// False when the user's diet or allergens rule this dish out. It cannot be ordered.
    pub allowed_for_you: bool,
    pub blocked_reason: Option<String>,
}

#[derive(Debug, Clone, Copy, Default, Deserialize, JsonSchema)]
#[serde(rename_all = "snake_case")]
#[schemars(inline)]
pub enum SortBy {
    #[default]
    Rating,
    Price,
    Eta,
}

#[derive(Debug, Clone, Default, Deserialize, JsonSchema)]
#[serde(default, deny_unknown_fields)]
pub struct SearchInput {
    /// Dish or restaurant name, such as "paneer biryani". Leave out for general browsing.
    pub query: Option<String>,
    /// Leave out: only the city in the user's profile can be searched.
    pub city: Option<String>,
    /// One of: South Indian, North Indian, Chinese, Biryani, Street Food, Healthy, Desserts, Seafood.
    pub cuisine: Option<String>,
    /// Only vegetarian dishes. The user's own diet is always applied as well.
    #[serde(alias = "veg", alias = "is_veg")]
    pub veg_only: Option<bool>,
    /// Highest price of one dish, in rupees.
    pub max_price: Option<i32>,
    /// Lowest restaurant rating, 0 to 5.
    pub min_rating: Option<f64>,
    /// Longest total delivery time in minutes.
    #[serde(alias = "max_eta")]
    pub max_eta_minutes: Option<i32>,
    /// Lowest spice level, 0 to 5. Use 3 or more for "spicy".
    pub min_spice: Option<i32>,
    /// Highest spice level, 0 to 5. Use 1 for "mild" or "light".
    pub max_spice: Option<i32>,
    /// Stricter diet for this request: veg, jain or eggetarian. Cannot loosen the profile.
    pub diet: Option<String>,
    /// Extra allergens to avoid for this request, on top of the user's profile.
    pub exclude_allergens: Option<Vec<String>>,
    /// Also list closed restaurants. They still cannot take orders.
    pub include_closed: Option<bool>,
    /// "rating" (default), "price" or "eta".
    pub sort_by: Option<SortBy>,
    /// Number of restaurants to return, 1 to 20. Default 8.
    pub limit: Option<i32>,
}

#[derive(Debug, Serialize, JsonSchema)]
pub struct RestaurantMatch {
    pub restaurant: Restaurant,
    /// Best matching dishes that the user is allowed to order.
    pub dishes: Vec<Dish>,
}

#[derive(Debug, Serialize, JsonSchema)]
pub struct SearchResults {
    pub city: String,
    pub results: Vec<RestaurantMatch>,
    /// All orderable dishes that matched, including ones not shown.
    pub total_matching_dishes: i32,
    /// Dishes that matched the request but were removed for the user's diet or allergens.
    pub hidden_for_safety: i32,
    /// Explains an empty or reduced result.
    pub note: Option<String>,
}

/// Lowercase words, with a plural "s" removed so "biryanis" finds "Biryani".
fn words(text: &str) -> Vec<String> {
    text.to_lowercase()
        .split(|c: char| !c.is_alphanumeric())
        .filter(|w| !w.is_empty())
        .map(|w| if w.len() > 3 { w.trim_end_matches('s') } else { w }.to_string())
        .collect()
}

fn contains_all(text: &str, wanted: &[String]) -> bool {
    let have = words(text);
    wanted.iter().all(|w| have.iter().any(|h| h.starts_with(w.as_str())))
}

/// How to read search text that matched no name.
enum Sentence {
    Plain,
    /// Words such as "without peanuts". Never guessed at or dropped.
    StatesAllergy,
    /// Filters, the remaining words to search for, and what was understood.
    Filters(Box<SearchInput>, Vec<String>, String),
}

/// Some clients put the whole request in `query`: "something spicy under 300".
fn read_sentence(input: &SearchInput) -> Sentence {
    const FILLER: [&str; 42] = [
        "a",
        "am",
        "an",
        "and",
        "any",
        "arrive",
        "arriving",
        "best",
        "can",
        "deliver",
        "delivered",
        "dish",
        "dishe",
        "find",
        "food",
        "for",
        "from",
        "get",
        "good",
        "i",
        "in",
        "item",
        "ll",
        "lunch",
        "m",
        "dinner",
        "meal",
        "me",
        "nice",
        "option",
        "order",
        "please",
        "rupee",
        "r",
        "some",
        "something",
        "that",
        "the",
        "to",
        "want",
        "with",
        "rs",
    ];
    const NUMBERS: [&str; 10] =
        ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
    let all = words(input.query.as_deref().unwrap_or_default());
    if all.iter().any(|w| {
        matches!(w.as_str(), "no" | "not" | "without" | "avoid" | "free" | "allergic" | "allergy")
    }) {
        return Sentence::StatesAllergy;
    }
    let mut filters = input.clone();
    let mut rest = Vec::new();
    let mut meaning = Vec::new();
    let mut i = 0;
    while i < all.len() {
        let number = all.get(i + 1).and_then(|n| n.parse::<i32>().ok());
        let minutes = all.get(i + 2).is_some_and(|w| w.starts_with("min"));
        match (all[i].as_str(), number) {
            ("under" | "below" | "within" | "in", Some(n)) if minutes => {
                filters.max_eta_minutes = Some(filters.max_eta_minutes.map_or(n, |m| m.min(n)));
                meaning.push(format!("max_eta_minutes {n}"));
                i += 2;
            }
            ("under" | "below" | "within", Some(n)) => {
                filters.max_price = Some(filters.max_price.map_or(n, |m| m.min(n)));
                meaning.push(format!("max_price {n}"));
                i += 1;
            }
            // "for two", "for 4 people". Other digits stay: "Dosa Cafe 8" is a name.
            ("for", Some(_)) => {
                i += 1;
                if all.get(i + 1).is_some_and(|w| w == "people" || w == "person") {
                    i += 1;
                }
            }
            // `words` cuts "less" short, as if it were a plural.
            ("le", _) if all.get(i + 1).is_some_and(|w| w == "spicy" || w == "hot") => {
                filters.max_spice = Some(filters.max_spice.map_or(2, |m| m.min(2)));
                meaning.push("max_spice 2".into());
                i += 1;
            }
            ("spicy" | "hot", _) => {
                filters.min_spice = Some(filters.min_spice.map_or(3, |m| m.max(3)));
                meaning.push("min_spice 3".into());
            }
            ("mild" | "light", _) => {
                filters.max_spice = Some(filters.max_spice.map_or(1, |m| m.min(1)));
                meaning.push("max_spice 1".into());
            }
            ("veg" | "vegetarian", _) => {
                filters.veg_only = Some(true);
                meaning.push("veg_only".into());
            }
            ("jain", _) => {
                filters.diet = Some("jain".into());
                meaning.push("diet jain".into());
            }
            (word, _) if FILLER.contains(&word) || NUMBERS.contains(&word) => {}
            (word, _) => rest.push(word.to_string()),
        }
        i += 1;
    }
    if rest.len() == all.len() {
        return Sentence::Plain;
    }
    if !rest.is_empty() {
        meaning.push(format!("the name \"{}\"", rest.join(" ")));
    }
    if meaning.is_empty() {
        meaning.push("a general request".into());
    }
    Sentence::Filters(Box::new(filters), rest, meaning.join(", "))
}

pub async fn search(
    pool: &PgPool,
    user: Uuid,
    input: SearchInput,
) -> Result<SearchResults, AppError> {
    let mut conn = pool.acquire().await?;
    let profile = profile::load(&mut conn, user).await?;
    let same_city = |c: &str| {
        let c = c.trim();
        c.is_empty()
            || c.eq_ignore_ascii_case(&profile.city)
            || (c.eq_ignore_ascii_case("bangalore") && profile.city == "Bengaluru")
    };
    if !input.city.as_deref().is_none_or(same_city) {
        return Err(AppError::rule(
            "OUT_OF_DELIVERY_AREA",
            format!(
                "The user's address is in {}, so only that city can be searched.",
                profile.city
            ),
        ));
    }
    // A city has about 20 restaurants and 500 dishes, so filtering here stays simple and fast.
    let restaurants: Vec<RestaurantRow> = sqlx::query_as(
        "SELECT id, name, city, cuisine, lat, lng, rating, open_hours, is_open, price_band
         FROM restaurants WHERE city = $1 ORDER BY id",
    )
    .bind(&profile.city)
    .fetch_all(&mut *conn)
    .await?;
    let dishes: Vec<DishRow> = sqlx::query_as(
        "SELECT d.* FROM dishes d JOIN restaurants r ON r.id = d.restaurant_id
         WHERE r.city = $1 ORDER BY d.id",
    )
    .bind(&profile.city)
    .fetch_all(&mut *conn)
    .await?;
    drop(conn);

    let query = words(input.query.as_deref().unwrap_or_default());
    let (mut limits, mut found) = find(&profile, &input, &query, &restaurants, &dishes)?;
    let mut notes = Vec::new();
    let mut searched = true;
    if found.total + found.hidden + found.closed == 0 {
        match read_sentence(&input) {
            Sentence::Plain => {}
            Sentence::StatesAllergy => {
                searched = false;
                notes.push(
                    "Not searched: the text seems to rule something out, and search text is not \
                     used for safety. Search again with allergies in exclude_allergens and only a \
                     dish or restaurant name in query."
                        .to_string(),
                );
            }
            Sentence::Filters(filters, query, meaning) => {
                (limits, found) = find(&profile, &filters, &query, &restaurants, &dishes)?;
                notes.push(format!("Read the search text as {meaning}."));
            }
        }
    }
    let Found { results, total, hidden, closed } = found;
    if total == 0 && searched {
        let mut cuisines: Vec<&str> = restaurants
            .iter()
            .filter(|r| {
                r.is_open
                    && dishes.iter().any(|d| {
                        d.restaurant_id == r.id && rules::check(&limits, &d.facts()).is_ok()
                    })
            })
            .map(|r| r.cuisine.as_str())
            .collect();
        cuisines.sort_unstable();
        cuisines.dedup();
        notes.push(format!(
            "Nothing orderable matched in {}. Cuisines this user can order here: {}.",
            profile.city,
            cuisines.join(", ")
        ));
    }
    if hidden > 0 {
        notes.push(format!("{hidden} matching dishes were left out for diet or allergens."));
    }
    if closed > 0 {
        notes.push(format!("{closed} matching restaurants are closed."));
    }
    if !profile.unverified_allergens.is_empty() {
        notes.push(unverified_warning(&profile));
    }
    Ok(SearchResults {
        city: profile.city,
        results,
        total_matching_dishes: total,
        hidden_for_safety: hidden,
        note: (!notes.is_empty()).then(|| notes.join(" ")),
    })
}

/// What one pass over the city found.
struct Found {
    results: Vec<RestaurantMatch>,
    total: i32,
    hidden: i32,
    closed: i32,
}

/// One pass with exactly these filters. Also returns the diet and allergens it applied.
fn find(
    profile: &Profile,
    input: &SearchInput,
    query: &[String],
    restaurants: &[RestaurantRow],
    dishes: &[DishRow],
) -> Result<(Profile, Found), AppError> {
    let limits = profile.stricter(input.diet.as_deref(), input.exclude_allergens.as_deref())?;
    let sort_by = input.sort_by.unwrap_or_default();
    let cuisine = input.cuisine.as_deref().map(str::trim).filter(|c| !c.is_empty());
    let mut hidden = 0;
    let mut closed_matches = 0;
    let mut total = 0;
    let mut results = Vec::new();
    for r in restaurants {
        if cuisine.is_some_and(|c| !r.cuisine.eq_ignore_ascii_case(c))
            || input.min_rating.is_some_and(|min| r.rating < min)
        {
            continue;
        }
        let place_matches = contains_all(&format!("{} {}", r.name, r.cuisine), query);
        let travel = r.travel(profile);
        let mut found: Vec<Dish> = Vec::new();
        for d in dishes.iter().filter(|d| d.restaurant_id == r.id) {
            let wanted = (place_matches || contains_all(&d.name, query))
                && (!input.veg_only.unwrap_or(false) || d.veg_type == "veg")
                && input.max_price.is_none_or(|max| d.price <= max)
                && input.max_eta_minutes.is_none_or(|max| d.prep_minutes + travel <= max)
                && input.min_spice.is_none_or(|min| d.spice_level >= min)
                && input.max_spice.is_none_or(|max| d.spice_level <= max);
            if !wanted {
                continue;
            }
            if rules::check(&limits, &d.facts()).is_err() {
                hidden += 1;
                continue;
            }
            found.push(d.view(profile, travel));
        }
        if found.is_empty() {
            continue;
        }
        if !r.is_open && !input.include_closed.unwrap_or(false) {
            closed_matches += 1;
            continue;
        }
        if r.is_open {
            total += found.len() as i32;
        }
        match sort_by {
            SortBy::Rating => found.sort_by(|a, b| b.rating.total_cmp(&a.rating)),
            SortBy::Price => found.sort_by_key(|d| d.price),
            SortBy::Eta => found.sort_by_key(|d| d.eta_minutes),
        }
        found.truncate(DISHES_PER_RESTAURANT);
        results.push(RestaurantMatch { restaurant: r.view(profile), dishes: found });
    }
    results.sort_by(|a, b| {
        let order = match sort_by {
            SortBy::Rating => b.restaurant.rating.total_cmp(&a.restaurant.rating),
            SortBy::Price => a.dishes[0].price.cmp(&b.dishes[0].price),
            SortBy::Eta => a.dishes[0].eta_minutes.cmp(&b.dishes[0].eta_minutes),
        };
        b.restaurant.is_open.cmp(&a.restaurant.is_open).then(order)
    });
    results.truncate(input.limit.unwrap_or(8).clamp(1, 20) as usize);

    Ok((limits, Found { results, total, hidden, closed: closed_matches }))
}

fn unverified_warning(profile: &Profile) -> String {
    format!(
        "Restaurants do not label {}, so ask the restaurant before eating.",
        profile.unverified_allergens.join(", ").replace('_', " ")
    )
}

#[derive(Debug, Serialize, JsonSchema)]
pub struct Menu {
    pub restaurant: Restaurant,
    pub dishes: Vec<Dish>,
}

async fn restaurant(conn: &mut PgConnection, id: &str) -> Result<RestaurantRow, AppError> {
    sqlx::query_as(RESTAURANT_COLUMNS)
        .bind(id)
        .fetch_optional(conn)
        .await?
        .ok_or_else(|| AppError::NotFound(format!("There is no restaurant with id {id}.")))
}

pub async fn menu(pool: &PgPool, user: Uuid, restaurant_id: &str) -> Result<Menu, AppError> {
    let mut conn = pool.acquire().await?;
    let profile = profile::load(&mut conn, user).await?;
    let place = restaurant(&mut conn, &restaurant_id.trim().to_uppercase()).await?;
    let dishes: Vec<DishRow> =
        sqlx::query_as("SELECT * FROM dishes WHERE restaurant_id = $1 ORDER BY id")
            .bind(&place.id)
            .fetch_all(&mut *conn)
            .await?;
    let travel = place.travel(&profile);
    Ok(Menu {
        restaurant: place.view(&profile),
        dishes: dishes.iter().map(|d| d.view(&profile, travel)).collect(),
    })
}

// ---------- cart ----------

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Deserialize, JsonSchema)]
#[serde(rename_all = "snake_case")]
#[schemars(inline)]
pub enum CartMode {
    // Add to whatever quantity is already in the cart.
    #[default]
    Add,
    // Make the quantity exactly this number. 0 removes the dish.
    Set,
}

#[derive(Debug, Clone, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct AddToCartInput {
    /// Dish id such as D0001. Names repeat, so only ids are accepted.
    pub dish_id: String,
    /// Not needed, because the dish id decides it. If given, the dish must be from this restaurant.
    #[serde(default)]
    pub restaurant_id: Option<String>,
    /// Default 1.
    #[serde(default, alias = "qty")]
    pub quantity: Option<i32>,
    /// "add" (default) or "set". Use "set" for "make it two", and "set" with 0 to remove.
    #[serde(default)]
    pub mode: Option<CartMode>,
    /// Empty the cart first. Needed to switch to another restaurant; ask the user before using it.
    #[serde(default)]
    pub replace_cart: Option<bool>,
    /// Stricter diet the user stated for this order: veg, jain or eggetarian.
    #[serde(default)]
    pub diet: Option<String>,
    /// Extra allergens the user stated, on top of their profile. The dish is refused if it has one.
    #[serde(default)]
    pub exclude_allergens: Option<Vec<String>>,
}

#[derive(Debug, Clone, Serialize, JsonSchema)]
pub struct CartItem {
    pub dish_id: String,
    pub name: String,
    pub quantity: i32,
    pub unit_price: i32,
    pub line_total: i32,
    pub spice_level: i32,
}

#[derive(Debug, Clone, Serialize, JsonSchema)]
pub struct Cart {
    pub restaurant: Option<Restaurant>,
    pub items: Vec<CartItem>,
    /// Rupees. There are no extra fees.
    pub total: i32,
    pub eta_minutes: Option<i32>,
    pub budget: i32,
    pub over_budget: bool,
    pub warnings: Vec<String>,
}

#[derive(FromRow)]
struct CartLine {
    #[sqlx(flatten)]
    dish: DishRow,
    quantity: i32,
}

/// The cart plus everything needed to judge it.
struct LoadedCart {
    profile: Profile,
    place: Option<RestaurantRow>,
    lines: Vec<CartLine>,
    version: i64,
}

impl LoadedCart {
    fn total(&self) -> i32 {
        self.lines.iter().map(|l| l.dish.price * l.quantity).sum()
    }

    fn eta(&self) -> Option<i32> {
        let prep = self.lines.iter().map(|l| l.dish.prep_minutes).max()?;
        Some(prep + self.place.as_ref()?.travel(&self.profile))
    }

    /// Rechecks every rule. Runs at preview and again when the order is placed.
    fn ensure_orderable(&self, limits: &Profile) -> Result<&RestaurantRow, AppError> {
        let place =
            self.place.as_ref().filter(|_| !self.lines.is_empty()).ok_or_else(|| {
                AppError::rule("CART_EMPTY", "Your cart is empty. Add a dish first.")
            })?;
        ensure_serves(place, limits)?;
        for line in &self.lines {
            ensure_allowed(limits, &line.dish)?;
        }
        Ok(place)
    }

    fn view(&self) -> Cart {
        let total = self.total();
        let over_budget = total > self.profile.budget;
        let mut warnings = Vec::new();
        if over_budget {
            warnings.push(format!(
                "Total Rs {total} is over your budget of Rs {}.",
                self.profile.budget
            ));
        }
        if !self.lines.is_empty() {
            if let Err(e) = self.ensure_orderable(&self.profile) {
                warnings.push(e.to_string());
            }
            if !self.profile.unverified_allergens.is_empty() {
                warnings.push(unverified_warning(&self.profile));
            }
        }
        Cart {
            restaurant: self.place.as_ref().map(|p| p.view(&self.profile)),
            items: self
                .lines
                .iter()
                .map(|l| CartItem {
                    dish_id: l.dish.id.clone(),
                    name: l.dish.name.clone(),
                    quantity: l.quantity,
                    unit_price: l.dish.price,
                    line_total: l.dish.price * l.quantity,
                    spice_level: l.dish.spice_level,
                })
                .collect(),
            total,
            eta_minutes: self.eta(),
            budget: self.profile.budget,
            over_budget,
            warnings,
        }
    }
}

fn ensure_serves(place: &RestaurantRow, profile: &Profile) -> Result<(), AppError> {
    if !place.is_open {
        return Err(AppError::rule(
            "RESTAURANT_CLOSED",
            format!("{} is closed and cannot take orders.", place.name),
        ));
    }
    if place.city != profile.city {
        return Err(AppError::rule(
            "OUT_OF_DELIVERY_AREA",
            format!("{} is in {} and cannot deliver to {}.", place.name, place.city, profile.city),
        ));
    }
    Ok(())
}

fn ensure_allowed(profile: &Profile, dish: &DishRow) -> Result<(), AppError> {
    rules::check(profile, &dish.facts()).map_err(|b| AppError::rule(b.code, b.reason))
}

/// Locks the user's cart row, so changes and orders for one user happen one at a time.
async fn lock_cart(conn: &mut PgConnection, user: Uuid) -> Result<(), AppError> {
    sqlx::query("INSERT INTO carts (user_id) VALUES ($1) ON CONFLICT DO NOTHING")
        .bind(user)
        .execute(&mut *conn)
        .await?;
    sqlx::query("SELECT 1 FROM carts WHERE user_id = $1 FOR UPDATE")
        .bind(user)
        .execute(conn)
        .await?;
    Ok(())
}

async fn load_cart(conn: &mut PgConnection, user: Uuid) -> Result<LoadedCart, AppError> {
    let profile = profile::load(conn, user).await?;
    let row: Option<(Option<String>, i64)> =
        sqlx::query_as("SELECT restaurant_id, version FROM carts WHERE user_id = $1")
            .bind(user)
            .fetch_optional(&mut *conn)
            .await?;
    let (restaurant_id, version) = row.unwrap_or((None, 0));
    let place = match restaurant_id {
        Some(id) => Some(restaurant(conn, &id).await?),
        None => None,
    };
    let lines = sqlx::query_as(
        "SELECT d.*, c.quantity FROM cart_items c JOIN dishes d ON d.id = c.dish_id
         WHERE c.user_id = $1 ORDER BY d.id",
    )
    .bind(user)
    .fetch_all(conn)
    .await?;
    Ok(LoadedCart { profile, place, lines, version })
}

pub async fn view_cart(pool: &PgPool, user: Uuid) -> Result<Cart, AppError> {
    Ok(load_cart(&mut *pool.acquire().await?, user).await?.view())
}

async fn clear_items(conn: &mut PgConnection, user: Uuid) -> Result<(), AppError> {
    sqlx::query("DELETE FROM cart_items WHERE user_id = $1").bind(user).execute(conn).await?;
    Ok(())
}

pub async fn add_to_cart(
    pool: &PgPool,
    user: Uuid,
    input: AddToCartInput,
) -> Result<Cart, AppError> {
    let quantity = input.quantity.unwrap_or(1);
    let mode = input.mode.unwrap_or_default();
    let replace_cart = input.replace_cart.unwrap_or(false);
    let lowest = if mode == CartMode::Set { 0 } else { 1 };
    if !(lowest..=MAX_QUANTITY).contains(&quantity) {
        return Err(AppError::Invalid(format!("quantity must be {lowest} to {MAX_QUANTITY}")));
    }
    let mut tx = pool.begin().await?;
    lock_cart(&mut tx, user).await?;
    let cart = load_cart(&mut tx, user).await?;
    let dish_id = input.dish_id.trim().to_uppercase();
    let dish: DishRow = sqlx::query_as("SELECT * FROM dishes WHERE id = $1")
        .bind(&dish_id)
        .fetch_optional(&mut *tx)
        .await?
        .ok_or_else(|| AppError::NotFound(format!("There is no dish with id {dish_id}.")))?;
    let stated = input.restaurant_id.as_deref().map(str::trim).filter(|r| !r.is_empty());
    if let Some(stated) = stated.filter(|r| !r.eq_ignore_ascii_case(&dish.restaurant_id)) {
        return Err(AppError::rule(
            "WRONG_RESTAURANT",
            format!("{dish_id} is sold by restaurant {}, not {stated}.", dish.restaurant_id),
        ));
    }

    if quantity == 0 {
        sqlx::query("DELETE FROM cart_items WHERE user_id = $1 AND dish_id = $2")
            .bind(user)
            .bind(&dish.id)
            .execute(&mut *tx)
            .await?;
    } else {
        let place = restaurant(&mut tx, &dish.restaurant_id).await?;
        ensure_serves(&place, &cart.profile)?;
        let limits =
            cart.profile.stricter(input.diet.as_deref(), input.exclude_allergens.as_deref())?;
        ensure_allowed(&limits, &dish)?;
        if replace_cart {
            clear_items(&mut tx, user).await?;
        } else if let Some(current) = cart.place.as_ref().filter(|p| p.id != place.id) {
            return Err(AppError::rule(
                "DIFFERENT_RESTAURANT",
                format!(
                    "Your cart has dishes from {}. Ask the user, then set replace_cart to start a new cart from {}.",
                    current.name, place.name
                ),
            ));
        }
        let existing = cart
            .lines
            .iter()
            .find(|l| l.dish.id == dish.id && !replace_cart)
            .map_or(0, |l| l.quantity);
        let wanted = if mode == CartMode::Add { existing + quantity } else { quantity };
        if wanted > MAX_QUANTITY {
            return Err(AppError::Invalid(format!("at most {MAX_QUANTITY} of one dish")));
        }
        sqlx::query(
            "INSERT INTO cart_items (user_id, dish_id, quantity) VALUES ($1, $2, $3)
             ON CONFLICT (user_id, dish_id) DO UPDATE SET quantity = EXCLUDED.quantity",
        )
        .bind(user)
        .bind(&dish.id)
        .bind(wanted)
        .execute(&mut *tx)
        .await?;
    }
    sqlx::query(
        "UPDATE carts SET version = version + 1, updated_at = now(), restaurant_id =
           (SELECT d.restaurant_id FROM cart_items c JOIN dishes d ON d.id = c.dish_id
            WHERE c.user_id = $1 LIMIT 1)
         WHERE user_id = $1",
    )
    .bind(user)
    .execute(&mut *tx)
    .await?;
    let view = load_cart(&mut tx, user).await?.view();
    tx.commit().await?;
    Ok(view)
}

// ---------- preview and place ----------

#[derive(Debug, Serialize, JsonSchema)]
pub struct Preview {
    /// Pass this to place_order, but only after the user has seen this preview and said yes.
    pub confirmation_id: String,
    pub expires_at: DateTime<Utc>,
    pub cart: Cart,
    pub deliver_to: String,
    /// True above Rs 2000: place_order will ask for a second yes before ordering.
    pub needs_second_confirmation: bool,
    pub message: String,
}

async fn new_confirmation(
    conn: &mut PgConnection,
    user: Uuid,
    version: i64,
    total: i32,
    stage: i16,
) -> Result<(String, DateTime<Utc>), AppError> {
    let id = random_secret("cnf");
    let expires_at = sqlx::query_scalar(
        "INSERT INTO confirmations (id_hash, user_id, cart_version, total, stage, expires_at)
         VALUES ($1, $2, $3, $4, $5, now() + make_interval(mins => $6::int)) RETURNING expires_at",
    )
    .bind(hash_secret(&id))
    .bind(user)
    .bind(version)
    .bind(total)
    .bind(stage)
    .bind(CONFIRMATION_MINUTES as i32)
    .fetch_one(conn)
    .await?;
    Ok((id, expires_at))
}

#[derive(Debug, Clone, Default, Deserialize, JsonSchema)]
#[serde(default, deny_unknown_fields)]
pub struct PreviewInput {
    /// Stricter diet the user stated for this order: veg, jain or eggetarian.
    pub diet: Option<String>,
    /// Allergens the user stated, on top of their profile. Every dish in the cart is checked again.
    pub exclude_allergens: Option<Vec<String>>,
}

pub async fn preview_order(
    pool: &PgPool,
    user: Uuid,
    input: PreviewInput,
) -> Result<Preview, AppError> {
    let mut tx = pool.begin().await?;
    lock_cart(&mut tx, user).await?;
    let cart = load_cart(&mut tx, user).await?;
    let limits =
        cart.profile.stricter(input.diet.as_deref(), input.exclude_allergens.as_deref())?;
    let place = cart.ensure_orderable(&limits)?;
    let total = cart.total();
    let (confirmation_id, expires_at) =
        new_confirmation(&mut tx, user, cart.version, total, 1).await?;
    let message = format!(
        "Nothing is ordered yet. Show the user: {} from {}, Rs {total}. Call place_order only after they say yes.",
        if cart.lines.len() == 1 {
            "1 dish".into()
        } else {
            format!("{} dishes", cart.lines.len())
        },
        place.name
    );
    let preview = Preview {
        confirmation_id,
        expires_at,
        cart: cart.view(),
        deliver_to: format!("{}, {}", cart.profile.address_line, cart.profile.city),
        needs_second_confirmation: total > SECOND_CONFIRMATION_ABOVE,
        message,
    };
    tx.commit().await?;
    Ok(preview)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum PlaceStatus {
    Placed,
    NeedsSecondConfirmation,
}

#[derive(Debug, Serialize, JsonSchema)]
pub struct PlaceResult {
    pub status: PlaceStatus,
    /// Set only when the order was placed.
    pub order: Option<Order>,
    /// Set only when a second yes is needed. Ask the user again, then call place_order with it.
    pub confirmation_id: Option<String>,
    pub message: String,
}

pub async fn place_order(
    pool: &PgPool,
    user: Uuid,
    confirmation_id: &str,
) -> Result<PlaceResult, AppError> {
    let hash = hash_secret(confirmation_id.trim());
    let mut tx = pool.begin().await?;
    // Two calls with the same id queue here, so only the first can succeed.
    lock_cart(&mut tx, user).await?;
    let row: Option<(i64, i32, i16, bool, bool)> = sqlx::query_as(
        "SELECT cart_version, total, stage, expires_at <= now(), consumed_at IS NOT NULL
         FROM confirmations WHERE id_hash = $1 AND user_id = $2",
    )
    .bind(&hash)
    .bind(user)
    .fetch_optional(&mut *tx)
    .await?;
    let (version, total, stage, expired, used) = row.ok_or_else(|| {
        AppError::rule(
            "CONFIRMATION_INVALID",
            "That confirmation id is not valid. Call preview_order and ask the user to confirm.",
        )
    })?;
    if used {
        return Err(AppError::rule(
            "CONFIRMATION_USED",
            "That confirmation id was already used. Nothing new was ordered.",
        ));
    }
    if expired {
        return Err(AppError::rule(
            "CONFIRMATION_EXPIRED",
            "That confirmation expired. Call preview_order and ask the user again.",
        ));
    }
    let cart = load_cart(&mut tx, user).await?;
    if cart.version != version || cart.total() != total {
        return Err(AppError::rule(
            "CART_CHANGED",
            "The cart or profile changed after the preview. Call preview_order and ask again.",
        ));
    }
    let place = cart.ensure_orderable(&cart.profile)?;
    sqlx::query("UPDATE confirmations SET consumed_at = now() WHERE id_hash = $1")
        .bind(&hash)
        .execute(&mut *tx)
        .await?;

    if total > SECOND_CONFIRMATION_ABOVE && stage == 1 {
        let (id, _) = new_confirmation(&mut tx, user, version, total, 2).await?;
        tx.commit().await?;
        return Ok(PlaceResult {
            status: PlaceStatus::NeedsSecondConfirmation,
            order: None,
            confirmation_id: Some(id),
            message: format!(
                "Nothing is ordered yet. Rs {total} is above Rs {SECOND_CONFIRMATION_ABOVE}, so ask the user to confirm the amount once more."
            ),
        });
    }

    let order_id = Uuid::new_v4();
    sqlx::query(
        "INSERT INTO orders
           (id, user_id, restaurant_id, confirmation_hash, total, address_line, eta_minutes)
         VALUES ($1, $2, $3, $4, $5, $6, $7)",
    )
    .bind(order_id)
    .bind(user)
    .bind(&place.id)
    .bind(&hash)
    .bind(total)
    .bind(format!("{}, {}", cart.profile.address_line, cart.profile.city))
    .bind(cart.eta().unwrap_or_default())
    .execute(&mut *tx)
    .await?;
    sqlx::query(
        "INSERT INTO order_items (order_id, dish_id, name, unit_price, quantity)
         SELECT $1, d.id, d.name, d.price, c.quantity
         FROM cart_items c JOIN dishes d ON d.id = c.dish_id WHERE c.user_id = $2",
    )
    .bind(order_id)
    .bind(user)
    .execute(&mut *tx)
    .await?;
    contact::attach(&mut tx, order_id, user, STAGES[4].1).await?;
    clear_items(&mut tx, user).await?;
    sqlx::query(
        "UPDATE carts SET version = version + 1, restaurant_id = NULL, updated_at = now()
         WHERE user_id = $1",
    )
    .bind(user)
    .execute(&mut *tx)
    .await?;
    let order = load_order(&mut tx, user, Some(order_id)).await?;
    tx.commit().await?;
    Ok(PlaceResult {
        status: PlaceStatus::Placed,
        message: format!("Order {} placed with {}.", order.order_number, order.restaurant_name),
        order: Some(order),
        confirmation_id: None,
    })
}

// ---------- orders ----------

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, JsonSchema)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum OrderStatus {
    Placed,
    Accepted,
    Preparing,
    OutForDelivery,
    Delivered,
    Cancelled,
}

/// The simulator: seconds after placing at which each stage begins. Much faster than the
/// quoted ETA so that a whole delivery can be watched. Cancelling ends when PREPARING begins.
const STAGES: [(OrderStatus, i64); 5] = [
    (OrderStatus::Placed, 0),
    (OrderStatus::Accepted, 30),
    (OrderStatus::Preparing, 120),
    (OrderStatus::OutForDelivery, 240),
    (OrderStatus::Delivered, 360),
];
const CANCEL_WINDOW_SECONDS: i64 = STAGES[2].1;

#[derive(Debug, Serialize, JsonSchema)]
pub struct StatusEvent {
    pub status: OrderStatus,
    pub at: DateTime<Utc>,
}

#[derive(Debug, Serialize, JsonSchema)]
pub struct OrderItem {
    pub dish_id: String,
    pub name: String,
    pub quantity: i32,
    pub unit_price: i32,
}

#[derive(Debug, Serialize, JsonSchema)]
pub struct Order {
    pub order_id: String,
    /// Short number to tell the user, such as TG-100123.
    pub order_number: String,
    pub status: OrderStatus,
    pub restaurant_id: String,
    pub restaurant_name: String,
    pub items: Vec<OrderItem>,
    pub total: i32,
    pub deliver_to: String,
    /// Delivery time quoted when the order was placed.
    pub eta_minutes: i32,
    pub placed_at: DateTime<Utc>,
    pub can_cancel: bool,
    /// Stages reached so far, oldest first.
    pub history: Vec<StatusEvent>,
}

fn history(
    placed_at: DateTime<Utc>,
    cancelled_at: Option<DateTime<Utc>>,
    now: DateTime<Utc>,
) -> Vec<StatusEvent> {
    let until = cancelled_at.unwrap_or(now);
    let mut events: Vec<StatusEvent> = STAGES
        .iter()
        .map(|&(status, after)| StatusEvent { status, at: placed_at + Duration::seconds(after) })
        .enumerate()
        .filter(|(i, e)| *i == 0 || e.at <= until)
        .map(|(_, e)| e)
        .collect();
    if let Some(at) = cancelled_at {
        events.push(StatusEvent { status: OrderStatus::Cancelled, at });
    }
    events
}

#[derive(FromRow)]
struct OrderRow {
    id: Uuid,
    number: i64,
    restaurant_id: String,
    restaurant_name: String,
    total: i32,
    address_line: String,
    eta_minutes: i32,
    placed_at: DateTime<Utc>,
    cancelled_at: Option<DateTime<Utc>>,
    now: DateTime<Utc>,
}

async fn hydrate(conn: &mut PgConnection, row: OrderRow) -> Result<Order, AppError> {
    let items: Vec<(String, String, i32, i32)> = sqlx::query_as(
        "SELECT dish_id, name, quantity, unit_price FROM order_items
         WHERE order_id = $1 ORDER BY dish_id",
    )
    .bind(row.id)
    .fetch_all(conn)
    .await?;
    let history = history(row.placed_at, row.cancelled_at, row.now);
    let status = history.last().map_or(OrderStatus::Placed, |e| e.status);
    Ok(Order {
        order_id: row.id.to_string(),
        order_number: format!("TG-{}", row.number),
        status,
        restaurant_id: row.restaurant_id,
        restaurant_name: row.restaurant_name,
        items: items
            .into_iter()
            .map(|(dish_id, name, quantity, unit_price)| OrderItem {
                dish_id,
                name,
                quantity,
                unit_price,
            })
            .collect(),
        total: row.total,
        deliver_to: row.address_line,
        eta_minutes: row.eta_minutes,
        placed_at: row.placed_at,
        can_cancel: matches!(status, OrderStatus::Placed | OrderStatus::Accepted),
        history,
    })
}

/// Loads one order, or the latest when no id is given. Other users' orders look missing.
pub(crate) async fn load_order(
    conn: &mut PgConnection,
    user: Uuid,
    order_id: Option<Uuid>,
) -> Result<Order, AppError> {
    let row: OrderRow = sqlx::query_as(
        "SELECT o.*, r.name AS restaurant_name, now() AS now
         FROM orders o JOIN restaurants r ON r.id = o.restaurant_id
         WHERE o.user_id = $1 AND ($2::uuid IS NULL OR o.id = $2)
         ORDER BY o.placed_at DESC LIMIT 1",
    )
    .bind(user)
    .bind(order_id)
    .fetch_optional(&mut *conn)
    .await?
    .ok_or_else(|| AppError::NotFound("You have no such order.".into()))?;
    hydrate(conn, row).await
}

/// Accepts the order id or the short number, with or without "TG-". Only finds the user's own.
async fn find_order(conn: &mut PgConnection, user: Uuid, raw: &str) -> Result<Uuid, AppError> {
    let missing = || AppError::NotFound("You have no such order.".into());
    let raw = raw.trim();
    if let Ok(id) = raw.parse() {
        return Ok(id);
    }
    let digits = raw.trim_start_matches(|c: char| !c.is_ascii_digit());
    let number: i64 = digits.parse().map_err(|_| missing())?;
    sqlx::query_scalar("SELECT id FROM orders WHERE number = $1 AND user_id = $2")
        .bind(number)
        .bind(user)
        .fetch_optional(conn)
        .await?
        .ok_or_else(missing)
}

/// What anyone holding the private receipt link may see. No address and no user details.
#[derive(Debug, Serialize)]
pub struct Receipt {
    order_number: String,
    status: OrderStatus,
    restaurant_name: String,
    city: String,
    items: Vec<OrderItem>,
    total: i32,
    eta_minutes: i32,
    placed_at: DateTime<Utc>,
    history: Vec<StatusEvent>,
}

/// The order id is a random 122-bit value known only to the buyer, so it works as the link's secret.
pub async fn receipt(pool: &PgPool, order_id: &str) -> Result<Receipt, AppError> {
    let missing = || AppError::NotFound("There is no receipt at this link.".into());
    let id: Uuid = order_id.trim().parse().map_err(|_| missing())?;
    let mut conn = pool.acquire().await?;
    let row: Option<(Uuid, String)> = sqlx::query_as(
        "SELECT o.user_id, r.city FROM orders o JOIN restaurants r ON r.id = o.restaurant_id
         WHERE o.id = $1",
    )
    .bind(id)
    .fetch_optional(&mut *conn)
    .await?;
    let (owner, city) = row.ok_or_else(missing)?;
    let order = load_order(&mut conn, owner, Some(id)).await?;
    Ok(Receipt {
        order_number: order.order_number,
        status: order.status,
        restaurant_name: order.restaurant_name,
        city,
        items: order.items,
        total: order.total,
        eta_minutes: order.eta_minutes,
        placed_at: order.placed_at,
        history: order.history,
    })
}

pub async fn track_order(
    pool: &PgPool,
    user: Uuid,
    order_id: Option<&str>,
) -> Result<Order, AppError> {
    let mut conn = pool.acquire().await?;
    let id = match order_id {
        Some(raw) => Some(find_order(&mut conn, user, raw).await?),
        None => None,
    };
    load_order(&mut conn, user, id).await
}

pub async fn list_orders(pool: &PgPool, user: Uuid) -> Result<Vec<Order>, AppError> {
    let mut conn = pool.acquire().await?;
    let rows: Vec<OrderRow> = sqlx::query_as(
        "SELECT o.*, r.name AS restaurant_name, now() AS now
         FROM orders o JOIN restaurants r ON r.id = o.restaurant_id
         WHERE o.user_id = $1 ORDER BY o.placed_at DESC LIMIT 20",
    )
    .bind(user)
    .fetch_all(&mut *conn)
    .await?;
    let mut orders = Vec::with_capacity(rows.len());
    for row in rows {
        orders.push(hydrate(&mut conn, row).await?);
    }
    Ok(orders)
}

pub async fn cancel_order(pool: &PgPool, user: Uuid, order_id: &str) -> Result<Order, AppError> {
    let mut tx = pool.begin().await?;
    let id = find_order(&mut tx, user, order_id).await?;
    let changed = sqlx::query(
        "UPDATE orders SET cancelled_at = now()
         WHERE id = $1 AND user_id = $2 AND cancelled_at IS NULL
           AND placed_at > now() - make_interval(secs => $3::float8)",
    )
    .bind(id)
    .bind(user)
    .bind(CANCEL_WINDOW_SECONDS as f64)
    .execute(&mut *tx)
    .await?
    .rows_affected();
    let order = load_order(&mut tx, user, Some(id)).await?;
    if changed == 0 {
        return Err(AppError::rule(
            "CANNOT_CANCEL",
            if order.status == OrderStatus::Cancelled {
                "This order is already cancelled."
            } else {
                "The restaurant has started preparing this order, so it cannot be cancelled."
            },
        ));
    }
    contact::cancelled(&mut tx, id).await?;
    tx.commit().await?;
    Ok(order)
}
