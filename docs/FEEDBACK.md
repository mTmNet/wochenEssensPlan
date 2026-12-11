# Feedback der Nutzer

Stand 11.12.2026. Gleicher Baustein in Haushaltsbuch, Kochbuch und Kostenteiler.

## Was der Nutzer sieht

Im Kopf der App steht ein gelber Knopf „Feedback“ (`src/Feedback.jsx`). Er öffnet einen Dialog mit Textfeld und Mikrofon.

- **Tippen** oder **einsprechen**: Das Mikrofon arbeitet wie die übrige Spracheingabe (`src/voice.js`, gedrückt halten oder antippen und „Fertig“). Die Aufnahme geht über `/api/gemini` an die KI, die sie nur in Text umwandelt. Der Text landet im Textfeld und lässt sich vor dem Senden ändern. Die Aufnahme wird nicht gespeichert.
- **Senden**: Die KI ordnet den Text ein (Art: Fehler, Wunsch, Frage, Lob, Sonstiges; Bereich der App; Kurzfassung in einem Satz; Dringlichkeit). Danach speichert `/api/feedback`. Ist die KI nicht erreichbar oder das Tageskontingent aufgebraucht, geht das Feedback trotzdem raus, als „Unsortiert“.

## Was gespeichert wird

In der eigenen Datenbank der App, unter einem Pfad, den nur der Server kennt (`api/_feedback.js`):

```
activity/<SHA-256 von "feedback|" + AI_LIMIT_SECRET>/e/<id>  = { t, art, bereich, kurz, text, prio, weg, ort, geraet, ki, done }
activity/<…>/z/<Tag>                                          = Zähler für die Tagesgrenze
```

- `text` ist der Wortlaut (höchstens 2.000 Zeichen), `weg` „text“ oder „sprache“, `ort` die Ansicht, die offen war, `geraet` eine grobe Angabe wie „iPhone, Safari“.
- **Nicht** gespeichert: Vorname, Code, Nutzer-ID, IP-Adresse, Browser-Kennung, Sprachaufnahme.
- Der Knoten `activity` ist in den Datenbankregeln schon für die Messung freigegeben (`docs/MESSUNG.md`); für das Feedback braucht es **keine neue Regel**. Der Pfad unterscheidet sich von dem der Messung.
- Schutz: nur von der eigenen Adresse (Origin), höchstens 5 Nachrichten je Minute und Internetanschluss, höchstens 200 je Tag und App.
- Löschfrist: 12 Monate. Gelöscht wird beim ersten Feedback eines Tages und bei jedem Öffnen der Auswertung.

## Auswertung für den Betreiber

`<App-Adresse>/api/rueckmeldungen` im Browser öffnen und das Passwort eingeben. Es ist dasselbe wie für die Zahlen-Seite: die Vercel-Variable `ZAHLEN_PASSWORT` (mindestens 12 Zeichen).

Die Seite zeigt das Feedback **aller drei Apps** zusammen, egal in welcher App man sie öffnet: Sie liest die eigene Datenbank und holt die Einträge der beiden anderen Apps über deren `/api/rueckmeldungen` dazu. Das klappt, wenn in allen drei Vercel-Projekten **dasselbe** `ZAHLEN_PASSWORT` steht und `AI_LIMIT_SECRET` gesetzt ist. Fehlt etwas, steht oben auf der Seite in Rot, bei welcher App und was zu tun ist.

- Kacheln: offen, Fehler, Wünsche, dringend.
- Filter nach App und Art.
- Je Eintrag: App, Art, Bereich, Kurzfassung der KI, darunter der Wortlaut, Zeit, Ansicht, Gerät. Knopf „Erledigt“ (und „Wieder öffnen“).
- „Offene Punkte als Text zum Kopieren“: Liste der offenen Punkte, zum Beispiel um sie als Auftrag weiterzugeben.

Nach der Eingabe des Passworts gilt die Anmeldung zwei Stunden (ein Nachweis aus Ablaufzeit und Prüfsumme, kein Cookie).

## Tests

- `npm test`: `tests/feedback.test.mjs` (Eingang prüfen, speichern, Tagesgrenze, Löschfrist, Zugang, Darstellung, Einordnung).
- Browser-Durchlauf mit simuliertem Firebase und simulierter KI: `node tests/e2e/feedback.mjs`.
