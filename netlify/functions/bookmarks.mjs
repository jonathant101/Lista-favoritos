import { getStore } from "@netlify/blobs";
import { createHmac, timingSafeEqual } from "node:crypto";

// Usuário e senha ficam só nas variáveis de ambiente do Netlify (ADMIN_USER, ADMIN_PASS).
const secret = () => process.env.SESSION_SECRET || process.env.ADMIN_PASS || "";
const sign = (p) => createHmac("sha256", secret()).update(p).digest("base64url");
const same = (a, b) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };
const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { "content-type": "application/json", "cache-control": "no-store" } });
const valid = (req) => {
  const [p, s] = (req.headers.get("authorization") || "").replace("Bearer ", "").split(".");
  return !!(p && s && secret() && same(sign(p), s) && Number(p) > Date.now());
};

export default async (req) => {
  const url = new URL(req.url);
  if (!process.env.ADMIN_USER || !process.env.ADMIN_PASS) return json({ error: "Configure ADMIN_USER e ADMIN_PASS no Netlify" }, 500);

  if (url.pathname.endsWith("/login")) {
    if (req.method !== "POST") return json({ error: "method" }, 405);
    const { user = "", pass = "" } = await req.json().catch(() => ({}));
    if (!same(String(user), process.env.ADMIN_USER) | !same(String(pass), process.env.ADMIN_PASS)) {
      await new Promise((r) => setTimeout(r, 800));
      return json({ error: "invalid" }, 401);
    }
    const p = String(Date.now() + 30 * 864e5);
    return json({ token: p + "." + sign(p) });
  }

  const store = getStore({ name: "bookmarks", consistency: "strong" });
  if (req.method === "GET") {
    const data = await store.get("data", { type: "json" });
    // ?v=1 devolve só o número da versão (resposta mínima, para o navegador comparar com o que já tem)
    if (url.searchParams.has("v")) return json({ v: data?.v || 0 });
    return data ? json(data) : json({ error: "empty" }, 404);
  }
  if (req.method === "PUT") {
    if (!valid(req)) return json({ error: "unauthorized" }, 401);
    const text = await req.text();
    if (text.length > 4e6) return json({ error: "too big" }, 413);
    let d; try { d = JSON.parse(text); } catch { return json({ error: "bad json" }, 400); }
    if (!Array.isArray(d.quick) || !Array.isArray(d.bar) || !Array.isArray(d.folders)) return json({ error: "bad data" }, 400);
    // recusa salvar por cima de uma versão mais nova (por exemplo, editada em outro aparelho)
    const cur = await store.get("data", { type: "json" });
    if (cur && (cur.v || 0) !== (d.v || 0)) return json({ error: "stale", v: cur.v || 0 }, 409);
    d.v = Date.now();
    await store.setJSON("data", d);
    return json({ ok: true, v: d.v });
  }
  return json({ error: "method" }, 405);
};

export const config = { path: ["/api/bookmarks", "/api/login"] };
