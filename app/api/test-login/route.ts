import { NextResponse } from "next/server";
import { TEST_COOKIE, TEST_COOKIE_MAX_AGE, safeEqual, testPassword, tokenFor } from "@/lib/testAuth";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const password = testPassword();
  if (!password) {
    return NextResponse.json(
      { error: "The photo test is locked. Set TEST_PASSWORD in the environment to open it." },
      { status: 503 },
    );
  }
  let given = "";
  try {
    const body = await request.json();
    given = typeof body?.password === "string" ? body.password : "";
  } catch {
    // fall through with an empty password
  }
  if (!safeEqual(given, password)) {
    // A short pause makes guessing slower.
    await new Promise((r) => setTimeout(r, 600));
    return NextResponse.json({ error: "That password isn't right. Please try again." }, { status: 401 });
  }
  const res = NextResponse.json({ ok: true });
  res.cookies.set(TEST_COOKIE, await tokenFor(password), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: TEST_COOKIE_MAX_AGE,
  });
  return res;
}
