// Feedback: Eingang prüfen, speichern, lesen, abhaken, Zugang zur Auswertung, Einordnung der KI
import test from "node:test";
import assert from "node:assert/strict";
import { cleanEntry, saveFeedback, loadFeedback, setDone, newId, validId, deviceOf, feedbackPath, signToken, verifyToken, dashboardHtml, plainList, MAX_PER_DAY, KEEP_DAYS } from "../api/_feedback.js";
import { sortedFeedback, spokenFeedback, appendSpoken, buildFeedbackSortPrompt, feedbackSortMessage } from "../src/logic/feedback.js";

const SECRET = "ein-geheimnis-mit-genug-zeichen";
const DB = "https://db.example";

// Kleine Datenbank im Speicher: GET, PATCH (Mehrpfad, null löscht, Server-Inkrement), Abfragen nach Schlüssel
const fakeDb = (init = {}) => {
  const data = JSON.parse(JSON.stringify(init));
  const at = (path, make) => { let o = data; for (const k of path) { if (o[k] === undefined) { if (!make) return undefined; o[k] = {}; } o = o[k]; } return o; };
  const set = (path, v) => {
    const parent = at(path.slice(0, -1), true), k = path[path.length - 1];
    if (v === null) delete parent[k];
    else if (v && v[".sv"]) parent[k] = (typeof parent[k] === "number" ? parent[k] : 0) + v[".sv"].increment;
    else parent[k] = v;
  };
  const calls = [];
  const fetchImpl = async (url, opt = {}) => {
    const u = new URL(url);
    const path = u.pathname.replace(/\.json$/, "").split("/").filter(Boolean);
    calls.push((opt.method || "GET") + " " + u.pathname);
    if ((opt.method || "GET") === "GET") {
      let v = at(path);
      if (v && typeof v === "object" && u.searchParams.get("orderBy")) {
        let keys = Object.keys(v).sort();
        const end = u.searchParams.get("endAt"); if (end) keys = keys.filter((k) => k <= JSON.parse(end));
        const last = u.searchParams.get("limitToLast"); if (last) keys = keys.slice(-Number(last));
        v = Object.fromEntries(keys.map((k) => [k, v[k]]));
      }
      return { ok: true, status: 200, json: async () => (v === undefined ? null : JSON.parse(JSON.stringify(v))) };
    }
    if (opt.method === "PATCH") { for (const [k, v] of Object.entries(JSON.parse(opt.body))) set([...path, ...k.split("/")], v); return { ok: true, status: 200, json: async () => ({}) }; }
    return { ok: false, status: 405, json: async () => null };
  };
  return { data, fetchImpl, calls, root: () => data.activity?.[feedbackPath(SECRET)] };
};

test("cleanEntry: kürzt, kennt nur feste Arten, speichert keine Browser-Kennung", () => {
  const r = cleanEntry({ text: "  Der Knopf geht nicht  ", art: "FEHLER", prio: "hoch", bereich: "Belege " + "x".repeat(80), kurz: "Knopf\nreagiert nicht", ort: "Belege", weg: "sprache", uid: "geheim", code: "ABC123" },
    { now: 1000, ua: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605 Version/18.0 Mobile Safari/604" });
  assert.equal(r.ok, true);
  assert.deepEqual(Object.keys(r.entry).sort(), ["art", "bereich", "geraet", "ki", "kurz", "ort", "prio", "t", "text", "weg"]);
  assert.equal(r.entry.text, "Der Knopf geht nicht");
  assert.equal(r.entry.art, "fehler");
  assert.equal(r.entry.bereich.length, 40);
  assert.equal(r.entry.kurz, "Knopf reagiert nicht");
  assert.equal(r.entry.geraet, "iPhone, Safari");
  assert.equal(r.entry.weg, "sprache");
});

test("cleanEntry: ohne Einordnung unsortiert, zu kurzer Text wird abgelehnt, langer gekürzt", () => {
  const r = cleanEntry({ text: "Bitte größere Schrift", art: "<script>" });
  assert.equal(r.entry.art, "unsortiert");
  assert.equal(r.entry.ki, false);
  assert.equal(r.entry.prio, "mittel");
  assert.equal(cleanEntry({ text: " a " }).ok, false);
  assert.equal(cleanEntry(null).ok, false);
  assert.equal(cleanEntry({ text: "x".repeat(5000) }).entry.text.length, 2000);
});

test("deviceOf: grobe Angabe", () => {
  assert.equal(deviceOf("Mozilla/5.0 (Linux; Android 15) Chrome/130 Mobile Safari/537"), "Android, Chrome");
  assert.equal(deviceOf(""), "");
});

test("speichern, lesen (neueste zuerst), abhaken und wieder öffnen", async () => {
  const db = fakeDb();
  let t = Date.UTC(2026, 11, 11, 8);
  const save = (text) => saveFeedback({ dbUrl: DB, secret: SECRET, entry: cleanEntry({ text }, { now: t }).entry, fetchImpl: db.fetchImpl, now: () => t });
  const a = await save("Erstes Feedback"); t += 60000;
  const b = await save("Zweites Feedback");
  assert.equal(a.ok && b.ok, true);
  assert.equal(validId(a.id), true);
  assert.equal(db.root().z["2026-12-11"], 2);
  let list = await loadFeedback({ dbUrl: DB, secret: SECRET, fetchImpl: db.fetchImpl, now: () => t });
  assert.deepEqual(list.map((e) => e.text), ["Zweites Feedback", "Erstes Feedback"]);
  await setDone({ dbUrl: DB, secret: SECRET, id: a.id, done: true, fetchImpl: db.fetchImpl, now: () => t });
  assert.equal(db.root().e[a.id].done, t);
  await setDone({ dbUrl: DB, secret: SECRET, id: a.id, done: false, fetchImpl: db.fetchImpl });
  assert.equal("done" in db.root().e[a.id], false);
  await assert.rejects(setDone({ dbUrl: DB, secret: SECRET, id: newId(5), done: true, fetchImpl: db.fetchImpl }));   // gibt es nicht
  await assert.rejects(setDone({ dbUrl: DB, secret: SECRET, id: "../x", done: true, fetchImpl: db.fetchImpl }));
});

test("Tagesgrenze und fehlendes Geheimnis", async () => {
  const t = Date.UTC(2026, 11, 11, 8);
  const db = fakeDb({ activity: { [feedbackPath(SECRET)]: { z: { "2026-12-11": MAX_PER_DAY } } } });
  const r = await saveFeedback({ dbUrl: DB, secret: SECRET, entry: { t, text: "abc" }, fetchImpl: db.fetchImpl, now: () => t });
  assert.equal(r.ok, false); assert.equal(r.voll, true);
  assert.equal((await saveFeedback({ dbUrl: DB, secret: "kurz", entry: { t, text: "abc" }, fetchImpl: db.fetchImpl })).ok, false);
  assert.equal(db.calls.filter((c) => c.startsWith("PATCH")).length, 0);
});

test("Einträge älter als die Löschfrist verschwinden, alte Tageszähler auch", async () => {
  const now = Date.UTC(2026, 11, 11, 8);
  const old = newId(now - (KEEP_DAYS + 2) * 86400000), young = newId(now - 5 * 86400000);
  const db = fakeDb({ activity: { [feedbackPath(SECRET)]: { e: { [old]: { t: 1, text: "alt" }, [young]: { t: 2, text: "neu" } }, z: { "2026-12-01": 3, "2026-12-11": 1 } } } });
  const list = await loadFeedback({ dbUrl: DB, secret: SECRET, fetchImpl: db.fetchImpl, now: () => now });
  assert.deepEqual(list.map((e) => e.text), ["neu"]);
  assert.deepEqual(Object.keys(db.root().e), [young]);
  assert.deepEqual(Object.keys(db.root().z), ["2026-12-11"]);
});

test("Zugang: Nachweis gilt nur mit demselben Passwort und läuft ab", () => {
  const now = 1800000000000;
  const tok = signToken("ein-langes-passwort", now);
  assert.equal(verifyToken(tok, "ein-langes-passwort", now + 1000), true);
  assert.equal(verifyToken(tok, "anderes-passwort!", now + 1000), false);
  assert.equal(verifyToken(tok, "ein-langes-passwort", now + 3 * 3600 * 1000), false);
  assert.equal(verifyToken("9999999999999." + "a".repeat(64), "ein-langes-passwort", now), false);
  assert.equal(verifyToken("", "ein-langes-passwort", now), false);
  assert.equal(verifyToken(tok, "", now), false);
});

test("Auswertung: Text der Nutzer wird nie als HTML ausgegeben, Filter und Kopiertext", () => {
  const items = [
    { app: "kochbuch", id: newId(2), t: 2, art: "fehler", prio: "hoch", bereich: "Vorrat", kurz: "<b>Absturz</b>", text: "<script>alert(1)</script>" },
    { app: "haushaltsbuch", id: newId(1), t: 1, art: "wunsch", prio: "mittel", text: "Bitte Export als PDF", done: 5 },
  ];
  const html = dashboardHtml({ items, token: "t", hinweise: [{ app: "kostenteiler", grund: "Dort gilt ein anderes Passwort." }] });
  assert.equal(html.includes("<script>"), false);
  assert.equal(html.includes("&lt;script&gt;alert(1)&lt;/script&gt;"), true);
  assert.match(html, /Offen \(1\)/);
  assert.match(html, /Erledigt \(1\)/);
  assert.match(html, /Kostenteiler: Dort gilt ein anderes Passwort/);
  assert.match(dashboardHtml({ items, filter: { app: "haushaltsbuch" } }), /Offen \(0\)/);
  assert.match(plainList([items[0]]), /^- \[Kochbuch · Vorrat\] Fehler \(dringend\): <b>Absturz<\/b>/);
});

test("Einordnung der KI: nur feste Werte, sonst unsortiert", () => {
  assert.deepEqual(sortedFeedback('```json\n{"art":"Wunsch","bereich":"Planung","kurz":"Budget  je Woche","prio":"egal"}\n```'), { art: "wunsch", prio: "mittel", bereich: "Planung", kurz: "Budget je Woche" });
  assert.equal(sortedFeedback('{"art":"unsinn"}'), null);
  assert.equal(sortedFeedback("kein JSON"), null);
  assert.equal(spokenFeedback('{"text":" Der  Knopf geht nicht. "}'), "Der Knopf geht nicht.");
  assert.equal(spokenFeedback("{}"), "");
  assert.equal(appendSpoken("Hallo", "Der Knopf geht nicht."), "Hallo. Der Knopf geht nicht.");
  assert.equal(appendSpoken("", "Nur das."), "Nur das.");
  assert.equal(appendSpoken("Bleibt", ""), "Bleibt");
  assert.match(buildFeedbackSortPrompt("Kochbuch", ["Vorrat", "Rezepte"], "Vorrat"), /Vorrat, Rezepte/);
  assert.match(feedbackSortMessage("abc"), /^<feedback>\nabc\n<\/feedback>$/);
});
