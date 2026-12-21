// Datenbankregeln der Zähler-Fächer (aiUsage, activity) gegen den Datenbank-Emulator von Firebase prüfen, ohne echte Daten:
// Die Wege des Servers (KI-Zähler, Messung, Feedback) müssen weiter gehen, fremde Schreibversuche müssen scheitern.
// Der Emulator ist nicht Teil des Projekts. Start in einem Ordner mit firebase-tools und einer firebase.json für die Datenbank:
//   npx firebase emulators:exec --only database --project demo-pruefung "node <Pfad>/tests/e2e/regeln-zaehler.mjs"
// Die geprüften Regeln stehen in tests/e2e/regeln/stand4.json (gleicher Text wie im README).
import assert from 'node:assert/strict';
const R = '../..';
const L = await import(R + '/api/_limit.js'), A = await import(R + '/api/_aktiv.js'), F = await import(R + '/api/_feedback.js');
const NS = 'pruefung';
const f = (url, init) => fetch(url + (url.includes('?') ? '&' : '?') + 'ns=' + NS, init);
const dbUrl = 'http://127.0.0.1:9000', secret = 'nur-fuer-den-test-0123456789';
const o = { dbUrl, secret, fetchImpl: f };
import fs from 'node:fs';
{ const r = await fetch(dbUrl + '/.settings/rules.json?ns=' + NS, { method: 'PUT', headers: { Authorization: 'Bearer owner' }, body: fs.readFileSync(new URL('./regeln/stand4.json', import.meta.url)) }); if (!r.ok) { console.log('FAIL Regeln laden', r.status, await r.text()); process.exit(1); } }
let n = 0; const ok = (c, m) => { n++; if (!c) { console.log('FAIL', m); process.exitCode = 1; } else console.log('ok  ', m); };
// Server-Wege müssen weiter gehen
ok((await L.limitStatus(o)).aktiv === true, 'Probezähler');
const subj = L.limitSubjects({ ip: '1.2.3.4', uid: 'uid1', code: '' });
let r = await L.checkAndCount({ ...o, subjects: subj }); ok(r.ok && !r.skipped, 'KI-Zähler zählt (uid) ' + JSON.stringify(r));
r = await L.checkAndCount({ ...o, subjects: L.limitSubjects({ ip: '1.2.3.4', uid: '', code: 'ABCDEF2345' }) }); ok(r.ok && !r.skipped, 'KI-Zähler zählt (code)');
r = await L.checkAndCount({ ...o, limits: { total: 2, ip: 9, uid: 9, code: 9 }, subjects: subj }); ok(!r.ok && r.reason === 'total', 'Grenze greift');
if (L.DEFAULT_IMAGE_LIMITS) { r = await L.checkAndCount({ ...o, limits: L.DEFAULT_IMAGE_LIMITS, subjects: subj, scope: 'bild' }); ok(r.ok && !r.skipped, 'Bild-Zähler zählt'); }
// Aufräumen alter Tage (erste Anfrage des Tages löscht ältere)
const root = dbUrl + '/aiUsage/' + L.secretPath(secret);
ok((await f(root + '/2020-01-01.json', { method: 'PUT', body: '{"total":3}' })).ok, 'alter Tag schreibbar');
ok((await f(root + '/2020-01-01.json', { method: 'DELETE' })).ok, 'alter Tag löschbar');
r = await A.recordActive({ ...o, uid: 'uid1', src: 'rewe-mitte' }); ok(r.ok && r.neu, 'Messung: neu ' + JSON.stringify(r));
r = await A.recordActive({ ...o, uid: 'uid1', now: () => Date.now() + 86400000 }); ok(r.ok && !r.neu, 'Messung: nächster Tag ' + JSON.stringify(r));
r = await A.recordActive({ ...o, uid: 'uid2' }); ok(r.ok, 'Messung: ohne Herkunft');
const act = await A.loadActivity(o); ok(Object.keys(act.users || act.u || act).length >= 1, 'Messung lesbar');
const c = F.cleanEntry({ text: 'x'.repeat(2500), art: 'fehler', prio: 'hoch', bereich: 'Monat', kurz: 'Kurz', ort: 'monat', weg: 'sprache' }, { ua: 'Mozilla/5.0 (iPhone) Safari' });
r = await F.saveFeedback({ ...o, entry: c.entry }); ok(r.ok, 'Feedback speichern ' + JSON.stringify(r));
r = await F.saveFeedback({ ...o, entry: F.cleanEntry({ text: 'nur Text' }).entry }); ok(r.ok, 'Feedback ohne Einordnung');
const list = await F.loadFeedback(o); ok(list.length === 2, 'Feedback lesen');
ok(await F.setDone({ ...o, id: list[0].id, done: true }), 'Feedback erledigt'); ok(await F.setDone({ ...o, id: list[0].id, done: false }), 'Feedback wieder offen');
// Fremde Schreibversuche müssen scheitern
const bad = async (path, body, m) => { const r = await f(dbUrl + path + '.json', { method: 'PUT', body: JSON.stringify(body) }); ok(r.status === 401, 'abgelehnt: ' + m + ' [' + r.status + ' ' + (r.status===401?'':(await r.text()).slice(0,80)) + ']'); };
const big = 'A'.repeat(5000), hex = 'a'.repeat(64), day = '2026-12-21', h = 'b'.repeat(24);
await bad('/aiUsage/' + 'x'.repeat(40), { a: 1 }, 'frei gewählter Fachname');
await bad('/aiUsage/' + hex, big, 'Text statt Fach');
await bad('/aiUsage/' + hex + '/muell', { total: 1 }, 'kein Tag');
await bad('/aiUsage/' + hex + '/' + day, big, 'Text als Tag');
await bad('/aiUsage/' + hex + '/' + day + '/total', big, 'Text als Zähler');
await bad('/aiUsage/' + hex + '/' + day + '/muell', 1, 'fremdes Feld');
await bad('/aiUsage/' + hex + '/' + day + '/ip', big, 'Text statt Liste');
await bad('/aiUsage/' + hex + '/' + day + '/ip/' + h, big, 'Text je IP');
await bad('/aiUsage/' + hex + '/' + day + '/ip/' + big.slice(0, 300), 1, 'langer Schlüssel');
await bad('/aiUsage/' + hex + '/' + day + '/ip/' + h + '/tief', 1, 'tiefer verschachtelt');
await bad('/aiUsage/' + hex + '/' + day + '/bild/muell', 1, 'fremdes Feld bei Bildern');
await bad('/activity/' + hex, big, 'Messung: Text statt Fach');
await bad('/activity/' + hex + '/muell', { a: 1 }, 'Messung: fremder Bereich');
await bad('/activity/' + hex + '/u/' + h, { f: day, l: day, x: big }, 'Messung: fremdes Feld');
await bad('/activity/' + hex + '/u/' + h, { f: big, l: day }, 'Messung: langer Tag');
await bad('/activity/' + hex + '/d/' + day + '/' + h, big, 'Messung: Text je Tag');
await bad('/activity/' + hex + '/e/' + 'a'.repeat(19), { t: 1, text: 'A'.repeat(2001) }, 'Feedback: zu langer Text');
await bad('/activity/' + hex + '/e/' + 'a'.repeat(19), { t: 1, text: 'a', mehr: big }, 'Feedback: fremdes Feld');
await bad('/activity/' + hex + '/e/kurz', { t: 1, text: 'a' }, 'Feedback: falscher Schlüssel');
await bad('/activity/' + hex + '/z/' + day, big, 'Feedback-Zähler: Text');
{ const r = await f(dbUrl + '/aiUsage.json'); ok(r.status === 401, 'Liste der Fächer nicht lesbar [' + r.status + ']'); }
console.log(n + ' Prüfungen');
