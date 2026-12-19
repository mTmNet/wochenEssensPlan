// KI-AUFRUFE ueber die eigene Server-Function (der Schluessel bleibt auf dem Server).
// mode "extract" = Rezept abschreiben (kaum Kreativitaet), "suggest" = bekanntes Gericht vorschlagen.
import { CATS, CUISINE_LIST } from "./data.js";
import { auth } from "./fb.js";

// Für den Tageszähler des Kostendeckels auf dem Server (api/_limit.js) geht der Anmelde-Nachweis mit (dann zählt die Nutzer-ID);
// code = Plan-Code, zählt nur, wenn kein gültiger Nachweis da ist
export const callAI = async ({mode, system, messages, code}) => {
  const token = auth.enabled ? await auth.token() : "";
  const r = await fetch("/api/gemini", {
    method:"POST", headers:{"Content-Type":"application/json", ...(token?{Authorization:"Bearer "+token}:{})},
    body:JSON.stringify({mode:mode==="suggest"?"suggest":"extract", system, messages, code:code||undefined}),
  });
  if(!r.ok) {
    const errText = await r.text();
    throw new Error("KI Fehler "+r.status+": "+errText.slice(0,300));
  }
  const d = await r.json();
  if(d.error) throw new Error(d.error);
  return d.text||"";
};

// REZEPTBILD erzeugen lassen: Name und Zutaten gehen an die Server-Function, zurück kommt ein Bild als Datei (Blob).
// Eigene, engere Tagesgrenzen auf dem Server (api/_limit.js, scope "bild").
export const callAIImage = async ({name, ingredients, code}) => {
  const token = auth.enabled ? await auth.token() : "";
  const r = await fetch("/api/gemini", {
    method:"POST", headers:{"Content-Type":"application/json", ...(token?{Authorization:"Bearer "+token}:{})},
    body:JSON.stringify({mode:"image", name, ingredients, code:code||undefined}),
  });
  let d=null; try{ d=await r.json(); }catch(e){}
  if(!r.ok) throw new Error((d&&d.error)||("KI Fehler "+r.status));
  if(!d||!d.image||!d.image.data) throw new Error("Die KI hat kein Bild geliefert. Bitte erneut versuchen.");
  const bin=atob(d.image.data), bytes=new Uint8Array(bin.length);
  for(let i=0;i<bin.length;i++) bytes[i]=bin.charCodeAt(i);
  return new Blob([bytes],{type:d.image.mimeType||"image/png"});
};

// Erster JSON-Block ({...} oder [...]) aus einer Antwort; wirft, wenn keiner da ist
export const parseJsonBlock = (raw, kind) => {
  const s=String(raw||"");
  const m = kind==="array" ? s.match(/\[[\s\S]*\]/) : s.match(/\{[\s\S]*\}/);
  if(!m) throw new Error("Kein JSON in Antwort: "+s.slice(0,200));
  return JSON.parse(m[0]);
};

const CAT_HELP = "Für category wähle genau eine aus: "+CATS.join(", ")+". "+
  "Für cuisine wähle aus: "+CUISINE_LIST.join(", ")+".";

// EXTRAKTION (Text oder Foto einer Rezeptseite): woertliche Uebernahme, ergaenzte Schritte werden gekennzeichnet
export const buildExtractPrompt = () =>
  "Du bist ein Kochassistent und schreibst ein Rezept aus einer Vorlage ab. Übernimm Rezeptname, Zutaten (mit Mengen) und Schritte WÖRTLICH aus der Vorlage; "+
  "nur offensichtliche Tippfehler korrigieren und Mengen einheitlich schreiben (Menge zuerst, z. B. \"200 g Reis\"). Füge keine Zutaten hinzu und lasse keine weg. "+
  "Fehlt in der Vorlage die Kochanleitung, darfst du eine sinnvolle Anleitung aus den Zutaten ableiten; dann setze \"stepsGenerated\": true, sonst \"stepsGenerated\": false. "+
  "Schreibe zusätzlich eine kurze Beschreibung (2–4 Sätze) komplett in eigenen Worten: Worum geht es, Herkunft oder Geschichte aus der Vorlage, was macht das Gericht besonders. Übernimm dafür keine Sätze wörtlich und ergänze nichts, was nicht in der Vorlage steht. "+
  "Antworte NUR mit JSON ohne Markdown-Formatierung: {\"name\":\"Rezeptname\",\"ingredients\":[\"200 g Reis\"],\"steps\":[\"Schritt 1\"],\"stepsGenerated\":false,\"description\":\"Kurze Beschreibung\",\"category\":\"Hauptgericht\",\"cuisine\":\"Italienisch\",\"servings\":4,\"minutes\":35,\"origin\":\"Region oder Land\"}. "+
  "servings = Portionen laut Vorlage (sonst 4), minutes = Gesamtzeit in Minuten laut Vorlage (sonst null), origin = Herkunft/Region, falls in der Vorlage genannt (sonst leer). "+CAT_HELP;

// VORSCHLAG: ein bekanntes, etabliertes Gericht, keine neuen Kombinationen, keine Fantasienamen
export const buildSuggestPrompt = () =>
  "Du bist ein Kochassistent für eine Familie. Nenne EIN bekanntes, etabliertes Gericht der klassischen oder modernen Küche, das es so in Kochbüchern gibt und das zur Anfrage passt. "+
  "Keine neuen Kombinationen, keine Fantasienamen, keine Bindestrich-Ketten. Gib den gebräuchlichen Namen, die Herkunft (Region oder Küche) und ein typisches Rezept mit Mengen für 4 Portionen an. "+
  "Zutaten immer mit Menge zuerst, z. B. \"2 Paprika\", \"200 g Reis\". Schreibe eine kurze Beschreibung (2–3 Sätze) und eine klare Schritt-für-Schritt-Anleitung. "+
  "Antworte NUR mit JSON ohne Markdown-Formatierung: {\"name\":\"Gebräuchlicher Name\",\"bekanntAls\":\"Gebräuchlicher Name oder Alternativname\",\"origin\":\"Region oder Küche\",\"servings\":4,\"minutes\":35,"+
  "\"ingredients\":[\"200 g Reis\"],\"steps\":[\"Schritt 1\"],\"description\":\"Kurze Beschreibung\",\"cuisine\":\"Italienisch\",\"category\":\"Hauptgericht\",\"genutzt\":[\"Paprika\"],\"fehlt\":[\"Sahne\"]}. "+CAT_HELP;

// SPEISEKAMMER-FOTO: erkennbare Lebensmittel auflisten, keine Mengen, keine Vermutungen
export const buildPantryPrompt = (groups) =>
  "Du siehst ein Foto einer Speisekammer, eines Kühlschranks, Regals oder Einkaufs. Liste ALLE klar erkennbaren Lebensmittel auf, jedes genau einmal, mit kurzem deutschen Namen (z. B. \"Spaghetti\", \"Kokosmilch\", \"Tomaten\"). "+
  "Keine Mengen, keine Marken, nichts raten: nur, was wirklich zu sehen ist. Keine Reinigungs- oder Drogerieartikel. "+
  "Ordne jedes Lebensmittel einer Gruppe zu, genau eine aus: "+groups.join(", ")+". "+
  "Antworte NUR mit JSON ohne Markdown: {\"items\":[{\"name\":\"Spaghetti\",\"gruppe\":\"Trockenwaren\"}]}";

// NAMEN ZUORDNEN: Kassenbon-Bezeichnungen auf die Zutatennamen der Rezepte (Vokabular) abbilden; nur Unklares kommt hier an
export const buildAliasPrompt = (vocabNames) =>
  "Du ordnest Bezeichnungen von Kassenbons und Einkaufslisten den Zutatennamen eines Kochbuchs zu. "+
  "VOKABULAR (bevorzugte Namen): "+(vocabNames||[]).join(", ")+". "+
  "Regeln: 1. Ist das Produkt eine Zutat aus dem Vokabular, nimm GENAU diesen Namen (gleiche Schreibweise). "+
  "2. Sonst einen kurzen, gebräuchlichen deutschen Namen (1 bis 2 Wörter, Mehrzahl wie in Rezepten üblich), ohne Marke, Menge, Größe, Bio, Sorte oder Fettstufe (\"Bio Strauchtomaten 500g\" -> \"Tomaten\", \"Vollmilch 3,5%\" -> \"Milch\"). "+
  "3. Kein Lebensmittel (Reinigung, Drogerie, Tierbedarf, Pfand): null. "+
  "Antworte NUR mit JSON ohne Markdown: {\"zuordnung\":[{\"roh\":\"Bezeichnung wie angefragt\",\"name\":\"Tomaten\"},{\"roh\":\"Spülmittel\",\"name\":null}]}";

// SORTE UND GRUNDZUTAT: Kassenbon-Bezeichnungen so genau wie sinnvoll benennen ("Cocktailtomaten", "Parmesan") und der Grundzutat
// der Rezepte zuordnen ("Tomaten", "Käse"); bei Unklarem bis zu drei Vorschlaege zum Antippen. Ersetzt buildAliasPrompt.
export const buildSortPrompt = (vocabNames) =>
  "Du benennst Bezeichnungen von Kassenbons und Einkaufslisten für den Vorrat eines Kochbuchs, so genau wie für das Kochen sinnvoll. "+
  "VOKABULAR (Zutatennamen aus den Rezepten): "+(vocabNames||[]).join(", ")+". "+
  "Für jede Bezeichnung: name = die Sorte, kurz und gebräuchlich (1 bis 3 Wörter, Mehrzahl wie in Rezepten üblich), ohne Marke, Menge, Größe, Bio, Packung oder Fettstufe. "+
  "Die Sorte bleibt, wenn sie beim Kochen einen Unterschied macht: \"Bio Cherrytomaten 250g\" -> \"Cocktailtomaten\", \"Fleischtomaten\", \"Parmesan\", \"Bergkäse\", \"Schalotten\", \"Rote Zwiebeln\", \"Lauchzwiebeln\", \"Weiße Schokolade\". "+
  "Steht die Sorte im Vokabular, nimm genau diese Schreibweise. Ist es nur das Grundprodukt (\"Speisezwiebeln 2kg\", \"Vollmilch 3,5%\"), nimm den einfachen Namen (\"Zwiebeln\", \"Milch\"). "+
  "grund = die allgemeine Zutat, die ein Rezept dafür verlangen würde, möglichst aus dem Vokabular (Cocktailtomaten -> Tomaten, Parmesan -> Käse, Schalotten -> Zwiebeln, Rote Zwiebeln -> Zwiebeln, Lauchzwiebeln -> Frühlingszwiebeln); ist name schon allgemein, ist grund gleich name. "+
  "Ist die Bezeichnung abgekürzt oder mehrdeutig und du bist dir nicht sicher, nimm deinen besten Vorschlag als name und gib in frage 2 oder 3 mögliche Sorten an (z. B. \"KAESE GER.\" -> frage [\"Parmesan\",\"Emmentaler\",\"Gouda\"]); sonst lass frage weg. "+
  "Kein Lebensmittel (Reinigung, Drogerie, Tierbedarf, Pfand, Tüten): name null. "+
  "Antworte NUR mit JSON ohne Markdown: {\"zuordnung\":[{\"roh\":\"Bezeichnung wie angefragt\",\"name\":\"Cocktailtomaten\",\"grund\":\"Tomaten\"},{\"roh\":\"KAESE GER.\",\"name\":\"Käse\",\"grund\":\"Käse\",\"frage\":[\"Parmesan\",\"Emmentaler\"]},{\"roh\":\"Spülmittel\",\"name\":null}]}";

// EINKAUFSLISTE PER SPRACHE: aus der Aufnahme die Posten in der Schreibweise der Liste ("Menge zuerst")
export const buildShoppingVoicePrompt = () =>
  "Du hörst eine kurze Sprachaufnahme auf Deutsch: Jemand diktiert, was auf die Einkaufsliste soll. Schreibe daraus die Posten. "+
  "Ein Posten je Produkt, kurzer deutscher Name wie auf einer Einkaufsliste (\"Milch\", \"Zwiebeln\", \"Klopapier\"). "+
  "Nennt die Person eine Menge, steht sie vorn, Zahlen als Ziffern und Einheiten kurz: \"2 l Milch\", \"500 g Hackfleisch\", \"3 Paprika\". Ohne Menge nur der Name. "+
  "Füllwörter, Selbstkorrekturen und Nebenbemerkungen weglassen (\"Milch, nein, zwei Milch\" -> \"2 Milch\"). Nichts dazuerfinden. "+
  "Ist nichts Verständliches zu hören, gib eine leere Liste zurück. "+
  "Antworte NUR mit JSON ohne Markdown: {\"items\":[\"2 l Milch\",\"Zwiebeln\"]}";

// Aufnahme als Nachricht an die KI (Teil "audio", siehe api/_shared.js)
export const audioMessage = (audio, text) => [{role:"user",content:[
  {type:"audio",source:{type:"base64",media_type:audio.mimeType||"audio/webm",data:audio.base64}},
  {type:"text",text},
]}];

// Verstaendliche Fehlermeldung fuer KI-Aufrufe (Extrahieren + Vorschlagen); die Servertexte werden nur erkannt, nie angezeigt
export const kiErrText = (msg) => {
  if(msg.includes("404")) return "Die KI ist gerade nicht erreichbar (404). Bitte das Server-Protokoll prüfen.";
  if(msg.includes("429")) return "Zu viele Anfragen (429). Bitte 1 Minute warten und erneut versuchen.";
  if(msg.includes("413")) return "Das Bild ist zu groß für die Anfrage (413). Bitte ein kleineres Bild nutzen.";
  if(msg.includes("not configured")) return "Server-Konfiguration fehlt: Der Schlüssel für die KI ist nicht gesetzt. Bitte die Umgebungsvariable auf dem Server eintragen und danach neu deployen.";
  if(msg.includes("API_KEY_INVALID") || msg.includes("401")) return "Der Schlüssel für die KI ist ungültig. Bitte auf dem Server einen gültigen Schlüssel eintragen und danach neu deployen.";
  if(msg.includes("500")) return "Serverfehler bei der KI-Anfrage (500). Bitte Server-Protokoll und Umgebungsvariablen prüfen.";
  return null;
};

// BILD VORBEREITEN (Import und eigenes Rezeptbild): verkleinern und als JPEG-Base64 liefern
export const compressImageToBase64 = (file, opts = {}) => {
  const { maxEdge = 1600, quality = 0.82 } = opts;
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Bild konnte nicht gelesen werden."));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Bild konnte nicht verarbeitet werden."));
      img.onload = () => {
        const scale = Math.min(1, maxEdge / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));

        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          reject(new Error("Canvas-Kontext nicht verfügbar."));
          return;
        }

        ctx.drawImage(img, 0, 0, w, h);
        canvas.toBlob(
          (blob) => {
            if (!blob) {
              reject(new Error("Bildkomprimierung fehlgeschlagen."));
              return;
            }
            const outReader = new FileReader();
            outReader.onerror = () => reject(new Error("Komprimiertes Bild konnte nicht gelesen werden."));
            outReader.onload = () => {
              const dataUrl = String(outReader.result || "");
              const base64 = dataUrl.includes(",") ? dataUrl.split(",")[1] : "";
              resolve({
                base64,
                mimeType: "image/jpeg",
                previewUrl: URL.createObjectURL(blob),
              });
            };
            outReader.readAsDataURL(blob);
          },
          "image/jpeg",
          quality
        );
      };
      img.src = String(reader.result || "");
    };
    reader.readAsDataURL(file);
  });
};
