"""Use the same published analytics to compose a frozen report."""

from collections.abc import Callable
from datetime import UTC, datetime
from pathlib import Path
from uuid import uuid4

from fastapi import HTTPException

from volatilityiq.api.portfolio import PortfolioRequest, compare_snapshot, simulate_snapshot
from volatilityiq.api.report_models import ChartSeries, Metric, Report, ReportChart, ReportRequest
from volatilityiq.api.schemas import AnalyticsResponse
from volatilityiq.instruments import BENCHMARKS, EQUITIES

TITLES = {
    "volatility": ("Analyse de volatilité", "Volatility analysis"),
    "risk": ("Analyse des risques", "Risk analysis"),
    "benchmark": ("Comparaison à un indice", "Benchmark comparison"),
    "portfolio": ("Risque du portefeuille", "Portfolio risk"),
    "quality": ("Qualité des données", "Data quality"),
}
LABELS = {
    "current": ("Volatilité actuelle", "Current volatility", "fraction"),
    "mean": ("Moyenne historique", "Historical average", "fraction"),
    "median": ("Médiane historique", "Historical median", "fraction"),
    "percentile": ("Percentile historique", "Historical percentile", "rank"),
    "difference_vs_mean_pp": ("Écart à la moyenne", "Difference vs. average", "pp"),
    "regime": ("Régime", "Regime", "text"),
    "return": ("Performance cumulée", "Cumulative return", "fraction"),
    "volatility": ("Volatilité annualisée", "Annualized volatility", "fraction"),
    "drawdown": ("Repli maximal", "Maximum drawdown", "fraction"),
    "var_95": ("VaR journalière 95 %", "Daily VaR 95%", "fraction"),
    "es_95": ("Expected Shortfall journalier 95 %", "Daily Expected Shortfall 95%", "fraction"),
    "sharpe": ("Ratio de Sharpe", "Sharpe ratio", "ratio"),
    "beta": ("Bêta", "Beta", "ratio"),
    "relative_volatility": ("Volatilité relative", "Relative volatility", "ratio"),
    "shock": ("Impact du scénario", "Scenario impact", "fraction"),
    "contribution": ("Contribution à la volatilité", "Volatility contribution", "fraction"),
    "count": ("Observations", "Observations", "count"),
    "mean_return": ("Rendement log moyen", "Mean log return", "fraction"),
    "std": ("Écart-type des rendements", "Return standard deviation", "fraction"),
    "minimum": ("Rendement log minimal", "Minimum log return", "fraction"),
    "maximum": ("Rendement log maximal", "Maximum log return", "fraction"),
    "skew": ("Asymétrie", "Skewness", "ratio"),
    "kurtosis_excess": ("Excès de kurtosis", "Excess kurtosis", "ratio"),
    "rows": ("Lignes publiées", "Published records", "count"),
    "missing": ("Séances manquantes", "Missing sessions", "count"),
}

CHARTS = {
    "volatility": ("volatility",),
    "risk": ("volatility", "drawdown"),
    "benchmark": ("performance", "volatility"),
    "portfolio": ("performance", "drawdown"),
    "quality": ("quality",),
}
CHART_LABELS = {
    "volatility": ("Volatilité annualisée", "Annualized volatility", "%"),
    "drawdown": ("Repli", "Drawdown", "%"),
    "performance": ("Performance", "Performance", "base 100"),
    "quality": ("Séances manquantes", "Missing sessions", "n"),
}
REGIMES = {
    "very_low": ("Très faible", "Very low"), "low": ("Faible", "Low"),
    "typical": ("Habituel", "Typical"), "elevated": ("Élevé", "Elevated"),
    "exceptional": ("Exceptionnel", "Exceptional"),
}


def _metrics(values: dict, scope: str, language: int) -> list[Metric]:
    return [
        Metric(key=key, scope=scope, label=LABELS[key][language], value=value, unit=LABELS[key][2])
        for key, value in values.items()
    ]


def _line(name: str, values: list[dict], multiplier: int = 1) -> ChartSeries:
    return ChartSeries(
        name=name, labels=[str(value["date"]) for value in values],
        values=[value["value"] * multiplier if value["value"] is not None else None for value in values],
    )


def _adjusted_drawdown(points: list[dict]) -> list[dict]:
    peak = 0.0
    values = []
    for point in points:
        value = point["value"]
        if value is not None:
            peak = max(peak, value)
        values.append({"date": point["date"], "value": value / peak - 1 if value is not None else None})
    return values


def _equity_report(
    config: ReportRequest, language: int, analytics: Callable[..., AnalyticsResponse],
) -> tuple[str, str, str, list[Metric], list[ChartSeries]]:
    data = analytics(config.symbol, config.start, config.end, config.window,
                     config.reference_years, config.kind == "risk", list(config.regime_boundaries),
                     config.annualization_factor)
    values = data.summary.model_dump()
    regime = REGIMES.get(values["regime"], ("Indisponible", "Unavailable"))[language]
    values["regime"] = regime
    selected = {key: values[key] for key in ("current", "mean", "median", "percentile",
                                             "difference_vs_mean_pp", "regime")}
    decline = _adjusted_drawdown([point.model_dump(mode="json") for point in data.price_series])
    if config.kind == "risk":
        selected["drawdown"] = min((point["value"] for point in decline if point["value"] is not None),
                                   default=None)
        stats = data.details.return_statistics if data.details else {}
        for key in ("count", "mean", "std", "skew", "kurtosis_excess", "minimum", "maximum"):
            selected["mean_return" if key == "mean" else key] = stats.get(key)
    chart = []
    if config.chart == "volatility":
        chart = [_line(config.symbol, [point.model_dump(mode="json") for point in data.volatility_series], 100)]
    if config.chart == "drawdown":
        chart = [_line(config.symbol, decline, 100)]
    score = values["percentile"]
    current = values["current"]
    rank = f"{score:.1f}" if score is not None else None
    if current is None:
        summary = ("Volatilité indisponible pour cette période.", "Volatility is unavailable for this period.")[language]
    elif rank is None:
        summary = (f"Volatilité de {current:.1%}, référence historique insuffisante.",
                   f"Volatility is {current:.1%} with insufficient reference observations.")[language]
    else:
        summary = (f"Volatilité de {current:.1%} au rang {rank} sur 100. Régime : {regime}.",
                   f"Volatility is {current:.1%}, ranked {rank} out of 100. Regime: {regime}.")[language]
    return data.metadata.snapshot_id, data.metadata.provider, summary, _metrics(selected, config.symbol, language), chart


def build_report(
    config: ReportRequest,
    published: Callable[[], tuple[Path, dict]],
    analytics: Callable[..., AnalyticsResponse],
    operations: Callable[[], dict],
) -> Report:
    if config.start > config.end or config.symbol not in EQUITIES:
        raise HTTPException(422, detail={"code": "INVALID_REPORT_CONTEXT"})
    if config.chart != "none" and config.chart not in CHARTS[config.kind]:
        raise HTTPException(422, detail={"code": "INVALID_REPORT_CHART"})
    language = int(config.language == "en")
    chart = []
    if config.kind in ("volatility", "risk"):
        snapshot_id, provider, summary, metrics, chart = _equity_report(config, language, analytics)
    elif config.kind == "quality":
        source = operations()
        snapshot_id, provider = source["snapshot_id"], source["provider"]
        instruments = source["instruments"]
        summary = ("Couverture de l’instantané complet, y compris les séances manquantes par instrument.",
                   "Coverage of the entire published snapshot, including missing sessions by asset.")[language]
        metrics = [item for row in instruments for item in _metrics(
            {"rows": row["records"], "missing": row["missing_sessions"]}, row["symbol"], language)]
        if config.chart == "quality":
            chart = [ChartSeries(name=CHART_LABELS["quality"][language], labels=[row["symbol"] for row in instruments],
                                 values=[row["missing_sessions"] for row in instruments])]
    else:
        snapshot, manifest = published()
        snapshot_id, provider = manifest["snapshot_id"], manifest["provider"]
        if config.kind == "benchmark":
            if config.benchmark not in BENCHMARKS:
                raise HTTPException(422, detail={"code": "BENCHMARK_REQUIRED"})
            calculation = compare_snapshot(snapshot, manifest, config.start, config.end,
                                           [config.symbol, config.benchmark], config.window,
                                           config.reference_years, config.benchmark, config.annualization_factor)
            metrics = [item for row in calculation["rows"] for item in _metrics({
                "current": row["window_volatility"], "percentile": row["percentile"], "beta": row["beta"],
                "relative_volatility": row["relative_volatility"], "return": row["risk"]["return"],
                "drawdown": row["risk"]["drawdown"],
            }, row["symbol"], language)]
            if config.chart in ("performance", "volatility"):
                key = "performance" if config.chart == "performance" else "volatility_series"
                chart = [_line(row["symbol"], row[key], 100 if key == "volatility_series" else 1)
                         for row in calculation["rows"]]
            comparison = calculation["rows"][0]["relative_volatility"]
            ratio = f"{comparison:.2f}×" if comparison is not None else "—"
            summary = (f"Séances communes : {calculation['sessions']}. Volatilité relative : {ratio}.",
                       f"Common sessions: {calculation['sessions']}. Relative volatility: {ratio}.")[language]
        else:
            try:
                request = PortfolioRequest(start=config.start, end=config.end, allocations=config.allocations,
                                           annualization_factor=config.annualization_factor)
            except ValueError as exc:
                raise HTTPException(422, detail={"code": "INVALID_REPORT_ALLOCATION"}) from exc
            calculation = simulate_snapshot(snapshot, manifest, request)
            name = ("Portefeuille", "Portfolio")[language]
            metrics = _metrics({**calculation["risk"], "shock": calculation["shock"]}, name, language)
            for row in calculation["constituents"]:
                metrics.extend(_metrics({"contribution": row["risk_contribution"]}, row["symbol"], language))
            if config.chart == "performance":
                chart = [_line(name, calculation["series"])]
            if config.chart == "drawdown":
                chart = [_line(name, calculation["drawdown"], 100)]
            summary = (f"Simulation sur {calculation['sessions']} séances communes. Choc pondéré : {calculation['shock']:.1%}.",
                       f"Simulation over {calculation['sessions']} common sessions. Weighted shock: {calculation['shock']:.1%}.")[language]
    if config.metrics:
        if not set(config.metrics) <= {item.key for item in metrics}:
            raise HTTPException(422, detail={"code": "INVALID_REPORT_METRICS"})
        metrics = [item for item in metrics if item.key in config.metrics]
    plot = None
    if chart and any(any(value is not None for value in line.values) for line in chart):
        label = CHART_LABELS[config.chart][language]
        plot = ReportChart(title=label, axis_label=label, unit=CHART_LABELS[config.chart][2],
                           series=chart, mode="bar" if config.chart == "quality" else "line")
    return Report(
        id=uuid4().hex, title=TITLES[config.kind][language], summary=summary,
        created_at=datetime.now(UTC), methodology_version="report-v1", parameters=config,
        snapshot_id=snapshot_id, provider=provider, metrics=metrics, chart=plot,
    )
