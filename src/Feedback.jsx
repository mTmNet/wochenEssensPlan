// FEEDBACK - gelber Knopf im Kopf der App und der Dialog dazu. Gleiche Datei in Haushaltsbuch, Kochbuch und Kostenteiler.
// Tippen oder einsprechen (Mikrofon wie bei der übrigen Spracheingabe, die Aufnahme wird nur in Text umgewandelt und nicht
// gespeichert). Beim Senden ordnet die KI den Text ein (Art, Bereich, Kurzfassung); klappt das nicht, geht er unsortiert raus.
// Gespeichert wird über /api/feedback, ohne Namen, Code und Nutzer-ID.
// ask({system, messages}) -> Antworttext der KI (Anbindung der jeweiligen App an /api/gemini)
import { useEffect, useRef, useState } from "react";
import { useHoldToTalk } from "./voice.js";
import { FEEDBACK_MAX, buildFeedbackVoicePrompt, buildFeedbackSortPrompt, feedbackSortMessage, spokenFeedback, sortedFeedback, appendSpoken } from "./logic/feedback.js";

const SF = "system-ui,-apple-system,Helvetica Neue,Arial,sans-serif";
const V = (n) => "var(--c-" + n + ")";
// Gelb mit dunkler Schrift, in beiden Designs und bei jeder Akzentfarbe gleich: Der Knopf soll auffallen
const YELLOW = "#FFD21F", ON_YELLOW = "#1A1A1A";

const Bubble = ({size=18}) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{display:"block",flexShrink:0}}><path d="M4 5h16v11H10l-4.5 4v-4H4z"/></svg>;
const Mic = ({size=22}) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{display:"block",flexShrink:0}}><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/></svg>;

const withTimeout = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error("Zeit abgelaufen")), ms))]);

export function FeedbackButton({onClick}){
  return <button onClick={onClick} aria-label="Feedback geben" title="Feedback geben" data-feedback-knopf style={{display:"inline-flex",alignItems:"center",gap:"clamp(4px,1.4vw,6px)",minHeight:"40px",padding:"0 clamp(8px,2.8vw,12px)",background:YELLOW,color:ON_YELLOW,border:"1px solid rgba(0,0,0,0.25)",borderRadius:"6px",fontFamily:SF,fontSize:"clamp(12px,3.6vw,14px)",fontWeight:"700",cursor:"pointer",flexShrink:0,boxShadow:"0 1px 3px rgba(0,0,0,0.25)"}}><Bubble />Feedback</button>;
}

export function FeedbackDialog({app,bereiche,ort,ask,onClose}){
  const [text,setText]=useState("");
  const [spoke,setSpoke]=useState(false);
  const [state,setState]=useState("edit");   // edit | sending | done
  const [err,setErr]=useState("");
  const area=useRef(null);
  useEffect(()=>{ try{ area.current&&area.current.focus(); }catch(e){} },[]);
  useEffect(()=>{ const h=(e)=>{ if(e.key==="Escape") onClose(); }; window.addEventListener("keydown",h); return ()=>window.removeEventListener("keydown",h); },[onClose]);

  const voice=useHoldToTalk({onAudio:async(audio)=>{
    let said="";
    try{
      said=spokenFeedback(await ask({system:buildFeedbackVoicePrompt(),messages:[{role:"user",content:[
        {type:"audio",source:{type:"base64",media_type:audio.mimeType||"audio/webm",data:audio.base64}},
        {type:"text",text:"Schreibe auf, was in dieser Aufnahme gesagt wird. Antworte ausschließlich mit dem JSON-Objekt."},
      ]}]}));
    }catch(e){ throw new Error("Die Aufnahme konnte gerade nicht in Text umgewandelt werden. Bitte noch einmal sprechen oder tippen."); }
    if(!said) throw new Error("Nichts verstanden. Bitte noch einmal sprechen oder tippen.");
    setSpoke(true);
    setText(t=>appendSpoken(t,said));
  }});

  const send=async()=>{
    const t=text.trim();
    if(t.length<3){ setErr("Bitte schreib oder sprich kurz, worum es geht."); return; }
    setErr(""); setState("sending");
    let sorted=null;
    try{ sorted=sortedFeedback(await withTimeout(ask({system:buildFeedbackSortPrompt(app,bereiche,ort),messages:[{role:"user",content:feedbackSortMessage(t)}]}),20000)); }
    catch(e){ sorted=null; }   // ohne Einordnung senden: lieber unsortiert als gar nicht
    try{
      const r=await fetch("/api/feedback",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({text:t,weg:spoke?"sprache":"text",ort:ort||"",...(sorted||{})})});
      if(!r.ok){ let msg=""; try{ msg=String((await r.json()).error||""); }catch(e){} throw new Error(msg||"Das Feedback konnte nicht gesendet werden. Bitte später noch einmal versuchen."); }
      setState("done");
    }catch(e){
      setErr(e&&e.message&&!/fetch|network|load/i.test(e.message)?e.message:"Keine Verbindung. Bitte später noch einmal versuchen.");
      setState("edit");
    }
  };

  const rec=voice.phase==="rec", busy=voice.phase==="busy"||voice.phase==="starting", sending=state==="sending";
  const btn={minHeight:"48px",padding:"10px 14px",borderRadius:"6px",fontFamily:SF,fontSize:"14px",fontWeight:"700",cursor:"pointer",border:"none"};
  return(
    <div onClick={sending?undefined:onClose} role="dialog" aria-modal="true" aria-label="Feedback" style={{position:"fixed",inset:0,zIndex:9998,background:"rgba(0,0,0,0.65)",display:"flex",alignItems:"center",justifyContent:"center",padding:"16px"}}>
      <div onClick={e=>e.stopPropagation()} style={{width:"100%",maxWidth:"440px",maxHeight:"92vh",overflowY:"auto",background:V("white"),border:"1px solid "+V("border"),borderTop:"6px solid "+YELLOW,borderRadius:"8px",padding:"18px",fontFamily:SF,boxSizing:"border-box",color:V("text")}}>
        {state==="done"?(
          <div>
            <div style={{fontSize:"20px",fontWeight:"700",marginBottom:"8px"}}>Danke!</div>
            <div style={{fontSize:"15px",lineHeight:1.5,color:V("muted"),marginBottom:"16px"}}>Dein Feedback ist angekommen. Wir lesen alles und bauen die App damit weiter.</div>
            <button onClick={onClose} style={{...btn,width:"100%",background:V("accent"),color:V("on-accent")}}>Schließen</button>
          </div>
        ):(
          <div>
            <div style={{fontSize:"20px",fontWeight:"700",marginBottom:"4px"}}>Feedback</div>
            <div style={{fontSize:"14px",lineHeight:1.45,color:V("muted"),marginBottom:"12px"}}>Was passt nicht, was fehlt dir, was gefällt dir? Schreib es auf oder sprich es ein.</div>
            <textarea ref={area} value={text} onChange={e=>{ setText(e.target.value.slice(0,FEEDBACK_MAX)); setErr(""); }} disabled={sending} rows={6} aria-label="Dein Feedback" placeholder="Zum Beispiel: Beim Speichern passiert nichts …" style={{width:"100%",boxSizing:"border-box",minHeight:"130px",padding:"10px",background:V("field"),color:V("text"),border:"1px solid "+V("border"),borderRadius:"6px",fontFamily:SF,fontSize:"16px",lineHeight:1.4,resize:"vertical"}} />
            <div style={{display:"flex",alignItems:"center",gap:"10px",margin:"10px 0 4px"}}>
              <button {...voice.bind} disabled={busy||sending} aria-label="Feedback einsprechen: gedrückt halten oder antippen" title="Einsprechen: gedrückt halten oder antippen" style={{...btn,...voice.noSelect,minWidth:"56px",display:"inline-flex",alignItems:"center",justifyContent:"center",background:rec?V("accent"):V("strong"),color:rec?V("on-accent"):V("on-strong"),opacity:busy||sending?0.5:1}}><Mic /></button>
              {rec&&voice.latched
                ? <button onClick={voice.finish} style={{...btn,background:V("accent"),color:V("on-accent")}}>Fertig</button>
                : <div aria-live="polite" style={{flex:1,fontSize:"13px",lineHeight:1.35,color:V("muted")}}>{rec?"Aufnahme läuft … loslassen, wenn du fertig bist.":voice.phase==="busy"?"Wird in Text umgewandelt …":voice.phase==="starting"?"Mikrofon wird geöffnet …":"Einsprechen: Mikrofon gedrückt halten oder antippen."}</div>}
            </div>
            {(voice.hint||err)&&<div role="alert" style={{fontSize:"13px",lineHeight:1.4,color:V("err"),margin:"6px 0"}}>{err||voice.hint}</div>}
            <div style={{fontSize:"12px",lineHeight:1.45,color:V("muted"),margin:"10px 0 14px"}}>Dein Feedback wird ohne Namen und ohne euren Code gespeichert. Eine KI wandelt Gesprochenes in Text um und sortiert das Feedback; die Aufnahme selbst wird nicht gespeichert. Bitte keine persönlichen Daten hineinschreiben.</div>
            <div style={{display:"flex",gap:"8px"}}>
              <button onClick={onClose} disabled={sending} style={{...btn,flex:1,background:"none",border:"1px solid "+V("border"),color:V("text")}}>Abbrechen</button>
              <button onClick={send} disabled={sending||rec||busy} style={{...btn,flex:2,background:YELLOW,color:ON_YELLOW,opacity:sending||rec||busy?0.6:1}}>{sending?"Wird gesendet …":"Senden"}</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
