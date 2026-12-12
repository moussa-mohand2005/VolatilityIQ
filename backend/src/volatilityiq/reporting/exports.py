"""Serialize an immutable report without re-querying the market database."""

import csv
from io import BytesIO, StringIO
from xml.sax.saxutils import escape

from openpyxl import Workbook
from openpyxl.styles import Font
from PIL import Image, ImageDraw, ImageFont
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.lib.utils import ImageReader
from reportlab.pdfgen.canvas import Canvas
from reportlab.platypus import Paragraph

from volatilityiq.api.report_models import Report, ReportChart

MIME = {
    "csv": "text/csv; charset=utf-8", "json": "application/json",
    "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "pdf": "application/pdf", "png": "image/png",
}


def _info(report: Report) -> list[tuple]:
    context = report.parameters
    return [("id", report.id), ("snapshot_id", report.snapshot_id), ("provider", report.provider),
            ("methodology_version", report.methodology_version), ("created_at", report.created_at.isoformat()),
            ("language", context.language), ("requested_start", context.start.isoformat()),
            ("requested_end", context.end.isoformat()), ("window_sessions", context.window),
            ("reference_years", context.reference_years), ("annualization_factor", context.annualization_factor),
            ("regime_boundaries", ", ".join(f"{boundary:g}" for boundary in context.regime_boundaries))]


def _png(chart: ReportChart) -> bytes:
    image = Image.new("RGB", (1200, 630), "white")
    draw = ImageDraw.Draw(image)
    font = ImageFont.load_default(size=20)
    heading = ImageFont.load_default(size=33)
    palette = ["#563ba0", "#126946", "#075780", "#a12643"]
    x0, y0, width, height = 111, 90, 1034, 394
    finite = [v for line in chart.series for v in line.values if v is not None]
    low, high = min(finite), max(finite)
    if chart.mode == "bar":
        low = 0
    span = high - low or 1
    def scale_y(value: float) -> float:
        return y0 + height - (value - low) * height / span
    draw.text((44, 28), f"{chart.title} · {chart.unit}", font=heading, fill="#182537")
    for level in range(6):
        value = low + span * level / 5
        y = scale_y(value)
        draw.line((x0, y, x0 + width, y), fill="#dde4ec", width=1)
        draw.text((15, y), f"{value:.1f}", font=font, fill="#41576c", anchor="lm")
    all_labels = sorted({label for line in chart.series for label in line.labels})
    positions = {label: i for i, label in enumerate(all_labels)}
    steps = max(1, len(all_labels) - 1)
    ticks = {round(i * steps / 4) for i in range(5)}
    for idx, label in enumerate(all_labels):
        if chart.mode == "bar" or idx in ticks:
            x = x0 + (idx + 0.5) * width / len(all_labels) if chart.mode == "bar" else x0 + idx * width / steps
            draw.text((x, y0 + height + 14), label, font=font, fill="#41576c", anchor="mt")
    for i, line in enumerate(chart.series):
        color = palette[i % len(palette)]
        previous = None
        for label, value in zip(line.labels, line.values, strict=True):
            if value is None:
                previous = None
                continue
            pos = positions[label]
            if chart.mode == "bar":
                slot = width / len(all_labels)
                left = x0 + (pos + 0.22) * slot
                draw.rectangle((left, scale_y(value), left + 0.56 * slot, scale_y(0)), fill=color)
            else:
                point = (x0 + pos * width / steps, scale_y(value))
                if previous is not None:
                    draw.line((*previous, *point), fill=color, width=3)
                else:
                    draw.ellipse((point[0] - 2, point[1] - 2, point[0] + 2, point[1] + 2), fill=color)
                previous = point
        draw.text((x0 + i * 245, 565), line.name, font=font, fill=color)
    output = BytesIO()
    image.save(output, "PNG")
    return output.getvalue()


def _xlsx(report: Report) -> bytes:
    workbook = Workbook()
    metadata = workbook.active
    metadata.title = "Report"
    for entry in [("title", report.title), ("summary", report.summary), *_info(report)]:
        metadata.append(entry)
    metadata.column_dimensions["A"].width = 24
    metadata.column_dimensions["B"].width = 95
    metrics = workbook.create_sheet("Metrics")
    metrics.append(("instrument", "metric", "value", "unit"))
    for item in report.metrics:
        metrics.append((item.scope, item.label, item.value, item.unit))
        if item.unit == "fraction":
            metrics.cell(row=metrics.max_row, column=3).number_format = "0.00%"
    metrics.freeze_panes = "C2"
    metrics.auto_filter.ref = metrics.dimensions
    for key, value in {"A": 21, "B": 42, "C": 15, "D": 14}.items():
        metrics.column_dimensions[key].width = value
    for cell in metrics[1]:
        cell.font = Font(bold=True)
    if report.chart:
        chart = workbook.create_sheet("Chart data")
        chart.append(("series", "session", "value", "unit"))
        for line in report.chart.series:
            for label, value in zip(line.labels, line.values, strict=True):
                chart.append((line.name, label, value, report.chart.unit))
    output = BytesIO()
    workbook.save(output)
    return output.getvalue()


def _pdf(report: Report) -> bytes:
    output = BytesIO()
    canvas = Canvas(output, pagesize=(595, 842))
    canvas.setTitle(report.title)
    styles = getSampleStyleSheet()
    y = 792

    def paragraph(value: str, style: str = "BodyText") -> None:
        nonlocal y
        line = Paragraph(escape(value), styles[style])
        _, height = line.wrap(509, 842)
        if y - height < 47:
            canvas.showPage()
            y = 792
        line.drawOn(canvas, 43, y - height)
        y -= height + 9

    paragraph("VolatilityIQ", "Heading2")
    paragraph(report.title, "Title")
    paragraph(report.summary)
    paragraph(f"{report.provider} · {report.snapshot_id} · {report.methodology_version}")
    paragraph(f"{report.parameters.start.isoformat()} — {report.parameters.end.isoformat()}")
    if report.parameters.kind != "quality":
        sessions = report.parameters.annualization_factor
        paragraph(f"Annualisation sur {sessions} séances" if report.parameters.language == "fr"
                  else f"Annualized using {sessions} sessions")
    if report.chart:
        canvas.drawImage(ImageReader(BytesIO(_png(report.chart))), 43, y - 260, width=509, height=260)
        y -= 275
    for metric in report.metrics:
        value = metric.value
        if isinstance(value, (int, float)):
            shown = f"{value:.2%}" if metric.unit == "fraction" else f"{value:.3g}"
            if metric.unit == "pp":
                shown += " pp"
        else:
            shown = value or "—"
        paragraph(f"{metric.scope} · {metric.label}: {shown}")
    paragraph("Analyse descriptive, sans conseil d’investissement."
              if report.parameters.language == "fr" else "Descriptive analysis, not investment advice.")
    canvas.save()
    return output.getvalue()


def render_report(report: Report, extension: str) -> bytes:
    if extension == "json":
        return report.model_dump_json(indent=2).encode("utf-8")
    if extension == "xlsx":
        return _xlsx(report)
    if extension == "pdf":
        return _pdf(report)
    if extension == "png" and report.chart is not None:
        return _png(report.chart)
    if extension == "csv":
        buffer = StringIO(newline="")
        writer = csv.writer(buffer)
        info = _info(report)
        writer.writerow([*(key for key, _ in info), "instrument", "metric", "value", "unit"])
        for metric in report.metrics:
            writer.writerow([*(value for _, value in info), metric.scope, metric.label,
                             metric.value, metric.unit])
        return buffer.getvalue().encode("utf-8-sig")
    raise ValueError("requested report format unavailable")
