import type { ClosetPiece, PhotoResult } from "./types";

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

export const getCloset = () => read<ClosetPiece>(CLOSET_KEY);
export const getResults = () => read<PhotoResult>(RESULTS_KEY);

/**
 * Saves new closet pieces and the photo's accuracy record together.
 * Throws if the browser's storage is full.
 */
export function saveSession(pieces: ClosetPiece[], result: PhotoResult): void {
  const closet = getCloset();
  const results = getResults();
  write(CLOSET_KEY, [...pieces, ...closet]);
  try {
    write(RESULTS_KEY, [...results, result]);
  } catch (err) {
    // Keep the two lists consistent if the second write fails.
    write(CLOSET_KEY, closet);
    throw err;
  }
}

export function removeClosetPiece(id: string): void {
  write(CLOSET_KEY, getCloset().filter((p) => p.id !== id));
}

export function clearResults(): void {
  write(RESULTS_KEY, []);
}

export function newId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}
