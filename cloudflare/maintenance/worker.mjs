const BYPASS_HEADER = "x-gfc-maintenance-bypass";

export default {
  async fetch(request, env) {
    if (isOwnerBypass(request, env)) return forwardToApp(request, env);
    const url = new URL(request.url);
    const headers = new Headers({ "Retry-After": "300", "Cache-Control": "no-store" });
    if (wantsJson(url.pathname)) {
      headers.set("Content-Type", "application/json; charset=utf-8");
      return new Response(JSON.stringify({ error: "scheduled_maintenance", message: "GFC is down for the 3.0 upgrade. Updates: https://status.gfcweather.com" }), { status: 503, headers });
    }
    headers.set("Content-Type", "text/html; charset=utf-8");
    return new Response("<!doctype html><html lang=\"en\"><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>GFC is down for the 3.0 upgrade</title><body style=\"font-family:system-ui,sans-serif;max-width:34rem;margin:15vh auto;padding:0 1.25rem;line-height:1.5\"><h1>GFC is down while we move to version 3.0</h1><p><strong><a href=\"https://status.gfcweather.com\">Follow updates at status.gfcweather.com</a></strong></p><p>The app and website are offline while we upgrade. Forecasts saved on your device and in the cloud are safe, and there is nothing you need to do.</p><p>When we are back, sign in again using the same email as before. If you used a password, choose Create account with that email and set a new one. Updates are also posted in the GFC Discord.</p></body></html>", { status: 503, headers });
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

