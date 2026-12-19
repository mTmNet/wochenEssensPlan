import { useEffect, useRef } from "react";

// ZURUECK-TASTE: gemeinsame Liste aller offenen Ebenen (Dialoge, Menues, Eingaben mit "Abbrechen").
// Jede Ebene meldet sich beim Oeffnen an; "Zurueck" schliesst die zuletzt geoeffnete. Die App (src/App.jsx)
// haengt den Browser-Verlauf daran.
const handlers=[];
const subs=new Set();
const notify=()=>subs.forEach(f=>f(handlers.length));

export function pushBack(fn){
  handlers.push(fn); notify();
  return ()=>{ const i=handlers.lastIndexOf(fn); if(i>=0){ handlers.splice(i,1); notify(); } };
}
// Oberste Ebene schliessen; true, wenn etwas geschlossen wurde
export function runBack(){
  for(let i=handlers.length-1;i>=0;i--){ if(handlers[i]()) return true; }
  return false;
}
export function onBackCount(fn){ subs.add(fn); return ()=>subs.delete(fn); }

// In einer Ansicht: solange "open" gilt, schliesst die Zurueck-Taste diese Ebene ueber "close"
export function useBackClose(open,close){
  const ref=useRef(close); ref.current=close;
  useEffect(()=>{ if(!open) return; return pushBack(()=>{ ref.current(); return true; }); },[!!open]);
}
