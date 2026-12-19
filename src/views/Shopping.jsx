import { useState, useRef } from "react";
import { C, SF, SER, btn, iconBtn, input, chip } from "../theme.js";
import { BASIC_LABEL } from "../data.js";
import { splitQty, joinQty, qtyUnits, readQty, applyQty, itemCat, QTY_UNITS } from "../logic/shopping.js";
import { shopCat } from "../logic/ingredients.js";
import { useHoldToTalk } from "../voice.js";
import Icon from "../components/Icon.jsx";
import { useBackClose } from "../back.js";

// MENGENAUSWAHL zu einem Posten: Zahl und Einheit antippen oder frei eintippen; jede Auswahl wird sofort gespeichert.
// Die Menge steht vorn im Text des Postens ("200 g Käse"), wie bei den Zutaten aus Rezepten.
function QtyPanel({item,onSave,onClose,framed}){
  const start=useRef(splitQty(item.text)).current;
  const saved=useRef(start);
  const [name,setName]=useState(start.name);
  const [qty,setQty]=useState(start.qty);
  const save=(n,q)=>{
    const nn=n.trim(), qq=q.trim();
    if(!nn){ setName(saved.current.name); return; }                  // leerer Name loescht nichts, dafuer gibt es das ×
    if(nn===saved.current.name&&qq===saved.current.qty) return;
    saved.current={name:nn,qty:qq};
    onSave(joinQty(nn,qq), nn===start.name?itemCat(item):shopCat(nn));
  };
  const cur=readQty(qty);
  const units=qtyUnits(name); if(cur&&!units.includes(cur.unit)) units.push(cur.unit);
  const nums=QTY_UNITS[cur?cur.unit:""].nums;
  const tap=(c)=>{ const q=(c.num!==undefined&&cur&&cur.num===c.num&&cur.unit==="")?"":applyQty(qty,c); setQty(q); save(name,q); };
  const done=()=>{ save(name,qty); onClose(); };
  const key=(e)=>{ if(e.key==="Enter") done(); if(e.key==="Escape") onClose(); };
  const lab={fontSize:"12px",color:C.muted,margin:"10px 0 6px"};
  const chips={display:"flex",flexWrap:"wrap",gap:"6px"};
  const ch=(on)=>({...chip(on),minHeight:"36px",minWidth:"40px"});
  return(
    <div role="group" aria-label={"Menge für "+name} style={{background:framed?C.white:C.bg,border:framed?"1px solid "+C.abgBorder:"none",borderTop:framed?"1px solid "+C.abgBorder:"1px solid "+C.border,borderRadius:framed?"8px":0,padding:"10px 12px 12px",marginBottom:framed?"10px":0}}>
      <div style={{display:"flex",gap:"8px",alignItems:"center"}}>
        <input value={name} onChange={e=>setName(e.target.value)} onBlur={()=>save(name,qty)} onKeyDown={key} aria-label="Posten bearbeiten" style={{...input,flex:1,width:"auto",fontWeight:"700"}} />
        <button onClick={done} style={btn("primary")}>Fertig</button>
      </div>
      <input value={qty} onChange={e=>setQty(e.target.value)} onBlur={()=>save(name,qty)} onKeyDown={key} placeholder="Menge, z. B. 2 oder 500 g" aria-label="Menge" style={{...input,marginTop:"8px"}} />
      <div style={lab}>Einheit</div>
      <div style={chips}>{units.map(u=><button key={u||"st"} onClick={()=>tap({unit:u})} aria-pressed={!!cur&&cur.unit===u} style={ch(!!cur&&cur.unit===u)}>{QTY_UNITS[u].label}</button>)}</div>
      <div style={lab}>{cur&&["g","kg","ml","l"].includes(cur.unit)?"Menge":"Anzahl"}</div>
      <div style={chips}>{nums.map(n=><button key={n} onClick={()=>tap({num:n})} aria-pressed={!!cur&&cur.num===n} style={ch(!!cur&&cur.num===n)}>{n}</button>)}</div>
    </div>
  );
}

// Quadratischer Symbol-Knopf neben der Eingabe (Plus, Mikrofon): gleiche Flaeche, Symbol mittig
const iconSq={minWidth:"52px",padding:"6px 12px",display:"inline-flex",alignItems:"center",justifyContent:"center"};

// EINKAUFSLISTE - Eingabe oben, Fortschritt, Abteilungen (abgehakte ans Ende), Block "Vorrat pruefen", Teilen
export default function Shopping({state,api}){
  const {shopMain,shopBasics,unchecked,shopGroups,hbLink}=state;
  const {setView,toggleShopItem,editShopItem,removeShopItem,addShopItem,dictateShopping,addShopTexts,clearShopping,clearCheckedShopping,forceBuy,shareShopping,showToast}=api;
  // SPRACHE: Mikrofon-Knopf gedrückt halten, sprechen, loslassen -> die KI schreibt die Posten in die Liste
  // Erkannte Posten erst zeigen (abwählen, korrigieren), dann mit „Übernehmen“ in die Liste
  const [heard,setHeard]=useState(null);   // [{text,on}] | null
  const voice=useHoldToTalk({onAudio:async(audio)=>{ const items=await dictateShopping(audio); setQtyOpen(null); setHeard(items.map(text=>({text,on:true}))); }});
  const heardOn=heard?heard.filter(h=>h.on&&h.text.trim()):[];
  const takeHeard=()=>{ const n=addShopTexts(heardOn.map(h=>h.text)); setHeard(null); if(n) showToast(n===1?"1 Posten übernommen.":n+" Posten übernommen."); };
  const setHeardAt=(i,patch)=>setHeard(prev=>prev.map((h,j)=>j===i?{...h,...patch}:h));
  const [qtyOpen,setQtyOpen]=useState(null);   // {id, top}: Mengenauswahl offen; top = gerade eingetippt, steht unter der Eingabe
  const [customItem,setCustomItem]=useState("");
  // Zurueck-Taste des Handys: Pruefkarte der Spracheingabe bzw. Mengenauswahl schliessen wie "Verwerfen"
  useBackClose(!!qtyOpen,()=>setQtyOpen(null));
  useBackClose(!!heard,()=>setHeard(null));
  const [showBasics,setShowBasics]=useState(false);
  const total=shopMain.length;
  const checkedCount=shopMain.filter(x=>x.checked).length+shopBasics.filter(x=>x.checked).length;
  // Eingetipptes landet sofort in der Liste; dazu geht die Mengenauswahl auf (ausser die Menge wurde schon mitgetippt)
  const addCustom=()=>{ if(customItem.trim()){ const id=addShopItem(customItem); setQtyOpen(id&&!splitQty(customItem).qty?{id,top:true}:null); setCustomItem(""); } };
  const panel=(item,framed)=><QtyPanel key={item.id} item={item} framed={framed} onSave={(text,cat)=>editShopItem(item.id,text,cat)} onClose={()=>setQtyOpen(null)} />;
  const topItem=qtyOpen&&qtyOpen.top?shopMain.find(x=>x.id===qtyOpen.id):null;
  const header=(label,count,open,toggle)=>(
    <button onClick={toggle} aria-expanded={open} style={{width:"100%",display:"flex",alignItems:"center",gap:"8px",padding:"10px 14px",minHeight:"44px",background:C.bg,border:"1px solid "+C.border,borderBottom:open?"none":"1px solid "+C.border,color:C.accent,fontSize:"12px",fontWeight:"700",letterSpacing:"0.5px",textTransform:"uppercase",cursor:"pointer",fontFamily:SF,textAlign:"left",borderRadius:"6px"}}>
      <span style={{flex:1}}>{label} ({count})</span><span style={{fontSize:"14px"}}>{open?"▴":"▾"}</span>
    </button>
  );
  const row=(item,gi,len,extra)=>{
    const open=!!qtyOpen&&!qtyOpen.top&&qtyOpen.id===item.id;
    return(
    <div key={item.id} style={{borderBottom:gi<len-1?"1px solid "+C.border:"none",background:C.white}}>
      <div style={{display:"flex",alignItems:"center",gap:"10px",padding:"6px 10px 6px 14px",minHeight:"48px"}}>
        <button onClick={()=>toggleShopItem(item.id)} aria-label={item.checked?"Haken entfernen":"Abhaken"} style={{width:"28px",height:"28px",border:"2px solid "+(item.checked?C.ok:C.border),background:item.checked?C.ok:"transparent",display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0,cursor:"pointer",borderRadius:"4px",padding:0}}>
          {item.checked&&<span style={{color:C.onAccent,fontSize:"15px",fontWeight:"800"}}>✓</span>}
        </button>
        <span onClick={()=>setQtyOpen(open?null:{id:item.id,top:false})} role="button" aria-expanded={open} title="Tippen für Menge und Name" style={{flex:1,fontSize:"14px",color:item.checked?C.muted:C.text,textDecoration:item.checked?"line-through "+C.err:"none",textDecorationThickness:"2px",cursor:"pointer",minWidth:0,padding:"8px 0"}}>{item.text}</span>
        {extra}
        <button onClick={()=>removeShopItem(item.id)} aria-label="Entfernen" style={iconBtn}>×</button>
      </div>
      {open&&panel(item,false)}
    </div>
    );
  };
  return(
          <div style={{padding:"12px",paddingBottom:"80px"}}>
            {/* EINGABE OBEN */}
            <div style={{background:C.white,border:"1px solid "+C.border,padding:"9px",display:"flex",gap:"8px",marginBottom:"10px"}}>
              <input value={customItem} onChange={e=>setCustomItem(e.target.value)} onKeyDown={e=>e.key==="Enter"&&addCustom()} placeholder="Produkt hinzufügen..." aria-label="Produkt hinzufügen" style={{...input,flex:1,width:"auto"}} />
              <button {...voice.bind} disabled={voice.phase==="busy"} aria-label="Sprechen: gedrückt halten oder antippen" title="Sprechen: gedrückt halten oder antippen" style={{...btn(voice.phase==="rec"?"primary":"dark"),...voice.noSelect,...iconSq,opacity:voice.phase==="busy"?0.5:1}}><Icon name="mic" /></button>
              <button onClick={addCustom} aria-label="Hinzufügen" style={{...btn("dark"),...iconSq}}><Icon name="plus" /></button>
            </div>
            {voice.phase!=="idle"?(
              <div role="status" style={{background:voice.phase==="rec"?C.abg:C.white,border:"1px solid "+(voice.phase==="rec"?C.abgBorder:C.border),borderRadius:"6px",padding:"10px 12px",marginBottom:"10px",fontSize:"14px",color:C.text,lineHeight:"1.5"}}>
                <div style={{display:"flex",alignItems:"center",gap:"10px"}}>
                  <div style={{flex:1}}>{voice.phase==="starting"?"Mikrofon geht an…":voice.phase==="rec"?<><b style={{color:C.err}}>●</b> Ich höre zu. Sag, was auf die Liste soll{voice.latched?", dann „Fertig“ tippen.":", dann loslassen."}</>:"Die KI schreibt die Liste…"}</div>
                  {voice.phase==="rec"&&voice.latched&&<button onClick={voice.finish} style={{...btn("primary"),minHeight:"44px",padding:"8px 16px"}}>Fertig</button>}
                </div>
                {voice.phase==="rec"&&<div style={{fontSize:"12px",color:C.muted,marginTop:"4px"}}>Die Aufnahme geht nur zur Erkennung an die KI und wird nicht gespeichert.</div>}
              </div>
            ):voice.hint?(
              <div role="status" style={{fontSize:"13px",color:C.err,background:C.errBg,border:"1px solid "+C.errBorder,borderRadius:"6px",padding:"9px 12px",marginBottom:"10px",lineHeight:"1.5"}}>{voice.hint}</div>
            ):null}
            {/* ZWISCHENSCHRITT: erkannte Posten prüfen, dann übernehmen */}
            {heard&&(
              <div role="group" aria-label="Erkannte Posten" style={{background:C.white,border:"1px solid "+C.accent,borderRadius:"8px",padding:"12px",marginBottom:"10px"}}>
                <div style={{fontSize:"12px",fontWeight:"700",letterSpacing:"1px",color:C.muted,textTransform:"uppercase",marginBottom:"8px"}}>Verstanden – prüfen und übernehmen</div>
                {heard.map((h,i)=>(
                  <div key={i} style={{display:"flex",alignItems:"center",gap:"10px",padding:"4px 0"}}>
                    <button onClick={()=>setHeardAt(i,{on:!h.on})} aria-label={h.on?"Nicht übernehmen":"Übernehmen"} aria-pressed={h.on} style={{width:"28px",height:"28px",border:"2px solid "+(h.on?C.accent:C.border),background:h.on?C.accent:"transparent",display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0,cursor:"pointer",borderRadius:"4px",padding:0}}>
                      {h.on&&<span style={{color:C.onAccent,fontSize:"15px",fontWeight:"800"}}>✓</span>}
                    </button>
                    <input value={h.text} onChange={e=>setHeardAt(i,{text:e.target.value})} aria-label={"Posten "+(i+1)} style={{...input,flex:1,width:"auto",opacity:h.on?1:0.5,textDecoration:h.on?"none":"line-through"}} />
                  </div>
                ))}
                <div style={{display:"flex",gap:"8px",marginTop:"10px"}}>
                  <button onClick={()=>setHeard(null)} style={{...btn("ghost"),flex:1}}>Verwerfen</button>
                  <button onClick={takeHeard} disabled={!heardOn.length} style={{...btn("primary"),flex:2,opacity:heardOn.length?1:0.5}}>{heardOn.length===1?"1 Posten übernehmen":heardOn.length+" Posten übernehmen"}</button>
                </div>
              </div>
            )}
            {topItem&&panel(topItem,true)}

            {total===0&&shopBasics.length===0?(
              <div style={{textAlign:"center",padding:"48px 24px",color:C.muted}}>
                <div style={{fontFamily:SER,fontSize:"22px",color:C.text,marginBottom:"10px"}}>Die Einkaufsliste ist leer.</div>
                <div style={{fontSize:"14px",marginBottom:"20px",lineHeight:"1.6"}}>Trag oben etwas ein (oder halte das Mikrofon gedrückt und sprich), erzeuge die Liste aus dem Vorgemerkten oder füge an einem Rezept „Auf die Einkaufsliste“ die Zutaten hinzu.</div>
                <button onClick={()=>setView("plan")} style={btn("dark")}>Zum Vorgemerkten</button>
              </div>
            ):(
              <div>
                {/* Fortschritt + Teilen */}
                <div style={{background:C.white,border:"1px solid "+C.border,padding:"10px 14px",marginBottom:"10px",display:"flex",alignItems:"center",gap:"12px"}}>
                  <div style={{flex:1}}>
                    <div style={{display:"flex",justifyContent:"space-between",marginBottom:"7px"}}>
                      <span style={{fontSize:"12px",color:C.muted,letterSpacing:"0.5px",textTransform:"uppercase"}}>Erledigt</span>
                      <span style={{fontSize:"13px",fontWeight:"700",color:C.ok}}>{total-unchecked} / {total}</span>
                    </div>
                    <div style={{background:C.border,height:"2px"}}>
                      <div style={{height:"100%",width:(total?(total-unchecked)/total*100:0)+"%",background:C.ok,transition:"width 0.4s"}} />
                    </div>
                  </div>
                  <button onClick={shareShopping} aria-label="Einkaufsliste teilen" style={{...btn("ghost"),color:C.accent,padding:"9px 12px",borderRadius:"6px"}}>Teilen</button>
                </div>

                {/* Abteilungen */}
                {shopGroups.map(group=>(
                  <div key={group.cat} style={{marginBottom:"10px"}}>
                    <div style={{fontSize:"12px",fontWeight:"700",color:C.accent,letterSpacing:"0.5px",textTransform:"uppercase",padding:"8px 14px",background:C.bg,border:"1px solid "+C.border,borderBottom:"none"}}>{group.cat}</div>
                    <div style={{background:C.white,border:"1px solid "+C.border}}>
                      {group.items.map((item,gi)=>row(item,gi,group.items.length,null))}
                    </div>
                  </div>
                ))}

                {/* VORRAT PRUEFEN (Grundvorrat) */}
                {shopBasics.length>0&&(
                  <div style={{marginBottom:"10px"}}>
                    {header("Vorrat prüfen",shopBasics.length,showBasics,()=>setShowBasics(v=>!v))}
                    {showBasics&&(
                      <div style={{background:C.white,border:"1px solid "+C.border}}>
                        <div style={{padding:"8px 14px",fontSize:"13px",color:C.muted,lineHeight:"1.5",borderBottom:"1px solid "+C.border}}>Grundvorrat ({BASIC_LABEL}) zählt nicht im Fortschritt. Fehlt etwas, holt „Kaufen“ es in die Liste.</div>
                        {shopBasics.map((item,gi)=>row(item,gi,shopBasics.length,(
                          <button onClick={()=>forceBuy(item.id)} style={{...btn("ghost"),color:C.accent,padding:"6px 10px",minHeight:"36px",borderRadius:"6px"}}>Kaufen</button>
                        )))}
                      </div>
                    )}
                  </div>
                )}
                {!hbLink&&<div style={{fontSize:"13px",color:C.subtle,margin:"4px 2px 10px",lineHeight:"1.5"}}>Abgehakte Posten gelten als gekauft und kommen in den Vorrat (Reiter „Vorrat“).</div>}
                <button onClick={clearShopping} style={{...btn("danger"),width:"100%",marginTop:"6px",borderRadius:"6px"}}>Einkaufsliste komplett löschen</button>
                {checkedCount>0&&<button onClick={clearCheckedShopping} style={{...btn("danger"),width:"100%",marginTop:"8px",borderRadius:"6px"}}>Nur abgehakte Posten löschen ({checkedCount})</button>}
              </div>
            )}
          </div>
  );
}
