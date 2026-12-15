// Gemeinsamer Speicher für die Lernkarten der Redaktion.
// GET: alle Karten (öffentlich lesbar). PUT: eine Karte speichern (nur mit Redaktionscode).
const { put, list, get } = require("@vercel/blob");
const crypto = require("crypto");

const ORIGINS = ["https://sebastianoelmann.de", "https://www.sebastianoelmann.de"];
const slug = s => crypto.createHash("sha256").update(String(s).trim().toLowerCase()).digest("hex").slice(0, 24);
const gleich = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

async function lies(pathname) {
  let r;
  try { r = await get(pathname, { access: "private", useCache: false }); }
  catch (e) { r = await get(pathname, { access: "public", useCache: false }); }
  if (!r || !r.stream) return null;
  return JSON.parse(await new Response(r.stream).text());
}

module.exports = async (req, res) => {
  const o = req.headers.origin;
  if (ORIGINS.includes(o)) res.setHeader("Access-Control-Allow-Origin", o);
  res.setHeader("Vary", "Origin");
  res.setHeader("Access-Control-Allow-Methods", "GET, PUT, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "content-type, x-redaktionscode");
  res.setHeader("Cache-Control", "no-store");
  if (req.method === "OPTIONS") return res.status(204).end();
  try {
    if (req.method === "GET") {
      const { blobs } = await list({ prefix: "karten/", limit: 200 });
      const karten = (await Promise.all(blobs.map(b => lies(b.pathname).catch(() => null)))).filter(Boolean);
      return res.status(200).json({ karten });
    }
    if (req.method === "PUT") {
      const code = process.env.REDAKTIONSCODE;
      if (!code || !gleich(req.headers["x-redaktionscode"] || "", code)) return res.status(401).json({ fehler: "Redaktionscode stimmt nicht." });
      const k = typeof req.body === "string" ? JSON.parse(req.body) : req.body;
      if (!k || typeof k.name !== "string" || !k.name.trim() || !Array.isArray(k.themen)) return res.status(400).json({ fehler: "Karte unvollständig." });
      k.geaendert = new Date().toISOString();
      const text = JSON.stringify(k);
      if (text.length > 300000) return res.status(413).json({ fehler: "Karte zu groß." });
      const opt = { access: "private", contentType: "application/json", addRandomSuffix: false, allowOverwrite: true };
      const schreib = async pfad => { try { await put(pfad, text, opt); } catch (e) { await put(pfad, text, Object.assign({}, opt, { access: "public" })); } };
      await schreib("verlauf/" + slug(k.name) + "/" + k.geaendert.replace(/[:.]/g, "-") + ".json");
      await schreib("karten/" + slug(k.name) + ".json");
      return res.status(200).json({ ok: true, geaendert: k.geaendert });
    }
    return res.status(405).json({ fehler: "Nicht erlaubt." });
  } catch (e) {
    return res.status(500).json({ fehler: "Speicher nicht erreichbar." });
  }
};
