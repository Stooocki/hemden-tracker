import { useState, useEffect, useRef } from "react";

const STORAGE_KEY = "hemden-tracker-v2";
const SORT_KEY = "hemden-tracker-sort";
const LAYOUT_KEY = "hemden-tracker-layout";
const EXPORT_KEY = "hemden-tracker-lastexport";

// ---- Sicherungen in IndexedDB (groß, getrennt vom Hauptspeicher) ----
function idbOpen() {
  return new Promise((res, rej) => {
    if (!window.indexedDB) return rej(new Error("no-idb"));
    const r = indexedDB.open("hemden-tracker", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("kv");
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function idbGet(k) {
  const db = await idbOpen();
  return new Promise((res, rej) => { const q = db.transaction("kv").objectStore("kv").get(k); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
}
async function idbSet(k, v) {
  const db = await idbOpen();
  return new Promise((res, rej) => { const t = db.transaction("kv", "readwrite"); t.objectStore("kv").put(v, k); t.oncomplete = () => res(); t.onerror = () => rej(t.error); });
}
async function loadSnaps() { try { const a = await idbGet("snaps"); return Array.isArray(a) ? a : []; } catch { return []; } }
async function pushSnap(shirts, reason, force = false) {
  try {
    if (!shirts.length) return;
    const list = await loadSnaps();
    if (!force && list.length && new Date(list[0].ts).toDateString() === new Date().toDateString() && reason === "Tagessicherung") return;
    await idbSet("snaps", [{ ts: Date.now(), reason, shirts }, ...list].slice(0, 8));
  } catch {}
}
function cleanShirts(arr) {
  const seen = new Set(), out = [];
  (Array.isArray(arr) ? arr : []).forEach((r, i) => {
    if (!r || typeof r !== "object" || Array.isArray(r)) return;
    let id = r.id; if (id == null || seen.has(id)) id = Date.now() + i + Math.random();
    seen.add(id);
    out.push({
      ...r, id, name: String(r.name || "Hemd"), colorId: r.colorId || "weiss",
      photo: typeof r.photo === "string" ? r.photo : null,
      lastWashed: r.lastWashed || null,
      wearLog: Array.isArray(r.wearLog) ? r.wearLog.filter(d => typeof d === "string") : [],
    });
  });
  return out;
}
function mergeShirts(cur, inc) {
  const m = new Map(cur.map(s => [s.id, s]));
  inc.forEach(s => {
    const ex = m.get(s.id);
    if (!ex) { m.set(s.id, s); return; }
    const log = [...new Set([...(ex.wearLog || []), ...(s.wearLog || [])])].sort();
    const lw = [ex.lastWashed, s.lastWashed].filter(Boolean).sort().at(-1) || null;
    m.set(s.id, { ...ex, ...s, photo: s.photo || ex.photo, wearLog: log, lastWashed: lw });
  });
  return [...m.values()];
}
function daysAgo(ts) { return Math.floor((Date.now() - ts) / 86400000); }

const SHIRT_COLORS = [
  { id: "weiss", label: "Weiß", hex: "#f8f8f6", border: "#d0ccc0" },
  { id: "hellblau", label: "Hellblau", hex: "#d6e8f5", border: "#8ab8d8" },
  { id: "blau", label: "Blau", hex: "#2a5fa5", border: "#1a3f75" },
  { id: "grau", label: "Grau", hex: "#a8a8a8", border: "#787878" },
  { id: "schwarz", label: "Schwarz", hex: "#2c2c2c", border: "#111" },
  { id: "rosa", label: "Rosa", hex: "#f0c8d0", border: "#d09098" },
  { id: "gestreift", label: "Gestreift", hex: "repeating-linear-gradient(90deg,#fff 0px,#fff 8px,#c8d8ee 8px,#c8d8ee 16px)", border: "#8ab8d8" },
];

const SORT_OPTIONS = [
  { id: "worn", label: "Oft getragen zuerst" },
  { id: "fresh", label: "Frisch zuerst" },
  { id: "alpha", label: "Alphabetisch" },
  { id: "recent", label: "Zuletzt getragen" },
];

function formatDate(dateStr) {
  if (!dateStr) return "—";
  return new Date(dateStr).toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" });
}

function wearsSinceWash(shirt) {
  const { lastWashed, wearLog = [] } = shirt;
  if (!lastWashed) return wearLog.length;
  return wearLog.filter(d => d > lastWashed).length;
}

function sortShirts(shirts, mode) {
  const arr = [...shirts];
  switch (mode) {
    case "worn": return arr.sort((a, b) => wearsSinceWash(b) - wearsSinceWash(a));
    case "fresh": return arr.sort((a, b) => wearsSinceWash(a) - wearsSinceWash(b));
    case "alpha": return arr.sort((a, b) => a.name.localeCompare(b.name, "de"));
    case "recent": return arr.sort((a, b) => {
      const aLast = (a.wearLog || []).at(-1) || "";
      const bLast = (b.wearLog || []).at(-1) || "";
      return bLast.localeCompare(aLast);
    });
    default: return arr;
  }
}

function StatusBadge({ count, lastWashed }) {
  if (!lastWashed && count === 0) return <span style={{ color: "#888", fontSize: 13 }}>Noch nie getragen</span>;
  if (count === 0) return <span style={{ background: "#e8f5e9", color: "#2e7d32", borderRadius: 20, padding: "2px 10px", fontSize: 13, fontWeight: 600 }}>✓ Frisch gewaschen</span>;
  if (count <= 2) return <span style={{ background: "#e8f5e9", color: "#2e7d32", borderRadius: 20, padding: "2px 10px", fontSize: 13, fontWeight: 600 }}>✓ {count}× getragen</span>;
  if (count <= 4) return <span style={{ background: "#fff8e1", color: "#f57f17", borderRadius: 20, padding: "2px 10px", fontSize: 13, fontWeight: 600 }}>⚠ {count}× getragen</span>;
  return <span style={{ background: "#fde8e8", color: "#c62828", borderRadius: 20, padding: "2px 10px", fontSize: 13, fontWeight: 600 }}>🔴 {count}× getragen</span>;
}

function ShirtIcon({ color }) {
  const isGradient = color.hex.startsWith("repeating");
  return (
    <svg viewBox="0 0 48 48" width="48" height="48">
      <defs>
        {isGradient && (
          <pattern id="stripes" x="0" y="0" width="16" height="1" patternUnits="userSpaceOnUse">
            <rect width="8" height="1" fill="#fff" />
            <rect x="8" width="8" height="1" fill="#c8d8ee" />
          </pattern>
        )}
      </defs>
      <path
        d="M6 14 L14 8 L18 12 C18 12 20 15 24 15 C28 15 30 12 30 12 L34 8 L42 14 L37 22 L33 19 L33 42 L15 42 L15 19 L11 22 Z"
        fill={isGradient ? "url(#stripes)" : color.hex}
        stroke={color.border}
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function compressImage(file, maxSize = 900) {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement("canvas");
        let w = img.width, h = img.height;
        if (w > h && w > maxSize) { h = Math.round(h * maxSize / w); w = maxSize; }
        else if (h > maxSize) { w = Math.round(w * maxSize / h); h = maxSize; }
        canvas.width = w; canvas.height = h;
        canvas.getContext("2d").drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL("image/jpeg", 0.82));
      };
      img.src = e.target.result;
    };
    reader.readAsDataURL(file);
  });
}

function PhotoUpload({ photo, onPhoto, size = 80 }) {
  const ref = useRef();
  return (
    <div onClick={() => ref.current.click()} style={{
      width: size, height: size, borderRadius: 12, overflow: "hidden",
      background: photo ? "transparent" : "#f0f0ee",
      border: photo ? "none" : "2px dashed #ccc",
      display: "flex", alignItems: "center", justifyContent: "center",
      cursor: "pointer", flexShrink: 0, position: "relative"
    }}>
      {photo ? <img src={photo} alt="Hemd" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
              : <span style={{ fontSize: 28, color: "#bbb" }}>📷</span>}
      {photo && <div style={{ position: "absolute", bottom: 0, left: 0, right: 0, background: "rgba(0,0,0,0.4)", color: "#fff", fontSize: 10, textAlign: "center", padding: "3px 0" }}>ändern</div>}
      <input ref={ref} type="file" accept="image/*" style={{ display: "none" }}
        onChange={async (e) => { if (e.target.files[0]) { onPhoto(await compressImage(e.target.files[0])); } }} />
    </div>
  );
}

const DEFAULT_SHIRTS = [
  { id: 1, name: "Hemd 1", colorId: "weiss", photo: null, lastWashed: null, wearLog: [] },
  { id: 2, name: "Hemd 2", colorId: "hellblau", photo: null, lastWashed: null, wearLog: [] },
  { id: 3, name: "Hemd 3", colorId: "blau", photo: null, lastWashed: null, wearLog: [] },
];

export default function HemdenTracker() {
  const initRef = useRef(null);
  if (initRef.current === null) {
    let list = DEFAULT_SHIRTS, bad = false, raw = null;
    try {
      raw = localStorage.getItem(STORAGE_KEY);
      if (raw) { const p = JSON.parse(raw); if (!Array.isArray(p)) throw new Error("format"); list = p; }
    } catch { bad = true; }
    initRef.current = { list, bad, raw };
  }
  const loadBad = initRef.current.bad;
  const [shirts, setShirts] = useState(initRef.current.list);
  const [saveErr, setSaveErr] = useState(false);
  const [lightbox, setLightbox] = useState(null);
  const [layout, setLayout] = useState(() => { try { return localStorage.getItem(LAYOUT_KEY) || "list"; } catch { return "list"; } });
  const [snaps, setSnaps] = useState([]);
  const [lastExport, setLastExport] = useState(() => { try { return +localStorage.getItem(EXPORT_KEY) || 0; } catch { return 0; } });
  const [imp, setImp] = useState(null);
  const [toast, setToast] = useState("");
  const [sortMode, setSortMode] = useState(() => localStorage.getItem(SORT_KEY) || "worn");
  const [view, setView] = useState("list");
  const [selected, setSelected] = useState(null);
  const [newName, setNewName] = useState("");
  const [newColor, setNewColor] = useState("weiss");
  const [newPhoto, setNewPhoto] = useState(null);
  const [confirmWash, setConfirmWash] = useState(null);
  const [showSort, setShowSort] = useState(false);
  const [importError, setImportError] = useState(null);
  const importRef = useRef();

  // Schreibt nur, wenn das Laden geklappt hat. Fehler werden sichtbar gemeldet.
  useEffect(() => {
    if (loadBad) return;
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(shirts)); setSaveErr(false); }
    catch { setSaveErr(true); }
  }, [shirts]);

  useEffect(() => {
    try { localStorage.setItem(SORT_KEY, sortMode); } catch {}
  }, [sortMode]);
  useEffect(() => { try { localStorage.setItem(LAYOUT_KEY, layout); } catch {} }, [layout]);

  useEffect(() => {
    if (loadBad) return;
    (async () => {
      try { if (navigator.storage?.persist) await navigator.storage.persist(); } catch {}
      await pushSnap(shirts, "Tagessicherung");
      setSnaps(await loadSnaps());
    })();
  }, []);

  function flash(m) { setToast(m); setTimeout(() => setToast(""), 3000); }
  async function safely(reason, fn) { await pushSnap(shirts, reason, true); fn(); setSnaps(await loadSnaps()); }

  const today = new Date().toISOString().split("T")[0];

  function markWorn(id) {
    setShirts(prev => prev.map(s => {
      if (s.id !== id) return s;
      const log = s.wearLog || [];
      if (log[log.length - 1] === today) return s;
      return { ...s, wearLog: [...log, today] };
    }));
  }

  function markWashed(id) {
    setShirts(prev => prev.map(s => s.id !== id ? s : { ...s, lastWashed: today }));
    setConfirmWash(null);
  }

  function updatePhoto(id, photo) {
    setShirts(prev => prev.map(s => s.id !== id ? s : { ...s, photo }));
  }

  function addShirt() {
    if (!newName.trim()) return;
    setShirts(prev => [...prev, { id: Date.now(), name: newName.trim(), colorId: newColor, photo: newPhoto, lastWashed: null, wearLog: [] }]);
    setNewName(""); setNewColor("weiss"); setNewPhoto(null);
    setView("list");
  }

  function deleteShirt(id) {
    if (!window.confirm("Dieses Hemd wirklich löschen?")) return;
    safely("Vor dem Löschen", () => { setShirts(prev => prev.filter(s => s.id !== id)); setView("list"); setSelected(null); });
  }

  // --- BACKUP: Export (Teilen-Menü, sonst Download) ---
  async function exportData() {
    const data = { app: "hemden-tracker", version: 3, exportedAt: new Date().toISOString(), shirts };
    const file = new File([JSON.stringify(data)], `hemden-backup-${today}.json`, { type: "application/json" });
    let done = false;
    try {
      if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: "Hemden-Tracker Backup" }); done = true; }
    } catch (e) { if (e && e.name === "AbortError") return; }
    if (!done) {
      const url = URL.createObjectURL(file);
      const a = document.createElement("a"); a.href = url; a.download = file.name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    }
    const now = Date.now(); setLastExport(now);
    try { localStorage.setItem(EXPORT_KEY, String(now)); } catch {}
    flash("Backup erstellt ✓");
  }

  // --- BACKUP: Import (prüfen, dann Zusammenführen oder Ersetzen) ---
  function importData(e) {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        let data = JSON.parse(ev.target.result);
        if (Array.isArray(data)) data = { shirts: data };
        if (!data || !Array.isArray(data.shirts)) throw new Error("Ungültiges Format");
        const clean = cleanShirts(data.shirts);
        if (!clean.length && data.shirts.length) throw new Error("leer");
        setImportError(null);
        setImp({ data: clean });
      } catch {
        setImportError("Datei konnte nicht gelesen werden. Es wurde nichts verändert.");
      }
    };
    reader.onerror = () => setImportError("Datei konnte nicht gelesen werden. Es wurde nichts verändert.");
    reader.readAsText(file);
  }
  function doImport(mode) {
    const inc = imp.data; setImp(null);
    safely("Vor dem Import", () => { setShirts(mode === "merge" ? mergeShirts(shirts, inc) : inc); setView("list"); flash("Import abgeschlossen ✓"); });
  }
  async function restoreSnap(x) {
    if (!window.confirm(`Sicherung vom ${new Date(x.ts).toLocaleString("de-DE")} (${x.shirts.length} Hemden) laden? Die aktuellen Daten werden vorher ebenfalls gesichert.`)) return;
    safely("Vor dem Wiederherstellen", () => { setShirts(cleanShirts(x.shirts)); setView("list"); flash("Sicherung geladen ✓"); });
  }
  function rawDownload() {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([initRef.current.raw || ""], { type: "application/json" }));
    a.download = "hemden-rohdaten.json"; a.click();
  }

  const selectedShirt = shirts.find(s => s.id === selected);

  const st = {
    wrap: { fontFamily: "'Inter', system-ui, sans-serif", maxWidth: 420, margin: "0 auto", background: "#f5f4f0", minHeight: "100vh", paddingBottom: 96 },
    header: { background: "#1a1a1a", color: "#fff", padding: "18px 20px 14px", display: "flex", alignItems: "center", justifyContent: "space-between" },
    title: { margin: 0, fontSize: 20, fontWeight: 700, letterSpacing: "-0.5px" },
    subtitle: { margin: "2px 0 0", fontSize: 12, color: "#999", fontWeight: 400 },
    card: { background: "#fff", borderRadius: 14, margin: "10px 14px", padding: "14px 16px", boxShadow: "0 1px 4px rgba(0,0,0,0.07)", cursor: "pointer", display: "flex", alignItems: "center", gap: 14 },
    cardInfo: { flex: 1, minWidth: 0 },
    cardName: { fontWeight: 600, fontSize: 15, margin: 0, color: "#1a1a1a" },
    cardSub: { fontSize: 12, color: "#888", margin: "2px 0 4px" },
    btn: (color = "#1a1a1a") => ({ background: color, color: "#fff", border: "none", borderRadius: 10, padding: "10px 18px", fontWeight: 600, fontSize: 14, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: 6 }),
    btnOutline: { background: "transparent", color: "#1a1a1a", border: "1.5px solid #d0d0d0", borderRadius: 10, padding: "9px 18px", fontWeight: 600, fontSize: 14, cursor: "pointer" },
    fab: { position: "fixed", bottom: 24, right: 20, background: "#1a1a1a", color: "#fff", border: "none", borderRadius: 50, width: 52, height: 52, fontSize: 26, cursor: "pointer", boxShadow: "0 4px 16px rgba(0,0,0,0.2)", display: "flex", alignItems: "center", justifyContent: "center" },
    input: { border: "1.5px solid #e0e0e0", borderRadius: 10, padding: "10px 14px", fontSize: 15, width: "100%", boxSizing: "border-box", outline: "none" },
    section: { padding: "10px 14px 0" },
    label: { fontSize: 11, fontWeight: 700, letterSpacing: 1, color: "#888", textTransform: "uppercase", margin: "14px 0 6px" },
  };

  function CardThumb({ shirt }) {
    const color = SHIRT_COLORS.find(c => c.id === shirt.colorId) || SHIRT_COLORS[0];
    if (shirt.photo) return (
      <div onClick={e => { e.stopPropagation(); openPhoto(shirt); }}
        style={{ width: 84, height: 108, borderRadius: 10, overflow: "hidden", flexShrink: 0, background: "#e8e6e0", border: "1px solid #e4e2dc" }}>
        <img src={shirt.photo} alt={shirt.name} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
      </div>
    );
    return <div style={{ width: 84, height: 108, borderRadius: 10, background: "#efeee9", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}><ShirtIcon color={color} /></div>;
  }

  function ColorDot({ shirt }) {
    const c = SHIRT_COLORS.find(x => x.id === shirt.colorId) || SHIRT_COLORS[0];
    const g = c.hex.startsWith("repeating");
    return <span title={c.label} style={{ display: "inline-block", width: 12, height: 12, borderRadius: 6, verticalAlign: "middle", marginRight: 6, background: g ? undefined : c.hex, backgroundImage: g ? c.hex : undefined, border: `1.5px solid ${c.border}` }} />;
  }

  if (loadBad) return (
    <div style={{ ...st.wrap, padding: 24 }}>
      <h2 style={{ margin: "0 0 10px" }}>⚠️ Daten konnten nicht geladen werden</h2>
      <p style={{ color: "#555", lineHeight: 1.5, fontSize: 14 }}>Zur Sicherheit wird <b>nichts überschrieben</b>. Sichere die Rohdaten und lade dann neu.</p>
      <button style={{ ...st.btn(), width: "100%", marginTop: 12 }} onClick={() => location.reload()}>Erneut versuchen</button>
      {initRef.current.raw && <button style={{ ...st.btnOutline, width: "100%", marginTop: 10 }} onClick={rawDownload}>Rohdaten sichern</button>}
    </div>
  );

  const overlays = (
    <>
      {saveErr && <div style={{ position: "fixed", top: 0, left: 0, right: 0, zIndex: 300, background: "#c62828", color: "#fff", padding: "10px 14px", fontSize: 13, fontWeight: 700, textAlign: "center" }}>⚠️ Speichern fehlgeschlagen (Speicher voll?). Bitte jetzt ein Backup erstellen (⚙️).</div>}
      {toast && <div style={{ position: "fixed", bottom: 24, left: "50%", transform: "translateX(-50%)", zIndex: 300, background: "#333", color: "#fff", padding: "10px 18px", borderRadius: 20, fontSize: 13, fontWeight: 600 }}>{toast}</div>}
      {lightbox && (
        <div onClick={() => setLightbox(null)} style={{ position: "fixed", inset: 0, zIndex: 400, background: "rgba(0,0,0,0.94)", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center" }}>
          <img src={lightbox.src} alt={lightbox.name} style={{ maxWidth: "100%", maxHeight: "86vh", objectFit: "contain", touchAction: "pinch-zoom" }} />
          <div style={{ color: "#fff", marginTop: 12, fontSize: 15, fontWeight: 600 }}>{lightbox.name}</div>
          <div style={{ color: "#aaa", marginTop: 4, fontSize: 12 }}>Tippen zum Schließen</div>
        </div>
      )}
      {imp && (
        <div style={{ position: "fixed", inset: 0, zIndex: 350, background: "rgba(0,0,0,0.6)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
          <div style={{ background: "#fff", borderRadius: 16, padding: 20, width: "100%", maxWidth: 400 }}>
            <p style={{ margin: "0 0 6px", fontWeight: 800, fontSize: 17 }}>📂 Backup importieren</p>
            <p style={{ margin: "0 0 12px", fontSize: 13, color: "#666", lineHeight: 1.5 }}>Datei: <b>{imp.data.length} Hemden</b>. Aktuell in der App: <b>{shirts.length}</b>. Vorher wird automatisch eine Sicherung angelegt.</p>
            <button style={{ ...st.btn(), width: "100%", marginBottom: 8 }} onClick={() => doImport("merge")}>Zusammenführen (nichts geht verloren)</button>
            <button style={{ ...st.btnOutline, width: "100%", marginBottom: 8, color: "#c62828", borderColor: "#e0b0b0" }} onClick={() => doImport("replace")}>Alles ersetzen</button>
            <button style={{ ...st.btnOutline, width: "100%", border: "none", color: "#888" }} onClick={() => setImp(null)}>Abbrechen</button>
          </div>
        </div>
      )}
    </>
  );
  const openPhoto = (shirt) => setLightbox({ src: shirt.photo, name: shirt.name });

  // --- LIST VIEW ---
  if (view === "list") {
    const sorted = sortShirts(shirts, sortMode);
    const currentSortLabel = SORT_OPTIONS.find(o => o.id === sortMode)?.label;
    return (
      <div style={st.wrap}>
        {overlays}
        <div style={st.header}>
          <div>
            <h1 style={st.title}>👔 Hemden-Tracker</h1>
            <p style={st.subtitle}>{shirts.length} Hemd{shirts.length !== 1 ? "en" : ""} im Schrank</p>
          </div>
          {/* Menü-Button */}
          <button onClick={() => setView("settings")} style={{ background: "none", border: "none", color: "#fff", fontSize: 22, cursor: "pointer", padding: 0 }}>⚙️</button>
        </div>

        {/* Sortier-Leiste */}
        <div style={{ background: "#fff", borderBottom: "1px solid #eee", padding: "8px 14px", display: "flex", alignItems: "center", gap: 8 }}>
          <span style={{ fontSize: 12, color: "#888" }}>Sortierung:</span>
          <button
            onClick={() => setShowSort(!showSort)}
            style={{ background: "#f0f0ee", border: "none", borderRadius: 8, padding: "5px 12px", fontSize: 13, fontWeight: 600, cursor: "pointer", display: "flex", alignItems: "center", gap: 4 }}
          >
            {currentSortLabel} {showSort ? "▲" : "▼"}
          </button>
          <button onClick={() => setLayout(layout === "grid" ? "list" : "grid")}
            style={{ marginLeft: "auto", background: "#f0f0ee", border: "none", borderRadius: 8, padding: "5px 12px", fontSize: 13, fontWeight: 600, cursor: "pointer" }}>
            {layout === "grid" ? "☰ Liste" : "▦ Große Fotos"}
          </button>
        </div>

        {/* Sortier-Dropdown */}
        {showSort && (
          <div style={{ background: "#fff", borderBottom: "1px solid #eee", padding: "4px 14px 8px" }}>
            {SORT_OPTIONS.map(o => (
              <button key={o.id} onClick={() => { setSortMode(o.id); setShowSort(false); }}
                style={{ display: "block", width: "100%", textAlign: "left", background: sortMode === o.id ? "#f0f0ee" : "none", border: "none", borderRadius: 8, padding: "9px 12px", fontSize: 14, fontWeight: sortMode === o.id ? 700 : 400, cursor: "pointer", color: sortMode === o.id ? "#1a1a1a" : "#555" }}>
                {sortMode === o.id ? "✓ " : "   "}{o.label}
              </button>
            ))}
          </div>
        )}

        <div style={{ paddingTop: 4 }}>
          {sorted.length === 0 && (
            <div style={{ textAlign: "center", color: "#aaa", padding: "40px 20px", fontSize: 15 }}>
              Noch keine Hemden. Füge dein erstes hinzu!
            </div>
          )}
          {layout === "grid" && sorted.length > 0 && (
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, padding: "6px 14px" }}>
              {sorted.map(shirt => {
                const count = wearsSinceWash(shirt);
                const wornToday = (shirt.wearLog || []).includes(today);
                return (
                  <div key={shirt.id} onClick={() => { setSelected(shirt.id); setView("detail"); }}
                    style={{ background: "#fff", borderRadius: 14, overflow: "hidden", boxShadow: "0 1px 4px rgba(0,0,0,0.07)", cursor: "pointer", display: "flex", flexDirection: "column" }}>
                    <div style={{ aspectRatio: "3 / 4", background: "#e8e6e0", display: "flex", alignItems: "center", justifyContent: "center", position: "relative" }}>
                      {shirt.photo
                        ? <img src={shirt.photo} alt={shirt.name} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                        : <ShirtIcon color={SHIRT_COLORS.find(c => c.id === shirt.colorId) || SHIRT_COLORS[0]} />}
                    </div>
                    <div style={{ padding: "8px 10px 10px" }}>
                      <p style={{ ...st.cardName, fontSize: 14, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}><ColorDot shirt={shirt} />{shirt.name}</p>
                      <div style={{ margin: "5px 0 7px" }}><StatusBadge count={count} lastWashed={shirt.lastWashed} /></div>
                      {wornToday
                        ? <div style={{ fontSize: 12, color: "#2e7d32", fontWeight: 600 }}>✓ Heute getragen</div>
                        : <button style={{ ...st.btn(), fontSize: 12, padding: "7px 10px", width: "100%" }} onClick={e => { e.stopPropagation(); markWorn(shirt.id); }}>Getragen</button>}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          {layout !== "grid" && sorted.map(shirt => {
            const count = wearsSinceWash(shirt);
            const wornToday = (shirt.wearLog || []).includes(today);
            return (
              <div key={shirt.id} style={st.card} onClick={() => { setSelected(shirt.id); setView("detail"); }}>
                <CardThumb shirt={shirt} />
                <div style={st.cardInfo}>
                  <p style={st.cardName}><ColorDot shirt={shirt} />{shirt.name}</p>
                  <p style={st.cardSub}>Gewaschen: {formatDate(shirt.lastWashed)}</p>
                  <StatusBadge count={count} lastWashed={shirt.lastWashed} />
                </div>
                <div>
                  {wornToday
                    ? <span style={{ fontSize: 11, color: "#2e7d32", fontWeight: 600, textAlign: "center", display: "block" }}>✓ Heute<br />getragen</span>
                    : <button style={{ ...st.btn(), fontSize: 12, padding: "7px 12px" }}
                        onClick={e => { e.stopPropagation(); markWorn(shirt.id); }}>Getragen</button>
                  }
                </div>
              </div>
            );
          })}
        </div>
        <button style={st.fab} onClick={() => setView("add")}>+</button>
      </div>
    );
  }

  // --- SETTINGS VIEW ---
  if (view === "settings") {
    return (
      <div style={st.wrap}>
        {overlays}
        <div style={st.header}>
          <button onClick={() => setView("list")} style={{ background: "none", border: "none", color: "#fff", fontSize: 22, cursor: "pointer", padding: 0 }}>←</button>
          <h1 style={{ ...st.title, flex: 1, textAlign: "center" }}>Einstellungen</h1>
          <div style={{ width: 32 }} />
        </div>
        <div style={{ padding: "16px" }}>

          {/* Backup Export */}
          <div style={{ background: "#fff", borderRadius: 14, padding: "18px 16px", marginBottom: 12, boxShadow: "0 1px 4px rgba(0,0,0,0.07)" }}>
            <p style={{ margin: "0 0 4px", fontWeight: 700, fontSize: 15 }}>💾 Backup speichern / teilen</p>
            <p style={{ margin: "0 0 14px", fontSize: 13, color: "#888" }}>Speichert alle Hemden und Daten als JSON-Datei. Wichtig bei Handywechsel oder wenn der Browser-Speicher gelöscht wird. Letztes Backup: <b style={{ color: lastExport && daysAgo(lastExport) <= 14 ? "#444" : "#c62828" }}>{lastExport ? (daysAgo(lastExport) === 0 ? "heute" : `vor ${daysAgo(lastExport)} Tagen`) : "noch nie"}</b></p>
            <button style={{ ...st.btn("#1565c0"), width: "100%" }} onClick={exportData}>
              Backup speichern / teilen
            </button>
          </div>

          {/* Backup Import */}
          <div style={{ background: "#fff", borderRadius: 14, padding: "18px 16px", marginBottom: 12, boxShadow: "0 1px 4px rgba(0,0,0,0.07)" }}>
            <p style={{ margin: "0 0 4px", fontWeight: 700, fontSize: 15 }}>📂 Backup importieren</p>
            <p style={{ margin: "0 0 14px", fontSize: 13, color: "#888" }}>Stellt Daten aus einer Backup-Datei wieder her. Du kannst zusammenführen oder ersetzen.</p>
            {importError && <p style={{ color: "#c62828", fontSize: 13, margin: "0 0 10px" }}>{importError}</p>}
            <button style={{ ...st.btn("#2e7d32"), width: "100%" }} onClick={() => importRef.current.click()}>
              Backup laden
            </button>
            <input ref={importRef} type="file" accept=".json" style={{ display: "none" }} onChange={importData} />
          </div>

          {/* Automatische Sicherungen */}
          <div style={{ background: "#fff", borderRadius: 14, padding: "18px 16px", marginBottom: 12, boxShadow: "0 1px 4px rgba(0,0,0,0.07)" }}>
            <p style={{ margin: "0 0 4px", fontWeight: 700, fontSize: 15 }}>🛟 Automatische Sicherungen</p>
            <p style={{ margin: "0 0 10px", fontSize: 12, color: "#888" }}>Täglich sowie vor Löschen und Import, nur auf diesem Gerät. Ersetzt kein Datei-Backup.</p>
            {snaps.length === 0 && <p style={{ fontSize: 13, color: "#aaa", margin: 0 }}>Noch keine.</p>}
            {snaps.map(x => (
              <div key={x.ts} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, padding: "8px 0", borderTop: "1px solid #f0f0f0" }}>
                <div style={{ fontSize: 13 }}>{new Date(x.ts).toLocaleString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" })}
                  <div style={{ fontSize: 11, color: "#888" }}>{x.reason} · {x.shirts.length} Hemden</div></div>
                <button style={{ ...st.btn(), padding: "7px 12px", fontSize: 12 }} onClick={() => restoreSnap(x)}>Laden</button>
              </div>
            ))}
          </div>

          {/* Danger Zone */}
          <div style={{ background: "#fff", borderRadius: 14, padding: "18px 16px", boxShadow: "0 1px 4px rgba(0,0,0,0.07)" }}>
            <p style={{ margin: "0 0 4px", fontWeight: 700, fontSize: 15, color: "#c62828" }}>⚠️ Alle Daten löschen</p>
            <p style={{ margin: "0 0 14px", fontSize: 13, color: "#888" }}>Löscht alle Hemden. Eine automatische Sicherung wird vorher angelegt, ein eigenes Backup ist trotzdem ratsam.</p>
            <button style={{ ...st.btn("#c62828"), width: "100%" }}
              onClick={() => { if (window.confirm("Wirklich alle Daten löschen? Eine automatische Sicherung wird vorher angelegt.")) { safely("Vor Alles löschen", () => { setShirts([]); setView("list"); }); } }}>
              Alle Daten löschen
            </button>
          </div>
        </div>
      </div>
    );
  }

  // --- DETAIL VIEW ---
  if (view === "detail" && selectedShirt) {
    const shirt = selectedShirt;
    const color = SHIRT_COLORS.find(c => c.id === shirt.colorId) || SHIRT_COLORS[0];
    const count = wearsSinceWash(shirt);
    const wornToday = (shirt.wearLog || []).includes(today);
    const wearLog = [...(shirt.wearLog || [])].reverse().slice(0, 10);
    const timesWornTotal = (shirt.wearLog || []).length;

    return (
      <div style={st.wrap}>
        {overlays}
        <div style={st.header}>
          <button onClick={() => setView("list")} style={{ background: "none", border: "none", color: "#fff", fontSize: 22, cursor: "pointer", padding: 0 }}>←</button>
          <h1 style={{ ...st.title, flex: 1, textAlign: "center" }}>{shirt.name}</h1>
          <button onClick={() => deleteShirt(shirt.id)} style={{ background: "none", border: "none", color: "#ff6b6b", fontSize: 18, cursor: "pointer", padding: 0 }}>🗑</button>
        </div>

        <div style={{ position: "relative", background: shirt.photo ? "#111" : "#e8e6e0", height: shirt.photo ? 380 : 200, display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden" }}>
          {shirt.photo
            ? <img src={shirt.photo} alt={shirt.name} onClick={() => openPhoto(shirt)} style={{ width: "100%", height: "100%", objectFit: "contain", cursor: "zoom-in" }} />
            : <ShirtIcon color={color} />}
          <label style={{ position: "absolute", bottom: 10, right: 12, background: "rgba(0,0,0,0.55)", color: "#fff", borderRadius: 20, padding: "5px 12px", fontSize: 12, cursor: "pointer", fontWeight: 600 }}>
            {shirt.photo ? "📷 Foto ändern" : "📷 Foto hinzufügen"}
            <input type="file" accept="image/*" style={{ display: "none" }}
              onChange={async (e) => { if (e.target.files[0]) { updatePhoto(shirt.id, await compressImage(e.target.files[0])); } }} />
          </label>
        </div>

        <div style={{ background: "#fff", padding: "16px 16px 12px", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div>
            <StatusBadge count={count} lastWashed={shirt.lastWashed} />
            <p style={{ color: "#888", fontSize: 12, margin: "6px 0 0" }}>Gewaschen: <strong>{formatDate(shirt.lastWashed)}</strong></p>
            <p style={{ color: "#888", fontSize: 12, margin: "3px 0 0" }}>{timesWornTotal}× getragen insgesamt</p>
          </div>
          {shirt.photo && (
            <button onClick={() => updatePhoto(shirt.id, null)}
              style={{ background: "none", border: "none", color: "#aaa", fontSize: 11, cursor: "pointer", textDecoration: "underline" }}>
              Foto löschen
            </button>
          )}
        </div>

        <div style={st.section}>
          <div style={{ display: "flex", gap: 10, marginTop: 4 }}>
            {wornToday
              ? <div style={{ ...st.btn("#2e7d32"), flex: 1, opacity: 0.7, cursor: "default" }}>✓ Heute getragen</div>
              : <button style={{ ...st.btn(), flex: 1 }} onClick={() => markWorn(shirt.id)}>👔 Heute getragen</button>}
            <button style={{ ...st.btn("#1565c0"), flex: 1 }} onClick={() => setConfirmWash(shirt.id)}>🧺 Gewaschen</button>
          </div>
        </div>

        {confirmWash === shirt.id && (
          <div style={{ background: "#fff8e1", border: "1.5px solid #ffe082", borderRadius: 12, margin: "12px 14px", padding: 16 }}>
            <p style={{ margin: "0 0 12px", fontWeight: 600, fontSize: 15 }}>Als heute gewaschen markieren?</p>
            <div style={{ display: "flex", gap: 10 }}>
              <button style={{ ...st.btn("#1565c0"), flex: 1 }} onClick={() => markWashed(shirt.id)}>Ja, gewaschen</button>
              <button style={{ ...st.btnOutline, flex: 1 }} onClick={() => setConfirmWash(null)}>Abbrechen</button>
            </div>
          </div>
        )}

        <div style={st.section}>
          <div style={st.label}>Zuletzt getragen</div>
          {wearLog.length === 0
            ? <p style={{ color: "#aaa", fontSize: 13 }}>Noch keine Einträge</p>
            : wearLog.map((d, i) => (
              <div key={i} style={{ display: "flex", justifyContent: "space-between", padding: "8px 0", borderBottom: "1px solid #f0f0f0", fontSize: 14 }}>
                <span>{formatDate(d)}</span>
                <span style={{ color: "#aaa", fontSize: 12 }}>{d === today ? "Heute" : new Date(d).toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit" })}</span>
              </div>
            ))}
        </div>
      </div>
    );
  }

  // --- ADD VIEW ---
  if (view === "add") {
    return (
      <div style={st.wrap}>
        {overlays}
        <div style={st.header}>
          <button onClick={() => { setView("list"); setNewPhoto(null); }} style={{ background: "none", border: "none", color: "#fff", fontSize: 22, cursor: "pointer", padding: 0 }}>←</button>
          <h1 style={{ ...st.title, flex: 1, textAlign: "center" }}>Neues Hemd</h1>
          <div style={{ width: 32 }} />
        </div>
        <div style={{ padding: "20px 16px" }}>
          <div style={st.label}>Foto (optional)</div>
          <div style={{ display: "flex", alignItems: "center", gap: 16, marginBottom: 8 }}>
            <PhotoUpload photo={newPhoto} onPhoto={setNewPhoto} size={90} />
            <p style={{ color: "#888", fontSize: 13, margin: 0 }}>
              {newPhoto ? "Foto ausgewählt ✓" : "Tippe auf das Kamera-Symbol um ein Foto aufzunehmen oder aus der Galerie zu wählen."}
            </p>
          </div>
          <div style={st.label}>Name</div>
          <input style={st.input} placeholder="z.B. Weißes Oxford, Blaues Slim Fit..."
            value={newName} onChange={e => setNewName(e.target.value)} />
          <div style={st.label}>Farbe (Fallback ohne Foto)</div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 10, marginTop: 4 }}>
            {SHIRT_COLORS.map(c => {
              const isGradient = c.hex.startsWith("repeating");
              return (
                <button key={c.id} onClick={() => setNewColor(c.id)} title={c.label}
                  style={{ width: 44, height: 44, borderRadius: 10, background: isGradient ? undefined : c.hex, backgroundImage: isGradient ? c.hex : undefined, border: newColor === c.id ? "3px solid #1a1a1a" : `2px solid ${c.border}`, cursor: "pointer", boxShadow: newColor === c.id ? "0 0 0 2px #fff, 0 0 0 4px #1a1a1a" : "none" }} />
              );
            })}
          </div>
          <p style={{ fontSize: 12, color: "#888", margin: "6px 0 20px" }}>{SHIRT_COLORS.find(c => c.id === newColor)?.label}</p>
          <div style={{ display: "flex", gap: 10 }}>
            <button style={{ ...st.btn(), flex: 1, opacity: newName.trim() ? 1 : 0.4 }} onClick={addShirt} disabled={!newName.trim()}>
              Hemd hinzufügen
            </button>
            <button style={st.btnOutline} onClick={() => { setView("list"); setNewPhoto(null); }}>Abbrechen</button>
          </div>
        </div>
      </div>
    );
  }

  return null;
}
