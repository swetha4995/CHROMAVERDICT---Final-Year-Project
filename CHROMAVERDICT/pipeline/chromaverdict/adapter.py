"""Model adapter interface. Unsupported strip types return status 'unavailable'; no confidence is
ever fabricated. `uncertainty` stays None unless a calibrated method (validated on held-out data) is plugged in."""
from __future__ import annotations
import json
from dataclasses import dataclass, field, asdict
from pathlib import Path
from typing import Protocol
from .color import delta_e2000


@dataclass
class AnalysisResult:
    status: str                      # "ok" | "unavailable"
    strip_type: str
    value: str | float | None = None
    uncertainty: dict | None = None  # only from a calibrated method
    model_version: str = "none"
    method: str = ""
    metadata: dict = field(default_factory=dict)
    warnings: list[str] = field(default_factory=list)

    def to_dict(self): return asdict(self)


class ModelAdapter(Protocol):
    strip_type: str
    def predict(self, features: dict) -> AnalysisResult: ...


class UnavailableAdapter:
    def __init__(self, strip_type: str, reason: str):
        self.strip_type, self.reason = strip_type, reason

    def predict(self, features: dict) -> AnalysisResult:
        return AnalysisResult("unavailable", self.strip_type, method="none",
                              warnings=[f"analysis unavailable: {self.reason}"])


class PhChartAdapter:
    """Nearest reference-chart step by CIEDE2000. The chart (Lab per pH step) must come from the
    project's own calibration (see calibrate_chart.py). It is NOT a probability model."""
    def __init__(self, chart: dict):
        self.strip_type = chart["strip_type"]
        self.chart = chart
        self.steps = chart["steps"]            # [{"label": "pH 7", "value": 7, "lab": [L,a,b]}, ...]
        self.model_version = f"ph-chart-{chart['chart_id']}-{chart['version']}"
        self.is_test_fixture = bool(chart.get("test_fixture", False))

    def predict(self, features: dict) -> AnalysisResult:
        lab = features["lab_mean"]
        ranked = sorted(((delta_e2000(lab, s["lab"]), s) for s in self.steps), key=lambda t: t[0])
        (d1, s1), (d2, s2) = ranked[0], ranked[1]
        warns = ["Presumptive research output. Not a substitute for accredited laboratory confirmation."]
        if self.is_test_fixture:
            warns.append("TEST FIXTURE chart: not a calibrated reference.")
        max_de = self.chart.get("max_accept_delta_e")
        if max_de is not None and d1 > max_de:
            return AnalysisResult("unavailable", self.strip_type, method="CIEDE2000 chart match",
                                  model_version=self.model_version,
                                  metadata={"best_delta_e": round(d1, 3)},
                                  warnings=warns + [f"no chart step within ΔE {max_de}: colour outside chart range"])
        return AnalysisResult(
            "ok", self.strip_type, value=s1["value"], uncertainty=None, model_version=self.model_version,
            method="CIEDE2000 nearest reference step",
            metadata={"matched_label": s1["label"], "delta_e": round(d1, 3),
                      "runner_up": s2["label"], "runner_up_delta_e": round(d2, 3),
                      "separation": round(d2 - d1, 3), "chart_id": self.chart["chart_id"],
                      "note": "separation is a raw distance margin, not a probability"},
            warnings=warns)


def load_adapter(strip_type: str, data_dir: Path) -> ModelAdapter:
    f = data_dir / f"chart_{strip_type}.json"
    if not f.exists():
        return UnavailableAdapter(strip_type, "no calibrated reference chart or validated model for this strip type")
    return PhChartAdapter(json.loads(f.read_text()))
