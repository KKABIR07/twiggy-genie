use crate::error::AppError;
use serde::{Deserialize, Serialize};
use sqlx::PgConnection;
use uuid::Uuid;

pub const KNOWN_ALLERGENS: [&str; 7] =
    ["dairy", "egg", "gluten", "peanut", "shellfish", "soy", "tree_nut"];
const DEFAULT_BUDGET: i32 = 500;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Diet {
    Veg,
    Jain,
    Eggetarian,
    Nonveg,
}

impl Diet {
    pub fn parse(raw: &str) -> Result<Self, AppError> {
        let key: String = raw.chars().filter(|c| c.is_alphabetic()).collect();
        match key.to_lowercase().as_str() {
            "veg" | "vegetarian" => Ok(Self::Veg),
            "jain" => Ok(Self::Jain),
            "eggetarian" | "egg" => Ok(Self::Eggetarian),
            "nonveg" | "nonvegetarian" => Ok(Self::Nonveg),
            _ => {
                Err(AppError::Invalid("diet must be one of: veg, jain, eggetarian, nonveg".into()))
            }
        }
    }

    /// Each level allows a subset of the one before it.
    fn strictness(self) -> u8 {
        match self {
            Self::Nonveg => 0,
            Self::Eggetarian => 1,
            Self::Veg => 2,
            Self::Jain => 3,
        }
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Self::Veg => "veg",
            Self::Jain => "jain",
            Self::Eggetarian => "eggetarian",
            Self::Nonveg => "nonveg",
        }
    }
}

/// "cashew nuts" or "soy sauce": judged by the words inside. A phrase with no known word is kept.
fn from_phrase(phrase: &str) -> Vec<String> {
    let has = |part: &str| phrase.contains(part);
    let mut found = Vec::new();
    for (label, parts) in [
        ("shellfish", &["shellfish", "shell_fish", "prawn", "shrimp", "crab", "lobster"][..]),
        ("peanut", &["peanut", "groundnut", "ground_nut", "moongphali", "mungfali"]),
        (
            "tree_nut",
            &[
                "treenut",
                "tree_nut",
                "cashew",
                "almond",
                "walnut",
                "pistachio",
                "hazelnut",
                "pecan",
                "kaju",
                "badam",
                "pista",
            ],
        ),
        (
            "dairy",
            &[
                "dairy", "milk", "lactose", "cheese", "paneer", "ghee", "curd", "yogurt",
                "yoghurt", "dahi", "doodh", "cream", "whey", "casein",
            ],
        ),
        ("egg", &["egg_", "eggs", "_egg", "anda", "mayonnaise"]),
        ("gluten", &["gluten", "wheat", "maida", "atta", "semolina", "barley"]),
        ("soy", &["soy", "tofu"]),
    ] {
        if parts.iter().any(|p| has(p)) {
            found.push(label.to_string());
        }
    }
    if found.is_empty() && phrase.split('_').any(|w| w == "nut" || w == "nuts") {
        return vec!["peanut".into(), "tree_nut".into()];
    }
    if found.is_empty() { vec![phrase.to_string()] } else { found }
}

/// Maps everyday words to dataset allergens. Unknown words are kept, never dropped,
/// so later checks can still act on them.
pub fn normalize_allergens(raw: &[String]) -> Result<Vec<String>, AppError> {
    if raw.len() > 20 {
        return Err(AppError::Invalid("list at most 20 allergens".into()));
    }
    let mut out = Vec::new();
    for item in raw {
        let word = item.trim().to_lowercase().replace([' ', '-'], "_");
        if word.is_empty() || word == "none" {
            continue;
        }
        if word.len() > 40 || !word.chars().all(|c| c.is_alphanumeric() || c == '_') {
            return Err(AppError::Invalid("allergens must be short plain words".into()));
        }
        let mapped: &[&str] = match word.as_str() {
            "dairy" | "milk" | "lactose" | "cheese" | "paneer" | "butter" | "ghee" | "curd" => {
                &["dairy"]
            }
            "egg" | "eggs" => &["egg"],
            "gluten" | "wheat" | "maida" => &["gluten"],
            "peanut" | "peanuts" | "groundnut" | "groundnuts" => &["peanut"],
            "nut" | "nuts" => &["peanut", "tree_nut"],
            "tree_nut" | "tree_nuts" | "cashew" | "cashews" | "almond" | "almonds" | "walnut"
            | "walnuts" | "pistachio" | "pistachios" => &["tree_nut"],
            "shellfish" | "prawn" | "prawns" | "shrimp" | "crab" | "lobster" | "crustacean"
            | "crustaceans" => &["shellfish"],
            "seafood" => &["shellfish", "fish"],
            "soy" | "soya" | "soybean" | "tofu" => &["soy"],
            other => {
                out.extend(from_phrase(other));
                continue;
            }
        };
        out.extend(mapped.iter().map(|s| s.to_string()));
    }
    out.sort();
    out.dedup();
    Ok(out)
}

/// What a client may send. Used for sign-up, profile edits and test tokens.
#[derive(Debug, Clone, Deserialize)]
pub struct ProfileInput {
    pub diet: String,
    /// Null means none, the same as leaving it out.
    #[serde(default)]
    pub allergens: Option<Vec<String>>,
    pub city: String,
    #[serde(default)]
    pub address_line: Option<String>,
    #[serde(default)]
    pub budget: Option<i32>,
}

#[derive(Debug, Clone, Serialize)]
pub struct Profile {
    pub diet: Diet,
    pub allergens: Vec<String>,
    /// Allergens the restaurant data does not label, so they can only be matched by dish name.
    pub unverified_allergens: Vec<String>,
    pub city: String,
    pub address_line: String,
    #[serde(skip)]
    pub lat: f64,
    #[serde(skip)]
    pub lng: f64,
    pub budget: i32,
    /// No email yet: the visitor can keep their orders by adding one.
    pub guest: bool,
}

impl Profile {
    /// The same user with extra limits stated for one request. Can only get stricter.
    pub fn stricter(
        &self,
        diet: Option<&str>,
        allergens: Option<&[String]>,
    ) -> Result<Self, AppError> {
        let mut out = self.clone();
        if let Some(raw) = diet.filter(|d| !d.trim().is_empty()) {
            let asked = Diet::parse(raw)?;
            if asked.strictness() > out.diet.strictness() {
                out.diet = asked;
            }
        }
        out.allergens.extend(normalize_allergens(allergens.unwrap_or_default())?);
        out.allergens.sort();
        out.allergens.dedup();
        Ok(out)
    }
}

pub async fn save(
    conn: &mut PgConnection,
    user_id: Uuid,
    input: &ProfileInput,
) -> Result<(), AppError> {
    let diet = Diet::parse(&input.diet)?;
    let allergens = normalize_allergens(input.allergens.as_deref().unwrap_or_default())?;
    let budget = input.budget.unwrap_or(DEFAULT_BUDGET);
    if !(1..=100_000).contains(&budget) {
        return Err(AppError::Invalid("budget must be between 1 and 100000 rupees".into()));
    }
    let wanted = match input.city.trim().to_lowercase().as_str() {
        "bangalore" => "bengaluru".to_string(),
        "bombay" => "mumbai".to_string(),
        "new delhi" => "delhi".to_string(),
        "madras" => "chennai".to_string(),
        other => other.to_string(),
    };
    // There is no geocoder, so travel time is measured from the centre of the city.
    let (city, lat, lng): (String, f64, f64) = sqlx::query_as(
        "SELECT city, avg(lat), avg(lng) FROM restaurants WHERE lower(city) = $1 GROUP BY city",
    )
    .bind(&wanted)
    .fetch_optional(&mut *conn)
    .await?
    .ok_or_else(|| {
        AppError::Invalid(
            "city must be one of: Bengaluru, Chennai, Delhi, Hyderabad, Mumbai, Pune".into(),
        )
    })?;
    let address = input.address_line.as_deref().map(str::trim).filter(|a| !a.is_empty());
    if address.is_some_and(|a| a.chars().count() > 200) {
        return Err(AppError::Invalid("address must be 200 characters or fewer".into()));
    }
    let address = address.unwrap_or("City centre");

    sqlx::query(
        "INSERT INTO profiles (user_id, diet, allergens, city, address_line, lat, lng, budget)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (user_id) DO UPDATE SET
           diet = EXCLUDED.diet, allergens = EXCLUDED.allergens, city = EXCLUDED.city,
           address_line = EXCLUDED.address_line, lat = EXCLUDED.lat, lng = EXCLUDED.lng,
           budget = EXCLUDED.budget",
    )
    .bind(user_id)
    .bind(diet.as_str())
    .bind(&allergens)
    .bind(&city)
    .bind(address)
    .bind(lat)
    .bind(lng)
    .bind(budget)
    .execute(&mut *conn)
    .await?;
    // Any profile change voids previews made under the old rules.
    sqlx::query("UPDATE carts SET version = version + 1, updated_at = now() WHERE user_id = $1")
        .bind(user_id)
        .execute(&mut *conn)
        .await?;
    Ok(())
}

type ProfileRow = (String, Vec<String>, String, String, f64, f64, i32, bool);

pub async fn load(conn: &mut PgConnection, user_id: Uuid) -> Result<Profile, AppError> {
    let (diet, allergens, city, address_line, lat, lng, budget, guest): ProfileRow =
        sqlx::query_as(
            "SELECT p.diet, p.allergens, p.city, p.address_line, p.lat, p.lng, p.budget,
                u.email IS NULL
         FROM profiles p JOIN users u ON u.id = p.user_id WHERE p.user_id = $1",
        )
        .bind(user_id)
        .fetch_one(conn)
        .await?;
    let unverified_allergens =
        allergens.iter().filter(|a| !KNOWN_ALLERGENS.contains(&a.as_str())).cloned().collect();
    Ok(Profile {
        diet: Diet::parse(&diet)?,
        allergens,
        unverified_allergens,
        city,
        address_line,
        lat,
        lng,
        budget,
        guest,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn norm(words: &[&str]) -> Vec<String> {
        normalize_allergens(&words.iter().map(|s| s.to_string()).collect::<Vec<_>>()).unwrap()
    }

    #[test]
    fn everyday_allergen_words_map_to_dataset_labels() {
        assert_eq!(norm(&["Peanuts", "MILK", "tree nut"]), ["dairy", "peanut", "tree_nut"]);
        assert_eq!(norm(&["nuts", "peanut"]), ["peanut", "tree_nut"]);
        assert_eq!(norm(&["none", " "]), Vec::<String>::new());
    }

    #[test]
    fn phrases_are_judged_by_the_words_inside() {
        assert_eq!(norm(&["cashew nuts"]), ["tree_nut"]);
        assert_eq!(norm(&["treenuts", "peanut butter"]), ["peanut", "tree_nut"]);
        assert_eq!(norm(&["soy sauce", "milk products", "eggs"]), ["dairy", "egg", "soy"]);
        assert_eq!(norm(&["nut allergy"]), ["peanut", "tree_nut"]);
        assert_eq!(norm(&["coconut", "eggplant"]), ["coconut", "eggplant"]);
    }

    #[test]
    fn unknown_allergens_are_kept() {
        assert_eq!(norm(&["Sesame"]), ["sesame"]);
    }

    #[test]
    fn diet_accepts_common_spellings_only() {
        assert_eq!(Diet::parse("Non-Veg").unwrap(), Diet::Nonveg);
        assert_eq!(Diet::parse("vegetarian").unwrap(), Diet::Veg);
        assert!(Diet::parse("anything").is_err());
    }
}
