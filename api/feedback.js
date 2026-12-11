// Vercel-Function: nimmt das Feedback aus der App an (Knopf „Feedback“ im Kopf) und speichert es für den Betreiber.
// Ohne Namen, Code und Nutzer-ID. Die Einordnung (Art, Bereich, Kurzfassung) hat die KI schon in der App gemacht (/api/gemini);
// hier wird nur geprüft, gekürzt und gespeichert (siehe _feedback.js).
import { originAllowed, makeRateLimiter } from "./_shared.js";
import { cleanEntry, saveFeedback } from "./_feedback.js";

const DB = "https://wochenessenplan-3d0e1-default-rtdb.europe-west1.firebasedatabase.app";
const allow = makeRateLimiter({ max: 5, windowMs: 60000 }); // je IP und Minute

const clientIp = (req) => {
  const fwd = req.headers["x-forwarded-for"];
  const first = (Array.isArray(fwd) ? fwd[0] : fwd || "").split(",")[0].trim();
  return first || req.socket?.remoteAddress || "unbekannt";
};

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") { res.setHeader("Allow", "POST"); return res.status(405).json({ error: "Nur POST erlaubt." }); }
  if (!originAllowed(req.headers)) return res.status(403).json({ error: "Anfrage von fremder Herkunft abgelehnt." });
  if (!allow(clientIp(req))) return res.status(429).json({ error: "Zu viele Nachrichten hintereinander. Bitte eine Minute warten." });
  const body = req.body && typeof req.body === "object" ? req.body : {};
  if (JSON.stringify(body).length > 20000) return res.status(413).json({ error: "Der Text ist zu lang." });
  const c = cleanEntry(body, { ua: req.headers["user-agent"] });
  if (!c.ok) return res.status(400).json({ error: c.grund });
  const r = await saveFeedback({ dbUrl: process.env.AI_LIMIT_DB_URL || DB, secret: process.env.AI_LIMIT_SECRET, entry: c.entry });
  if (!r.ok) {
    console.warn("Feedback: nicht gespeichert:", r.grund);
    if (r.voll) return res.status(429).json({ error: "Heute ist schon sehr viel Feedback angekommen. Bitte morgen noch einmal senden." });
    return res.status(503).json({ error: "Das Feedback konnte gerade nicht gespeichert werden. Bitte später noch einmal versuchen." });
  }
  return res.status(200).json({ ok: true });
}
