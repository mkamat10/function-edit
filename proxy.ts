import { NextResponse, type NextRequest } from "next/server";
import { isTestAuthorized, testPassword } from "@/lib/testAuth";

// Guards the photo test and the API routes that call the AI. The waitlist
// home page (/) and its API stay public.
export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  if (pathname === "/test/login") return NextResponse.next();

  const isApi = pathname.startsWith("/api/");
  if (!testPassword()) {
    // Fail closed: without a password set, nobody gets in.
    const message = "The photo test is locked. Set TEST_PASSWORD in the environment to open it.";
    return isApi
      ? NextResponse.json({ error: message }, { status: 503 })
      : new NextResponse(message, { status: 503, headers: { "content-type": "text/plain; charset=utf-8" } });
  }

  if (await isTestAuthorized(request)) return NextResponse.next();

  if (isApi) {
    return NextResponse.json(
      { error: "You've been signed out of the photo test. Reload the page and enter the password." },
      { status: 401 },
    );
  }
  const login = new URL("/test/login", request.url);
  login.searchParams.set("next", pathname + search);
  return NextResponse.redirect(login);
}

export const config = {
  matcher: ["/test", "/test/:path*", "/api/extract", "/api/people"],
};
