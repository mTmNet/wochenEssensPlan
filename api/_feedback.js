// FEEDBACK der Nutzer: Knopf „Feedback“ im Kopf der App (src/Feedback.jsx). Gleiche Datei in Haushaltsbuch, Kochbuch und Kostenteiler.
// Gespeichert wird ohne Namen, Code und Nutzer-ID, wie die Messung unter einem Pfad, den nur der Server kennt:
//   activity/<SHA-256 von "feedback|" + AI_LIMIT_SECRET>/e/<id> = { t, art, bereich, kurz, text, prio, weg, ort, geraet, ki, done? }
//   activity/<…>/z/<Tag> = Zähler (Obergrenze je Tag gegen Überfluten)
// Der Knoten activity ist in den Datenbankregeln schon für den Server freigegeben (Messung); eine neue Regel braucht es nicht.
// Die Auswertung für den Betreiber ist /api/rueckmeldungen (Passwort ZAHLEN_PASSWORT), sie zeigt alle drei Apps zusammen.
import { createHash, createHmac, timingSafeEqual, randomBytes } from "node:crypto";
import { validSecret } from "./_limit.js";

// Die drei Apps. `url` ist die feste Adresse bei Vercel; darüber holt die Auswertung einer App die Einträge der anderen.
export const APPS = [
  { id: "haushaltsbuch", name: "Haushaltsbuch", url: "https://haushaltsbuch-beta.vercel.app" },
  { id: "kochbuch", name: "Kochbuch", url: "https://wochen-essens-plan.vercel.app" },
  { id: "kostenteiler", name: "Kostenteiler", url: "https://kostenteiler-chi.vercel.app" },
];
export const ARTEN = { fehler: "Fehler", wunsch: "Wunsch", frage: "Frage", lob: "Lob", sonstiges: "Sonstiges", unsortiert: "Unsortiert" };
export const PRIOS = { hoch: "dringend", mittel: "normal", niedrig: "kann warten" };
export const MAX_TEXT = 2000;
export const MAX_PER_DAY = 200;          // Einträge je Tag und App
export const KEEP_DAYS = 365;            // danach wird gelöscht
const DAY_MS = 86400000;

const clean = (s) => String(s ?? "").trim();
const line = (s, max) => clean(s).replace(/\s+/g, " ").slice(0, max);
export const feedbackPath = (secret) => createHash("sha256").update("feedback|" + clean(secret)).digest("hex");
const base = (dbUrl, secret) => String(dbUrl).replace(/\/+$/, "") + "/activity/" + feedbackPath(secret);
const withTimeout = (ms) => (typeof AbortSignal !== "undefined" && AbortSignal.timeout ? { signal: AbortSignal.timeout(ms) } : {});
const dayOf = (t) => new Date(t).toISOString().slice(0, 10);

// Schlüssel eines Eintrags: Zeit (sortierbar) plus Zufall. Nur Kleinbuchstaben und Ziffern.
const stamp = (t) => Math.floor(t).toString(36).padStart(9, "0");
export const newId = (t = Date.now(), rnd = randomBytes(5).toString("hex")) => stamp(t) + rnd;
export const validId = (id) => /^[0-9a-z]{9}[0-9a-f]{10}$/.test(String(id || ""));

// Grobe Geräteangabe aus der Browser-Kennung ("iPhone, Safari"); die Kennung selbst wird nicht gespeichert
export const deviceOf = (ua) => {
  const s = String(ua || "");
  const os = /iPhone|iPod/.test(s) ? "iPhone" : /iPad/.test(s) ? "iPad" : /Android/.test(s) ? "Android" : /Windows/.test(s) ? "Windows" : /Macintosh/.test(s) ? "Mac" : /Linux/.test(s) ? "Linux" : "";
  const br = /Edg\//.test(s) ? "Edge" : /Firefox|FxiOS/.test(s) ? "Firefox" : /SamsungBrowser/.test(s) ? "Samsung" : /Chrome|CriOS/.test(s) ? "Chrome" : /Safari/.test(s) ? "Safari" : "";
  return [os, br].filter(Boolean).join(", ");
};

// Eingang prüfen und auf feste Felder kürzen. Alles, was vom Gerät kommt (auch die Einordnung der KI), gilt als ungeprüft.
// Rückgabe {ok:true, entry} | {ok:false, grund}
export function cleanEntry(body, { now = Date.now(), ua = "" } = {}) {
  const b = body && typeof body === "object" ? body : {};
  const text = clean(b.text).replace(/\r\n?/g, "\n").replace(/\n{3,}/g, "\n\n").slice(0, MAX_TEXT);
  if (text.length < 3) return { ok: false, grund: "Bitte schreib oder sprich kurz, worum es geht." };
  const art = Object.prototype.hasOwnProperty.call(ARTEN, clean(b.art).toLowerCase()) ? clean(b.art).toLowerCase() : "unsortiert";
  const prio = Object.prototype.hasOwnProperty.call(PRIOS, clean(b.prio).toLowerCase()) ? clean(b.prio).toLowerCase() : "mittel";
  const entry = { t: now, art, prio, text, weg: b.weg === "sprache" ? "sprache" : "text", ki: art !== "unsortiert" };
  const bereich = line(b.bereich, 40), kurz = line(b.kurz, 200), ort = line(b.ort, 30), geraet = deviceOf(ua);
  if (bereich) entry.bereich = bereich;
  if (kurz) entry.kurz = kurz;
  if (ort) entry.ort = ort;
  if (geraet) entry.geraet = geraet;
  return { ok: true, entry };
}

// Eintrag speichern. Rückgabe {ok:true, id} | {ok:false, grund, voll?:true}
export async function saveFeedback({ dbUrl, secret, entry, fetchImpl = fetch, now = Date.now } = {}) {
  if (!dbUrl || !validSecret(secret)) return { ok: false, grund: "nicht eingerichtet" };
  const root = base(dbUrl, secret);
  const day = dayOf(now());
  try {
    const r = await fetchImpl(root + "/z/" + day + ".json", withTimeout(3000));
    if (!r.ok) return { ok: false, grund: "Lesen " + r.status };
    const n = await r.json();
    const count = typeof n === "number" ? n : 0;
    if (count >= MAX_PER_DAY) return { ok: false, voll: true, grund: "Tagesgrenze" };
    const id = newId(now());
    const w = await fetchImpl(root + ".json", {
      method: "PATCH", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ["e/" + id]: entry, ["z/" + day]: { ".sv": { increment: 1 } } }), ...withTimeout(4000),
    });
    if (!w.ok) return { ok: false, grund: "Schreiben " + w.status };
    if (count === 0) await prune({ dbUrl, secret, fetchImpl, now }); // erster Eintrag des Tages: Altes wegräumen
    return { ok: true, id };
  } catch (e) {
    return { ok: false, grund: String(e?.message || e) };
  }
}

// Einträge älter als KEEP_DAYS und alte Tageszähler löschen (best effort)
export async function prune({ dbUrl, secret, fetchImpl = fetch, now = Date.now } = {}) {
  try {
    const root = base(dbUrl, secret);
    const q = (limit) => "?orderBy=" + encodeURIComponent('"$key"') + "&endAt=" + encodeURIComponent('"' + limit + '"');
    const patch = {};
    const re = await fetchImpl(root + "/e.json" + q(stamp(now() - KEEP_DAYS * DAY_MS)), withTimeout(4000));
    if (re.ok) for (const id of Object.keys((await re.json()) || {}).slice(0, 200)) patch["e/" + id] = null;
    const rz = await fetchImpl(root + "/z.json" + q(dayOf(now() - 2 * DAY_MS)), withTimeout(4000));
    if (rz.ok) for (const d of Object.keys((await rz.json()) || {}).slice(0, 200)) patch["z/" + d] = null;
    if (!Object.keys(patch).length) return 0;
    await fetchImpl(root + ".json", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(patch), ...withTimeout(4000) });
    return Object.keys(patch).length;
  } catch { return 0; }
}

// Die letzten Einträge lesen, neueste zuerst
export async function loadFeedback({ dbUrl, secret, max = 500, fetchImpl = fetch, now = Date.now } = {}) {
  if (!dbUrl || !validSecret(secret)) throw new Error("AI_LIMIT_SECRET fehlt");
  await prune({ dbUrl, secret, fetchImpl, now });
  const r = await fetchImpl(base(dbUrl, secret) + "/e.json?orderBy=" + encodeURIComponent('"$key"') + "&limitToLast=" + max, withTimeout(8000));
  if (!r.ok) throw new Error("Datenbank antwortet mit " + r.status);
  const data = (await r.json()) || {};
  return Object.entries(data)
    .filter(([id, e]) => validId(id) && e && typeof e === "object" && typeof e.text === "string")
    .map(([id, e]) => ({ id, ...e }))
    .sort((a, b) => (a.id < b.id ? 1 : -1));
}

// Eintrag als erledigt markieren oder wieder öffnen
export async function setDone({ dbUrl, secret, id, done, fetchImpl = fetch, now = Date.now } = {}) {
  if (!dbUrl || !validSecret(secret)) throw new Error("AI_LIMIT_SECRET fehlt");
  if (!validId(id)) throw new Error("Unbekannter Eintrag");
  const url = base(dbUrl, secret) + "/e/" + id;
  const r = await fetchImpl(url + "/t.json", withTimeout(4000));          // nur vorhandene Einträge, sonst entstünde ein leerer
  if (!r.ok || typeof (await r.json()) !== "number") throw new Error("Eintrag nicht gefunden");
  const w = await fetchImpl(url + ".json", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ done: done ? now() : null }), ...withTimeout(4000) });
  if (!w.ok) throw new Error("Schreiben " + w.status);
  return true;
}

// ZUGANG zur Auswertung: Nach dem Passwort bekommt die Seite einen Nachweis, der zwei Stunden gilt (Ablaufzeit + HMAC mit dem
// Passwort). Mit ihm ruft die Auswertung auch die anderen beiden Apps ab; das klappt, wenn dort dasselbe Passwort gesetzt ist.
const TOKEN_MS = 2 * 3600 * 1000;
const mac = (pw, exp) => createHmac("sha256", createHash("sha256").update("rueckmeldungen|" + clean(pw)).digest()).update(String(exp)).digest("hex");
export const signToken = (pw, now = Date.now()) => { const exp = now + TOKEN_MS; return exp + "." + mac(pw, exp); };
export const verifyToken = (token, pw, now = Date.now()) => {
  const m = /^(\d{13})\.([0-9a-f]{64})$/.exec(String(token || ""));
  if (!m || !clean(pw)) return false;
  const exp = Number(m[1]);
  if (!(exp > now) || exp > now + TOKEN_MS + 60000) return false;
  return timingSafeEqual(Buffer.from(m[2]), Buffer.from(mac(pw, exp)));
};
export const samePassword = (a, b) => timingSafeEqual(createHash("sha256").update(String(a)).digest(), createHash("sha256").update(String(b)).digest());

// Einträge einer anderen App holen oder dort einen Eintrag abhaken. Rückgabe {ok:true, eintraege?} | {ok:false, grund}
export async function callSister({ app, token, aktion = "liste", id = "", fetchImpl = fetch } = {}) {
  try {
    const r = await fetchImpl(app.url + "/api/rueckmeldungen", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token, aktion, id }), ...withTimeout(9000),
    });
    if (r.status === 401) return { ok: false, grund: "Dort gilt ein anderes Passwort. In Vercel im Projekt dieser App dasselbe ZAHLEN_PASSWORT eintragen." };
    if (r.status === 404) return { ok: false, grund: "Die App hat den Feedback-Knopf noch nicht (Version noch nicht live)." };
    if (r.status === 503) return { ok: false, grund: "Dort fehlt noch ZAHLEN_PASSWORT oder AI_LIMIT_SECRET in Vercel." };
    if (!r.ok) return { ok: false, grund: "Antwort " + r.status + "." };
    const d = await r.json();
    return { ok: true, eintraege: Array.isArray(d.eintraege) ? d.eintraege : [] };
  } catch (e) {
    return { ok: false, grund: "Nicht erreichbar (" + (e?.message || e) + ")." };
  }
}

// DARSTELLUNG
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const when = (t) => { try { return new Date(t).toLocaleString("de-DE", { timeZone: "Europe/Berlin", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }); } catch { return ""; } };
const STYLE = "body{font-family:system-ui,sans-serif;margin:0;padding:16px;max-width:760px;margin:0 auto;color:#1b2b2e;background:#f6f8f8}" +
  "h1{font-size:20px;margin:0 0 4px}h2{font-size:16px;margin:20px 0 8px}p{line-height:1.45}.m{color:#5b6b6e;font-size:13px}.e{color:#a12a2a}" +
  ".k{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin:14px 0}.c{background:#fff;border-radius:10px;padding:10px}.c b{display:block;font-size:24px;color:#0f6b73}.c span{font-size:12px}" +
  ".f{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:10px 0}.f select,.f button{width:auto;margin:0}" +
  ".i{background:#fff;border-radius:10px;padding:12px;margin:8px 0;border-left:5px solid #b9c8ca}.i.fehler{border-left-color:#c0392b}.i.wunsch{border-left-color:#0f6b73}.i.frage{border-left-color:#c58a00}.i.lob{border-left-color:#3d8b40}" +
  ".i h3{font-size:15px;margin:6px 0 4px}.i .t{white-space:pre-wrap;font-size:14px;line-height:1.45;margin:4px 0 8px}.i form{display:inline}.i.d{opacity:.65}" +
  ".b{display:inline-block;font-size:12px;font-weight:600;padding:2px 8px;border-radius:99px;background:#e3e9ea;margin:0 4px 4px 0}.b.a{background:#0f6b73;color:#fff}.b.h{background:#c0392b;color:#fff}" +
  "input,select,button,textarea{font:inherit;font-size:16px;padding:10px;border-radius:8px;border:1px solid #b9c8ca;width:100%;box-sizing:border-box;margin:6px 0}" +
  "button{background:#0f6b73;color:#fff;border:0;cursor:pointer}button.s{background:#fff;color:#0f6b73;border:1px solid #0f6b73;font-size:14px;padding:6px 12px;width:auto;margin:0}" +
  "textarea{height:220px;font-size:13px;font-family:ui-monospace,monospace}details{margin:12px 0}summary{cursor:pointer;font-weight:600}" +
  "@media(max-width:520px){.k{grid-template-columns:repeat(2,1fr)}}";
const page = (inner) => "<!doctype html><html lang=\"de\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">" +
  "<meta name=\"robots\" content=\"noindex\"><title>Feedback der Nutzer</title><style>" + STYLE + "</style></head><body>" + inner + "</body></html>";

export function loginHtml(fehler = "") {
  return page("<h1>Feedback der Nutzer</h1><p class=\"m\">Nur für den Betreiber. Zeigt das Feedback aus Haushaltsbuch, Kochbuch und Kostenteiler.</p>" +
    (fehler ? "<p class=\"e\">" + esc(fehler) + "</p>" : "") +
    "<form method=\"post\"><input type=\"password\" name=\"passwort\" placeholder=\"Passwort\" autocomplete=\"current-password\" required><button>Feedback zeigen</button></form>");
}

const appName = (id) => (APPS.find((a) => a.id === id) || { name: id }).name;
// Text zum Kopieren: offene Punkte als Liste, z. B. um sie als Auftrag weiterzugeben
export const plainList = (items) => items.map((e) =>
  "- [" + appName(e.app) + (e.bereich ? " · " + e.bereich : "") + "] " + (ARTEN[e.art] || "Unsortiert") + (e.prio === "hoch" ? " (dringend)" : "") + ": " +
  (e.kurz || e.text.replace(/\s+/g, " ").slice(0, 200)) + (e.kurz ? "\n  Wortlaut: „" + e.text.replace(/\s+/g, " ") + "“" : "") +
  "\n  " + when(e.t) + (e.geraet ? ", " + e.geraet : "")).join("\n");

// items: [{app, id, t, art, bereich, kurz, text, prio, weg, ort, geraet, done}], hinweise: [{app, grund}], filter: {app, art}
export function dashboardHtml({ items = [], hinweise = [], token = "", filter = {}, meldung = "" } = {}) {
  const fApp = APPS.some((a) => a.id === filter.app) ? filter.app : "";
  const fArt = Object.prototype.hasOwnProperty.call(ARTEN, filter.art) ? filter.art : "";
  const hidden = "<input type=\"hidden\" name=\"token\" value=\"" + esc(token) + "\"><input type=\"hidden\" name=\"app\" value=\"" + esc(fApp) + "\"><input type=\"hidden\" name=\"art\" value=\"" + esc(fArt) + "\">";
  const all = [...items].sort((a, b) => b.t - a.t);
  const open = all.filter((e) => !e.done);
  const count = (fn) => open.filter(fn).length;
  const card = (zahl, text) => "<div class=\"c\"><b>" + esc(zahl) + "</b><span>" + esc(text) + "</span></div>";
  const shown = all.filter((e) => (!fApp || e.app === fApp) && (!fArt || e.art === fArt));
  const item = (e) => "<div class=\"i " + esc(e.art) + (e.done ? " d" : "") + "\">" +
    "<span class=\"b a\">" + esc(appName(e.app)) + "</span><span class=\"b\">" + esc(ARTEN[e.art] || "Unsortiert") + "</span>" +
    (e.bereich ? "<span class=\"b\">" + esc(e.bereich) + "</span>" : "") + (e.prio === "hoch" ? "<span class=\"b h\">dringend</span>" : e.prio === "niedrig" ? "<span class=\"b\">kann warten</span>" : "") +
    (e.kurz ? "<h3>" + esc(e.kurz) + "</h3>" : "") + "<div class=\"t\">" + esc(e.text) + "</div>" +
    "<span class=\"m\">" + esc(when(e.t)) + (e.weg === "sprache" ? " · gesprochen" : "") + (e.ort ? " · Ansicht: " + esc(e.ort) : "") + (e.geraet ? " · " + esc(e.geraet) : "") + " &nbsp;</span>" +
    "<form method=\"post\">" + hidden + "<input type=\"hidden\" name=\"" + (e.done ? "offen" : "erledigt") + "\" value=\"" + esc(e.app + "|" + e.id) + "\"><button class=\"s\">" + (e.done ? "Wieder öffnen" : "Erledigt") + "</button></form></div>";
  const opt = (v, label, cur) => "<option value=\"" + esc(v) + "\"" + (v === cur ? " selected" : "") + ">" + esc(label) + "</option>";
  const sOpen = shown.filter((e) => !e.done), sDone = shown.filter((e) => e.done);
  return page("<h1>Feedback der Nutzer</h1><p class=\"m\">Alle drei Apps zusammen, neueste zuerst. Die KI hat jedes Feedback einsortiert; der Wortlaut steht immer darunter. Einträge werden nach 12 Monaten gelöscht.</p>" +
    (meldung ? "<p class=\"e\">" + esc(meldung) + "</p>" : "") +
    hinweise.map((h) => "<p class=\"e\">" + esc(appName(h.app)) + ": " + esc(h.grund) + "</p>").join("") +
    "<div class=\"k\">" + card(open.length, "offen") + card(count((e) => e.art === "fehler"), "Fehler") + card(count((e) => e.art === "wunsch"), "Wünsche") + card(count((e) => e.prio === "hoch"), "dringend") + "</div>" +
    "<form method=\"post\" class=\"f\"><input type=\"hidden\" name=\"token\" value=\"" + esc(token) + "\">" +
    "<select name=\"app\" aria-label=\"App\">" + opt("", "Alle Apps", fApp) + APPS.map((a) => opt(a.id, a.name + " (" + count((e) => e.app === a.id) + ")", fApp)).join("") + "</select>" +
    "<select name=\"art\" aria-label=\"Art\">" + opt("", "Alle Arten", fArt) + Object.entries(ARTEN).map(([k, v]) => opt(k, v, fArt)).join("") + "</select>" +
    "<button class=\"s\">Zeigen / neu laden</button></form>" +
    "<h2>Offen (" + sOpen.length + ")</h2>" + (sOpen.map(item).join("") || "<p class=\"m\">Nichts offen.</p>") +
    (sOpen.length ? "<details><summary>Offene Punkte als Text zum Kopieren</summary><textarea readonly>" + esc(plainList(sOpen)) + "</textarea></details>" : "") +
    (sDone.length ? "<details><summary>Erledigt (" + sDone.length + ")</summary>" + sDone.map(item).join("") + "</details>" : ""));
}
