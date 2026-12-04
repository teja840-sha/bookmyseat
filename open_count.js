// Records one front-page open on a host the portfolio worker does not serve.
// Writes the same records as visitors.js (v: and p:), so /visitors can show the new apps.
// The browser id is the same st_vid cookie, Domain=sivateja.dev, so one person is one person across the sites.

const DAY_TTL = 60 * 24 * 3600;
const IST_MS = 330 * 60000;
const BOT_RE =
  /bot\b|crawl|spider|slurp|preview|fetcher|facebookexternalhit|facebot|whatsapp|telegram|discord|slackbot|linkedin|twitter|skype|pinterest|bingpreview|duckduck|yandex|baidu|semrush|ahrefs|bytespider|gptbot|chatgpt|claude|anthropic|perplexity|curl\/|wget|python|requests|axios|go-http|java\/|okhttp|node-fetch|postman|scrapy|pingdom|uptime|lighthouse|monitor|cloudflare|validator/i;
const SCANNER = [
  [/slackbot/i, "Slack link preview"],
  [/linkedinbot/i, "LinkedIn link preview"],
  [/whatsapp/i, "WhatsApp link preview"],
  [/googlebot|google-safety|googleother/i, "Google (preview or crawler)"],
  [/applebot/i, "Apple link preview"],
  [/bingbot|bingpreview/i, "Bing"],
  [/twitterbot/i, "X / Twitter link preview"],
  [/facebookexternalhit|facebot/i, "Facebook link preview"],
];

function istDay(ms) {
  return new Date(ms + IST_MS).toISOString().slice(0, 10);
}
function readCookie(request, name) {
  const raw = request.headers.get("cookie") || "";
  for (const part of raw.split(";")) {
    const i = part.indexOf("=");
    if (i >= 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return "";
}
function newId() {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}
function netShort(ip) {
  const s = String(ip || "anon").trim().toLowerCase();
  const person = `net:${s}`;
  let h = 0x811c9dc5;
  for (let i = 0; i < person.length; i++) {
    h ^= person.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}
function deviceOf(ua) {
  if (/ipad|tablet/i.test(ua) || (/android/i.test(ua) && !/mobile/i.test(ua))) return "tablet";
  if (/mobi|iphone|ipod|android/i.test(ua)) return "phone";
  return "desktop";
}
function family(ua) {
  const b = /edg\//i.test(ua) ? "Edge" : /firefox|fxios/i.test(ua) ? "Firefox" : /chrome|crios/i.test(ua) ? "Chrome" : /safari/i.test(ua) ? "Safari" : "other browser";
  const o = /windows/i.test(ua) ? "Windows" : /iphone|ipad|ipod/i.test(ua) ? "iOS" : /android/i.test(ua) ? "Android" : /mac os|macintosh/i.test(ua) ? "macOS" : /linux/i.test(ua) ? "Linux" : "";
  return o ? `${b} on ${o}` : b;
}
function isDocument(request) {
  if (request.method !== "GET") return false;
  const purpose = `${request.headers.get("sec-purpose") || ""}${request.headers.get("purpose") || ""}`.toLowerCase();
  if (purpose.includes("prefetch") || purpose.includes("prerender")) return false;
  const dest = (request.headers.get("sec-fetch-dest") || "").toLowerCase();
  const mode = (request.headers.get("sec-fetch-mode") || "").toLowerCase();
  if (dest || mode) return dest === "document" && mode === "navigate";
  return /text\/html/i.test(request.headers.get("accept") || "");
}

export function trackOpen(request, env, res, ctx) {
  try {
    if (!res || res.status !== 200) return res;
    if (!/text\/html/i.test(res.headers.get("content-type") || "")) return res;
    if (!isDocument(request)) return res;
    const kv = env?.ALLOWLIST;
    if (!kv || typeof kv.put !== "function") return res;
    const ua = request.headers.get("user-agent") || "";
    if (!ua) return res;
    const scanner = SCANNER.find(([re]) => re.test(ua));
    if (!scanner && BOT_RE.test(ua)) return res;
    const existing = readCookie(request, "st_vid").toLowerCase();
    const full = /^[a-f0-9]{32}$/.test(existing) ? existing : newId();
    const id = full.slice(0, 16);
    const out = new Response(res.body, res);
    if (full !== existing) {
      out.headers.append(
        "set-cookie",
        `st_vid=${full}; Domain=sivateja.dev; Path=/; Max-Age=${365 * 24 * 3600}; Secure; HttpOnly; SameSite=Lax`,
      );
    }
    const job = saveOpen(kv, request, id, ua, scanner ? scanner[1] : "");
    if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(job);
    return out;
  } catch {
    return res;
  }
}

async function saveOpen(kv, request, id, ua, scanner) {
  try {
    const host = new URL(request.url).hostname.toLowerCase();
    const now = Date.now();
    const day = istDay(now);
    const key = `v:${day}:${host}:${id}`;
    if ((await kv.get(key)) == null) {
      const ip = request.headers.get("cf-connecting-ip") || "";
      const meta = {
        t: now,
        c: String(request.cf?.country || "").slice(0, 2),
        d: deviceOf(ua),
        r: "",
        n: netShort(ip),
        ci: String(request.cf?.city || "").slice(0, 40),
        rg: String(request.cf?.region || "").slice(0, 40),
        as: String(request.cf?.asOrganization || "").slice(0, 60),
        an: Number(request.cf?.asn) || 0,
        tz: String(request.cf?.timezone || "").slice(0, 40),
        u: family(ua),
      };
      try {
        const ref = request.headers.get("referer");
        if (ref) meta.r = new URL(ref).hostname.toLowerCase().slice(0, 60);
      } catch { /* ignore a bad referrer */ }
      if (scanner) meta.a = scanner.slice(0, 70);
      await kv.put(key, "1", { expirationTtl: DAY_TTL, metadata: meta });
    }
    const person = `p:${day}:${id}`;
    const cur = await kv.getWithMetadata(person);
    const m = cur && cur.metadata ? cur.metadata : null;
    const site = {
      "multilingo.sivateja.dev": "multilingo",
      "lexiwiz.sivateja.dev": "lexiwiz",
      "mathlands.sivateja.dev": "mathlands",
      "dragonmathster.sivateja.dev": "dragon",
      "bookmyseat.sivateja.dev": "bookmyseat",
    }[host] || host.split(".")[0];
    let s = m && typeof m.s === "string" ? m.s : "";
    if (!s.split(",").some((x) => x.startsWith(`${site}@`))) s = s ? `${s},${site}@${now}` : `${site}@${now}`;
    const meta = {
      f: (m && m.f) || now,
      l: now,
      k: ((m && m.k) || 0) + 1,
      s,
      c: (m && m.c) || String(request.cf?.country || "").slice(0, 2),
      ci: (m && m.ci) || String(request.cf?.city || "").slice(0, 40),
      rg: (m && m.rg) || String(request.cf?.region || "").slice(0, 40),
      d: (m && m.d) || deviceOf(ua),
      n: (m && m.n) || netShort(request.headers.get("cf-connecting-ip") || ""),
      x: 1,
    };
    if (m && m.ia) meta.ia = m.ia;
    if (m && m.st) meta.st = m.st;
    await kv.put(person, "1", { expirationTtl: DAY_TTL, metadata: meta });
  } catch {
    // a missed count must not break the page
  }
}
