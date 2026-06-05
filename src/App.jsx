import { useState, useEffect, useMemo } from "react";
import {
  Plus, Filter, X, ChevronDown, ChevronUp, Trash2, ArrowLeft,
  Sparkles, Building2, Settings as SettingsIcon, Loader2, AlertTriangle,
  TrendingUp, Zap, Home, Target, Info, Shield, FileText, ClipboardList,
  CheckCircle, Wrench, Users, BarChart2, ChevronRight
} from "lucide-react";

/* =====================================================================
   FARGER & STIL  —  mørkt finans-terminal-uttrykk
===================================================================== */
const C = {
  bg: "#06080d", surface: "#0c121e", elevated: "#111a2b", elev2: "#16203440",
  border: "#1b2740", borderL: "#26365a",
  text: "#e2eaf7", textMid: "#90a3c6", textSec: "#5a6f96",
  blue: "#4d8dff", green: "#2fd672", red: "#ff5470", amber: "#ffb020",
  purple: "#a472ff", teal: "#22d3ee",
};

const scoreColor = (s) => (s >= 70 ? C.green : s >= 45 ? C.amber : C.red);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/* =====================================================================
   FORMATTERING
===================================================================== */
const fmt = {
  kr: (n) => (n == null || isNaN(n) ? "–" : `${Math.round(n).toLocaleString("no-NO")} kr`),
  krK: (n) => {
    if (n == null || isNaN(n)) return "–";
    if (Math.abs(n) >= 1000000) return `${(n / 1000000).toFixed(3).replace('.', ',')} mill.`;
    return `${Math.round(n / 1000)}k`;
  },
  pct: (n) => (n == null || isNaN(n) ? "–" : `${n.toFixed(1)}%`),
  mnd: (n) => (n == null || isNaN(n) || n >= 990 ? "—" : `${Math.round(n)} mnd`),
  num: (n) => (n == null || isNaN(n) ? "–" : Math.round(n).toLocaleString("no-NO")),
};

/* =====================================================================
   ESTIMAT-HJELPERE
===================================================================== */
function estimerStorKostnad(alder, areal) {
  let k = 0;
  if (alder >= 20) k += 220000;   // bad sannsynlig modent
  if (alder >= 18) k += 160000;   // kjøkken
  if (alder >= 30) k += 110000;   // vinduer / overflater
  if (alder >= 45) k += 90000;    // rør / drenering
  return Math.round(k * (0.6 + (clamp(areal, 20, 150) / 150) * 0.6));
}

/* =====================================================================
   LEIEVALG  —  hvilken leierate brukes i beregningene
===================================================================== */
function getEffectiveRent(p) {
  const valg = p.leieValg || "sannsynlig";
  if (valg === "konservativ") return Number(p.leieKonservativ) || 0;
  if (valg === "optimistisk") return Number(p.leieOptimistisk) || 0;
  if (valg === "egendefinert") return Number(p.leieEgendefinert) || 0;
  return Number(p.leieSannsynlig) || Number(p.leieKonservativ) || 0;
}

/* =====================================================================
   KJERNEMOTOR  —  hele analysemodellen
===================================================================== */
function calcMetrics(p, s) {
  const prisantydning = Number(p.prisantydning) || 0;
  const fellesgjeld = Number(p.fellesgjeld) || 0;
  const felleskostnader = Number(p.felleskostnader) || 0;
  const areal = Number(p.areal) || 0;
  const totalKjopesum = prisantydning + fellesgjeld;

  // --- Kjøpskostnader ---
  const erSelveier = p.eierform === "Selveier";
  const dokumentavgift = erSelveier ? prisantydning * 0.025 : 0;
  const tinglysing = erSelveier ? 1280 : 480;
  const kjopskostnader = dokumentavgift + tinglysing;

  // --- Finansiering ---
  const ekProsent = s.egenkapitalProsent / 100;
  const egenkapitalInnskudd = prisantydning * ekProsent;
  const investertEK = egenkapitalInnskudd + kjopskostnader;
  const privatLaan = prisantydning - egenkapitalInnskudd;
  const totalGjeld = privatLaan + fellesgjeld;
  const ltv = totalKjopesum > 0 ? (totalGjeld / totalKjopesum) * 100 : 0;
  const fellesgjeldAndel = totalKjopesum > 0 ? (fellesgjeld / totalKjopesum) * 100 : 0;

  // --- Annuitet ---
  const annuitet = (laan, rentePct) => {
    const r = rentePct / 100 / 12;
    const n = s.nedbetalingstid * 12;
    return r > 0 ? (laan * (r * Math.pow(1 + r, n))) / (Math.pow(1 + r, n) - 1) : laan / n;
  };
  const terminbelop = annuitet(privatLaan, s.rente);
  const renterMnd = (privatLaan * (s.rente / 100)) / 12;
  const avdragMnd = terminbelop - renterMnd;

  // --- Leie ---
  const leieKons = Number(p.leieKonservativ) || 0;   // for display
  const leieSann = Number(p.leieSannsynlig) || 0;    // for display
  const leieOpt = Number(p.leieOptimistisk) || 0;    // for display
  const leieEffektiv = getEffectiveRent(p);           // brukt i alle beregninger
  const vakans = (p.vakansrate != null && p.vakansrate !== "" ? Number(p.vakansrate) : s.vakansrate) / 100;

  // --- Driftskostnader ---
  const vedlikeholdMnd = (Number(p.vedlikeholdAar) || 0) / 12;
  const forsikringMnd = (Number(p.forsikringAar) || 0) / 12;
  const stromMnd = Number(p.stromMnd) || 0; // 0 hvis leietaker betaler selv
  const municipalFeesMnd = (Number(p.municipalFeesPerYear) || 0) / 12;

  const bruttoEffektiv = leieEffektiv * (1 - vakans);
  const nettoLeieMnd = bruttoEffektiv - felleskostnader - vedlikeholdMnd - forsikringMnd - stromMnd - municipalFeesMnd;

  // --- Kontantstrøm ---
  const kontantstroemMnd = nettoLeieMnd - terminbelop;
  const kontantstroemAar = kontantstroemMnd * 12;
  const egenbetaling = Math.max(0, -kontantstroemMnd);
  const avdragsdekning = terminbelop > 0 ? (nettoLeieMnd / terminbelop) * 100 : 0;
  const rentedekning = renterMnd > 0 ? (nettoLeieMnd / renterMnd) * 100 : 0;

  // --- Kontantstrøm etter skatteeffekter ---
  const skattesatsDec = (s.skattesats ?? 22) / 100;
  const taxOnSurplusMnd = nettoLeieMnd > 0 ? nettoLeieMnd * skattesatsDec : 0;
  const renteFradragMnd = renterMnd * skattesatsDec;
  const netTaxEffectMnd = renteFradragMnd - taxOnSurplusMnd;
  const kontantstroemEtterSkattMnd = nettoLeieMnd + netTaxEffectMnd - terminbelop;

  // --- Yield & leie/kvm ---
  const bruttoyield = totalKjopesum > 0 ? ((leieEffektiv * 12) / totalKjopesum) * 100 : 0;
  const leiePerKvm = areal > 0 ? leieEffektiv / areal : 0;

  // --- Prisvekst & EK-oppbygging ---
  const prisvekstPct = p.antattPrisvekst != null && p.antattPrisvekst !== "" ? Number(p.antattPrisvekst) : s.antattPrisvekst;
  const prisvekstMnd = (totalKjopesum * (prisvekstPct / 100)) / 12;
  const ekVekstMnd = avdragMnd + prisvekstMnd; // konservativt: ekskl. fellesgjeld-nedbetaling
  const ekEffektivitet = investertEK > 0 ? ((ekVekstMnd * 12) / investertEK) * 100 : 0;

  // --- Reinvesteringshastighet ---
  const nodvendigEK = s.nesteKjopesum * ekProsent + (erSelveier ? s.nesteKjopesum * 0.025 : 0);
  const manederTilNeste = ekVekstMnd > 0 ? nodvendigEK / ekVekstMnd : 999;

  // --- Stresstest ---
  const stressTermin = annuitet(privatLaan, s.rente + s.stresstestRente);
  const stressEgenbetaling = Math.max(0, stressTermin - nettoLeieMnd);
  let maksRente = s.rente;
  for (let rT = s.rente; rT <= 15.01; rT += 0.25) {
    const eb = Math.max(0, annuitet(privatLaan, rT) - nettoLeieMnd);
    if (eb <= s.maxEgenbetaling) maksRente = rT;
    else break;
  }
  const stressMargin = maksRente - s.rente;
  const stressTabell = [1, 2, 3].map((d) => {
    const t = annuitet(privatLaan, s.rente + d);
    return { delta: d, rente: s.rente + d, termin: t, egenbetaling: Math.max(0, t - nettoLeieMnd) };
  });

  // --- Exit-verdi ---
  const exit5 = totalKjopesum * Math.pow(1 + prisvekstPct / 100, 5);
  const exit10 = totalKjopesum * Math.pow(1 + prisvekstPct / 100, 10);

  // --- Bygningsrisiko ---
  const alder = p.byggeaar ? new Date().getFullYear() - Number(p.byggeaar) : 40;
  const storKostnad10 = p.storKostnad10 != null && p.storKostnad10 !== "" ? Number(p.storKostnad10) : estimerStorKostnad(alder, areal);

  // --- Risikoscore (0-100, høy = lav risiko) ---
  const r_bygg = clamp(100 - storKostnad10 / Math.max(1, totalKjopesum * 0.0012), 0, 100);
  const r_felles = clamp(100 - fellesgjeldAndel * 2.6, 0, 100);
  const r_rente = clamp(stressMargin * 28, 0, 100);
  const risikoScore = 0.4 * r_bygg + 0.35 * r_felles + 0.25 * r_rente;

  // --- Score-komponenter (3-delt modell) ---
  const sc_tenant = Math.min(50, Math.max(0, (nettoLeieMnd / Math.max(terminbelop, 1)) * 50));
  const sc_cover = Math.max(0, 30 * (1 - egenbetaling / Math.max(s.maxEgenbetaling, 1)));
  const sc_yield = Math.min(20, Math.max(0, (bruttoyield / 6) * 20));
  const score = Math.round(sc_tenant + sc_cover + sc_yield);

  // --- Scoreforklaring ---
  const tenantPct = terminbelop > 0 ? Math.round((nettoLeieMnd / terminbelop) * 100) : 0;
  const scoreForklaring = (() => {
    const parts = [];
    if (tenantPct >= 100) parts.push(`Leien dekker hele terminbeløpet (${tenantPct}%).`);
    else if (tenantPct >= 80) parts.push(`Leien dekker ${tenantPct}% av terminbeløpet.`);
    else parts.push(`Leien dekker bare ${tenantPct}% av terminbeløpet.`);
    if (egenbetaling === 0) parts.push("Ingen månedlig egenbetaling.");
    else if (egenbetaling <= s.maxEgenbetaling * 0.5) parts.push(`Lav egenbetaling: ${Math.round(egenbetaling)} kr/mnd.`);
    else if (egenbetaling <= s.maxEgenbetaling) parts.push(`Moderat egenbetaling: ${Math.round(egenbetaling)} kr/mnd.`);
    else parts.push(`Høy egenbetaling: ${Math.round(egenbetaling)} kr/mnd.`);
    if (bruttoyield >= 6) parts.push(`Solid brutto yield: ${bruttoyield.toFixed(1)}%.`);
    else if (bruttoyield >= 4) parts.push(`Brutto yield: ${bruttoyield.toFixed(1)}%.`);
    else parts.push(`Lav brutto yield: ${bruttoyield.toFixed(1)}%.`);
    return parts.join(" ");
  })();

  // --- Utleiesignal fra beskrivelse ---
  const utleieSignal = !!p.utleiedel;

  return {
    totalKjopesum, kjopskostnader, dokumentavgift, investertEK, egenkapitalInnskudd,
    privatLaan, totalGjeld, ltv, fellesgjeldAndel, terminbelop, renterMnd, avdragMnd,
    leieKons, leieSann, leieOpt, vakans, municipalFeesMnd, nettoLeieMnd, kontantstroemMnd, kontantstroemAar, kontantstroemEtterSkattMnd,
    egenbetaling, avdragsdekning, rentedekning, bruttoyield, leiePerKvm,
    prisvekstPct, prisvekstMnd, ekVekstMnd, ekEffektivitet, nodvendigEK, manederTilNeste,
    stressTermin, stressEgenbetaling, maksRente, stressMargin, stressTabell,
    exit5, exit10, alder, storKostnad10, risikoScore,
    risikoBreak: { r_bygg, r_felles, r_rente },
    scoreBreak: { sc_tenant, sc_cover, sc_yield },
    score, scoreForklaring, utleieSignal,
  };
}

/* =====================================================================
   HARDE FILTRE
===================================================================== */
function passerFiltre(p, m, s, f) {
  if (f.kommune && !(p.kommune || "").toLowerCase().includes(f.kommune.toLowerCase())) return false;
  if (f.postnummer && !(p.postnummer || "").startsWith(f.postnummer)) return false;
  if (f.prisMin && p.prisantydning < Number(f.prisMin)) return false;
  if (f.prisMax && p.prisantydning > Number(f.prisMax)) return false;
  if (f.minAreal && (Number(p.areal) || 0) < Number(f.minAreal)) return false;
  if (f.minSoverom && (Number(p.soverom) || 0) < Number(f.minSoverom)) return false;
  if (f.eierform && p.eierform !== f.eierform) return false;
  // modellfiltre
  if (m.egenbetaling > s.maxEgenbetaling) return false;
  if (m.avdragsdekning < s.minAvdragsdekning) return false;
  if (m.ltv > s.maxLTV) return false;
  if (m.fellesgjeldAndel > s.maxFellesgjeldAndel) return false;
  if (s.kreverStresstest && m.stressEgenbetaling > s.maxEgenbetaling) return false;
  return true;
}

/* =====================================================================
   AI-KALL  —  går via lokal backend (proxy mot Anthropic)
   API-nøkkelen ligger på serveren, aldri i frontend.
===================================================================== */

// Generisk POST mot backend med tydelig feilhåndtering.
// Kaster Error med .userMessage (vises i UI) og .technical (debug-boks).
async function apiPost(path, { json, formData } = {}) {
  let res;
  try {
    res = await fetch(path, {
      method: "POST",
      ...(formData
        ? { body: formData }
        : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(json || {}) }),
    });
  } catch (netErr) {
    const e = new Error("Fikk ikke kontakt med backend. Kjører serveren? (npm run dev)");
    e.userMessage = e.message;
    e.technical = `Nettverksfeil mot ${path}: ${String(netErr)}`;
    throw e;
  }

  let data = null;
  try { data = await res.json(); } catch (_) { /* ikke-JSON svar */ }

  if (!res.ok) {
    const msg = (data && data.error) || `Serverfeil (HTTP ${res.status}).`;
    const e = new Error(msg);
    e.userMessage = msg;
    e.code = (data && data.code) || "HTTP_" + res.status;
    e.technical = JSON.stringify({ path, status: res.status, code: e.code, detail: data && data.detail }, null, 2);
    console.error(`[apiPost] ${path} feilet:`, e.technical);
    throw e;
  }
  return data;
}

// Boligdata -> AI-estimater
async function aiEstimer(p) {
  return apiPost("/api/estimate", { json: { property: p } });
}

// Rå annonsetekst -> strukturerte felter
async function aiParseAnnonse(tekst) {
  return apiPost("/api/parse-text", { json: { text: tekst } });
}

// Kombinert: tekst -> felter + estimater (for batch)
async function aiBatchEstimer(tekst) {
  return apiPost("/api/batch", { json: { text: tekst } });
}

// PDF-fil -> strukturerte felter (sendes som FormData til backend)
async function aiParseFromPDF(file) {
  const fd = new FormData();
  fd.append("pdf", file);
  return apiPost("/api/parse-pdf", { formData: fd });
}

// Multi-PDF -> komplett due diligence-rapport
async function aiDueDiligence(files) {
  const fd = new FormData();
  files.forEach((f) => fd.append("docs", f));
  return apiPost("/api/due-diligence", { formData: fd });
}


/* =====================================================================
   STIL-OBJEKTER
===================================================================== */
const S = {
  input: { background: C.surface, border: `1px solid ${C.border}`, borderRadius: 9, padding: "9px 11px", color: C.text, fontSize: 13, width: "100%", outline: "none", boxSizing: "border-box", fontFamily: "inherit" },
  label: { fontSize: 10.5, fontWeight: 700, color: C.textSec, textTransform: "uppercase", letterSpacing: ".08em", marginBottom: 5, display: "block" },
  card: { background: C.elevated, border: `1px solid ${C.border}`, borderRadius: 14, padding: 20 },
};
const btn = (v = "primary") => ({
  padding: "9px 16px", borderRadius: 9, border: "none", cursor: "pointer", fontSize: 13, fontWeight: 600,
  fontFamily: "inherit", display: "inline-flex", alignItems: "center", gap: 7, transition: "filter .15s",
  ...(v === "primary" ? { background: C.blue, color: "#fff" }
    : v === "ai" ? { background: "linear-gradient(135deg,#6d5bff,#a472ff)", color: "#fff" }
    : v === "ghost" ? { background: "transparent", color: C.textMid, border: `1px solid ${C.border}` }
    : v === "danger" ? { background: "transparent", color: C.red, border: `1px solid ${C.red}40` }
    : { background: C.elevated, color: C.text }),
});
const tag = (color) => ({ display: "inline-block", padding: "2px 9px", borderRadius: 20, fontSize: 11, background: `${color}1f`, color, fontWeight: 700 });

/* =====================================================================
   SMÅKOMPONENTER
===================================================================== */
function ScoreCell({ score }) {
  const col = scoreColor(score);
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
      <div style={{ width: 40, height: 40, borderRadius: 9, display: "flex", alignItems: "center", justifyContent: "center", background: `${col}1f`, color: col, fontWeight: 800, fontSize: 15, border: `1px solid ${col}40`, fontFamily: "'JetBrains Mono',monospace" }}>{score}</div>
      <div style={{ width: 46, height: 4, background: C.border, borderRadius: 4, overflow: "hidden" }}>
        <div style={{ width: `${score}%`, height: "100%", background: col }} />
      </div>
    </div>
  );
}

function Stat({ label, value, color, sub, tooltip }) {
  return (
    <div style={{ ...S.card, padding: "15px 18px" }}>
      <div style={{ ...S.label, display: "flex", alignItems: "center", gap: 3 }}>{label}{tooltip && <Tooltip text={tooltip} />}</div>
      <div style={{ fontSize: 23, fontWeight: 800, color: color || C.text, fontFamily: "'JetBrains Mono',monospace", letterSpacing: "-.01em" }}>{value}</div>
      {sub && <div style={{ fontSize: 11, color: C.textSec, marginTop: 2 }}>{sub}</div>}
    </div>
  );
}

function Field({ label, value, onChange, type = "text", placeholder, options, suffix }) {
  return (
    <div>
      <label style={S.label}>{label}{suffix && <span style={{ color: C.textSec, fontWeight: 400 }}> ({suffix})</span>}</label>
      {options ? (
        <select style={S.input} value={value} onChange={(e) => onChange(e.target.value)}>
          {options.map((o) => <option key={o} value={o}>{o || "Velg…"}</option>)}
        </select>
      ) : (
        <input style={S.input} type={type} value={value} placeholder={placeholder}
          onChange={(e) => onChange(e.target.value)} />
      )}
    </div>
  );
}

/* =====================================================================
   TOPPLINJE
===================================================================== */
function TopBar({ view, setView, count }) {
  const tabs = [["dashboard", "Dashboard"], ["add", "+ Legg til"], ["settings", "Parametere"]];
  return (
    <div style={{ background: C.surface, borderBottom: `1px solid ${C.border}`, padding: "13px 26px", display: "flex", alignItems: "center", gap: 22, position: "sticky", top: 0, zIndex: 50 }}>
      <div style={{ fontFamily: "'Syne',sans-serif", fontWeight: 800, fontSize: 19, letterSpacing: "-.02em" }}>
        Bolig<span style={{ color: C.blue }}>Screen</span>
      </div>
      <nav style={{ display: "flex", gap: 4, flex: 1 }}>
        {tabs.map(([v, l]) => (
          <button key={v} onClick={() => setView(v)} style={{ padding: "6px 14px", borderRadius: 8, border: "none", cursor: "pointer", fontFamily: "inherit", background: view === v ? C.elevated : "transparent", color: view === v ? C.text : C.textSec, fontSize: 13, fontWeight: 600 }}>{l}</button>
        ))}
      </nav>
      <div style={{ fontSize: 12, color: C.textSec, fontFamily: "'JetBrains Mono',monospace" }}>
        <span style={{ color: C.blue, fontWeight: 700 }}>{count}</span> objekter
      </div>
    </div>
  );
}

/* =====================================================================
   DASHBOARD
===================================================================== */
function Dashboard({ rows, totalCount, disq, filters, setFilters, sortBy, setSortBy, sortDir, setSortDir, onSelect, onDelete, onAdd, onBatch, filterOpen, setFilterOpen }) {
  const cols = [
    { k: "score", l: "Score" },
    { k: "adresse", l: "Objekt", noSort: true },
    { k: "prisantydning", l: "Pris" },
    { k: "bruttoyield", l: "Yield" },
    { k: "leieKons", l: "Bruttoleie/mnd" },
    { k: "nettoLeieMnd", l: "Nettoleie/mnd" },
    { k: "avdragsdekning", l: "Avdr.dek." },
    { k: "kontantstroemMnd", l: "Kontantstrøm" },
    { k: "kontantstroemEtterSkattMnd", l: "KF e.skatt" },
  ];
  const toggle = (c) => {
    if (c.noSort) return;
    if (sortBy === c.k) setSortDir((d) => (d === "desc" ? "asc" : "desc"));
    else { setSortBy(c.k); setSortDir(c.asc ? "asc" : "desc"); }
  };
  const fEmpty = { kommune: "", postnummer: "", prisMin: "", prisMax: "", minAreal: "", minSoverom: "", eierform: "" };
  const best = rows[0];

  return (
    <div style={{ padding: 24, maxWidth: 1480, margin: "0 auto" }}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(4,1fr)", gap: 12, marginBottom: 18 }}>
        <Stat label="Analysert" value={totalCount} color={C.blue} sub={`${disq} filtrert bort`} />
        <Stat label="Snitt score (topp)" value={rows.length ? Math.round(rows.reduce((a, r) => a + r.score, 0) / rows.length) : "–"} color={C.amber} />
        <Stat label="Beste yield" value={rows.length ? fmt.pct(Math.max(...rows.map((r) => r.bruttoyield || 0))) : "–"} color={C.green} sub={best ? best.adresse : ""} />
        <Stat label="Beste kontantstrøm" value={rows.length ? fmt.kr(Math.max(...rows.map((r) => r.kontantstroemMnd))) : "–"} color={C.teal} />
      </div>

      {/* Filterlinje */}
      <div style={{ ...S.card, marginBottom: 14, padding: "13px 18px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          <button style={btn("ghost")} onClick={() => setFilterOpen((o) => !o)}>
            <Filter size={13} /> Filtre {filterOpen ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
          </button>
          {filterOpen && (
            <div style={{ display: "flex", gap: 9, flexWrap: "wrap", flex: 1 }}>
              {[["kommune", "Kommune"], ["postnummer", "Postnr"], ["prisMin", "Min pris"], ["prisMax", "Maks pris"], ["minAreal", "Min kvm"], ["minSoverom", "Min sov."]].map(([k, ph]) => (
                <input key={k} style={{ ...S.input, width: 116 }} placeholder={ph} value={filters[k]} onChange={(e) => setFilters((f) => ({ ...f, [k]: e.target.value }))} />
              ))}
              <select style={{ ...S.input, width: 140 }} value={filters.eierform} onChange={(e) => setFilters((f) => ({ ...f, eierform: e.target.value }))}>
                {["", "Selveier", "Borettslag", "Aksjeleilighet", "Andel"].map((o) => <option key={o} value={o}>{o || "Alle eierformer"}</option>)}
              </select>
              <button style={btn("ghost")} onClick={() => setFilters(fEmpty)}><X size={12} /> Nullstill</button>
            </div>
          )}
          <div style={{ display: "flex", gap: 9, marginLeft: "auto" }}>
            <button style={btn("ghost")} onClick={onBatch}><Sparkles size={14} /> Lim inn flere</button>
            <button style={btn("primary")} onClick={onAdd}><Plus size={14} /> Legg til bolig</button>
          </div>
        </div>
      </div>

      {/* Tabell */}
      <div style={{ ...S.card, padding: 0, overflow: "hidden" }}>
        <div style={{ padding: "14px 20px", borderBottom: `1px solid ${C.border}`, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div style={{ fontWeight: 700, fontSize: 14 }}>Topp {Math.min(20, rows.length)} investeringsobjekter</div>
          <div style={{ fontSize: 12, color: C.textSec }}>Rangert etter {cols.find((c) => c.k === sortBy)?.l || sortBy}</div>
        </div>

        {rows.length === 0 ? (
          <div style={{ padding: 56, textAlign: "center", color: C.textSec }}>
            <Building2 size={38} style={{ opacity: 0.3, marginBottom: 12 }} />
            <div style={{ fontSize: 14, marginBottom: 12 }}>{totalCount === 0 ? "Ingen boliger lagt til ennå" : "Ingen objekter passerer filtrene"}</div>
            {totalCount === 0 && <button style={btn("primary")} onClick={onAdd}>Legg til første bolig</button>}
          </div>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead>
                <tr style={{ background: C.surface }}>
                  {cols.map((c) => (
                    <th key={c.k} onClick={() => toggle(c)} style={{ padding: "11px 14px", fontSize: 10.5, fontWeight: 700, color: C.textSec, textTransform: "uppercase", letterSpacing: ".07em", textAlign: "left", borderBottom: `1px solid ${C.border}`, cursor: c.noSort ? "default" : "pointer", whiteSpace: "nowrap" }}>
                      {c.l}{sortBy === c.k && (sortDir === "desc" ? " ↓" : " ↑")}
                    </th>
                  ))}
                  <th style={{ padding: "11px 14px", borderBottom: `1px solid ${C.border}` }} />
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={r.id} onClick={() => onSelect(r.id)} style={{ background: i % 2 ? `${C.surface}66` : "transparent", cursor: "pointer", borderBottom: `1px solid ${C.border}40` }}>
                    <td style={{ padding: "11px 14px" }}><ScoreCell score={r.score} /></td>
                    <td style={{ padding: "11px 14px", maxWidth: 210 }}>
                      <div style={{ fontWeight: 600, fontSize: 13, color: C.text, display: "flex", alignItems: "center", gap: 6 }}>
                        {r.adresse || "Ukjent adresse"}
                        {r.utleieSignal && <span style={tag(C.purple)}>utleiedel</span>}
                      </div>
                      <div style={{ fontSize: 11, color: C.textSec }}>{[r.kommune, r.postnummer, r.areal ? `${r.areal} kvm` : null].filter(Boolean).join(" · ")}</div>
                    </td>
                    <td style={td()}>{fmt.kr(r.prisantydning)}</td>
                    <td style={td(r.bruttoyield >= 6 ? C.green : r.bruttoyield >= 4 ? C.amber : C.red)}>{r.leieKons ? fmt.pct(r.bruttoyield) : <span style={tag(C.textSec)}>est. mangler</span>}</td>
                    <td style={td()}>{r.leieKons ? fmt.kr(r.leieKons) : <span style={tag(C.textSec)}>–</span>}</td>
                    <td style={td(r.nettoLeieMnd >= 0 ? C.green : C.red)}>{r.leieKons ? fmt.kr(r.nettoLeieMnd) : <span style={tag(C.textSec)}>–</span>}</td>
                    <td style={td()}><span style={tag(r.avdragsdekning >= 80 ? C.green : r.avdragsdekning >= 50 ? C.amber : C.red)}>{fmt.pct(r.avdragsdekning)}</span></td>
                    <td style={td(r.kontantstroemMnd >= 0 ? C.green : C.red)}>{fmt.kr(r.kontantstroemMnd)}</td>
                    <td style={td(r.kontantstroemEtterSkattMnd >= 0 ? C.green : C.red)}>{fmt.kr(r.kontantstroemEtterSkattMnd)}</td>
                    <td style={{ padding: "11px 14px" }}>
                      <button style={{ ...btn("danger"), padding: "5px 8px" }} onClick={(e) => { e.stopPropagation(); onDelete(r.id); }}><Trash2 size={12} /></button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
const td = (color) => ({ padding: "11px 14px", fontSize: 13, color: color || C.textMid, fontFamily: "'JetBrains Mono',monospace", whiteSpace: "nowrap" });

/* =====================================================================
   LEGG TIL / REDIGER BOLIG
===================================================================== */
const blank = {
  finnUrl: "",
  adresse: "", postnummer: "", kommune: "", boligtype: "Leilighet",
  prisantydning: "", felleskostnader: "", fellesgjeld: "",
  byggeaar: "", areal: "", soverom: "", eierform: "Borettslag",
  energimerke: "", beskrivelse: "", utleiedel: false,
  leieKonservativ: "", leieSannsynlig: "", leieOptimistisk: "",
  leieValg: "sannsynlig", leieEgendefinert: "",
  municipalFeesPerYear: "",
  stromMnd: "", vedlikeholdAar: "", forsikringAar: "",
  internett_mnd: "", diverse_mnd: "",
  antattPrisvekst: "",
  rente_pst: "", egenkapital_kr: "", egenkapital_pst: "", nedbetalingstid_ar: "",
  kpi_leie_pst: "", kpi_boligpris_pst: "",
  _dueDiligence: null,
};

function AddProperty({ onSave, onCancel, initial }) {
  const [f, setF] = useState(initial || blank);
  const [loading, setLoading] = useState(false);
  const [parsing, setParsing] = useState(false);
  const [pdfParsing, setPdfParsing] = useState(false);
  const [annonseTekst, setAnnonseTekst] = useState("");
  const [err, setErr] = useState("");
  const [techError, setTechError] = useState("");
  const [showTech, setShowTech] = useState(false);
  const [aiNote, setAiNote] = useState(initial?._aiNote || "");
  const [aiWarnings, setAiWarnings] = useState(initial?._leieAdvarsler || []);
  const [aiUnsikkerhet, setAiUnsikkerhet] = useState(initial?._leieUnsikkerhet || "");
  const [usePdfTab, setUsePdfTab] = useState(true);
  const set = (k) => (v) => setF((s) => ({ ...s, [k]: v }));

  // Felles feilfanger: setter både brukervennlig melding og teknisk detalj
  const fail = (e, fallback) => {
    setErr(e?.userMessage || e?.message || fallback);
    setTechError(e?.technical || String(e?.stack || e));
    setShowTech(false);
  };
  const clearErr = () => { setErr(""); setTechError(""); };

  const mergeParsed = (r) => setF((s) => {
    const out = { ...s };
    const keys = ["adresse", "postnummer", "kommune", "boligtype", "eierform", "energimerke",
      "prisantydning", "felleskostnader", "fellesgjeld", "municipalFeesPerYear", "areal", "soverom", "byggeaar", "beskrivelse"];
    keys.forEach((k) => { if (r[k] !== null && r[k] !== undefined && r[k] !== "") out[k] = r[k]; });
    if (typeof r.utleiedel === "boolean") out.utleiedel = r.utleiedel;
    return out;
  });

  const parsePDF = async (file) => {
    if (!file) { setErr("Velg en PDF-fil."); return; }
    setPdfParsing(true); clearErr();
    try {
      const r = await aiParseFromPDF(file); // sender filen til backend som FormData
      mergeParsed(r);
    } catch (e) {
      fail(e, "Kunne ikke lese PDF.");
    }
    setPdfParsing(false);
  };

  const parseTekst = async () => {
    if (!annonseTekst.trim()) { setErr("Lim inn annonsetekst først."); return; }
    clearErr(); setParsing(true);
    try { mergeParsed(await aiParseAnnonse(annonseTekst)); }
    catch (e) { fail(e, "Kunne ikke tolke teksten."); }
    setParsing(false);
  };

  const runAI = async () => {
    clearErr(); setLoading(true);
    try {
      const r = await aiEstimer(f);
      setF((s) => ({ ...s,
        leieKonservativ: r.leieKonservativ, leieSannsynlig: r.leieSannsynlig, leieOptimistisk: r.leieOptimistisk,
        leieValg: s.leieValg || "sannsynlig",
        stromMnd: r.stromMnd, vedlikeholdAar: r.vedlikeholdAar, forsikringAar: r.forsikringAar,
        internett_mnd: r.internett_mnd || "", diverse_mnd: r.diverse_mnd || "",
        antattPrisvekst: r.antattPrisvekst }));
      setAiNote(r.begrunnelse || "");
      setAiWarnings(r.leieAdvarsler || []);
      setAiUnsikkerhet(r.leieUnsikkerhet || "");
    } catch (e) {
      fail(e, "AI-estimering feilet.");
    }
    setLoading(false);
  };

  const save = () => {
    if (!f.prisantydning) { setErr("Prisantydning må fylles ut."); return; }
    onSave({ ...f, _aiNote: aiNote, _leieAdvarsler: aiWarnings, _leieUnsikkerhet: aiUnsikkerhet });
  };

  return (
    <div style={{ padding: 24, maxWidth: 1000, margin: "0 auto" }}>
      <button style={{ ...btn("ghost"), marginBottom: 16 }} onClick={onCancel}><ArrowLeft size={14} /> Tilbake</button>
      <h2 style={{ fontFamily: "'Syne',sans-serif", fontSize: 22, fontWeight: 800, margin: "0 0 18px" }}>{initial ? "Rediger bolig" : "Legg til bolig"}</h2>

      <div style={{ ...S.card, marginBottom: 16 }}>
        <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 14, color: C.textMid }}>📋 Data fra FINN-annonse</div>

        {/* PDF eller tekstpaste toggle */}
        <div style={{ display: "flex", gap: 6, marginBottom: 14, borderBottom: `1px solid ${C.border}`, paddingBottom: 12 }}>
          <button style={{ padding: "6px 12px", background: usePdfTab ? C.blue : "transparent", color: usePdfTab ? "#fff" : C.textMid, border: "none", borderRadius: 6, fontSize: 12.5, fontWeight: 600, cursor: "pointer" }} onClick={() => setUsePdfTab(true)}>📄 Last opp PDF (anbefalt)</button>
          <button style={{ padding: "6px 12px", background: !usePdfTab ? C.blue : "transparent", color: !usePdfTab ? "#fff" : C.textMid, border: "none", borderRadius: 6, fontSize: 12.5, fontWeight: 600, cursor: "pointer" }} onClick={() => setUsePdfTab(false)}>📋 Lim inn tekst (fallback)</button>
        </div>

        {usePdfTab ? (
          <div style={{ background: `${C.blue}0d`, border: `1px solid ${C.blue}30`, borderRadius: 11, padding: 14, marginBottom: 14 }}>
            <div style={S.label}>Last opp PDF av FINN-annonsen</div>
            <p style={{ fontSize: 12.5, color: C.textSec, margin: "0 0 12px", lineHeight: 1.5 }}>
              Skriv ut / lagre FINN-annonsen som PDF (meny → Skriv ut → Lagre som PDF), last den opp her. Cleaneste og raskeste metode.
            </p>
            <input type="file" accept=".pdf" onChange={(e) => { if (e.target.files?.[0]) parsePDF(e.target.files[0]); }} style={{ ...S.input, cursor: "pointer", marginBottom: 10 }} />
            {pdfParsing && <div style={{ display: "flex", alignItems: "center", gap: 8, color: C.textMid, fontSize: 13 }}><Loader2 size={14} className="spin" /> Leser PDF…</div>}
          </div>
        ) : (
          <div style={{ background: `${C.amber}0d`, border: `1px solid ${C.amber}30`, borderRadius: 11, padding: 14, marginBottom: 14 }}>
            <label style={S.label}>Lim inn annonsetekst (fallback)</label>
            <p style={{ fontSize: 12.5, color: C.textSec, margin: "0 0 10px" }}>Hvis PDF ikke fungerer: marker annonsen på FINN → kopier alt → lim inn her.</p>
            <textarea style={{ ...S.input, minHeight: 90, resize: "vertical", lineHeight: 1.5 }} value={annonseTekst} placeholder="Lim inn hele annonseteksten her…" onChange={(e) => setAnnonseTekst(e.target.value)} />
            <button style={{ ...btn("ai"), marginTop: 10 }} onClick={parseTekst} disabled={parsing}>
              {parsing ? <Loader2 size={14} className="spin" /> : <Sparkles size={14} />} {parsing ? "Tolker…" : "Hent ut fra tekst"}
            </button>
          </div>
        )}

        {/* FINN-lenke */}
        <div style={{ marginBottom: 14 }}>
          <label style={S.label}>FINN-lenke (referanse)</label>
          <input style={{ ...S.input }} value={f.finnUrl} placeholder="https://www.finn.no/realestate/..." onChange={(e) => set("finnUrl")(e.target.value)} />
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 13 }}>
          <Field label="Adresse" value={f.adresse} onChange={set("adresse")} placeholder="Storgata 1" />
          <Field label="Postnummer" value={f.postnummer} onChange={set("postnummer")} placeholder="0182" />
          <Field label="Kommune" value={f.kommune} onChange={set("kommune")} placeholder="Oslo" />
          <Field label="Boligtype" value={f.boligtype} onChange={set("boligtype")} options={["Leilighet", "Enebolig", "Rekkehus", "Tomannsbolig", "Hybel"]} />
          <Field label="Eierform" value={f.eierform} onChange={set("eierform")} options={["Selveier", "Borettslag", "Aksjeleilighet", "Andel"]} />
          <Field label="Energimerke" value={f.energimerke} onChange={set("energimerke")} options={["", "A", "B", "C", "D", "E", "F", "G"]} />
          <Field label="Prisantydning" value={f.prisantydning} onChange={set("prisantydning")} type="number" suffix="kr" placeholder="3000000" />
          <Field label="Felleskostnader" value={f.felleskostnader} onChange={set("felleskostnader")} type="number" suffix="kr/mnd" placeholder="3500" />
          <Field label="Fellesgjeld" value={f.fellesgjeld} onChange={set("fellesgjeld")} type="number" suffix="kr" placeholder="0" />
          <Field label="Kommunale avgifter" value={f.municipalFeesPerYear} onChange={set("municipalFeesPerYear")} type="number" suffix="kr/år" placeholder="15000" />
          <Field label="Areal (BRA)" value={f.areal} onChange={set("areal")} type="number" suffix="kvm" placeholder="55" />
          <Field label="Soverom" value={f.soverom} onChange={set("soverom")} type="number" placeholder="2" />
          <Field label="Byggeår" value={f.byggeaar} onChange={set("byggeaar")} type="number" placeholder="1998" />
        </div>
        <div style={{ marginTop: 13 }}>
          <Field label="Beskrivelse / utleiemuligheter" value={f.beskrivelse} onChange={set("beskrivelse")} placeholder="Lim inn relevant tekst fra annonsen" />
        </div>
        <label style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 12, cursor: "pointer", fontSize: 13, color: C.textMid }}>
          <input type="checkbox" checked={f.utleiedel} onChange={(e) => set("utleiedel")(e.target.checked)} />
          Egen utleiedel / hybel / separat inngang
        </label>
      </div>

      {/* AI */}
      <div style={{ ...S.card, marginBottom: 16, borderColor: `${C.purple}40` }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
          <div style={{ fontWeight: 700, fontSize: 13, color: C.purple, display: "flex", alignItems: "center", gap: 7 }}><Sparkles size={15} /> AI-estimerte faktorer</div>
          <button style={btn("ai")} onClick={runAI} disabled={loading}>
            {loading ? <Loader2 size={14} className="spin" /> : <Sparkles size={14} />} {loading ? "Estimerer…" : "Estimer med AI"}
          </button>
        </div>
        {/* AI-leieestimat panel */}
        {(aiNote || aiWarnings.length > 0) && (
          <div style={{ background: `${C.purple}10`, border: `1px solid ${C.purple}30`, borderRadius: 9, padding: "12px 14px", marginBottom: 14 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: (aiNote || aiWarnings.length > 0) ? 8 : 0 }}>
              <Info size={12} color={C.purple} />
              <span style={{ fontWeight: 700, fontSize: 12, color: C.purple }}>AI-leieestimat</span>
              {aiUnsikkerhet && (
                <span style={{ fontSize: 11, fontWeight: 700, borderRadius: 4, padding: "2px 7px",
                  background: aiUnsikkerhet === "lav" ? `${C.green}22` : aiUnsikkerhet === "middels" ? `${C.amber}22` : `${C.red}22`,
                  color: aiUnsikkerhet === "lav" ? C.green : aiUnsikkerhet === "middels" ? C.amber : C.red }}>
                  {aiUnsikkerhet === "lav" ? "Lav usikkerhet" : aiUnsikkerhet === "middels" ? "Middels usikkerhet" : "Høy usikkerhet"}
                </span>
              )}
            </div>
            {aiNote && <div style={{ fontSize: 12, color: C.textMid, lineHeight: 1.55, marginBottom: aiWarnings.length > 0 ? 8 : 0 }}>{aiNote}</div>}
            {aiWarnings.map((w, i) => (
              <div key={i} style={{ fontSize: 11.5, color: C.amber, display: "flex", alignItems: "flex-start", gap: 5, marginTop: 3 }}>
                <span>⚠</span><span>{w}</span>
              </div>
            ))}
          </div>
        )}

        {/* Leievalg-selector */}
        <div style={{ marginBottom: 13 }}>
          <div style={{ fontSize: 11.5, fontWeight: 600, color: C.textSec, marginBottom: 7 }}>Leienivå brukt i beregning</div>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {[["konservativ","Konservativ"], ["sannsynlig","Sannsynlig"], ["optimistisk","Optimistisk"], ["egendefinert","Egendefinert"]].map(([v, l]) => (
              <button key={v} onClick={() => setF(s => ({ ...s, leieValg: v }))}
                style={{ ...btn(f.leieValg === v ? "primary" : "ghost"), fontSize: 12, padding: "5px 11px" }}>
                {l}{f.leieValg === v && f[v === "egendefinert" ? "leieEgendefinert" : v === "konservativ" ? "leieKonservativ" : v === "optimistisk" ? "leieOptimistisk" : "leieSannsynlig"] ? ` — ${Math.round(Number(f[v === "egendefinert" ? "leieEgendefinert" : v === "konservativ" ? "leieKonservativ" : v === "optimistisk" ? "leieOptimistisk" : "leieSannsynlig"]) / 1000)}k` : ""}
              </button>
            ))}
          </div>
          {f.leieValg === "egendefinert" && (
            <div style={{ marginTop: 10, maxWidth: 200 }}>
              <Field label="Egendefinert leie" value={f.leieEgendefinert} onChange={set("leieEgendefinert")} type="number" suffix="kr/mnd" />
            </div>
          )}
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 13 }}>
          <Field label="Leie konservativ" value={f.leieKonservativ} onChange={set("leieKonservativ")} type="number" suffix="kr/mnd" />
          <Field label="Leie sannsynlig" value={f.leieSannsynlig} onChange={set("leieSannsynlig")} type="number" suffix="kr/mnd" />
          <Field label="Leie optimistisk" value={f.leieOptimistisk} onChange={set("leieOptimistisk")} type="number" suffix="kr/mnd" />
          <Field label="Strøm (utleier)" value={f.stromMnd} onChange={set("stromMnd")} type="number" suffix="kr/mnd" />
          <Field label="Vedlikehold" value={f.vedlikeholdAar} onChange={set("vedlikeholdAar")} type="number" suffix="kr/år" />
          <Field label="Forsikring" value={f.forsikringAar} onChange={set("forsikringAar")} type="number" suffix="kr/år" />
          <Field label="Antatt prisvekst" value={f.antattPrisvekst} onChange={set("antattPrisvekst")} type="number" suffix="%/år" />
        </div>
      </div>


      {err && (
        <div style={{ background: `${C.red}10`, border: `1px solid ${C.red}40`, borderRadius: 10, padding: "12px 14px", marginBottom: 12 }}>
          <div style={{ color: C.red, fontSize: 13, display: "flex", alignItems: "center", gap: 7, fontWeight: 600 }}>
            <AlertTriangle size={14} /> {err}
          </div>
          {techError && (
            <div style={{ marginTop: 8 }}>
              <button onClick={() => setShowTech((v) => !v)} style={{ background: "transparent", border: "none", color: C.textSec, fontSize: 11.5, cursor: "pointer", textDecoration: "underline", padding: 0 }}>
                {showTech ? "Skjul teknisk feilmelding" : "Vis teknisk feilmelding"}
              </button>
              {showTech && (
                <pre style={{ marginTop: 8, background: C.bg, border: `1px solid ${C.border}`, borderRadius: 8, padding: 12, fontSize: 11, color: C.textMid, overflow: "auto", whiteSpace: "pre-wrap", fontFamily: "'JetBrains Mono',monospace", maxHeight: 180 }}>{techError}</pre>
              )}
            </div>
          )}
        </div>
      )}
      <div style={{ display: "flex", gap: 10 }}>
        <button style={btn("primary")} onClick={save}>{initial ? "Lagre endringer" : "Legg til i screener"}</button>
        <button style={btn("ghost")} onClick={onCancel}>Avbryt</button>
      </div>
    </div>
  );
}

/* =====================================================================
   DUE DILIGENCE — hjelpekomponenter og rapport
===================================================================== */
const rcol = (level) => level === "low" ? C.green : level === "high" ? C.red : C.amber;
const rlabel = (level) => level === "low" ? "LAV RISIKO" : level === "high" ? "HØY RISIKO" : "MIDDELS RISIKO";

function RiskPill({ level }) {
  const c = rcol(level || "medium");
  return <span style={{ ...tag(c), fontSize: 11, padding: "3px 10px" }}>{rlabel(level)}</span>;
}

function DDCard({ title, icon, borderColor, children }) {
  return (
    <div style={{ ...S.card, marginBottom: 12, borderColor: borderColor || C.border }}>
      <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 12, display: "flex", alignItems: "center", gap: 8 }}>
        {icon} {title}
      </div>
      {children}
    </div>
  );
}

function FindingRow({ category, description, severity }) {
  const c = rcol(severity || "medium");
  return (
    <div style={{ display: "flex", gap: 10, padding: "8px 0", borderBottom: `1px solid ${C.border}40`, alignItems: "flex-start" }}>
      <div style={{ width: 7, height: 7, borderRadius: "50%", background: c, marginTop: 5, flexShrink: 0 }} />
      <div style={{ flex: 1 }}>
        {category && <span style={{ fontSize: 10.5, fontWeight: 700, color: c, textTransform: "uppercase", letterSpacing: ".05em", marginRight: 8 }}>{category}</span>}
        <span style={{ fontSize: 12.5, color: C.textMid, lineHeight: 1.5 }}>{description}</span>
      </div>
    </div>
  );
}

function DueDiligenceReport({ dd }) {
  if (!dd) return (
    <div style={{ padding: 52, textAlign: "center", color: C.textSec }}>
      <FileText size={40} style={{ opacity: 0.25, marginBottom: 14, display: "block", margin: "0 auto 14px" }} />
      <div style={{ fontSize: 15, fontWeight: 600, marginBottom: 8, color: C.textMid }}>Ingen due diligence-analyse</div>
      <div style={{ fontSize: 13, maxWidth: 380, margin: "0 auto", lineHeight: 1.6 }}>
        Rediger boligen og last opp eiendomsdokumenter (salgsoppgave, tilstandsrapport, borettslagsdokumenter) under seksjonen «Due Diligence» for å generere full investor-rapport.
      </div>
    </div>
  );

  const scoreTotal = dd.investmentScore?.total;
  const scoreCol = scoreColor(scoreTotal || 50);
  const comps = dd.investmentScore?.components || {};
  const compList = [
    ["cashFlowPotential",  "Kontantstrømpotensial"],
    ["rentalPotential",    "Leiepotensial"],
    ["technicalCondition", "Teknisk tilstand"],
    ["legalCondition",     "Juridisk forhold"],
    ["hoaHealth",          "Borettslag / Sameie"],
    ["futureCosts",        "Fremtidige kostnader"],
    ["location",           "Beliggenhet"],
    ["purchasePrice",      "Kjøpspris"],
  ];

  const rentalStatusColor = dd.rentalPotential?.status === "existing" ? C.green
    : dd.rentalPotential?.status === "potential" ? C.teal : C.textSec;
  const rentalStatusLabel = dd.rentalPotential?.status === "existing" ? "EKSISTERENDE UTLEIE"
    : dd.rentalPotential?.status === "potential" ? "POTENSIAL" : "INGEN";

  return (
    <div>
      {/* ── Topp: Score + Risikodashboard ───────────────────── */}
      <div style={{ display: "grid", gridTemplateColumns: "220px 1fr", gap: 14, marginBottom: 14 }}>
        <div style={{ ...S.card, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: "22px 18px" }}>
          <div style={S.label}>DD Investeringsscore</div>
          <div style={{ fontSize: 54, fontWeight: 800, color: scoreCol, fontFamily: "'JetBrains Mono',monospace", lineHeight: 1.1 }}>
            {scoreTotal ?? "–"}
          </div>
          <div style={{ fontSize: 12, color: C.textSec, marginBottom: 10 }}>/ 100</div>
          {dd.investmentScore?.reasoning && (
            <div style={{ fontSize: 11.5, color: C.textMid, lineHeight: 1.55, textAlign: "center" }}>
              {dd.investmentScore.reasoning}
            </div>
          )}
        </div>

        <div style={S.card}>
          <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 12 }}>Risikodashboard</div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginBottom: 10 }}>
            {[
              { label: "Teknisk",          level: dd.technicalRisk?.level,  icon: <Wrench size={12} /> },
              { label: "Juridisk",         level: dd.legalRisk?.level,      icon: <Shield size={12} /> },
              { label: "Renovering",       level: dd.renovationRisk?.level, icon: <Wrench size={12} /> },
              { label: "Borettslag/Sameie",level: dd.hoaRisk?.level,        icon: <Users size={12} /> },
            ].map((r) => {
              const c = rcol(r.level || "medium");
              return (
                <div key={r.label} style={{ background: `${c}0d`, border: `1px solid ${c}28`, borderRadius: 9, padding: "9px 12px", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <span style={{ fontSize: 12, color: C.textMid, display: "flex", alignItems: "center", gap: 5 }}>{r.icon} {r.label}</span>
                  <RiskPill level={r.level} />
                </div>
              );
            })}
          </div>

          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {dd.futureCostWarnings?.length > 0 && (
              <div style={{ padding: "6px 11px", background: `${C.amber}10`, border: `1px solid ${C.amber}30`, borderRadius: 7, fontSize: 12, color: C.amber, display: "flex", alignItems: "center", gap: 6 }}>
                <AlertTriangle size={12} /> {dd.futureCostWarnings.length} skjulte kostnadsvarsler
              </div>
            )}
            {dd.rentalPotential && (
              <div style={{ padding: "6px 11px", background: `${rentalStatusColor}10`, border: `1px solid ${rentalStatusColor}30`, borderRadius: 7, fontSize: 12, color: rentalStatusColor, display: "flex", alignItems: "center", gap: 6 }}>
                <TrendingUp size={12} /> Leiepotensial: {rentalStatusLabel} ({dd.rentalPotential.score}/100)
              </div>
            )}
            {dd.questionsToBroker?.length > 0 && (
              <div style={{ padding: "6px 11px", background: `${C.purple}10`, border: `1px solid ${C.purple}30`, borderRadius: 7, fontSize: 12, color: C.purple, display: "flex", alignItems: "center", gap: 6 }}>
                <ClipboardList size={12} /> {dd.questionsToBroker.length} spørsmål til megler
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ── Investeringsscore – komponenter ─────────────────── */}
      {Object.keys(comps).length > 0 && (
        <DDCard title="Investeringsscore – komponenter" icon={<BarChart2 size={14} color={scoreCol} />}>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
            {compList.map(([k, label]) => {
              const c = comps[k]; if (!c) return null;
              const col = scoreColor(c.score);
              return (
                <div key={k} style={{ background: C.surface, borderRadius: 8, padding: "9px 11px", border: `1px solid ${C.border}` }}>
                  <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}>
                    <span style={{ fontSize: 12, color: C.textMid }}>{label}</span>
                    <span style={{ fontSize: 13, fontWeight: 700, color: col, fontFamily: "'JetBrains Mono',monospace" }}>{c.score}</span>
                  </div>
                  <div style={{ height: 3, background: C.border, borderRadius: 2, overflow: "hidden", marginBottom: 5 }}>
                    <div style={{ width: `${clamp(c.score, 0, 100)}%`, height: "100%", background: col }} />
                  </div>
                  {c.reasoning && <div style={{ fontSize: 11, color: C.textSec, lineHeight: 1.45 }}>{c.reasoning}</div>}
                </div>
              );
            })}
          </div>
        </DDCard>
      )}

      {/* ── Investeringssammendrag ───────────────────────────── */}
      {dd.investmentSummary?.length > 0 && (
        <DDCard title="Investeringssammendrag" icon={<ClipboardList size={14} color={C.blue} />}>
          <ul style={{ margin: 0, padding: "0 0 0 20px", listStyle: "disc" }}>
            {dd.investmentSummary.map((b, i) => (
              <li key={i} style={{ fontSize: 13, color: C.textMid, lineHeight: 1.65, marginBottom: 5 }}>{b}</li>
            ))}
          </ul>
        </DDCard>
      )}

      {/* ── Teknisk risiko ───────────────────────────────────── */}
      {dd.technicalRisk && (
        <DDCard title="Teknisk risiko" icon={<Wrench size={14} color={rcol(dd.technicalRisk.level)} />} borderColor={`${rcol(dd.technicalRisk.level)}35`}>
          <div style={{ display: "flex", alignItems: "flex-start", gap: 12, marginBottom: 12, flexWrap: "wrap" }}>
            <RiskPill level={dd.technicalRisk.level} />
            {dd.technicalRisk.explanation && (
              <span style={{ fontSize: 12.5, color: C.textMid, lineHeight: 1.55, flex: 1 }}>{dd.technicalRisk.explanation}</span>
            )}
          </div>
          {dd.technicalRisk.findings?.map((f, i) => (
            <FindingRow key={i} category={f.category} description={f.description} severity={f.severity} />
          ))}
          {!dd.technicalRisk.findings?.length && <div style={{ fontSize: 12.5, color: C.textSec }}>Ingen spesifikke tekniske funn registrert.</div>}
        </DDCard>
      )}

      {/* ── Renoveringsrisiko ────────────────────────────────── */}
      {dd.renovationRisk && (
        <DDCard title="Renoveringsrisiko og fremtidige investeringsbehov" icon={<Wrench size={14} color={rcol(dd.renovationRisk.level)} />} borderColor={`${rcol(dd.renovationRisk.level)}35`}>
          <div style={{ display: "flex", alignItems: "flex-start", gap: 12, marginBottom: 12, flexWrap: "wrap" }}>
            <RiskPill level={dd.renovationRisk.level} />
            {dd.renovationRisk.explanation && (
              <span style={{ fontSize: 12.5, color: C.textMid, lineHeight: 1.55, flex: 1 }}>{dd.renovationRisk.explanation}</span>
            )}
          </div>
          {dd.renovationRisk.items?.map((item, i) => (
            <div key={i} style={{ padding: "10px 0", borderBottom: `1px solid ${C.border}40` }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 3 }}>
                <span style={{ fontSize: 13, fontWeight: 600, color: C.text }}>{item.item}</span>
                {item.estimatedCost && (
                  <span style={{ fontSize: 12, color: C.amber, fontFamily: "'JetBrains Mono',monospace", fontWeight: 700 }}>{item.estimatedCost}</span>
                )}
              </div>
              <div style={{ fontSize: 11.5, color: C.textSec, marginBottom: 2 }}>Tidshorisont: {item.timeline}</div>
              {item.reasoning && <div style={{ fontSize: 12, color: C.textMid, lineHeight: 1.5 }}>{item.reasoning}</div>}
            </div>
          ))}
          {!dd.renovationRisk.items?.length && <div style={{ fontSize: 12.5, color: C.textSec }}>Ingen vesentlige renoveringsprosjekter identifisert.</div>}
        </DDCard>
      )}

      {/* ── Juridisk risiko ─────────────────────────────────── */}
      {dd.legalRisk && (
        <DDCard title="Juridisk risiko" icon={<Shield size={14} color={rcol(dd.legalRisk.level)} />} borderColor={`${rcol(dd.legalRisk.level)}35`}>
          <div style={{ display: "flex", alignItems: "flex-start", gap: 12, marginBottom: 12, flexWrap: "wrap" }}>
            <RiskPill level={dd.legalRisk.level} />
            {dd.legalRisk.explanation && (
              <span style={{ fontSize: 12.5, color: C.textMid, lineHeight: 1.55, flex: 1 }}>{dd.legalRisk.explanation}</span>
            )}
          </div>
          {dd.legalRisk.findings?.map((f, i) => (
            <FindingRow key={i} category={f.issue} description={f.description} severity={f.severity} />
          ))}
          {!dd.legalRisk.findings?.length && <div style={{ fontSize: 12.5, color: C.textSec }}>Ingen juridiske problemstillinger identifisert.</div>}
        </DDCard>
      )}

      {/* ── Borettslag / Sameie ──────────────────────────────── */}
      {dd.hoaRisk && (
        <DDCard title="Borettslag / Sameie" icon={<Users size={14} color={rcol(dd.hoaRisk.level)} />} borderColor={`${rcol(dd.hoaRisk.level)}35`}>
          <div style={{ display: "flex", alignItems: "flex-start", gap: 12, marginBottom: 12, flexWrap: "wrap" }}>
            <RiskPill level={dd.hoaRisk.level} />
            {dd.hoaRisk.explanation && (
              <span style={{ fontSize: 12.5, color: C.textMid, lineHeight: 1.55, flex: 1 }}>{dd.hoaRisk.explanation}</span>
            )}
          </div>
          {(dd.hoaRisk.sharedDebt || dd.hoaRisk.sharedCosts || dd.hoaRisk.reserveFund) && (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 8, marginBottom: 12 }}>
              {dd.hoaRisk.sharedDebt != null && (
                <div style={{ background: C.surface, borderRadius: 8, padding: "8px 11px", border: `1px solid ${C.border}` }}>
                  <div style={S.label}>Fellesgjeld</div>
                  <div style={{ fontSize: 15, fontWeight: 700, fontFamily: "'JetBrains Mono',monospace", color: dd.hoaRisk.sharedDebt > 500000 ? C.amber : C.text }}>{fmt.kr(dd.hoaRisk.sharedDebt)}</div>
                </div>
              )}
              {dd.hoaRisk.sharedCosts != null && (
                <div style={{ background: C.surface, borderRadius: 8, padding: "8px 11px", border: `1px solid ${C.border}` }}>
                  <div style={S.label}>Felleskostnader</div>
                  <div style={{ fontSize: 15, fontWeight: 700, fontFamily: "'JetBrains Mono',monospace" }}>{fmt.kr(dd.hoaRisk.sharedCosts)}<span style={{ fontSize: 11, color: C.textSec }}>/mnd</span></div>
                </div>
              )}
              {dd.hoaRisk.reserveFund != null && (
                <div style={{ background: C.surface, borderRadius: 8, padding: "8px 11px", border: `1px solid ${C.border}` }}>
                  <div style={S.label}>Reservefond</div>
                  <div style={{ fontSize: 15, fontWeight: 700, fontFamily: "'JetBrains Mono',monospace", color: dd.hoaRisk.reserveFund > 100000 ? C.green : C.amber }}>{fmt.kr(dd.hoaRisk.reserveFund)}</div>
                </div>
              )}
            </div>
          )}
          {dd.hoaRisk.plannedProjects?.length > 0 && (
            <div style={{ marginBottom: 10 }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: C.textSec, textTransform: "uppercase", letterSpacing: ".06em", marginBottom: 6 }}>Planlagte prosjekter</div>
              {dd.hoaRisk.plannedProjects.map((proj, i) => (
                <div key={i} style={{ fontSize: 12.5, color: C.amber, padding: "3px 0", display: "flex", gap: 7, alignItems: "center" }}>
                  <ChevronRight size={11} style={{ flexShrink: 0 }} /> {proj}
                </div>
              ))}
            </div>
          )}
          {dd.hoaRisk.findings?.map((f, i) => (
            <FindingRow key={i} category={f.issue} description={f.description} severity={f.severity} />
          ))}
        </DDCard>
      )}

      {/* ── Skjulte fremtidige kostnader ────────────────────── */}
      {dd.futureCostWarnings?.length > 0 && (
        <DDCard title="Skjulte fremtidige kostnader" icon={<AlertTriangle size={14} color={C.amber} />} borderColor={`${C.amber}35`}>
          {dd.futureCostWarnings.map((w, i) => (
            <div key={i} style={{ background: `${C.amber}09`, border: `1px solid ${C.amber}22`, borderRadius: 9, padding: "10px 13px", marginBottom: 8 }}>
              <div style={{ fontSize: 13, fontWeight: 600, color: C.text, marginBottom: 3 }}>{w.description}</div>
              {w.impact && <div style={{ fontSize: 12.5, color: C.textMid, marginBottom: 3, lineHeight: 1.5 }}>{w.impact}</div>}
              {w.estimatedCost && (
                <div style={{ fontSize: 12, color: C.amber, fontWeight: 700 }}>Estimert kostnad: {w.estimatedCost}</div>
              )}
            </div>
          ))}
        </DDCard>
      )}

      {/* ── Leiepotensial ───────────────────────────────────── */}
      {dd.rentalPotential && (
        <DDCard title="Leiepotensial" icon={<TrendingUp size={14} color={rentalStatusColor} />}>
          <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 10, flexWrap: "wrap" }}>
            <span style={{ ...tag(rentalStatusColor), fontSize: 11.5, padding: "3px 11px" }}>{rentalStatusLabel}</span>
            <span style={{ fontSize: 12.5, color: C.textMid }}>
              Potensial-score: <b style={{ color: scoreColor(dd.rentalPotential.score), fontFamily: "'JetBrains Mono',monospace" }}>{dd.rentalPotential.score}/100</b>
            </span>
          </div>
          {dd.rentalPotential.reasoning && (
            <div style={{ fontSize: 12.5, color: C.textMid, lineHeight: 1.6, marginBottom: 10 }}>{dd.rentalPotential.reasoning}</div>
          )}
          {dd.rentalPotential.opportunities?.map((o, i) => (
            <div key={i} style={{ fontSize: 12.5, color: C.teal, padding: "3px 0", display: "flex", gap: 7, alignItems: "center" }}>
              <CheckCircle size={11} style={{ flexShrink: 0 }} /> {o}
            </div>
          ))}
        </DDCard>
      )}

      {/* ── Spørsmål til megler ──────────────────────────────── */}
      {dd.questionsToBroker?.length > 0 && (
        <DDCard title="Spørsmål til megler før bud" icon={<ClipboardList size={14} color={C.purple} />} borderColor={`${C.purple}35`}>
          <div>
            {dd.questionsToBroker.map((q, i) => (
              <div key={i} style={{ display: "flex", gap: 10, padding: "8px 0", borderBottom: `1px solid ${C.border}40`, alignItems: "flex-start" }}>
                <span style={{ fontSize: 11, fontWeight: 700, color: C.purple, fontFamily: "'JetBrains Mono',monospace", minWidth: 24, flexShrink: 0 }}>{i + 1}.</span>
                <span style={{ fontSize: 12.5, color: C.textMid, lineHeight: 1.55 }}>{q}</span>
              </div>
            ))}
          </div>
        </DDCard>
      )}

      <div style={{ marginTop: 8, padding: "10px 14px", background: C.surface, borderRadius: 10, border: `1px solid ${C.border}`, fontSize: 11.5, color: C.textSec }}>
        {dd.documentsAnalyzed?.length > 0 && (
          <div style={{ marginBottom: dd._stats ? 6 : 0 }}>
            <FileText size={11} style={{ display: "inline", verticalAlign: "middle", marginRight: 5 }} />
            Analysert: {dd.documentsAnalyzed.join(" · ")}
          </div>
        )}
        {dd._stats && (
          <div style={{ display: "flex", gap: 16, flexWrap: "wrap", alignItems: "center" }}>
            {dd._stats.fromCache ? (
              <span style={{ color: C.teal, fontWeight: 600 }}>✓ Fra cache — 0 tokens brukt · 0 kr</span>
            ) : (
              <>
                <span>🔢 {(dd._stats.inputTokens || 0).toLocaleString("no-NO")} inn / {(dd._stats.outputTokens || 0).toLocaleString("no-NO")} ut tokens</span>
                <span>💰 Est. <b style={{ color: C.text }}>kr {dd._stats.nok?.toFixed(2) ?? "–"}</b> (${dd._stats.usd?.toFixed(4) ?? "–"})</span>
                {dd._stats.reduction > 0 && (
                  <span style={{ color: C.green }}>📉 {dd._stats.reduction}% token-reduksjon</span>
                )}
                {dd._stats.rawChars > 0 && (
                  <span>{(dd._stats.rawChars / 1000).toFixed(0)}k → {(dd._stats.sentChars / 1000).toFixed(0)}k tegn sendt</span>
                )}
                <span>📡 {dd._stats.requests ?? 1} Claude-kall</span>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/* =====================================================================
   ÅR-FOR-ÅR PROJEKSJON  (konfigurerbar horisont, standard 30 år)
===================================================================== */
function calcYearTable(p, m, s) {
  const prisantydning = Number(p.prisantydning) || 0;
  const fellesgjeld = Number(p.fellesgjeld) || 0;
  const totalKjopesum = prisantydning + fellesgjeld;

  const rente = (p.rente_pst !== "" && p.rente_pst != null) ? Number(p.rente_pst) : (s.rente || 5);
  const loanTermYears = (p.nedbetalingstid_ar !== "" && p.nedbetalingstid_ar != null) ? Number(p.nedbetalingstid_ar) : (s.nedbetalingstid || 25);
  const kpiLeie = (p.kpi_leie_pst !== "" && p.kpi_leie_pst != null) ? Number(p.kpi_leie_pst) : 3;
  const kpiBoligpris = (p.kpi_boligpris_pst !== "" && p.kpi_boligpris_pst != null) ? Number(p.kpi_boligpris_pst) : (s.antattPrisvekst || 3);
  const skattesats = (s.skattesats != null ? s.skattesats : 22) / 100;
  const projeksjonsaar = Math.min(Math.max(loanTermYears || Number(s.projeksjonsaar) || 30, 1), 50);
  const maxAllowedLTV = (s.maxAllowedLTV ?? 85) / 100;
  const purchaseYear = new Date().getFullYear();

  const erSelveier = p.eierform === "Selveier";
  const dokumentavgift = erSelveier ? prisantydning * 0.025 : 0;
  const tinglysing = erSelveier ? 1280 : 480;
  const kjopskostnader = dokumentavgift + tinglysing;

  // Start EK priority: kr override → % override → 10% default
  let egenkapitalInnskudd, ekProsent;
  if (p.egenkapital_kr !== "" && p.egenkapital_kr != null && Number(p.egenkapital_kr) > 0) {
    egenkapitalInnskudd = Number(p.egenkapital_kr);
    ekProsent = prisantydning > 0 ? (egenkapitalInnskudd / prisantydning) * 100 : 0;
  } else if (p.egenkapital_pst !== "" && p.egenkapital_pst != null) {
    ekProsent = Number(p.egenkapital_pst);
    egenkapitalInnskudd = prisantydning * (ekProsent / 100);
  } else {
    ekProsent = 10;
    egenkapitalInnskudd = prisantydning * 0.10;
  }
  const privatLaan = prisantydning - egenkapitalInnskudd;

  const monthlyRate = rente / 100 / 12;
  const nPeriods = loanTermYears * 12;
  const terminbelop = (monthlyRate > 0 && nPeriods > 0)
    ? privatLaan * (monthlyRate * Math.pow(1 + monthlyRate, nPeriods)) / (Math.pow(1 + monthlyRate, nPeriods) - 1)
    : (nPeriods > 0 ? privatLaan / nPeriods : 0);
  const annualPayment = terminbelop * 12;

  const totalOpexMnd =
    (Number(p.felleskostnader) || 0) +
    (Number(p.vedlikeholdAar) || 0) / 12 +
    (Number(p.forsikringAar) || 0) / 12 +
    (Number(p.stromMnd) || 0) +
    (Number(p.municipalFeesPerYear) || 0) / 12 +
    (Number(p.internett_mnd) || 0) +
    (Number(p.diverse_mnd) || 0);
  const annualOpex = totalOpexMnd * 12;

  const baseMonthlyRent = getEffectiveRent(p);

  // Year 0: purchase snapshot + projected first-year cashflow
  const yr0Gross = baseMonthlyRent * 12;
  const yr0Surplus = yr0Gross - annualOpex;
  const yr0TaxOnSurplus = yr0Surplus > 0 ? yr0Surplus * skattesats : 0;
  let yr0Int = 0, yr0Pri = 0, tempL0 = privatLaan;
  for (let mo = 0; mo < 12; mo++) {
    const i = tempL0 * monthlyRate; const pr = Math.max(0, Math.min(terminbelop - i, tempL0));
    yr0Int += i; yr0Pri += pr; tempL0 = Math.max(0, tempL0 - pr);
  }
  const yr0IntDeduction = yr0Int * skattesats;
  const yr0NetRent = yr0Surplus + yr0IntDeduction - yr0TaxOnSurplus;
  const yr0CashFlow = yr0NetRent - annualPayment;
  const yr0TotalDebt = privatLaan + fellesgjeld;
  const yr0EK = totalKjopesum - yr0TotalDebt;
  const yr0LTV = totalKjopesum > 0 ? (yr0TotalDebt / totalKjopesum) * 100 : 0;
  const yr0EKRatio = totalKjopesum > 0 ? (yr0EK / totalKjopesum) * 100 : 0;
  const yr0BruttoYield = totalKjopesum > 0 ? (yr0Gross / totalKjopesum) * 100 : 0;

  const table = [{
    year: 0, calendarYear: purchaseYear,
    propertyValue: Math.round(totalKjopesum),
    remainingDebt: Math.round(yr0TotalDebt),
    ltv: Math.round(yr0LTV * 10) / 10,
    equityInProperty: Math.round(yr0EK),
    equityRatio: Math.round(yr0EKRatio * 10) / 10,
    startkapital: Math.round(egenkapitalInnskudd),
    opparbeidetEK: 0,
    grossAnnualRent: Math.round(yr0Gross),
    annualOpex: Math.round(annualOpex),
    annualNetRentAfterTaxEffects: Math.round(yr0NetRent),
    annualInterest: Math.round(yr0Int),
    annualPrincipal: Math.round(yr0Pri),
    annualMortgagePayment: Math.round(annualPayment),
    annualCashFlow: Math.round(yr0CashFlow),
    annualEquityGrowth: 0,
    releasableEquity: Math.round(Math.max(0, totalKjopesum * maxAllowedLTV - yr0TotalDebt)),
    bruttoyield: Math.round(yr0BruttoYield * 10) / 10,
  }];

  let remainingPrivatLaan = privatLaan;

  for (let year = 1; year <= projeksjonsaar; year++) {
    const monthlyRent = baseMonthlyRent * Math.pow(1 + kpiLeie / 100, year - 1);
    const grossAnnualRent = monthlyRent * 12;

    let yearlyInterest = 0, yearlyPrincipal = 0;
    for (let mo = 0; mo < 12; mo++) {
      const interest = remainingPrivatLaan * monthlyRate;
      const principal = Math.max(0, Math.min(terminbelop - interest, remainingPrivatLaan));
      yearlyInterest += interest;
      yearlyPrincipal += principal;
      remainingPrivatLaan = Math.max(0, remainingPrivatLaan - principal);
    }

    const propertyValue = totalKjopesum * Math.pow(1 + kpiBoligpris / 100, year);
    const prevPropertyValue = totalKjopesum * Math.pow(1 + kpiBoligpris / 100, year - 1);
    const appreciation = propertyValue - prevPropertyValue;
    const totalRemainingDebt = remainingPrivatLaan + fellesgjeld;
    const equityInProperty = propertyValue - totalRemainingDebt;
    const ltv = propertyValue > 0 ? (totalRemainingDebt / propertyValue) * 100 : 0;
    const equityRatio = propertyValue > 0 ? (equityInProperty / propertyValue) * 100 : 0;
    const opparbeidetEK = equityInProperty - egenkapitalInnskudd;
    const bruttoyield = totalKjopesum > 0 ? (grossAnnualRent / totalKjopesum) * 100 : 0;

    const rentalSurplusAar = grossAnnualRent - annualOpex;
    const taxOnRentalSurplus = rentalSurplusAar > 0 ? rentalSurplusAar * skattesats : 0;
    const annualInterestTaxDeduction = yearlyInterest * skattesats;
    const netTaxEffect = annualInterestTaxDeduction - taxOnRentalSurplus;
    const annualNetRentAfterTaxEffects = rentalSurplusAar + netTaxEffect;
    const annualCashFlow = annualNetRentAfterTaxEffects - annualPayment;
    const annualEquityGrowth = yearlyPrincipal + appreciation;
    const releasableEquity = Math.max(0, propertyValue * maxAllowedLTV - totalRemainingDebt);

    table.push({
      year,
      calendarYear: purchaseYear + year,
      propertyValue: Math.round(propertyValue),
      remainingDebt: Math.round(totalRemainingDebt),
      ltv: Math.round(ltv * 10) / 10,
      equityInProperty: Math.round(equityInProperty),
      equityRatio: Math.round(equityRatio * 10) / 10,
      startkapital: Math.round(egenkapitalInnskudd),
      opparbeidetEK: Math.round(opparbeidetEK),
      grossAnnualRent: Math.round(grossAnnualRent),
      annualOpex: Math.round(annualOpex),
      annualNetRentAfterTaxEffects: Math.round(annualNetRentAfterTaxEffects),
      annualInterest: Math.round(yearlyInterest),
      annualPrincipal: Math.round(yearlyPrincipal),
      annualMortgagePayment: Math.round(annualPayment),
      annualCashFlow: Math.round(annualCashFlow),
      annualEquityGrowth: Math.round(annualEquityGrowth),
      releasableEquity: Math.round(releasableEquity),
      bruttoyield: Math.round(bruttoyield * 10) / 10,
      taxOnRentalSurplus: Math.round(taxOnRentalSurplus),
      annualInterestTaxDeduction: Math.round(annualInterestTaxDeduction),
      netTaxEffect: Math.round(netTaxEffect),
    });
  }
  return table;
}

/* =====================================================================
   MÅNEDSTABELL  —  full måned-for-måned amortisering
===================================================================== */
function calcMonthTable(p, s) {
  const prisantydning = Number(p.prisantydning) || 0;
  const fellesgjeld = Number(p.fellesgjeld) || 0;
  const totalKjopesum = prisantydning + fellesgjeld;
  const rente = (p.rente_pst !== "" && p.rente_pst != null) ? Number(p.rente_pst) : (s.rente || 5);
  const loanTermYears = (p.nedbetalingstid_ar !== "" && p.nedbetalingstid_ar != null) ? Number(p.nedbetalingstid_ar) : (s.nedbetalingstid || 25);
  const kpiLeie = (p.kpi_leie_pst !== "" && p.kpi_leie_pst != null) ? Number(p.kpi_leie_pst) : 3;
  const kpiBoligpris = (p.kpi_boligpris_pst !== "" && p.kpi_boligpris_pst != null) ? Number(p.kpi_boligpris_pst) : (s.antattPrisvekst || 3);
  const skattesats = (s.skattesats != null ? s.skattesats : 22) / 100;

  let egenkapitalInnskudd;
  if (p.egenkapital_kr !== "" && p.egenkapital_kr != null && Number(p.egenkapital_kr) > 0) {
    egenkapitalInnskudd = Number(p.egenkapital_kr);
  } else if (p.egenkapital_pst !== "" && p.egenkapital_pst != null) {
    egenkapitalInnskudd = prisantydning * (Number(p.egenkapital_pst) / 100);
  } else {
    egenkapitalInnskudd = prisantydning * 0.10;
  }
  const privatLaan = prisantydning - egenkapitalInnskudd;
  const monthlyRate = rente / 100 / 12;
  const nPeriods = loanTermYears * 12;
  const terminbelop = (monthlyRate > 0 && nPeriods > 0)
    ? privatLaan * (monthlyRate * Math.pow(1 + monthlyRate, nPeriods)) / (Math.pow(1 + monthlyRate, nPeriods) - 1)
    : (nPeriods > 0 ? privatLaan / nPeriods : 0);

  const felleskostnaderMnd = Number(p.felleskostnader) || 0;
  const vedlikeholdMnd = (Number(p.vedlikeholdAar) || 0) / 12;
  const forsikringMnd = (Number(p.forsikringAar) || 0) / 12;
  const stromMnd = Number(p.stromMnd) || 0;
  const municipalFeesMnd = (Number(p.municipalFeesPerYear) || 0) / 12;
  const internettMnd = Number(p.internett_mnd) || 0;
  const diverseMnd = Number(p.diverse_mnd) || 0;
  const totalOpexMnd = felleskostnaderMnd + vedlikeholdMnd + forsikringMnd + stromMnd + municipalFeesMnd + internettMnd + diverseMnd;
  const baseMonthlyRent = getEffectiveRent(p);
  const otherOpexMnd = stromMnd + internettMnd + diverseMnd;

  const now = new Date();
  const monthNames = ["jan","feb","mar","apr","mai","jun","jul","aug","sep","okt","nov","des"];
  let remaining = privatLaan;
  const rows = [];

  for (let mo = 1; mo <= nPeriods; mo++) {
    const yearIdx = Math.floor((mo - 1) / 12);
    const monthlyRent = baseMonthlyRent * Math.pow(1 + kpiLeie / 100, yearIdx);
    const interest = remaining * monthlyRate;
    const principal = Math.max(0, Math.min(terminbelop - interest, remaining));
    remaining = Math.max(0, remaining - principal);

    const propertyValue = totalKjopesum * Math.pow(1 + kpiBoligpris / 100, mo / 12);
    const totalDebt = remaining + fellesgjeld;
    const equity = propertyValue - totalDebt;
    const opparbeidetEK = equity - egenkapitalInnskudd;
    const ltv = propertyValue > 0 ? (totalDebt / propertyValue) * 100 : 0;
    const ekRatio = propertyValue > 0 ? (equity / propertyValue) * 100 : 0;

    const monthlySurplus = monthlyRent - totalOpexMnd;
    const monthlyTaxOnSurplus = monthlySurplus > 0 ? monthlySurplus * skattesats : 0;
    const monthlyInterestDeduction = interest * skattesats;
    const monthlyNetTaxEffect = monthlyInterestDeduction - monthlyTaxOnSurplus;
    const netMonthlyRentAfterTax = monthlySurplus + monthlyNetTaxEffect;
    const cashFlow = netMonthlyRentAfterTax - terminbelop;
    const cashFlowBeforeTax = monthlySurplus - terminbelop;

    const d = new Date(now.getFullYear(), now.getMonth() + mo - 1, 1);
    rows.push({
      month: mo, year: yearIdx + 1,
      period: `${monthNames[d.getMonth()]} ${d.getFullYear()}`,
      grossMonthlyRent: Math.round(monthlyRent),
      felleskostnaderMnd: Math.round(felleskostnaderMnd),
      municipalFeesMnd: Math.round(municipalFeesMnd),
      forsikringMnd: Math.round(forsikringMnd),
      vedlikeholdMnd: Math.round(vedlikeholdMnd),
      otherOpexMnd: Math.round(otherOpexMnd),
      totalOpexMnd: Math.round(totalOpexMnd),
      netMonthlyRent: Math.round(monthlySurplus),
      interest: Math.round(interest),
      principal: Math.round(principal),
      terminbelop: Math.round(terminbelop),
      remainingDebt: Math.round(totalDebt),
      propertyValue: Math.round(propertyValue),
      startkapital: Math.round(egenkapitalInnskudd),
      equity: Math.round(equity),
      opparbeidetEK: Math.round(opparbeidetEK),
      ltv: Math.round(ltv * 10) / 10,
      ekRatio: Math.round(ekRatio * 10) / 10,
      cashFlowBeforeTax: Math.round(cashFlowBeforeTax),
      taxEffect: Math.round(monthlyNetTaxEffect),
      cashFlow: Math.round(cashFlow),
      egenbetaling: Math.round(Math.max(0, -cashFlow)),
      tenantCoverage: terminbelop > 0 ? Math.round((netMonthlyRentAfterTax / terminbelop) * 1000) / 10 : 0,
    });
  }
  return rows;
}

/* =====================================================================
   DETALJKALKULATOR  —  Excel-modell med skatt og per-objekt overrides
===================================================================== */
function calcDetailMetrics(p, s) {
  const prisantydning = Number(p.prisantydning) || 0;
  const fellesgjeld = Number(p.fellesgjeld) || 0;
  const felleskostnader = Number(p.felleskostnader) || 0;
  const totalKjopesum = prisantydning + fellesgjeld;

  const rente = (p.rente_pst !== "" && p.rente_pst != null) ? Number(p.rente_pst) : (s.rente || 5);
  const loanTermYears = (p.nedbetalingstid_ar !== "" && p.nedbetalingstid_ar != null) ? Number(p.nedbetalingstid_ar) : (s.nedbetalingstid || 25);
  const kpiBoligpris = (p.kpi_boligpris_pst !== "" && p.kpi_boligpris_pst != null) ? Number(p.kpi_boligpris_pst) : (s.antattPrisvekst || 3);
  const skattesats = (s.skattesats != null ? s.skattesats : 22) / 100;
  const maxAllowedLTV = (s.maxAllowedLTV ?? 85) / 100;

  const erSelveier = p.eierform === "Selveier";
  const dokumentavgift = erSelveier ? prisantydning * 0.025 : 0;
  const tinglysing = erSelveier ? 1280 : 480;
  const kjopskostnader = dokumentavgift + tinglysing;

  // Start EK priority: kr override → % override → 10% default
  let egenkapitalInnskudd, ekProsent;
  if (p.egenkapital_kr !== "" && p.egenkapital_kr != null && Number(p.egenkapital_kr) > 0) {
    egenkapitalInnskudd = Number(p.egenkapital_kr);
    ekProsent = prisantydning > 0 ? (egenkapitalInnskudd / prisantydning) * 100 : 0;
  } else if (p.egenkapital_pst !== "" && p.egenkapital_pst != null) {
    ekProsent = Number(p.egenkapital_pst);
    egenkapitalInnskudd = prisantydning * (ekProsent / 100);
  } else {
    ekProsent = 10;
    egenkapitalInnskudd = prisantydning * 0.10;
  }
  const investertEK = egenkapitalInnskudd + kjopskostnader;
  const privatLaan = prisantydning - egenkapitalInnskudd;
  const totalGjeld = privatLaan + fellesgjeld;
  const ltv = totalKjopesum > 0 ? (totalGjeld / totalKjopesum) * 100 : 0;

  const monthlyRate = rente / 100 / 12;
  const nPeriods = loanTermYears * 12;
  const terminbelop = (monthlyRate > 0 && nPeriods > 0)
    ? privatLaan * (monthlyRate * Math.pow(1 + monthlyRate, nPeriods)) / (Math.pow(1 + monthlyRate, nPeriods) - 1)
    : (nPeriods > 0 ? privatLaan / nPeriods : 0);
  const renterMnd = privatLaan * monthlyRate;
  const avdragMnd = terminbelop - renterMnd;

  // Amortisation loop — needed for accurate year-1 interest and principal
  let remainingDebt = privatLaan;
  let yearlyInterest = 0, yearlyPrincipal = 0;
  for (let mo = 0; mo < 12; mo++) {
    const interest = remainingDebt * monthlyRate;
    const principal = Math.max(0, Math.min(terminbelop - interest, remainingDebt));
    yearlyInterest += interest;
    yearlyPrincipal += principal;
    remainingDebt = Math.max(0, remainingDebt - principal);
  }

  const vedlikeholdMnd = (Number(p.vedlikeholdAar) || 0) / 12;
  const forsikringMnd = (Number(p.forsikringAar) || 0) / 12;
  const stromMnd = Number(p.stromMnd) || 0;
  const municipalFeesMnd = (Number(p.municipalFeesPerYear) || 0) / 12;
  const internettMnd = Number(p.internett_mnd) || 0;
  const diverseMnd = Number(p.diverse_mnd) || 0;
  const totalOpexMnd = felleskostnader + vedlikeholdMnd + forsikringMnd + stromMnd + municipalFeesMnd + internettMnd + diverseMnd;

  const grossMonthlyRent = getEffectiveRent(p);
  const grossAnnualRent = grossMonthlyRent * 12;
  const annualOpex = totalOpexMnd * 12;
  const annualMortgagePayment = terminbelop * 12;

  // Tax logic — annual basis, then /12 for monthly display
  const rentalSurplusAar = grossAnnualRent - annualOpex;
  const taxOnRentalSurplus = rentalSurplusAar > 0 ? rentalSurplusAar * skattesats : 0;
  const annualInterestTaxDeduction = yearlyInterest * skattesats;
  const netTaxEffect = annualInterestTaxDeduction - taxOnRentalSurplus;
  const annualNetRentAfterTaxEffects = rentalSurplusAar + netTaxEffect;
  const annualCashFlow = annualNetRentAfterTaxEffects - annualMortgagePayment;

  // Monthly equivalents for display
  const surplusMnd = rentalSurplusAar / 12;
  const taxMnd = taxOnRentalSurplus / 12;
  const netMonthlyRentAfterTax = (rentalSurplusAar - taxOnRentalSurplus) / 12;
  const interestTaxDeductionMnd = annualInterestTaxDeduction / 12;
  const cashFlowMnd = annualCashFlow / 12;

  const tenantCoverageRatio = annualMortgagePayment > 0 ? annualNetRentAfterTaxEffects / annualMortgagePayment : 0;
  const tenantCoveredMnd = Math.min(annualNetRentAfterTaxEffects / 12, terminbelop);
  const investorCoveredMnd = Math.max(0, terminbelop - annualNetRentAfterTaxEffects / 12);

  const appreciation1 = totalKjopesum * (kpiBoligpris / 100);
  const annualEquityGrowth = yearlyPrincipal + appreciation1;
  const roie = investertEK > 0 ? (annualEquityGrowth / investertEK) * 100 : 0;
  const releasableEquity = Math.max(0, totalKjopesum * maxAllowedLTV - totalGjeld);

  return {
    d_totalKjopesum: totalKjopesum,
    d_rente: rente,
    d_ekProsent: ekProsent,
    d_loanTermYears: loanTermYears,
    d_kpiBoligpris: kpiBoligpris,
    d_kjopskostnader: kjopskostnader,
    d_egenkapitalInnskudd: egenkapitalInnskudd,
    d_egenkapitalKr: egenkapitalInnskudd,
    d_investertEK: investertEK,
    d_privatLaan: privatLaan,
    d_totalGjeld: totalGjeld,
    d_ltv: ltv,
    d_terminbelop: terminbelop,
    d_renterMnd: renterMnd,
    d_avdragMnd: avdragMnd,
    d_vedlikeholdMnd: vedlikeholdMnd,
    d_forsikringMnd: forsikringMnd,
    d_stromMnd: stromMnd,
    d_municipalFeesMnd: municipalFeesMnd,
    d_internettMnd: internettMnd,
    d_diverseMnd: diverseMnd,
    d_totalOpexMnd: totalOpexMnd,
    d_grossMonthlyRent: grossMonthlyRent,
    d_grossAnnualRent: grossAnnualRent,
    d_annualOpex: annualOpex,
    d_surplusMnd: surplusMnd,
    d_taxMnd: taxMnd,
    d_netMonthlyRentAfterTax: netMonthlyRentAfterTax,
    d_interestTaxDeductionMnd: interestTaxDeductionMnd,
    d_cashFlowMnd: cashFlowMnd,
    d_cashFlowAar: annualCashFlow,
    d_annualMortgagePayment: annualMortgagePayment,
    d_annualNetRentAfterTaxEffects: annualNetRentAfterTaxEffects,
    d_tenantCoverageRatio: tenantCoverageRatio,
    d_tenantCoveredMnd: tenantCoveredMnd,
    d_investorCoveredMnd: investorCoveredMnd,
    d_yearlyInterest: yearlyInterest,
    d_yearlyPrincipal: yearlyPrincipal,
    d_appreciation1: appreciation1,
    d_annualEquityGrowth: annualEquityGrowth,
    d_roie: roie,
    d_releasableEquity: releasableEquity,
    // Tax audit fields
    d_rentalSurplusAar: rentalSurplusAar,
    d_taxOnRentalSurplus: taxOnRentalSurplus,
    d_annualInterestTaxDeduction: annualInterestTaxDeduction,
    d_netTaxEffect: netTaxEffect,
    d_skattesatsPct: skattesats * 100,
    d_maxAllowedLTV: maxAllowedLTV * 100,
  };
}

/* =====================================================================
   DETALJVISNING
===================================================================== */
function Bar({ label, val, color }) {
  return (
    <div style={{ marginBottom: 9 }}>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11.5, color: C.textMid, marginBottom: 4 }}>
        <span>{label}</span><span style={{ fontFamily: "'JetBrains Mono',monospace", color: C.text }}>{Math.round(val)}</span>
      </div>
      <div style={{ height: 6, background: C.border, borderRadius: 4, overflow: "hidden" }}>
        <div style={{ width: `${clamp(val, 0, 100)}%`, height: "100%", background: color }} />
      </div>
    </div>
  );
}
function Tooltip({ text }) {
  const [open, setOpen] = useState(false);
  return (
    <span style={{ position: "relative", display: "inline-flex", alignItems: "center" }} onMouseLeave={() => setOpen(false)}>
      <button
        onClick={e => { e.stopPropagation(); setOpen(o => !o); }}
        style={{ background: "none", border: "none", cursor: "pointer", color: C.textSec, padding: "0 2px", fontSize: 12, lineHeight: 1, opacity: 0.75 }}
      >ⓘ</button>
      {open && (
        <div style={{ position: "absolute", top: "calc(100% + 4px)", left: 0, zIndex: 50, background: C.elevated, border: `1px solid ${C.borderL}`, borderRadius: 8, padding: "10px 13px", width: 280, fontSize: 11.5, color: C.textMid, lineHeight: 1.55, boxShadow: "0 8px 24px #00000060" }}>
          {text}
        </div>
      )}
    </span>
  );
}
function KpiRow({ label, value, color, strong, tooltip }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "7px 0", borderBottom: `1px solid ${C.border}40` }}>
      <span style={{ fontSize: 12.5, color: C.textMid, display: "flex", alignItems: "center", gap: 3 }}>{label}{tooltip && <Tooltip text={tooltip} />}</span>
      <span style={{ fontFamily: "'JetBrains Mono',monospace", fontSize: strong ? 14 : 13, fontWeight: strong ? 800 : 600, color: color || C.text }}>{value}</span>
    </div>
  );
}

function DetailView({ p, s, onBack, onDelete, onEdit, onSaveDD, onUpdateProperty }) {
  const [activeTab, setActiveTab] = useState("overview");
  const [ddFiles, setDdFiles] = useState([]);
  const [ddAnalyzing, setDdAnalyzing] = useState(false);
  const [ddErr, setDdErr] = useState("");
  const [inputsOpen, setInputsOpen] = useState(false);

  const dm = calcDetailMetrics(p, s);
  const yearTable = calcYearTable(p, dm, s);
  const monthTable = useMemo(() => activeTab === "monthly" ? calcMonthTable(p, s) : [], [p, s, activeTab]);
  const sb = p.scoreBreak || {}, rb = p.risikoBreak || {};

  const upd = (changes) => onUpdateProperty(p.id, changes);
  const skatt = dm.d_skattesatsPct ?? (s.skattesats ?? 22);
  const maxLTV = dm.d_maxAllowedLTV ?? (s.maxAllowedLTV ?? 85);
  const d_bruttoyield = dm.d_totalKjopesum > 0 ? (dm.d_grossMonthlyRent * 12 / dm.d_totalKjopesum) * 100 : 0;

  const TIPS = {
    ltv: `LTV = restgjeld / boligverdi. Viser hvor stor andel av boligens verdi som er finansiert med lån. Under 75%: lav risiko. 75–85%: moderat. Over 85%: høy. Synker over tid ettersom gjelden nedbetales og verdien stiger.`,
    egenkapitalandel: `Egenkapitalandel = egenkapital / boligverdi, der egenkapital = boligverdi − restgjeld. Viser hvor stor andel av boligen du eier med egenkapital. Stiger automatisk over tid.`,
    leietakerdekning: `Leietakerdekning = netto leieinntekt / terminbeløp. Andel av terminbeløpet som dekkes av leien etter driftskostnader og skatteeffekter. Over 100% = selvfinansierende.`,
    frigjorbarEK: `Frigjørbar EK = max(0, boligverdi × ${maxLTV}% − restgjeld). Estimert kapital du kan ta ut via refinansiering uten å overstige maks LTV. Brukes til neste eiendomskjøp.`,
    kontantstrom: `Kontantstrøm = netto leie etter skatteeffekter − terminbeløp. Positiv = leien dekker alle kostnader inkl. lånebetaling. Negativ = du betaler differansen av lomma.`,
    egenbetaling: `Månedlig egenbetaling = max(0, terminbeløp − netto leie etter skatt). Hva du faktisk betaler av lommen per måned. Null betyr selvfinansierende eiendom.`,
    terminbelop: `Terminbeløp = renter + avdrag. Månedlig lånebetaling ved annuitetslån. Forblir konstant gjennom hele låneperioden.`,
    renter: `Rentedel av terminbeløpet. Avtar over tid ettersom restgjelden nedbetales. Rentekostnader gir 22% skattefradrag (rentefradrag).`,
    avdrag: `Avdragsdel av terminbeløpet. Øker over tid. Betalt avdrag bygger egenkapital direkte — penger "spart" i boligen.`,
    bruttoyield: `Brutto yield = (brutto leieinntekt × 12) / kjøpesum × 100%. Viser leieinntektens andel av kjøpesummen. Inkluderer IKKE kostnader, renter, avdrag eller skatt. Eksempel: 180 000 kr/år ÷ 3 000 000 kr = 6%.`,
    startkapital: `Startkapital er egenkapitalen du investerte ved kjøpstidspunktet. Dette beløpet er konstant gjennom hele projeksjonen og endres ikke.`,
    opparbeidetEK: `Opparbeidet egenkapital = total egenkapital − startkapital. Viser ny egenkapital bygget opp etter kjøp gjennom avdrag (nedbetalt gjeld) og verdistigning på boligen.`,
    roie: `Avkastning på investert egenkapital (ROIE) år 1 = (avdrag + estimert prisvekst) / investert EK. Måler hvor effektivt egenkapitalen jobber via finansiell gearing.`,
    ekVekst: `EK-vekst = avdrag (nedbetalt gjeld) + estimert prisvekst. Viser hvor mye din totale eigenkapital i boligen øker i løpet av ett år.`,
    stresstest: `Viser hva terminbeløp og egenbetaling blir ved rentestigning. Tester investeringens robusthet ved +1%, +2% og +3% renteøkning.`,
  };

  const tabBtn = (id, label, accent) => (
    <button
      onClick={() => setActiveTab(id)}
      style={{ padding: "7px 15px", background: activeTab === id ? (accent || C.blue) : "transparent", color: activeTab === id ? "#fff" : C.textMid, border: "none", borderRadius: 7, cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 600, display: "flex", alignItems: "center", gap: 6, whiteSpace: "nowrap" }}
    >{label}</button>
  );

  return (
    <div style={{ padding: 24, maxWidth: 1150, margin: "0 auto" }}>
      <button style={{ ...btn("ghost"), marginBottom: 16 }} onClick={onBack}><ArrowLeft size={14} /> Tilbake til dashboard</button>

      {/* ── Header ──────────────────────────────────────────── */}
      <div style={{ display: "flex", alignItems: "flex-start", gap: 18, marginBottom: 20, flexWrap: "wrap" }}>
        <div style={{ width: 72, height: 72, borderRadius: 14, display: "flex", alignItems: "center", justifyContent: "center", background: `${scoreColor(p.score)}1f`, color: scoreColor(p.score), fontWeight: 800, fontSize: 30, border: `1px solid ${scoreColor(p.score)}40`, fontFamily: "'JetBrains Mono',monospace" }}>{p.score}</div>
        <div style={{ flex: 1, minWidth: 240 }}>
          <h2 style={{ fontFamily: "'Syne',sans-serif", fontSize: 23, fontWeight: 800, margin: "2px 0 4px" }}>{p.adresse || "Ukjent adresse"}</h2>
          <div style={{ fontSize: 13, color: C.textSec }}>{[p.kommune, p.postnummer, p.boligtype, p.eierform, p.areal && `${p.areal} kvm`, p.soverom && `${p.soverom} sov`, p.byggeaar].filter(Boolean).join(" · ")}</div>
          {p.utleieSignal && <span style={{ ...tag(C.purple), marginTop: 8 }}>egen utleiedel</span>}
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <button style={btn("ghost")} onClick={() => onEdit(p.id)}>Rediger</button>
          <button style={btn("danger")} onClick={() => onDelete(p.id)}><Trash2 size={13} /> Slett</button>
        </div>
      </div>

      {/* ── Faner ───────────────────────────────────────────── */}
      <div style={{ display: "flex", gap: 4, marginBottom: 20, borderBottom: `1px solid ${C.border}`, paddingBottom: 10, overflowX: "auto" }}>
        {tabBtn("overview", "📊 Finansiell oversikt")}
        {tabBtn("projection", `📈 Projeksjonstabel (${yearTable.length} år)`, C.teal)}
        {tabBtn("monthly", "📅 Månedlig oversikt", C.amber)}
        {tabBtn("calc", "🔍 Beregningsdetaljer", C.purple)}
        <button
          onClick={() => setActiveTab("dd")}
          style={{ padding: "7px 15px", background: activeTab === "dd" ? C.green : "transparent", color: activeTab === "dd" ? "#fff" : C.textMid, border: "none", borderRadius: 7, cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 600, display: "flex", alignItems: "center", gap: 6, whiteSpace: "nowrap" }}
        >
          📋 Due Diligence
          {p._dueDiligence
            ? <span style={{ ...tag(C.green), fontSize: 10, padding: "1px 6px", background: activeTab === "dd" ? "#fff3" : undefined }}>✓ {p._dueDiligence.investmentScore?.total ?? ""}</span>
            : <span style={{ fontSize: 11, color: activeTab === "dd" ? "#fff8" : C.textSec, fontWeight: 400 }}>(last opp)</span>}
        </button>
      </div>

      {/* ════════════════════════════════════════════════════════
          TAB 1 — FINANSIELL OVERSIKT
      ════════════════════════════════════════════════════════ */}
      {activeTab === "overview" && <>

        {/* Juster forutsetninger */}
        <div style={{ ...S.card, marginBottom: 18, borderColor: inputsOpen ? `${C.blue}50` : C.border }}>
          <button onClick={() => setInputsOpen(o => !o)} style={{ width: "100%", background: "none", border: "none", cursor: "pointer", padding: 0, display: "flex", justifyContent: "space-between", alignItems: "center", color: C.text }}>
            <span style={{ fontWeight: 700, fontSize: 13, display: "flex", alignItems: "center", gap: 8 }}>
              <SettingsIcon size={14} color={C.blue} /> Juster forutsetninger
            </span>
            <span style={{ display: "flex", alignItems: "center", gap: 12 }}>
              {!inputsOpen && <span style={{ fontSize: 12, color: C.textMid, fontFamily: "'JetBrains Mono',monospace" }}>
                {fmt.pct(dm.d_rente)} rente · {dm.d_ekProsent}% EK · {fmt.kr(dm.d_grossMonthlyRent)}/mnd leie
              </span>}
              {inputsOpen ? <ChevronUp size={14} color={C.textSec} /> : <ChevronDown size={14} color={C.textSec} />}
            </span>
          </button>
          {inputsOpen && <div style={{ marginTop: 16, paddingTop: 16, borderTop: `1px solid ${C.border}` }}>
            <div style={{ marginBottom: 14 }}>
              <div style={{ ...S.label, marginBottom: 10 }}>Bolig & leie</div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(4,1fr)", gap: 11 }}>
                <Field label="Boligpris" value={p.prisantydning} onChange={v => upd({ prisantydning: v })} type="number" suffix="kr" />
                <Field label="Leie kons." value={p.leieKonservativ} onChange={v => upd({ leieKonservativ: v })} type="number" suffix="kr/mnd" />
                <Field label="Leie sanns." value={p.leieSannsynlig} onChange={v => upd({ leieSannsynlig: v })} type="number" suffix="kr/mnd" />
                <Field label="Leie opt." value={p.leieOptimistisk} onChange={v => upd({ leieOptimistisk: v })} type="number" suffix="kr/mnd" />
                {p.leieValg === "egendefinert" && <Field label="Egendefinert leie" value={p.leieEgendefinert} onChange={v => upd({ leieEgendefinert: v })} type="number" suffix="kr/mnd" />}
              </div>
              <div style={{ marginTop: 10 }}>
                <div style={{ fontSize: 11.5, fontWeight: 600, color: C.textSec, marginBottom: 6 }}>Leienivå brukt i beregning</div>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  {[["konservativ","Konservativ"], ["sannsynlig","Sannsynlig"], ["optimistisk","Optimistisk"], ["egendefinert","Egendefinert"]].map(([v, l]) => (
                    <button key={v} onClick={() => upd({ leieValg: v })}
                      style={{ ...btn((p.leieValg || "sannsynlig") === v ? "primary" : "ghost"), fontSize: 12, padding: "5px 11px" }}>
                      {l}
                    </button>
                  ))}
                </div>
              </div>
            </div>
            <div style={{ marginBottom: 14 }}>
              <div style={{ ...S.label, marginBottom: 10 }}>Driftskostnader</div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(4,1fr)", gap: 11 }}>
                <Field label="Fellesutgifter" value={p.felleskostnader} onChange={v => upd({ felleskostnader: v })} type="number" suffix="kr/mnd" />
                <Field label="Kommunale avg" value={p.municipalFeesPerYear} onChange={v => upd({ municipalFeesPerYear: v })} type="number" suffix="kr/år" />
                <Field label="Forsikring" value={p.forsikringAar} onChange={v => upd({ forsikringAar: v })} type="number" suffix="kr/år" />
                <Field label="Vedlikehold" value={p.vedlikeholdAar !== "" && p.vedlikeholdAar != null ? (Math.round((Number(p.vedlikeholdAar) || 0) / 12) || "") : ""} onChange={v => upd({ vedlikeholdAar: v === "" ? "" : Math.round(Number(v) * 12) })} type="number" suffix="kr/mnd" />
                <Field label="Strøm (utleier)" value={p.stromMnd} onChange={v => upd({ stromMnd: v })} type="number" suffix="kr/mnd" />
                <Field label="Internett" value={p.internett_mnd} onChange={v => upd({ internett_mnd: v })} type="number" suffix="kr/mnd" />
                <Field label="Diverse" value={p.diverse_mnd} onChange={v => upd({ diverse_mnd: v })} type="number" suffix="kr/mnd" />
              </div>
            </div>
            <div style={{ marginBottom: 14 }}>
              <div style={{ ...S.label, marginBottom: 10 }}>Finansiering</div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(4,1fr)", gap: 11 }}>
                <Field label="Rente" value={p.rente_pst} onChange={v => upd({ rente_pst: v })} type="number" suffix="%" placeholder={`${s.rente}% (standard)`} />
                <div>
                  <Field label="Start EK (kr)" value={p.egenkapital_kr} onChange={v => upd({ egenkapital_kr: v })} type="number" suffix="kr"
                    placeholder={`${Math.round((Number(p.prisantydning) || 0) * 0.10).toLocaleString("no-NO")} (10%)`} />
                  <div style={{ fontSize: 10.5, color: C.textSec, marginTop: 3, fontFamily: "'JetBrains Mono',monospace" }}>
                    {p.egenkapital_kr !== "" && p.egenkapital_kr != null
                      ? `= ${((Number(p.egenkapital_kr) / (Number(p.prisantydning) || 1)) * 100).toFixed(1)}% av pris · tar prioritet`
                      : "standard: 10% · tar prioritet over %"}
                  </div>
                </div>
                <div>
                  <Field label="Start EK (%)" value={p.egenkapital_pst} onChange={v => upd({ egenkapital_pst: v })} type="number" suffix="%" placeholder="10 (standard)" />
                  <div style={{ fontSize: 10.5, color: C.textSec, marginTop: 3, fontFamily: "'JetBrains Mono',monospace" }}>
                    {p.egenkapital_pst !== "" && p.egenkapital_pst != null
                      ? `= ${fmt.kr((Number(p.prisantydning) || 0) * Number(p.egenkapital_pst) / 100)} · brukes hvis kr er blank`
                      : `= ${fmt.kr((Number(p.prisantydning) || 0) * 0.10)} · brukes hvis kr er blank`}
                  </div>
                </div>
                <Field label="Nedbetalingstid" value={p.nedbetalingstid_ar} onChange={v => upd({ nedbetalingstid_ar: v })} type="number" suffix="år" placeholder={`${s.nedbetalingstid} år (standard)`} />
              </div>
            </div>
            <div>
              <div style={{ ...S.label, marginBottom: 10 }}>Vekstforutsetninger</div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(4,1fr)", gap: 11 }}>
                <Field label="KPI leievekst/år" value={p.kpi_leie_pst} onChange={v => upd({ kpi_leie_pst: v })} type="number" suffix="%" placeholder="3% (standard)" />
                <Field label="Boligprisvekst/år" value={p.kpi_boligpris_pst} onChange={v => upd({ kpi_boligpris_pst: v })} type="number" suffix="%" placeholder={`${s.antattPrisvekst}% (standard)`} />
              </div>
            </div>
          </div>}
        </div>

        {/* Nøkkeltall */}
        <div style={{ fontSize: 10.5, fontWeight: 700, color: C.textSec, textTransform: "uppercase", letterSpacing: ".08em", marginBottom: 10 }}>Nøkkeltall</div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(5,1fr)", gap: 12, marginBottom: 22 }}>
          <Stat label="Brutto yield" value={fmt.pct(d_bruttoyield)} color={d_bruttoyield >= 6 ? C.green : d_bruttoyield >= 4 ? C.amber : C.red} sub="brutto leie / kjøpesum" tooltip={TIPS.bruttoyield} />
          <Stat label="Kontantstrøm/mnd" value={fmt.kr(dm.d_cashFlowMnd)} color={dm.d_cashFlowMnd >= 0 ? C.green : C.red} sub="etter skatt og termin" tooltip={TIPS.kontantstrom} />
          <Stat label="Leietakerdekning" value={fmt.pct(dm.d_tenantCoverageRatio * 100)} color={dm.d_tenantCoverageRatio >= 1 ? C.green : dm.d_tenantCoverageRatio >= 0.7 ? C.amber : C.red} sub={dm.d_tenantCoverageRatio >= 1 ? "dekker hele terminbeløpet" : "delvis dekning"} tooltip={TIPS.leietakerdekning} />
          <Stat label="Belåningsgrad (LTV)" value={fmt.pct(dm.d_ltv)} color={dm.d_ltv > 85 ? C.red : dm.d_ltv > 75 ? C.amber : C.green} sub="restgjeld / boligverdi" tooltip={TIPS.ltv} />
          <Stat label="Egenkapitalandel" value={fmt.pct(Math.max(0, 100 - dm.d_ltv))} color={C.teal} sub="egenkapital / boligverdi" tooltip={TIPS.egenkapitalandel} />
        </div>

        {/* Kjøp & finansiering + Inntekt & kostnader */}
        <div style={{ fontSize: 10.5, fontWeight: 700, color: C.textSec, textTransform: "uppercase", letterSpacing: ".08em", marginBottom: 10 }}>Kjøp & finansiering · Inntekt & kostnader</div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginBottom: 16 }}>
          <div style={S.card}>
            <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 10, display: "flex", alignItems: "center", gap: 7 }}><Home size={14} color={C.blue} /> Kjøp & finansiering</div>
            <KpiRow label="Prisantydning" value={fmt.kr(Number(p.prisantydning) || 0)} />
            <KpiRow label="Fellesgjeld" value={fmt.kr(Number(p.fellesgjeld) || 0)} />
            <KpiRow label="Total kjøpesum" value={fmt.kr(dm.d_totalKjopesum)} strong />
            <KpiRow label="Kjøpskostnader" value={fmt.kr(dm.d_kjopskostnader)} color={dm.d_kjopskostnader > 0 ? C.amber : C.textSec} />
            <KpiRow label="Investert egenkapital" value={fmt.kr(dm.d_investertEK)} color={C.amber} strong />
            <KpiRow label="Privat lån" value={fmt.kr(dm.d_privatLaan)} />
            <KpiRow label="Total gjeld" value={fmt.kr(dm.d_totalGjeld)} />
            <KpiRow label="Rente" value={fmt.pct(dm.d_rente)} />
            <KpiRow label="Nedbetalingstid" value={`${dm.d_loanTermYears} år`} />
            <KpiRow label="Terminbeløp/mnd" value={fmt.kr(dm.d_terminbelop)} strong tooltip={TIPS.terminbelop} />
            <KpiRow label="Terminbeløp/år" value={fmt.kr(dm.d_annualMortgagePayment)} />
          </div>

          <div style={S.card}>
            <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 10, display: "flex", alignItems: "center", gap: 7 }}><TrendingUp size={14} color={C.green} /> Inntekt & kostnader</div>
            <KpiRow label="Leie kons. / sanns. / opt." value={`${fmt.krK(p.leieKons || 0)} / ${fmt.krK(p.leieSann || 0)} / ${fmt.krK(p.leieOpt || 0)}`} />
            <KpiRow label="Brutto leieinntekt (sanns.)" value={`${fmt.kr(dm.d_grossMonthlyRent)}/mnd`} strong />
            <KpiRow label="Fellesutgifter" value={`${fmt.kr(Number(p.felleskostnader) || 0)}/mnd`} color={C.textSec} />
            <KpiRow label="Kommunale avgifter" value={`${fmt.kr(dm.d_municipalFeesMnd)}/mnd`} color={C.textSec} />
            <KpiRow label="Forsikring" value={`${fmt.kr(dm.d_forsikringMnd)}/mnd`} color={C.textSec} />
            <KpiRow label="Vedlikehold" value={`${fmt.kr(dm.d_vedlikeholdMnd)}/mnd`} color={C.textSec} />
            <KpiRow label="Strøm (utleier)" value={`${fmt.kr(dm.d_stromMnd)}/mnd`} color={C.textSec} />
            {dm.d_internettMnd > 0 && <KpiRow label="Internett" value={`${fmt.kr(dm.d_internettMnd)}/mnd`} color={C.textSec} />}
            {dm.d_diverseMnd > 0 && <KpiRow label="Diverse" value={`${fmt.kr(dm.d_diverseMnd)}/mnd`} color={C.textSec} />}
            <KpiRow label="Sum driftskostnader" value={`${fmt.kr(dm.d_totalOpexMnd)}/mnd`} strong />
            <KpiRow label="Driftsoverskudd før skatt" value={`${fmt.kr(dm.d_surplusMnd)}/mnd`} color={dm.d_surplusMnd >= 0 ? C.text : C.red} />
            <KpiRow label={`Skatt på overskudd (${skatt}%)`} value={`−${fmt.kr(dm.d_taxMnd)}/mnd`} color={C.amber} />
            <KpiRow label="Netto leieinntekt (etter skatt)" value={`${fmt.kr(dm.d_netMonthlyRentAfterTax)}/mnd`} color={C.green} strong />
          </div>
        </div>

        {/* Kontantstrøm */}
        <div style={{ fontSize: 10.5, fontWeight: 700, color: C.textSec, textTransform: "uppercase", letterSpacing: ".08em", marginBottom: 10 }}>Kontantstrøm</div>
        <div style={{ ...S.card, marginBottom: 16 }}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(4,1fr)", gap: 12 }}>
            {[
              { label: "Månedlig kontantstrøm", val: dm.d_cashFlowMnd, note: "netto leie + rentefradrag − terminbeløp", color: dm.d_cashFlowMnd >= 0 ? C.green : C.red },
              { label: "Årlig kontantstrøm", val: dm.d_cashFlowAar, note: "kontantstrøm × 12", color: dm.d_cashFlowAar >= 0 ? C.green : C.red },
              { label: "Leietaker dekker/mnd", val: dm.d_tenantCoveredMnd, note: `av ${fmt.kr(dm.d_terminbelop)} terminbeløp`, color: C.green },
              { label: "Investor betaler/mnd", val: dm.d_investorCoveredMnd, note: "netto ut av lommen", color: dm.d_investorCoveredMnd > 0 ? C.amber : C.green },
            ].map(({ label, val, note, color }) => (
              <div key={label} style={{ background: C.surface, borderRadius: 9, padding: "13px 15px", border: `1px solid ${C.border}` }}>
                <div style={S.label}>{label}</div>
                <div style={{ fontSize: 20, fontWeight: 800, fontFamily: "'JetBrains Mono',monospace", color }}>{fmt.kr(val)}</div>
                <div style={{ fontSize: 11, color: C.textSec, marginTop: 4 }}>{note}</div>
              </div>
            ))}
          </div>
          <div style={{ marginTop: 11, padding: "9px 13px", background: C.surface, borderRadius: 8, fontSize: 12, color: C.textSec, border: `1px solid ${C.border}40` }}>
            Rentefradrag (skattefordel): {fmt.kr(dm.d_interestTaxDeductionMnd)}/mnd ({skatt}% av {fmt.kr(dm.d_yearlyInterest / 12)} gj.snitt månedlige renter år 1)
            &nbsp;·&nbsp; Netto skatteeffekt: {fmt.kr((dm.d_netTaxEffect) / 12)}/mnd
          </div>
        </div>

        {/* Formuesbygging + Stresstest */}
        <div style={{ fontSize: 10.5, fontWeight: 700, color: C.textSec, textTransform: "uppercase", letterSpacing: ".08em", marginBottom: 10 }}>Formuesbygging (år 1)</div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginBottom: 16 }}>
          <div style={S.card}>
            <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 10, display: "flex", alignItems: "center", gap: 7 }}><TrendingUp size={14} color={C.purple} /> Formuesbygging (år 1)</div>
            <KpiRow label="Investert egenkapital" value={fmt.kr(dm.d_investertEK)} color={C.amber} strong />
            <KpiRow label="Avdrag betalt (år 1)" value={fmt.kr(dm.d_yearlyPrincipal)} color={C.blue} tooltip={TIPS.avdrag} />
            <KpiRow label="Estimert prisvekst (år 1)" value={fmt.kr(dm.d_appreciation1)} color={C.green} />
            <KpiRow label="EK-vekst (avdrag + prisvekst)" value={fmt.kr(dm.d_annualEquityGrowth)} color={C.green} strong tooltip={TIPS.ekVekst} />
            <KpiRow label="Investor-EK etter år 1" value={fmt.kr(dm.d_egenkapitalInnskudd + dm.d_annualEquityGrowth)} color={C.teal} />
            <KpiRow label="Avkastning på investert EK" value={fmt.pct(dm.d_roie)} color={dm.d_roie >= 10 ? C.green : C.amber} strong tooltip={TIPS.roie} />
            <KpiRow label={`Frigjørbar EK (${maxLTV}% LTV)`} value={dm.d_releasableEquity > 0 ? fmt.kr(dm.d_releasableEquity) : "0 kr"} color={dm.d_releasableEquity > 0 ? C.purple : C.textSec} tooltip={TIPS.frigjorbarEK} />
          </div>
          <div style={S.card}>
            <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 12, display: "flex", alignItems: "center", gap: 7 }}><Zap size={14} color={C.amber} /> Rentestresstest</div>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
              <thead><tr style={{ color: C.textSec }}>
                <th style={{ textAlign: "left", padding: "5px 0", fontWeight: 600 }}>Rente</th>
                <th style={{ textAlign: "right", fontWeight: 600 }}>Termin/mnd</th>
                <th style={{ textAlign: "right", fontWeight: 600 }}>Egenbet./mnd</th>
              </tr></thead>
              <tbody style={{ fontFamily: "'JetBrains Mono',monospace" }}>
                {(p.stressTabell || []).map((r) => (
                  <tr key={r.delta} style={{ borderTop: `1px solid ${C.border}40` }}>
                    <td style={{ padding: "7px 0", color: C.textMid }}>{fmt.pct(r.rente)} <span style={{ color: C.textSec, fontSize: 11 }}>(+{r.delta})</span></td>
                    <td style={{ textAlign: "right", color: C.textMid }}>{fmt.kr(r.termin)}</td>
                    <td style={{ textAlign: "right", color: r.egenbetaling > 0 ? C.amber : C.green }}>{fmt.kr(r.egenbetaling)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Score & risiko */}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginBottom: 16 }}>
          <div style={S.card}>
            <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 14 }}>Score-sammensetning</div>
            <Bar label="Leietakerdekning (50%)" val={(sb.sc_tenant || 0) * 2} color={C.green} />
            <Bar label="Månedlig egen dekning (30%)" val={(sb.sc_cover || 0) * (10 / 3)} color={C.blue} />
            <Bar label="Brutto yield (20%)" val={(sb.sc_yield || 0) * 5} color={C.teal} />
            {p.scoreForklaring && <div style={{ fontSize: 11.5, color: C.textMid, marginTop: 10, lineHeight: 1.55, paddingTop: 10, borderTop: `1px solid ${C.border}40` }}>{p.scoreForklaring}</div>}
          </div>
          <div style={S.card}>
            <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 14 }}>Risiko-sammensetning</div>
            <Bar label="Bygningsrisiko (40%)" val={rb.r_bygg || 0} color={C.green} />
            <Bar label="Fellesgjeldrisiko (35%)" val={rb.r_felles || 0} color={C.blue} />
            <Bar label="Rentefølsomhet (25%)" val={rb.r_rente || 0} color={C.amber} />
          </div>
        </div>

        {p._aiNote && <div style={{ ...S.card, marginBottom: 16, borderColor: `${C.purple}40` }}><div style={{ fontSize: 12.5, color: C.textMid, lineHeight: 1.6 }}><Sparkles size={12} color={C.purple} style={{ display: "inline", marginRight: 6, verticalAlign: "middle" }} /><b style={{ color: C.purple }}>AI-vurdering:</b> {p._aiNote}</div></div>}
      </>}

      {/* ════════════════════════════════════════════════════════
          TAB 2 — PROJEKSJONSTABEL
      ════════════════════════════════════════════════════════ */}
      {activeTab === "projection" && <>
        <div style={{ fontSize: 10.5, fontWeight: 700, color: C.textSec, textTransform: "uppercase", letterSpacing: ".08em", marginBottom: 12 }}>
          Projeksjonstabel · {fmt.pct(dm.d_rente)} rente · {fmt.pct(dm.d_kpiBoligpris)}/år boligprisvekst · {skatt}% skatt
        </div>
        <div style={{ ...S.card, padding: 0, overflow: "hidden", marginBottom: 16 }}>
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 10.5 }}>
              <thead>
                <tr style={{ background: C.surface }}>
                  {["År","Kal.år","Boligverdi","Restgjeld","LTV","EK-andel","Startkapital","Opp. EK","EK totalt","Bruttoleie","Opex","Netto leie*","Renter","Avdrag","Termin","Kontantstr.","EK-vekst","Yield","Frigjørbar EK"].map((h) => (
                    <th key={h} style={{ padding: "7px 8px", fontSize: 9, fontWeight: 700, color: C.textSec, textTransform: "uppercase", letterSpacing: ".04em", textAlign: "right", borderBottom: `1px solid ${C.border}`, whiteSpace: "nowrap" }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody style={{ fontFamily: "'JetBrains Mono',monospace" }}>
                {yearTable.map((r, i) => {
                  const isYr0 = r.year === 0;
                  const bg = isYr0 ? `${C.blue}12` : i % 2 ? `${C.surface}66` : "transparent";
                  const td = (v, col, fw) => <td style={{ padding: "5px 8px", textAlign: "right", color: col || C.textMid, fontWeight: fw || 400, borderBottom: `1px solid ${C.border}30` }}>{v}</td>;
                  return (
                    <tr key={r.year} style={{ background: bg }}>
                      {td(isYr0 ? "0 (kjøp)" : r.year, C.textMid, 700)}
                      {td(r.calendarYear, C.textSec)}
                      {td(fmt.krK(r.propertyValue), C.green)}
                      {td(fmt.krK(r.remainingDebt), C.textMid)}
                      {td(fmt.pct(r.ltv), r.ltv > 85 ? C.red : r.ltv > 75 ? C.amber : C.textMid)}
                      {td(fmt.pct(r.equityRatio), C.teal, 700)}
                      {td(fmt.krK(r.startkapital), C.textSec)}
                      {td(fmt.krK(r.opparbeidetEK), r.opparbeidetEK >= 0 ? C.green : C.red)}
                      {td(fmt.krK(r.equityInProperty), C.teal, 700)}
                      {td(fmt.krK(r.grossAnnualRent), C.textMid)}
                      {td(fmt.krK(r.annualOpex), C.textSec)}
                      {td(fmt.krK(r.annualNetRentAfterTaxEffects), C.green)}
                      {td(fmt.krK(r.annualInterest), C.amber)}
                      {td(fmt.krK(r.annualPrincipal), C.blue)}
                      {td(fmt.krK(r.annualMortgagePayment), C.textSec)}
                      {td(fmt.krK(r.annualCashFlow), r.annualCashFlow >= 0 ? C.green : C.red)}
                      {td(fmt.krK(r.annualEquityGrowth), r.annualEquityGrowth >= 0 ? C.green : C.red, 700)}
                      {td(fmt.pct(r.bruttoyield), C.textMid)}
                      {td(fmt.krK(r.releasableEquity), r.releasableEquity > 0 ? C.purple : C.textSec)}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div style={{ padding: "8px 16px", fontSize: 10.5, color: C.textSec, borderTop: `1px solid ${C.border}40`, lineHeight: 1.6 }}>
            Tall i 1000 kr (k) eller mill. &nbsp;·&nbsp; Startkapital = EK ved kjøp (konstant) &nbsp;·&nbsp; Opp. EK = avdrag + verdistigning etter kjøp &nbsp;·&nbsp; Yield = brutto leie / kjøpesum &nbsp;·&nbsp; *Netto leie = driftsoverskudd + rentefradrag − skatt
          </div>
        </div>
      </>}

      {/* ════════════════════════════════════════════════════════
          TAB 3 — MÅNEDLIG OVERSIKT (full amortiseringstabell)
      ════════════════════════════════════════════════════════ */}
      {activeTab === "monthly" && <>
        <div style={{ fontSize: 10.5, fontWeight: 700, color: C.textSec, textTransform: "uppercase", letterSpacing: ".08em", marginBottom: 12 }}>
          Månedlig oversikt · {monthTable.length} terminer · {fmt.pct(dm.d_rente)} rente · {skatt}% skatt
        </div>
        <div style={{ ...S.card, padding: 0, overflow: "hidden", marginBottom: 16 }}>
          <div style={{ overflowX: "auto", overflowY: "auto", maxHeight: 640 }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 10 }}>
              <thead style={{ position: "sticky", top: 0, zIndex: 10 }}>
                <tr style={{ background: C.surface }}>
                  {["Mnd","År","Periode","Brutto leie","Fellesutg.","Komm.avg.","Forsikring","Vedlikehold","Andre","Netto leie","Renter","Avdrag","Termin","Restgjeld","Boligverdi","Startkapital","Opp. EK","EK totalt","LTV","EK-andel","CF f.skatt","Skatteeff.","CF e.skatt","Egenbet.","Leietek.%"].map((h) => (
                    <th key={h} style={{ padding: "6px 6px", fontSize: 8.5, fontWeight: 700, color: C.textSec, textTransform: "uppercase", letterSpacing: ".03em", textAlign: "right", borderBottom: `1px solid ${C.border}`, whiteSpace: "nowrap", background: C.surface }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody style={{ fontFamily: "'JetBrains Mono',monospace" }}>
                {monthTable.map((r) => {
                  const bg = r.month % 12 === 1 ? `${C.blue}08` : r.month % 2 ? `${C.surface}44` : "transparent";
                  const tc = (v, col) => <td style={{ padding: "3px 6px", textAlign: "right", color: col || C.textMid, borderBottom: `1px solid ${C.border}20`, whiteSpace: "nowrap" }}>{v}</td>;
                  return (
                    <tr key={r.month} style={{ background: bg }}>
                      {tc(r.month, C.textSec)}
                      {tc(r.year, C.textSec)}
                      {tc(r.period, C.textSec)}
                      {tc(fmt.kr(r.grossMonthlyRent), C.green)}
                      {tc(fmt.kr(r.felleskostnaderMnd), C.textSec)}
                      {tc(fmt.kr(r.municipalFeesMnd), C.textSec)}
                      {tc(fmt.kr(r.forsikringMnd), C.textSec)}
                      {tc(fmt.kr(r.vedlikeholdMnd), C.textSec)}
                      {tc(fmt.kr(r.otherOpexMnd), C.textSec)}
                      {tc(fmt.kr(r.netMonthlyRent), r.netMonthlyRent >= 0 ? C.text : C.red)}
                      {tc(fmt.kr(r.interest), C.amber)}
                      {tc(fmt.kr(r.principal), C.blue)}
                      {tc(fmt.kr(r.terminbelop), C.textSec)}
                      {tc(fmt.krK(r.remainingDebt), C.textMid)}
                      {tc(fmt.krK(r.propertyValue), C.green)}
                      {tc(fmt.krK(r.startkapital), C.textSec)}
                      {tc(fmt.krK(r.opparbeidetEK), r.opparbeidetEK >= 0 ? C.green : C.red)}
                      {tc(fmt.krK(r.equity), C.teal)}
                      {tc(`${r.ltv.toFixed(1)}%`, r.ltv > 85 ? C.red : r.ltv > 75 ? C.amber : C.textMid)}
                      {tc(`${r.ekRatio.toFixed(1)}%`, C.teal)}
                      {tc(fmt.kr(r.cashFlowBeforeTax), r.cashFlowBeforeTax >= 0 ? C.text : C.textSec)}
                      {tc(fmt.kr(r.taxEffect), r.taxEffect >= 0 ? C.green : C.red)}
                      {tc(fmt.kr(r.cashFlow), r.cashFlow >= 0 ? C.green : C.red)}
                      {tc(fmt.kr(r.egenbetaling), r.egenbetaling > 0 ? C.amber : C.green)}
                      {tc(`${r.tenantCoverage.toFixed(1)}%`, r.tenantCoverage >= 100 ? C.green : r.tenantCoverage >= 70 ? C.amber : C.red)}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div style={{ padding: "8px 16px", fontSize: 10.5, color: C.textSec, borderTop: `1px solid ${C.border}40` }}>
            Første måned i hvert år markert med blå bakgrunn &nbsp;·&nbsp; Netto leie = brutto leie − opex (før skatt) &nbsp;·&nbsp; CF e.skatt = netto leie + skatteeff. − termin
          </div>
        </div>
      </>}

      {/* ════════════════════════════════════════════════════════
          TAB 4 — BEREGNINGSDETALJER
      ════════════════════════════════════════════════════════ */}
      {activeTab === "calc" && <>
        <div style={{ fontSize: 10.5, fontWeight: 700, color: C.textSec, textTransform: "uppercase", letterSpacing: ".08em", marginBottom: 14 }}>Beregningsdetaljer — revisjonslogg for alle mellomregninger</div>

        {/* Kjøp & finansiering */}
        <div style={{ ...S.card, marginBottom: 14 }}>
          <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 12, color: C.blue }}>Kjøp & finansiering</div>
          <KpiRow label="Prisantydning" value={fmt.kr(Number(p.prisantydning) || 0)} />
          <KpiRow label="Fellesgjeld" value={fmt.kr(Number(p.fellesgjeld) || 0)} />
          <KpiRow label="Total kjøpesum = prisantydning + fellesgjeld" value={fmt.kr(dm.d_totalKjopesum)} strong />
          <KpiRow label="Kjøpskostnader (dok.avg + tinglysing)" value={fmt.kr(dm.d_kjopskostnader)} color={C.amber} />
          <KpiRow label={`Start EK (${dm.d_ekProsent.toFixed(1)}% av prisantydning)`} value={`${fmt.kr(dm.d_egenkapitalKr)} · ${dm.d_ekProsent.toFixed(1)}% av ${fmt.kr(Number(p.prisantydning) || 0)}`} color={C.amber} strong />
          <KpiRow label="Investert EK = Start EK + kjøpskostnader" value={fmt.kr(dm.d_investertEK)} color={C.amber} />
          <KpiRow label="Privat lån = prisantydning − EK-innskudd" value={fmt.kr(dm.d_privatLaan)} />
          <KpiRow label="Total gjeld = privat lån + fellesgjeld" value={fmt.kr(dm.d_totalGjeld)} />
          <KpiRow label="LTV = total gjeld / total kjøpesum" value={`${fmt.pct(dm.d_ltv)} (${fmt.kr(dm.d_totalGjeld)} / ${fmt.kr(dm.d_totalKjopesum)})`} />
          <KpiRow label={`Rente (${dm.d_rente}% p.a.)`} value={fmt.pct(dm.d_rente)} />
          <KpiRow label="Nedbetalingstid" value={`${dm.d_loanTermYears} år (${dm.d_loanTermYears * 12} terminer)`} />
          <KpiRow label="Annuitet: lån × (r × (1+r)^n) / ((1+r)^n − 1)" value={`${fmt.kr(dm.d_terminbelop)}/mnd`} strong />
          <KpiRow label="  herav renter mnd (lån × r/12)" value={fmt.kr(dm.d_renterMnd)} color={C.amber} />
          <KpiRow label="  herav avdrag mnd (terminbeløp − renter)" value={fmt.kr(dm.d_avdragMnd)} color={C.blue} />
          <KpiRow label="Terminbeløp per år" value={fmt.kr(dm.d_annualMortgagePayment)} />
          <KpiRow label="Renter betalt år 1 (amortiseringsloop)" value={fmt.kr(dm.d_yearlyInterest)} color={C.amber} />
          <KpiRow label="Avdrag betalt år 1 (amortiseringsloop)" value={fmt.kr(dm.d_yearlyPrincipal)} color={C.blue} />
        </div>

        {/* Leieinntekter */}
        <div style={{ ...S.card, marginBottom: 14 }}>
          <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 10, color: C.green }}>Leieinntekter</div>
          {p._aiNote && (
            <div style={{ fontSize: 12, color: C.textMid, lineHeight: 1.55, marginBottom: 8, padding: "8px 10px", background: `${C.purple}0e`, borderRadius: 7, borderLeft: `3px solid ${C.purple}50` }}>
              <Sparkles size={11} color={C.purple} style={{ display: "inline", marginRight: 5, verticalAlign: "middle" }} />{p._aiNote}
              {p._leieUnsikkerhet && (
                <span style={{ marginLeft: 8, fontSize: 11, fontWeight: 700, borderRadius: 4, padding: "1px 6px",
                  background: p._leieUnsikkerhet === "lav" ? `${C.green}22` : p._leieUnsikkerhet === "middels" ? `${C.amber}22` : `${C.red}22`,
                  color: p._leieUnsikkerhet === "lav" ? C.green : p._leieUnsikkerhet === "middels" ? C.amber : C.red }}>
                  {p._leieUnsikkerhet === "lav" ? "Lav usikkerhet" : p._leieUnsikkerhet === "middels" ? "Middels usikkerhet" : "Høy usikkerhet"}
                </span>
              )}
            </div>
          )}
          {p._leieAdvarsler?.length > 0 && p._leieAdvarsler.map((w, i) => (
            <div key={i} style={{ fontSize: 12, color: C.amber, display: "flex", gap: 5, alignItems: "flex-start", marginBottom: 5 }}>
              <span>⚠</span><span>{w}</span>
            </div>
          ))}
          <KpiRow label="Konservativ leieinntekt/mnd" value={fmt.kr(Number(p.leieKonservativ) || 0)} />
          <KpiRow label="Sannsynlig leieinntekt/mnd" value={fmt.kr(Number(p.leieSannsynlig) || 0)} />
          <KpiRow label="Optimistisk leieinntekt/mnd" value={fmt.kr(Number(p.leieOptimistisk) || 0)} />
          {p.leieValg === "egendefinert" && <KpiRow label="Egendefinert leie" value={fmt.kr(Number(p.leieEgendefinert) || 0)} />}
          <KpiRow label={`Brukt i beregning (${p.leieValg || "sannsynlig"})`} value={`${fmt.kr(dm.d_grossMonthlyRent)}/mnd`} strong />
          <KpiRow label="Brutto leieinntekt per år" value={fmt.kr(dm.d_grossAnnualRent)} />
          <KpiRow label="Leievekst (KPI)" value={`${p.kpi_leie_pst !== "" && p.kpi_leie_pst != null ? p.kpi_leie_pst : 3}% per år fra år 2`} color={C.textSec} />
        </div>

        {/* Driftskostnader */}
        <div style={{ ...S.card, marginBottom: 14 }}>
          <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 12, color: C.textMid }}>Driftskostnader</div>
          <KpiRow label="Fellesutgifter" value={`${fmt.kr(Number(p.felleskostnader) || 0)}/mnd`} />
          <KpiRow label={`Kommunale avgifter (${fmt.kr(Number(p.municipalFeesPerYear) || 0)}/år)`} value={`${fmt.kr(dm.d_municipalFeesMnd)}/mnd`} />
          <KpiRow label={`Forsikring (${fmt.kr(Number(p.forsikringAar) || 0)}/år)`} value={`${fmt.kr(dm.d_forsikringMnd)}/mnd`} />
          <KpiRow label={`Vedlikehold (${fmt.kr(Number(p.vedlikeholdAar) || 0)}/år)`} value={`${fmt.kr(dm.d_vedlikeholdMnd)}/mnd`} />
          <KpiRow label="Strøm (utleier)" value={`${fmt.kr(dm.d_stromMnd)}/mnd`} />
          {dm.d_internettMnd > 0 && <KpiRow label="Internett" value={`${fmt.kr(dm.d_internettMnd)}/mnd`} />}
          {dm.d_diverseMnd > 0 && <KpiRow label="Diverse" value={`${fmt.kr(dm.d_diverseMnd)}/mnd`} />}
          <KpiRow label="Sum driftskostnader per måned" value={fmt.kr(dm.d_totalOpexMnd)} strong />
          <KpiRow label="Sum driftskostnader per år" value={fmt.kr(dm.d_annualOpex)} />
        </div>

        {/* Skatteberegning */}
        <div style={{ ...S.card, marginBottom: 14 }}>
          <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 12, color: C.amber }}>Skatteberegning ({skatt}% skattesats)</div>
          <KpiRow label="Brutto leieinntekt per år" value={fmt.kr(dm.d_grossAnnualRent)} />
          <KpiRow label="− Driftskostnader per år" value={`−${fmt.kr(dm.d_annualOpex)}`} color={C.textSec} />
          <KpiRow label="= Driftsoverskudd før skatt per år" value={fmt.kr(dm.d_rentalSurplusAar)} color={dm.d_rentalSurplusAar >= 0 ? C.text : C.red} strong />
          <KpiRow label={`Skatt på overskudd (${skatt}% × overskudd)`} value={`−${fmt.kr(dm.d_taxOnRentalSurplus)}/år (−${fmt.kr(dm.d_taxMnd)}/mnd)`} color={C.red} />
          <div style={{ height: 1, background: C.border, margin: "6px 0" }} />
          <KpiRow label="Renteutgifter år 1 (fra amortiseringsloop)" value={fmt.kr(dm.d_yearlyInterest)} color={C.amber} />
          <KpiRow label={`Rentefradrag (skattefordel: ${skatt}% × renter)`} value={`+${fmt.kr(dm.d_annualInterestTaxDeduction)}/år (+${fmt.kr(dm.d_interestTaxDeductionMnd)}/mnd)`} color={C.green} />
          <div style={{ height: 1, background: C.border, margin: "6px 0" }} />
          <KpiRow label="Netto skatteeffekt = rentefradrag − skattebeløp" value={`${dm.d_netTaxEffect >= 0 ? "+" : ""}${fmt.kr(dm.d_netTaxEffect)}/år (${fmt.kr(dm.d_netTaxEffect / 12)}/mnd)`} color={dm.d_netTaxEffect >= 0 ? C.green : C.red} strong />
          <KpiRow label="Netto leieinntekt etter alle skatteeffekter" value={`${fmt.kr(dm.d_annualNetRentAfterTaxEffects)}/år (${fmt.kr(dm.d_annualNetRentAfterTaxEffects / 12)}/mnd)`} color={C.green} strong />
          <div style={{ height: 1, background: C.border, margin: "6px 0" }} />
          <KpiRow label="Kontantstrøm = netto leie etter skatt − terminbeløp" value={`${fmt.kr(dm.d_cashFlowAar)}/år (${fmt.kr(dm.d_cashFlowMnd)}/mnd)`} color={dm.d_cashFlowMnd >= 0 ? C.green : C.red} strong />
          <KpiRow label="Leietakerdekning = netto leie etter skatt / terminbeløp/år" value={`${fmt.pct(dm.d_tenantCoverageRatio * 100)} (${fmt.kr(dm.d_annualNetRentAfterTaxEffects)} / ${fmt.kr(dm.d_annualMortgagePayment)})`} color={dm.d_tenantCoverageRatio >= 1 ? C.green : C.amber} />
          <div style={{ height: 1, background: C.border, margin: "6px 0" }} />
          <KpiRow label={`Frigjørbar EK = max(0, eiendomsverdi × ${maxLTV}% − restgjeld)`} value={`max(0, ${fmt.kr(dm.d_totalKjopesum)} × ${maxLTV}% − ${fmt.kr(dm.d_totalGjeld)}) = ${fmt.kr(dm.d_releasableEquity)}`} color={dm.d_releasableEquity > 0 ? C.purple : C.textSec} />
        </div>
      </>}

      {/* ════════════════════════════════════════════════════════
          TAB 4 — DUE DILIGENCE
      ════════════════════════════════════════════════════════ */}
      {activeTab === "dd" && <>
        {p._dueDiligence ? (
          <>
            <DueDiligenceReport dd={p._dueDiligence} />
            <div style={{ marginTop: 14 }}>
              <button style={{ ...btn("danger"), padding: "7px 14px" }} onClick={() => onSaveDD(p.id, null)}>
                <X size={13} /> Fjern due diligence-analyse
              </button>
            </div>
          </>
        ) : (
          <div style={{ ...S.card, borderColor: `${C.teal}40` }}>
            <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 6, color: C.teal, display: "flex", alignItems: "center", gap: 7 }}>
              <FileText size={15} /> Kjør due diligence-analyse
            </div>
            <p style={{ fontSize: 12.5, color: C.textSec, margin: "0 0 16px", lineHeight: 1.6 }}>
              Last opp eiendomsdokumenter: salgsoppgave, tilstandsrapport, borettslagsdokumenter, takstrapport. AI analyserer dokumentene og genererer en komplett investor-rapport med teknisk risiko, juridisk risiko, skjulte kostnader og spørsmål til megler.
            </p>
            <div style={{ marginBottom: 12 }}>
              <label style={S.label}>Dokumenter (maks 5 PDF-er)</label>
              <input type="file" accept=".pdf" multiple style={{ ...S.input, cursor: "pointer", marginBottom: 5 }}
                onChange={(e) => { const inc = Array.from(e.target.files || []); setDdFiles((prev) => [...prev, ...inc].slice(0, 5)); e.target.value = ""; }} />
              <div style={{ fontSize: 11, color: C.textSec }}>Salgsoppgave · Tilstandsrapport · Borettslagsdokumenter · Takst · Andre vedlegg</div>
            </div>
            {ddFiles.length > 0 && (
              <div style={{ marginBottom: 12 }}>
                {ddFiles.map((file, i) => (
                  <div key={i} style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 10px", background: C.surface, borderRadius: 7, marginBottom: 4, border: `1px solid ${C.border}` }}>
                    <FileText size={12} color={C.teal} style={{ flexShrink: 0 }} />
                    <span style={{ flex: 1, fontSize: 12.5, color: C.textMid, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{file.name}</span>
                    <span style={{ fontSize: 11, color: C.textSec, flexShrink: 0 }}>{(file.size / 1024 / 1024).toFixed(1)} MB</span>
                    <button onClick={() => setDdFiles((prev) => prev.filter((_, j) => j !== i))} style={{ background: "none", border: "none", cursor: "pointer", color: C.textSec, padding: 2 }}><X size={12} /></button>
                  </div>
                ))}
              </div>
            )}
            {ddErr && <div style={{ color: C.red, fontSize: 13, marginBottom: 10, display: "flex", alignItems: "center", gap: 7 }}><AlertTriangle size={14} /> {ddErr}</div>}
            <button
              style={{ ...btn("ghost"), borderColor: `${C.teal}50`, color: ddFiles.length > 0 ? C.teal : C.textSec }}
              disabled={ddAnalyzing || ddFiles.length === 0}
              onClick={async () => {
                setDdErr(""); setDdAnalyzing(true);
                try {
                  const result = await aiDueDiligence(ddFiles);
                  onSaveDD(p.id, result);
                  setDdFiles([]);
                } catch (e) { setDdErr(e?.userMessage || e?.message || "Due diligence-analyse feilet."); }
                setDdAnalyzing(false);
              }}
            >
              {ddAnalyzing ? <Loader2 size={14} className="spin" /> : <FileText size={14} />}
              {ddAnalyzing ? `Analyserer ${ddFiles.length} dokument(er)…` : "Analyser dokumenter"}
            </button>
          </div>
        )}
      </>}
    </div>
  );
}

/* =====================================================================
   PARAMETERE
===================================================================== */
function SettingsView({ settings, onSave, onBack }) {
  const [s, setS] = useState(settings);
  const set = (k) => (v) => setS((o) => ({ ...o, [k]: v === "" ? "" : Number(v) }));
  const groups = [
    { title: "Finansiering", items: [["rente", "Lånerente", "%"], ["nedbetalingstid", "Nedbetalingstid", "år"], ["egenkapitalProsent", "Egenkapital", "%"], ["nesteKjopesum", "Antatt neste kjøpesum", "kr"]] },
    { title: "Standardantakelser", items: [["antattPrisvekst", "Antatt prisvekst (standard)", "%/år"], ["vakansrate", "Vakansrate (standard)", "%"], ["stresstestRente", "Stresstest renteøkning", "pp"]] },
    { title: "Harde filtre", items: [["maxEgenbetaling", "Maks egenbetaling", "kr/mnd"], ["minAvdragsdekning", "Min avdragsdekning", "%"], ["maxLTV", "Maks belåningsgrad", "%"], ["maxFellesgjeldAndel", "Maks fellesgjeldandel", "%"]] },
    { title: "Beregning", items: [["skattesats", "Skattesats leieinntekt", "%"], ["projeksjonsaar", "Projeksjonsperiode (fallback)", "år"], ["maxAllowedLTV", "Maks tillatt LTV (frigjørbar EK)", "%"]] },
  ];
  return (
    <div style={{ padding: 24, maxWidth: 760, margin: "0 auto" }}>
      <button style={{ ...btn("ghost"), marginBottom: 16 }} onClick={onBack}><ArrowLeft size={14} /> Tilbake</button>
      <h2 style={{ fontFamily: "'Syne',sans-serif", fontSize: 22, fontWeight: 800, margin: "0 0 6px", display: "flex", alignItems: "center", gap: 9 }}><SettingsIcon size={20} color={C.blue} /> Parametere</h2>
      <p style={{ color: C.textSec, fontSize: 13, margin: "0 0 20px" }}>Justeringer påvirker alle beregninger og rangering i sanntid.</p>
      {groups.map((g) => (
        <div key={g.title} style={{ ...S.card, marginBottom: 14 }}>
          <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 14, color: C.textMid }}>{g.title}</div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(2,1fr)", gap: 13 }}>
            {g.items.map(([k, l, suf]) => <Field key={k} label={l} suffix={suf} value={s[k]} onChange={set(k)} type="number" />)}
          </div>
        </div>
      ))}
      <label style={{ display: "flex", alignItems: "center", gap: 9, marginBottom: 18, fontSize: 13, color: C.textMid, cursor: "pointer" }}>
        <input type="checkbox" checked={s.kreverStresstest} onChange={(e) => setS((o) => ({ ...o, kreverStresstest: e.target.checked }))} />
        Krev at objektet består stresstest (+{s.stresstestRente} pp) som hardt filter
      </label>
      <button style={btn("primary")} onClick={() => { onSave(s); onBack(); }}>Lagre parametere</button>
    </div>
  );
}

/* =====================================================================
   BATCH-IMPORT  —  flere annonser på rad
===================================================================== */
function BatchImport({ onCommit, onCancel }) {
  const [tekst, setTekst] = useState("");
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [results, setResults] = useState([]); // {ok, data, raw, error}
  const [err, setErr] = useState("");

  const splitChunks = (t) =>
    t.split(/^\s*-{3,}\s*$/m).map((c) => c.trim()).filter((c) => c.length > 20);

  const run = async () => {
    const chunks = splitChunks(tekst);
    if (chunks.length === 0) { setErr("Lim inn minst én annonse. Skill flere med en linje som bare inneholder ---"); return; }
    setErr(""); setResults([]); setRunning(true);
    setProgress({ done: 0, total: chunks.length });
    const acc = [];
    for (let i = 0; i < chunks.length; i++) {
      try {
        const r = await aiBatchEstimer(chunks[i]);
        acc.push({ ok: true, data: { ...r, _aiNote: r.begrunnelse || "" }, include: true });
      } catch (e) {
        acc.push({ ok: false, error: "Kunne ikke tolke", raw: chunks[i].slice(0, 60) });
      }
      setProgress({ done: i + 1, total: chunks.length });
      setResults([...acc]);
    }
    setRunning(false);
  };

  const toggle = (i) => setResults((rs) => rs.map((r, j) => (j === i ? { ...r, include: !r.include } : r)));
  const valgte = results.filter((r) => r.ok && r.include);

  const commit = () => {
    onCommit(valgte.map((r) => {
      const d = { ...r.data }; delete d.begrunnelse; return d;
    }));
  };

  return (
    <div style={{ padding: 24, maxWidth: 1000, margin: "0 auto" }}>
      <button style={{ ...btn("ghost"), marginBottom: 16 }} onClick={onCancel}><ArrowLeft size={14} /> Tilbake</button>
      <h2 style={{ fontFamily: "'Syne',sans-serif", fontSize: 22, fontWeight: 800, margin: "0 0 6px" }}>Lim inn flere annonser</h2>
      <p style={{ color: C.textSec, fontSize: 13, margin: "0 0 18px" }}>
        Lim inn flere FINN-annonser etter hverandre. Skill hver annonse med en linje som bare inneholder <code style={{ background: C.surface, padding: "1px 6px", borderRadius: 4, color: C.amber }}>---</code>. Hver behandles automatisk (uthenting + estimering).
      </p>

      <div style={{ ...S.card, marginBottom: 16 }}>
        <textarea style={{ ...S.input, minHeight: 200, resize: "vertical", lineHeight: 1.5, fontFamily: "inherit" }}
          value={tekst} onChange={(e) => setTekst(e.target.value)}
          placeholder={"Annonse 1 — lim inn tekst…\n\n---\n\nAnnonse 2 — lim inn tekst…\n\n---\n\nAnnonse 3…"} />
        <div style={{ display: "flex", alignItems: "center", gap: 14, marginTop: 13 }}>
          <button style={btn("ai")} onClick={run} disabled={running}>
            {running ? <Loader2 size={14} className="spin" /> : <Sparkles size={14} />}
            {running ? `Behandler ${progress.done}/${progress.total}…` : "Behandle alle"}
          </button>
          {tekst.trim() && !running && <span style={{ fontSize: 12, color: C.textSec }}>{splitChunks(tekst).length} annonse(r) registrert</span>}
        </div>
        {running && (
          <div style={{ height: 5, background: C.border, borderRadius: 4, overflow: "hidden", marginTop: 12 }}>
            <div style={{ width: `${(progress.done / progress.total) * 100}%`, height: "100%", background: C.purple, transition: "width .3s" }} />
          </div>
        )}
        {err && <div style={{ color: C.red, fontSize: 13, marginTop: 12, display: "flex", alignItems: "center", gap: 7 }}><AlertTriangle size={14} /> {err}</div>}
      </div>

      {results.length > 0 && (
        <div style={{ ...S.card, padding: 0, overflow: "hidden", marginBottom: 16 }}>
          <div style={{ padding: "13px 18px", borderBottom: `1px solid ${C.border}`, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <div style={{ fontWeight: 700, fontSize: 13 }}>Resultater — {valgte.length} valgt</div>
            <div style={{ fontSize: 12, color: C.textSec }}>{results.filter((r) => !r.ok).length} feilet</div>
          </div>
          <div>
            {results.map((r, i) => (
              <div key={i} style={{ display: "flex", alignItems: "center", gap: 12, padding: "11px 18px", borderBottom: `1px solid ${C.border}40`, opacity: r.ok ? 1 : 0.55 }}>
                {r.ok ? (
                  <>
                    <input type="checkbox" checked={r.include} onChange={() => toggle(i)} />
                    <div style={{ flex: 1 }}>
                      <div style={{ fontSize: 13, fontWeight: 600, color: C.text }}>{r.data.adresse || "Ukjent adresse"}</div>
                      <div style={{ fontSize: 11.5, color: C.textSec }}>{[r.data.kommune, r.data.areal && `${r.data.areal} kvm`, r.data.eierform].filter(Boolean).join(" · ")}</div>
                    </div>
                    <div style={{ fontFamily: "'JetBrains Mono',monospace", fontSize: 13, color: C.textMid }}>{fmt.kr(r.data.prisantydning)}</div>
                    <div style={{ fontFamily: "'JetBrains Mono',monospace", fontSize: 12, color: C.green }}>{r.data.leieSannsynlig ? `${fmt.krK(r.data.leieSannsynlig)} leie` : "–"}</div>
                  </>
                ) : (
                  <><AlertTriangle size={14} color={C.red} /><div style={{ flex: 1, fontSize: 12.5, color: C.textSec }}>Feilet: «{r.raw}…»</div></>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {valgte.length > 0 && !running && (
        <button style={btn("primary")} onClick={commit}><Plus size={14} /> Legg til {valgte.length} bolig(er) i screener</button>
      )}
    </div>
  );
}

/* =====================================================================
   ROT-KOMPONENT
===================================================================== */
const DEFAULT_SETTINGS = {
  rente: 5.5, nedbetalingstid: 25, egenkapitalProsent: 25, nesteKjopesum: 3000000,
  antattPrisvekst: 3, vakansrate: 5, stresstestRente: 2,
  maxEgenbetaling: 5000, minAvdragsdekning: 50, maxLTV: 80, maxFellesgjeldAndel: 35,
  kreverStresstest: false,
  skattesats: 22,
  projeksjonsaar: 30,
  maxAllowedLTV: 85,
};

export default function App() {
  const [properties, setProperties] = useState([]);
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [view, setView] = useState("dashboard");
  const [selId, setSelId] = useState(null);
  const [editId, setEditId] = useState(null);
  const [loaded, setLoaded] = useState(false);
  const [filters, setFilters] = useState({ kommune: "", postnummer: "", prisMin: "", prisMax: "", minAreal: "", minSoverom: "", eierform: "" });
  const [sortBy, setSortBy] = useState("score");
  const [sortDir, setSortDir] = useState("desc");
  const [filterOpen, setFilterOpen] = useState(false);

  useEffect(() => {
    try { const r = localStorage.getItem("bs_props"); if (r) setProperties(JSON.parse(r)); } catch (e) {}
    try { const r = localStorage.getItem("bs_settings"); if (r) setSettings({ ...DEFAULT_SETTINGS, ...JSON.parse(r) }); } catch (e) {}
    setLoaded(true);
  }, []);

  const saveProps = (list) => { setProperties(list); try { localStorage.setItem("bs_props", JSON.stringify(list)); } catch (e) {} };
  const saveSettings = (s) => { setSettings(s); try { localStorage.setItem("bs_settings", JSON.stringify(s)); } catch (e) {} };

  const computed = useMemo(() => properties.map((p) => ({ ...p, ...calcMetrics(p, settings) })), [properties, settings]);

  const { rows, disq } = useMemo(() => {
    let pass = computed.filter((r) => passerFiltre(r, r, settings, filters));
    pass.sort((a, b) => {
      const va = a[sortBy] ?? 0, vb = b[sortBy] ?? 0;
      return sortDir === "desc" ? vb - va : va - vb;
    });
    return { rows: pass.slice(0, 20), disq: computed.length - pass.length };
  }, [computed, settings, filters, sortBy, sortDir]);

  const sel = computed.find((p) => p.id === selId);
  const editObj = properties.find((p) => p.id === editId);

  const onAddSave = (prop) => {
    if (editId) saveProps(properties.map((p) => (p.id === editId ? { ...prop, id: editId } : p)));
    else saveProps([...properties, { ...prop, id: Date.now().toString() }]);
    setEditId(null); setView("dashboard");
  };
  const onDelete = (id) => { saveProps(properties.filter((p) => p.id !== id)); if (selId === id) { setSelId(null); setView("dashboard"); } };

  const onBatchCommit = (list) => {
    const base = Date.now();
    const ny = list.map((p, i) => ({ ...p, id: `${base}_${i}` }));
    saveProps([...properties, ...ny]);
    setView("dashboard");
  };

  const onSaveDD = (id, ddResult) => {
    saveProps(properties.map((prop) => prop.id === id ? { ...prop, _dueDiligence: ddResult } : prop));
  };

  const onUpdateProperty = (id, changes) => {
    saveProps(properties.map((p) => p.id === id ? { ...p, ...changes } : p));
  };

  if (!loaded) return <div style={{ background: C.bg, minHeight: "100vh" }} />;

  return (
    <div style={{ fontFamily: "'DM Sans',system-ui,sans-serif", background: C.bg, minHeight: "100vh", color: C.text }}>
      <style>{`@import url('https://fonts.googleapis.com/css2?family=Syne:wght@700;800&family=DM+Sans:wght@400;500;600;700&family=JetBrains+Mono:wght@500;700;800&display=swap');
        .spin{animation:sp 1s linear infinite}@keyframes sp{to{transform:rotate(360deg)}}
        select option{background:${C.surface};color:${C.text}}
        ::-webkit-scrollbar{height:8px;width:8px}::-webkit-scrollbar-thumb{background:${C.border};border-radius:4px}
        input::placeholder{color:${C.textSec}}`}</style>

      <TopBar view={view} setView={(v) => { setEditId(null); setView(v); }} count={properties.length} />

      {view === "dashboard" && (
        <Dashboard rows={rows} totalCount={computed.length} disq={disq} filters={filters} setFilters={setFilters}
          sortBy={sortBy} setSortBy={setSortBy} sortDir={sortDir} setSortDir={setSortDir}
          filterOpen={filterOpen} setFilterOpen={setFilterOpen}
          onSelect={(id) => { setSelId(id); setView("detail"); }} onDelete={onDelete} onAdd={() => { setEditId(null); setView("add"); }} onBatch={() => setView("batch")} />
      )}
      {view === "add" && <AddProperty onSave={onAddSave} onCancel={() => { setEditId(null); setView("dashboard"); }} initial={editObj} />}
      {view === "batch" && <BatchImport onCommit={onBatchCommit} onCancel={() => setView("dashboard")} />}
      {view === "detail" && sel && <DetailView p={sel} s={settings} onBack={() => setView("dashboard")} onDelete={onDelete} onEdit={(id) => { setEditId(id); setView("add"); }} onSaveDD={onSaveDD} onUpdateProperty={onUpdateProperty} />}
      {view === "settings" && <SettingsView settings={settings} onSave={saveSettings} onBack={() => setView("dashboard")} />}
    </div>
  );
}
