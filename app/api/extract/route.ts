import { NextResponse } from "next/server";
import {
  PIXEL_BOX_SCHEMA,
  askAboutPhoto,
  errorResponse,
  pixelBoxToFractions,
  readPhotoRequest,
} from "@/lib/claude";
import {
  CATEGORIES,
  JEWELRY_SUBCATEGORIES,
  isCategory,
  isJewelrySubcategory,
  type ClosetSummary,
  type DesignerConfidence,
  type FoundPiece,
} from "@/lib/types";

// Runs only on the server, so the API key never reaches the browser.
export const runtime = "nodejs";
export const maxDuration = 120;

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
          box: PIXEL_BOX_SCHEMA,
          match_id: { type: "string" },
          match_reason: { type: "string" },
          designer_name: { type: "string" },
          designer_handle: { type: "string" },
          designer_confidence: { type: "string", enum: ["high", "low", "none"] },
          designer_evidence: { type: "string" },
          collection: { type: "string" },
          price: { type: "string" },
        },
        required: [
          "name",
          "category",
          "subcategory",
          "colors",
          "work",
          "box",
          "match_id",
          "match_reason",
          "designer_name",
          "designer_handle",
          "designer_confidence",
          "designer_evidence",
          "collection",
          "price",
        ],
        additionalProperties: false,
      },
    },
  },
  required: ["pieces"],
  additionalProperties: false,
} as const;

function buildPrompt(width: number, height: number, closetList: string, personNote: string): string {
  return `This is a photo from an Indian wedding or celebration. List every clothing piece and accessory you can see, so a guest can catalogue the outfits.
${personNote}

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
- designer_name, designer_handle, designer_confidence, designer_evidence, collection, price: see "Designer, collection and price".

If you can see no clothing or accessories, return an empty list.

Designer, collection and price:
The image may be a screenshot of an Instagram post, a designer's website or an order confirmation, or an ordinary photo. Read any visible text: the account handle, caption, tags, logos, labels, product titles and order lines.
- designer_name: the designer or brand of this piece, written as the brand writes it (e.g. "Monisha Jaising"), or "" if unknown.
- designer_handle: the brand's Instagram handle without the @ (e.g. "monishajaising"), only if it is visible; otherwise "".
- designer_confidence: "high" only if the brand's name, handle or logo is visible in the image and clearly applies to this piece. "low" if you are guessing, for example from the style, or a credit is visible but it's unclear which piece it applies to. "none" if there is nothing to go on; then designer_name and designer_handle must be "". An ordinary photo with no visible text is "none" for every piece.
- If a caption credits different brands for different pieces (e.g. "Lehenga: @label_a, jewelry: @label_b"), give each piece its own brand. A post by a brand's own account is a high-confidence credit for the pieces that brand makes, usually the outfit; don't extend it to jewelry or shoes unless the text says so.
- designer_evidence: a few words on where you read it, e.g. "handle @monishajaising in the post header". "" if none.
- collection: the collection name if shown for this piece (e.g. "Spring Summer 2025", "Gulnaar"), else "".
- price: the price exactly as shown for this piece, with its currency (e.g. "₹2,45,000", "$1,250"), else "".

${closetList}`;
}

/** Extra instructions when the photo is a crop around one person from a group photo. */
function describePersonFocus(person: unknown): string {
  if (!person || typeof person !== "object") return "";
  const p = person as Record<string, unknown>;
  const describe = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, 200) : "");
  const label = describe(p.label);
  const userText = describe(p.description);
  const pageText =
    typeof p.pageText === "string" ? p.pageText.replace(/\s+/g, " ").replace(/"""/g, "'").trim().slice(0, 800) : "";
  return `
This image is cropped from a group photo around one person${label ? ` (${label})` : ""}. List only the pieces worn or carried by that person, who fills most of the crop. Ignore pieces belonging to other people who are partly visible, especially at the edges.${userText ? ` The guest described the person they want as: "${userText}".` : ""}${
    pageText
      ? `
The full image, outside this crop, also shows this text (captions, handles, page text). Use it as evidence for designer, collection and price, with the same confidence rules; it counts as visible:
"""${pageText}"""`
      : ""
  }
`;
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

const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

/** Designer, collection and price for one piece, cleaned up. */
function readDesignerFields(p: Record<string, unknown>): Pick<FoundPiece, "designer" | "collection" | "price"> {
  let name = text(p.designer_name, 80);
  let handle = text(p.designer_handle, 60).replace(/^@/, "");
  let confidence: DesignerConfidence =
    p.designer_confidence === "high" || p.designer_confidence === "low" ? p.designer_confidence : "none";
  if (!name && !handle) confidence = "none";
  if (confidence === "none") {
    name = "";
    handle = "";
  }
  return {
    designer: { name, handle, confidence, evidence: confidence === "none" ? "" : text(p.designer_evidence, 120) },
    collection: text(p.collection, 80),
    price: text(p.price, 40),
  };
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
    const box = pixelBoxToFractions(p.box, width, height);
    if (!box) continue;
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
      ...readDesignerFields(p),
    });
  }
  return pieces;
}

export async function POST(request: Request) {
  try {
    const body = await readPhotoRequest(request);
    const closet = readCloset(body.closet);
    const prompt = buildPrompt(body.width, body.height, describeCloset(closet), describePersonFocus(body.person));
    const parsed = await askAboutPhoto(body, prompt, OUTPUT_SCHEMA, "high");
    const pieces = normalizePieces(parsed, body.width, body.height, closet);
    if (!pieces) {
      return NextResponse.json(
        { error: "The AI's answer came back in an unexpected shape. Please try again." },
        { status: 502 },
      );
    }
    return NextResponse.json({ pieces });
  } catch (error) {
    return errorResponse(error);
  }
}
