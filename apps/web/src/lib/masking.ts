import type { ConfidenceBucket, MaskedMatch } from "@/lib/search";

/**
 * Masked-match PRESENTATION helpers (issue #10). Isomorphic (no server-only
 * deps). The masking CONTRACT — what a Default user is allowed to receive — lives
 * server-side in `@/lib/search` and is enforced by the search DAL (#9). This
 * module only decides how those already-masked fields are LABELLED and COLORED in
 * the public UI. It deliberately cannot widen the projection: it consumes a
 * `MaskedMatch`, which by type has no name / exact location / photo.
 */

export type { MaskedMatch, ConfidenceBucket } from "@/lib/search";

export interface ConfidencePresentation {
  label: string;
  /** Tailwind bg/text classes drawn from the §2 semantic status tokens. */
  chip: string;
  icon: string;
}

export const CONFIDENCE: Record<ConfidenceBucket, ConfidencePresentation> = {
  likely: {
    label: "Likely match",
    chip: "bg-status-returned-bg text-status-returned-text",
    icon: "verified",
  },
  possible: {
    label: "Possible match",
    chip: "bg-status-pending-bg text-status-pending-text",
    icon: "help",
  },
};

/** A stable, category-derived accent for the (photo-less) masked card header. */
const HEADER_ACCENTS = [
  "from-primary/25 to-primary/5",
  "from-secondary/25 to-secondary/5",
  "from-tertiary/25 to-tertiary/5",
] as const;

export function headerAccent(category: string): string {
  let hash = 0;
  for (let i = 0; i < category.length; i += 1) {
    hash = (hash * 31 + category.charCodeAt(i)) >>> 0;
  }
  return HEADER_ACCENTS[hash % HEADER_ACCENTS.length]!;
}

/** A coarse Material Symbol per common category (falls back to a generic icon). */
const CATEGORY_ICONS: Record<string, string> = {
  bag: "backpack",
  backpack: "backpack",
  wallet: "wallet",
  purse: "wallet",
  phone: "smartphone",
  electronics: "devices",
  keys: "key",
  jewelry: "diamond",
  glasses: "eyeglasses",
  clothing: "checkroom",
  umbrella: "umbrella",
  book: "menu_book",
  documents: "description",
};

export function categoryIcon(category: string): string {
  return CATEGORY_ICONS[category.trim().toLowerCase()] ?? "inventory_2";
}

/** Human "Found on <date>" using day precision (the masked match carries a day). */
export function formatFoundDate(iso: string): string {
  const d = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat("en", {
    year: "numeric",
    month: "long",
    day: "numeric",
  }).format(d);
}

/** Defensive UI guard: assert an object carries none of the forbidden fields. */
export function isSafeMaskedMatch(m: MaskedMatch): boolean {
  const forbidden = ["name", "description", "id", "itemId", "photoUrl", "url", "room"];
  const obj = m as unknown as Record<string, unknown>;
  return !forbidden.some((k) => k in obj);
}
