import type { Profile } from "@/lib/types";

export const CITIES = ["Bengaluru", "Chennai", "Delhi", "Hyderabad", "Mumbai", "Pune"];
const DIETS = [["veg", "Veg"], ["jain", "Jain"], ["eggetarian", "Veg and egg"], ["nonveg", "Everything"]] as const;
export const ALLERGENS = [["dairy", "Dairy"], ["egg", "Egg"], ["gluten", "Gluten"], ["peanut", "Peanut"], ["shellfish", "Shellfish"], ["soy", "Soy"], ["tree_nut", "Tree nuts"]] as const;
export const chip = "flex min-h-11 cursor-pointer items-center rounded-lg border border-line px-4 transition-colors hover:border-action has-checked:border-action has-checked:bg-action has-checked:text-action-ink has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-action";

export function ProfileFields({ profile }: { profile?: Profile }) {
  return (
    <>
      <fieldset>
        <legend className="mb-2 font-semibold">What do you eat?</legend>
        <div className="flex flex-wrap gap-2">
          {DIETS.map(([value, label]) => (
            <label key={value} className={chip}>
              <input type="radio" name="diet" value={value} defaultChecked={(profile?.diet ?? "veg") === value} className="sr-only" />{label}
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend className="mb-2 font-semibold">Any allergies?</legend>
        <div className="flex flex-wrap gap-2">
          {ALLERGENS.map(([value, label]) => (
            <label key={value} className={chip}>
              <input type="checkbox" name="allergens" value={value} defaultChecked={profile?.allergens.includes(value)} className="sr-only" />{label}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="font-semibold">City
          <select name="city" defaultValue={profile?.city ?? "Bengaluru"} className="input mt-1 font-normal">
            {CITIES.map((c) => <option key={c}>{c}</option>)}
          </select>
        </label>
        <label className="font-semibold">Usual budget (₹)
          <input name="budget" type="number" inputMode="numeric" min={1} max={100000} required defaultValue={profile?.budget ?? 500} className="input mt-1 font-normal" />
        </label>
      </div>
    </>
  );
}

export function readProfile(form: FormData, keep: string[] = []) {
  const known: string[] = ALLERGENS.map(([value]) => value);
  return {
    diet: String(form.get("diet")),
    // Allergens the form has no box for are kept, never silently dropped.
    allergens: [...form.getAll("allergens").map(String), ...keep.filter((a) => !known.includes(a))],
    city: String(form.get("city")),
    budget: Number(form.get("budget")),
    address_line: String(form.get("address_line") ?? "") || undefined,
  };
}
