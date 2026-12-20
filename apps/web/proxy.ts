import { NextResponse, type NextRequest } from "next/server";

/** Sends visitors without a session to sign in. It is only a shortcut: every API call checks the session and role itself. */
export function proxy(req: NextRequest) {
  if (req.cookies.has("kq_session")) return NextResponse.next();
  const to = new URL("/login", req.url);
  to.searchParams.set("next", req.nextUrl.pathname + req.nextUrl.search);
  return NextResponse.redirect(to);
}
export const config = { matcher: ["/app/:path*", "/join"] };
