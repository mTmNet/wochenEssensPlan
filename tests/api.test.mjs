// Hilfsfunktionen der KI-Function: Erzeugungsparameter, Herkunftsprüfung, Drossel, Nachrichtenumwandlung
import { test } from "node:test";
import assert from "node:assert/strict";
import { pickGeneration, originAllowed, makeRateLimiter, toGeminiContents, readErrorText, audioMime } from "../api/_shared.js";

test("pickGeneration: extract, suggest, unbekannt, fehlend", () => {
  assert.deepEqual(pickGeneration("extract"), { temperature: 0.1, maxOutputTokens: 8192, thinkingConfig: { thinkingBudget: 0 } });
  assert.deepEqual(pickGeneration("suggest"), { temperature: 0.3, maxOutputTokens: 8192, thinkingConfig: { thinkingBudget: 1024 } });
  assert.deepEqual(pickGeneration("irgendwas"), pickGeneration("extract"));
  assert.deepEqual(pickGeneration(undefined), pickGeneration("extract"));
});

test("originAllowed: Origin gleich Host", () => {
  assert.equal(originAllowed({ host: "plan.example.de", origin: "https://plan.example.de" }), true);
});

test("originAllowed: Referer gleich Host", () => {
  assert.equal(originAllowed({ host: "plan.example.de", referer: "https://plan.example.de/rezepte?x=1" }), true);
});

test("originAllowed: fremder Host wird abgelehnt", () => {
  assert.equal(originAllowed({ host: "plan.example.de", origin: "https://boese.example.com" }), false);
  assert.equal(originAllowed({ host: "plan.example.de", referer: "https://boese.example.com/plan.example.de" }), false);
  assert.equal(originAllowed({ host: "plan.example.de", origin: "kein-url" }), false);
});

test("originAllowed: localhost und 127.0.0.1 sind erlaubt", () => {
  assert.equal(originAllowed({ host: "plan.example.de", origin: "http://localhost:5173" }), true);
  assert.equal(originAllowed({ host: "localhost:3000", referer: "http://127.0.0.1:5173/" }), true);
});

test("originAllowed: Origin und Referer fehlen -> abgelehnt", () => {
  assert.equal(originAllowed({ host: "plan.example.de" }), false);
  assert.equal(originAllowed({}), false);
  assert.equal(originAllowed(undefined), false);
});

test("makeRateLimiter: 21. Anfrage in der Minute wird abgelehnt, nach Ablauf wieder erlaubt", () => {
  let t = 1_000_000;
  const allow = makeRateLimiter({ max: 20, windowMs: 60000, now: () => t });
  for (let i = 0; i < 20; i++) assert.equal(allow("1.2.3.4"), true, "Anfrage " + (i + 1));
  assert.equal(allow("1.2.3.4"), false);
  assert.equal(allow("5.6.7.8"), true, "andere IP ist unabhängig");
  t += 59_000;
  assert.equal(allow("1.2.3.4"), false, "Fenster noch nicht abgelaufen");
  t += 2_000;
  assert.equal(allow("1.2.3.4"), true, "nach Ablauf wieder erlaubt");
});

test("toGeminiContents: Text und Bild", () => {
  const out = toGeminiContents([
    { role: "user", content: "Hallo" },
    { role: "assistant", content: "Antwort" },
    { role: "user", content: [
      { type: "text", text: "Was ist das?" },
      { type: "image", source: { media_type: "image/png", data: "QUJD" } },
    ] },
  ]);
  assert.deepEqual(out, [
    { role: "user", parts: [{ text: "Hallo" }] },
    { role: "model", parts: [{ text: "Antwort" }] },
    { role: "user", parts: [{ text: "Was ist das?" }, { inlineData: { mimeType: "image/png", data: "QUJD" } }] },
  ]);
  assert.deepEqual(toGeminiContents(undefined), []);
});

test("toGeminiContents: Sprachaufnahme nur in bekannten Tonformaten", () => {
  const out = toGeminiContents([{ role: "user", content: [
    { type: "audio", source: { media_type: "audio/webm;codecs=opus", data: "QUJD" } },
    { type: "audio", source: { media_type: "audio/mp4", data: "REVG" } },
    { type: "audio", source: { media_type: "text/html", data: "R0hJ" } },
  ] }]);
  assert.deepEqual(out[0].parts, [
    { inlineData: { mimeType: "audio/webm", data: "QUJD" } },
    { inlineData: { mimeType: "audio/mp4", data: "REVG" } },
    { text: "" },
  ]);
  assert.equal(audioMime("Audio/MP4; codecs=mp4a.40.2"), "audio/mp4");
  assert.equal(audioMime(""), "");
  assert.equal(audioMime("video/mp4"), "audio/mp4", "iPhone");
});

test("readErrorText: deutsche Meldungen je Status", () => {
  assert.match(readErrorText(401, ""), /Schlüssel/);
  assert.match(readErrorText(403, ""), /Schlüssel/);
  assert.match(readErrorText(429, ""), /Kontingent/);
  assert.match(readErrorText(503, ""), /überlastet/);
  assert.match(readErrorText(500, "xyz"), /500.*xyz/);
});

// REZEPTBILD (mode "image")
import { imagePrompt, pickImage } from "../api/_shared.js";
import { imageLimitsFrom, DEFAULT_IMAGE_LIMITS, checkAndCount as checkAndCountBild } from "../api/_limit.js";
import { istKiBild } from "../src/logic/basisBild.js";

test("imagePrompt: ohne Namen kein Auftrag, Name und Zutaten gekürzt und ohne Zeilenumbrüche", () => {
  assert.equal(imagePrompt({}), "");
  assert.equal(imagePrompt({ name: "  \n " }), "");
  const p = imagePrompt({ name: "Käse\nspätzle \"x\"" + "a".repeat(200), ingredients: ["500 g Mehl", "", 7, "b".repeat(100), ...Array(30).fill("Salz")] });
  assert.ok(p.startsWith("The finished, plated dish \"Käse spätzle x"));
  assert.ok(!p.includes("\n"));
  assert.ok(p.includes("500 g Mehl, 7, " + "b".repeat(40) + ", Salz"));
  assert.equal(p.split("Salz").length - 1, 12);          // höchstens 15 Zutaten
  assert.ok(p.includes("Extreme close-up at a low angle"));
  assert.ok(imagePrompt({ name: "Suppe" }).startsWith("The finished, plated dish \"Suppe\" (name of a recipe, usually German). Extreme"));
});

test("pickImage: erstes Bild der Antwort, sonst null", () => {
  assert.equal(pickImage({}), null);
  assert.equal(pickImage({ candidates: [{ content: { parts: [{ text: "nur Text" }] } }] }), null);
  assert.equal(pickImage({ candidates: [{ content: { parts: [{ inlineData: { mimeType: "text/html", data: "QUJD" } }] } }] }), null);
  assert.deepEqual(pickImage({ candidates: [{ content: { parts: [{ text: "x" }, { inlineData: { mimeType: "image/png", data: "QUJD" } }] } }] }), { mimeType: "image/png", data: "QUJD" });
});

test("Bild-Grenzen: Standardwerte, Umgebungsvariablen und eigene Zähler unter bild/", async () => {
  assert.deepEqual(imageLimitsFrom({}), DEFAULT_IMAGE_LIMITS);
  assert.deepEqual(imageLimitsFrom({ AI_LIMIT_BILD_TOTAL: "5", AI_LIMIT_BILD_IP: "2", AI_LIMIT_BILD_UID: "1" }), { total: 5, ip: 2, code: 1, uid: 1 });
  const calls = [];
  const fetchImpl = async (url, opts = {}) => {
    calls.push({ url, opts });
    if (opts.method === "PATCH") return { ok: true, json: async () => ({}) };
    return { ok: true, json: async () => (url.includes("/bild/uid/") ? 6 : 1) };
  };
  const base = { dbUrl: "https://db.example", secret: "x".repeat(20), limits: DEFAULT_IMAGE_LIMITS, scope: "bild", fetchImpl };
  const voll = await checkAndCountBild({ ...base, subjects: [{ kind: "uid", id: "u1" }] });
  assert.deepEqual(voll, { ok: false, reason: "uid" });
  assert.ok(calls.every((c) => /\/\d{4}-\d{2}-\d{2}\/bild\//.test(c.url)));
  calls.length = 0;
  const frei = await checkAndCountBild({ ...base, subjects: [{ kind: "ip", id: "1.2.3.4" }] });
  assert.deepEqual(frei, { ok: true });
  const patch = JSON.parse(calls.find((c) => c.opts.method === "PATCH").opts.body);
  assert.ok(Object.keys(patch).every((k) => k.startsWith("bild/")));
});

test("istKiBild: erkennt nur Dateien mit dem Namensanfang ki-", () => {
  const pre = "https://firebasestorage.googleapis.com/v0/b/x.appspot.com/o/fotos%2F" + "A".repeat(32) + "%2F";
  assert.equal(istKiBild(pre + "ki-0a1b2c3d-1x9.jpg?alt=media&token=t"), true);
  assert.equal(istKiBild(pre + "0a1b2c3d-1x9.jpg?alt=media&token=t"), false);
  assert.equal(istKiBild("data:image/jpeg;base64,AAAA"), false);
  assert.equal(istKiBild(""), false);
});
