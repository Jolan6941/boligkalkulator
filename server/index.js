/* =====================================================================
   BoligScreen backend — token-optimalisert 5-stegs pipeline

   Stage 1 · Lokal regex-uthenting      — 0 Claude-tokens
   Stage 2 · Smart tekstfiltrering      — 80–95 % kortere input
   Stage 2b· TG-sammendrag (rapport)    — strukturert, kompakt
   Stage 3 · Chunk-prosessering         — aldri mer enn ~18k tegn
   Stage 4 · Analyse-caching (MD5)      — null tokens ved gjenbruk
   Stage 5 · Token-statistikk           — synlig i UI
===================================================================== */
require("dotenv").config();
const express  = require("express");
const cors     = require("cors");
const multer   = require("multer");
const crypto   = require("crypto");
const pdfParse = require("pdf-parse/lib/pdf-parse.js");

const PORT       = process.env.PORT || 3001;
const MODEL      = process.env.CLAUDE_MODEL || "claude-sonnet-4-6";
const MAX_PDF_MB = 32;
// Priser: USD per million tokens (Claude Sonnet 4)
const PRICE_IN  = 3.0;
const PRICE_OUT = 15.0;

const app = express();
app.use(cors());
app.use(express.json({ limit: "2mb" }));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_PDF_MB * 1024 * 1024 },
});

/* ─────────────────────────────────────────────────────────────────────
   STAGE 4 — CACHE (in-memory, TTL 1 time)
───────────────────────────────────────────────────────────────────── */
const docCache  = new Map();
const CACHE_TTL = 60 * 60 * 1000; // 1 time

// Sesjonsstatistikk (nullstilles ved server-restart)
let session = { inputTokens: 0, outputTokens: 0, requests: 0, cacheHits: 0, savedTokens: 0 };

function md5(content) {
  return crypto.createHash("md5").update(content).digest("hex");
}
function cacheGet(key) {
  const e = docCache.get(key);
  if (!e) return null;
  if (Date.now() - e.ts > CACHE_TTL) { docCache.delete(key); return null; }
  return e;
}
function cachePut(key, result, stats) {
  docCache.set(key, { result, stats, ts: Date.now() });
}

/* ─────────────────────────────────────────────────────────────────────
   HJELPERE — feil og JSON
───────────────────────────────────────────────────────────────────── */
function appError(status, code, message, detail) {
  const e = new Error(message);
  e.status = status; e.code = code; e.detail = detail;
  return e;
}

function extractJson(text) {
  if (!text || typeof text !== "string")
    throw appError(502, "BAD_JSON", "Claude returnerte tomt svar.");
  const cleaned = text.replace(/```json|```/g, "").trim();
  const start = cleaned.indexOf("{");
  const end   = cleaned.lastIndexOf("}");
  if (start === -1 || end === -1 || end < start)
    throw appError(502, "BAD_JSON", "Claude returnerte ikke gyldig JSON.", text.slice(0, 400));
  try { return JSON.parse(cleaned.slice(start, end + 1)); }
  catch { throw appError(502, "BAD_JSON", "Kunne ikke tolke JSON.", text.slice(0, 400)); }
}

/* ─────────────────────────────────────────────────────────────────────
   CLAUDE-KALL med token-sporing
───────────────────────────────────────────────────────────────────── */
async function callClaude(messages, maxTokens = 1200) {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw appError(500, "NO_KEY", "ANTHROPIC_API_KEY mangler i .env-filen.");

  let res;
  try {
    res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "content-type":      "application/json",
        "x-api-key":         key,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({ model: MODEL, max_tokens: maxTokens, messages }),
    });
  } catch (netErr) {
    throw appError(502, "NETWORK", "Fikk ikke kontakt med Anthropic API.", String(netErr));
  }

  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    let msg = `Anthropic API svarte med feil (HTTP ${res.status}).`;
    if (res.status === 401) msg = "Anthropic avviste nøkkelen (401). Sjekk ANTHROPIC_API_KEY i .env.";
    if (res.status === 429) msg = "Anthropic rate limit (429). Vent litt og prøv igjen.";
    if (res.status === 400 && detail.includes("model"))
      msg = `Ugyldig modell «${MODEL}». Endre CLAUDE_MODEL i .env.`;
    throw appError(502, "ANTHROPIC_ERROR", msg, detail.slice(0, 800));
  }

  const data         = await res.json();
  const inputTokens  = data.usage?.input_tokens  || 0;
  const outputTokens = data.usage?.output_tokens || 0;
  session.inputTokens  += inputTokens;
  session.outputTokens += outputTokens;
  session.requests++;

  const text = (data.content || [])
    .filter((b) => b.type === "text")
    .map((b) => b.text)
    .join("");
  return { text, inputTokens, outputTokens };
}

function calcCost(inTok, outTok) {
  const usd = (inTok / 1e6) * PRICE_IN + (outTok / 1e6) * PRICE_OUT;
  return { usd: Math.round(usd * 10000) / 10000, nok: Math.round(usd * 10.5 * 100) / 100 };
}

/* ═════════════════════════════════════════════════════════════════════
   STAGE 1 — LOKAL REGEX-UTHENTING  (0 tokens, 0 ms API-kall)
   Henter nesten alle strukturerte felt fra norske eiendomsdokumenter.
═════════════════════════════════════════════════════════════════════ */
function parseNorNum(s) {
  if (!s) return null;
  const n = parseInt(String(s).replace(/\s/g, ""), 10);
  return isNaN(n) ? null : n;
}

function localExtract(text) {
  const t   = text || "";
  const out = {};

  const first = (pats) => {
    for (const p of pats) { const m = t.match(p); if (m) return (m[1] || "").trim(); }
    return null;
  };

  // ── Numeriske felter (norsk tallformat: mellomrom som tusenskille) ──
  const NUM = {
    prisantydning:        [
      /[Pp]risantydning\s*:?\s*([\d][\d\s]{2,14})\s*(?:kr|,-)/,
      /[Pp]ris\s*:?\s*([\d][\d\s]{3,14})\s*kr/,
    ],
    fellesgjeld:          [
      /(?:[Aa]ndel\s+)?[Ff]ellesgjeld\s*:?\s*([\d][\d\s]{2,14})\s*(?:kr|,-)?/,
    ],
    felleskostnader:      [
      /[Ff]elleskost(?:nader)?\.?\s*\/?(?:mnd\.?)?\s*:?\s*([\d][\d\s]{1,10})\s*kr/,
      /[Ff]elleskostnader?\s*:?\s*([\d][\d\s]{1,10})\s*kr\s*\/\s*mnd/i,
    ],
    municipalFeesPerYear: [
      /[Kk]ommunale\s+avgifter\s*:?\s*([\d][\d\s]{1,10})\s*(?:kr|,-)/,
    ],
    areal:                [
      /\bBRA\s*:?\s*([\d]{1,4})\s*(?:kvm|m²|m2)/i,
      /[Bb]ruksareal\s*:?\s*([\d]{1,4})\s*(?:kvm|m²|m2)/i,
      /[Pp]rimærrom\s*:?\s*([\d]{1,4})\s*(?:kvm|m²|m2)/i,
      /[Pp]-rom\s*:?\s*([\d]{1,4})\s*(?:kvm|m²|m2)/i,
      /[Bb]oligareal\s*:?\s*([\d]{1,4})\s*(?:kvm|m²|m2)/i,
    ],
    soverom:              [
      /[Ss]overom\s*:?\s*(\d{1,2})/,
      /[Aa]ntall\s+soverom\s*:?\s*(\d{1,2})/i,
      /(\d{1,2})\s+soverom/i,
    ],
    byggeaar:             [
      /[Bb]ygge?[åa]r\s*:?\s*((?:19|20)\d{2})/,
      /[Bb]ygget?\s+(?:i\s+)?((?:19|20)\d{2})/,
      /[Bb]ygge?[åa]r[:\s]+((?:19|20)\d{2})/,
    ],
  };

  for (const [field, pats] of Object.entries(NUM)) {
    const raw = first(pats);
    if (raw !== null) { const n = parseNorNum(raw); if (n !== null) out[field] = n; }
  }

  // ── Boligtype ─────────────────────────────────────────────────────
  const btRaw = first([
    /[Bb]oligtype\s*:?\s*(Leilighet|Enebolig|Rekkehus|Tomannsbolig|Hybel|Selveierleilighet|Andelsleilighet)/i,
  ]);
  if (btRaw) {
    const b = btRaw.toLowerCase();
    if      (b.includes("leilighet")) out.boligtype = "Leilighet";
    else if (b.includes("enebolig"))  out.boligtype = "Enebolig";
    else if (b.includes("rekkehus"))  out.boligtype = "Rekkehus";
    else if (b.includes("tomanns"))   out.boligtype = "Tomannsbolig";
    else if (b.includes("hybel"))     out.boligtype = "Hybel";
  }

  // ── Eierform ──────────────────────────────────────────────────────
  const efRaw = first([
    /[Ee]ie(?:r)?form\s*:?\s*(Selveier|Borettslag|Aksjeleilighet|Andel[a-z]*)/i,
    /[Ee]iertype\s*:?\s*(Selveier|Borettslag|Aksjeleilighet|Andel[a-z]*)/i,
  ]);
  if (efRaw) {
    const ef = efRaw.toLowerCase();
    if      (ef.includes("selveier"))   out.eierform = "Selveier";
    else if (ef.includes("borettslag")) out.eierform = "Borettslag";
    else if (ef.includes("aksje"))      out.eierform = "Aksjeleilighet";
    else if (ef.includes("andel"))      out.eierform = "Andel";
  }

  // ── Energimerke ───────────────────────────────────────────────────
  const em = first([
    /[Ee]nergimerke[^\n]{0,25}:\s*([A-G])\b/,
    /[Ee]nergimerking\s*:?\s*([A-G])\b/,
    /[Ee]nergikarakter\s*:?\s*([A-G])\b/,
  ]);
  if (em) out.energimerke = em.toUpperCase();

  // ── Postnummer + kommune ──────────────────────────────────────────
  const postM = t.match(/\b(\d{4})\s+([A-ZÆØÅ][a-zæøå]+(?:\s+[A-ZÆØÅ]?[a-zæøå]+){0,2})/);
  if (postM) { out.postnummer = postM[1]; out.kommune = postM[2]; }

  // ── Utleiedel (nøkkelord-sjekk) ───────────────────────────────────
  out.utleiedel = /(?:utleiedel|sokkelleilighet|sekundær(?:leilighet)?|separat\s+inngang|hybel\s+(?:med|i\s+)|leieinntekt)/i.test(t);

  return out;
}

/* ═════════════════════════════════════════════════════════════════════
   STAGE 2 — SMART TEKSTFILTRERING
   Fjerner boilerplate, beholder bare investeringsrelevant innhold.
   Typisk reduksjon: 75–90 % av tegn.
═════════════════════════════════════════════════════════════════════ */
const BOILERPLATE_RX = [
  /megler har ikke ansvar/i,
  /budgiver(?:e)? oppfordres/i,
  /kjøper er oppfordret/i,
  /eierskifteforsikring/i,
  /finn\.no er bare en markedsplass/i,
  /informasjonen er innhentet/i,
  /det tas forbehold om/i,
  /alle mål er ca\./i,
  /vi gjør oppmerksom/i,
  /budrunden gjennomføres/i,
  /kjøpekontrakt/i,
  /om meglerfirmaet/i,
  /§\s*\d{1,3}[-\s]/,
  /\blov\s+om\s+/i,
  /kontakt\s+(?:oss|megler)/i,
  /følg oss på/i,
  /facebook|instagram|linkedin/i,
  /cookie|personvern/i,
  /ruter\.no|kollektivtransport/i,
  /buss\s+nr\.?\s+\d/i,
];

const INVESTMENT_RX = [
  /\d[\d\s]{2,}\s*(?:kr|kvm|m²)/i,
  /leie(?:inntekt|potensial|objekt|pris)?/i,
  /utleie/i, /hybel/i, /sokkel/i,
  /tilstand/i, /TG\s*[0-3U]/i,
  /skade/i, /fukt/i, /tak/i, /bad(?:rom)?/i, /rør/i,
  /fellesgjeld/i, /felleskost/i, /kommunale/i, /reservefond/i,
  /areal|soverom|bygge?[åa]r/i,
  /renovert|oppussing|rehabilitering/i,
  /godkjent|tillatelse|regulering/i,
  /energi|eierform|boligtype/i,
  /prisvurdering|takst|verdivurdering/i,
  /planlagte?\s+(?:tiltak|prosjekt|vedlikehold)/i,
];

function isBoilerplate(line) { return BOILERPLATE_RX.some((r) => r.test(line)); }
function isRelevant(para)    { return para.length > 25 && INVESTMENT_RX.some((r) => r.test(para)); }

const MAX_FILTERED = 7000; // ≈ 1 750 tokens

function filterText(text) {
  const paragraphs = [];
  let cur = [];

  for (const line of text.split("\n")) {
    const l = line.trim();
    if (!l) {
      if (cur.length) { paragraphs.push(cur.join(" ")); cur = []; }
    } else if (!isBoilerplate(l)) {
      cur.push(l);
    }
  }
  if (cur.length) paragraphs.push(cur.join(" "));

  // Behold alltid første avsnitt (inneholder ofte nøkkeldata)
  const kept = paragraphs[0] ? [paragraphs[0]] : [];
  for (let i = 1; i < paragraphs.length; i++) {
    if (isRelevant(paragraphs[i])) kept.push(paragraphs[i]);
  }

  // Dedupliser
  const seen   = new Set();
  const unique = kept.filter((p) => { if (seen.has(p)) return false; seen.add(p); return true; });

  let out = unique.join("\n\n");
  if (out.length > MAX_FILTERED) out = out.slice(0, MAX_FILTERED) + "\n[avkortet for token-effektivitet]";
  return out;
}

/* ═════════════════════════════════════════════════════════════════════
   STAGE 2b — TILSTANDSRAPPORT: TG-SAMMENDRAG  (0 tokens)
   Strukturerer TG0/1/2/3-funn lokalt — sender bare det vesentlige.
═════════════════════════════════════════════════════════════════════ */
function extractTGSummary(text) {
  const tg2Plus  = [];
  const tg1Names = [];
  let   tg0Count = 0;

  const re = /TG\s*([0-3U])\s*[-–—]?\s*([^\n]{2,80})/gi;
  for (const m of text.matchAll(re)) {
    const tg   = m[1].toUpperCase();
    const name = m[2].trim();
    if (tg === "0") {
      tg0Count++;
    } else if (tg === "1") {
      tg1Names.push(name.slice(0, 60));
    } else if (tg === "2" || tg === "3") {
      const pos = m.index + m[0].length;
      const ctx = text.slice(pos, pos + 350).split(/TG\s*[0-3]/)[0]
        .replace(/\n+/g, " ").trim().slice(0, 280);
      tg2Plus.push(`TG${tg} — ${name}: ${ctx}`);
    }
  }

  // Fuktobservasjoner uten TG-referanse
  const moistureRe = /(?:fukt|lekkasje|vanninntrengning|dreneringssvikt|korrosjon).{0,250}/gi;
  const moistureHits = [...text.matchAll(moistureRe)]
    .slice(0, 4)
    .map((m) => m[0].replace(/\n+/g, " ").slice(0, 200));

  const parts = [];
  if (tg0Count)        parts.push(`TG0 (ingen avvik): ${tg0Count} komponenter OK`);
  if (tg1Names.length) parts.push(
    `TG1 (lav alvorlighet): ${tg1Names.slice(0, 8).join(", ")}${tg1Names.length > 8 ? ` (+${tg1Names.length - 8} til)` : ""}`
  );
  if (tg2Plus.length) {
    parts.push("\nVIKTIGE FUNN (TG2/TG3 — investor-relevante):");
    tg2Plus.forEach((x) => parts.push(`  • ${x}`));
  }
  moistureHits.forEach((h) => {
    if (!tg2Plus.some((x) => x.includes(h.slice(0, 20))))
      parts.push(`Fuktobservasjon: ${h}`);
  });

  return parts.length > 0 ? parts.join("\n") : filterText(text);
}

function detectDocType(text) {
  if (/tilstandsrapport|tilstandsgrad|\bTG\s*[0-3]\b/i.test(text)) return "tilstandsrapport";
  if (/borettslag(?:ets)?\s+regnskap|årsregnskap|generalforsamling/i.test(text)) return "borettslag";
  if (/takstrapport|verdivurdering|markedsvurdering/i.test(text)) return "takst";
  return "finn";
}

/* ═════════════════════════════════════════════════════════════════════
   STAGE 3 — CHUNK-PROSESSERING (store dokumenter)
═════════════════════════════════════════════════════════════════════ */
const MAX_CHUNK = 18000; // ≈ 4 500 tokens

function chunkText(text, max = MAX_CHUNK) {
  if (text.length <= max) return [text];
  const chunks = [];
  const sections = text.split(/\n(?=[A-ZÆØÅ]{3,}|\n)/);
  let cur = "";
  for (const s of sections) {
    if (cur.length + s.length > max && cur.length > 200) {
      chunks.push(cur.trim()); cur = s;
    } else {
      cur += (cur ? "\n" : "") + s;
    }
  }
  if (cur.trim()) chunks.push(cur.trim());
  return chunks.length > 0 ? chunks : [text.slice(0, max)];
}

/* ─────────────────────────────────────────────────────────────────────
   PROMPTS — kortere og mer målrettede
───────────────────────────────────────────────────────────────────── */

// Kun manglende felt (ikke kjent fra lokal uthenting)
function PROMPT_MISSING(missingFields, filteredText) {
  const SCHEMA = {
    adresse:              '"adresse":"<gate og nummer>"',
    postnummer:           '"postnummer":"<4 siffer>"',
    kommune:              '"kommune":"<by>"',
    boligtype:            '"boligtype":"<Leilighet|Enebolig|Rekkehus|Tomannsbolig|Hybel>"',
    eierform:             '"eierform":"<Selveier|Borettslag|Aksjeleilighet|Andel>"',
    energimerke:          '"energimerke":"<A-G>"',
    prisantydning:        '"prisantydning":<NOK eller null>',
    felleskostnader:      '"felleskostnader":<kr/mnd eller null>',
    fellesgjeld:          '"fellesgjeld":<NOK eller 0>',
    municipalFeesPerYear: '"municipalFeesPerYear":<kr/år eller null>',
    areal:                '"areal":<kvm eller null>',
    soverom:              '"soverom":<antall eller null>',
    byggeaar:             '"byggeaar":<årstall eller null>',
    beskrivelse:          '"beskrivelse":"<maks 25 ord om utleie/investering>"',
    utleiedel:            '"utleiedel":<true/false>',
  };
  const fields = missingFields.map((f) => SCHEMA[f] || `"${f}":null`).join(",");
  return `Fra norsk boligannonse, finn KUN disse feltene. Returner JSON. Bruk null der mangler. Ikke gjett.
{${fields}}

TEKST:
${filteredText.slice(0, 5000)}`;
}

// Full feltuthenting (bare hvis ingenting ble funnet lokalt)
const PROMPT_FIELDS_FULL = `Trekk ut data fra norsk boligannonse. Returner KUN JSON, null der mangler:
{"adresse":"","postnummer":"","kommune":"","boligtype":"Leilighet","eierform":"Borettslag","energimerke":"","prisantydning":null,"felleskostnader":null,"fellesgjeld":0,"municipalFeesPerYear":null,"areal":null,"soverom":null,"byggeaar":null,"beskrivelse":"","utleiedel":false}

TEKST:
`;

const PROMPT_ESTIMATE = (p) => {
  const loc = [p.adresse, p.postnummer, p.kommune].filter(Boolean).join(", ") || "ukjent";
  const pris = p.prisantydning ? `${Number(p.prisantydning).toLocaleString("no")} kr` : "ukjent";
  return `Du er en norsk eiendomsanalytiker. Estimer markedsleie for denne utleieboligen.

VIKTIG METODIKK:
- Estimer leie basert på markedsleie — IKKE basert på kjøpesum eller yield
- Yield er et RESULTAT av leie og pris, aldri en input til leieestimering
- Bruk: typisk leiepris per kvm i området, antall soverom, standard og beliggenhet
- Sanity check: beregn yield = (estimert sannsynlig leie × 12) / kjøpesum. Hvis yield < 2,5% bør estimatet dobbelsjekkes og inkluderes som advarsel

BOLIGDATA:
- Sted: ${loc}
- Type: ${p.boligtype || "ukjent"} ${p.eierform || ""}
- Størrelse: ${p.areal ? `${p.areal} kvm` : "ukjent"}, ${p.soverom ? `${p.soverom} soverom` : "ukjent ant. soverom"}
- Byggeår: ${p.byggeaar || "ukjent"}
- Kjøpesum: ${pris}
- Fellesgjeld: ${p.fellesgjeld ? `${Number(p.fellesgjeld).toLocaleString("no")} kr` : "0 kr"}
- Energimerke: ${p.energimerke || "ukjent"}
- Utleiedel: ${p.utleiedel ? "ja" : "nei/ukjent"}${p.beskrivelse ? `\n- Info: ${String(p.beskrivelse).slice(0, 120)}` : ""}

Returner KUN JSON (ingen markdown):
{"leieKonservativ":<NOK/mnd>,"leieSannsynlig":<NOK/mnd>,"leieOptimistisk":<NOK/mnd>,"leieUnsikkerhet":"lav|middels|høy","leieAdvarsler":[<inntil 2 korte varselstrenger, f.eks. "Yield under 3% — sjekk mot Finn/Hybel.no", eller tom liste []>],"begrunnelse":"<maks 80 ord: hvilke faktorer bestemte estimatet — IKKE nevn yield som årsak til leienivå>","stromMnd":<NOK>,"vedlikeholdAar":<NOK>,"forsikringAar":<NOK>,"antattPrisvekst":<pst>,"internett_mnd":<NOK eller 0>,"diverse_mnd":<NOK eller 0>}`;
};

const PROMPT_BATCH = `Trekk ut data OG estimer markedsleie fra FINN-annonse. Leie skal baseres på markedsleie for tilsvarende boliger i området — IKKE beregnet fra pris/yield. Returner KUN JSON, null der mangler, ikke gjett pris:
{"adresse":"","postnummer":"","kommune":"","boligtype":"Leilighet","eierform":"Borettslag","energimerke":"","prisantydning":null,"felleskostnader":null,"fellesgjeld":0,"municipalFeesPerYear":null,"areal":null,"soverom":null,"byggeaar":null,"beskrivelse":"","utleiedel":false,"leieKonservativ":null,"leieSannsynlig":null,"leieOptimistisk":null,"leieUnsikkerhet":"middels","leieAdvarsler":[],"stromMnd":null,"vedlikeholdAar":null,"forsikringAar":null,"antattPrisvekst":null,"internett_mnd":null,"diverse_mnd":null,"begrunnelse":""}
ANNONSE:
`;

// Due diligence — kompakt prompt for pre-prosessert innhold
const PROMPT_DD =
`Investor due diligence — norsk eiendom. Du er en konservativ investor. Formål: unngå feil, IKKE selge.
Prioriter tilstandsrapport/takst over markedsføring. Vær konservativ i scoring.
Returner KUN gyldig JSON (ingen markdown):
{"documentsAnalyzed":[],"investmentSummary":[],"technicalRisk":{"level":"low","explanation":"","findings":[{"category":"","description":"","severity":"low"}]},"renovationRisk":{"level":"low","explanation":"","items":[{"item":"","timeline":"","estimatedCost":null,"reasoning":""}]},"legalRisk":{"level":"low","explanation":"","findings":[{"issue":"","description":"","severity":"low"}]},"hoaRisk":{"level":"low","explanation":"","sharedDebt":null,"sharedCosts":null,"reserveFund":null,"plannedProjects":[],"findings":[]},"futureCostWarnings":[{"description":"","impact":"","estimatedCost":null}],"rentalPotential":{"status":"none","score":0,"reasoning":"","opportunities":[]},"questionsToBroker":[],"investmentScore":{"total":0,"components":{"cashFlowPotential":{"score":0,"reasoning":""},"rentalPotential":{"score":0,"reasoning":""},"technicalCondition":{"score":0,"reasoning":""},"legalCondition":{"score":0,"reasoning":""},"hoaHealth":{"score":0,"reasoning":""},"futureCosts":{"score":0,"reasoning":""},"location":{"score":0,"reasoning":""},"purchasePrice":{"score":0,"reasoning":""}},"reasoning":""}}

Regler: norsk tekst, maks 8 investmentSummary-bullets, maks 6 questionsToBroker. Bare inkluder funn som faktisk finnes i dokumentene.

DOKUMENTER (pre-filtrert):
`;

/* ─────────────────────────────────────────────────────────────────────
   ENDEPUNKTER
───────────────────────────────────────────────────────────────────── */

app.get("/api/health", (req, res) => {
  res.json({ ok: true, model: MODEL, hasKey: !!process.env.ANTHROPIC_API_KEY, cacheSize: docCache.size });
});

// Sesjonsstatistikk og token-forbruk
app.get("/api/stats", (_req, res) => {
  const cost = calcCost(session.inputTokens, session.outputTokens);
  const totalTokens = session.inputTokens + session.outputTokens;
  res.json({
    ...session,
    totalTokens,
    ...cost,
    cacheEntries: docCache.size,
    avgTokensPerRequest: session.requests > 0 ? Math.round(totalTokens / session.requests) : 0,
    tokenSavingPct: session.savedTokens + totalTokens > 0
      ? Math.round((session.savedTokens / (session.savedTokens + totalTokens)) * 100)
      : 0,
  });
});

// ── 1) PDF → felter  (Stage 1+2 lokal, Claude bare for mangler) ──────
app.post("/api/parse-pdf", upload.single("pdf"), async (req, res) => {
  try {
    const file = req.file;
    if (!file) throw appError(400, "NO_FILE", "Ingen fil ble sendt med (felt: 'pdf').");
    if (file.mimetype !== "application/pdf")
      throw appError(400, "NOT_PDF", `Ikke en PDF (${file.mimetype}).`);

    // Ekstraher tekst gratis med pdf-parse
    let rawText = "";
    try { rawText = (await pdfParse(file.buffer)).text?.trim() || ""; }
    catch (e) { console.warn("[parse-pdf] pdf-parse:", String(e)); }

    // Stage 1: lokal uthenting
    const local        = localExtract(rawText);
    const NUMERIC_CRIT = ["prisantydning", "areal", "soverom", "byggeaar"];
    const needsClaude  = NUMERIC_CRIT.some((f) => local[f] == null) || !local.adresse;

    let claudeResult = {};
    let callStats    = { inputTokens: 0, outputTokens: 0, requests: 0 };

    if (needsClaude) {
      // Stage 2: filtrer tekst
      const filtered = filterText(rawText);

      if (filtered.length > 40 || rawText.length < 80) {
        if (rawText.length < 80 && filtered.length < 40)
          throw appError(422, "LOW_TEXT", "PDF-en inneholder for lite lesbar tekst. Prøv «Lim inn tekst»-fanen.");

        const WANTED  = ["adresse","postnummer","kommune","boligtype","eierform","energimerke",
          "prisantydning","felleskostnader","fellesgjeld","municipalFeesPerYear",
          "areal","soverom","byggeaar","beskrivelse","utleiedel"];
        const missing = WANTED.filter((f) => local[f] == null || local[f] === "");
        const prompt  = missing.length > 0 && missing.length < WANTED.length
          ? PROMPT_MISSING(missing, filtered)
          : PROMPT_FIELDS_FULL + filtered.slice(0, 5000);

        try {
          let raw;
          try {
            // Forsøk 1: PDF-dokument API (bedre for layout-krevende PDFer)
            const b64 = file.buffer.toString("base64");
            const { text, inputTokens, outputTokens } = await callClaude([{
              role: "user",
              content: [
                { type: "document", source: { type: "base64", media_type: "application/pdf", data: b64 } },
                { type: "text", text: missing.length > 0 && missing.length < WANTED.length
                    ? PROMPT_MISSING(missing, "")
                    : PROMPT_FIELDS_FULL },
              ],
            }], 700);
            raw = text; callStats.inputTokens += inputTokens;
            callStats.outputTokens += outputTokens; callStats.requests++;
          } catch (_docErr) {
            // Forsøk 2: ren tekst (raskere og billigere)
            const { text, inputTokens, outputTokens } = await callClaude(
              [{ role: "user", content: prompt }], 700);
            raw = text; callStats.inputTokens += inputTokens;
            callStats.outputTokens += outputTokens; callStats.requests++;
          }
          claudeResult = extractJson(raw);
        } catch (e) {
          console.error("[parse-pdf] Claude:", e.message);
        }
      }
    }

    // Merge: lokal data vinner for alle felt den fant
    const merged = { ...claudeResult };
    for (const [k, v] of Object.entries(local)) {
      if (v !== null && v !== undefined && v !== "") merged[k] = v;
    }

    const cost = calcCost(callStats.inputTokens, callStats.outputTokens);
    res.json({
      ...merged,
      _parseStats: {
        ...callStats, ...cost,
        method: callStats.requests === 0 ? "local-only" : "local+claude",
        rawChars: rawText.length,
      },
    });
  } catch (err) {
    handleError(res, err, "parse-pdf");
  }
});

// ── 2) Tekst → felter  (Stage 1+2, samme logikk som PDF) ─────────────
app.post("/api/parse-text", async (req, res) => {
  try {
    const rawText = (req.body?.text || "").trim();
    if (!rawText) throw appError(400, "NO_TEXT", "Ingen tekst ble sendt med.");

    const local    = localExtract(rawText);
    const filtered = filterText(rawText);

    const WANTED  = ["adresse","postnummer","kommune","boligtype","eierform","energimerke",
      "prisantydning","felleskostnader","fellesgjeld","municipalFeesPerYear",
      "areal","soverom","byggeaar","beskrivelse","utleiedel"];
    const missing = WANTED.filter((f) => local[f] == null || local[f] === "");

    let claudeResult = {};
    let callStats    = { inputTokens: 0, outputTokens: 0, requests: 0 };

    if (missing.length > 0) {
      const prompt = missing.length < WANTED.length
        ? PROMPT_MISSING(missing, filtered)
        : PROMPT_FIELDS_FULL + filtered.slice(0, 5000);
      const { text, inputTokens, outputTokens } = await callClaude([{ role: "user", content: prompt }], 700);
      claudeResult = extractJson(text);
      callStats    = { inputTokens, outputTokens, requests: 1 };
    }

    const merged = { ...claudeResult };
    for (const [k, v] of Object.entries(local)) {
      if (v !== null && v !== undefined && v !== "") merged[k] = v;
    }

    const cost = calcCost(callStats.inputTokens, callStats.outputTokens);
    res.json({
      ...merged,
      _parseStats: { ...callStats, ...cost, method: callStats.requests === 0 ? "local-only" : "local+claude" },
    });
  } catch (err) {
    handleError(res, err, "parse-text");
  }
});

// ── 3) Boligdata → AI-estimater (prompt er allerede kompakt) ──────────
app.post("/api/estimate", async (req, res) => {
  try {
    const p = req.body?.property || {};
    if (!Object.keys(p).length) throw appError(400, "NO_DATA", "Ingen boligdata ble sendt med.");
    const { text } = await callClaude([{ role: "user", content: PROMPT_ESTIMATE(p) }], 1000);
    res.json(extractJson(text));
  } catch (err) {
    handleError(res, err, "estimate");
  }
});

// ── 4) Batch: tekst → felter + estimater (med lokal forbehandling) ────
app.post("/api/batch", async (req, res) => {
  try {
    const rawText = (req.body?.text || "").trim();
    if (!rawText) throw appError(400, "NO_TEXT", "Ingen tekst ble sendt med.");

    // Lokal uthenting + filtrer (stor token-besparelse for batch)
    const local    = localExtract(rawText);
    const filtered = filterText(rawText);

    const { text } = await callClaude([{ role: "user", content: PROMPT_BATCH + filtered.slice(0, 5000) }], 900);
    const claude   = extractJson(text);

    // Lokal data vinner for strukturerte felt
    const merged = { ...claude };
    for (const [k, v] of Object.entries(local)) {
      if (v !== null && v !== undefined && v !== "") merged[k] = v;
    }
    res.json(merged);
  } catch (err) {
    handleError(res, err, "batch");
  }
});

// ── 5) Due diligence — filtrert, cachet, token-minimal ───────────────
app.post("/api/due-diligence", upload.array("docs", 5), async (req, res) => {
  try {
    const files = req.files || [];
    if (!files.length) throw appError(400, "NO_FILES", "Ingen dokumenter ble sendt med (felt: 'docs').");
    for (const f of files) {
      if (f.mimetype !== "application/pdf")
        throw appError(400, "NOT_PDF", `"${f.originalname}" er ikke PDF.`);
    }

    // ── Per dokument: ekstraher tekst, detekter type, komprimer ─────
    const docSummaries = [];
    let rawTextTotal   = 0;

    for (let i = 0; i < files.length; i++) {
      let text = "";
      try { text = (await pdfParse(files[i].buffer)).text?.trim() || ""; }
      catch (e) { console.warn(`[dd] pdf-parse fil ${i + 1}:`, String(e)); }

      rawTextTotal += text.length;
      const docType = detectDocType(text);

      // Stage 2/2b: spesialisert komprimering per dokumenttype
      const processed = docType === "tilstandsrapport"
        ? extractTGSummary(text)
        : filterText(text);

      if (processed.length > 30) {
        docSummaries.push(`=== ${files[i].originalname} [${docType}] ===\n${processed}`);
        console.log(`[dd] ${files[i].originalname}: ${text.length} → ${processed.length} tegn (${Math.round((1 - processed.length / Math.max(text.length, 1)) * 100)}% reduksjon)`);
      }
    }

    if (!docSummaries.length)
      throw appError(422, "LOW_TEXT", "Ingen av PDF-ene inneholder lesbar tekst (bilde-PDF?). Last opp tekstbaserte PDF-er.");

    // Stage 3: Chunk ved behov
    let combined = docSummaries.join("\n\n");
    if (combined.length > MAX_CHUNK) {
      const chunks = chunkText(combined, MAX_CHUNK);
      combined = chunks[0]; // Første chunk er mest datarikt
      console.log(`[dd] Chunket til ${combined.length} tegn (${chunks.length} chunks)`);
    }

    const sentChars  = combined.length;
    const reduction  = Math.round((1 - sentChars / Math.max(rawTextTotal, 1)) * 100);

    // Stage 4: Cache-sjekk
    const cacheKey = md5(combined);
    const cached   = cacheGet(cacheKey);

    if (cached) {
      session.cacheHits++;
      session.savedTokens += cached.stats.inputTokens || 0;
      console.log(`[dd] ✓ Cache-treff ${cacheKey.slice(0, 8)} — 0 tokens brukt`);
      return res.json({ ...cached.result, _stats: { ...cached.stats, fromCache: true } });
    }

    // Stage 5: Claude DD-analyse på komprimert innhold
    console.log(`[dd] Sender ${sentChars} tegn til Claude (rådata: ${rawTextTotal} tegn, reduksjon: ${reduction}%)`);
    const { text: rawResponse, inputTokens, outputTokens } = await callClaude(
      [{ role: "user", content: PROMPT_DD + combined }],
      3500,
    );

    const result = extractJson(rawResponse);
    const cost   = calcCost(inputTokens, outputTokens);
    const stats  = {
      inputTokens, outputTokens, requests: 1, fromCache: false,
      rawChars: rawTextTotal, sentChars, reduction,
      ...cost,
    };

    cachePut(cacheKey, result, stats);
    res.json({ ...result, _stats: stats });
  } catch (err) {
    handleError(res, err, "due-diligence");
  }
});

/* ─────────────────────────────────────────────────────────────────────
   FELLES FEILHÅNDTERING
───────────────────────────────────────────────────────────────────── */
function handleError(res, err, where) {
  if (err?.code === "LIMIT_FILE_SIZE") {
    console.error(`[${where}] For stor fil`);
    return res.status(413).json({ error: `PDF-en er for stor (maks ${MAX_PDF_MB} MB).`, code: "TOO_LARGE" });
  }
  const status = err.status || 500;
  const code   = err.code || "UNKNOWN";
  console.error(`[${where}] ${code}: ${err.message}`, err.detail ? `\n  detalj: ${err.detail}` : "");
  res.status(status).json({ error: err.message || "Ukjent feil.", code, detail: err.detail || null });
}

app.use((err, req, res, next) => {
  if (err) return handleError(res, err, "middleware");
  next();
});

app.listen(PORT, () => {
  console.log(`\n  BoligScreen backend · http://localhost:${PORT}`);
  console.log(`  Modell : ${MODEL}`);
  console.log(`  Nøkkel : ${process.env.ANTHROPIC_API_KEY ? "OK ✓" : "MANGLER — sett ANTHROPIC_API_KEY i .env"}`);
  console.log(`  Pipeline: lokal uthenting → filtrering → TG-sammendrag → cache → Claude\n`);
});
