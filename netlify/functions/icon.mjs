import { createHmac, timingSafeEqual } from "node:crypto";
import { lookup } from "node:dns/promises";

// Busca o ícone de um site (só para quem fez login). Devolve { icon: "data:image/..." } ou { icon: null }.
const secret = () => process.env.SESSION_SECRET || process.env.ADMIN_PASS || "";
const sign = (p) => createHmac("sha256", secret()).update(p).digest("base64url");
const same = (a, b) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };
const valid = (req) => {
  const [p, s] = (req.headers.get("authorization") || "").replace("Bearer ", "").split(".");
  return !!(p && s && secret() && same(sign(p), s) && Number(p) > Date.now());
};
const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { "content-type": "application/json", "cache-control": "no-store" } });

// recusa endereços internos
const PRIV = /^(127\.|10\.|0\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|::1$|fc|fd|fe80)/i;
async function safe(u) {
  try {
    const x = new URL(u);
    if (!/^https?:$/.test(x.protocol) || x.hostname === "localhost") return false;
    return !PRIV.test((await lookup(x.hostname)).address);
  } catch { return false; }
}
async function get(u, ms = 3500, max = 2e5) {
  try {
    if (!(await safe(u))) return null;
    const r = await fetch(u, { signal: AbortSignal.timeout(ms), redirect: "follow", headers: { "user-agent": "Mozilla/5.0 (compatible; FavIcon/1.0)", accept: "*/*" } });
    if (!r.ok || !(await safe(r.url))) return null;
    const b = Buffer.from(await r.arrayBuffer());
    return b.length > max ? null : { b, type: r.headers.get("content-type") || "", url: r.url };
  } catch { return null; }
}
// confere se os bytes são mesmo uma imagem (e não uma página de erro ou um pixel vazio)
function mime(b) {
  if (b.length < 120) return null;
  const h = b.subarray(0, 12);
  if (h[0] === 0x89 && h[1] === 0x50) return "image/png";
  if (h[0] === 0 && h[1] === 0 && h[2] === 1 && h[3] === 0) return "image/x-icon";
  if (h[0] === 0xff && h[1] === 0xd8) return "image/jpeg";
  if (h.toString("latin1", 0, 3) === "GIF") return "image/gif";
  if (h.toString("latin1", 0, 4) === "RIFF" && h.toString("latin1", 8, 12) === "WEBP") return "image/webp";
  const t = b.toString("utf8", 0, 2000);
  if (/^\s*(<\?xml|<svg)/i.test(t) && /<svg/i.test(t)) return "image/svg+xml";
  return null;
}
const attr = (t, n) => (t.match(new RegExp(n + "\\s*=\\s*[\"']([^\"']*)[\"']", "i")) || [])[1];

export default async (req) => {
  if (!valid(req)) return json({ error: "unauthorized" }, 401);
  let page;
  try { page = new URL(new URL(req.url).searchParams.get("url") || ""); } catch { return json({ icon: null }); }
  const origin = page.origin, labels = page.hostname.split(".");
  const root = labels.length > 2 ? "https://" + labels.slice(-2).join(".") : null;
  const c = [];

  // 1) ícones que o próprio site declara (apple-touch-icon primeiro)
  const doc = await get(page.href, 4000, 6e5);
  if (doc && /html/i.test(doc.type)) {
    const html = doc.b.toString("utf8", 0, 300000);
    const tags = (html.match(/<link\b[^>]*>/gi) || [])
      .map((t) => ({ rel: (attr(t, "rel") || "").toLowerCase(), href: attr(t, "href"), sz: parseInt((attr(t, "sizes") || "0").split("x")[0]) || 0 }))
      .filter((t) => t.href && /icon/.test(t.rel) && !/mask/.test(t.rel));
    const score = (t) => (/apple-touch/.test(t.rel) ? 1000 : 0) + Math.min(t.sz, 512) - (/\.(svg|ico)(\?|$)/i.test(t.href) ? 200 : 0);
    tags.sort((a, b) => score(b) - score(a)).forEach((t) => { try { c.push(new URL(t.href.replace(/&amp;/g, "&"), doc.url).href); } catch {} });
  }
  // 2) caminhos conhecidos: endereço completo, depois domínio raiz
  c.push(origin + "/apple-touch-icon.png", origin + "/favicon.ico");
  if (root) c.push(root + "/apple-touch-icon.png", root + "/favicon.ico");
  // 3) reserva: serviços externos, chamados pelo servidor
  c.push("https://t1.gstatic.com/faviconV2?client=SOCIAL&type=FAVICON&fallback_opts=TYPE,SIZE,URL&size=64&url=" + encodeURIComponent(origin),
         "https://icons.duckduckgo.com/ip3/" + page.hostname + ".ico");

  const list = [...new Set(c)].slice(0, 10);
  const res = await Promise.all(list.map((u) => get(u)));
  for (const r of res) {
    if (!r) continue;
    const m = mime(r.b);
    if (m && !(m !== "image/svg+xml" && /html/i.test(r.type))) return json({ icon: `data:${m};base64,${r.b.toString("base64")}` });
  }
  return json({ icon: null });
};

export const config = { path: "/api/icon" };
