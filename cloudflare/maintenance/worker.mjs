export default {
  async fetch(request, env) {
    const expected = env.BYPASS_SECRET;
    const supplied = request.headers.get("x-gfc-maintenance-bypass");
    if (expected && supplied && constantTimeEqual(supplied, expected)) {
      return env.CUTOVER_APP.fetch(request);
    }
    const url = new URL(request.url);
    const headers = new Headers({ "Retry-After": "300", "Cache-Control": "no-store" });
    if (url.pathname === "/api" || url.pathname.startsWith("/api/") || url.pathname === "/version.json") {
      headers.set("Content-Type", "application/json; charset=utf-8");
      return new Response(JSON.stringify({ error: "scheduled_maintenance", message: "GFC is temporarily unavailable during scheduled maintenance." }), { status: 503, headers });
    }
    headers.set("Content-Type", "text/html; charset=utf-8");
    return new Response("<!doctype html><html lang=\"en\"><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>GFC maintenance</title><h1>GFC is temporarily unavailable</h1><p>We are completing scheduled maintenance. Please try again in a few minutes.</p></html>", { status: 503, headers });
  }
};

function constantTimeEqual(a, b) {
  const encoder = new TextEncoder();
  const left = encoder.encode(a), right = encoder.encode(b);
  let diff = left.length ^ right.length;
  const length = Math.max(left.length, right.length);
  for (let i = 0; i < length; i++) diff |= (left[i] || 0) ^ (right[i] || 0);
  return diff === 0;
}

