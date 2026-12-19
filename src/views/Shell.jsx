import { useEffect, useRef, useState } from "react";
import { C, SF, column } from "../theme.js";
import { APP_VERSION, APP_NAME } from "../data.js";
import PrivacyModal from "./Privacy.jsx";
import Hilfe from "./Hilfe.jsx";
import { getThemeMode, setThemeMode, ACCENTS, getAccent, setAccent } from "../themeMode.js";
import Toast from "../components/Toast.jsx";
import { FeedbackButton, FeedbackDialog } from "../Feedback.jsx";
import { callAI } from "../ai.js";
import { useBackClose } from "../back.js";

// FEEDBACK: Namen der Ansichten, damit die KI das Feedback dem richtigen Teil der App zuordnet
const FEEDBACK_ORT = {heute:"Heute",vorrat:"Vorrat",recipes:"Rezepte",shopping:"Einkauf",plan:"Plan"};
const FEEDBACK_BEREICHE = ["Heute","Vorrat","Rezepte","Einkauf","Plan","Rezept importieren","Kochmodus","Spracheingabe","Verknüpfung mit dem Haushaltsbuch","Einstieg und Code","Menü","Aussehen"];

// SCHRIFTZUG IM KOPF: mittig und so gross, dass er die Breite zwischen den Seitenraendern fuellt (hoechstens 64 px,
// damit er auf breiten Bildschirmen nicht riesig wird). Gemessen wird nach dem Laden der Schrift und bei jeder Breitenaenderung.
function FitLogo({text,style}){
  const box=useRef(null), txt=useRef(null);
  useEffect(()=>{
    const fit=()=>{
      const b=box.current, t=txt.current; if(!b||!t) return;
      t.style.fontSize="40px";
      const w=t.getBoundingClientRect().width, W=b.getBoundingClientRect().width;
      if(w>0&&W>0) t.style.fontSize=Math.min(64,Math.floor(40*W/w*10)/10)+"px";
    };
    fit();
    const ro=typeof ResizeObserver!=="undefined"?new ResizeObserver(fit):null; if(ro&&box.current) ro.observe(box.current);
    if(document.fonts&&document.fonts.ready) document.fonts.ready.then(fit).catch(()=>{});
    return ()=>{ if(ro) ro.disconnect(); };
  },[text]);
  return <div ref={box} data-schriftzug style={{textAlign:"center",overflow:"hidden"}}><span ref={txt} style={{display:"inline-block",...style}}>{text}</span></div>;
}

// RAHMEN der Hauptansicht: Kopf (Titel, Name, Code, Menue), Sync-Leiste, Tabs; Inhalt auf dem Desktop zentriert (max. 920 px)
export default function Shell({state,api,children}){
  const {toast,userName,code,codeCopied,fontZoom,syncOk,syncErr,view,unchecked,picks}=state;
  const {copyCode,zoom,leavePlan,deletePlan,downloadPDF,setView,registerBackHandler}=api;
  const openPicks=(picks||[]).length;
  const [menuOpen,setMenuOpen]=useState(false);
  const [themeMode,setThemeModeState]=useState(getThemeMode);   // Design: system | light | dark
  const pickTheme=(m)=>{ setThemeMode(m); setThemeModeState(m); };
  const [accent,setAccentState]=useState(getAccent);   // Akzentfarbe: petrol | blau | pflaume | olive | graphit
  const pickAccent=(a)=>{ setAccent(a); setAccentState(a); };
  const [infoOpen,setInfoOpen]=useState(false);   // Datenschutz & deine Daten
  const [helpOpen,setHelpOpen]=useState(false);   // Hilfe & Fragen
  const [feedbackOpen,setFeedbackOpen]=useState(false);   // Dialog "Feedback" (gelber Knopf im Kopf)
  const menuRef=useRef(null);
  // Zurueck-Taste und Tipp daneben schliessen das Menue
  useBackClose(feedbackOpen,()=>setFeedbackOpen(false));   // Zurueck-Taste schliesst das Feedback wie "Abbrechen"
  useEffect(()=>{ if(!menuOpen) return; return registerBackHandler(()=>{ setMenuOpen(false); return true; }); },[menuOpen]);
  useEffect(()=>{
    if(!menuOpen) return;
    const h=(e)=>{ if(menuRef.current&&!menuRef.current.contains(e.target)) setMenuOpen(false); };
    document.addEventListener("mousedown",h); return()=>document.removeEventListener("mousedown",h);
  },[menuOpen]);
  const rowBtn={display:"flex",alignItems:"center",gap:"10px",width:"100%",minHeight:"44px",padding:"10px 14px",background:"none",border:"none",borderBottom:"1px solid "+C.border,color:C.text,fontSize:"13px",textAlign:"left",cursor:"pointer",fontFamily:SF};
  const zoomBtn={minWidth:"40px",minHeight:"36px",background:C.bg,border:"1px solid "+C.border,borderRadius:"6px",color:C.text,fontWeight:"700",cursor:"pointer",fontFamily:SF,fontSize:"13px"};
  return(
      <div style={{minHeight:"100vh",background:C.bg,fontFamily:SF}}>
        <Toast text={toast} />
        {/* HEADER */}
        <div style={{background:C.head,borderBottom:"1px solid "+C.border}}>
          <div style={{...column,position:"relative",padding:"8px 16px 8px",display:"flex",flexWrap:"wrap",alignItems:"center",gap:"6px 10px"}}>
            {/* Schriftzug mittig ueber die ganze Breite in eigener Zeile (der Name mit .de ist lang), darunter Name, Code und Menue */}
            <div style={{flex:"1 1 100%",minWidth:0}}>
              <FitLogo text={APP_NAME} style={{color:C.logo,fontSize:"clamp(24px,11.3vw,42px)",fontWeight:"700",fontFamily:"'Dancing Script',cursive",lineHeight:1.1,whiteSpace:"nowrap",WebkitTextStroke:"0.7px "+C.logoLine,paintOrder:"stroke fill"}} />
            </div>
            <div style={{flex:"1 1 0",minWidth:0,color:C.headMuted,fontSize:"13px",lineHeight:1.2,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{userName}</div>
            <FeedbackButton onClick={()=>{setMenuOpen(false);setFeedbackOpen(true);}} />
            <button onClick={copyCode} aria-label="Plan-Code kopieren" title="Plan-Code kopieren" style={{display:"inline-flex",alignItems:"center",gap:"6px",background:C.abg,border:"1px solid "+C.abgBorder,borderRadius:"6px",padding:"0 8px",minHeight:"40px",cursor:"pointer",fontFamily:SF,color:C.accent,fontSize:"12px",fontWeight:"700",letterSpacing:"0.5px",flexShrink:0}}>
              <span>{code}</span>
              {codeCopied
                ? <span aria-live="polite" style={{fontSize:"14px",lineHeight:1}}>✓</span>
                : <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/></svg>}
            </button>
            {/* MENUE */}
            <div ref={menuRef} style={{position:"relative",flexShrink:0}}>
              <button onClick={()=>setMenuOpen(o=>!o)} aria-label="Menü" aria-expanded={menuOpen} title="Menü" style={{minWidth:"40px",minHeight:"40px",background:C.headBtn,border:"1px solid "+C.headBtnBorder,borderRadius:"6px",color:C.headBtnText,fontSize:"22px",lineHeight:1,cursor:"pointer",fontFamily:SF}}>⋯</button>
              {menuOpen&&(
                <div role="menu" style={{position:"absolute",right:0,top:"calc(100% + 6px)",zIndex:1000,width:"260px",background:C.white,border:"1px solid "+C.border,boxShadow:"0 10px 30px rgba(0,0,0,0.5)"}}>
                  <div style={{...rowBtn,cursor:"default"}}>
                    <span style={{flex:1}}>Schrift</span>
                    <button onClick={()=>zoom(-0.1)} title="Schrift kleiner" aria-label="Schrift kleiner" disabled={fontZoom<=0.8} style={{...zoomBtn,opacity:fontZoom<=0.8?0.4:1,borderRadius:"6px"}}>A−</button>
                    <span style={{fontSize:"13px",color:C.muted,minWidth:"34px",textAlign:"center"}}>{Math.round(fontZoom*100)} %</span>
                    <button onClick={()=>zoom(0.1)} title="Schrift größer" aria-label="Schrift größer" disabled={fontZoom>=1.4} style={{...zoomBtn,opacity:fontZoom>=1.4?0.4:1,borderRadius:"6px"}}>A+</button>
                  </div>
                  <div style={{...rowBtn,cursor:"default",flexDirection:"column",alignItems:"stretch",gap:"6px"}}>
                    <span>Design</span>
                    <div role="group" aria-label="Design" style={{display:"flex",gap:"4px"}}>
                      {[["system","System"],["light","Hell"],["dark","Dunkel"]].map(([id,lab])=>(
                        <button key={id} onClick={()=>pickTheme(id)} aria-pressed={themeMode===id} style={{flex:1,minHeight:"36px",background:themeMode===id?C.abg:C.bg,border:"1px solid "+(themeMode===id?C.accent:C.border),color:themeMode===id?C.accent:C.text,fontWeight:themeMode===id?"700":"400",cursor:"pointer",fontFamily:SF,fontSize:"13px",borderRadius:"6px"}}>{lab}</button>
                      ))}
                    </div>
                  </div>
                  <div style={{...rowBtn,cursor:"default",flexDirection:"column",alignItems:"stretch",gap:"6px"}}>
                    <span>Farbe <span style={{color:C.muted}}>· {(ACCENTS.find(a=>a[0]===accent)||ACCENTS[0])[1]}</span></span>
                    <div role="group" aria-label="Farbe" style={{display:"flex",gap:"6px"}}>
                      {ACCENTS.map(([id,lab,hell,dunkel])=>(
                        <button key={id} onClick={()=>pickAccent(id)} aria-pressed={accent===id} aria-label={lab} title={lab} style={{flex:1,minHeight:"36px",background:document.documentElement.getAttribute("data-theme")==="dark"?dunkel:hell,border:"2px solid "+(accent===id?C.text:"transparent"),boxShadow:accent===id?"inset 0 0 0 2px "+C.white:"none",cursor:"pointer",borderRadius:"6px",padding:0}} />
                      ))}
                    </div>
                  </div>
                  <button role="menuitem" onClick={()=>{setMenuOpen(false);setView("plan");}} style={rowBtn}>Plan · Vorgemerkt{openPicks?" ("+openPicks+")":""}</button>
                  <button role="menuitem" onClick={()=>{setMenuOpen(false);setHelpOpen(true);}} style={rowBtn}>Hilfe & Fragen</button>
                  <button role="menuitem" onClick={()=>{setMenuOpen(false);setInfoOpen(true);}} style={rowBtn}>Datenschutz & Daten</button>
                  <button role="menuitem" onClick={()=>{setMenuOpen(false);leavePlan();}} style={{...rowBtn,color:C.err}}>Plan verlassen</button>
                  <div style={{padding:"8px 14px",fontSize:"13px",color:C.subtle}}>Version {APP_VERSION}</div>
                </div>
              )}
            </div>
          </div>
        </div>

        {helpOpen&&<Hilfe onClose={()=>setHelpOpen(false)} />}
        {feedbackOpen&&<FeedbackDialog app="Kochbuch" bereiche={FEEDBACK_BEREICHE} ort={FEEDBACK_ORT[view]||""} ask={({system,messages})=>callAI({mode:"extract",system,messages,code})} onClose={()=>setFeedbackOpen(false)} />}
        {infoOpen&&<PrivacyModal onClose={()=>setInfoOpen(false)} onExport={downloadPDF} onDelete={deletePlan} hasRecipes={Object.keys(state.recipes||{}).length>0} />}
        {/* SYNC - nur bei einem Fehler sichtbar: rot mit Text (im Normalfall laeuft der Abgleich alle 10 s still im Hintergrund) */}
        {!syncOk&&(
        <div style={{background:C.errBg,borderBottom:"1px solid "+C.errBorder}}>
          <div style={{...column,padding:"4px 16px",display:"flex",alignItems:"center",gap:"6px"}}>
            <div style={{width:"6px",height:"6px",borderRadius:"50%",background:C.err,flexShrink:0}} />
            <span style={{fontSize:"13px",color:C.err}}>{syncErr||"Verbindungsfehler"}</span>
          </div>
        </div>
        )}

        {/* TABS */}
        <div style={{background:C.white,borderBottom:"1px solid "+C.border}}>
          <div style={{...column,display:"flex",padding:"0 6px",overflowX:"auto"}}>
            {[{id:"heute",label:"Heute"},{id:"vorrat",label:"Vorrat"},{id:"recipes",label:"Rezepte"},{id:"shopping",label:"Einkauf"+(unchecked>0?" ("+unchecked+")":"")},...(openPicks||view==="plan"?[{id:"plan",label:"Plan"+(openPicks?" ("+openPicks+")":"")}]:[])].map(t=>(
              <button key={t.id} onClick={()=>setView(t.id)} aria-current={view===t.id?"page":undefined} style={{flex:"1 0 auto",padding:"12px 9px",minHeight:"44px",border:"none",borderBottom:view===t.id?"2px solid "+C.accent:"2px solid transparent",color:view===t.id?C.accent:C.muted,fontWeight:view===t.id?"700":"400",fontSize:"13px",letterSpacing:"0.3px",whiteSpace:"nowrap",background:"none",cursor:"pointer",fontFamily:SF,borderRadius:"6px 6px 0 0"}}>
                {t.label}
              </button>
            ))}
          </div>
        </div>

        <div style={column}>{children}</div>
      </div>
  );
}
