// Shapes returned by the Rust backend. See backend/src/commerce.rs.
export type Restaurant = {
  id: string; name: string; city: string; cuisine: string; rating: number;
  open_hours: string; is_open: boolean; price_band: number; travel_minutes: number;
};
export type Dish = {
  id: string; name: string; veg_type: "veg" | "egg" | "nonveg"; jain_friendly: boolean;
  spice_level: number; allergens: string[]; price: number; rating: number;
  prep_minutes: number; eta_minutes: number; allowed_for_you: boolean; blocked_reason: string | null;
  /** Number on the picture card, added by numberCards. */
  card?: number;
};
export type SearchResults = {
  city: string; results: { restaurant: Restaurant; dishes: Dish[] }[];
  total_matching_dishes: number; hidden_for_safety: number; note: string | null;
};
export type Cart = {
  restaurant: Restaurant | null;
  items: { dish_id: string; name: string; quantity: number; unit_price: number; line_total: number; spice_level: number }[];
  total: number; eta_minutes: number | null; budget: number; over_budget: boolean; warnings: string[];
};
export type Preview = {
  confirmation_id: string; expires_at: string; cart: Cart; deliver_to: string;
  needs_second_confirmation: boolean; message: string;
};
export type OrderStatus =
  | "PLACED" | "ACCEPTED" | "PREPARING" | "OUT_FOR_DELIVERY" | "DELIVERED" | "CANCELLED";
export type Order = {
  order_id: string; order_number: string; status: OrderStatus; restaurant_id: string; restaurant_name: string;
  items: { dish_id: string; name: string; quantity: number; unit_price: number }[];
  total: number; deliver_to: string; eta_minutes: number; placed_at: string; can_cancel: boolean;
  history: { status: OrderStatus; at: string }[];
};
/** Where order updates go. Never given to Genie. */
export type Contact = { email: string; phone: string };
export type Feedback = { order_id: string; stars: number; comment: string };
export type Profile = {
  diet: "veg" | "jain" | "eggetarian" | "nonveg"; allergens: string[];
  unverified_allergens: string[]; city: string; address_line: string; budget: number;
  /** No email yet. */
  guest: boolean;
};
export type ToolError = { error: { code: string; message: string } };
export type Menu = { restaurant: Restaurant; dishes: Dish[] };
export type PlaceResult = {
  status: "placed" | "needs_second_confirmation"; order: Order | null;
  confirmation_id: string | null; message: string;
};
