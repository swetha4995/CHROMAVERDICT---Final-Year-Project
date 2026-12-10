"""Generate CHROMAVERDICT sample data workbook (docs/CHROMAVERDICT_Sample_Data.xlsx).

Sheets
  1. Sensor Readings  - environment readings every 4 s with per-channel status, overall status, alerts
                        (same min/max/warning-band rules as the ESP32 firmware DEFAULT_LIMITS)
  2. Strip Tests      - pH strip tests: captured colour, CIEDE2000 match against the reference chart,
                        runner-up, quality checks, environment at capture, final verdict
                        (same method as pipeline/chromaverdict/adapter.py PhChartAdapter)
  3. Reference Chart  - pH 1-14 chart colours (HEX, RGB, CIELAB)
  4. Limits           - thresholds used for the statuses
  5. Summary          - live Excel formulas over the sheets above + trend chart

Run:  python -m pip install openpyxl   then   python CHROMAVERDICT/tools/make_sample_excel.py
The data is generated with a fixed random seed, so every run gives the same workbook.
"""
from __future__ import annotations

import math
import random
from datetime import datetime, timedelta
from pathlib import Path

from openpyxl import Workbook
from openpyxl.chart import LineChart, Reference
from openpyxl.formatting.rule import FormulaRule
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

OUT = Path(__file__).resolve().parents[1] / "docs" / "CHROMAVERDICT_Sample_Data.xlsx"
rng = random.Random(2026)

# ----------------------------------------------------------------- limits (firmware DEFAULT_LIMITS)
LIMITS = {
    "light": dict(name="Light", unit="lux", min=300.0, max=1500.0, band=100.0,
                  low="LOW BRIGHTNESS - test area is too dark", high="HIGH BRIGHTNESS - glare / over-exposure risk",
                  low_act="Switch on the enclosure LEDs or move to a brighter place",
                  high_act="Close the enclosure and avoid direct sunlight or strong lamps"),
    "temp": dict(name="Temperature", unit="C", min=18.0, max=32.0, band=2.0,
                 low="ROOM TEMPERATURE TOO LOW", high="ROOM TEMPERATURE TOO HIGH",
                 low_act="Warm the room or wait until it reaches room temperature",
                 high_act="Move away from heat sources, use a fan or AC and let it cool"),
    "hum": dict(name="Humidity", unit="%RH", min=30.0, max=70.0, band=5.0,
                low="HUMIDITY TOO LOW - air is too dry", high="HUMIDITY TOO HIGH - test strips may absorb moisture",
                low_act="Avoid AC or heater air flow; strip pads may dry too fast",
                high_act="Ventilate the room, keep strips sealed, test in a drier place"),
}


def classify(key: str, v: float) -> str:
    L = LIMITS[key]
    if v < L["min"]:
        return "ALERT-LOW"
    if v > L["max"]:
        return "ALERT-HIGH"
    if v < L["min"] + L["band"]:
        return "WARN-LOW"
    if v > L["max"] - L["band"]:
        return "WARN-HIGH"
    return "OK"


def overall(statuses: list[str]) -> str:
    if any(s.startswith("ALERT") for s in statuses):
        return "NOT SUITABLE"
    if any(s.startswith("WARN") for s in statuses):
        return "CAUTION"
    return "OPTIMAL"


# ----------------------------------------------------------------- colour maths (sRGB -> CIELAB, CIEDE2000)
def _lin(c: float) -> float:
    c /= 255.0
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def rgb_to_lab(rgb) -> tuple[float, float, float]:
    r, g, b = (_lin(c) for c in rgb)
    x = (0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047
    y = (0.2126729 * r + 0.7151522 * g + 0.0721750 * b) / 1.0
    z = (0.0193339 * r + 0.1191920 * g + 0.9503041 * b) / 1.08883
    f = lambda t: t ** (1 / 3) if t > 216 / 24389 else (24389 / 27 * t + 16) / 116
    fx, fy, fz = f(x), f(y), f(z)
    return 116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)


def ciede2000(l1, l2) -> float:
    L1, a1, b1 = l1
    L2, a2, b2 = l2
    C1, C2 = math.hypot(a1, b1), math.hypot(a2, b2)
    Cb = (C1 + C2) / 2
    G = 0.5 * (1 - math.sqrt(Cb ** 7 / (Cb ** 7 + 25 ** 7)))
    a1p, a2p = (1 + G) * a1, (1 + G) * a2
    C1p, C2p = math.hypot(a1p, b1), math.hypot(a2p, b2)
    h1p = math.degrees(math.atan2(b1, a1p)) % 360 if C1p else 0.0
    h2p = math.degrees(math.atan2(b2, a2p)) % 360 if C2p else 0.0
    dLp, dCp = L2 - L1, C2p - C1p
    dh = 0.0
    if C1p * C2p:
        dh = h2p - h1p
        if dh > 180:
            dh -= 360
        elif dh < -180:
            dh += 360
    dHp = 2 * math.sqrt(C1p * C2p) * math.sin(math.radians(dh / 2))
    Lbp, Cbp = (L1 + L2) / 2, (C1p + C2p) / 2
    if C1p * C2p == 0:
        hbp = h1p + h2p
    elif abs(h1p - h2p) <= 180:
        hbp = (h1p + h2p) / 2
    else:
        hbp = (h1p + h2p + 360) / 2 if h1p + h2p < 360 else (h1p + h2p - 360) / 2
    T = (1 - 0.17 * math.cos(math.radians(hbp - 30)) + 0.24 * math.cos(math.radians(2 * hbp))
         + 0.32 * math.cos(math.radians(3 * hbp + 6)) - 0.20 * math.cos(math.radians(4 * hbp - 63)))
    dtheta = 30 * math.exp(-(((hbp - 275) / 25) ** 2))
    Rc = 2 * math.sqrt(Cbp ** 7 / (Cbp ** 7 + 25 ** 7))
    Sl = 1 + 0.015 * (Lbp - 50) ** 2 / math.sqrt(20 + (Lbp - 50) ** 2)
    Sc, Sh = 1 + 0.045 * Cbp, 1 + 0.015 * Cbp * T
    Rt = -math.sin(math.radians(2 * dtheta)) * Rc
    return math.sqrt((dLp / Sl) ** 2 + (dCp / Sc) ** 2 + (dHp / Sh) ** 2 + Rt * (dCp / Sc) * (dHp / Sh))


# Universal-indicator style pH 1-14 chart colours.
CHART_HEX = ["#EE1C25", "#F26724", "#F8C611", "#F5ED1C", "#B5D333", "#84C341", "#4DB848",
             "#33A94B", "#22B46B", "#0AB8B6", "#4690CD", "#3853A4", "#5A51A2", "#63459D"]
hex2rgb = lambda h: tuple(int(h[i:i + 2], 16) for i in (1, 3, 5))
rgb2hex = lambda c: "#%02X%02X%02X" % tuple(c)
CHART = [{"ph": i + 1, "hex": h, "rgb": hex2rgb(h), "lab": rgb_to_lab(hex2rgb(h))} for i, h in enumerate(CHART_HEX)]
MAX_ACCEPT_DE = 15.0


def match(rgb):
    lab = rgb_to_lab(rgb)
    ranked = sorted(((ciede2000(lab, s["lab"]), s) for s in CHART), key=lambda t: t[0])
    return lab, ranked[0], ranked[1]


# ----------------------------------------------------------------- styles
HEAD = PatternFill("solid", fgColor="0B5C6B")
HFONT = Font(bold=True, color="FFFFFF")
THIN = Side(style="thin", color="C9D3DD")
BOX = Border(left=THIN, right=THIN, top=THIN, bottom=THIN)
FILL = {"OK": "D8F5E8", "OPTIMAL": "C6F0DB", "WARN": "FFF1C7", "CAUTION": "FFE8A3", "ALERT": "FFD3DA",
        "NOT SUITABLE": "FFC2CC"}


def header(ws, row, cols, widths):
    for i, (c, w) in enumerate(zip(cols, widths), 1):
        cell = ws.cell(row=row, column=i, value=c)
        cell.fill, cell.font, cell.border = HEAD, HFONT, BOX
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        ws.column_dimensions[get_column_letter(i)].width = w
    ws.row_dimensions[row].height = 32
    ws.freeze_panes = ws.cell(row=row + 1, column=1)


def title(ws, text, sub):
    ws["A1"] = text
    ws["A1"].font = Font(bold=True, size=14, color="0B5C6B")
    ws["A2"] = sub
    ws["A2"].font = Font(italic=True, color="666666")


def status_colours(ws, rng_ref):
    """Colour status cells by their first word. Uses formula rules (valid in every Excel version)."""
    first = rng_ref.split(":")[0]  # top-left cell, e.g. G5 (relative reference)
    for word, colour in (("NOT SUITABLE", FILL["NOT SUITABLE"]), ("ALERT", FILL["ALERT"]), ("CAUTION", FILL["CAUTION"]),
                         ("WARN", FILL["WARN"]), ("OPTIMAL", FILL["OPTIMAL"]), ("OK", FILL["OK"])):
        ws.conditional_formatting.add(rng_ref, FormulaRule(formula=[f'LEFT({first},{len(word)})="{word}"'],
                                                           fill=PatternFill("solid", fgColor=colour), stopIfTrue=True))


# ----------------------------------------------------------------- sheet 1: sensor readings
def make_readings(wb):
    ws = wb.active
    ws.title = "Sensor Readings"
    title(ws, "CHROMAVERDICT - Sensor Readings (sample data)",
          "ESP32 + DHT11 + BH1750 | one reading every 4 s | limits: see 'Limits' sheet")
    cols = ["Sample #", "Timestamp", "Uptime (s)", "Light (lux)", "Temperature (°C)", "Humidity (%RH)",
            "Light status", "Temp status", "Humidity status", "Overall status", "Alerts", "Recommended action"]
    header(ws, 4, cols, [9, 20, 10, 11, 14, 14, 13, 13, 15, 15, 48, 58])
    start = datetime(2026, 12, 9, 10, 0, 0)
    rows = []
    n = 150
    for i in range(n):
        t = start + timedelta(seconds=4 * i)
        p = i / (n - 1)
        # morning drift: room warms and gets more humid; light dips (cloud) then the LEDs are switched on
        light = 440 + 60 * math.sin(i / 9) + rng.gauss(0, 8)
        if 40 <= i < 62:
            light -= 175 * math.sin((i - 40) / 21 * math.pi)
        if i >= 110:
            light = 820 + 25 * math.sin(i / 5) + rng.gauss(0, 10)
        temp = 26.2 + 3.4 * p + 0.25 * math.sin(i / 7) + rng.gauss(0, 0.08)
        hum = 54 + 19 * math.sin(p * math.pi * 0.85) + rng.gauss(0, 0.5)
        if i >= 120:
            hum -= (i - 120) * 0.45
        light, temp, hum = round(max(light, 0), 1), round(temp, 1), round(min(max(hum, 0), 100), 1)
        st = [classify("light", light), classify("temp", temp), classify("hum", hum)]
        alerts, actions = [], []
        for key, s, v in zip(("light", "temp", "hum"), st, (light, temp, hum)):
            L = LIMITS[key]
            if s == "ALERT-LOW":
                alerts.append(f"{L['low']} ({v} {L['unit']})"); actions.append(L["low_act"])
            elif s == "ALERT-HIGH":
                alerts.append(f"{L['high']} ({v} {L['unit']})"); actions.append(L["high_act"])
            elif s.startswith("WARN"):
                lim = "MINIMUM" if s.endswith("LOW") else "MAXIMUM"
                alerts.append(f"{L['name']} approaching {lim} limit ({v} {L['unit']})")
        row = [i + 1, t, 4 * i + 6, light, temp, hum, *st, overall(st),
               " | ".join(alerts) or "None", " | ".join(actions) or "Conditions are right for reading the strip"]
        ws.append(row)
        rows.append({"t": t, "light": light, "temp": temp, "hum": hum, "overall": row[9]})
    last = ws.max_row
    for r in ws.iter_rows(min_row=5, max_row=last):
        for c in r:
            c.border = BOX
        r[1].number_format = "yyyy-mm-dd hh:mm:ss"
        r[3].number_format = r[4].number_format = r[5].number_format = "0.0"
    status_colours(ws, f"G5:J{last}")
    ws.auto_filter.ref = f"A4:L{last}"
    return rows


# ----------------------------------------------------------------- sheet 2: strip tests
TESTS = [  # (item, true pH, minute of capture, image quality issue)
    ("Lemon juice", 2, 1.0, None), ("White vinegar", 3, 1.6, None), ("Orange juice", 4, 2.2, None),
    ("Black coffee", 5, 2.9, None), ("Milk", 6, 3.5, None), ("Tap water", 7, 4.1, None),
    ("Distilled water", 7, 4.6, "glare"), ("Distilled water (recapture)", 7, 5.0, None),
    ("Sea water", 8, 5.6, None), ("Baking soda solution", 9, 6.4, None), ("Milk of magnesia", 10, 7.6, None),
    ("Soap solution", 10, 8.1, None), ("Ammonia cleaner", 11, 8.6, None), ("Lime water", 12, 9.2, None),
]


def nearest(readings, t):
    return min(readings, key=lambda r: abs((r["t"] - t).total_seconds()))


def make_tests(wb, readings):
    ws = wb.create_sheet("Strip Tests")
    title(ws, "CHROMAVERDICT - pH Strip Test Results (sample data)",
          "Method: mean CIELAB of reaction pad -> nearest pH chart step by CIEDE2000 (ΔE). Lower ΔE = closer match.")
    cols = ["Test ID", "Capture time", "Item tested", "Strip", "Captured colour (HEX)", "Swatch", "R", "G", "B",
            "L*", "a*", "b*", "Matched pH", "ΔE to match", "Runner-up pH", "ΔE runner-up", "Separation (ΔE)",
            "Sharpness", "Exposure", "Glare ratio", "Quality", "Light (lux)", "Temp (°C)", "Humidity (%RH)",
            "Environment status", "Sync Δt (s)", "Reference pH", "Correct?", "Final verdict"]
    header(ws, 4, cols, [10, 20, 24, 11, 13, 8, 6, 6, 6, 7, 7, 7, 10, 10, 11, 11, 12, 10, 10, 10, 15,
                         11, 10, 12, 16, 10, 11, 9, 46])
    start = readings[0]["t"]
    for k, (item, true_ph, minute, issue) in enumerate(TESTS, 1):
        t = start + timedelta(seconds=int(minute * 60) + rng.randint(0, 3))
        base = CHART[true_ph - 1]["rgb"]
        shade = rng.uniform(0.94, 1.03)
        rgb = tuple(int(min(255, max(0, c * shade + rng.gauss(0, 7)))) for c in base)
        lab, (d1, s1), (d2, s2) = match(rgb)
        sharp = round(rng.uniform(140, 420), 1)
        expo = round(rng.uniform(95, 165), 1)
        glare = round(rng.uniform(0.001, 0.012), 4) if issue != "glare" else 0.0710
        q_ok = sharp >= 100 and 60 <= expo <= 200 and glare <= 0.02
        env = nearest(readings, t)
        dt = round(abs((env["t"] - t).total_seconds()), 1)
        if not q_ok:
            verdict = "Recapture required: glare or reflections over the reaction pad"
            mph = d1v = rph = d2v = sep = None
        else:
            mph, d1v, rph, d2v, sep = s1["ph"], round(d1, 2), s2["ph"], round(d2, 2), round(d2 - d1, 2)
            if d1 > MAX_ACCEPT_DE:
                verdict = "Colour outside chart range: analysis unavailable"
            elif env["overall"] == "NOT SUITABLE":
                verdict = f"pH {mph} - retest advised: environment out of limits"
            elif env["overall"] == "CAUTION" or sep < 3:
                verdict = f"pH {mph} - acceptable, read with caution"
            else:
                verdict = f"pH {mph} - reliable reading"
        ws.append([f"T-{k:03d}", t, item, "pH 1-14", rgb2hex(rgb), "", *rgb, *(round(v, 2) for v in lab),
                   mph, d1v, rph, d2v, sep, sharp, expo, glare, "PASS" if q_ok else "FAIL: glare",
                   env["light"], env["temp"], env["hum"], env["overall"], dt, true_ph, None, verdict])
        r = ws.max_row
        ws.cell(row=r, column=6).fill = PatternFill("solid", fgColor=rgb2hex(rgb)[1:])
        ws.cell(row=r, column=28, value=f'=IF(M{r}="","-",IF(M{r}=AA{r},"Yes","No"))')
    last = ws.max_row
    for row in ws.iter_rows(min_row=5, max_row=last):
        for c in row:
            c.border = BOX
        row[1].number_format = "yyyy-mm-dd hh:mm:ss"
    status_colours(ws, f"Y5:Y{last}")
    ws.conditional_formatting.add(f"U5:U{last}", FormulaRule(formula=['LEFT(U5,4)="FAIL"'],
                                                             fill=PatternFill("solid", fgColor=FILL["ALERT"])))
    ws.auto_filter.ref = f"A4:AC{last}"
    return last


# ----------------------------------------------------------------- sheet 3 + 4: chart and limits
def make_chart_sheet(wb):
    ws = wb.create_sheet("Reference Chart")
    title(ws, "pH 1-14 reference chart", "Colour of each chart step and its CIELAB value (D65)")
    header(ws, 4, ["pH", "HEX", "Swatch", "R", "G", "B", "L*", "a*", "b*"], [7, 11, 10, 7, 7, 7, 9, 9, 9])
    for s in CHART:
        ws.append([s["ph"], s["hex"], "", *s["rgb"], *(round(v, 2) for v in s["lab"])])
        ws.cell(row=ws.max_row, column=3).fill = PatternFill("solid", fgColor=s["hex"][1:])
    ws.cell(row=ws.max_row + 2, column=1, value=f"Maximum accepted ΔE for a match: {MAX_ACCEPT_DE}")


def make_limits(wb):
    ws = wb.create_sheet("Limits")
    title(ws, "Environment limits", "Status: ALERT below min / above max, WARN inside the warning band, else OK")
    header(ws, 4, ["Channel", "Unit", "Min", "Max", "Warning band", "Alert below min", "Alert above max"],
           [14, 8, 8, 8, 13, 44, 50])
    for L in LIMITS.values():
        ws.append([L["name"], L["unit"], L["min"], L["max"], L["band"], L["low"], L["high"]])
    ws.append([])
    ws.append(["Overall", "", "", "", "", "OPTIMAL = all OK; CAUTION = any WARN", "NOT SUITABLE = any ALERT"])


# ----------------------------------------------------------------- sheet 5: summary (formulas) + chart
def make_summary(wb, n_readings_last, tests_last):
    ws = wb.create_sheet("Summary", 0)
    title(ws, "CHROMAVERDICT - Sample Data Summary", "All values below are Excel formulas over the other sheets")
    R = "'Sensor Readings'"
    S = "'Strip Tests'"
    rows = [
        ("Sensor readings", None, None, None),
        ("Readings recorded", f"=COUNT({R}!A5:A{n_readings_last})", None, None),
        ("First reading", f"=MIN({R}!B5:B{n_readings_last})", None, None),
        ("Last reading", f"=MAX({R}!B5:B{n_readings_last})", None, None),
        (None, "Average", "Minimum", "Maximum"),
    ]
    for name, col in (("Light (lux)", "D"), ("Temperature (°C)", "E"), ("Humidity (%RH)", "F")):
        rng_ = f"{R}!{col}5:{col}{n_readings_last}"
        rows.append((name, f"=ROUND(AVERAGE({rng_}),1)", f"=MIN({rng_})", f"=MAX({rng_})"))
    rows.append((None, "Count", "% of time", None))
    for st in ("OPTIMAL", "CAUTION", "NOT SUITABLE"):
        rows.append((f"Overall = {st}", f'=COUNTIF({R}!J5:J{n_readings_last},"{st}")',
                     f'=COUNTIF({R}!J5:J{n_readings_last},"{st}")/COUNT({R}!A5:A{n_readings_last})', None))
    rows += [
        (None, None, None, None),
        ("Strip tests", None, None, None),
        ("Tests performed", f"=COUNTA({S}!A5:A{tests_last})", None, None),
        ("Passed image quality", f'=COUNTIF({S}!U5:U{tests_last},"PASS")', None, None),
        ("Correct pH (vs reference)", f'=COUNTIF({S}!AB5:AB{tests_last},"Yes")', None, None),
        ("Accuracy on analysed tests", "=IFERROR(B{correct}/B{passed},0)", None, None),
        ("Average ΔE to matched step", f"=ROUND(AVERAGE({S}!N5:N{tests_last}),2)", None, None),
        ("Reliable readings", f'=COUNTIF({S}!AC5:AC{tests_last},"*reliable*")', None, None),
    ]
    r0 = 4
    for i, (a, b, c, d) in enumerate(rows):
        r = r0 + i
        if isinstance(b, str) and "{correct}" in b:   # correct pH / tests that passed image quality
            b = b.replace("{correct}", str(r - 1)).replace("{passed}", str(r - 2))
        for j, v in enumerate((a, b, c, d), 1):
            if v is not None:
                ws.cell(row=r, column=j, value=v)
        if a in ("Sensor readings", "Strip tests"):
            ws.cell(row=r, column=1).font = Font(bold=True, size=12, color="0B5C6B")
        if a is None and b:
            for j in (2, 3, 4):
                ws.cell(row=r, column=j).font = Font(bold=True)
        if a and a.startswith("Overall"):
            ws.cell(row=r, column=3).number_format = "0.0%"
        if a == "Accuracy on analysed tests":
            ws.cell(row=r, column=2).number_format = "0.0%"
        if a in ("First reading", "Last reading"):
            ws.cell(row=r, column=2).number_format = "yyyy-mm-dd hh:mm:ss"
    for col, w in zip("ABCD", (30, 22, 14, 14)):
        ws.column_dimensions[col].width = w

    src = wb["Sensor Readings"]
    for cols, ttl, anchor, ytitle in (((4, 4), "Light (lux)", "F3", "lux"),
                                      ((5, 6), "Temperature & humidity", "F20", "°C / %RH")):
        ch = LineChart()
        ch.title, ch.height, ch.width = ttl, 8, 18
        ch.y_axis.title, ch.x_axis.title = ytitle, "Sample #"
        ch.add_data(Reference(src, min_col=cols[0], max_col=cols[1], min_row=4, max_row=n_readings_last), titles_from_data=True)
        ch.set_categories(Reference(src, min_col=1, min_row=5, max_row=n_readings_last))
        ws.add_chart(ch, anchor)


def main():
    wb = Workbook()
    readings = make_readings(wb)
    n_last = wb["Sensor Readings"].max_row
    t_last = make_tests(wb, readings)
    make_chart_sheet(wb)
    make_limits(wb)
    make_summary(wb, n_last, t_last)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    wb.save(OUT)
    print(f"saved {OUT} ({len(readings)} readings, {len(TESTS)} strip tests)")


if __name__ == "__main__":
    main()
