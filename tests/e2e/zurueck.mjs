// Zurueck-Taste des Handys: ueberall, wo eine Eingabe mit "Abbrechen" offen ist, schliesst "Zurueck" diese Ebene
// statt die App zu verlassen (Kevin, 19.12.). Im Test-Browser nur ueber page.goBack() pruefbar, nicht die echte Taste.
// Firebase ist simuliert. Start: `npm run dev` (Port 5173), dann `node tests/e2e/zurueck.mjs`.
import pw from 'playwright'; const { chromium } = pw;
const db = {};
const getAt = (root, parts)=>{ let o=root; for(const p of parts){ if(o==null||typeof o!=='object') return null; o=o[p]; } return o===undefined?null:o; };
const setAt = (root, parts, val)=>{ let o=root; for(let i=0;i<parts.length-1;i++){ if(o[parts[i]]==null||typeof o[parts[i]]!=='object') o[parts[i]]={}; o=o[parts[i]]; } if(val===null) delete o[parts[parts.length-1]]; else o[parts[parts.length-1]]=val; };
const mockFb = async(route)=>{
  const req = route.request(); const parts = new URL(req.url()).pathname.replace(/\.json$/,'').split('/').filter(Boolean).map(decodeURIComponent);
  const m = req.method();
  if(m==='GET') return route.fulfill({status:200, contentType:'application/json', body: JSON.stringify(getAt(db,parts))});
  if(m==='DELETE'){ setAt(db,parts,null); return route.fulfill({status:200, contentType:'application/json', body:'null'}); }
  const data = JSON.parse(req.postData()||'null');
  if(m==='PUT') setAt(db,parts,data);
  else if(m==='PATCH'){ if(getAt(db,parts)==null) setAt(db,parts,{}); for(const [k,v] of Object.entries(data||{})) setAt(db,[...parts,...k.split('/')],v); }
  return route.fulfill({status:200, contentType:'application/json', body: JSON.stringify(data)});
};
const fails=[]; const check=(c,msg,extra)=>{ console.log(c?'  ok  ':'  FAIL', msg, c||extra===undefined?'':JSON.stringify(extra)); if(!c) fails.push(msg); };
const day = (ago)=>{ const d=new Date(Date.now()-ago*86400000); return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); };
const NAMES = ['Linsen','Reis','Nudeln','Kichererbsen','Haferflocken','Couscous','Bulgur','Quinoa','Polenta','Mehl','Zucker','Kokosmilch','Passata','Mais','Bohnen','Thunfisch','Erbsen','Tomatenmark','Senf','Honig','Rosinen','Mandeln','Walnüsse','Grieß','Hirse','Buchweizen'];

(async()=>{
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport:{width:390,height:844}, deviceScaleFactor:2, isMobile:true, hasTouch:true, locale:'de-DE' });
  const page = await ctx.newPage();
  const errs=[]; page.on('pageerror', e=>errs.push(e.message));
  await ctx.route(/wochenessenplan-3d0e1-default-rtdb/, mockFb);
  await ctx.route(/fonts\.(googleapis|gstatic)\.com/, r=>r.abort());
  await page.goto(process.env.URL||'http://127.0.0.1:5173/');
  await page.waitForSelector('text=Kochbuch starten', {timeout:15000});
  await page.fill('input[placeholder="z.B. Anna"]', 'Test');
  const code = (await page.textContent('span[style*="letter-spacing: 6px"]')).trim();
  await page.click('text=Kochbuch starten');
  await page.waitForSelector('button:text-is("Rezepte")', {timeout:10000});
  // Vorrat mit unterschiedlich alten Eintraegen direkt ins simulierte Firebase legen, dann neu laden
  const items={}; NAMES.forEach((n,i)=>{ items['t'+i]={name:n,sub:i<11?'Trockenwaren':'Konserven',src:'hand',date:day(20+i*4)}; });
  setAt(db,['plans',code,'stock','items'],items);
  await page.reload(); await page.waitForSelector('button:text-is("Rezepte")', {timeout:10000});
  await page.click('button:text-is("Vorrat")'); await page.waitForTimeout(500);
  const dlg = (label)=>page.locator('[role="dialog"][aria-label="'+label+'"]');
  const inApp = async()=>await page.locator('button:text-is("Rezepte")').count()>0;
  // 1) Dialog "Einsortieren" (hat "Abbrechen"): Zurueck schliesst ihn, die App bleibt offen
  await page.locator('button[aria-label$=": Name zuordnen"]').first().tap(); await page.waitForTimeout(300);
  check(await dlg('Einsortieren').count()===1, 'Einsortieren: Dialog ist offen');
  await page.goBack(); await page.waitForTimeout(400);
  check(await dlg('Einsortieren').count()===0 && await inApp(), 'Einsortieren: Zurueck schliesst den Dialog, App bleibt offen');
  // 2) Mit "Abbrechen" geschlossen: der Verlauf waechst nicht mit jedem Oeffnen
  const len0 = await page.evaluate(()=>history.length);
  for(let i=0;i<3;i++){
    await page.locator('button[aria-label$=": Name zuordnen"]').first().tap(); await page.waitForTimeout(250);
    await page.click('button:text-is("Abbrechen")'); await page.waitForTimeout(300);
  }
  const len1 = await page.evaluate(()=>history.length);
  check(len1<=len0+1 && await dlg('Einsortieren').count()===0, 'Einsortieren: "Abbrechen" baut den Verlauf-Eintrag wieder ab', {len0,len1});
  // 3) Feedback (hat "Abbrechen")
  await page.click('button[aria-label*="Feedback"]'); await page.waitForTimeout(300);
  check(await dlg('Feedback').count()===1, 'Feedback: Dialog ist offen');
  await page.goBack(); await page.waitForTimeout(400);
  check(await dlg('Feedback').count()===0 && await inApp(), 'Feedback: Zurueck schliesst den Dialog');
  // 4) Menue -> Hilfe: Zurueck schliesst die Hilfe
  await page.click('button[aria-label="Menü"]'); await page.waitForTimeout(200);
  await page.click('text=Hilfe & Fragen'); await page.waitForTimeout(300);
  check(await dlg('Hilfe & Fragen').count()===1, 'Hilfe: Dialog ist offen');
  await page.goBack(); await page.waitForTimeout(400);
  check(await dlg('Hilfe & Fragen').count()===0 && await inApp(), 'Hilfe: Zurueck schliesst den Dialog');
  // 5) Zeilen-Menue "⋯" im Vorrat
  const more = page.locator('button[aria-label$=": weitere Aktionen"]').first();
  await more.tap(); await page.waitForTimeout(250);
  check(await more.getAttribute('aria-expanded')==='true', 'Vorrat: Zeilen-Menue ist offen');
  await page.goBack(); await page.waitForTimeout(400);
  check(await more.getAttribute('aria-expanded')==='false' && await inApp(), 'Vorrat: Zurueck schliesst das Zeilen-Menue');
  // 6) Nichts offen: erster Druck zeigt nur den Hinweis, die App bleibt
  await page.goBack(); await page.waitForTimeout(300);
  check(await inApp() && await page.locator('text=Nochmal „Zurück“ drücken zum Verlassen').count()>0, 'Hauptansicht: erster Druck zeigt nur den Hinweis');
  check(errs.length===0, 'keine Fehler in der Konsole', errs);
  await browser.close();
  console.log(fails.length?('--- '+fails.length+' Pruefung(en) fehlgeschlagen'):'alles ok');
  process.exit(fails.length?1:0);
})();
