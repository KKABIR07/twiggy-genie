/** Live weather from Open-Meteo (free, no key). Only a city's coordinates are sent. */
const CITIES: Record<string, [number, number]> = {
  Bengaluru: [12.97, 77.59], Chennai: [13.08, 80.27], Delhi: [28.61, 77.21],
  Hyderabad: [17.39, 78.49], Mumbai: [19.08, 72.88], Pune: [18.52, 73.86],
};
const KEEP_MS = 30 * 60_000;
const RETRY_MS = 60_000;
export type Weather = { celsius: number; raining: boolean };
const cache = new Map<string, { until: number; value: Promise<Weather | null> }>();

async function load(city: string): Promise<Weather | null> {
  try {
    const [lat, lng] = CITIES[city];
    const res = await fetch(
      `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&current=temperature_2m,precipitation`,
      { signal: AbortSignal.timeout(2500), cache: "no-store" },
    );
    const { current } = (await res.json()) as { current: { temperature_2m: number; precipitation: number } };
    if (!Number.isFinite(current.temperature_2m)) return null;
    return { celsius: Math.round(current.temperature_2m), raining: current.precipitation > 0 };
  } catch {
    return null; // Suggestions still work from the time of day.
  }
}

export function weatherIn(city: string): Promise<Weather | null> {
  if (!Object.hasOwn(CITIES, city)) return Promise.resolve(null);
  const hit = cache.get(city);
  if (hit && hit.until > Date.now()) return hit.value;
  const entry = { until: Date.now() + KEEP_MS, value: load(city) };
  cache.set(city, entry);
  void entry.value.then((w) => { if (!w) entry.until = Date.now() + RETRY_MS; });
  return entry.value;
}

export function hourInIndia(now = new Date()): number {
  return Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", hourCycle: "h23" }).format(now));
}

export type Ideas = { reason: string; ideas: { ask: string; photo: string }[] };

/** Starters that suit the moment. Genie still checks each one against the menu and the user's rules. */
export function ideasFor(city: string, hour: number, weather: Weather | null): Ideas {
  const [when, meal, mealPhoto] =
    hour >= 5 && hour < 11 ? ["morning", "A South Indian breakfast", "Idli Sambar"]
    : hour >= 11 && hour < 16 ? ["afternoon", "A filling lunch in 40 minutes", "Veg Thali (Coastal)"]
    : hour >= 16 && hour < 19 ? ["evening", "An evening snack under ₹200", "Pani Puri"]
    : hour >= 19 && hour < 23 ? ["night", "Dinner for two under ₹800", "Dal Makhani"]
    : ["late night", "A light late-night bite", "Jeera Rice"];
  const [mood, moodPhoto] = weather?.raining ? ["Something hot and spicy for the rain", "Mysore Masala Dosa"]
    : weather && weather.celsius >= 32 ? ["Something light for a hot day", "Sprouts Chaat"]
    : weather && weather.celsius <= 18 ? ["Something warm and rich", "Paneer Butter Masala"]
    : ["Spicy, under ₹300, in 30 minutes", "Mysore Masala Dosa"];
  const sky = weather ? `, ${weather.celsius}°C${weather.raining ? " and raining" : ""}` : "";
  return { reason: `${when[0].toUpperCase()}${when.slice(1)} in ${city}${sky}`, ideas: [
    { ask: mood, photo: moodPhoto }, { ask: meal, photo: mealPhoto }, { ask: "Kuch meetha khilao", photo: "Fruit Custard" },
  ] };
}
