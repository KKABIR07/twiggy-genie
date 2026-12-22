const LABEL = { veg: "Vegetarian", egg: "Contains egg", nonveg: "Non-vegetarian" } as const;
const COLOR = { veg: "text-veg", egg: "text-egg", nonveg: "text-nonveg" } as const;

/** The mark printed on food packets in India: green dot for veg, brown triangle for non-veg. */
export function VegMark({ type }: { type: keyof typeof LABEL }) {
  return (
    <svg viewBox="0 0 16 16" role="img" aria-label={LABEL[type]} className={`size-4 shrink-0 ${COLOR[type]}`}>
      <rect x="1" y="1" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" />
      {type === "veg" ? <circle cx="8" cy="8" r="3.5" fill="currentColor" /> : <path d="M8 4l4 7.5H4z" fill="currentColor" />}
    </svg>
  );
}
