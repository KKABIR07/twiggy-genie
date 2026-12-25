/** The dishes in the opening scene. Facts match the restaurant data. */
export const HERO_DISHES = [
  { key: "dosa", name: "Mysore masala dosa", note: "Spicy. No listed allergens.", ask: "A spicy Mysore masala dosa under ₹400" },
  { key: "biryani", name: "Rice for two", note: "From jeera rice to biryani, by city.", ask: "A rice dish for two" },
  { key: "jamun", name: "Gulab jamun", note: "Contains dairy and gluten.", ask: "Something sweet under ₹150" },
  { key: "paneer", name: "Paneer butter masala", note: "Mild. Contains dairy.", ask: "Paneer, not too spicy" },
] as const;
export type HeroDishKey = (typeof HERO_DISHES)[number]["key"];

/** Shown in the gallery, with what each one asks Genie for. All are on sale in Bengaluru, the city people start with. */
export const GALLERY = [
  ["Chettinad Chicken", "Chettinad chicken"], ["Masala Dosa", "A masala dosa"], ["Butter Chicken", "Butter chicken"],
  ["Pani Puri", "Pani puri"], ["Kadai Paneer", "Kadai paneer"], ["Rasmalai", "Rasmalai"], ["Chole Bhature", "Chole bhature"],
  ["Veg Hakka Noodles", "Veg hakka noodles"], ["Idli Sambar", "Idli sambar"], ["Rogan Josh", "Rogan josh"],
  ["Veg Manchurian", "Veg manchurian"], ["Pav Bhaji", "Pav bhaji"],
] as const;
