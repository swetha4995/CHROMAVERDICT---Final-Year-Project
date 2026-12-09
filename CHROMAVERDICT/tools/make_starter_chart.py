"""Write pipeline/data/chart_ph.json from the printed pH 1-14 chart colours (no photos needed).

This lets the analysis pipeline return a matched pH straight away. It is flagged `test_fixture`
(the app/report shows "TEST FIXTURE chart: not a calibrated reference") until it is replaced by
a chart calibrated from photos of the real strip chart: python -m chromaverdict.calibrate_chart ...
Run: python CHROMAVERDICT/tools/make_starter_chart.py
"""
import json
from pathlib import Path
from make_sample_excel import CHART, MAX_ACCEPT_DE

out = Path(__file__).resolve().parents[1] / "pipeline" / "data" / "chart_ph.json"
out.parent.mkdir(parents=True, exist_ok=True)
chart = {"strip_type": "ph", "chart_id": "printed-chart", "version": "1", "test_fixture": True,
         "max_accept_delta_e": MAX_ACCEPT_DE,
         "steps": [{"label": f"pH {s['ph']}", "value": s["ph"], "lab": [round(v, 3) for v in s["lab"]],
                    "source_hex": s["hex"]} for s in CHART]}
out.write_text(json.dumps(chart, indent=2))
print(f"wrote {out} ({len(chart['steps'])} steps)")
