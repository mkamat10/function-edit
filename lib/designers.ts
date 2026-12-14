import { newId } from "./storage";

export interface Designer {
  id: string;
  name: string;
  /** Without the @. */
  instagram: string;
  website: string;
  /** Other spellings, handles or names this designer appears under. */
  aliases: string[];
}

const DESIGNERS_KEY = "function-edit:designers";

// A starter list of well-known Indian designers and labels, names only. Handles
// and websites are left blank rather than guessed; add them on the Designers
// screen. Handles like "sabyasachiofficial" or "manishmalhotra05" still match,
// because matching ignores words like "official" and trailing numbers.
const STARTER_DESIGNERS: Omit<Designer, "id">[] = [
  { name: "Sabyasachi", aliases: ["Sabyasachi Mukherjee"] },
  { name: "Manish Malhotra", aliases: [] },
  { name: "Anita Dongre", aliases: [] },
  { name: "Tarun Tahiliani", aliases: [] },
  { name: "Abu Jani Sandeep Khosla", aliases: ["AJSK"] },
  { name: "Anamika Khanna", aliases: [] },
  { name: "Rahul Mishra", aliases: [] },
  { name: "Falguni Shane Peacock", aliases: [] },
  { name: "Gaurav Gupta", aliases: [] },
  { name: "Amit Aggarwal", aliases: [] },
  { name: "Ritu Kumar", aliases: [] },
  { name: "Monisha Jaising", aliases: [] },
  { name: "Arpita Mehta", aliases: [] },
  { name: "Payal Singhal", aliases: [] },
  { name: "Seema Gujral", aliases: [] },
  { name: "Ridhi Mehra", aliases: [] },
  { name: "Shyamal & Bhumika", aliases: ["Shyamal and Bhumika"] },
  { name: "Masaba", aliases: ["House of Masaba", "Masaba Gupta"] },
  { name: "Raw Mango", aliases: [] },
  { name: "Torani", aliases: [] },
  { name: "Jade by Monica and Karishma", aliases: ["Jade"] },
  { name: "Kalki Fashion", aliases: ["Kalki"] },
  { name: "Amrapali Jewels", aliases: ["Amrapali"] },
  { name: "Sunita Shekhawat", aliases: [] },
  { name: "Tanishq", aliases: [] },
].map((d) => ({ instagram: "", website: "", ...d }));

export function getDesigners(): Designer[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(DESIGNERS_KEY);
    if (raw === null) {
      // First run: start from the starter list.
      const seeded = STARTER_DESIGNERS.map((d) => ({ ...d, id: newId() }));
      saveDesigners(seeded);
      return seeded;
    }
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveDesigners(designers: Designer[]): void {
  window.localStorage.setItem(DESIGNERS_KEY, JSON.stringify(designers));
}

export function addDesigner(fields: Omit<Designer, "id">): Designer {
  const designer: Designer = {
    id: newId(),
    name: fields.name.trim(),
    instagram: cleanHandle(fields.instagram),
    website: fields.website.trim(),
    aliases: fields.aliases.map((a) => a.trim()).filter(Boolean),
  };
  saveDesigners([...getDesigners(), designer]);
  return designer;
}

export function updateDesigner(updated: Designer): void {
  saveDesigners(getDesigners().map((d) => (d.id === updated.id ? updated : d)));
}

/** Remembers another way of writing a designer, so it matches next time. */
export function addAlias(designerId: string, alias: string): void {
  const text = alias.trim();
  if (!text) return;
  const designers = getDesigners();
  const d = designers.find((x) => x.id === designerId);
  if (!d || matchesDesigner(d, text)) return;
  saveDesigners(designers.map((x) => (x.id === designerId ? { ...x, aliases: [...x.aliases, text] } : x)));
}

/** Saves an Instagram handle the AI read clearly, if the designer has none yet and it matches them. */
export function learnHandle(designerId: string, handle: string): void {
  const h = cleanHandle(handle);
  if (!h) return;
  const designers = getDesigners();
  const d = designers.find((x) => x.id === designerId);
  if (!d || d.instagram || !matchesDesigner(d, h)) return;
  saveDesigners(designers.map((x) => (x.id === designerId ? { ...x, instagram: h } : x)));
}

export function cleanHandle(handle: string): string {
  return handle
    .trim()
    .replace(/^https?:\/\/(www\.)?instagram\.com\//i, "")
    .replace(/^@/, "")
    .replace(/\/.*$/, "");
}

// Words that often pad out handles and shop names but aren't part of the name.
const PADDING = ["official", "officiel", "india", "hq", "studio", "studios", "label", "couture", "store", "shop", "online", "the"];

/**
 * Squashes a name, handle or website into comparable keys: lowercase letters
 * and digits only, with padding words, web addresses and trailing numbers removed.
 * "@ManishMalhotra05" -> "manishmalhotra"; "sabyasachiofficial" -> "sabyasachi".
 */
export function matchKeys(text: string): string[] {
  let t = text.toLowerCase().trim();
  t = t.replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/^@/, "");
  t = t.replace(/\.(com|in|co\.in|co|net|org|shop|store)(\/.*)?$/, "");
  const squashed = t.replace(/[^a-z0-9]/g, "");
  const keys = new Set<string>();
  const add = (k: string) => {
    if (k.length >= 3) keys.add(k);
  };
  add(squashed);
  add(squashed.replace(/\d+$/, ""));
  // Strip padding words from either end, repeatedly.
  let stripped = squashed.replace(/\d+$/, "");
  for (let i = 0; i < 3; i++) {
    for (const word of PADDING) {
      if (stripped.endsWith(word) && stripped.length > word.length + 2) stripped = stripped.slice(0, -word.length);
      if (stripped.startsWith(word) && stripped.length > word.length + 2) stripped = stripped.slice(word.length);
    }
    stripped = stripped.replace(/\d+$/, "");
  }
  add(stripped);
  return [...keys];
}

function designerKeys(d: Designer): Set<string> {
  const all = [d.name, d.instagram, d.website, ...d.aliases].filter(Boolean);
  return new Set(all.flatMap(matchKeys));
}

export function matchesDesigner(d: Designer, text: string): boolean {
  const keys = designerKeys(d);
  return matchKeys(text).some((k) => keys.has(k));
}

/**
 * Finds the designer that the AI's reading refers to, by name, handle and
 * aliases. Exact matches only (after squashing): it never guesses.
 */
export function findDesigner(designers: Designer[], ...texts: string[]): Designer | null {
  for (const text of texts) {
    if (!text?.trim()) continue;
    const hit = designers.find((d) => matchesDesigner(d, text));
    if (hit) return hit;
  }
  return null;
}

/** Designers whose name, handle or alias contains what was typed, best first. */
export function searchDesigners(designers: Designer[], query: string, limit = 6): Designer[] {
  const q = query.toLowerCase().replace(/^@/, "").trim();
  if (!q) return [];
  const squashedQ = q.replace(/[^a-z0-9]/g, "");
  const score = (d: Designer) => {
    const name = d.name.toLowerCase();
    if (name.startsWith(q)) return 0;
    if (name.split(/\s+/).some((w) => w.startsWith(q))) return 1;
    const others = [d.instagram, ...d.aliases].map((s) => s.toLowerCase().replace(/[^a-z0-9]/g, ""));
    if (squashedQ && (name.replace(/[^a-z0-9]/g, "").includes(squashedQ) || others.some((o) => o.includes(squashedQ))))
      return 2;
    return -1;
  };
  return designers
    .map((d) => ({ d, s: score(d) }))
    .filter((x) => x.s >= 0)
    .sort((a, b) => a.s - b.s || a.d.name.localeCompare(b.d.name))
    .slice(0, limit)
    .map((x) => x.d);
}
