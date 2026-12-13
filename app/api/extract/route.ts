import Anthropic from "@anthropic-ai/sdk";
import { NextResponse } from "next/server";
import {
  CATEGORIES,
  JEWELRY_SUBCATEGORIES,
  isCategory,
  isJewelrySubcategory,
  type ClosetSummary,
  type FoundPiece,
} from "@/lib/types";

// Runs only on the server. ANTHROPIC_API_KEY is read here and never sent to the browser.
export const runtime = "nodejs";
export const maxDuration = 120;

const MODEL = "claude-sonnet-5-5";
const MAX_BASE64_LENGTH = 4_000_000; // ~3 MB of JPEG, well above a 1600px photo
const MAX_CLOSET_PIECES = 300; // keeps the prompt short; the most recent pieces come first

// The schema asks for pixel coordinates: Claude locates boxes more accurately in
// pixels than in fractions. The route converts them to fractions below.
const OUTPUT_SCHEMA = {
  type: "object",
  properties: {
    pieces: {
      type: "array",
      items: {
        type: "object",
        properties: {
          name: { type: "string" },
          category: { type: "string", enum: [...CATEGORIES] },
          subcategory: { type: "string", enum: [...JEWELRY_SUBCATEGORIES, "none"] },
          colors: { type: "array", items: { type: "string" } },
          work: { type: "string" },
          box: {
            type: "object",
            properties: {
              x1: { type: "number" },
              y1: { type: "number" },
              x2: { type: "number" },
              y2: { type: "number" },
            },
            required: ["x1", "y1", "x2", "y2"],
            additionalProperties: false,
          },
          match_id: { type: "string" },
          match_reason: { type: "string" },
        },
        required: ["name", "category", "subcategory", "colors", "work", "box", "match_id", "match_reason"],
        additionalProperties: false,
      },
    },
  },
  required: ["pieces"],
  additionalProperties: false,
} as const;

function buildPrompt(width: number, height: number, closetList: string): string {
  return `This is a photo from an Indian wedding or celebration. List every clothing piece and accessory you can see, so a guest can catalogue the outfits.

Rules:
- Ignore faces, bodies, hair and the people themselves. Describe only what they wear or carry.
- List every visible piece separately, including dupattas, blouses, lehengas, sarees, kurtas, sherwanis, churidars, stoles, safas and turbans, and every piece of jewelry (necklaces, earrings, maang tikkas, bangles, rings, nose rings, haath phools, kamarbandhs), plus bags, clutches, potlis and footwear.
- If several people are in the photo, list each person's pieces separately.
- Skip pieces that are almost entirely hidden or too blurry to describe.

For each piece give:
- name: a short, specific name a guest would use, with color and type, e.g. "Red banarasi saree", "Gold kundan choker", "Ivory embroidered juttis".
- category: one of outfit, jewelry, bag, shoes, other. Garments (saree, lehenga, blouse, dupatta, kurta, sherwani, etc.) are "outfit".
- subcategory: for jewelry, one of necklace (including chokers, haars, mangalsutras), earrings (including jhumkas, chandbalis, ear cuffs), rings, bracelets_bangles (including kadas, haath phools), watches, headpiece (maang tikka, matha patti, passa, sheeshphool), other (nose rings, kamarbandhs, anklets, brooches). For every piece that isn't jewelry, use "none".
- colors: the main colors, most prominent first, e.g. ["red", "gold"].
- work: the main embellishment or craft, e.g. zari, mirrorwork, sequin, gota patti, zardozi, kundan, polki, meenakari, chikankari, bandhani, block print. Use "none" if plain.
- box: a tight bounding box around the piece in pixel coordinates of this image, which is ${width} px wide and ${height} px tall. The origin (0, 0) is the top-left corner; x1,y1 is the top-left and x2,y2 the bottom-right of the box.
- match_id and match_reason: see below.

If you can see no clothing or accessories, return an empty list.

${closetList}`;
}

/** Describes the guest's closet for the prompt, with short refs (c1, c2...) in place of ids. */
function describeCloset(closet: ClosetSummary[]): string {
  if (closet.length === 0) {
    return `The guest's closet is empty, so set match_id and match_reason to "" for every piece.`;
  }
  const lines = closet.map((p, i) =>
    [
      `c${i + 1}`,
      p.name,
      p.subcategory ? `${p.category} / ${p.subcategory}` : p.category,
      p.colors.join(", ") || "-",
      p.work || "-",
    ].join(" | "),
  );
  return `Matching to the guest's closet:
Guests often wear the same pieces again at different functions. Below are the pieces already in this guest's closet, one per line: ref | name | category | colors | work.

${lines.join("\n")}

For each piece in the photo, set match_id to the ref (e.g. "c3") of a closet piece only if it is very likely the same physical piece: same type, same colors and the same distinctive work, border or motif. A merely similar piece (another red saree, another gold choker) is not a match. Then set match_reason to a short reason naming what matches, e.g. "same red banarasi saree with gold zari border". If there is no such piece, set both to "".`;
}

/** Reads the closet list the browser sent, ignoring anything malformed. */
function readCloset(raw: unknown): ClosetSummary[] {
  if (!Array.isArray(raw)) return [];
  const clean = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
  const out: ClosetSummary[] = [];
  for (const item of raw.slice(0, MAX_CLOSET_PIECES)) {
    if (!item || typeof item !== "object") continue;
    const p = item as Record<string, unknown>;
    const id = clean(p.id, 100);
    const name = clean(p.name, 120).replace(/[|\n]/g, " ");
    if (!id || !name || !isCategory(p.category)) continue;
    out.push({
      id,
      name,
      category: p.category,
      subcategory: p.category === "jewelry" && isJewelrySubcategory(p.subcategory) ? p.subcategory : null,
      colors: Array.isArray(p.colors)
        ? p.colors.slice(0, 6).map((c) => clean(c, 30).replace(/[|\n,]/g, " ")).filter(Boolean)
        : [],
      work: clean(p.work, 60).replace(/[|\n]/g, " "),
    });
  }
  return out;
}

function clamp01(n: number): number {
  return Math.min(1, Math.max(0, n));
}

/** Validates Claude's output and converts pixel boxes to fractions. Returns null if unusable. */
function normalizePieces(
  raw: unknown,
  width: number,
  height: number,
  closet: ClosetSummary[],
): FoundPiece[] | null {
  if (!raw || typeof raw !== "object" || !Array.isArray((raw as { pieces?: unknown }).pieces)) return null;
  const pieces: FoundPiece[] = [];
  for (const item of (raw as { pieces: unknown[] }).pieces) {
    if (!item || typeof item !== "object") continue;
    const p = item as Record<string, unknown>;
    const name = typeof p.name === "string" ? p.name.trim() : "";
    if (!name) continue;
    const b = (p.box ?? {}) as Record<string, unknown>;
    const nums = [b.x1, b.y1, b.x2, b.y2].map((v) => (typeof v === "number" && Number.isFinite(v) ? v : NaN));
    if (nums.some(Number.isNaN)) continue;
    const [x1, y1, x2, y2] = nums;
    const box = {
      x1: clamp01(Math.min(x1, x2) / width),
      y1: clamp01(Math.min(y1, y2) / height),
      x2: clamp01(Math.max(x1, x2) / width),
      y2: clamp01(Math.max(y1, y2) / height),
    };
    const category = isCategory(p.category) ? p.category : "other";
    // Match refs are "c1", "c2"... pointing into the closet list we sent.
    const ref = typeof p.match_id === "string" ? /^c(\d+)$/i.exec(p.match_id.trim()) : null;
    const matched = ref ? closet[Number(ref[1]) - 1] : undefined;
    const reason = typeof p.match_reason === "string" ? p.match_reason.trim() : "";
    pieces.push({
      name,
      category,
      subcategory:
        category === "jewelry" ? (isJewelrySubcategory(p.subcategory) ? p.subcategory : "other") : null,
      colors: Array.isArray(p.colors) ? p.colors.filter((c): c is string => typeof c === "string") : [],
      work: typeof p.work === "string" && p.work.trim() ? p.work.trim() : "none",
      box,
      matchId: matched ? matched.id : null,
      matchReason: matched ? reason || null : null,
    });
  }
  return pieces;
}

function fail(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

export async function POST(request: Request) {
  if (!process.env.ANTHROPIC_API_KEY) {
    return fail("The app isn't set up yet: the server has no Anthropic API key.", 500);
  }

  let body: { image?: unknown; width?: unknown; height?: unknown; closet?: unknown };
  try {
    body = await request.json();
  } catch {
    return fail("We couldn't read that photo. Please try again.", 400);
  }
  const { image, width, height } = body;
  if (
    typeof image !== "string" ||
    image.length === 0 ||
    image.length > MAX_BASE64_LENGTH ||
    typeof width !== "number" ||
    typeof height !== "number" ||
    width <= 0 ||
    height <= 0
  ) {
    return fail("That photo didn't come through properly. Please try again.", 400);
  }

  const closet = readCloset(body.closet);
  const client = new Anthropic();

  try {
    const response = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 16000,
      // If a safety check declines the request, the API retries it on a fallback model.
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: {
        effort: "high",
        format: { type: "json_schema", schema: OUTPUT_SCHEMA },
      },
      messages: [
        {
          role: "user",
          content: [
            { type: "image", source: { type: "base64", media_type: "image/jpeg", data: image } },
            { type: "text", text: buildPrompt(width, height, describeCloset(closet)) },
          ],
        },
      ],
    });

    if (response.stop_reason === "refusal") {
      return fail("The AI wouldn't look at this photo. Try a different one.", 422);
    }
    if (response.stop_reason === "max_tokens") {
      return fail("This photo has more pieces than the AI could list in one go. Please try again.", 502);
    }

    const text = response.content
      .map((block) => (block.type === "text" ? block.text : ""))
      .join("")
      .trim();

    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      return fail("The AI's answer came back garbled. Please try again.", 502);
    }

    const pieces = normalizePieces(parsed, width, height, closet);
    if (!pieces) {
      return fail("The AI's answer came back in an unexpected shape. Please try again.", 502);
    }
    return NextResponse.json({ pieces });
  } catch (error) {
    console.error("extract failed", error);
    if (error instanceof Anthropic.AuthenticationError) {
      return fail("The server's Anthropic API key isn't working. Check it in your Vercel settings.", 500);
    }
    if (error instanceof Anthropic.RateLimitError) {
      return fail("The AI is busy right now. Wait a moment and try again.", 429);
    }
    if (error instanceof Anthropic.BadRequestError) {
      return fail("The AI couldn't read this photo. Try a different one.", 400);
    }
    if (error instanceof Anthropic.APIConnectionError) {
      return fail("We couldn't reach the AI. Check your connection and try again.", 503);
    }
    if (error instanceof Anthropic.APIError) {
      return fail("The AI had a hiccup. Please try again.", 502);
    }
    return fail("Something went wrong. Please try again.", 500);
  }
}
