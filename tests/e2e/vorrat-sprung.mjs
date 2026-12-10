// Vorrat: Antippen von "✓ ist noch da" darf die Liste nicht verschieben (Kevin, 10.12.).
// Die aufgefrischte Zeile bleibt an ihrem Platz und die Ansicht springt nicht nach oben.
// Firebase ist simuliert. Start: `npm run dev` (Port 5173), dann `node tests/e2e/vorrat-sprung.mjs`.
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
  const fresh = page.locator('button[aria-label$="auffrischen: ist noch da"]');
  const cnt = await fresh.count();
  check(cnt>=8, 'Vorrat: genug verblasste Eintraege mit "✓" zum Pruefen', cnt);
  // einen Eintrag weit unten nehmen und in die Bildmitte holen
  const btn = fresh.nth(cnt-3);
  const name = (await btn.getAttribute('aria-label')).replace(/ auffrischen.*$/,'');
  await btn.evaluate(el=>el.scrollIntoView({block:'center'})); await page.waitForTimeout(300);
  const rowTop = ()=>page.evaluate(n=>{ const b=document.querySelector('button[aria-label="'+n+': Name zuordnen"]'); return b?Math.round(b.getBoundingClientRect().top):null; }, name);
  const order = ()=>page.locator('button[aria-label$=": Name zuordnen"]').evaluateAll(bs=>bs.map(b=>b.textContent));
  const y0 = await page.evaluate(()=>Math.round(window.scrollY)), t0 = await rowTop(), o0 = await order();
  await btn.tap(); await page.waitForTimeout(700);
  const y1 = await page.evaluate(()=>Math.round(window.scrollY)), t1 = await rowTop(), o1 = await order();
  check(y0>300, 'Vorrat: Liste ist vor dem Antippen weit genug gescrollt', y0);
  check(Math.abs(y1-y0)<=2, 'Vorrat: Ansicht springt beim Antippen von "✓" nicht', {name,vorher:y0,nachher:y1});
  check(t1!==null && Math.abs(t1-t0)<=2 && o0.join('|')===o1.join('|'), 'Vorrat: aufgefrischte Zeile bleibt an ihrem Platz', {name,vorher:t0,nachher:t1});
  const lvl = await page.evaluate(n=>{ const b=document.querySelector('button[aria-label="'+n+': Name zuordnen"]'); return b.closest('div[style*="box-shadow"]').querySelector('[data-level]').textContent; }, name);
  check(lvl==='ist da', 'Vorrat: Zeile zeigt danach "ist da"', lvl);
  // beim naechsten Oeffnen des Reiters ist wieder nach Frische sortiert: der aufgefrischte Eintrag steht oben
  await page.click('button:text-is("Rezepte")'); await page.waitForTimeout(300);
  await page.click('button:text-is("Vorrat")'); await page.waitForTimeout(400);
  const o2 = await order();
  check(o2[0]===name, 'Vorrat: nach erneutem Oeffnen steht der aufgefrischte Eintrag oben', o2.slice(0,3));
  check(errs.length===0, 'keine Fehler in der Konsole', errs);
  await browser.close();
  console.log(fails.length?('--- '+fails.length+' Pruefung(en) fehlgeschlagen'):'alles ok');
  process.exit(fails.length?1:0);
})();
