import { NextResponse } from "next/server";
import {
  FriendlyError,
  PIXEL_BOX_SCHEMA,
  askAboutPhoto,
  errorResponse,
  pixelBoxToFractions,
  readPhotoRequest,
} from "@/lib/claude";
import type { Person } from "@/lib/types";

// Two jobs for group photos:
//   mode "detect": find the people in the photo, left to right.
//   mode "pick":   given the people found and the guest's description
//                  ("the woman in the pink saree"), say which one(s) they mean.
export const runtime = "nodejs";
export const maxDuration = 60;

const MAX_PEOPLE = 15;

const DETECT_SCHEMA = {
  type: "object",
  properties: {
    people: {
      type: "array",
      items: {
        type: "object",
        properties: {
          label: { type: "string" },
          box: PIXEL_BOX_SCHEMA,
        },
        required: ["label", "box"],
        additionalProperties: false,
      },
    },
    page_text: { type: "string" },
  },
  required: ["people", "page_text"],
  additionalProperties: false,
} as const;

const PICK_SCHEMA = {
  type: "object",
  properties: {
    person_numbers: { type: "array", items: { type: "integer" } },
    reason: { type: "string" },
  },
  required: ["person_numbers", "reason"],
  additionalProperties: false,
} as const;

function detectPrompt(width: number, height: number): string {
  return `This is a photo from an Indian wedding or celebration. Find the people in it whose outfits a guest might want to catalogue.

- Include each person whose clothing is clearly visible, even if partly hidden behind someone else.
- Skip tiny, blurry figures far in the background and people only a sliver of whom is in the frame.
- At most ${MAX_PEOPLE} people; if there are more, keep the most prominent.

For each person give:
- label: a short description of their outfit to tell them apart, without naming or judging anyone, e.g. "woman in pink lehenga", "man in ivory sherwani with red safa", "girl in yellow anarkali".
- box: a bounding box around the whole visible person, head to toe, including every piece they wear or carry (headpieces, dupattas, bags, shoes), in pixel coordinates of this image, which is ${width} px wide and ${height} px tall. The origin (0, 0) is the top-left corner; x1,y1 is the top-left and x2,y2 the bottom-right.

If there are no people, return an empty list.

page_text: if the image is a screenshot (an Instagram post, a designer's website, an order confirmation) or otherwise shows text, copy out the text that could identify designers, brands, collections or prices: account handles, captions, tags, logos, product titles, order lines and prices. Keep it under 600 characters. Use "" if there is none.`;
}

function pickPrompt(people: Person[], description: string): string {
  const list = people.map((p, i) => `${i + 1}: ${p.label || "person"}`).join("\n");
  return `This photo from an Indian wedding has ${people.length} people outlined, each with a numbered box drawn on the photo:
${list}

The guest wants to save the look of: "${description}"

Which numbered person or people do they mean? Use what they wear and where they stand (left and right are as seen in the photo). Return their numbers in person_numbers. If the description fits nobody, or fits several people and it's unclear which is meant, return an empty list. Give a one-sentence reason, e.g. "Person 2 is the only one in a pink saree."`;
}

function readPeople(raw: unknown): Person[] {
  if (!Array.isArray(raw)) return [];
  const out: Person[] = [];
  for (const item of raw.slice(0, MAX_PEOPLE)) {
    if (!item || typeof item !== "object") continue;
    const p = item as Record<string, unknown>;
    const b = p.box as Record<string, unknown> | undefined;
    const nums = [b?.x1, b?.y1, b?.x2, b?.y2];
    if (!nums.every((n) => typeof n === "number" && n >= 0 && n <= 1)) continue;
    out.push({
      label: typeof p.label === "string" ? p.label.replace(/\s+/g, " ").trim().slice(0, 80) : "",
      box: { x1: nums[0] as number, y1: nums[1] as number, x2: nums[2] as number, y2: nums[3] as number },
    });
  }
  return out;
}

export async function POST(request: Request) {
  try {
    const body = await readPhotoRequest(request);

    if (body.mode === "pick") {
      const people = readPeople(body.people);
      const description =
        typeof body.description === "string" ? body.description.replace(/\s+/g, " ").trim().slice(0, 200) : "";
      if (people.length < 2 || !description) {
        throw new FriendlyError("Describe the person you want, e.g. “the woman in the pink saree”.", 400);
      }
      // The photo sent for this mode has the numbered boxes drawn on it.
      const parsed = (await askAboutPhoto(body, pickPrompt(people, description), PICK_SCHEMA, "medium")) as {
        person_numbers?: unknown;
        reason?: unknown;
      };
      const picked = Array.isArray(parsed?.person_numbers)
        ? [...new Set(parsed.person_numbers)].filter(
            (n): n is number => Number.isInteger(n) && (n as number) >= 1 && (n as number) <= people.length,
          )
        : [];
      return NextResponse.json({
        picked: picked.map((n) => n - 1), // 0-based for the browser
        reason: typeof parsed?.reason === "string" ? parsed.reason.trim() : "",
      });
    }

    // mode "detect"
    const parsed = (await askAboutPhoto(body, detectPrompt(body.width, body.height), DETECT_SCHEMA, "medium")) as {
      people?: unknown;
      page_text?: unknown;
    };
    if (!parsed || !Array.isArray(parsed.people)) {
      throw new FriendlyError("The AI's answer came back in an unexpected shape. Please try again.", 502);
    }
    const people: Person[] = [];
    for (const item of parsed.people.slice(0, MAX_PEOPLE)) {
      const p = (item ?? {}) as Record<string, unknown>;
      const box = pixelBoxToFractions(p.box, body.width, body.height);
      if (!box || box.x2 - box.x1 < 0.01 || box.y2 - box.y1 < 0.01) continue;
      people.push({ label: typeof p.label === "string" ? p.label.trim().slice(0, 80) : "", box });
    }
    // Left to right, by the center of each box.
    people.sort((a, b) => a.box.x1 + a.box.x2 - (b.box.x1 + b.box.x2));
    const pageText = typeof parsed.page_text === "string" ? parsed.page_text.trim().slice(0, 800) : "";
    return NextResponse.json({ people, pageText });
  } catch (error) {
    return errorResponse(error);
  }
}
