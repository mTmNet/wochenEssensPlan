import { useEffect, useRef, useState } from "react";
import { C, SF, SER, chip, btn, iconBtn, micro as label, microMuted as lbl, input as inp } from "../theme.js";
import Modal from "../components/Modal.jsx";
import DishImage from "../components/DishImage.jsx";
import { CATS, CUISINE_LIST, TAGS, CAT_COLORS } from "../data.js";
import { basisBild } from "../logic/basisBild.js";
import { recName, recCat, recKey, sortRecipeKeys, cookedLabel, cookedCount, recTags, isKids, isQuick } from "../logic/recipes.js";
import { compressImageToBase64, callAIImage, kiErrText } from "../ai.js";

const SORTS=[{id:"cooked",label:"Zuletzt gekocht"},{id:"best",label:"Beste"},{id:"new",label:"Neu"},{id:"az",label:"A–Z"}];

// Vorschaubild: eigenes Foto, sonst Bild der Rezept-Basis, sonst Rubrik-Farbe mit Anfangsbuchstabe
const Thumb=({name,rec,img})=>{ const src=img||basisBild(name); return <div style={{width:"52px",height:"52px",flexShrink:0,borderRadius:"6px",overflow:"hidden",background:CAT_COLORS[recCat(rec)]||"#4A4A5A",display:"flex",alignItems:"center",justifyContent:"center",fontFamily:SER,fontSize:"22px",color:"rgba(255,255,255,0.9)"}}>{src?<img src={src} alt="" loading="lazy" style={{width:"100%",height:"100%",objectFit:"cover"}} />:String(name||"?").trim().charAt(0).toUpperCase()}</div>; };

// REZEPTE - Import (Text/Foto per KI, Foto in zwei Modi), erkanntes Rezept pruefen, Suche, Rubrik-Filter, Sortierung,
// Rezept-Basis einblenden, Kochbuch-PDF
export default function Recipes({state,api}){
  const {recipes,classics,importState,images}=state;
  const {importErr,extracting,extracted,savedMsg}=importState;
  const {extractRecipe,saveExtracted,setExtracted,setImportErr,openRecipe,adoptStarters,adoptClassic,downloadPDF,exportCookbookFile,loadCookbookFile,confirmCookbookImport,cancelCookbookImport,registerBackHandler}=api;
  const cookbookImport=state.cookbookImport;
  const cbFileRef=useRef(null);
  const [cbMode,setCbMode]=useState("skip");
  // lokaler UI-Zustand: Importeingaben, Suche, Filter, Sortierung
  const [importMode,setImportMode]=useState("text");       // "text" | "photo"
  const [photoMode,setPhotoMode]=useState("page");         // "page" (Rezeptseite / Screenshot) | "dish" (Fertiges Gericht)
  const [recipeText,setRecipeText]=useState("");
  const [img,setImg]=useState(null);                       // {previewUrl, base64, mimeType}
  const [imgErr,setImgErr]=useState("");
  const [search,setSearch]=useState("");
  const [filterCat,setFilterCat]=useState("all");
  const [sort,setSort]=useState("cooked");
  const [scope,setScope]=useState("");                   // "mine" | "all"; leer = automatisch (leeres Kochbuch: alle)
  const [adopting,setAdopting]=useState("");
  const [preview,setPreview]=useState(null);             // angetipptes Gericht der Rezept-Basis (nur ansehen)
  const [addOpen,setAddOpen]=useState(false);            // Import-Bereich eingeklappt, bis "+ Rezept hinzufügen" getippt wird
  useEffect(()=>{ if(!preview||!registerBackHandler) return; return registerBackHandler(()=>{ setPreview(null); return true; }); },[preview]);
  const fileRef=useRef(null);
  // KI-Bild zum erkannten Rezept (auf Wunsch, vor dem Speichern): {blob, url} | null
  const [kiBild,setKiBild]=useState(null);
  const [kiBusy,setKiBusy]=useState(false);
  const [kiErr,setKiErr]=useState("");
  const kiLauf=useRef(0);
  useEffect(()=>()=>{ if(kiBild&&kiBild.url) URL.revokeObjectURL(kiBild.url); },[kiBild]);
  useEffect(()=>{ if(!extracted){ kiLauf.current++; setKiBild(null); setKiErr(""); setKiBusy(false); } },[extracted]);   // anderes oder kein Rezept: Bild verwerfen
  const makeKiBild=async()=>{
    if(kiBusy||!extracted||!String(extracted.name||"").trim()) return;
    const lauf=++kiLauf.current;
    setKiBusy(true); setKiErr("");
    try{
      const blob=await callAIImage({name:String(extracted.name).trim(),ingredients:(extracted.ingredients||[]).filter(Boolean),code:state.code});
      if(lauf!==kiLauf.current) return;
      setKiBild({blob,url:URL.createObjectURL(blob)});
    }catch(e){
      if(lauf!==kiLauf.current) return;
      const m=e&&e.message?e.message:"";
      setKiErr(kiErrText(m)||m||"Das Bild konnte nicht erzeugt werden. Bitte erneut versuchen.");
    }
    setKiBusy(false);
  };
  useEffect(()=>()=>{ if(img&&img.previewUrl) URL.revokeObjectURL(img.previewUrl); },[img]);

  const dn=(k)=>recName(recipes[k],k);
  const total=Object.keys(recipes).length;
  const canExtract=!extracting&&(importMode==="text"?!!recipeText.trim():!!(img&&img.base64));
  const doExtract=()=>{
    if(!canExtract) return;
    if(importMode==="text") extractRecipe({mode:"text",text:recipeText});
    else extractRecipe({mode:photoMode==="dish"?"dish":"photo",image:{base64:img.base64,mimeType:img.mimeType}});
  };
  const clearImg=()=>{ setImg(null); setImgErr(""); };
  // Foto gewaehlt: verkleinern, Vorschau und Base64 merken
  const onFile=async e=>{
    const f=e.target.files[0]; if(e.target) e.target.value="";
    if(!f) return;
    setImgErr(""); setImportErr("");
    try{
      const c=await compressImageToBase64(f,{maxEdge:1600,quality:0.82});
      if(!c.base64) throw new Error("Bilddaten fehlen nach Komprimierung.");
      if(c.base64.length>3500000) throw new Error("413");
      setImg({previewUrl:c.previewUrl,base64:c.base64,mimeType:c.mimeType||"image/jpeg"});
    }catch(err){
      setImg(null);
      const m=err&&err.message?err.message:"Bild konnte nicht verarbeitet werden";
      setImgErr(m.includes("413")?"Bild weiterhin zu groß. Bitte ein kleineres Foto oder Screenshot verwenden.":"Bildfehler: "+m);
    }
  };
  const doSave=async(opts)=>{
    const r=await saveExtracted(kiBild?{...opts,image:kiBild.blob}:opts);
    if(r===true){ setRecipeText(""); clearImg(); }
  };
  const doAdopt=async(c)=>{ setAdopting(c.name); await adoptClassic(c); setAdopting(""); };
  // Aus der Vorschau: übernehmen und gleich das Rezept im Kochbuch öffnen
  const adoptOpen=async(c)=>{ setAdopting(c.name); const k=await adoptClassic(c); setAdopting(""); if(k){ setPreview(null); openRecipe(k); } };

  // Liste: Suche ueber Name und Zutaten, Rubrik-Chip, Sortierung
  const q=search.trim().toLowerCase();
  const matches=(name,ings)=>!q||name.toLowerCase().includes(q)||(ings||[]).some(i=>i.toLowerCase().includes(q));
  // Filter: Kategorie oder Merkmal ("tag:kinder", "tag:schnell")
  const catOk=(rec,cat)=>filterCat==="all"||(filterCat==="tag:kinder"?isKids(rec):filterCat==="tag:schnell"?isQuick(rec):cat===filterCat);
  const keys=sortRecipeKeys(recipes,sort).filter(k=>catOk(recipes[k],recCat(recipes[k]))&&matches(dn(k),recipes[k].ingredients));
  const showAll=scope?scope==="all":total===0;   // leeres Kochbuch: Rezept-Basis zeigen
  const classicsOn=showAll;
  const classicList=classicsOn?classics.filter(c=>!recipes[recKey(c.name)]&&catOk(c,c.category)&&matches(c.name,c.ingredients)):[];
  const existsName=extracted&&!extracted.ai&&!!recipes[recKey(String(extracted.name||"").trim())];

  return(
          <div style={{padding:"12px",paddingBottom:"80px"}}>
            {/* Rezept hinzufuegen: Import erst nach Antippen zeigen, damit die Rezepte oben stehen */}
            {!addOpen&&<button onClick={()=>setAddOpen(true)} aria-expanded="false" style={{...btn("ghost"),width:"100%",marginBottom:"12px"}}>+ Rezept hinzufügen</button>}
            {addOpen&&<>
            <div style={{display:"flex",alignItems:"center",margin:"0 2px 8px"}}>
              <span style={{...label,marginBottom:0,flex:1}}>Rezept hinzufügen</span>
              <button onClick={()=>{setAddOpen(false);setImportErr("");}} aria-label="Rezept hinzufügen schließen" style={iconBtn}>×</button>
            </div>
            {/* Importmodus */}
            <div style={{display:"flex",marginBottom:"12px",border:"1px solid "+C.border,background:C.white}}>
              {[{id:"text",label:"Text"},{id:"photo",label:"Foto"}].map(m=>(
                <button key={m.id} onClick={()=>{setImportMode(m.id);setExtracted(null);setImportErr("");}} aria-pressed={importMode===m.id} style={{flex:1,padding:"11px",minHeight:"44px",background:importMode===m.id?C.strong:C.white,color:importMode===m.id?C.onStrong:C.muted,fontWeight:"700",fontSize:"12px",letterSpacing:"0.5px",cursor:"pointer",border:"none",fontFamily:SF,borderRadius:"6px"}}>
                  {m.label}
                </button>
              ))}
            </div>

            {/* Importbereich */}
            <div style={{background:C.white,border:"1px solid "+C.border,padding:"14px",marginBottom:"12px"}}>
              <div style={{fontSize:"12px",fontWeight:"700",color:C.muted,letterSpacing:"0.5px",textTransform:"uppercase",marginBottom:"10px"}}>{importMode==="text"?"REZEPTTEXT EINFÜGEN":"REZEPTFOTO HOCHLADEN"}</div>
              {importMode==="text"
                ?<textarea value={recipeText} onChange={e=>setRecipeText(e.target.value)} placeholder="Füge hier einen Rezepttext ein. Zutaten und Schritte werden wörtlich übernommen; fehlt die Anleitung, wird sie ergänzt und als ergänzt gekennzeichnet." aria-label="Rezepttext" style={{width:"100%",minHeight:"110px",border:"1px solid "+C.border,padding:"10px",fontSize:"13px",outline:"none",resize:"vertical",boxSizing:"border-box",color:C.text,lineHeight:"1.6",fontFamily:SF,background:C.field,borderRadius:"6px"}} />
                :(
                  <div>
                    {/* Zwei Fotomodi: Rezeptseite abschreiben oder fertiges Gericht erkennen lassen */}
                    <div style={{display:"flex",gap:"6px",marginBottom:"10px"}}>
                      <button onClick={()=>{setPhotoMode("page");setExtracted(null);}} aria-pressed={photoMode==="page"} style={{...chip(photoMode==="page"),flex:1}}>Rezeptseite / Screenshot</button>
                      <button onClick={()=>{setPhotoMode("dish");setExtracted(null);}} aria-pressed={photoMode==="dish"} style={{...chip(photoMode==="dish"),flex:1}}>Fertiges Gericht</button>
                    </div>
                    <div style={{fontSize:"13px",color:C.muted,lineHeight:"1.5",marginBottom:"10px"}}>{photoMode==="page"?"Die KI schreibt das Rezept von der Seite wörtlich ab.":"Die KI benennt das bekannte Gericht auf dem Foto und liefert ein typisches Rezept – gespeichert als KI-Vorschlag."}</div>
                    <input ref={fileRef} type="file" accept="image/*" onChange={onFile} style={{display:"none",borderRadius:"6px"}} aria-label="Foto auswählen" />
                    <button onClick={()=>fileRef.current&&fileRef.current.click()} style={{width:"100%",padding:img?"12px":"28px 16px",minHeight:"48px",border:"1px dashed "+C.border,background:C.field,cursor:"pointer",color:C.muted,fontSize:"13px",display:"flex",flexDirection:"column",alignItems:"center",gap:"8px",fontFamily:SF,borderRadius:"6px"}}>
                      {img?<img src={img.previewUrl} alt="Rezept" style={{maxHeight:"140px",maxWidth:"100%",objectFit:"contain"}} />:<span style={{fontSize:"14px"}}>{photoMode==="page"?"Foto auswählen (Kochbuchseite, Screenshot)":"Foto des Gerichts auswählen"}</span>}
                    </button>
                    {img&&<button onClick={clearImg} style={{marginTop:"6px",background:"none",border:"none",color:C.err,cursor:"pointer",fontSize:"13px",fontFamily:SF,minHeight:"40px",padding:"8px 4px"}}>Bild entfernen</button>}
                    {imgErr&&<div style={{marginTop:"8px",fontSize:"13px",color:C.err}}>{imgErr}</div>}
                  </div>
                )
              }
              {importErr&&<div style={{marginTop:"8px",padding:"9px 12px",background:C.errBg,border:"1px solid "+C.errBorder,color:C.err,fontSize:"13px"}}>{importErr}</div>}
              <button disabled={!canExtract} onClick={doExtract} style={{...btn("primary"),width:"100%",marginTop:"10px",padding:"12px",letterSpacing:"0.5px",background:extracting?C.subtle:C.accent,cursor:canExtract?"pointer":"default",opacity:canExtract?1:0.4,borderRadius:"6px"}}>
                {extracting?(importMode==="photo"&&photoMode==="dish"?"KI erkennt das Gericht…":"KI liest das Rezept…"):(importMode==="photo"&&photoMode==="dish"?"Gericht erkennen":"Rezept mit KI extrahieren")}
              </button>
            </div>
            </>}

            {/* Ergebnis */}
            {extracted&&(
              <div id="ki-vorschlag" style={{background:C.white,border:"1px solid "+C.accent,padding:"14px",marginBottom:"12px"}}>
                <div style={{fontSize:"12px",color:C.accent,fontWeight:"700",letterSpacing:"0.5px",textTransform:"uppercase",marginBottom:"6px"}}>{extracted.ai?(extracted.freeCombo?"VORSCHLAG DER KI · FREIE KOMBINATION":"VORSCHLAG DER KI · BEKANNTES GERICHT"):"ERKANNTES REZEPT"}</div>
                {extracted.ai&&(
                  <div style={{fontSize:"13px",color:C.muted,lineHeight:"1.5",marginBottom:"8px"}}>
                    {extracted.freeCombo
                      ? <div style={{color:C.accent}}>Die KI hat keine Herkunft oder keinen gebräuchlichen Namen genannt – das ist kein Klassiker, sondern eine freie Kombination. Bitte prüfen.</div>
                      : <div>{extracted.bekanntAls&&extracted.bekanntAls!==extracted.name?"Bekannt als „"+extracted.bekanntAls+"“ · ":""}Herkunft: {extracted.origin}</div>}
                    {extracted.genutzt.length>0&&<div><span style={{color:C.ok}}>nutzt {extracted.genutzt.length} Zutat{extracted.genutzt.length===1?"":"en"} aus dem Vorrat</span>: {extracted.genutzt.join(", ")}</div>}
                    {extracted.fehlt.length>0&&<div><span style={{color:C.accent}}>fehlt evtl.</span>: {extracted.fehlt.join(", ")}</div>}
                  </div>
                )}
                {extracted.stepsGenerated&&<div style={{fontSize:"13px",color:C.accent,lineHeight:"1.5",marginBottom:"8px"}}>Anleitung fehlte in der Vorlage und wurde von der KI ergänzt, bitte prüfen.</div>}
                <input value={extracted.name} onChange={e=>setExtracted(r=>({...r,name:e.target.value}))} aria-label="Rezeptname" style={{fontSize:"20px",fontFamily:SER,color:C.text,border:"none",background:"transparent",outline:"none",width:"100%",padding:"4px 0 10px",borderBottom:"1px solid "+C.border,marginBottom:"10px",borderRadius:"6px"}} />
                <div style={{display:"flex",gap:"8px",marginBottom:"10px"}}>
                  <div style={{flex:1}}>
                    <label style={lbl}>Kategorie</label>
                    <select value={extracted.category||"Hauptgericht"} onChange={e=>setExtracted(r=>({...r,category:e.target.value}))} style={{...inp,background:C.white}}>
                      {CATS.map(c=><option key={c} value={c}>{c}</option>)}
                    </select>
                  </div>
                  <div style={{flex:1}}>
                    <label style={lbl}>Küche</label>
                    <select value={extracted.cuisine||"International"} onChange={e=>setExtracted(r=>({...r,cuisine:e.target.value}))} style={{...inp,background:C.white}}>
                      {CUISINE_LIST.map(c=><option key={c} value={c}>{c}</option>)}
                    </select>
                  </div>
                </div>
                <div style={{marginBottom:"10px"}}>
                  <label style={lbl}>Merkmale</label>
                  <div style={{display:"flex",gap:"6px",flexWrap:"wrap"}}>
                    {TAGS.map(t=>{ const on=(extracted.tags||[]).includes(t.id); return <button key={t.id} type="button" onClick={()=>setExtracted(r=>{ const x=new Set(r.tags||[]); x.has(t.id)?x.delete(t.id):x.add(t.id); return {...r,tags:[...x]}; })} aria-pressed={on} style={chip(on)}>{on?"✓ ":""}{t.label}</button>; })}
                  </div>
                </div>
                <div style={{display:"flex",gap:"8px",marginBottom:"10px"}}>
                  <div style={{flex:1}}>
                    <label style={lbl}>Portionen</label>
                    <input type="number" min="1" max="24" inputMode="numeric" value={extracted.servings??4} onChange={e=>setExtracted(r=>({...r,servings:e.target.value}))} style={{...inp,background:C.white}} />
                  </div>
                  <div style={{flex:1}}>
                    <label style={lbl}>Minuten</label>
                    <input type="number" min="0" inputMode="numeric" placeholder="z.B. 35" value={extracted.minutes??""} onChange={e=>setExtracted(r=>({...r,minutes:e.target.value}))} style={{...inp,background:C.white}} />
                  </div>
                </div>
                <div style={{display:"flex",gap:"8px",marginBottom:"10px"}}>
                  <div style={{flex:1}}>
                    <label style={lbl}>Herkunft</label>
                    <input placeholder="z.B. Schwaben" value={extracted.origin||""} onChange={e=>setExtracted(r=>({...r,origin:e.target.value}))} style={{...inp,background:C.white}} />
                  </div>
                  <div style={{flex:1}}>
                    <label style={lbl}>Quelle</label>
                    <input placeholder="z.B. Kochbuch Oma S. 42" value={extracted.sourceNote||""} onChange={e=>setExtracted(r=>({...r,sourceNote:e.target.value}))} style={{...inp,background:C.white}} />
                  </div>
                </div>
                <div style={{marginBottom:"10px"}}>
                  <label style={lbl}>Beschreibung</label>
                  <textarea value={extracted.description||""} onChange={e=>setExtracted(r=>({...r,description:e.target.value}))} placeholder="Kurze Beschreibung / Geschichte zum Rezept..." style={{width:"100%",minHeight:"70px",border:"1px solid "+C.border,padding:"10px",fontSize:"13px",outline:"none",resize:"vertical",boxSizing:"border-box",color:C.text,lineHeight:"1.6",fontFamily:SF,background:C.white,borderRadius:"6px"}} />
                </div>
                <div style={{fontSize:"12px",fontWeight:"700",color:C.muted,letterSpacing:"0.5px",textTransform:"uppercase",marginBottom:"4px"}}>Zutaten</div>
                {(extracted.ingredients||[]).map((ing,i)=>(
                  <div key={i} style={{display:"flex",alignItems:"center",gap:"8px",padding:"2px 0",borderBottom:i<(extracted.ingredients||[]).length-1?"1px solid "+C.border:"none"}}>
                    <div style={{width:"4px",height:"4px",borderRadius:"50%",background:C.accent,flexShrink:0}} />
                    <input value={ing} onChange={e=>setExtracted(r=>{const a=[].concat(r.ingredients);a[i]=e.target.value;return {...r,ingredients:a};})} aria-label={"Zutat "+(i+1)} style={{flex:1,border:"none",background:"transparent",fontSize:"13px",color:C.text,outline:"none",fontFamily:SF,padding:"10px 0",minWidth:0,borderRadius:"6px"}} />
                    <button onClick={()=>setExtracted(r=>({...r,ingredients:r.ingredients.filter((_,j)=>j!==i)}))} aria-label="Zutat entfernen" style={iconBtn}>×</button>
                  </div>
                ))}
                <button onClick={()=>setExtracted(r=>({...r,ingredients:(r.ingredients||[]).concat([""])}))} style={{...btn("ghost"),marginTop:"6px",padding:"8px 12px",letterSpacing:"0.5px",borderRadius:"6px"}}>+ Zutat</button>
                <div style={{fontSize:"12px",fontWeight:"700",color:C.muted,letterSpacing:"0.5px",textTransform:"uppercase",margin:"14px 0 4px"}}>Schritte</div>
                {(extracted.steps||[]).map((step,i)=>(
                  <div key={i} style={{display:"flex",alignItems:"flex-start",gap:"7px",padding:"5px 0",borderBottom:i<(extracted.steps||[]).length-1?"1px solid "+C.border:"none"}}>
                    <span style={{color:C.accent,fontSize:"13px",fontWeight:"700",minWidth:"16px",paddingTop:"10px"}}>{i+1}.</span>
                    <textarea value={step} onChange={e=>setExtracted(r=>{const a=[].concat(r.steps);a[i]=e.target.value;return {...r,steps:a};})} aria-label={"Schritt "+(i+1)} style={{flex:1,border:"none",background:"transparent",fontSize:"13px",color:C.text,outline:"none",fontFamily:SF,resize:"none",lineHeight:"1.5",minHeight:"40px",padding:"8px 0",borderRadius:"6px"}} />
                    <button onClick={()=>setExtracted(r=>({...r,steps:r.steps.filter((_,j)=>j!==i)}))} aria-label="Schritt entfernen" style={iconBtn}>×</button>
                  </div>
                ))}
                <button onClick={()=>setExtracted(r=>({...r,steps:(r.steps||[]).concat([""])}))} style={{...btn("ghost"),marginTop:"6px",padding:"8px 12px",letterSpacing:"0.5px",borderRadius:"6px"}}>+ Schritt</button>
                {/* Auf Wunsch ein Bild von der KI: erst ansehen, gespeichert wird es mit dem Rezept */}
                <div style={{...lbl,margin:"14px 0 5px"}}>Bild</div>
                {kiBild&&(
                  <div style={{position:"relative",borderRadius:"6px",overflow:"hidden",marginBottom:"6px",background:C.shade}}>
                    <img src={kiBild.url} alt={"KI-Bild zu "+extracted.name} style={{width:"100%",aspectRatio:"4 / 3",objectFit:"cover",display:"block",opacity:kiBusy?0.5:1}} />
                    <div style={{position:"absolute",top:"3px",left:"50%",transform:"translateX(-50%)",background:"rgba(0,0,0,0.4)",color:"rgba(255,255,255,0.75)",fontSize:"9px",letterSpacing:"0.5px",padding:"1px 5px",borderRadius:"3px",fontFamily:SF,whiteSpace:"nowrap",pointerEvents:"none"}}>KI-generiert</div>
                  </div>
                )}
                <div style={{display:"flex",gap:"8px"}}>
                  <button onClick={makeKiBild} disabled={kiBusy} style={{...btn("ghost"),flex:1,letterSpacing:"0.5px",borderRadius:"6px",opacity:kiBusy?0.6:1}}>{kiBusy?"Bild wird erzeugt …":kiBild?"Anderes Bild erzeugen":"Bild mit KI erzeugen"}</button>
                  {kiBild&&!kiBusy&&<button onClick={()=>setKiBild(null)} style={{...btn("ghost"),letterSpacing:"0.5px",borderRadius:"6px"}}>Ohne Bild</button>}
                </div>
                {kiBusy&&<div style={{fontSize:"12px",color:C.muted,lineHeight:"1.5",marginTop:"5px"}}>Das dauert etwa 10 bis 20 Sekunden.</div>}
                {kiErr&&<div role="alert" style={{fontSize:"13px",color:C.accent,lineHeight:"1.5",marginTop:"5px"}}>{kiErr}</div>}
                {!kiBild&&!kiBusy&&!kiErr&&<div style={{fontSize:"12px",color:C.muted,lineHeight:"1.5",marginTop:"5px"}}>Freiwillig. Die KI erzeugt ein Bild aus Name und Zutaten; du siehst es, bevor du speicherst. Ein eigenes Foto kannst du später im Rezept hinzufügen.</div>}
                {/* Speichern; bei vorhandenem Namen: ersetzen (Bewertung, Notizen, Kochhistorie bleiben) oder als Kopie */}
                {existsName?(
                  <div style={{marginTop:"14px",padding:"10px 12px",border:"1px solid "+C.accent,background:C.abg}}>
                    <div style={{fontSize:"13px",color:C.text,lineHeight:"1.5",marginBottom:"8px"}}>Ein Rezept „{recName(recipes[recKey(String(extracted.name).trim())],recKey(String(extracted.name).trim()))}“ gibt es schon. Ersetzen behält Bewertung, Notizen und Kochhistorie; die Kopie bekommt den Zusatz „(Kopie)“.</div>
                    <div style={{display:"flex",gap:"8px"}}>
                      <button onClick={()=>doSave({replace:true})} style={{...btn("dark"),flex:1,borderRadius:"6px"}}>{savedMsg?"Gespeichert":"Ersetzen"}</button>
                      <button onClick={()=>doSave({copy:true})} style={{...btn("ghost"),flex:1,borderRadius:"6px"}}>Als Kopie speichern</button>
                    </div>
                  </div>
                ):(
                  <button onClick={()=>doSave({})} style={{...btn("primary"),width:"100%",marginTop:"14px",padding:"12px",letterSpacing:"0.5px",background:savedMsg?C.ok:C.accent,transition:"background 0.3s",borderRadius:"6px"}}>{savedMsg?"Gespeichert":extracted.ai?"Ins Kochbuch & öffnen":"Rezept speichern"}</button>
                )}
                {/* Nicht speichern: KI-Vorschlag verwerfen bzw. erkanntes Rezept abbrechen (eingefügter Text und Foto bleiben stehen) */}
                {!savedMsg&&<button onClick={()=>setExtracted(null)} style={{...btn("ghost"),width:"100%",marginTop:"6px",letterSpacing:"0.5px",borderRadius:"6px"}}>{extracted.ai?"Verwerfen":"Abbrechen"}</button>}
              </div>
            )}

            {/* Leeres Kochbuch: Startrezepte auf Wunsch uebernehmen (werden nie automatisch gespeichert) */}
            {total===0&&!extracted&&(
              <div style={{background:C.white,border:"1px solid "+C.border,padding:"16px",marginBottom:"12px",textAlign:"center"}}>
                <div style={{fontSize:"14px",color:C.muted,lineHeight:"1.6",marginBottom:"12px"}}>Noch keine Rezepte in diesem Plan. Übernimm unten Gerichte aus der Rezept-Basis, importiere oben ein eigenes Rezept oder hol dir die Startrezepte als Grundstock.</div>
                <button onClick={adoptStarters} style={{...btn("primary"),letterSpacing:"0.5px",padding:"12px 20px",borderRadius:"6px"}}>Startrezepte übernehmen</button>
              </div>
            )}

            {/* Suche */}
            <div style={{position:"relative",marginBottom:"10px"}}>
              <input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Rezept oder Zutat suchen..." aria-label="Rezept oder Zutat suchen" style={{...inp,padding:"11px 44px 11px 12px",borderColor:search?C.accent:C.border}} />
              {search&&<button onClick={()=>setSearch("")} aria-label="Suche löschen" style={{...iconBtn,position:"absolute",right:"2px",top:"50%",transform:"translateY(-50%)",fontSize:"18px"}}>×</button>}
            </div>

            {/* Meine / Alle (Rezept-Basis dazu) */}
            <div style={{display:"flex",marginBottom:"10px",border:"1px solid "+C.border}}>
              {[{id:"mine",label:"Meine ("+total+")"},{id:"all",label:"Alle (mit Rezept-Basis)"}].map(o=>{ const on=showAll===(o.id==="all"); return (
                <button key={o.id} onClick={()=>setScope(o.id)} aria-pressed={on} style={{flex:1,padding:"10px",minHeight:"40px",border:"none",background:on?C.abg:C.white,color:on?C.accent:C.muted,fontSize:"12px",fontWeight:on?"700":"400",letterSpacing:"0.5px",cursor:"pointer",fontFamily:SF,borderRadius:"6px"}}>{o.label}</button>
              ); })}
            </div>
            {/* Rubrik-Filter */}
            {/* eine Zeile zum Wischen statt mehrerer umbrechender Reihen */}
            <div style={{display:"flex",gap:"6px",margin:"0 -12px 10px",padding:"0 12px",overflowX:"auto",scrollbarWidth:"none",WebkitOverflowScrolling:"touch"}}>
              {[{id:"all",label:"Alle"},...CATS.map(c=>({id:c,label:c})),...TAGS.map(t=>({id:"tag:"+t.id,label:t.label}))].map(f=>(
                <button key={f.id} onClick={()=>setFilterCat(f.id)} aria-pressed={filterCat===f.id} style={{...chip(filterCat===f.id),flexShrink:0,whiteSpace:"nowrap"}}>{f.label}</button>
              ))}
            </div>
            {/* Sortierung als kleines Auswahlfeld */}
            <div style={{display:"flex",alignItems:"center",justifyContent:"flex-end",gap:"8px",marginBottom:"10px"}}>
              <label htmlFor="rezepte-sort" style={{fontSize:"13px",color:C.muted}}>Sortieren</label>
              <select id="rezepte-sort" value={sort} onChange={e=>setSort(e.target.value)} style={{...inp,width:"auto",minHeight:"36px",padding:"6px 10px",fontSize:"13px"}}>
                {SORTS.map(o=><option key={o.id} value={o.id}>{o.label}</option>)}
              </select>
            </div>

            {/* Rezeptliste */}
            {keys.length===0&&total>0&&<div style={{fontSize:"13px",color:C.muted,padding:"12px 4px"}}>Kein Rezept passt zur Suche.</div>}
            {keys.map(name=>{
              const rec=recipes[name];
              const ings=(rec&&rec.ingredients)||[];
              const sub=[recCat(rec),rec.cuisine,ings.length+" Zutaten",rec.minutes>0?rec.minutes+" Min.":"",TAGS.filter(t=>recTags(rec).includes(t.id)).map(t=>t.label).join(" · "),cookedCount(rec)?cookedLabel(rec):""].filter(Boolean).join(" · ");
              return(
                <button key={name} onClick={()=>openRecipe(name)} style={{width:"100%",background:C.white,border:"1px solid "+C.border,padding:"6px 12px 6px 6px",minHeight:"48px",marginBottom:"4px",cursor:"pointer",textAlign:"left",display:"flex",alignItems:"center",gap:"12px",fontFamily:SF,borderRadius:"6px"}}>
                  <Thumb name={dn(name)} rec={rec} img={images&&images[name]} />
                  <div style={{flex:1,minWidth:0}}>
                    <div style={{fontSize:"15px",fontFamily:SER,color:C.text}}>{dn(name)}{rec.rating?<span style={{color:C.star,fontSize:"13px",marginLeft:"8px"}}>{"★".repeat(rec.rating)}</span>:null}</div>
                    <div style={{fontSize:"13px",color:C.muted}}>{sub}</div>
                  </div>
                  <span style={{color:C.accent,fontSize:"16px"}} aria-hidden="true">›</span>
                </button>
              );
            })}

            {/* Rezept-Basis (abgesetzt, mit Uebernehmen); bei leerem Kochbuch immer sichtbar */}
            {classicsOn&&(
              <div style={{marginTop:"14px"}}>
                <div style={{fontSize:"12px",fontWeight:"700",color:C.accent,letterSpacing:"0.5px",textTransform:"uppercase",marginBottom:"8px",paddingBottom:"6px",borderBottom:"1px dashed "+C.border}}>Rezept-Basis · {classicList.length} noch nicht im Kochbuch</div>
                {classicList.length===0&&<div style={{fontSize:"13px",color:C.muted,padding:"8px 4px"}}>Kein Gericht der Rezept-Basis passt zur Suche – oder alle passenden sind schon im Kochbuch.</div>}
                {classicList.map(c=>(
                  <div key={c.name} style={{display:"flex",alignItems:"center",gap:"10px",background:"transparent",border:"1px dashed "+C.border,borderRadius:"6px",padding:"5px 6px 5px 6px",minHeight:"48px",marginBottom:"4px"}}>
                    <Thumb name={c.name} rec={c} />
                    <button onClick={()=>setPreview(c)} aria-label={c.name+" ansehen"} style={{flex:1,minWidth:0,background:"none",border:"none",padding:0,margin:0,textAlign:"left",cursor:"pointer",fontFamily:SF}}>
                      <div style={{fontSize:"15px",fontFamily:SER,color:C.text}}>{c.name}</div>
                      <div style={{fontSize:"13px",color:C.muted}}>{[c.category,c.cuisine,c.origin,c.minutes?c.minutes+" Min.":""].filter(Boolean).join(" · ")}</div>
                    </button>
                    <button onClick={()=>doAdopt(c)} disabled={adopting===c.name} style={{...btn("ghost"),color:C.accent,padding:"8px 10px",flexShrink:0,borderRadius:"6px"}}>{adopting===c.name?"…":"Übernehmen"}</button>
                  </div>
                ))}
              </div>
            )}

            {/* Vorschau eines Gerichts der Rezept-Basis: nur ansehen, erst "Übernehmen" legt es ins Kochbuch */}
            {preview&&(
              <Modal micro="Rezept-Basis" title={preview.name} onClose={()=>setPreview(null)}>
                <DishImage name={preview.name} rec={preview} height={170} minimal style={{margin:"-4px 0 12px",borderRadius:"6px"}} />
                <div style={{fontSize:"13px",color:C.muted,marginBottom:"12px"}}>{[preview.category,preview.cuisine,preview.origin,preview.servings?preview.servings+" Portionen":"",preview.minutes?preview.minutes+" Min.":""].filter(Boolean).join(" · ")}</div>
                {(preview.ingredients||[]).length>0&&<>
                  <div style={{...lbl,marginBottom:"6px"}}>Zutaten</div>
                  <ul style={{margin:"0 0 14px",paddingLeft:"18px",fontSize:"14px",color:C.text,lineHeight:1.5}}>{preview.ingredients.map((x,i)=><li key={i}>{x}</li>)}</ul>
                </>}
                {(preview.steps||[]).length>0&&<>
                  <div style={{...lbl,marginBottom:"6px"}}>Zubereitung</div>
                  <ol style={{margin:"0 0 16px",paddingLeft:"20px",fontSize:"14px",color:C.text,lineHeight:1.5}}>{preview.steps.map((x,i)=><li key={i} style={{marginBottom:"6px"}}>{x}</li>)}</ol>
                </>}
                <div style={{display:"flex",gap:"8px"}}>
                  <button onClick={()=>adoptOpen(preview)} disabled={adopting===preview.name} style={{...btn("primary"),flex:2,borderRadius:"6px"}}>{adopting===preview.name?"…":"Ins Kochbuch übernehmen"}</button>
                  <button onClick={()=>setPreview(null)} style={{...btn("ghost"),flex:1,borderRadius:"6px"}}>Schließen</button>
                </div>
              </Modal>
            )}

            {/* Kochbuch als PDF */}
            {total>0&&(
              <div style={{marginTop:"14px"}}>
                <button onClick={downloadPDF} style={{...btn("dark"),width:"100%",padding:"14px",fontSize:"12px",letterSpacing:"0.5px",borderRadius:"6px"}}>Kochbuch als PDF drucken / speichern</button>
                <div style={{fontSize:"13px",color:C.muted,textAlign:"center",marginTop:"8px",lineHeight:"1.5"}}>Ein neues Fenster öffnet sich. Dort „Als PDF speichern“ im Druckdialog wählen.</div>
              </div>
            )}

            {/* Kochbuch als Datei: sichern und laden (Plan wechseln) */}
            <div style={{marginTop:"14px",background:C.white,border:"1px solid "+C.border,padding:"12px 14px"}}>
              <div style={label}>Kochbuch als Datei</div>
              <div style={{fontSize:"13px",color:C.muted,lineHeight:"1.5",marginBottom:"10px"}}>Alle Rezepte mit Bewertung, Notizen, Kochdaten und Fotos in einer Datei. Damit nimmst du dein Kochbuch in einen anderen Plan mit oder hast eine Sicherung. Ein einzelnes Rezept sicherst du auf seiner Seite unter ⋯.</div>
              <input ref={cbFileRef} type="file" accept="application/json,.json" style={{display:"none",borderRadius:"6px"}} onChange={e=>{ const f=e.target.files&&e.target.files[0]; if(e.target) e.target.value=""; if(f){ setCbMode("skip"); loadCookbookFile(f); } }} />
              <div style={{display:"flex",gap:"6px"}}>
                <button onClick={()=>exportCookbookFile()} disabled={total===0} style={{...btn("ghost"),flex:1,color:C.accent,opacity:total?1:0.5,borderRadius:"6px"}}>Sichern (.json)</button>
                <button onClick={()=>cbFileRef.current&&cbFileRef.current.click()} style={{...btn("ghost"),flex:1,color:C.accent,borderRadius:"6px"}}>Aus Datei laden</button>
              </div>
            </div>

            {cookbookImport&&(
              <Modal title="Kochbuch laden" micro="Aus Datei" onClose={cancelCookbookImport}>
                {cookbookImport.err?(
                  <div style={{fontSize:"14px",color:C.err,lineHeight:"1.5",marginBottom:"12px"}}>{cookbookImport.err}</div>
                ):(
                  <>
                    <div style={{fontSize:"14px",color:C.text,lineHeight:"1.6",marginBottom:"12px"}}>
                      {cookbookImport.exportedAt?"Gesichert am "+new Date(cookbookImport.exportedAt).toLocaleDateString("de-DE")+": ":"Datei: "}<b>{cookbookImport.count} {cookbookImport.count===1?"Rezept":"Rezepte"}</b>{Object.keys(cookbookImport.images||{}).length?", "+Object.keys(cookbookImport.images).length+" Foto(s)":""}.<br />
                      <span style={{color:C.ok}}>{cookbookImport.added} neu</span>{cookbookImport.existing?<span style={{color:C.muted}}> · {cookbookImport.existing} schon im Kochbuch</span>:null}
                    </div>
                    {cookbookImport.existing>0&&(
                      <div role="radiogroup" aria-label="Vorhandene Rezepte" style={{display:"grid",gap:"6px",marginBottom:"12px"}}>
                        {[["skip","Vorhandene behalten, nur neue laden"],["replace","Vorhandene durch die Datei ersetzen (Bewertung, Notizen, Kochdaten aus der Datei)"]].map(([m,t])=>(
                          <label key={m} style={{display:"flex",gap:"10px",alignItems:"flex-start",fontSize:"13px",color:cbMode===m?C.text:C.muted,cursor:"pointer",padding:"8px 10px",border:"1px solid "+(cbMode===m?C.accent:C.border)}}>
                            <input type="radio" name="cbmode" value={m} checked={cbMode===m} onChange={()=>setCbMode(m)} style={{accentColor:C.accent,marginTop:"2px",borderRadius:"6px"}} />
                            <span>{t}</span>
                          </label>
                        ))}
                      </div>
                    )}
                  </>
                )}
                <div style={{display:"flex",gap:"6px"}}>
                  {!cookbookImport.err&&<button onClick={()=>confirmCookbookImport(cbMode)} disabled={cookbookImport.busy} style={{...btn("primary"),flex:2,opacity:cookbookImport.busy?0.6:1,borderRadius:"6px"}}>{cookbookImport.busy?"Wird geladen…":"Importieren"}</button>}
                  <button onClick={cancelCookbookImport} style={{...btn("ghost"),flex:1,borderRadius:"6px"}}>{cookbookImport.err?"Schließen":"Abbrechen"}</button>
                </div>
              </Modal>
            )}
          </div>
  );
}
