/** The brand mark: an oil lamp drawn in one weight of line. */
export function LampArt({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 44" className={className} aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 17c7 0 9 6 17 6h22c0 9-7 13-15 13S14 31 11 25C9 21 7 19 4 17Z" />
      <path d="M22 23c1-5 5-7 10-7s9 2 10 7M32 16v-3M43 25c4-1 6-9 12-9 6 0 5 9-1 11-4 1-8 1-12 3M28 36l-3 5h13l-3-5" />
      <circle cx="32" cy="11" r="1.6" />
    </svg>
  );
}
