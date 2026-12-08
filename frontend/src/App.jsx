import React, { useState, useEffect, useMemo } from "react";
import Plotly from "plotly.js-dist-min";
import createPlotlyComponent from "react-plotly.js/factory";
import * as XLSX from "xlsx";

const Plot = createPlotlyComponent(Plotly);
const isLocalHost = ["localhost", "127.0.0.1"].includes(window.location.hostname);
const API_URL = import.meta.env.VITE_API_URL || (isLocalHost ? "http://127.0.0.1:8000" : "");

const DEFAULT_MODE1_ROWS = [
  { Speed_STW_kn: 14.5, P_Trial_kW: 6450, PMB_Model_Ballast_kW: 6385, PMD_Model_Design_kW: 7377, PMS_Model_Scantling_kW: 8330 },
  { Speed_STW_kn: 15.0, P_Trial_kW: 7400, PMB_Model_Ballast_kW: 7303, PMD_Model_Design_kW: 8347, PMS_Model_Scantling_kW: 9332 },
  { Speed_STW_kn: 15.5, P_Trial_kW: 8320, PMB_Model_Ballast_kW: 8362, PMD_Model_Design_kW: 9472, PMS_Model_Scantling_kW: 10559 },
  { Speed_STW_kn: 16.0, P_Trial_kW: 9500, PMB_Model_Ballast_kW: 9571, PMD_Model_Design_kW: 10794, PMS_Model_Scantling_kW: 12091 },
];

const DEFAULT_MODE2_ROWS = [
  { Speed_STW_kn: 13.2, Shaft_Power_kW: 4650 },
  { Speed_STW_kn: 14.0, Shaft_Power_kW: 5650 },
  { Speed_STW_kn: 14.5, Shaft_Power_kW: 6450 },
  { Speed_STW_kn: 15.0, Shaft_Power_kW: 7400 },
  { Speed_STW_kn: 15.22, Shaft_Power_kW: 7739 },
  { Speed_STW_kn: 15.5, Shaft_Power_kW: 8320 },
  { Speed_STW_kn: 16.0, Shaft_Power_kW: 9500 },
];

const DEFAULT_BENCHMARKS = [
  { Speed_STW_kn: 14.5, Condition: "TD", Yard_Power_kW: 7452, Predicted_kW: null, Power_Err_Pct: null, Speed_Err_kn: null },
  { Speed_STW_kn: 15.0, Condition: "TD", Yard_Power_kW: 8458, Predicted_kW: null, Power_Err_Pct: null, Speed_Err_kn: null },
  { Speed_STW_kn: 15.5, Condition: "TD", Yard_Power_kW: 9424, Predicted_kW: null, Power_Err_Pct: null, Speed_Err_kn: null },
  { Speed_STW_kn: 16.0, Condition: "TD", Yard_Power_kW: 10714, Predicted_kW: null, Power_Err_Pct: null, Speed_Err_kn: null },
  { Speed_STW_kn: 14.5, Condition: "TS", Yard_Power_kW: 8415, Predicted_kW: null, Power_Err_Pct: null, Speed_Err_kn: null },
  { Speed_STW_kn: 15.0, Condition: "TS", Yard_Power_kW: 9456, Predicted_kW: null, Power_Err_Pct: null, Speed_Err_kn: null },
  { Speed_STW_kn: 15.5, Condition: "TS", Yard_Power_kW: 10506, Predicted_kW: null, Power_Err_Pct: null, Speed_Err_kn: null },
  { Speed_STW_kn: 16.0, Condition: "TS", Yard_Power_kW: 12001, Predicted_kW: null, Power_Err_Pct: null, Speed_Err_kn: null },
];

function normalizeMode1Rows(rawRows, refIsBallast) {
  return rawRows.map((row) => {
    const out = { Speed_STW_kn: null, P_Trial_kW: null, PMB_Model_Ballast_kW: null, PMD_Model_Design_kW: null, PMS_Model_Scantling_kW: null };
    for (const [k, v] of Object.entries(row)) {
      const clean = k.trim().toLowerCase().replace(/\s+/g, "_");
      const num = v === "" || v === null || v === undefined ? null : Number(v);
      if (["speed_stw_kn", "speed", "speed_kn", "stw", "v", "knots"].includes(clean)) out.Speed_STW_kn = num;
      else if (["p_trial_kw", "p_trial", "trial", "trial_kw"].includes(clean) || (refIsBallast && ["ptb", "ptb_kw"].includes(clean)) || (!refIsBallast && ["ptd", "ptd_kw"].includes(clean))) out.P_Trial_kW = num;
      else if (["pmb_model_ballast_kw", "pmb", "pmb_kw", "model_ballast"].includes(clean)) out.PMB_Model_Ballast_kW = num;
      else if (["pmd_model_design_kw", "pmd", "pmd_kw", "model_design"].includes(clean)) out.PMD_Model_Design_kW = num;
      else if (["pms_model_scantling_kw", "pms", "pms_kw", "model_scantling"].includes(clean)) out.PMS_Model_Scantling_kW = num;
    }
    return out;
  });
}

function downloadCSV(rows, filename) {
  if (!rows || !rows.length) return;
  const headers = Object.keys(rows[0]);
  const csv = [headers.join(","), ...rows.map((r) => headers.map((h) => r[h] ?? "").join(","))].join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
}

export default function App() {
  const [cfg, setCfg] = useState({
    calc_mode: "mode1",
    ref_condition: "ballast",
    vessel_name: "PACIFIC STAR",
    tb_mean: 5.5,
    td_mean: 10.55,
    ts_mean: 12.8,
    enable_scantling: true,
    enable_custom_draft: false,
    t_custom: 8.5,
    chart_style: "report",
    v_min_plot: 13.0,
    v_max_plot: 16.0,
    v_step_plot: 0.5,
    p_min_plot: 4000,
    p_max_plot: 13500,
    p_step_plot: 500,
    auto_y_max: false,
    fit_method: "2nd-Order",
    vessel_type: "Tanker / Bulker / Chip Carrier",
    bow_type: "Large Bulbous Bow",
    stern_type: "Normal / U-Stern",
    twin_screw: false,
    lbp: 210.6,
    breadth: 37.0,
    t_design_ref: 10.55,
    prop_dia: 6.1,
    tb_aft: 6.5, disp_b: 33450.82, wsa_b: 7883.91, cb_b: 0.7643, cp_b: 0.769,
    td_aft: 10.55, disp_d: 67719.55, wsa_d: 10302.23, cb_d: 0.8052, cp_d: 0.8078,
    ts_aft: 12.8, disp_s: 83996.32, wsa_s: 11364.68, cb_s: 0.8229, cp_s: 0.8251,
    custom_calib: null,
    tab2_ref: "plot2",
    plot1: { mcr_kw: 10470, csr_pct: 85, shaft_eff_pct: 98.0, sm_mode: 1, sm_pct: 15 },
    plot2: { mcr_kw: 10470, csr_pct: 85, shaft_eff_pct: 98.0, sm_mode: 3, sm_pct: 15 },
    mode1_rows: DEFAULT_MODE1_ROWS,
    mode2_rows: DEFAULT_MODE2_ROWS,
  });

  const [workbook, setWorkbook] = useState(null);
  const [sheetNames, setSheetNames] = useState([]);
  const [selectedSheet, setSelectedSheet] = useState("");
  const [uploadStatus, setUploadStatus] = useState("");
  const [benchmarks, setBenchmarks] = useState(DEFAULT_BENCHMARKS);
  const [calibResult, setCalibResult] = useState(null);
  const [results, setResults] = useState(null);
  const [error, setError] = useState("");
  const [activeTab, setActiveTab] = useState("iso_speed");  

  const [fullscreenPlot, setFullscreenPlot] = useState(null); // "plot1" | "plot2" | null
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === "Escape") setFullscreenPlot(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const fullscreenSvg =
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M3 3h6v2H5v4H3V3zm12 0h6v6h-2V5h-4V3zM3 15h2v4h4v2H3v-6zm16 0h2v6h-6v-2h4v-4z"/></svg>';

  const plot1Config = useMemo(() => ({
    responsive: true,
    displayModeBar: true,
    displaylogo: false,
    toImageButtonOptions: {
      format: "png",
      filename: `${cfg.vessel_name.replace(/\s+/g, "_")}_plot1`,
      height: 850,
      width: 1300,
      scale: 2,
    },
    modeBarButtonsToAdd: [
      {
        name: "View fullscreen",
        icon: { svg: fullscreenSvg },
        click: () => setFullscreenPlot((prev) => (prev === "plot1" ? null : "plot1")),
      },
    ],
  }), [cfg.vessel_name]);

  const plot2Config = useMemo(() => ({
    responsive: true,
    displayModeBar: true,
    displaylogo: false,
    toImageButtonOptions: {
      format: "png",
      filename: `${cfg.vessel_name.replace(/\s+/g, "_")}_plot2`,
      height: 850,
      width: 1300,
      scale: 2,
    },
    modeBarButtonsToAdd: [
      {
        name: "View fullscreen",
        icon: { svg: fullscreenSvg },
        click: () => setFullscreenPlot((prev) => (prev === "plot2" ? null : "plot2")),
      },
    ],
  }), [cfg.vessel_name]);

  const runCalculation = async (currentCfg = cfg) => {
    setError("");
    try {
      const res = await fetch(`${API_URL}/api/calculate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ payload: currentCfg }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Calculation failed");
      setResults(data);
    } catch (err) {
      setError(err.message);
    }
  };

  useEffect(() => {
    runCalculation();
  }, []);

  const setField = (key, val, recalc = false) => {
    const next = { ...cfg, [key]: val };
    setCfg(next);
    if (recalc) runCalculation(next);
  };

  const updatePlotCfg = (plotKey, field, val, shouldRecalc = false) => {
    const next = { ...cfg, [plotKey]: { ...cfg[plotKey], [field]: val } };
    setCfg(next);
    if (shouldRecalc) runCalculation(next);
  };

  const handleFileUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (evt) => {
      try {
        const wb = XLSX.read(evt.target.result, { type: "array" });
        setWorkbook(wb);
        setSheetNames(wb.SheetNames);
        const firstSheet = wb.SheetNames[0];
        setSelectedSheet(firstSheet);
        loadSheetData(wb, firstSheet, file.name);
      } catch (err) {
        setError(`Could not parse file: ${err.message}`);
      }
    };
    reader.readAsArrayBuffer(file);
  };

  const loadSheetData = (wb, sheetName, fileName = "uploaded file") => {
    const raw = XLSX.utils.sheet_to_json(wb.Sheets[sheetName], { defval: null });
    const normalized = normalizeMode1Rows(raw, cfg.ref_condition === "ballast");
    const valid = normalized.filter((r) => r.Speed_STW_kn !== null && r.P_Trial_kW !== null);
    if (valid.length < 3) {
      setError("Uploaded sheet must contain at least 3 valid rows with Speed, P_Trial, PMB, and PMD columns.");
      return;
    }
    setUploadStatus(`Loaded ${valid.length} rows from ${fileName} (${sheetName})`);
    const next = { ...cfg, mode1_rows: valid };
    setCfg(next);
    runCalculation(next);
  };

  // Upload CSV / Excel for Step 5 Yard Benchmarks
  const handleBenchmarkUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (evt) => {
      try {
        const wb = XLSX.read(evt.target.result, { type: "array" });
        const raw = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: null });
        const mapped = raw
          .map((r) => ({
            Speed_STW_kn: Number(r.Speed_STW_kn ?? r.Speed ?? r.STW),
            Condition: String(r.Condition ?? r.Draft ?? "TD").trim().toUpperCase(),
            Yard_Power_kW: Number(r.Yard_Power_kW ?? r.Power ?? r.P_Yard),
            Predicted_kW: null,
            Power_Err_Pct: null,
            Speed_Err_kn: null,
          }))
          .filter((r) => !Number.isNaN(r.Speed_STW_kn) && !Number.isNaN(r.Yard_Power_kW));
        if (mapped.length < 2) throw new Error("Benchmark file needs at least 2 valid rows.");
        setBenchmarks(mapped);
      } catch (err) {
        setError(`Benchmark upload error: ${err.message}`);
      }
    };
    reader.readAsArrayBuffer(file);
  };

  const runCalibration = async () => {
    setError("");
    try {
      const res = await fetch(`${API_URL}/api/calibrate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ payload: cfg, benchmarks }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Calibration failed");
      setCalibResult(data);
      if (data.evaluated_rows) setBenchmarks(data.evaluated_rows);
      const next = { ...cfg, custom_calib: data.custom_calib };
      setCfg(next);
      runCalculation(next);
    } catch (err) {
      setError(err.message);
    }
  };

  const updateCell = (tableKey, idx, field, val) => {
    const rows = [...cfg[tableKey]];
    rows[idx] = { ...rows[idx], [field]: val === "" ? null : parseFloat(val) };
    setCfg({ ...cfg, [tableKey]: rows });
  };

  const addRow = (tableKey) => {
    const template = tableKey === "mode1_rows"
      ? { Speed_STW_kn: 16.5, P_Trial_kW: 0, PMB_Model_Ballast_kW: 0, PMD_Model_Design_kW: 0, PMS_Model_Scantling_kW: 0 }
      : { Speed_STW_kn: 16.5, Shaft_Power_kW: 0 };
    setCfg({ ...cfg, [tableKey]: [...cfg[tableKey], template] });
  };

  const addBenchmarkRow = () => {
    setBenchmarks([
      ...benchmarks,
      { Speed_STW_kn: 16.5, Condition: cfg.ref_condition === "ballast" ? "TD" : "TB", Yard_Power_kW: 11000, Predicted_kW: null, Power_Err_Pct: null, Speed_Err_kn: null },
    ]);
  };

  const removeBenchmarkRow = (idx) => {
    setBenchmarks(benchmarks.filter((_, i) => i !== idx));
  };

  const diag = results?.diagnostics;
  const kpiSpeeds = results ? (cfg.plot2.sm_mode !== 1 ? results.kpis.p2_speeds : results.kpis.p1_speeds) : {};

  return (
    <div style={{ display: "flex", minHeight: "100vh", fontFamily: "system-ui, sans-serif", background: "#f8fafc" }}>
      {/* SIDEBAR */}
      <aside style={{ width: 360, padding: 18, background: "#ffffff", borderRight: "1px solid #cbd5e1", overflowY: "auto", maxHeight: "100vh" }}>
        <h3 style={{ marginTop: 0 }}>0. Methodology & Baseline</h3>
        <label style={lbl}>Calculation Mode</label>
        <select style={inp} value={cfg.calc_mode} onChange={(e) => setField("calc_mode", e.target.value, true)}>
          <option value="mode1">Mode 1: Exact Model-Test + Trial Correlation</option>
          <option value="mode2">Mode 2: No-Model-Test Holtrop-Mennen Physics</option>
        </select>

        <label style={lbl}>Known Sea Trial Baseline</label>
        <select style={inp} value={cfg.ref_condition} onChange={(e) => setField("ref_condition", e.target.value, true)}>
          <option value="ballast">Ballast Condition (TB) → Compute TD & TS</option>
          <option value="design">Design Condition (TD) → Compute TB & TS</option>
        </select>

        <label style={lbl}>Vessel Name / ID</label>
        <input style={inp} value={cfg.vessel_name} onChange={(e) => setField("vessel_name", e.target.value)} onBlur={() => runCalculation()} />

        {/* PLOT 1 & PLOT 2 ENGINE SETTINGS */}
        {[
          { key: "plot1", title: "📈 Plot 1 (3A) — Engine & Sea Margin" },
          { key: "plot2", title: "📈 Plot 2 (3B) — Engine & Sea Margin" },
        ].map((p) => (
          <details key={p.key} open style={card}>
            <summary style={{ fontWeight: 700, cursor: "pointer" }}>{p.title}</summary>
            <label style={lbl}>SMCR (kW)</label>
            <input
              type="number"
              style={inp}
              value={cfg[p.key].mcr_kw}
              onChange={(e) => updatePlotCfg(p.key, "mcr_kw", e.target.value === "" ? "" : Number(e.target.value), false)}
              onBlur={() => runCalculation()}
              onKeyDown={(e) => e.key === "Enter" && runCalculation()}
            />
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
              <div>
                <label style={lbl}>Rating (% SMCR)</label>
                <input
                  type="number"
                  style={inp}
                  value={cfg[p.key].csr_pct}
                  onChange={(e) => updatePlotCfg(p.key, "csr_pct", e.target.value === "" ? "" : Number(e.target.value), false)}
                  onBlur={() => runCalculation()}
                  onKeyDown={(e) => e.key === "Enter" && runCalculation()}
                />
              </div>
              <div>
                <label style={lbl}>Shaft Eff (%)</label>
                <input
                  type="number"
                  step="0.01"
                  style={inp}
                  value={cfg[p.key].shaft_eff_pct}
                  onChange={(e) => updatePlotCfg(p.key, "shaft_eff_pct", e.target.value === "" ? "" : Number(e.target.value), false)}
                  onBlur={() => runCalculation()}
                  onKeyDown={(e) => e.key === "Enter" && runCalculation()}
                />
              </div>
            </div>
            <label style={lbl}>Sea Margin Convention</label>
            <select style={inp} value={cfg[p.key].sm_mode} onChange={(e) => updatePlotCfg(p.key, "sm_mode", Number(e.target.value), true)}>
              <option value={1}>1. Calm Sea (0% SM) — Full Power Line</option>
              <option value={2}>2. Service (+SM%) — Divide Power Line</option>
              <option value={3}>3. Service (+SM%) — Scale Curves</option>
            </select>
            {cfg[p.key].sm_mode !== 1 && (
              <>
                <label style={lbl}>Sea Margin (%)</label>
                <input
                  type="number"
                  style={inp}
                  value={cfg[p.key].sm_pct}
                  onChange={(e) => updatePlotCfg(p.key, "sm_pct", e.target.value === "" ? "" : Number(e.target.value), false)}
                  onBlur={() => runCalculation()}
                  onKeyDown={(e) => e.key === "Enter" && runCalculation()}
                />
              </>
            )}
          </details>
        ))}

        {/* LOADING CONDITIONS & DRAFTS */}
        <details open style={card}>
          <summary style={{ fontWeight: 700, cursor: "pointer" }}>2. Loading Conditions & Drafts</summary>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
            <div>
              <label style={lbl}>Ballast TB (m)</label>
              <input type="number" step="0.05" style={inp} value={cfg.tb_mean} onChange={(e) => setField("tb_mean", Number(e.target.value), false)} onBlur={() => runCalculation()} />
            </div>
            <div>
              <label style={lbl}>Design TD (m)</label>
              <input type="number" step="0.05" style={inp} value={cfg.td_mean} onChange={(e) => setField("td_mean", Number(e.target.value), false)} onBlur={() => runCalculation()} />
            </div>
          </div>
          <label style={{ ...lbl, display: "flex", alignItems: "center", gap: 6 }}>
            <input type="checkbox" checked={cfg.enable_scantling} onChange={(e) => setField("enable_scantling", e.target.checked, true)} />
            Include Scantling Draft TS (m)
          </label>
          {cfg.enable_scantling && (
            <input type="number" step="0.05" style={inp} value={cfg.ts_mean} onChange={(e) => setField("ts_mean", Number(e.target.value), false)} onBlur={() => runCalculation()} />
          )}
          <label style={{ ...lbl, display: "flex", alignItems: "center", gap: 6 }}>
            <input type="checkbox" checked={cfg.enable_custom_draft} onChange={(e) => setField("enable_custom_draft", e.target.checked, true)} />
            Add Intermediate Draft T_op (m)
          </label>
          {cfg.enable_custom_draft && (
            <input type="number" step="0.05" style={inp} value={cfg.t_custom} onChange={(e) => setField("t_custom", Number(e.target.value), false)} onBlur={() => runCalculation()} />
          )}
        </details>

        {/* MODE 2 HYDROSTATIC & HULL DIMENSIONS DRAWER */}
        {cfg.calc_mode === "mode2" && (
          <details open style={card}>
            <summary style={{ fontWeight: 700, cursor: "pointer" }}>3 & 4. Hull & Hydrostatics (Mode 2)</summary>
            <label style={lbl}>Vessel Type (Wave Profile)</label>
            <select style={inp} value={cfg.vessel_type} onChange={(e) => setField("vessel_type", e.target.value, true)}>
              <option>Tanker / Bulker / Chip Carrier</option>
              <option>General Cargo / Multi-Purpose</option>
              <option>Container / Ro-Ro / PCTC</option>
            </select>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
              <div>
                <label style={lbl}>Bow Geometry</label>
                <select style={inp} value={cfg.bow_type} onChange={(e) => setField("bow_type", e.target.value, true)}>
                  <option>Large Bulbous Bow</option>
                  <option>Slender Bulbous Bow</option>
                  <option>No Bulb / Vertical Stem</option>
                </select>
              </div>
              <div>
                <label style={lbl}>Stern Form</label>
                <select style={inp} value={cfg.stern_type} onChange={(e) => setField("stern_type", e.target.value, true)}>
                  <option>Normal / U-Stern</option>
                  <option>Pram / Bulbous Stern</option>
                  <option>V-Shaped Stern</option>
                </select>
              </div>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 6 }}>
              <div><label style={lbl}>LBP (m)</label><input type="number" style={inp} value={cfg.lbp} onChange={(e) => setField("lbp", Number(e.target.value))} onBlur={() => runCalculation()} /></div>
              <div><label style={lbl}>Breadth (m)</label><input type="number" style={inp} value={cfg.breadth} onChange={(e) => setField("breadth", Number(e.target.value))} onBlur={() => runCalculation()} /></div>
              <div><label style={lbl}>Prop Dp (m)</label><input type="number" style={inp} value={cfg.prop_dia} onChange={(e) => setField("prop_dia", Number(e.target.value))} onBlur={() => runCalculation()} /></div>
            </div>
            <label style={{ ...lbl, display: "flex", alignItems: "center", gap: 6 }}>
              <input type="checkbox" checked={cfg.twin_screw} onChange={(e) => setField("twin_screw", e.target.checked, true)} />
              Twin-Screw Propulsion
            </label>

            <h5 style={{ margin: "10px 0 4px" }}>Ballast Hydrostatics (TB)</h5>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 6 }}>
              <div><label style={lbl}>TB_aft (m)</label><input type="number" style={inp} value={cfg.tb_aft} onChange={(e) => setField("tb_aft", Number(e.target.value))} onBlur={() => runCalculation()} /></div>
              <div><label style={lbl}>Δ_B (t)</label><input type="number" style={inp} value={cfg.disp_b} onChange={(e) => setField("disp_b", Number(e.target.value))} onBlur={() => runCalculation()} /></div>
              <div><label style={lbl}>WSA_B (m²)</label><input type="number" style={inp} value={cfg.wsa_b} onChange={(e) => setField("wsa_b", Number(e.target.value))} onBlur={() => runCalculation()} /></div>
              <div><label style={lbl}>CB_B</label><input type="number" step="0.001" style={inp} value={cfg.cb_b} onChange={(e) => setField("cb_b", Number(e.target.value))} onBlur={() => runCalculation()} /></div>
              <div><label style={lbl}>CP_B</label><input type="number" step="0.001" style={inp} value={cfg.cp_b} onChange={(e) => setField("cp_b", Number(e.target.value))} onBlur={() => runCalculation()} /></div>
            </div>

            <h5 style={{ margin: "10px 0 4px" }}>Design Hydrostatics (TD)</h5>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 6 }}>
              <div><label style={lbl}>TD_aft (m)</label><input type="number" style={inp} value={cfg.td_aft} onChange={(e) => setField("td_aft", Number(e.target.value))} onBlur={() => runCalculation()} /></div>
              <div><label style={lbl}>Δ_D (t)</label><input type="number" style={inp} value={cfg.disp_d} onChange={(e) => setField("disp_d", Number(e.target.value))} onBlur={() => runCalculation()} /></div>
              <div><label style={lbl}>WSA_D (m²)</label><input type="number" style={inp} value={cfg.wsa_d} onChange={(e) => setField("wsa_d", Number(e.target.value))} onBlur={() => runCalculation()} /></div>
              <div><label style={lbl}>CB_D</label><input type="number" step="0.001" style={inp} value={cfg.cb_d} onChange={(e) => setField("cb_d", Number(e.target.value))} onBlur={() => runCalculation()} /></div>
              <div><label style={lbl}>CP_D</label><input type="number" step="0.001" style={inp} value={cfg.cp_d} onChange={(e) => setField("cp_d", Number(e.target.value))} onBlur={() => runCalculation()} /></div>
            </div>

            {cfg.enable_scantling && (
              <>
                <h5 style={{ margin: "10px 0 4px" }}>Scantling Hydrostatics (TS)</h5>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 6 }}>
                  <div><label style={lbl}>TS_aft (m)</label><input type="number" style={inp} value={cfg.ts_aft} onChange={(e) => setField("ts_aft", Number(e.target.value))} onBlur={() => runCalculation()} /></div>
                  <div><label style={lbl}>Δ_S (t)</label><input type="number" style={inp} value={cfg.disp_s} onChange={(e) => setField("disp_s", Number(e.target.value))} onBlur={() => runCalculation()} /></div>
                  <div><label style={lbl}>WSA_S (m²)</label><input type="number" style={inp} value={cfg.wsa_s} onChange={(e) => setField("wsa_s", Number(e.target.value))} onBlur={() => runCalculation()} /></div>
                  <div><label style={lbl}>CB_S</label><input type="number" step="0.001" style={inp} value={cfg.cb_s} onChange={(e) => setField("cb_s", Number(e.target.value))} onBlur={() => runCalculation()} /></div>
                  <div><label style={lbl}>CP_S</label><input type="number" step="0.001" style={inp} value={cfg.cp_s} onChange={(e) => setField("cp_s", Number(e.target.value))} onBlur={() => runCalculation()} /></div>
                </div>
              </>
            )}

            {cfg.custom_calib && (
              <div style={{ marginTop: 10, padding: 8, background: "#dcfce7", borderRadius: 4, fontSize: 12 }}>
                <strong>Custom Calibrated Profile Active</strong>
                <button style={{ ...btnSmall, marginTop: 6, width: "100%" }} onClick={() => { setCalibResult(null); setField("custom_calib", null, true); }}>
                  Reset to Hull-Class Default
                </button>
              </div>
            )}
          </details>
        )}

        <button onClick={() => runCalculation()} style={btnPrimary}>🔄 Recalculate Curves</button>
      </aside>

      {/* MAIN WORKSPACE */}
      <main style={{ flex: 1, padding: 24, maxWidth: 1340, overflowY: "auto" }}>
        <h2 style={{ marginTop: 0 }}>🚢 Universal Speed–Power Draft Extrapolator (ITTC-78 & Holtrop-Mennen)</h2>
        {error && <div style={{ padding: 12, background: "#fee2e2", color: "#991b1b", borderRadius: 6, marginBottom: 16 }}>{error}</div>}

        {/* STEP 1: DATA INPUT + CSV/EXCEL UPLOAD + AXIS CONTROLS */}
        <div style={{ display: "grid", gridTemplateColumns: "1.5fr 1fr", gap: 16, marginBottom: 20 }}>
          <div style={box}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
              <h4 style={{ margin: 0 }}>{cfg.calc_mode === "mode1" ? "Step 1: Mode 1 Trial & Tank Model Data" : "Step 1: Mode 2 Sea Trial Points"}</h4>
              <div style={{ display: "flex", gap: 8 }}>
                {cfg.calc_mode === "mode1" && (
                  <button onClick={() => downloadCSV(DEFAULT_MODE1_ROWS, "Mode1_SpeedPower_Template.csv")} style={btnSmall}>📄 Template CSV</button>
                )}
                <button onClick={() => addRow(cfg.calc_mode === "mode1" ? "mode1_rows" : "mode2_rows")} style={btnSmall}>+ Add Row</button>
                <button onClick={() => runCalculation()} style={{ ...btnSmall, background: "#0f172a", color: "#fff" }}>Apply</button>
              </div>
            </div>

            {cfg.calc_mode === "mode1" && (
              <div style={{ marginTop: 10, padding: 10, background: "#f1f5f9", borderRadius: 6, display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                <label style={{ fontSize: 13, fontWeight: 600 }}>Upload CSV / Excel:</label>
                <input type="file" accept=".csv,.xlsx,.xls" onChange={handleFileUpload} style={{ fontSize: 13 }} />
                {sheetNames.length > 1 && (
                  <select value={selectedSheet} onChange={(e) => { setSelectedSheet(e.target.value); loadSheetData(workbook, e.target.value); }} style={{ padding: 4 }}>
                    {sheetNames.map((s) => <option key={s} value={s}>{s}</option>)}
                  </select>
                )}
                {uploadStatus && <span style={{ fontSize: 12, color: "#15803d", fontWeight: 600 }}>{uploadStatus}</span>}
              </div>
            )}

            <table style={{ width: "100%", borderCollapse: "collapse", marginTop: 10 }}>
              <thead>
                <tr style={{ background: "#f1f5f9", textAlign: "left" }}>
                  {Object.keys((cfg.calc_mode === "mode1" ? cfg.mode1_rows : cfg.mode2_rows)[0] || {}).map((col) => (
                    <th key={col} style={{ padding: 6, border: "1px solid #e2e8f0", fontSize: 12 }}>{col}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {(cfg.calc_mode === "mode1" ? cfg.mode1_rows : cfg.mode2_rows).map((row, idx) => (
                  <tr key={idx}>
                    {Object.keys(row).map((col) => (
                      <td key={col} style={{ padding: 3, border: "1px solid #e2e8f0" }}>
                        <input
                          type="number"
                          step="any"
                          value={row[col] ?? ""}
                          onChange={(e) => updateCell(cfg.calc_mode === "mode1" ? "mode1_rows" : "mode2_rows", idx, col, e.target.value)}
                          style={{ width: "92%", border: "none", padding: 4 }}
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* AXIS & APPEARANCE CONTROLS */}
          <div style={box}>
            <h4 style={{ marginTop: 0 }}>Axis & Curve Appearance</h4>
            {cfg.calc_mode === "mode2" && (
              <>
                <label style={lbl}>Regression Model</label>
                <select style={inp} value={cfg.fit_method} onChange={(e) => setField("fit_method", e.target.value, true)}>
                  <option value="2nd-Order">2nd-Order Polynomial: P = c2·V² + c1·V + c0</option>
                  <option value="3rd-Order">3rd-Order Polynomial: P = c3·V³ + c2·V² + c1·V + c0</option>
                  <option value="Power-Law">Generalized Power Law: P = a + b · V^c</option>
                </select>
              </>
            )}
            <label style={lbl}>Plot Style</label>
            <select style={inp} value={cfg.chart_style} onChange={(e) => setField("chart_style", e.target.value, true)}>
              <option value="report">Sea Trial Report Style (Monochrome)</option>
              <option value="color">Interactive Color Style</option>
            </select>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 6, marginTop: 6 }}>
              <div><label style={lbl}>Min V (kn)</label><input type="number" step="0.5" style={inp} value={cfg.v_min_plot} onChange={(e) => setField("v_min_plot", Number(e.target.value), false)} onBlur={() => runCalculation()} /></div>
              <div><label style={lbl}>Max V (kn)</label><input type="number" step="0.5" style={inp} value={cfg.v_max_plot} onChange={(e) => setField("v_max_plot", Number(e.target.value), false)} onBlur={() => runCalculation()} /></div>
              <div><label style={lbl}>Step V</label><input type="number" step="0.1" style={inp} value={cfg.v_step_plot} onChange={(e) => setField("v_step_plot", Number(e.target.value), false)} onBlur={() => runCalculation()} /></div>
              <div><label style={lbl}>Min P (kW)</label><input type="number" step="250" style={inp} value={cfg.p_min_plot} onChange={(e) => setField("p_min_plot", Number(e.target.value), false)} onBlur={() => runCalculation()} /></div>
              <div><label style={lbl}>Max P (kW)</label><input type="number" step="500" style={inp} value={cfg.p_max_plot} disabled={cfg.auto_y_max} onChange={(e) => setField("p_max_plot", Number(e.target.value), false)} onBlur={() => runCalculation()} /></div>
              <div><label style={lbl}>Step P</label><input type="number" step="100" style={inp} value={cfg.p_step_plot} onChange={(e) => setField("p_step_plot", Number(e.target.value), false)} onBlur={() => runCalculation()} /></div>
            </div>
            <label style={{ ...lbl, display: "flex", alignItems: "center", gap: 6 }}>
              <input type="checkbox" checked={cfg.auto_y_max} onChange={(e) => setField("auto_y_max", e.target.checked, true)} />
              Auto-scale Max Power to Curves
            </label>
          </div>
        </div>

        {/* STEP 2: HYDRODYNAMIC & CORRELATION DIAGNOSTICS (BOTH MODES) */}
        {results && diag && (
          <div style={{ ...box, marginBottom: 20 }}>
            <h4 style={{ margin: "0 0 12px" }}>Step 2: Hydrodynamic & Correlation Diagnostics</h4>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 12 }}>
              {cfg.calc_mode === "mode1" ? (
                <div style={metricCard}>
                  <small style={{ color: "#475569" }}>Trial/Model Correlation (CP)</small>
                  <h3 style={{ margin: "4px 0" }}>{diag.cp_mid}</h3>
                  <small style={{ color: "#15803d" }}>At {diag.v_mid} kn ({diag.cp_tag})</small>
                </div>
              ) : (
                <div style={metricCard}>
                  <small style={{ color: "#475569" }}>Form Factor (1+k: TB → TD → TS)</small>
                  <h3 style={{ margin: "4px 0" }}>
                    {diag.k_tb} → {diag.k_td}
                    {cfg.enable_scantling && diag.k_ts ? ` → ${diag.k_ts}` : ""}
                  </h3>
                  <small style={{ color: "#15803d" }}>WSA TD/TB: {diag.wsa_ratio}x</small>
                </div>
              )}

              <div style={metricCard}>
                <small style={{ color: "#475569" }}>
                  {cfg.ref_condition === "ballast"
                    ? `Design Multiplier (${cfg.td_mean}m / TB)`
                    : `Ballast Multiplier (${cfg.tb_mean}m / TD)`}
                </small>
                <h3 style={{ margin: "4px 0" }}>
                  {cfg.ref_condition === "ballast" ? `${diag.ratio_td_tb}x` : `${diag.ratio_tb_td}x`}
                </h3>
                <small style={{ color: "#15803d" }}>
                  {cfg.ref_condition === "ballast"
                    ? `${((diag.ratio_td_tb - 1) * 100).toFixed(1)}% PB | V_CSR: ${kpiSpeeds.td?.toFixed(2) ?? "—"} kn`
                    : `${((diag.ratio_tb_td - 1) * 100).toFixed(1)}% PB | V_CSR: ${kpiSpeeds.tb?.toFixed(2) ?? "—"} kn`}
                </small>
              </div>

              <div style={metricCard}>
                <small style={{ color: "#475569" }}>
                  {cfg.enable_scantling
                    ? `Scantling Multiplier (${cfg.ts_mean}m / ${cfg.ref_condition === "ballast" ? "TB" : "TD"})`
                    : "Scantling (TS)"}
                </small>
                <h3 style={{ margin: "4px 0" }}>{cfg.enable_scantling && diag.ratio_ts_ref ? `${diag.ratio_ts_ref}x` : "Disabled"}</h3>
                <small style={{ color: "#15803d" }}>
                  {cfg.enable_scantling && diag.ratio_ts_ref
                    ? `${((diag.ratio_ts_ref - 1) * 100).toFixed(1)}% PB | V_CSR: ${kpiSpeeds.ts?.toFixed(2) ?? "—"} kn`
                    : "—"}
                </small>
              </div>

              <div style={metricCard}>
                <small style={{ color: "#475569" }}>Plot 1 / Plot 2 CSR Line</small>
                <h3 style={{ margin: "4px 0" }}>{results.kpis.p1_csr_kw} / {results.kpis.p2_csr_kw} kW</h3>
                <small style={{ color: "#15803d" }}>
                  {cfg.ref_condition === "ballast"
                    ? `Ballast TB V_CSR: ${kpiSpeeds.tb?.toFixed(2) ?? "—"} kn`
                    : `Design TD V_CSR: ${kpiSpeeds.td?.toFixed(2) ?? "—"} kn`}
                </small>
              </div>
            </div>

            <div style={{ marginTop: 10, fontSize: 12, color: "#334155", background: "#f8fafc", padding: "8px 10px", borderRadius: 6 }}>
              {cfg.calc_mode === "mode1" ? (
                <span><strong>Interpolation Model:</strong> {diag.equation}</span>
              ) : (
                <span>
                  <strong>Fitted {cfg.ref_condition === "ballast" ? "TB" : "TD"} Equation:</strong> <code>{diag.equation}</code> |{" "}
                  <strong>Wake (w):</strong> {diag.w_tb} (TB) / {diag.w_td} (TD) |{" "}
                  <strong>Thrust Ded. (t):</strong> {diag.t_tb} (TB) / {diag.t_td} (TD)
                </span>
              )}
            </div>
          </div>
        )}

        {/* STEP 3A & 3B: DUAL PLOTS */}
        {results && (
          <>
            <div style={fullscreenPlot === "plot1" ? fullscreenBox : { ...box, marginBottom: 20, position: "relative" }}>
              <button
                onClick={() => setFullscreenPlot(fullscreenPlot === "plot1" ? null : "plot1")}
                style={fullscreenPlot === "plot1" ? exitFullscreenBtn : enterFullscreenBtn}
              >
                {fullscreenPlot === "plot1" ? "✕ Exit Fullscreen (Esc)" : "⛶ Fullscreen"}
              </button>
              <Plot
                key={`p1-${fullscreenPlot === "plot1"}`}
                data={results.fig_plot1.data}
                layout={{
                  ...results.fig_plot1.layout,
                  autosize: true,
                  width: undefined,
                  height: fullscreenPlot === "plot1" ? window.innerHeight - 60 : 620,
                }}
                config={plot1Config}
                style={{ width: "100%", height: "100%" }}
                useResizeHandler
              />
            </div>

            {results.plots_are_identical ? (
              <div style={{ padding: 14, background: "#fef3c7", color: "#92400e", borderRadius: 8, marginBottom: 20 }}>
                ⚠️ Plot 1 and Plot 2 share identical settings—duplicate plot skipped. Adjust Plot 1 or Plot 2 in the sidebar to compare.
              </div>
            ) : (
              <div style={fullscreenPlot === "plot2" ? fullscreenBox : { ...box, marginBottom: 20, position: "relative" }}>
                <button
                  onClick={() => setFullscreenPlot(fullscreenPlot === "plot2" ? null : "plot2")}
                  style={fullscreenPlot === "plot2" ? exitFullscreenBtn : enterFullscreenBtn}
                >
                  {fullscreenPlot === "plot2" ? "✕ Exit Fullscreen (Esc)" : "⛶ Fullscreen"}
                </button>
                <Plot
                  key={`p2-${fullscreenPlot === "plot2"}`}
                  data={results.fig_plot2.data}
                  layout={{
                    ...results.fig_plot2.layout,
                    autosize: true,
                    width: undefined,
                    height: fullscreenPlot === "plot2" ? window.innerHeight - 60 : 620,
                  }}
                  config={plot2Config}
                  style={{ width: "100%", height: "100%" }}
                  useResizeHandler
                />
              </div>
            )}

            {/* STEP 4: TABULATED OUTPUTS */}
            <div style={{ ...box, marginBottom: 20 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
                <div style={{ display: "flex", gap: 8 }}>
                  <button onClick={() => setActiveTab("iso_speed")} style={activeTab === "iso_speed" ? { ...btnSmall, background: "#0f172a", color: "#fff" } : btnSmall}>📊 Table A: Iso-Speed</button>
                  <button onClick={() => setActiveTab("iso_power")} style={activeTab === "iso_power" ? { ...btnSmall, background: "#0f172a", color: "#fff" } : btnSmall}>⚙️ Table B: Iso-Power</button>
                </div>
                <button
                  onClick={() => downloadCSV(activeTab === "iso_speed" ? results.iso_speed : results.iso_power, activeTab === "iso_speed" ? "IsoSpeed_Curves.csv" : "IsoPower_Curves.csv")}
                  style={btnSmall}
                >
                  ⬇️ Download CSV
                </button>
              </div>

              <div style={{ overflowX: "auto" }}>
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                  <thead>
                    <tr style={{ background: "#f1f5f9" }}>
                      {Object.keys((activeTab === "iso_speed" ? results.iso_speed : results.iso_power)[0] || {}).map((k) => (
                        <th key={k} style={{ padding: 8, border: "1px solid #e2e8f0", textAlign: "left" }}>{k}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {(activeTab === "iso_speed" ? results.iso_speed : results.iso_power).map((r, i) => (
                      <tr key={i}>
                        {Object.values(r).map((val, j) => (
                          <td key={j} style={{ padding: 8, border: "1px solid #e2e8f0" }}>{val ?? "Out of Range"}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}

        {/* STEP 5: MODE 2 CALIBRATION SOLVER WITH EXPANDED COLUMNS & ROW CONTROLS */}
        {cfg.calc_mode === "mode2" && (
          <details open style={box}>
            <summary style={{ fontWeight: 700, cursor: "pointer", fontSize: 15 }}>🔧 Step 5: Calibrate Mode 2 Physics Engine Against Known Yard Curves</summary>

            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginTop: 12 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <label style={{ fontSize: 12, fontWeight: 600 }}>Upload Yard Benchmark CSV/Excel:</label>
                <input type="file" accept=".csv,.xlsx,.xls" onChange={handleBenchmarkUpload} style={{ fontSize: 12 }} />
              </div>
              <div style={{ display: "flex", gap: 8 }}>
                <button onClick={() => downloadCSV(benchmarks.map(({ Speed_STW_kn, Condition, Yard_Power_kW }) => ({ Speed_STW_kn, Condition, Yard_Power_kW })), "Step5_Calibration_Template.csv")} style={btnSmall}>
                  📄 Template CSV
                </button>
                <button onClick={addBenchmarkRow} style={btnSmall}>+ Add Benchmark Row</button>
              </div>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "1.65fr 1fr", gap: 16, marginTop: 12 }}>
              <div style={{ overflowX: "auto" }}>
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                  <thead>
                    <tr style={{ background: "#f1f5f9" }}>
                      <th style={{ padding: 6, border: "1px solid #e2e8f0" }}>Speed (kn)</th>
                      <th style={{ padding: 6, border: "1px solid #e2e8f0" }}>Condition</th>
                      <th style={{ padding: 6, border: "1px solid #e2e8f0" }}>Yard Power (kW)</th>
                      <th style={{ padding: 6, border: "1px solid #e2e8f0" }}>Predicted (kW)</th>
                      <th style={{ padding: 6, border: "1px solid #e2e8f0" }}>Power Err (%)</th>
                      <th style={{ padding: 6, border: "1px solid #e2e8f0" }}>Speed Err (kn)</th>
                      <th style={{ padding: 6, border: "1px solid #e2e8f0" }}>Del</th>
                    </tr>
                  </thead>
                  <tbody>
                    {benchmarks.map((b, idx) => (
                      <tr key={idx}>
                        <td style={{ padding: 4, border: "1px solid #e2e8f0" }}>
                          <input type="number" step="0.05" value={b.Speed_STW_kn} onChange={(e) => { const n = [...benchmarks]; n[idx].Speed_STW_kn = parseFloat(e.target.value); setBenchmarks(n); }} style={{ width: 65, border: "none" }} />
                        </td>
                        <td style={{ padding: 4, border: "1px solid #e2e8f0" }}>
                          <select value={b.Condition} onChange={(e) => { const n = [...benchmarks]; n[idx].Condition = e.target.value; setBenchmarks(n); }}>
                            <option value="TB">TB</option>
                            <option value="TD">TD</option>
                            <option value="TS">TS</option>
                          </select>
                        </td>
                        <td style={{ padding: 4, border: "1px solid #e2e8f0" }}>
                          <input type="number" step="1" value={b.Yard_Power_kW} onChange={(e) => { const n = [...benchmarks]; n[idx].Yard_Power_kW = parseFloat(e.target.value); setBenchmarks(n); }} style={{ width: 75, border: "none" }} />
                        </td>
                        <td style={{ padding: 4, border: "1px solid #e2e8f0", background: "#f8fafc", color: "#334155" }}>{b.Predicted_kW ?? "—"}</td>
                        <td style={{ padding: 4, border: "1px solid #e2e8f0", background: "#f8fafc", color: "#334155" }}>{b.Power_Err_Pct !== null && b.Power_Err_Pct !== undefined ? `${b.Power_Err_Pct}%` : "—"}</td>
                        <td style={{ padding: 4, border: "1px solid #e2e8f0", background: "#f8fafc", color: "#334155" }}>{b.Speed_Err_kn ?? "—"}</td>
                        <td style={{ padding: 4, border: "1px solid #e2e8f0", textAlign: "center" }}>
                          <button onClick={() => removeBenchmarkRow(idx)} style={{ border: "none", background: "transparent", color: "#dc2626", cursor: "pointer", fontWeight: 700 }}>×</button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div>
                <p style={{ fontSize: 13, marginTop: 0 }}>
                  Optimizes <code>rw_coeff</code>, <code>rb_scale</code>, <code>w_cb_gain</code>, and <code>t_mean_exp</code> via bounded least-squares against all benchmark rows.
                </p>
                <button onClick={runCalibration} style={btnPrimary}>🚀 Optimize & Apply Physics Parameters</button>
                {calibResult && (
                  <div style={{ marginTop: 12, padding: 10, background: "#dcfce7", borderRadius: 6, fontSize: 13 }}>
                    <strong>Calibration Applied!</strong> RMSE: ±{calibResult.rmse_kn} kn | Max Err: ±{calibResult.max_err_kn} kn
                    <pre style={{ margin: "8px 0 0", fontSize: 12 }}>{JSON.stringify(calibResult.custom_calib, null, 2)}</pre>
                  </div>
                )}
              </div>
            </div>
          </details>
        )}
      </main>
    </div>
  );
}

const lbl = { display: "block", fontSize: 12, fontWeight: 600, marginTop: 8, marginBottom: 3, color: "#334155" };
const inp = { width: "100%", padding: "5px 8px", borderRadius: 4, border: "1px solid #cbd5e1", boxSizing: "border-box", fontSize: 13 };
const card = { background: "#f8fafc", padding: 10, borderRadius: 6, border: "1px solid #e2e8f0", marginTop: 12 };
const box = { background: "#ffffff", padding: 14, borderRadius: 8, border: "1px solid #cbd5e1" };
const metricCard = { background: "#f8fafc", padding: 12, borderRadius: 6, border: "1px solid #e2e8f0" };
const btnPrimary = { width: "100%", marginTop: 12, padding: "10px 14px", background: "#0f172a", color: "#fff", border: "none", borderRadius: 6, cursor: "pointer", fontWeight: 600 };
const btnSmall = { padding: "6px 10px", background: "#e2e8f0", color: "#0f172a", border: "none", borderRadius: 6, cursor: "pointer", fontWeight: 600, fontSize: 12 };
const fullscreenBox = {
  position: "fixed",
  inset: 0,
  zIndex: 9999,
  background: "#ffffff",
  padding: 20,
  overflowY: "auto",
};
const exitFullscreenBtn = {
  position: "fixed",
  top: 14,
  left: 18,
  zIndex: 10000,
  padding: "8px 14px",
  background: "#0f172a",
  color: "#ffffff",
  border: "none",
  borderRadius: 6,
  cursor: "pointer",
  fontWeight: 700,
  fontSize: 13,
  boxShadow: "0 2px 8px rgba(0,0,0,0.2)",
};
const enterFullscreenBtn = {
  position: "absolute",
  top: 12,
  left: 14,
  zIndex: 20,
  padding: "5px 10px",
  background: "#f1f5f9",
  color: "#0f172a",
  border: "1px solid #cbd5e1",
  borderRadius: 6,
  cursor: "pointer",
  fontWeight: 600,
  fontSize: 12,
};