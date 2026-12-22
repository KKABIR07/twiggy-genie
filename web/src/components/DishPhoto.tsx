import Image from "next/image";

/** "Masala Dosa (Large)" and "Masala Dosa" share one photo. */
export function dishPhoto(name: string): string {
  const slug = name.replace(/ \((Combo|Large|Regular|Special)\)$/, "").toLowerCase().replace(/[^a-z]+/g, "-").replace(/-$/, "");
  return `/dishes/${slug}.webp`;
}

/** Decorative: the dish name is always written beside it. Already sized for the web. */
export function DishPhoto({ name, className = "" }: { name: string; className?: string }) {
  return <Image src={dishPhoto(name)} alt="" width={720} height={540} unoptimized className={`bg-raised object-cover ${className}`} />;
}
