/** Flat lamp: the logo, the busy indicator and the still image when 3D is off. */
export function LampArt({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 120 90" className={className} aria-hidden="true" fill="none">
      <path d="M12 40c10-2 16 10 28 10h44c8 0 14-6 14-14 14 0 14 24-6 26-6 10-18 14-32 14S36 70 30 60C20 58 14 50 12 40Z" fill="currentColor" />
      <path d="M44 46c2-10 8-14 16-14s14 4 16 14H44Z" fill="var(--action)" />
      <circle cx="60" cy="27" r="5" fill="currentColor" />
      <path d="M44 80h32l5 7H39l5-7Z" fill="currentColor" />
      <path d="M14 33c-8-8 6-12-2-22" stroke="var(--action)" strokeWidth="4" strokeLinecap="round" />
    </svg>
  );
}
