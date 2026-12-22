// Zwischenstelle für Flugblick 3D (Cloudflare Worker).
// Holt Flugzeugpositionen und erlaubt deiner Seite den Abruf.

const SOURCE = "adsb.lol";            // oder "adsb.fi" (nur privat, nicht kommerziell)
const ALLOWED_ORIGIN = "*";           // besser: "https://DEINNAME.github.io" (ohne Schrägstrich am Ende)

const SOURCES = {
  "adsb.lol": (lat, lon, r) => `https://api.adsb.lol/v2/point/${lat}/${lon}/${r}`,
  "adsb.fi": (lat, lon, r) => `https://opendata.adsb.fi/api/v3/lat/${lat}/lon/${lon}/dist/${r}`
};
const memory = new Map();             // kurzer Zwischenspeicher, schont das Kontingent

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin");
    const headers = { "Access-Control-Allow-Origin": ALLOWED_ORIGIN, "Content-Type": "application/json",
                      "Access-Control-Expose-Headers": "Retry-After" };
    const answer = (body, status = 200, extra = {}) =>
      new Response(body, { status, headers: { ...headers, ...extra } });
    if (request.method !== "GET") return answer('{"error":"method"}', 405);
    if (ALLOWED_ORIGIN !== "*" && origin !== ALLOWED_ORIGIN) return answer('{"error":"origin"}', 403);

    const q = new URL(request.url).searchParams;
    const lat = Number(q.get("lat")), lon = Number(q.get("lon")), radius = Number(q.get("radius"));
    if (!q.has("lat") || !q.has("lon") || !(Math.abs(lat) <= 90) || !(Math.abs(lon) <= 180) || !(radius > 0))
      return answer('{"error":"parameter"}', 400);
    const url = SOURCES[SOURCE](lat.toFixed(2), lon.toFixed(2), Math.min(250, Math.ceil(radius)));

    const hit = memory.get(url);
    if (hit && Date.now() - hit.time < 8000) return answer(hit.body);

    const send = { "User-Agent": "Flugblick3D (privates Projekt)" };
    if (SOURCE === "adsb.lol" && env.API_KEY) send["x-api-key"] = env.API_KEY;
    const res = await fetch(url, { headers: send });
    if (!res.ok) {
      const wait = res.headers.get("Retry-After");
      return answer(JSON.stringify({ error: "source", status: res.status }), res.status,
                    wait ? { "Retry-After": wait } : {});
    }
    const data = await res.json();
    const body = JSON.stringify({ ac: data.ac || data.aircraft || [] });
    if (memory.size > 100) memory.clear();
    memory.set(url, { time: Date.now(), body });
    return answer(body);
  }
};
