// KI-Bild beim Rezept-Import: nach dem Erkennen "Bild mit KI erzeugen", Vorschau mit Hinweis "KI-generiert", Speichern legt das Bild
// als Rezeptbild ab (Dateiname beginnt mit "ki-"); außerdem "Abbrechen" und die Meldung, wenn die Tagesgrenze erreicht ist.
// Firebase, Anmeldung, Dateispeicher und KI-Function simuliert. Dev-Server mit VITE_FB_API_KEY=TEST auf Port 5173.
// Aufruf: node tests/e2e/ki-bild.mjs    (KI_BILD=/pfad/antwort.json nimmt eine echte Antwort {image:{mimeType,data}} statt des Testbilds)
import pw from 'playwright'; const { chromium } = pw;
import fs from 'fs';
const OUT = process.env.SHOTS || new URL('./shots/', import.meta.url).pathname; fs.mkdirSync(OUT,{recursive:true});
const scheme = process.env.SCHEME==='dark'?'dark':'light';
const fails=[]; const check=(c,m,x)=>{ if(c) console.log('  ok  ',m); else { fails.push(m); console.log('  FAIL',m,x!==undefined?JSON.stringify(x).slice(0,300):''); } };
const PNG_B64='iVBORw0KGgoAAAANSUhEUgAAAAQAAAADCAYAAAC09K7GAAAAFklEQVR42mNkYPhfz4AEmBjQAGEBAGZQAgVh1UoiAAAAAElFTkSuQmCC';
const IMAGE = process.env.KI_BILD ? JSON.parse(fs.readFileSync(process.env.KI_BILD,'utf8')) : {image:{mimeType:'image/png',data:PNG_B64}};
const RECIPE = {name:'Linsen-Dal mit Spinat',ingredients:['250 g rote Linsen','1 Zwiebel','400 ml Kokosmilch','200 g Blattspinat'],steps:['Zwiebel anbraten.','Linsen und Kokosmilch zugeben, 20 Min. köcheln.','Spinat unterheben.'],stepsGenerated:false,description:'Cremiges Linsengericht.',category:'Hauptgericht',cuisine:'Asiatisch',servings:4,minutes:30,origin:'Indien'};
const store={}; const objs=new Map(); const aiCalls=[]; let imageMode='ok', uidSeq=0;
const getAt=(ps)=>{ let o=store; for(const p of ps){ if(o==null||typeof o!=='object') return null; o=o[p]; } return o===undefined?null:o; };
const setAt=(ps,v)=>{ let o=store; for(let i=0;i<ps.length-1;i++){ if(o[ps[i]]==null||typeof o[ps[i]]!=='object') o[ps[i]]={}; o=o[ps[i]]; } if(v===null) delete o[ps[ps.length-1]]; else o[ps[ps.length-1]]=v; };

const b=await chromium.launch();
const ctx=await b.newContext({viewport:{width:390,height:844},deviceScaleFactor:Number(process.env.DSF||1),isMobile:true,hasTouch:true,locale:'de-DE',colorScheme:scheme});
await ctx.route(/identitytoolkit|securetoken/, r=>{ const u=r.request().url();
  if(u.includes('signUp')){ const uid='U'+(++uidSeq); return r.fulfill({contentType:'application/json',body:JSON.stringify({idToken:'TOK-'+uid,refreshToken:'RT-'+uid,localId:uid,expiresIn:'3600'})}); }
  const rt=new URLSearchParams(r.request().postData()).get('refresh_token'); const uid=rt.replace('RT-','');
  r.fulfill({contentType:'application/json',body:JSON.stringify({id_token:'TOK-'+uid,refresh_token:rt,user_id:uid,expires_in:'3600'})}); });
await ctx.route(/firebasedatabase\.app/, r=>{ const req=r.request(), u=new URL(req.url()), m=req.method();
  const parts=u.pathname.replace(/\.json$/,'').split('/').filter(Boolean).map(decodeURIComponent);
  let body; try{ body=req.postData()?JSON.parse(req.postData()):undefined; }catch(e){}
  if(u.hostname.includes('haushaltsbuch')) return r.fulfill({contentType:'application/json',body:'null'});
  if(m==='GET') return r.fulfill({contentType:'application/json',body:JSON.stringify(getAt(parts))});
  if(m==='PUT') setAt(parts,body);
  if(m==='DELETE') setAt(parts,null);
  if(m==='PATCH') for(const [k,v] of Object.entries(body||{})) setAt([...parts,...k.split('/')],v);
  r.fulfill({contentType:'application/json',body:'{}'}); });
await ctx.route(/firebasestorage\.googleapis\.com/, r=>{ const req=r.request(), u=new URL(req.url()), m=req.method();
  const rest=u.pathname.slice(u.pathname.indexOf('/o')+2);
  const name = m==='POST' ? u.searchParams.get('name') : decodeURIComponent(rest.slice(1));
  const o=objs.get(name);
  if(m==='POST'){ const buf=req.postDataBuffer(); const t='tok'+objs.size; objs.set(name,{buf,type:req.headers()['content-type'],token:t});
    return r.fulfill({contentType:'application/json',body:JSON.stringify({name,size:String(buf.length),downloadTokens:t})}); }
  if(!o) return r.fulfill({status:404,body:'{}'});
  if(m==='DELETE'){ objs.delete(name); return r.fulfill({status:204,body:''}); }
  if(u.searchParams.get('alt')==='media') return r.fulfill({contentType:o.type,body:o.buf});
  r.fulfill({contentType:'application/json',body:JSON.stringify({name,size:String(o.buf.length),downloadTokens:o.token})}); });
await ctx.route(/\/api\/gemini/, async r=>{ const body=JSON.parse(r.request().postData()||'{}'); aiCalls.push(body);
  if(body.mode==='image'){
    await new Promise(z=>setTimeout(z,600));
    if(imageMode==='limit') return r.fulfill({status:429,contentType:'application/json',body:JSON.stringify({error:'Für heute sind die KI-Anfragen aufgebraucht. Bitte morgen erneut versuchen. Das Rezept kannst du trotzdem speichern und später ein eigenes Foto hinzufügen.'})});
    return r.fulfill({contentType:'application/json',body:JSON.stringify(IMAGE)});
  }
  r.fulfill({contentType:'application/json',body:JSON.stringify({text:JSON.stringify(RECIPE)})}); });
await ctx.route(/\/api\/(aktiv|feedback)/, r=>r.fulfill({contentType:'application/json',body:'{"ok":true}'}));

const p=await ctx.newPage(); const errs=[]; p.on('pageerror',e=>errs.push(e.message));
await p.goto('http://127.0.0.1:5173/'); await p.waitForSelector('text=Kochbuch starten',{timeout:15000});
await p.fill('input[placeholder="z.B. Anna"]','Claude');
const code=(await p.textContent('span[style*="letter-spacing: 6px"]')).trim();
await p.click('text=Kochbuch starten'); await p.waitForSelector('button:text-is("Rezepte")',{timeout:10000});
await p.click('button:text-is("Rezepte")'); await p.click('text=+ Rezept hinzufügen');
const erkennen=async()=>{ await p.fill('textarea[aria-label="Rezepttext"]','Linsen-Dal mit Spinat\n250 g rote Linsen ...'); await p.locator('textarea[aria-label="Rezepttext"]').locator('xpath=following::button[1]').click(); await p.waitForSelector('text=ERKANNTES REZEPT'); };

console.log('\n1. Abbrechen');
await erkennen();
check(await p.isVisible('button:text-is("Abbrechen")'),'„Abbrechen“ steht unter „Rezept speichern“');
check(await p.isVisible('button:text-is("Bild mit KI erzeugen")'),'Knopf „Bild mit KI erzeugen“ ist da');
await p.locator('button:text-is("Bild mit KI erzeugen")').scrollIntoViewIfNeeded(); await p.screenshot({path:OUT+'ki-bild-1-angebot-'+scheme+'.png'});
await p.click('button:text-is("Abbrechen")'); await p.waitForTimeout(200);
check(!(await p.isVisible('text=ERKANNTES REZEPT')),'Abbrechen schließt das erkannte Rezept');
check((await p.inputValue('textarea[aria-label="Rezepttext"]')).startsWith('Linsen-Dal'),'der eingefügte Text bleibt stehen');
check(getAt(['plans',code,'recipes'])===null,'nichts gespeichert');

console.log('\n2. Tagesgrenze erreicht');
await erkennen(); imageMode='limit';
await p.click('button:text-is("Bild mit KI erzeugen")'); await p.waitForSelector('[role="alert"]:has-text("aufgebraucht")');
check(await p.isVisible('text=Das Rezept kannst du trotzdem speichern'),'Meldung der Tagesgrenze wird gezeigt');
check(await p.isVisible('button:text-is("Rezept speichern")'),'Speichern bleibt möglich');

console.log('\n3. Bild erzeugen, ansehen, speichern');
imageMode='ok';
await p.click('button:text-is("Bild mit KI erzeugen")');
check(await p.isVisible('button:text-is("Bild wird erzeugt …")'),'Knopf zeigt „Bild wird erzeugt …“');
await p.waitForSelector('img[alt="KI-Bild zu Linsen-Dal mit Spinat"]'); await p.waitForTimeout(300);
const req=aiCalls.filter(c=>c.mode==='image').pop();
check(req.name==='Linsen-Dal mit Spinat'&&req.ingredients.length===4&&!('messages' in req)&&!('system' in req),'an den Server gehen nur Name und Zutaten',req);
check(await p.isVisible('text=KI-generiert'),'Vorschau trägt „KI-generiert“');
check(await p.isVisible('button:text-is("Anderes Bild erzeugen")')&&await p.isVisible('button:text-is("Ohne Bild")'),'Knöpfe „Anderes Bild erzeugen“ und „Ohne Bild“');
check(objs.size===0,'vor dem Speichern liegt noch keine Datei in der Ablage');
await p.locator('button:text-is("Rezept speichern")').scrollIntoViewIfNeeded(); await p.screenshot({path:OUT+'ki-bild-2-vorschau-'+scheme+'.png'});
await p.click('button:text-is("Rezept speichern")'); await p.waitForTimeout(1500);
const key=Object.keys(getAt(['plans',code,'recipes'])||{})[0];
const link=getAt(['recipeImages',code,key]);
check(!!key,'Rezept gespeichert',key);
check(typeof link==='string'&&/%2Fki-[0-9a-f]{8}-[0-9a-z]+\.jpg\?/.test(link),'Rezeptbild liegt als Datei mit Namensanfang „ki-“ in der Ablage',link);
check(objs.size===1&&[...objs.values()][0].type==='image/jpeg','genau eine JPEG-Datei hochgeladen',[...objs.keys()]);
await p.waitForTimeout(1500);
await p.click('button:has-text("Linsen-Dal mit Spinat")'); await p.waitForTimeout(600);
check(await p.isVisible('text=KI-generiert'),'Rezept-Seite zeigt das Bild mit „KI-generiert“');
check(await p.locator('img[alt="Linsen-Dal mit Spinat"]').evaluate(i=>i.complete&&i.naturalWidth>0),'Bild wird aus der Ablage geladen');
await p.screenshot({path:OUT+'ki-bild-3-rezept-'+scheme+'.png'});

console.log('\n4. „Ohne Bild“ speichert kein Bild');
await p.goBack().catch(()=>{}); await p.waitForTimeout(400);
if(!(await p.isVisible('textarea[aria-label="Rezepttext"]'))){ await p.click('button:text-is("Rezepte")'); await p.waitForTimeout(300); if(await p.isVisible('text=+ Rezept hinzufügen')) await p.click('text=+ Rezept hinzufügen'); }
RECIPE.name='Tomatensuppe'; await erkennen();
await p.click('button:text-is("Bild mit KI erzeugen")'); await p.waitForSelector('img[alt="KI-Bild zu Tomatensuppe"]');
await p.click('button:text-is("Ohne Bild")'); await p.waitForTimeout(200);
check(!(await p.isVisible('img[alt="KI-Bild zu Tomatensuppe"]')),'Vorschau ist weg');
await p.click('button:text-is("Rezept speichern")'); await p.waitForTimeout(1200);
check(Object.keys(getAt(['plans',code,'recipes'])).length===2&&Object.keys(getAt(['recipeImages',code])).length===1&&objs.size===1,'zweites Rezept ohne Bild gespeichert');

check(errs.length===0,'keine Seitenfehler',errs);
await b.close();
console.log(fails.length?'\n'+fails.length+' FEHLER':'\nalles ok'); process.exit(fails.length?1:0);
