// Hilfsfunktionen für die KI-Function. Dateien mit führendem Unterstrich sind bei Vercel keine Functions.

// Erzeugungsparameter je Modus: Extraktion kaum kreativ, Vorschlag etwas freier. Unbekannt oder fehlend -> wie "extract".
// Gemini 2.5 Flash zaehlt seine "Denk-Tokens" mit ins Ausgabebudget; unbegrenztes Denken hatte JSON-Antworten abgeschnitten
// ("Kein JSON in Antwort"). Vorschlag (Gericht aus dem Vorrat abwaegen): begrenzt denken; Abschreiben und Namen zuordnen: nicht denken.
export function pickGeneration(mode) {
  if (mode === "suggest") return { temperature: 0.3, maxOutputTokens: 8192, thinkingConfig: { thinkingBudget: 1024 } };
  return { temperature: 0.1, maxOutputTokens: 8192, thinkingConfig: { thinkingBudget: 0 } };
}

// Erster Header-Wert, auch wenn Node ein Array liefert
const headerValue = (headers, name) => {
  if (!headers) return "";
  const v = headers[name] ?? headers[name.toLowerCase()];
  return Array.isArray(v) ? String(v[0] || "") : String(v || "");
};

// Host (ohne Port) aus einer URL ziehen; leer, wenn nicht parsbar
const hostOf = (url) => {
  try { return new URL(url).hostname.toLowerCase(); } catch { return ""; }
};

const isLocal = (host) => host === "localhost" || host === "127.0.0.1" || host === "[::1]" || host === "::1";

// Herkunftsprüfung: Origin- oder Referer-Host muss dem eigenen Host entsprechen oder lokal sein.
// Fehlen Origin UND Referer, wird abgelehnt (schützt vor direkten Aufrufen von fremden Servern).
export function originAllowed(headers) {
  const origin = headerValue(headers, "origin");
  const referer = headerValue(headers, "referer");
  if (!origin && !referer) return false;
  const own = headerValue(headers, "host").split(":")[0].toLowerCase();
  const source = origin || referer;
  const host = hostOf(source);
  if (!host) return false;
  return isLocal(host) || (own !== "" && host === own);
}

// Drossel je IP mit gleitendem Zeitfenster. `now` ist injizierbar (Tests).
export function makeRateLimiter({ max = 20, windowMs = 60000, now = Date.now } = {}) {
  const hits = new Map(); // ip -> Liste von Zeitstempeln
  return function allow(ip) {
    const t = now();
    const key = ip || "unbekannt";
    const recent = (hits.get(key) || []).filter((ts) => t - ts < windowMs);
    // Alte Einträge anderer IPs gelegentlich aufräumen, damit die Map nicht wächst
    if (hits.size > 500) {
      for (const [k, list] of hits) {
        if (!list.some((ts) => t - ts < windowMs)) hits.delete(k);
      }
    }
    if (recent.length >= max) {
      hits.set(key, recent);
      return false;
    }
    recent.push(t);
    hits.set(key, recent);
    return true;
  };
}

// Tonformate, die Browser beim Aufnehmen liefern (Android/Chrome: webm, iPhone/Safari: mp4) und die die KI versteht
const AUDIO_TYPES = ["audio/webm", "audio/mp4", "audio/ogg", "audio/mpeg", "audio/wav", "audio/aac"];
export function audioMime(type) {
  let t = String(type || "").split(";")[0].trim().toLowerCase();
  if (t === "video/mp4" || t === "audio/x-m4a") t = "audio/mp4";   // iPhone meldet Tonaufnahmen teils als video/mp4
  if (t === "video/webm") t = "audio/webm";
  return AUDIO_TYPES.includes(t) ? t : "";
}

// Nachrichten (Rollen user/assistant, Inhalt Text oder Teile mit text/image/audio) in das Format des KI-Dienstes umwandeln
export function toGeminiContents(messages) {
  if (!Array.isArray(messages)) return [];
  return messages.map((msg) => {
    const role = msg.role === "assistant" ? "model" : "user";
    if (Array.isArray(msg.content)) {
      const parts = msg.content.map((part) => {
        if (part.type === "text") return { text: part.text };
        if (part.type === "audio") {
          // Sprachaufnahme (Einkaufsliste, Vorrat): nur bekannte Tonformate, Codec-Zusatz wie ";codecs=opus" fällt weg
          const mimeType = audioMime(part.source?.media_type);
          return mimeType ? { inlineData: { mimeType, data: part.source?.data || "" } } : { text: "" };
        }
        if (part.type === "image") {
          return {
            inlineData: {
              mimeType: part.source?.media_type || "image/jpeg",
              data: part.source?.data || "",
            },
          };
        }
        return { text: "" };
      });
      return { role, parts };
    }
    return { role, parts: [{ text: String(msg.content ?? "") }] };
  });
}

// Verständliche deutsche Meldung für Fehlerantworten des KI-Dienstes
export function readErrorText(status, text) {
  const raw = String(text || "");
  if (status === 401 || status === 403 || raw.includes("API_KEY_INVALID")) {
    return "Der Schlüssel für die KI ist ungültig oder nicht freigeschaltet. Bitte auf dem Server prüfen.";
  }
  if (status === 429) return "Das Kontingent der KI ist aufgebraucht. Bitte später erneut versuchen.";
  if (status === 503) return "Die KI ist gerade überlastet. Bitte in einer Minute erneut versuchen.";
  return "KI-Fehler (" + status + "): " + raw.slice(0, 300);
}

// REZEPTBILD: Auftrag für das Bild zu einem Rezept. Der Server baut den Text selbst aus Name und Zutaten (gekürzt),
// damit die Function kein freier Bildgenerator ist. Die Szene ist dieselbe wie bei den Bildern der Rezept-Basis.
const IMAGE_SCENE = "Extreme close-up at a low angle, the dish fills the whole frame, very shallow depth of field with a softly blurred bright kitchen background, bright daylight, texture and steam clearly visible. " +
  "Photorealistic editorial food photograph, fresh and vibrant natural colours, appetizing home-cooked look. No text, no logos, no hands, no people. Landscape format 4:3.";
const oneLine = (s, max) => String(s ?? "").replace(/[\u0000-\u001f"]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
export function imagePrompt({ name, ingredients } = {}) {
  const n = oneLine(name, 80);
  if (!n) return "";
  const ings = (Array.isArray(ingredients) ? ingredients : []).map((i) => oneLine(i, 40)).filter(Boolean).slice(0, 15);
  return "The finished, plated dish \"" + n + "\" (name of a recipe, usually German)" +
    (ings.length ? ", cooked from these ingredients: " + ings.join(", ") + ". Show it the way this dish is traditionally served." : ".") +
    " " + IMAGE_SCENE;
}

// Erstes Bild aus der Antwort des KI-Dienstes: {mimeType, data} oder null
export function pickImage(data) {
  for (const c of data?.candidates || []) {
    for (const p of c?.content?.parts || []) {
      const d = p?.inlineData;
      if (d && typeof d.data === "string" && d.data && /^image\/(png|jpeg|webp)$/.test(String(d.mimeType || ""))) return { mimeType: d.mimeType, data: d.data };
    }
  }
  return null;
}
