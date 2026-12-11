// Vercel-Function: Feedback der Nutzer für den Betreiber. /api/rueckmeldungen im Browser öffnen, Passwort eingeben.
// Gleiches Passwort wie die Zahlen-Seite (Vercel-Variable ZAHLEN_PASSWORT, mindestens 12 Zeichen).
// Die Seite zeigt das Feedback dieser App und holt das der beiden anderen Apps dazu (dort muss dasselbe Passwort gesetzt sein).
// Zwei Arten von Aufrufen: das Formular im Browser (Antwort: Seite) und der Abruf durch eine Schwester-App (JSON, Antwort: JSON).
import { makeRateLimiter } from "./_shared.js";
import { APPS, loadFeedback, setDone, validId, signToken, verifyToken, samePassword, callSister, loginHtml, dashboardHtml } from "./_feedback.js";

const DB = "https://wochenessenplan-3d0e1-default-rtdb.europe-west1.firebasedatabase.app";
const APP = "kochbuch";
const allowLogin = makeRateLimiter({ max: 5, windowMs: 60000 });   // Passwort-Versuche je IP und Minute
const allowCall = makeRateLimiter({ max: 60, windowMs: 60000 });   // Abrufe mit Nachweis

const clientIp = (req) => {
  const fwd = req.headers["x-forwarded-for"];
  const first = (Array.isArray(fwd) ? fwd[0] : fwd || "").split(",")[0].trim();
  return first || req.socket?.remoteAddress || "unbekannt";
};
const field = (body, name) => {
  if (body && typeof body === "object") return String(body[name] ?? "");
  try { return new URLSearchParams(String(body || "")).get(name) || ""; } catch { return ""; }
};
const html = (res, status, text) => {
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Robots-Tag", "noindex");
  res.setHeader("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'");
  return res.status(status).send(text);
};

export default async function handler(req, res) {
  const pw = String(process.env.ZAHLEN_PASSWORT || "").trim();
  const store = { dbUrl: process.env.AI_LIMIT_DB_URL || DB, secret: process.env.AI_LIMIT_SECRET };
  const isJson = String(req.headers["content-type"] || "").toLowerCase().includes("application/json");
  const ip = clientIp(req);

  // Abruf durch eine Schwester-App
  if (req.method === "POST" && isJson) {
    res.setHeader("Cache-Control", "no-store");
    if (pw.length < 12) return res.status(503).json({ error: "nicht eingerichtet" });
    if (!allowCall(ip)) return res.status(429).json({ error: "Zu viele Anfragen." });
    const b = req.body && typeof req.body === "object" ? req.body : {};
    if (!verifyToken(b.token, pw)) return res.status(401).json({ error: "Kein gültiger Nachweis." });
    try {
      if (b.aktion === "erledigt" || b.aktion === "offen") { await setDone({ ...store, id: b.id, done: b.aktion === "erledigt" }); return res.status(200).json({ ok: true }); }
      return res.status(200).json({ eintraege: await loadFeedback(store) });
    } catch (e) {
      return res.status(String(e?.message || "").includes("AI_LIMIT_SECRET") ? 503 : 502).json({ error: String(e?.message || e) });
    }
  }

  if (pw.length < 12) return html(res, 503, loginHtml("Die Seite ist noch nicht eingerichtet: In Vercel fehlt die Variable ZAHLEN_PASSWORT (mindestens 12 Zeichen)."));
  if (req.method === "GET") return html(res, 200, loginHtml());
  if (req.method !== "POST") { res.setHeader("Allow", "GET, POST"); return html(res, 405, loginHtml("Nur GET oder POST.")); }

  // Zugang: Passwort (Anmeldung) oder der Nachweis aus der zuvor gezeigten Seite
  let token = field(req.body, "token");
  if (token) {
    if (!allowCall(ip)) return html(res, 429, loginHtml("Zu viele Anfragen. Bitte eine Minute warten."));
    if (!verifyToken(token, pw)) return html(res, 401, loginHtml("Die Anmeldung ist abgelaufen. Bitte das Passwort noch einmal eingeben."));
  } else {
    if (!allowLogin(ip)) return html(res, 429, loginHtml("Zu viele Versuche. Bitte eine Minute warten."));
    if (!samePassword(field(req.body, "passwort").trim(), pw)) return html(res, 401, loginHtml("Passwort falsch."));
  }
  token = signToken(pw);

  // Abhaken oder wieder öffnen: "<app>|<id>"
  let meldung = "";
  for (const aktion of ["erledigt", "offen"]) {
    const [appId, id] = field(req.body, aktion).split("|");
    if (!appId) continue;
    const app = APPS.find((a) => a.id === appId);
    if (!app || !validId(id)) { meldung = "Unbekannter Eintrag."; continue; }
    try {
      if (app.id === APP) await setDone({ ...store, id, done: aktion === "erledigt" });
      else { const r = await callSister({ app, token, aktion, id }); if (!r.ok) meldung = app.name + ": " + r.grund; }
    } catch (e) { meldung = "Das hat nicht geklappt (" + (e?.message || e) + ")."; }
  }

  // Einträge aller drei Apps einsammeln
  const items = [], hinweise = [];
  await Promise.all(APPS.map(async (app) => {
    if (app.id === APP) {
      try { for (const e of await loadFeedback(store)) items.push({ ...e, app: app.id }); }
      catch (e) { hinweise.push({ app: app.id, grund: "Konnte nicht gelesen werden (" + (e?.message || e) + "). Ist AI_LIMIT_SECRET gesetzt und der Regel-Knoten activity veröffentlicht?" }); }
      return;
    }
    const r = await callSister({ app, token });
    if (!r.ok) { hinweise.push({ app: app.id, grund: r.grund }); return; }
    for (const e of r.eintraege) if (e && validId(e.id) && typeof e.text === "string" && typeof e.t === "number") items.push({ ...e, app: app.id });
  }));
  return html(res, 200, dashboardHtml({ items, hinweise, token, meldung, filter: { app: field(req.body, "app"), art: field(req.body, "art") } }));
}
