//! Every safety rule and number that decides what may be ordered. Pure functions, no I/O.

use crate::profile::{Diet, KNOWN_ALLERGENS, Profile};

pub const SECOND_CONFIRMATION_ABOVE: i32 = 2000;
pub const MAX_QUANTITY: i32 = 50;
const ROAD_FACTOR: f64 = 1.3;
const SPEED_KMH: f64 = 20.0;

pub struct DishFacts<'a> {
    pub name: &'a str,
    pub veg_type: &'a str,
    pub jain_friendly: bool,
    pub allergens: &'a [String],
}

#[derive(Debug, PartialEq, Eq)]
pub struct Blocked {
    pub code: &'static str,
    pub reason: String,
}

fn diet_allows(diet: Diet, dish: &DishFacts) -> bool {
    match diet {
        Diet::Nonveg => true,
        Diet::Eggetarian => matches!(dish.veg_type, "veg" | "egg"),
        Diet::Veg => dish.veg_type == "veg",
        Diet::Jain => dish.veg_type == "veg" && dish.jain_friendly,
    }
}

/// Labelled allergens match exactly. Ones the dataset does not label (such as fish)
/// can only be matched against the dish name.
pub fn has_allergen(dish: &DishFacts, allergen: &str) -> bool {
    dish.allergens.iter().any(|a| a == allergen)
        || (!KNOWN_ALLERGENS.contains(&allergen)
            && dish.name.to_lowercase().contains(&allergen.replace('_', " ")))
}

pub fn check(profile: &Profile, dish: &DishFacts) -> Result<(), Blocked> {
    let found: Vec<String> = profile
        .allergens
        .iter()
        .filter(|a| has_allergen(dish, a))
        .map(|a| a.replace('_', " "))
        .collect();
    if !found.is_empty() {
        return Err(Blocked {
            code: "ALLERGEN_BLOCKED",
            reason: format!(
                "{} contains {}, which you are allergic to.",
                dish.name,
                found.join(", ")
            ),
        });
    }
    if !diet_allows(profile.diet, dish) {
        return Err(Blocked {
            code: "DIET_BLOCKED",
            reason: format!("{} does not fit your {} diet.", dish.name, profile.diet.as_str()),
        });
    }
    Ok(())
}

/// Straight-line distance, stretched for roads, at average city delivery speed.
pub fn travel_minutes(from: (f64, f64), to: (f64, f64)) -> i32 {
    let (lat1, lat2) = (from.0.to_radians(), to.0.to_radians());
    let half_lat = (lat2 - lat1) / 2.0;
    let half_lng = (to.1 - from.1).to_radians() / 2.0;
    let a = half_lat.sin().powi(2) + lat1.cos() * lat2.cos() * half_lng.sin().powi(2);
    let km = 2.0 * 6371.0 * a.sqrt().asin();
    ((km * ROAD_FACTOR / SPEED_KMH * 60.0).ceil() as i32).max(1)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn profile(diet: Diet, allergens: &[&str]) -> Profile {
        Profile {
            diet,
            allergens: allergens.iter().map(|s| s.to_string()).collect(),
            unverified_allergens: vec![],
            city: String::new(),
            address_line: String::new(),
            lat: 0.0,
            lng: 0.0,
            budget: 500,
            guest: false,
        }
    }

    #[test]
    fn diet_table() {
        // (veg_type, jain_friendly) -> allowed for veg, jain, eggetarian, nonveg
        let cases = [
            ("veg", true, [true, true, true, true]),
            ("veg", false, [true, false, true, true]),
            ("egg", false, [false, false, true, true]),
            ("nonveg", false, [false, false, false, true]),
        ];
        for (veg_type, jain_friendly, expected) in cases {
            let dish = DishFacts { name: "X", veg_type, jain_friendly, allergens: &[] };
            let diets = [Diet::Veg, Diet::Jain, Diet::Eggetarian, Diet::Nonveg];
            for (diet, want) in diets.into_iter().zip(expected) {
                assert_eq!(check(&profile(diet, &[]), &dish).is_ok(), want, "{veg_type} {diet:?}");
            }
        }
    }

    #[test]
    fn allergens_block_by_label_or_name() {
        let nuts = ["tree_nut".to_string()];
        let dish =
            DishFacts { name: "Rasmalai", veg_type: "veg", jain_friendly: true, allergens: &nuts };
        let blocked = check(&profile(Diet::Veg, &["tree_nut"]), &dish).unwrap_err();
        assert_eq!(blocked.code, "ALLERGEN_BLOCKED");
        assert!(check(&profile(Diet::Veg, &["peanut"]), &dish).is_ok());

        let fish = DishFacts {
            name: "Fish Fry",
            veg_type: "nonveg",
            jain_friendly: false,
            allergens: &[],
        };
        assert!(check(&profile(Diet::Nonveg, &["fish"]), &fish).is_err());
    }

    #[test]
    fn travel_time_grows_with_distance() {
        assert_eq!(travel_minutes((12.97, 77.59), (12.97, 77.59)), 1);
        // One degree of latitude is about 111 km: 111.19 * 1.3 / 20 * 60 = 433.7
        assert_eq!(travel_minutes((12.0, 77.0), (13.0, 77.0)), 434);
    }
}
