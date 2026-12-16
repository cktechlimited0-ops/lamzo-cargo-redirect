// admin.lamzocargo.com opens the dashboard directly at the root.
export default function middleware(request) {
  const url = new URL(request.url);
  if (url.hostname.startsWith("admin.") && url.pathname === "/") {
    url.pathname = "/admin.html";
    return new Response(null, {
      headers: { "x-middleware-rewrite": url.toString() },
    });
  }
}

export const config = { matcher: "/" };
