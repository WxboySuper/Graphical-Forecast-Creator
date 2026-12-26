const BYPASS_HEADER = "x-gfc-maintenance-bypass";

export default {
  async fetch(request, env) {
    if (isOwnerBypass(request, env)) return forwardToApp(request, env);
    const url = new URL(request.url);
    const headers = new Headers({ "Retry-After": "300", "Cache-Control": "no-store" });
    if (wantsJson(url.pathname)) {
      headers.set("Content-Type", "application/json; charset=utf-8");
      return new Response(JSON.stringify({ error: "scheduled_maintenance", message: "GFC is temporarily unavailable during scheduled maintenance." }), { status: 503, headers });
    }
    headers.set("Content-Type", "text/html; charset=utf-8");
    return new Response("<!doctype html><html lang=\"en\"><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>GFC maintenance</title><h1>GFC is temporarily unavailable</h1><p>We are completing scheduled maintenance. Please try again in a few minutes.</p></html>", { status: 503, headers });
  }
};

function isOwnerBypass(request, env) {
  const expected = env.BYPASS_SECRET;
  const supplied = request.headers.get(BYPASS_HEADER);
  // A missing app binding fails closed to the maintenance response.
  if (!env.CUTOVER_APP) return false;
  if (!expected || !supplied) return false;
  return constantTimeEqual(supplied, expected);
}

// The secret stops here, so the app never sees or logs it.
function forwardToApp(request, env) {
  const headers = new Headers(request.headers);
  headers.delete(BYPASS_HEADER);
  return env.CUTOVER_APP.fetch(new Request(request, { headers }));
}

function wantsJson(pathname) {
  return pathname === "/api" || pathname.startsWith("/api/") || pathname === "/version.json";
}

function constantTimeEqual(a, b) {
  const encoder = new TextEncoder();
  const left = encoder.encode(a), right = encoder.encode(b);
  let diff = left.length ^ right.length;
  const length = Math.max(left.length, right.length);
  for (let i = 0; i < length; i++) diff |= (left[i] || 0) ^ (right[i] || 0);
  return diff === 0;
}

