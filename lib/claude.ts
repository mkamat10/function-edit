import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { NextResponse } from "next/server";
import { isTestAuthorized } from "./testAuth";

// Server-only helpers shared by the API routes. ANTHROPIC_API_KEY is read here,
// on the server, and is never sent to the browser.

const MODEL = "claude-sonnet-5-5";
const MAX_BASE64_LENGTH = 4_000_000; // ~3 MB of JPEG, well above a 1600px photo

/** An error whose message is safe and friendly to show the user. */
export class FriendlyError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

export interface PhotoInput {
  image: string; // base64 JPEG
  width: number;
  height: number;
}

/** Reads the JSON body and checks the photo fields. */
export async function readPhotoRequest(request: Request): Promise<PhotoInput & Record<string, unknown>> {
  // The proxy checks this too; checking here as well means a proxy mistake can't open the AI to the public.
  if (!(await isTestAuthorized(request))) {
    throw new FriendlyError("You've been signed out of the photo test. Reload the page and enter the password.", 401);
  }
  if (!process.env.ANTHROPIC_API_KEY) {
    throw new FriendlyError("The app isn't set up yet: the server has no Anthropic API key.", 500);
  }
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    throw new FriendlyError("We couldn't read that photo. Please try again.", 400);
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
    throw new FriendlyError("That photo didn't come through properly. Please try again.", 400);
  }
  return { ...body, image, width, height };
}

/**
 * Sends one photo and a prompt to Claude and returns its JSON answer, parsed.
 * The answer is forced into `schema` with structured outputs, but callers still
 * validate it. Throws FriendlyError for anything that goes wrong.
 */
export async function askAboutPhoto(
  photo: PhotoInput,
  prompt: string,
  schema: Record<string, unknown>,
  effort: "low" | "medium" | "high",
): Promise<unknown> {
  const client = new Anthropic();
  let response;
  try {
    response = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 16000,
      // If a safety check declines the request, the API retries it on a fallback model.
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort, format: { type: "json_schema", schema } },
      messages: [
        {
          role: "user",
          content: [
            { type: "image", source: { type: "base64", media_type: "image/jpeg", data: photo.image } },
            { type: "text", text: prompt },
          ],
        },
      ],
    });
  } catch (error) {
    console.error("Claude call failed", error);
    if (error instanceof Anthropic.AuthenticationError) {
      throw new FriendlyError("The server's Anthropic API key isn't working. Check it in your Vercel settings.", 500);
    }
    if (error instanceof Anthropic.RateLimitError) {
      throw new FriendlyError("The AI is busy right now. Wait a moment and try again.", 429);
    }
    if (error instanceof Anthropic.BadRequestError) {
      throw new FriendlyError("The AI couldn't read this photo. Try a different one.", 400);
    }
    if (error instanceof Anthropic.APIConnectionError) {
      throw new FriendlyError("We couldn't reach the AI. Check your connection and try again.", 503);
    }
    throw new FriendlyError("The AI had a hiccup. Please try again.", 502);
  }

  if (response.stop_reason === "refusal") {
    throw new FriendlyError("The AI wouldn't look at this photo. Try a different one.", 422);
  }
  if (response.stop_reason === "max_tokens") {
    throw new FriendlyError("The AI's answer was too long to finish. Please try again.", 502);
  }
  const text = response.content
    .map((block) => (block.type === "text" ? block.text : ""))
    .join("")
    .trim();
  try {
    return JSON.parse(text);
  } catch {
    throw new FriendlyError("The AI's answer came back garbled. Please try again.", 502);
  }
}

/** Turns any thrown error into a JSON response with a friendly message. */
export function errorResponse(error: unknown) {
  if (error instanceof FriendlyError) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
  console.error("Unexpected error", error);
  return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 });
}

export const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

/** Validates a pixel box from Claude and converts it to fractions of the photo. */
export function pixelBoxToFractions(raw: unknown, width: number, height: number) {
  const b = (raw ?? {}) as Record<string, unknown>;
  const nums = [b.x1, b.y1, b.x2, b.y2].map((v) => (typeof v === "number" && Number.isFinite(v) ? v : NaN));
  if (nums.some(Number.isNaN)) return null;
  const [x1, y1, x2, y2] = nums;
  return {
    x1: clamp01(Math.min(x1, x2) / width),
    y1: clamp01(Math.min(y1, y2) / height),
    x2: clamp01(Math.max(x1, x2) / width),
    y2: clamp01(Math.max(y1, y2) / height),
  };
}

export const PIXEL_BOX_SCHEMA = {
  type: "object",
  properties: {
    x1: { type: "number" },
    y1: { type: "number" },
    x2: { type: "number" },
    y2: { type: "number" },
  },
  required: ["x1", "y1", "x2", "y2"],
  additionalProperties: false,
} as const;
