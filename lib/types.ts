export const CATEGORIES = ["outfit", "jewelry", "bag", "shoes", "other"] as const;
export type Category = (typeof CATEGORIES)[number];

export const CATEGORY_LABELS: Record<Category, string> = {
  outfit: "Outfit",
  jewelry: "Jewelry",
  bag: "Bag",
  shoes: "Shoes",
  other: "Other",
};

export const JEWELRY_SUBCATEGORIES = [
  "necklace",
  "earrings",
  "rings",
  "bracelets_bangles",
  "watches",
  "headpiece",
  "other",
] as const;
export type JewelrySubcategory = (typeof JEWELRY_SUBCATEGORIES)[number];

/** Labels for one piece (checklist). */
export const SUBCATEGORY_LABELS: Record<JewelrySubcategory, string> = {
  necklace: "Necklace",
  earrings: "Earrings",
  rings: "Ring",
  bracelets_bangles: "Bracelet or bangles",
  watches: "Watch",
  headpiece: "Headpiece (maang tikka, matha patti)",
  other: "Other jewelry",
};

/** Labels for a group of pieces (closet filters). */
export const SUBCATEGORY_FILTER_LABELS: Record<JewelrySubcategory, string> = {
  necklace: "Necklaces",
  earrings: "Earrings",
  rings: "Rings",
  bracelets_bangles: "Bracelets & bangles",
  watches: "Watches",
  headpiece: "Headpieces",
  other: "Other",
};

/** Box corners as fractions (0 to 1) of the photo's width and height. */
export interface Box {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/** A person found in a photo. */
export interface Person {
  /** Short outfit description to tell people apart, e.g. "woman in pink lehenga". */
  label: string;
  box: Box;
}

export type DesignerConfidence = "high" | "low" | "none";

/** What the AI read (or guessed) about a piece's designer. */
export interface DesignerReading {
  /** Brand or designer name, as the AI read it. */
  name: string;
  /** Instagram handle without the @, if one was visible. */
  handle: string;
  /** "high": the name, handle or logo is visible. "low": a guess. "none": nothing to go on. */
  confidence: DesignerConfidence;
  /** Where it was read, e.g. "handle @monishajaising in the post header". */
  evidence: string;
}

/** A piece as the API route returns it. */
export interface FoundPiece {
  name: string;
  category: Category;
  /** Set for jewelry only. */
  subcategory: JewelrySubcategory | null;
  colors: string[];
  work: string;
  box: Box;
  /** Id of a closet piece the AI thinks this is, or null. */
  matchId: string | null;
  matchReason: string | null;
  designer: DesignerReading;
  /** Collection name, if shown. */
  collection: string;
  /** Price exactly as shown, with currency, if shown. */
  price: string;
}

/** What the browser sends the API route about each closet piece. */
export interface ClosetSummary {
  id: string;
  name: string;
  category: Category;
  subcategory: JewelrySubcategory | null;
  colors: string[];
  work: string;
}

export type PieceList = "closet" | "wishlist";

/** A piece saved in the closet or the wishlist. */
export interface ClosetPiece {
  id: string;
  name: string;
  category: Category;
  /** Jewelry only. Missing on pieces saved before subcategories existed. */
  subcategory?: JewelrySubcategory | null;
  colors: string[];
  work: string;
  /** Small JPEG data URL cropped from the photo. */
  image: string;
  /** True when the user added it by hand because the AI missed it. */
  addedByHand: boolean;
  savedAt: string;
  /** Every time it was seen in a photo, first one included. Missing on older pieces. */
  wornOn?: string[];
  /** Missing on older pieces, which are all in the closet. */
  list?: PieceList;
  /** Id in the designers table, or null. */
  designerId?: string | null;
  collection?: string;
  price?: string;
}

export function listOf(piece: ClosetPiece): PieceList {
  return piece.list ?? "closet";
}

/** Accuracy numbers for one photo. Match fields are missing on older records. */
export interface PhotoResult {
  id: string;
  savedAt: string;
  found: number;
  keptUnedited: number;
  edited: number;
  unticked: number;
  addedByHand: number;
  matchesSuggested?: number;
  matchesConfirmed?: number;
  duplicatesMissed?: number;
  /** People the AI found in the photo. Missing on older records. */
  peopleFound?: number;
  /** People whose looks were analyzed; 0 means the whole photo was. */
  peopleAnalyzed?: number;
  /** For a group photo where you described a person: did the AI's first pick stick? Null if you only tapped. */
  pickedRightFirstTry?: boolean | null;
}

export function isGroupPhoto(r: PhotoResult): boolean {
  return (r.peopleFound ?? 0) >= 2;
}

export function isCategory(value: unknown): value is Category {
  return typeof value === "string" && (CATEGORIES as readonly string[]).includes(value);
}

export function isJewelrySubcategory(value: unknown): value is JewelrySubcategory {
  return typeof value === "string" && (JEWELRY_SUBCATEGORIES as readonly string[]).includes(value);
}

export function timesWorn(piece: ClosetPiece): number {
  return piece.wornOn?.length || 1;
}
