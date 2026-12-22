import { baseName } from "./cards";

/** One plain line for people who do not know the dish. Allergens are shown separately, from the data. */
const ABOUT: Record<string, string> = {
  "Aloo Paratha": "Pan-fried flatbread stuffed with spiced potato", "Bhel Puri": "Crunchy puffed rice tossed with sweet and sour chutneys",
  "Butter Chicken": "Tender chicken in a creamy tomato gravy", "Chettinad Chicken": "Dark, peppery South Indian chicken curry",
  "Chicken Kathi Roll": "Spiced chicken wrapped in a flaky flatbread", "Chilli Paneer": "Soft cheese cubes in a hot, glossy chilli sauce",
  "Chocolate Brownie": "Dense, fudgy chocolate cake", "Chole Bhature": "Spiced chickpeas with big puffed fried bread",
  "Crab Masala": "Whole crab in a thick, spicy red gravy", "Dabeli": "Soft bun with sweet and spicy potato filling",
  "Dal Makhani": "Black lentils cooked slowly with butter and cream", "Egg Biryani": "Fragrant layered rice with spiced boiled eggs",
  "Egg Fried Rice": "Wok-tossed rice with egg and vegetables", "Fish Fry": "Fish coated in spices and fried crisp",
  "Fruit Custard": "Chilled vanilla custard with fresh fruit", "Grilled Chicken Bowl": "Char-grilled chicken with rice and greens",
  "Gulab Jamun": "Soft milk dumplings in warm sugar syrup", "Hyderabadi Chicken Biryani": "Layered saffron rice with spiced chicken",
  "Idli Sambar": "Soft steamed rice cakes with a lentil and vegetable stew", "Jeera Rice": "Plain basmati rice with toasted cumin",
  "Kadai Paneer": "Soft cheese and peppers in a coarse spiced tomato gravy", "Kung Pao Chicken": "Diced chicken with dried chillies in a savoury sauce",
  "Lemon Rice": "Tangy yellow rice with curry leaves", "Masala Dosa": "Crisp rice crepe filled with spiced potato",
  "Medu Vada": "Crisp savoury lentil doughnuts", "Millet Khichdi": "Soft, comforting millet and lentil porridge",
  "Mutton Biryani": "Layered saffron rice with slow-cooked goat meat", "Mysore Masala Dosa": "Crisp rice crepe with fiery red chutney and potato",
  "Paneer Biryani": "Layered saffron rice with soft cheese cubes", "Paneer Butter Masala": "Soft cheese cubes in a rich, buttery tomato gravy",
  "Paneer Tikka Salad": "Char-grilled cheese cubes over fresh greens", "Pani Puri": "Crisp hollow bites filled with potato and spicy mint water",
  "Pav Bhaji": "Buttery mashed vegetable curry with toasted buns", "Peanut Chikki": "Crunchy peanut and jaggery brittle",
  "Prawn Curry": "Prawns in a golden, spicy coastal gravy", "Quinoa Salad": "Light quinoa with vegetables and herbs",
  "Rasmalai": "Soft milk discs in chilled saffron milk", "Rava Upma": "Savoury semolina with vegetables",
  "Rogan Josh": "Slow-cooked Kashmiri lamb in an aromatic red gravy", "Schezwan Fried Rice": "Wok-tossed rice in a very hot red chilli sauce",
  "Sprouts Chaat": "Fresh sprouted beans with lemon and tomato", "Vada Pav": "Spiced potato fritter in a soft bun, Mumbai style",
  "Veg Dum Biryani": "Layered saffron rice with vegetables, slow-cooked in a sealed pot", "Veg Hakka Noodles": "Wok-tossed noodles with crunchy vegetables",
  "Veg Manchurian": "Vegetable dumplings in a tangy garlic sauce", "Veg Thali (Coastal)": "A full plate of small dishes with rice, dal and curries",
};
export const aboutDish = (name: string) => ABOUT[baseName(name)] ?? "";
export const describedDishes = Object.keys(ABOUT);
