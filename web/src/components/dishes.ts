/** The dishes in the opening scene. Facts match the restaurant data. */
export const HERO_DISHES = [
  { key: "dosa", name: "Mysore masala dosa", note: "Spicy. No listed allergens.", ask: "A spicy Mysore masala dosa under ₹400" },
  { key: "biryani", name: "Veg dum biryani", note: "Contains tree nuts.", ask: "Veg dum biryani for two" },
  { key: "jamun", name: "Gulab jamun", note: "Contains dairy and gluten.", ask: "Something sweet under ₹150" },
  { key: "paneer", name: "Paneer butter masala", note: "Mild. Contains dairy.", ask: "Paneer, not too spicy" },
] as const;
export type HeroDishKey = (typeof HERO_DISHES)[number]["key"];

/** Shown in the gallery, with what each one asks Genie for. */
export const GALLERY = [
  ["Hyderabadi Chicken Biryani", "Chicken biryani for two"], ["Masala Dosa", "A masala dosa"], ["Butter Chicken", "Butter chicken"],
  ["Pani Puri", "Pani puri"], ["Prawn Curry", "Prawn curry"], ["Rasmalai", "Rasmalai"], ["Chole Bhature", "Chole bhature"],
  ["Veg Hakka Noodles", "Veg hakka noodles"], ["Idli Sambar", "Idli sambar"], ["Rogan Josh", "Rogan josh"],
  ["Paneer Tikka Salad", "A paneer tikka salad"], ["Pav Bhaji", "Pav bhaji"],
] as const;
