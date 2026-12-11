// Feedback-Knopf im Kopf: tippen, einsprechen, senden, Auswertung. Mit simuliertem Firebase und simulierter KI.
// Start: `npm run dev -- --port 5173 --host 127.0.0.1`, dann `node tests/e2e/feedback.mjs` (dunkel: SCHEME=dark).
// /api/feedback und /api/rueckmeldungen laufen als echte Functions in diesem Skript, nur die Datenbank dahinter ist simuliert.
// Das Mikrofon ist ein Testton von Chromium; die KI-Antwort ist vorgegeben (keine echte Erkennung).
import { createRequire } from 'module';
const { chromium } = createRequire(import.meta.url)('playwright');
import fs from 'fs';
const OUT = process.env.SHOTS || new URL('./shots/', import.meta.url).pathname; fs.mkdirSync(OUT,{recursive:true});
const URL0 = process.env.URL || 'http://127.0.0.1:5173/';
const log = (...a)=>console.log(...a);
const fails = []; let n=0;
const check = (cond,msg,extra)=>{ n++; if(cond) log('  ok  ', msg); else { fails.push(msg); log('  FAIL', msg, extra!==undefined?JSON.stringify(extra).slice(0,300):''); } };

process.env.AI_LIMIT_SECRET = 'nur-fuer-den-test-0123456789';
process.env.ZAHLEN_PASSWORT = 'test-passwort-1234';
const { default: feedbackApi } = await import('../../api/feedback.js');
const { default: dashApi } = await import('../../api/rueckmeldungen.js');
const { newId } = await import('../../api/_feedback.js');

const db = {};
const getAt = (root, parts)=>{ let o=root; for(const p of parts){ if(o==null||typeof o!=='object') return null; o=o[p]; } return o===undefined?null:o; };
const setAt = (root, parts, val)=>{ let o=root; for(let i=0;i<parts.length-1;i++){ if(o[parts[i]]==null||typeof o[parts[i]]!=='object') o[parts[i]]={}; o=o[parts[i]]; }
  const k=parts[parts.length-1]; if(val===null) delete o[k]; else if(val&&val['.sv']) o[k]=(typeof o[k]==='number'?o[k]:0)+val['.sv'].increment; else o[k]=val; };
const dbCall = (method, url, body)=>{
  const u = new URL(url); const parts = u.pathname.replace(/\.json$/,'').split('/').filter(Boolean).map(decodeURIComponent);
  if(method==='GET'){
    let v=getAt(db,parts);
    if(v&&typeof v==='object'&&u.searchParams.get('orderBy')){ let keys=Object.keys(v).sort(); const end=u.searchParams.get('endAt'); if(end) keys=keys.filter(k=>k<=JSON.parse(end));
      const last=u.searchParams.get('limitToLast'); if(last) keys=keys.slice(-Number(last)); v=Object.fromEntries(keys.map(k=>[k,v[k]])); }
    return v;
  }
  if(method==='PUT') setAt(db,parts,body);
  else if(method==='PATCH'){ if(getAt(db,parts)==null) setAt(db,parts,{}); for(const [k,v] of Object.entries(body||{})) setAt(db,[...parts,...k.split('/')],v); }
  return body;
};
// Die Functions rufen fetch auf: Datenbank aus dem Speicher, die Schwester-Apps mit zwei Beispielen bzw. anderem Passwort
const sisterCalls=[];
globalThis.fetch = async(url, opt={})=>{
  const s=String(url);
  const json=(status,v)=>({ok:status<400,status,json:async()=>v,text:async()=>JSON.stringify(v)});
  if(s.includes('firebasedatabase.app')) return json(200, dbCall(opt.method||'GET', s, opt.body?JSON.parse(opt.body):null));
  if(s.includes('/api/rueckmeldungen')){ sisterCalls.push({url:s,body:JSON.parse(opt.body)});
    if(s.includes('kostenteiler')) return json(401,{});
    return json(200,{eintraege:[
      {id:newId(Date.now()-3600e3),t:Date.now()-3600e3,art:'wunsch',prio:'mittel',bereich:'Planung',kurz:'Budget je Woche statt je Monat anbieten.',text:'Ich plane lieber wochenweise.',weg:'text',ort:'Planung',geraet:'Android, Chrome',ki:true},
      {id:newId(Date.now()-86400e3),t:Date.now()-86400e3,art:'lob',prio:'niedrig',bereich:'Belege',kurz:'Belegscan kommt gut an.',text:'Der Scan spart mir richtig Zeit!',weg:'sprache',geraet:'iPhone, Safari',ki:true,done:Date.now()},
    ]}); }
  throw new Error('unerwarteter Abruf '+s);
};
const runApi = async(handler,{method='POST',headers={},body})=>{
  const out={status:200,headers:{},body:''};
  const res={ setHeader:(k,v)=>{out.headers[k]=v;}, status:(c)=>{out.status=c;return res;}, json:(v)=>{out.body=JSON.stringify(v);out.headers['Content-Type']='application/json';return res;}, send:(v)=>{out.body=String(v);return res;} };
  await handler({method,headers,body,socket:{remoteAddress:'127.0.0.1'}},res);
  return out;
};

const mockFb = async(route)=>{ const req=route.request(); return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(dbCall(req.method(),req.url(),JSON.parse(req.postData()||'null')))}); };
const aiCalls=[]; let aiFail=false;
const ai = async(route)=>{
  const body=JSON.parse(route.request().postData()||'{}'); aiCalls.push(body);
  if(aiFail) return route.fulfill({status:429,contentType:'application/json',body:JSON.stringify({error:'Für heute sind die KI-Anfragen aufgebraucht.'})});
  const hasAudio=JSON.stringify(body.messages).includes('"audio"');
  const text=hasAudio ? {text:'Beim Beleg-Scan fehlt mir der Händler.'} : {art:'fehler',bereich:'Belege',kurz:'Speichern im Reiter Belege reagiert nicht; beim Scan fehlt der Händler.',prio:'hoch'};
  return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({text:JSON.stringify(text)})});
};
const posted=[];
const fbApi = async(route)=>{ const req=route.request(); const body=JSON.parse(req.postData()||'{}'); posted.push(body);
  const r=await runApi(feedbackApi,{headers:{origin:URL0,host:new URL(URL0).host,'user-agent':'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Version/18.0 Mobile Safari/604.1','content-type':'application/json'},body});
  return route.fulfill({status:r.status,contentType:'application/json',body:r.body}); };

(async()=>{
  const browser = await chromium.launch({args:['--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream']});
  const SCHEME = process.env.SCHEME==='dark' ? 'dark' : 'light';
  const ctx = await browser.newContext({ viewport:{width:390,height:844}, deviceScaleFactor:2, isMobile:true, hasTouch:true, locale:'de-DE', colorScheme:SCHEME, permissions:['microphone'] });
  await ctx.route('**/*firebasedatabase.app/**', mockFb);
  await ctx.route(/fonts\.(googleapis|gstatic)\.com/, r=>r.abort());
  await ctx.route('**/api/gemini', ai);
  await ctx.route('**/api/feedback', fbApi);
  const page = await ctx.newPage();
  const errors=[]; page.on('pageerror',e=>errors.push(String(e)));
  const shot = async(name,p=page)=>{ await p.waitForTimeout(350); await p.screenshot({path:`${OUT}/feedback-${name}-${SCHEME}.png`, fullPage:p!==page}); log('shot', name); };
  const stored = ()=>Object.values(Object.values(db.activity||{})[0]?.e||{});

  await page.goto(URL0);
  await page.waitForSelector('text=Kochbuch starten', {timeout:15000});
  await page.fill('input[placeholder="z.B. Anna"]', 'Anna');
  const CODE = (await page.textContent('span[style*="letter-spacing: 6px"]')).trim();
  await page.click('text=Kochbuch starten');
  await page.waitForSelector('button:text-is("Rezepte")', {timeout:10000});

  // 1) Gelber Knopf im Kopf, passt in die Zeile
  const knopf = page.locator('[data-feedback-knopf]');
  check(await knopf.isVisible(), 'Feedback-Knopf ist im Kopf sichtbar');
  check((await knopf.evaluate(el=>getComputedStyle(el).backgroundColor))==='rgb(255, 210, 31)', 'Knopf ist gelb');
  check(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth), 'Kopf läuft bei 390 px nicht über');
  const rowOf = async(sel)=>Math.round((await page.locator(sel).first().boundingBox()).y/10);
  check(await rowOf('[data-feedback-knopf]')===await rowOf('button[aria-label="Menü"]'), 'Feedback, Code und Menü stehen in einer Zeile');
  await page.setViewportSize({width:340,height:740}); await page.waitForTimeout(400);
  check(await rowOf('[data-feedback-knopf]')===await rowOf('button[aria-label="Menü"]') && await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth), 'auch auf einem schmalen Handy (340 px) eine Zeile');
  await page.setViewportSize({width:390,height:844}); await page.waitForTimeout(400);
  await shot('1-knopf');

  // 2) Dialog: leer senden geht nicht, tippen, einsprechen hängt an
  await knopf.click();
  const dialog = page.locator('[role="dialog"][aria-label="Feedback"]');
  const area = dialog.locator('textarea');
  await dialog.locator('button:text-is("Senden")').click();
  check(await dialog.locator('[role="alert"]').isVisible() && posted.length===0, 'Leeres Feedback wird nicht gesendet');
  await area.fill('Im Reiter Belege passiert beim Speichern nichts');
  const mic = dialog.locator('button[aria-label^="Feedback einsprechen"]');
  await mic.click();
  await dialog.locator('button:text-is("Fertig")').waitFor({timeout:5000});
  await shot('2-aufnahme');
  await page.waitForTimeout(900);
  await dialog.locator('button:text-is("Fertig")').click();
  await page.waitForFunction(()=>document.querySelector('[role="dialog"][aria-label="Feedback"] textarea').value.includes('Händler'),null,{timeout:8000});
  check((await area.inputValue())==='Im Reiter Belege passiert beim Speichern nichts. Beim Beleg-Scan fehlt mir der Händler.', 'Gesprochenes hängt am getippten Text', await area.inputValue());
  check(JSON.stringify(aiCalls[0].messages).includes('"audio"'), 'Aufnahme ging an die KI-Function');
  await shot('3-dialog');

  // 3) Senden: KI ordnet ein, Function speichert ohne Namen und Code
  await dialog.locator('button:text-is("Senden")').click();
  await dialog.locator('text=Danke!').waitFor({timeout:8000});
  await shot('4-danke');
  const e1 = stored()[0];
  check(stored().length===1 && e1.art==='fehler' && e1.bereich==='Belege' && e1.prio==='hoch' && e1.weg==='sprache', 'Eintrag gespeichert und einsortiert', e1);
  check(e1.geraet==='iPhone, Safari' && !!e1.ort, 'Ansicht und grobes Gerät sind dabei', e1);
  check(!JSON.stringify(db.activity).includes(CODE) && !JSON.stringify(db.activity).includes('Anna') && !JSON.stringify(posted).includes(CODE), 'Weder Code noch Name im Feedback');
  check(aiCalls[1].messages[0].content.includes('<feedback>'), 'Einordnung lief über die KI-Function');
  await dialog.locator('button:text-is("Schließen")').click();
  check(await dialog.count()===0, 'Dialog schließt');

  // 4) KI nicht erreichbar: Feedback geht trotzdem raus, unsortiert
  aiFail=true;
  await knopf.click();
  await area.fill('Bitte eine Suche über alle Monate');
  await dialog.locator('button:text-is("Senden")').click();
  await dialog.locator('text=Danke!').waitFor({timeout:8000});
  check(stored().length===2 && stored().some(e=>e.art==='unsortiert'&&e.text==='Bitte eine Suche über alle Monate'&&e.weg==='text'), 'Ohne KI unsortiert gespeichert', stored());
  await dialog.locator('button:text-is("Schließen")').click();

  // 5) Fremde Herkunft wird abgelehnt
  const fremd = await runApi(feedbackApi,{headers:{origin:'https://boese.example',host:'127.0.0.1:5173'},body:{text:'Spam Spam Spam'}});
  check(fremd.status===403 && stored().length===2, 'Fremde Herkunft: abgelehnt, nichts gespeichert');

  // 6) Auswertung: Passwort, alle Apps, abhaken
  const form = {'content-type':'application/x-www-form-urlencoded'};
  check((await runApi(dashApi,{headers:form,body:{passwort:'falsch'}})).status===401, 'Auswertung: falsches Passwort abgelehnt');
  let d = await runApi(dashApi,{headers:form,body:{passwort:process.env.ZAHLEN_PASSWORT}});
  check(d.status===200 && d.body.includes('Speichern im Reiter Belege reagiert nicht') && d.body.includes('Budget je Woche statt je Monat'), 'Auswertung zeigt eigene und fremde Einträge');
  check(d.body.includes('Dort gilt ein anderes Passwort'), 'Hinweis, wenn eine App ein anderes Passwort hat');
  const dash = await ctx.newPage(); await dash.setViewportSize({width:760,height:900});
  await dash.setContent(d.body); await shot('5-auswertung',dash);
  const token = /name="token" value="([^"]+)"/.exec(d.body)[1];
  const own = /name="erledigt" value="(kochbuch\|[0-9a-z]+|haushaltsbuch\|[0-9a-z]+|kostenteiler\|[0-9a-z]+)"/.exec(d.body)[1];
  d = await runApi(dashApi,{headers:form,body:{token,erledigt:own}});
  check(d.status===200 && (stored().some(e=>e.done) || sisterCalls.some(c=>c.body.aktion==='erledigt')), 'Abhaken wirkt');
  check((await runApi(dashApi,{headers:form,body:{token:token.replace(/.$/,c=>c==='0'?'1':'0')}})).status===401, 'Veränderter Nachweis abgelehnt');
  const j = await runApi(dashApi,{headers:{'content-type':'application/json'},body:{token,aktion:'liste'}});
  check(j.status===200 && JSON.parse(j.body).eintraege.length===2, 'Abruf durch eine Schwester-App liefert die Einträge');
  check((await runApi(dashApi,{headers:{'content-type':'application/json'},body:{token:'x',aktion:'liste'}})).status===401, 'Abruf ohne Nachweis abgelehnt');

  check(errors.length===0, 'keine Fehler in der Konsole', errors);
  await browser.close();
  log(`\n${n-fails.length}/${n} Prüfungen ok`);
  if(fails.length){ log('FEHLGESCHLAGEN:', fails); process.exit(1); }
})();
