/** The dishes on the landing page. Facts match the restaurant data. */
export const HERO_DISHES = [
  { key: "dosa", name: "Mysore masala dosa", veg: "veg", note: "Spicy. No listed allergens.", ask: "A spicy Mysore masala dosa under ₹400" },
  { key: "biryani", name: "Veg dum biryani", veg: "veg", note: "Contains tree nuts.", ask: "Veg dum biryani for two" },
  { key: "jamun", name: "Gulab jamun", veg: "veg", note: "Contains dairy and gluten.", ask: "Something sweet under ₹150" },
  { key: "chilli", name: "Extra spicy", veg: "veg", note: "Spice runs from 0 to 5.", ask: "The spiciest thing that arrives in 30 minutes" },
] as const;
export type HeroDishKey = (typeof HERO_DISHES)[number]["key"];
