export const CATEGORIES = ["outfit", "jewelry", "bag", "shoes", "other"] as const;
export type Category = (typeof CATEGORIES)[number];

export const CATEGORY_LABELS: Record<Category, string> = {
  outfit: "Outfit",
  jewelry: "Jewelry",
  bag: "Bag",
  shoes: "Shoes",
  other: "Other",
};

/** Box corners as fractions (0 to 1) of the photo's width and height. */
export interface Box {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/** A piece as the API route returns it. */
export interface FoundPiece {
  name: string;
  category: Category;
  colors: string[];
  work: string;
  box: Box;
}

/** A piece saved in the closet. */
export interface ClosetPiece {
  id: string;
  name: string;
  category: Category;
  colors: string[];
  work: string;
  /** Small JPEG data URL cropped from the photo. */
  image: string;
  /** True when the user added it by hand because the AI missed it. */
  addedByHand: boolean;
  savedAt: string;
}

/** Accuracy numbers for one photo. */
export interface PhotoResult {
  id: string;
  savedAt: string;
  found: number;
  keptUnedited: number;
  edited: number;
  unticked: number;
  addedByHand: number;
}

export function isCategory(value: unknown): value is Category {
  return typeof value === "string" && (CATEGORIES as readonly string[]).includes(value);
}
