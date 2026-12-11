import csv
import io
import json

from ..models import Case, Cell, Spot
from .classification import classify_count, get_rule

CSV_COLUMNS = [
    "case_id", "image_id", "image_name", "cell_id", "cell_index", "is_excluded", "green_spots", "red_spots", "classification", "spots",
]


def export_rows(case: Case, scope: str) -> list:
    rule = get_rule(case)
    cells = Cell.objects.filter(image__case=case).select_related("image").order_by("image_id", "index", "id").prefetch_related("spots")
    if scope == "valid":
        cells = cells.filter(is_excluded=False)

    rows = []
    for cell in cells:
        spots = sorted(cell.spots.all(), key=lambda s: s.id)
        by_color = {c: sum(1 for s in spots if s.color == c) for c in Spot.Color.values}
        rows.append(
            {
                "case_id": case.id,
                "image_id": cell.image_id,
                "image_name": cell.image.display_name,
                "cell_id": cell.id,
                "cell_index": cell.index,
                "is_excluded": cell.is_excluded,
                "green_spots": by_color["green"],
                "red_spots": by_color["red"],
                "classification": None if cell.is_excluded else classify_count(by_color[rule.channel], rule),
                "spots": [
                    {"x": s.position["x"], "y": s.position["y"], "color": s.color, "is_manual": s.is_manual}
                    for s in spots
                ],
            }
        )
    return rows


def rows_to_csv(rows: list) -> str:
    buf = io.StringIO()
    writer = csv.DictWriter(buf, fieldnames=CSV_COLUMNS)
    writer.writeheader()
    for row in rows:
        out = dict(row)
        out["spots"] = json.dumps(row["spots"], ensure_ascii=False, separators=(",", ":"))
        out["classification"] = row["classification"] or ""
        writer.writerow(out)
    return "\ufeff" + buf.getvalue()
