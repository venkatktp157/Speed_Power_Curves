import json
import numpy as np
import pandas as pd
import plotly.graph_objects as go
from scipy.interpolate import PchipInterpolator
from scipy.optimize import brentq, curve_fit, least_squares

HULL_CALIBRATION_PROFILES = {
    "Tanker / Bulker / Chip Carrier": {
        "rw_coeff": 0.1350,
        "rb_scale": 0.1650,
        "w_cb_gain": 0.3550,
        "t_mean_exp": 0.4611,
    },
    "General Cargo / Multi-Purpose": {
        "rw_coeff": 0.1750,
        "rb_scale": 0.1200,
        "w_cb_gain": 0.3200,
        "t_mean_exp": 0.4611,
    },
    "Container / Ro-Ro / PCTC": {
        "rw_coeff": 0.2300,
        "rb_scale": 0.0950,
        "w_cb_gain": 0.2950,
        "t_mean_exp": 0.4611,
    },
}


def fit_power_curve(v_arr, p_arr, method_label):
    v_arr = np.asarray(v_arr, dtype=float)
    p_arr = np.asarray(p_arr, dtype=float)
    if "2nd-Order" in method_label:
        coeffs = np.polyfit(v_arr, p_arr, deg=2)
        eq = f"{coeffs[0]:.2f}·V² + ({coeffs[1]:.2f})·V + ({coeffs[2]:.1f})"
        return (lambda v: np.polyval(coeffs, np.asarray(v, dtype=float))), eq
    elif "3rd-Order" in method_label:
        deg = 3 if len(v_arr) >= 4 else 2
        coeffs = np.polyfit(v_arr, p_arr, deg=deg)
        eq = f"Polynomial(deg={deg})"
        return (lambda v: np.polyval(coeffs, np.asarray(v, dtype=float))), eq
    else:
        def power_law(v, a, b, c):
            return a + b * np.power(v, c)
        try:
            popt, _ = curve_fit(power_law, v_arr, p_arr, p0=[50.0, 1.2, 3.1], maxfev=10000)
            eq = f"{popt[0]:.1f} + {popt[1]:.4f}·V^{popt[2]:.3f}"
            return (lambda v: power_law(np.asarray(v, dtype=float), *popt)), eq
        except Exception:
            coeffs = np.polyfit(v_arr, p_arr, deg=2)
            eq = f"{coeffs[0]:.2f}·V² + ({coeffs[1]:.2f})·V + ({coeffs[2]:.1f})"
            return (lambda v: np.polyval(coeffs, np.asarray(v, dtype=float))), eq


def make_exact_shipyard_interpolator(v_known, p_known):
    pchip = PchipInterpolator(v_known, p_known)
    c_exp, _ = np.polyfit(np.log(v_known), np.log(p_known), deg=1)
    b_anchor = p_known[0] / (v_known[0] ** c_exp)

    def predictor(v):
        v_arr = np.asarray(v, dtype=float)
        scalar_input = v_arr.ndim == 0
        v_1d = np.atleast_1d(v_arr)
        out = np.where(v_1d < v_known[0], b_anchor * (v_1d ** c_exp), pchip(v_1d))
        return float(out[0]) if scalar_input else out

    return predictor, f"Exact PCHIP + Anchored Power Law (P ∝ V^{c_exp:.2f} below {v_known[0]:.1f} kn)"


def calc_hydro_physics_universal(v_knots, T_mean, T_aft, disp, wsa, cb, cp, params, profile):
    NU_SW = 1.189e-6
    G = 9.80665
    lbp = float(params["lbp"])
    breadth = float(params["breadth"])
    t_design_ref = float(params["t_design_ref"])
    prop_dia = float(params["prop_dia"])
    stern_type = params["stern_type"]
    bow_type = params["bow_type"]
    twin_screw = bool(params["twin_screw"])

    rw_coeff = float(profile["rw_coeff"])
    rb_scale = float(profile["rb_scale"])
    w_cb_gain = float(profile["w_cb_gain"])
    t_mean_exp = float(profile["t_mean_exp"])

    v_ms = np.maximum(0.5, np.asarray(v_knots, dtype=float) * 0.514444)
    rho = 1.025
    re = (v_ms * lbp) / NU_SW
    cf = 0.075 / ((np.log10(re) - 2.0) ** 2)
    fn = v_ms / np.sqrt(G * lbp)

    c_stern = {"V-Shaped Stern": -10.0, "Normal / U-Stern": 0.0, "Pram / Bulbous Stern": 10.0}.get(stern_type, 0.0)
    l_wl = 1.02 * lbp
    lr = l_wl * (1.0 - cp + (0.06 * cp * (-0.01)) / (4.0 * cp - 1.0))

    one_plus_k = np.clip(
        0.93
        + 0.487118
        * (1.0 + 0.011 * c_stern)
        * ((breadth / l_wl) ** 1.06806)
        * ((T_mean / l_wl) ** t_mean_exp)
        * ((l_wl / lr) ** 0.121563)
        * (((l_wl ** 3) / (disp / rho)) ** 0.36486)
        * ((1.0 - cp) ** -0.604247),
        1.05,
        1.85,
    )

    ca = max(0.0001, (105.0 * ((150e-6 / lbp) ** (1.0 / 3.0)) - 0.64) * 1e-3)
    cv = one_plus_k * cf + ca
    rv_kn = 0.5 * rho * wsa * (v_ms ** 2) * cv
    rw_kn = rv_kn * rw_coeff * ((fn / 0.168) ** 3.2)

    abt_ratio = {"Large Bulbous Bow": 0.095, "Slender Bulbous Bow": 0.045, "No Bulb / Vertical Stem": 0.0}.get(bow_type, 0.095)
    abt = abt_ratio * breadth * t_design_ref
    if abt > 0.0:
        hb = 0.45 * t_design_ref
        submergence = np.maximum(0.45, T_mean - hb + 0.56 * np.sqrt(abt))
        fn_i = v_ms / np.sqrt(G * submergence)
        pb = np.clip((0.56 * np.sqrt(abt)) / np.maximum(0.35, T_mean - 1.5 * hb), 0.15, 0.98)
        rb_kn = (rb_scale * np.exp(-2.8 * (pb ** -2.0)) * (fn_i ** 3.0) * (abt ** 1.5) * rho * G) / (1.0 + (fn_i ** 2.0))
    else:
        rb_kn = 0.0

    rt_kn = rv_kn + rw_kn + rb_kn

    if not twin_screw:
        w = np.clip(w_cb_gain * cb + 10.0 * cv * cb - 0.22 * (prop_dia / np.sqrt(breadth * T_mean)), 0.16, 0.48)
        t = np.clip(
            0.25014
            * ((breadth / lbp) ** 0.28956)
            * ((np.sqrt(breadth * T_mean) / prop_dia) ** 0.2624)
            * ((1.0 - cp + 0.0225 * (-0.01)) ** -0.01762),
            0.14,
            0.30,
        )
    else:
        w = np.clip(w_cb_gain * cb + 10.0 * cv * cb - 0.23 * (prop_dia / np.sqrt(breadth * T_mean)) - 0.14, 0.06, 0.25)
        t = np.clip(0.325 * cb - 0.1885 * (prop_dia / np.sqrt(breadth * T_mean)), 0.06, 0.22)

    eta_h = (1.0 - t) / (1.0 - w)
    submergence_ratio = T_aft / (1.25 * prop_dia)
    eta_submergence = 1.0 - 0.065 * (max(0.0, 1.0 - submergence_ratio) ** 1.2)
    return rt_kn, eta_h * eta_submergence, float(np.mean(one_plus_k)), float(np.mean(w)), float(np.mean(t))


def solve_speed_for_power(power_func, target_kw, v_min_plot, v_max_plot):
    v_start = max(7.0, float(v_min_plot) - 2.0)
    v_end = min(32.0, float(v_max_plot) + 2.0)
    v_scan = np.linspace(v_start, v_end, 400)
    p_scan = np.asarray(power_func(v_scan), dtype=float)
    diff = p_scan - target_kw
    for i in range(len(diff) - 1):
        if diff[i] <= 0.0 and diff[i + 1] >= 0.0:
            try:
                return float(brentq(lambda v: float(power_func(v)) - target_kw, v_scan[i], v_scan[i + 1]))
            except Exception:
                return None
    return None


def calibrate_mode2_physics(cfg: dict, benchmark_rows: list):
    """Step 5 Least-Squares Calibration Solver with per-row error diagnostics."""
    df_bench = pd.DataFrame(benchmark_rows).dropna(subset=["Speed_STW_kn", "Condition", "Yard_Power_kW"])
    if len(df_bench) < 2:
        raise ValueError("Please provide at least 2 valid benchmark rows for calibration.")

    df_trial = pd.DataFrame(cfg["mode2_rows"]).dropna().sort_values("Speed_STW_kn")
    if len(df_trial) < 3:
        raise ValueError("Please enter at least 3 valid sea trial points in Mode 2 before calibrating.")

    v_pts = df_trial["Speed_STW_kn"].values.astype(float)
    p_trial_pts = df_trial["Shaft_Power_kW"].values.astype(float)
    predict_ref_power, _ = fit_power_curve(v_pts, p_trial_pts, cfg["fit_method"])

    ref_is_ballast = cfg["ref_condition"] == "ballast"
    tb_mean, td_mean, ts_mean = float(cfg["tb_mean"]), float(cfg["td_mean"]), float(cfg["ts_mean"])

    ref_h = (
        (tb_mean, float(cfg["tb_aft"]), float(cfg["disp_b"]), float(cfg["wsa_b"]), float(cfg["cb_b"]), float(cfg["cp_b"]))
        if ref_is_ballast
        else (td_mean, float(cfg["td_aft"]), float(cfg["disp_d"]), float(cfg["wsa_d"]), float(cfg["cb_d"]), float(cfg["cp_d"]))
    )

    cond_map = {
        "TB": (tb_mean, float(cfg["tb_aft"]), float(cfg["disp_b"]), float(cfg["wsa_b"]), float(cfg["cb_b"]), float(cfg["cp_b"])),
        "TD": (td_mean, float(cfg["td_aft"]), float(cfg["disp_d"]), float(cfg["wsa_d"]), float(cfg["cb_d"]), float(cfg["cp_d"])),
        "TS": (ts_mean, float(cfg["ts_aft"]), float(cfg["disp_s"]), float(cfg["wsa_s"]), float(cfg["cb_s"]), float(cfg["cp_s"])),
    }

    active_profile = cfg.get("custom_calib") or HULL_CALIBRATION_PROFILES[cfg["vessel_type"]]

    def eval_with_params(v_val, cond, params):
        temp_prof = {
            "rw_coeff": params[0],
            "rb_scale": params[1],
            "w_cb_gain": params[2],
            "t_mean_exp": params[3],
        }
        p_ref_val = float(predict_ref_power(v_val))
        rt_ref, ed_ref, _, _, _ = calc_hydro_physics_universal(v_val, *ref_h, cfg, temp_prof)
        rt_tgt, ed_tgt, _, _, _ = calc_hydro_physics_universal(v_val, *cond_map[cond], cfg, temp_prof)
        return float(p_ref_val * (rt_tgt / rt_ref) * (ed_ref / ed_tgt))

    def residuals(params):
        errs = []
        for _, row in df_bench.iterrows():
            v_val = float(row["Speed_STW_kn"])
            p_yard = float(row["Yard_Power_kW"])
            p_pred = eval_with_params(v_val, row["Condition"], params)
            errs.append((p_pred - p_yard) / p_yard)
        return np.array(errs, dtype=float)

    x0 = [
        float(active_profile["rw_coeff"]),
        float(active_profile["rb_scale"]),
        float(active_profile["w_cb_gain"]),
        float(active_profile["t_mean_exp"]),
    ]
    bounds = ([0.04, 0.02, 0.22, 0.20], [0.35, 0.30, 0.45, 0.65])
    res = least_squares(residuals, x0=x0, bounds=bounds)
    rw_opt, rb_opt, w_opt, k_opt = res.x

    speed_errs = []
    evaluated_rows = []
    for _, row in df_bench.iterrows():
        v_val = float(row["Speed_STW_kn"])
        p_yard = float(row["Yard_Power_kW"])
        p_pred = eval_with_params(v_val, row["Condition"], res.x)
        pwr_err_pct = ((p_pred - p_yard) / p_yard) * 100.0
        dv_est = ((p_yard - p_pred) / p_yard) * (v_val / 3.0)
        speed_errs.append(dv_est)
        evaluated_rows.append({
            "Speed_STW_kn": v_val,
            "Condition": row["Condition"],
            "Yard_Power_kW": round(p_yard, 1),
            "Predicted_kW": round(p_pred, 1),
            "Power_Err_Pct": round(pwr_err_pct, 2),
            "Speed_Err_kn": round(dv_est, 3),
        })

    rmse_kn = float(np.sqrt(np.mean(np.square(speed_errs))))
    max_err_kn = float(np.max(np.abs(speed_errs)))

    return {
        "custom_calib": {
            "rw_coeff": round(float(rw_opt), 4),
            "rb_scale": round(float(rb_opt), 4),
            "w_cb_gain": round(float(w_opt), 4),
            "t_mean_exp": round(float(k_opt), 5),
        },
        "rmse_kn": round(rmse_kn, 3),
        "max_err_kn": round(max_err_kn, 3),
        "evaluated_rows": evaluated_rows,
    }


def run_extrapolation(cfg: dict):
    is_mode1 = cfg["calc_mode"] == "mode1"
    ref_is_ballast = cfg["ref_condition"] == "ballast"
    tb_mean = float(cfg["tb_mean"])
    td_mean = float(cfg["td_mean"])
    ts_mean = float(cfg["ts_mean"])
    enable_scantling = bool(cfg["enable_scantling"])
    enable_custom_draft = bool(cfg["enable_custom_draft"])
    t_custom = float(cfg["t_custom"])

    if is_mode1:
        df = pd.DataFrame(cfg["mode1_rows"]).dropna(
            subset=["Speed_STW_kn", "P_Trial_kW", "PMB_Model_Ballast_kW", "PMD_Model_Design_kW"]
        ).sort_values("Speed_STW_kn")
        if len(df) < 3:
            raise ValueError("Please provide at least 3 valid speed rows in Mode 1.")

        v_pts = df["Speed_STW_kn"].values.astype(float)
        p_trial_pts = df["P_Trial_kW"].values.astype(float)
        pmb_pts = df["PMB_Model_Ballast_kW"].values.astype(float)
        pmd_pts = df["PMD_Model_Design_kW"].values.astype(float)

        if ref_is_ballast:
            ptb_pts = p_trial_pts
            ptd_pts = p_trial_pts * (pmd_pts / pmb_pts)
            p_model_ref_pts = pmb_pts
        else:
            ptd_pts = p_trial_pts
            ptb_pts = p_trial_pts * (pmb_pts / pmd_pts)
            p_model_ref_pts = pmd_pts

        predict_tb_power, eq_tb = make_exact_shipyard_interpolator(v_pts, ptb_pts)
        predict_td_power, eq_td = make_exact_shipyard_interpolator(v_pts, ptd_pts)
        predict_ref_power = predict_tb_power if ref_is_ballast else predict_td_power
        eq_str = eq_tb if ref_is_ballast else eq_td
        predict_model_ref, _ = make_exact_shipyard_interpolator(v_pts, p_model_ref_pts)

        if enable_scantling:
            clean_ms = df.dropna(subset=["PMS_Model_Scantling_kW"])
            if len(clean_ms) < 3:
                raise ValueError("Provide at least 3 valid PMS (Model Scantling) rows or uncheck Scantling.")
            v_ms_pts = clean_ms["Speed_STW_kn"].values.astype(float)
            p_tr_ms = clean_ms["P_Trial_kW"].values.astype(float)
            p_mref_ms = clean_ms["PMB_Model_Ballast_kW"].values.astype(float) if ref_is_ballast else clean_ms["PMD_Model_Design_kW"].values.astype(float)
            pts_pts = p_tr_ms * (clean_ms["PMS_Model_Scantling_kW"].values.astype(float) / p_mref_ms)
            predict_ts_power, _ = make_exact_shipyard_interpolator(v_ms_pts, pts_pts)
    else:
        df = pd.DataFrame(cfg["mode2_rows"]).dropna().sort_values("Speed_STW_kn")
        if len(df) < 3:
            raise ValueError("Please enter at least 3 valid (Speed, Power) points.")

        v_pts = df["Speed_STW_kn"].values.astype(float)
        p_trial_pts = df["Shaft_Power_kW"].values.astype(float)
        predict_ref_power, eq_str = fit_power_curve(v_pts, p_trial_pts, cfg["fit_method"])

        active_profile = cfg.get("custom_calib") or HULL_CALIBRATION_PROFILES[cfg["vessel_type"]]

        def scale_power_hm(v, target_hydro):
            v_arr = np.asarray(v, dtype=float)
            p_ref = predict_ref_power(v_arr)
            ref_hydro = (
                (tb_mean, float(cfg["tb_aft"]), float(cfg["disp_b"]), float(cfg["wsa_b"]), float(cfg["cb_b"]), float(cfg["cp_b"]))
                if ref_is_ballast
                else (td_mean, float(cfg["td_aft"]), float(cfg["disp_d"]), float(cfg["wsa_d"]), float(cfg["cb_d"]), float(cfg["cp_d"]))
            )
            rt_ref, ed_ref, _, _, _ = calc_hydro_physics_universal(v_arr, *ref_hydro, cfg, active_profile)
            rt_tgt, ed_tgt, _, _, _ = calc_hydro_physics_universal(v_arr, *target_hydro, cfg, active_profile)
            return p_ref * (rt_tgt / rt_ref) * (ed_ref / ed_tgt)

        if ref_is_ballast:
            predict_tb_power = predict_ref_power
            predict_td_power = lambda v: scale_power_hm(v, (td_mean, float(cfg["td_aft"]), float(cfg["disp_d"]), float(cfg["wsa_d"]), float(cfg["cb_d"]), float(cfg["cp_d"])))
        else:
            predict_td_power = predict_ref_power
            predict_tb_power = lambda v: scale_power_hm(v, (tb_mean, float(cfg["tb_aft"]), float(cfg["disp_b"]), float(cfg["wsa_b"]), float(cfg["cb_b"]), float(cfg["cp_b"])))

        predict_ts_power = lambda v: scale_power_hm(v, (ts_mean, float(cfg["ts_aft"]), float(cfg["disp_s"]), float(cfg["wsa_s"]), float(cfg["cb_s"]), float(cfg["cp_s"])))

    def predict_custom_draft_power(v):
        v_arr = np.asarray(v, dtype=float)
        p_b = predict_tb_power(v_arr)
        p_d = predict_td_power(v_arr)
        if enable_scantling and t_custom > td_mean and ts_mean != td_mean:
            p_s = predict_ts_power(v_arr)
            w = (t_custom ** (2 / 3) - td_mean ** (2 / 3)) / (ts_mean ** (2 / 3) - td_mean ** (2 / 3))
            return p_d + w * (p_s - p_d)
        elif td_mean != tb_mean:
            w = (t_custom ** (2 / 3) - tb_mean ** (2 / 3)) / (td_mean ** (2 / 3) - tb_mean ** (2 / 3))
            return p_b + w * (p_d - p_b)
        return p_d

    v_min_plot = float(cfg["v_min_plot"])
    v_max_plot = float(cfg["v_max_plot"])
    v_step_plot = float(cfg["v_step_plot"])
    p_min_plot = float(cfg["p_min_plot"])
    p_max_plot = float(cfg["p_max_plot"])
    p_step_plot = float(cfg["p_step_plot"])
    auto_y_max = bool(cfg.get("auto_y_max", False))

    def get_plot_state(p_cfg):
        mcr_val = float(p_cfg["mcr_kw"])
        csr_val = float(p_cfg["csr_pct"])
        eff_val = float(p_cfg["shaft_eff_pct"])
        sm_mode = int(p_cfg["sm_mode"])
        sm_val = float(p_cfg["sm_pct"])
        delivered_kw = mcr_val * (csr_val / 100.0) * (eff_val / 100.0)
        sm_div = 1.0 + (sm_val / 100.0)

        if sm_mode == 1:
            eff_sm, curve_mult, csr_line_kw, calm_equiv_kw = 0.0, 1.0, delivered_kw, delivered_kw
            tag, label_suffix = "Calm Sea — 0% Sea Margin", ""
            formula = f"<b>Ps (0% SM) = {mcr_val:.0f} kW × {csr_val/100:.2f} × {eff_val/100:.4f} = {csr_line_kw:.1f} kW</b>"
        elif sm_mode == 2:
            eff_sm, curve_mult = sm_val, 1.0
            csr_line_kw = delivered_kw / sm_div
            calm_equiv_kw = csr_line_kw
            tag, label_suffix = f"Service Condition (+{eff_sm:.1f}% SM on Calm Curves)", ""
            formula = f"<b>Ps (Calm Budget, +{eff_sm:.0f}% SM) = {mcr_val:.0f} kW × {csr_val/100:.2f} × {eff_val/100:.4f} / {sm_div:.2f} = {csr_line_kw:.1f} kW</b>"
        else:
            eff_sm, curve_mult = sm_val, sm_div
            csr_line_kw = delivered_kw
            calm_equiv_kw = delivered_kw / sm_div
            tag = f"Service Condition (+{eff_sm:.1f}% SM Scaled Curves)"
            label_suffix = f" [+{eff_sm:.0f}% SM]" if eff_sm > 0 else ""
            formula = f"<b>Ps (+{eff_sm:.0f}% SM) = {mcr_val:.0f} kW × {csr_val/100:.2f} × {eff_val/100:.4f} = {csr_line_kw:.1f} kW</b>"

        speeds = {
            "tb": solve_speed_for_power(predict_tb_power, calm_equiv_kw, v_min_plot, v_max_plot),
            "td": solve_speed_for_power(predict_td_power, calm_equiv_kw, v_min_plot, v_max_plot),
            "ts": solve_speed_for_power(predict_ts_power, calm_equiv_kw, v_min_plot, v_max_plot) if enable_scantling else None,
            "op": solve_speed_for_power(predict_custom_draft_power, calm_equiv_kw, v_min_plot, v_max_plot) if enable_custom_draft else None,
        }
        return {
            "eff_sm": eff_sm,
            "curve_mult": curve_mult,
            "csr_line_kw": csr_line_kw,
            "tag": tag,
            "label_suffix": label_suffix,
            "formula_html": formula,
            "speeds": speeds,
        }

    p1_state = get_plot_state(cfg["plot1"])
    p2_state = get_plot_state(cfg["plot2"])

    p1_c, p2_c = cfg["plot1"], cfg["plot2"]
    plots_are_identical = bool(
        np.isclose(float(p1_c["mcr_kw"]), float(p2_c["mcr_kw"]))
        and np.isclose(float(p1_c["csr_pct"]), float(p2_c["csr_pct"]))
        and np.isclose(float(p1_c["shaft_eff_pct"]), float(p2_c["shaft_eff_pct"]))
        and int(p1_c["sm_mode"]) == int(p2_c["sm_mode"])
        and (int(p1_c["sm_mode"]) == 1 or np.isclose(float(p1_c["sm_pct"]), float(p2_c["sm_pct"])))
    )

    v_grid_ref = np.linspace(max(v_min_plot, float(v_pts.min()) - 0.2) if not is_mode1 else v_min_plot + 0.1, v_max_plot, 150)
    v_grid_extrap = np.linspace(v_min_plot + 0.1, v_max_plot, 150)
    v_grid_tb = v_grid_ref if ref_is_ballast else v_grid_extrap
    v_grid_td = v_grid_extrap if ref_is_ballast else v_grid_ref
    v_std_marks = np.array([v for v in [14.5, 15.0, 15.5, 16.0] if v_min_plot <= v <= v_max_plot])

    is_report = cfg["chart_style"] == "report"
    c_ts = "#111111" if is_report else "#d62728"
    c_td = "#222222" if is_report else "#ff7f0e"
    c_op = "#444444" if is_report else "#9467bd"
    c_tb = "#000000" if is_report else "#1f77b4"
    c_csr = "#000000" if is_report else "#2ca02c"

    tb_label = f"(TB) {'Sea Trial' if ref_is_ballast else 'Estimated Ballast'} Curve ({tb_mean:.2f}m)"
    td_label = f"(TD) {'Estimated Design' if ref_is_ballast else 'Sea Trial'} Curve ({td_mean:.2f}m)"
    ts_label = f"(TS) Estimated Scantling Curve ({ts_mean:.2f}m)"
    op_label = f"(T_op) Operational Draft ({t_custom:.2f}m)"

    def build_fig_json(state):
        scale = state["curve_mult"]
        sfx = state["label_suffix"]
        fig = go.Figure()

        p_tb_grid = predict_tb_power(v_grid_tb) * scale
        p_td_grid = predict_td_power(v_grid_td) * scale
        p_ts_grid = (predict_ts_power(v_grid_extrap) * scale) if enable_scantling else None
        p_op_grid = (predict_custom_draft_power(v_grid_extrap) * scale) if enable_custom_draft else None

        if enable_scantling:
            fig.add_trace(go.Scatter(x=v_grid_extrap, y=p_ts_grid, mode="lines", name=f"{ts_label}{sfx}", line=dict(color=c_ts, width=2.2)))
            if len(v_std_marks) > 0:
                fig.add_trace(go.Scatter(x=v_std_marks, y=predict_ts_power(v_std_marks) * scale, mode="markers", showlegend=False, marker=dict(symbol="square-open", size=7, color=c_ts, line=dict(width=1.5))))

        fig.add_trace(go.Scatter(x=v_grid_td, y=p_td_grid, mode="lines", name=f"{td_label}{sfx}", line=dict(color=c_td, width=2.2, dash="dash" if (is_report and ref_is_ballast) else "solid")))
        if ref_is_ballast and len(v_std_marks) > 0:
            fig.add_trace(go.Scatter(x=v_std_marks, y=predict_td_power(v_std_marks) * scale, mode="markers", showlegend=False, marker=dict(symbol="square-open", size=7, color=c_td, line=dict(width=1.5))))

        if enable_custom_draft:
            fig.add_trace(go.Scatter(x=v_grid_extrap, y=p_op_grid, mode="lines", name=f"{op_label}{sfx}", line=dict(color=c_op, width=2.0, dash="dot")))

        fig.add_trace(go.Scatter(x=v_grid_tb, y=p_tb_grid, mode="lines", name=f"{tb_label}{sfx}", line=dict(color=c_tb, width=2.2, dash="dash" if (is_report and not ref_is_ballast) else "solid")))
        if not ref_is_ballast and len(v_std_marks) > 0:
            fig.add_trace(go.Scatter(x=v_std_marks, y=predict_tb_power(v_std_marks) * scale, mode="markers", showlegend=False, marker=dict(symbol="square-open", size=7, color=c_tb, line=dict(width=1.5))))

        fig.add_trace(go.Scatter(
            x=v_pts, y=p_trial_pts * scale, mode="markers",
            name=f"Trial Points{sfx}" if sfx else "Measured Trial Points",
            showlegend=not is_report,
            marker=dict(symbol="square-open" if is_report else "circle", size=7, color=c_tb if ref_is_ballast else c_td, line=dict(width=1.5)),
        ))

        max_curve_val = max(
            float(np.nanmax(p_td_grid)),
            float(np.nanmax(p_ts_grid)) if enable_scantling else 0.0,
            float(np.nanmax(p_op_grid)) if enable_custom_draft else 0.0,
        )
        y_axis_max = max(p_min_plot + p_step_plot, max_curve_val * 1.05) if auto_y_max else p_max_plot

        valid_speeds = [v for v in state["speeds"].values() if v is not None]
        csr_kw = state["csr_line_kw"]
        if valid_speeds:
            fig.add_shape(type="line", x0=v_min_plot, y0=csr_kw, x1=max(valid_speeds), y1=csr_kw, line=dict(color=c_csr, width=2.0))
            fig.add_annotation(x=v_min_plot + 0.03, y=csr_kw + (p_step_plot * 0.36), text=state["formula_html"], showarrow=False, xanchor="left", font=dict(size=12, color=c_csr))
            for v_int in sorted(valid_speeds):
                fig.add_shape(type="line", x0=v_int, y0=p_min_plot, x1=v_int, y1=csr_kw, line=dict(color=c_csr, width=1.8))
                fig.add_annotation(x=v_int + (v_step_plot * 0.12), y=(p_min_plot + csr_kw) / 2.0, text=f"<b>{v_int:.2f} kn</b>", textangle=90, showarrow=False, font=dict(size=12, color=c_csr))

        fig.update_layout(
            title=dict(text=f"<b>SHAFT-POWER vs SPEED CURVE ({state['tag']})</b><br><sup>{cfg['vessel_name']}</sup>", x=0.5, xanchor="center", font=dict(size=17, color="#111111")),
            xaxis=dict(title="Speed (kn)", range=[v_min_plot, v_max_plot + 0.02], dtick=v_step_plot, minor=dict(dtick=v_step_plot / 5.0, showgrid=True, gridcolor="#f5f5f5", gridwidth=0.5), showgrid=True, gridcolor="#e5e5e5", showline=True, linewidth=2, linecolor="#111111", mirror=True),
            yaxis=dict(title="Shaft-Power (kW)", range=[p_min_plot, y_axis_max], dtick=p_step_plot, minor=dict(dtick=p_step_plot / 2.0, showgrid=True, gridcolor="#f5f5f5", gridwidth=0.5), showgrid=True, gridcolor="#e5e5e5", showline=True, linewidth=2, linecolor="#111111", mirror=True),
            hovermode="x unified",
            template="plotly_white",
            height=620,
            legend=dict(yanchor="top", y=0.98, xanchor="left", x=0.02, bgcolor="rgba(255,255,255,0.95)", bordercolor="#111111", borderwidth=1),
        )
        return json.loads(fig.to_json())

    speed_steps = np.arange(v_min_plot, v_max_plot + (v_step_plot * 0.05), v_step_plot)
    distinct_sms = sorted({s for s in [p1_state["eff_sm"], p2_state["eff_sm"]] if s > 0.0})
    iso_speed = []
    for v in speed_steps:
        p_b, p_d = float(predict_tb_power(v)), float(predict_td_power(v))
        row = {"Speed_STW_kn": round(float(v), 2), f"Ballast_{tb_mean:.2f}m_Calm_kW": round(p_b, 1)}
        for sm in distinct_sms:
            row[f"Ballast_+{sm:.0f}SM_kW"] = round(p_b * (1 + sm / 100.0), 1)
        if is_mode1:
            cp_lbl = "Corr_CP_PTB_PMB" if ref_is_ballast else "Corr_CP_PTD_PMD"
            row[cp_lbl] = round(float(predict_ref_power(v) / predict_model_ref(v)), 5)
        if enable_custom_draft:
            p_op = float(predict_custom_draft_power(v))
            row[f"Operational_{t_custom:.2f}m_Calm_kW"] = round(p_op, 1)
        row[f"Design_{td_mean:.2f}m_Calm_kW"] = round(p_d, 1)
        for sm in distinct_sms:
            row[f"Design_+{sm:.0f}SM_kW"] = round(p_d * (1 + sm / 100.0), 1)
        row["TD_vs_TB_Pct"] = round(((p_d - p_b) / p_b) * 100, 1)
        if enable_scantling:
            p_s = float(predict_ts_power(v))
            row[f"Scantling_{ts_mean:.2f}m_Calm_kW"] = round(p_s, 1)
            row["TS_vs_TD_Pct"] = round(((p_s - p_d) / p_d) * 100, 1)
        iso_speed.append(row)

    tab2_ref = cfg.get("tab2_ref", "plot2")
    t2_src = cfg["plot2"] if tab2_ref == "plot2" else cfg["plot1"]
    t2_sm = p2_state["eff_sm"] if tab2_ref == "plot2" else p1_state["eff_sm"]
    t2_mult = 1.0 + (t2_sm / 100.0)
    iso_power = []
    for pct in [50, 60, 65, 70, 75, 80, 85, 90, 95, 100]:
        p_serv = float(t2_src["mcr_kw"]) * (pct / 100.0) * (float(t2_src["shaft_eff_pct"]) / 100.0)
        p_calm = p_serv / t2_mult
        v_b = solve_speed_for_power(predict_tb_power, p_calm, v_min_plot, v_max_plot)
        v_d = solve_speed_for_power(predict_td_power, p_calm, v_min_plot, v_max_plot)
        row = {
            "Engine_Load_Pct": f"{pct}%",
            "Service_Power_kW": round(p_serv, 1),
            "Calm_Power_kW": round(p_calm, 1),
            f"Ballast_{tb_mean:.2f}m_kn": round(v_b, 2) if v_b else None,
            f"Design_{td_mean:.2f}m_kn": round(v_d, 2) if v_d else None,
        }
        if enable_custom_draft:
            v_op = solve_speed_for_power(predict_custom_draft_power, p_calm, v_min_plot, v_max_plot)
            row[f"Operational_{t_custom:.2f}m_kn"] = round(v_op, 2) if v_op else None
        if enable_scantling:
            v_s = solve_speed_for_power(predict_ts_power, p_calm, v_min_plot, v_max_plot)
            row[f"Scantling_{ts_mean:.2f}m_kn"] = round(v_s, 2) if v_s else None
        iso_power.append(row)

    # Step 2 Hydrodynamic & Correlation Diagnostics (Both Modes)
    v_mid = float(np.mean(v_pts))
    ratio_td_tb = float(predict_td_power(v_mid) / predict_tb_power(v_mid))
    ratio_ts_ref = float(predict_ts_power(v_mid) / predict_ref_power(v_mid)) if enable_scantling else None

    if is_mode1:
        cp_mid = float(predict_ref_power(v_mid) / predict_model_ref(v_mid))
        diagnostics = {
            "v_mid": round(v_mid, 2),
            "cp_mid": round(cp_mid, 4),
            "cp_tag": "PTB / PMB" if ref_is_ballast else "PTD / PMD",
            "ratio_td_tb": round(ratio_td_tb, 4),
            "ratio_tb_td": round(1.0 / ratio_td_tb, 4),
            "ratio_ts_ref": round(ratio_ts_ref, 4) if ratio_ts_ref else None,
            "equation": eq_str,
        }
    else:
        active_prof = cfg.get("custom_calib") or HULL_CALIBRATION_PROFILES[cfg["vessel_type"]]
        _, _, kb_m, wb_m, tb_t = calc_hydro_physics_universal(v_mid, tb_mean, float(cfg["tb_aft"]), float(cfg["disp_b"]), float(cfg["wsa_b"]), float(cfg["cb_b"]), float(cfg["cp_b"]), cfg, active_prof)
        _, _, kd_m, wd_m, td_t = calc_hydro_physics_universal(v_mid, td_mean, float(cfg["td_aft"]), float(cfg["disp_d"]), float(cfg["wsa_d"]), float(cfg["cb_d"]), float(cfg["cp_d"]), cfg, active_prof)
        _, _, ks_m, _, _ = (
            calc_hydro_physics_universal(v_mid, ts_mean, float(cfg["ts_aft"]), float(cfg["disp_s"]), float(cfg["wsa_s"]), float(cfg["cb_s"]), float(cfg["cp_s"]), cfg, active_prof)
            if enable_scantling
            else (0, 0, None, None, None)
        )
        diagnostics = {
            "v_mid": round(v_mid, 2),
            "k_tb": round(kb_m, 3),
            "k_td": round(kd_m, 3),
            "k_ts": round(ks_m, 3) if ks_m is not None else None,
            "wsa_ratio": round(float(cfg["wsa_d"]) / float(cfg["wsa_b"]), 3),
            "w_tb": round(wb_m, 3),
            "w_td": round(wd_m, 3),
            "t_tb": round(tb_t, 3),
            "t_td": round(td_t, 3),
            "ratio_td_tb": round(ratio_td_tb, 4),
            "ratio_tb_td": round(1.0 / ratio_td_tb, 4),
            "ratio_ts_ref": round(ratio_ts_ref, 4) if ratio_ts_ref else None,
            "equation": eq_str,
        }

    return {
        "diagnostics": diagnostics,
        "kpis": {
            "p1_csr_kw": round(p1_state["csr_line_kw"], 1),
            "p2_csr_kw": round(p2_state["csr_line_kw"], 1),
            "p1_speeds": p1_state["speeds"],
            "p2_speeds": p2_state["speeds"],
        },
        "plots_are_identical": plots_are_identical,
        "fig_plot1": build_fig_json(p1_state),
        "fig_plot2": None if plots_are_identical else build_fig_json(p2_state),
        "iso_speed": iso_speed,
        "iso_power": iso_power,
    }