import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";

// Public: anyone can join the waitlist. The anon key can only insert rows
// (row-level security), so it can never read the list back.
export const runtime = "nodejs";

const WEDDING_COUNTS = ["1", "2-3", "4+"] as const;
// Deliberately simple: something@something.tld, no spaces. The database checks it again.
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function reply(status: number, body: Record<string, unknown>) {
  return NextResponse.json(body, { status });
}

export async function POST(request: Request) {
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return reply(400, { error: "Something went wrong. Please try again." });
  }

  // Bots fill in every field, including this hidden one. Pretend it worked.
  if (typeof body.company === "string" && body.company.trim() !== "") {
    return reply(200, { status: "joined" });
  }

  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  if (!email || email.length > 254 || !EMAIL_RE.test(email)) {
    return reply(400, { error: "Please enter a valid email address." });
  }
  const city = typeof body.city === "string" ? body.city.replace(/\s+/g, " ").trim().slice(0, 100) : "";
  const weddings = (WEDDING_COUNTS as readonly string[]).includes(body.weddings as string)
    ? (body.weddings as string)
    : null;

  const url = process.env.SUPABASE_URL;
  const anonKey = process.env.SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    console.error("Waitlist: SUPABASE_URL or SUPABASE_ANON_KEY is not set");
    return reply(503, { error: "Sign-ups aren't open just yet. Please try again soon." });
  }

  const supabase = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  // No .select() afterwards: the public can't read rows, only insert them.
  const { error } = await supabase.from("waitlist").insert({
    email,
    city: city || null,
    weddings_count: weddings,
  });

  if (error) {
    if (error.code === "23505") {
      // Unique violation: this email is already signed up.
      return reply(200, { status: "already" });
    }
    if (error.code === "23514") {
      // A check constraint in the database rejected the values.
      return reply(400, { error: "Please check your email address and try again." });
    }
    console.error("Waitlist insert failed", error.code, error.message);
    return reply(502, { error: "We couldn't add you just now. Please try again in a moment." });
  }
  return reply(200, { status: "joined" });
}
