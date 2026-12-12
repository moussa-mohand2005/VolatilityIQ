"""Generate and export reports from stored, versioned results."""

import re
from collections.abc import Callable
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, HTTPException, Query, Response

from volatilityiq.api.report_models import Report, ReportRequest, ReportSummary
from volatilityiq.api.schemas import AnalyticsResponse
from volatilityiq.reporting.builder import build_report
from volatilityiq.reporting.exports import MIME, render_report
from volatilityiq.storage.atomic import replace_file


def reports_router(
    root: Path, published: Callable[[], tuple[Path, dict]],
    analytics: Callable[..., AnalyticsResponse], operations: Callable[[], dict],
) -> APIRouter:
    router = APIRouter(prefix="/api/v1/reports", tags=["reports"])
    directory = root / "reports"

    def load(report_id: str) -> Report:
        if not re.fullmatch(r"[a-f0-9]{32}", report_id):
            raise HTTPException(404, detail={"code": "UNKNOWN_REPORT"})
        try:
            payload = (directory / f"{report_id}.json").read_bytes()
        except FileNotFoundError as exc:
            raise HTTPException(404, detail={"code": "UNKNOWN_REPORT"}) from exc
        return Report.model_validate_json(payload)

    @router.post("", status_code=201, response_model=Report)
    def generate(request: ReportRequest) -> Report:
        report = build_report(request, published, analytics, operations)
        directory.mkdir(parents=True, exist_ok=True)
        target = directory / f"{report.id}.json"
        temporary = target.with_suffix(".tmp")
        temporary.write_text(report.model_dump_json(), encoding="utf-8")
        replace_file(temporary, target)
        return report

    @router.get("", response_model=list[ReportSummary])
    def history(limit: int = Query(30, ge=1, le=100)) -> list[Report]:
        files = list(directory.glob("*.json"))
        files.sort(key=lambda path: path.stat().st_mtime_ns, reverse=True)
        return [load(path.stem) for path in files[:limit]]

    @router.get("/{report_id}", response_model=Report)
    def detail(report_id: str) -> Report:
        return load(report_id)

    @router.get("/{report_id}/chart")
    def preview_chart(report_id: str) -> Response:
        report = load(report_id)
        if report.chart is None:
            raise HTTPException(404, detail={"code": "REPORT_CHART_UNAVAILABLE"})
        return Response(render_report(report, "png"), media_type=MIME["png"],
                        headers={"Cache-Control": "private, max-age=3600"})

    @router.get("/{report_id}/export/{extension}")
    def export(report_id: str, extension: Literal["csv", "json", "pdf", "xlsx", "png"]) -> Response:
        report = load(report_id)
        if extension == "png" and report.chart is None:
            raise HTTPException(422, detail={"code": "REPORT_CHART_UNAVAILABLE"})
        return Response(render_report(report, extension), media_type=MIME[extension],
                        headers={"Content-Disposition": f'attachment; filename="volatilityiq-{report.id}.{extension}"'})

    return router
