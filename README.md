# BoligScreen

Screeningverktøy for utleieboliger. Henter ut data fra FINN-annonser (PDF eller tekst), estimerer leie/kostnader med AI, og rangerer boliger etter investeringsattraktivitet.

Appen består av to deler som kjører samtidig:
- **Frontend** (det du ser i nettleseren) — port 5173
- **Backend** (snakker med Claude/Anthropic, holder API-nøkkelen skjult) — port 3001

---

## 1. Forutsetning: installer Node.js

Du trenger Node.js (versjon 18 eller nyere). Sjekk om du har det:

```bash
node --version
```

Får du et tall som `v20.x.x` eller høyere er du klar. Hvis ikke, last ned fra **https://nodejs.org** (velg "LTS"-versjonen) og installer.

---

## 2. Installer appens avhengigheter

Åpne en terminal **i denne mappen** (der `package.json` ligger) og kjør:

```bash
npm install
```

Dette laster ned alt appen trenger. Tar 1–2 minutter første gang.

---

## 3. Lag .env-fil med din API-nøkkel

Appen bruker din egen Anthropic API-nøkkel. Hvert AI-kall koster noen ører.

1. Skaff nøkkel: gå til **https://console.anthropic.com** → logg inn → **Settings → API Keys** → lag en nøkkel. Den starter med `sk-ant-...`
2. I appmappen: kopier filen `.env.example` og gi kopien navnet `.env`
3. Åpne `.env` i en teksteditor og lim inn nøkkelen din:

```
ANTHROPIC_API_KEY=sk-ant-din-faktiske-nokkel-her
CLAUDE_MODEL=claude-sonnet-4-6
PORT=3001
```

> **Viktig:** `.env`-filen skal aldri deles eller lastes opp noe sted. Den inneholder nøkkelen din. (`.gitignore` sørger for at den ikke følger med hvis du bruker Git.)

---

## 4. Start appen

Én kommando starter både backend og frontend:

```bash
npm run dev
```

Du skal se noe slikt:

```
[SERVER]  BoligScreen backend kjører på http://localhost:3001
[SERVER]  Modell: claude-sonnet-4-6
[SERVER]  API-nøkkel funnet: JA
[CLIENT]  ➜  Local:   http://localhost:5173/
```

Åpne **http://localhost:5173** i nettleseren.

For å stoppe: trykk `Ctrl + C` i terminalen.

---

## 5. Test PDF-opplasting

1. Åpne en FINN-boligannonse i nettleseren
2. Skriv ut (`Ctrl/Cmd + P`) → velg "Lagre som PDF" → lagre fila
3. I BoligScreen: **Legg til bolig** → fanen **Last opp PDF** → velg fila
4. Feltene fylles automatisk: adresse, postnummer, kommune, boligtype, eierform, energimerke, pris, felleskostnader, fellesgjeld, areal, soverom, byggeår, beskrivelse og utleiedel
5. Trykk **Estimer med AI** for leie/kostnader → **Legg til i screener**

Fungerer ikke PDF-en? Appen viser nå **nøyaktig hvorfor** (f.eks. "PDF for stor", "for lite tekst", "ugyldig nøkkel"). Trykk **"Vis teknisk feilmelding"** for detaljer du kan sende videre.

---

## Slik er det bygget (kort)

```
boligscreen/
├── server/index.js     ← backend (Express). All Claude-kommunikasjon. Nøkkelen bor her.
├── src/App.jsx         ← frontend (React). Sender PDF/tekst til backend, viser dashboard.
├── src/main.jsx        ← oppstart av React
├── index.html
├── vite.config.mjs     ← proxer /api til backend
├── .env                ← DIN nøkkel (lager du selv, se steg 3)
└── package.json
```

**Backend-endepunkter:**
- `POST /api/parse-pdf` — PDF-fil → strukturerte felter (prøver Claude-dokument først, faller tilbake til tekstuttrekk hvis det feiler)
- `POST /api/parse-text` — annonsetekst → felter
- `POST /api/estimate` — boligdata → leie/kostnadsestimater
- `POST /api/batch` — én annonsetekst → felter + estimater i ett kall
- `GET /api/health` — sjekk at server + nøkkel er på plass

---

## Feilsøking

| Symptom | Sannsynlig årsak | Løsning |
|---|---|---|
| "Fikk ikke kontakt med backend" | Serveren kjører ikke | Kjør `npm run dev` på nytt |
| "ANTHROPIC_API_KEY mangler" | Ingen `.env`-fil, eller feil navn | Sjekk steg 3. Filen må hete nøyaktig `.env` |
| "Anthropic avviste nøkkelen (401)" | Feil/utløpt nøkkel | Lag ny nøkkel i console.anthropic.com |
| "Ugyldig modell-streng" | `CLAUDE_MODEL` finnes ikke | Bytt til `claude-sonnet-4-6` i `.env` |
| "PDF for lite tekst" | Bilde-PDF uten tekstlag | Bruk "Lim inn tekst"-fanen i stedet |
| Endringer i `.env` virker ikke | Server leser `.env` ved oppstart | Stopp (`Ctrl+C`) og start `npm run dev` på nytt |

Trykk alltid **"Vis teknisk feilmelding"** i appen for detaljer. Den tekniske loggen vises også i terminalen der serveren kjører.

---

## Produktretning

Produktvisjon og arkitektoniske retningslinjer er definert i:

```
product-vision/PRODUCT_VISION.md
```

Les denne filen før du gjør større endringer i arkitektur, scoringsmodell, datamodell, AI-arbeidsflyt eller brukergrensesnitt.

---

## Merknad om data og lovlighet

Verktøyet henter **ikke** data automatisk fra FINN. Du laster selv opp PDF / limer inn tekst fra annonser du har åpnet ved vanlig surfing. Dette er bevisst — automatisk høsting fra FINN bryter deres vilkår.

Lagrede boliger ligger lokalt i nettleseren din (localStorage), ikke på noen server.
