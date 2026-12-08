import { getStore } from "@netlify/blobs";
import { timingSafeEqual } from "node:crypto";

// Ler é livre. Salvar exige o PIN (variável NOTES_PIN no Netlify), conferido aqui no servidor.
const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { "content-type": "application/json", "cache-control": "no-store" } });
const same = (a, b) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };

export default async (req) => {
  const store = getStore({ name: "notes", consistency: "strong" });
  if (req.method === "GET") return json((await store.get("data", { type: "json" })) || { items: [] });
  if (req.method !== "PUT") return json({ error: "method" }, 405);

  const PIN = process.env.NOTES_PIN;
  if (!PIN) return json({ error: "Configure NOTES_PIN no Netlify" }, 500);

  const lock = (await store.get("lock", { type: "json" })) || { fails: 0, until: 0 };
  if (lock.until > Date.now()) return json({ error: "locked", wait: Math.ceil((lock.until - Date.now()) / 1000) }, 429);

  if (!same(String(req.headers.get("x-pin") || ""), PIN)) {
    lock.fails++;
    if (lock.fails >= 5) { lock.until = Date.now() + 5 * 60e3; lock.fails = 0; }
    await store.setJSON("lock", lock);
    await new Promise((r) => setTimeout(r, 500));
    return json({ error: "pin" }, 401);
  }

  const text = await req.text();
  if (text.length > 5e5) return json({ error: "too big" }, 413);
  let d; try { d = JSON.parse(text); } catch { return json({ error: "bad json" }, 400); }
  if (!Array.isArray(d.items)) return json({ error: "bad data" }, 400);
  const items = d.items.slice(0, 500).map((i) => ({ id: String(i.id || "").slice(0, 20), text: String(i.text || "").slice(0, 20000) }));
  await store.setJSON("data", { items });
  if (lock.fails) await store.setJSON("lock", { fails: 0, until: 0 });
  return json({ ok: true });
};

export const config = { path: "/api/notes" };
