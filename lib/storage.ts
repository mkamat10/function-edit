import { listOf, type ClosetPiece, type PhotoResult, type PieceList } from "./types";

const CLOSET_KEY = "function-edit:closet";
const RESULTS_KEY = "function-edit:results";

function read<T>(key: string): T[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function write<T>(key: string, value: T[]): void {
  window.localStorage.setItem(key, JSON.stringify(value));
}

/** Every saved piece, closet and wishlist together. */
export const getAllPieces = () => read<ClosetPiece>(CLOSET_KEY);
/** Pieces you own. */
export const getCloset = () => getAllPieces().filter((p) => listOf(p) === "closet");
export const getWishlist = () => getAllPieces().filter((p) => listOf(p) === "wishlist");
export const getResults = () => read<PhotoResult>(RESULTS_KEY);

/**
 * Saves a reviewed photo in one go: new closet pieces, a re-wear on each closet
 * piece the photo shows again, and the photo's accuracy record.
 * Throws if the browser's storage is full.
 */
export function saveSession(
  newPieces: ClosetPiece[],
  wornAgainIds: string[],
  wornOn: string,
  result: PhotoResult,
): void {
  const closet = getAllPieces();
  const results = getResults();
  const again = new Set(wornAgainIds);
  const updated = closet.map((p) =>
    again.has(p.id) ? { ...p, wornOn: [...(p.wornOn ?? [p.savedAt]), wornOn] } : p,
  );
  write(CLOSET_KEY, [...newPieces, ...updated]);
  try {
    write(RESULTS_KEY, [...results, result]);
  } catch (err) {
    // Keep the two lists consistent if the second write fails.
    write(CLOSET_KEY, closet);
    throw err;
  }
}

export function removeClosetPiece(id: string): void {
  write(CLOSET_KEY, getAllPieces().filter((p) => p.id !== id));
}

/** Moves a piece between the wishlist and the closet, e.g. once you've bought it. */
export function movePiece(id: string, list: PieceList): void {
  write(
    CLOSET_KEY,
    getAllPieces().map((p) => (p.id === id ? { ...p, list } : p)),
  );
}

export function clearResults(): void {
  write(RESULTS_KEY, []);
}

export function newId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}
