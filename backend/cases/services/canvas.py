from django.db.models import Count, Max
from rest_framework.exceptions import ValidationError

from ..exceptions import CaseLocked
from ..models import AnnotationDraft, Case, Cell, FishImage, Spot
from ..serializers import CellSerializer, FishImageSerializer, SpotSerializer, check_in_image
from .geometry import CellIndex
from .previews import ensure_previews
from .storage import available_channels


def lock_case_row(case_id: int) -> Case:
    case = Case.objects.select_for_update().get(pk=case_id)
    if case.is_locked:
        raise CaseLocked()
    return case


def mark_modified(image: FishImage):
    if not image.is_modified:
        image.is_modified = True
        image.save(update_fields=["is_modified"])


def cells_qs(image: FishImage):
    return Cell.objects.filter(image=image).annotate(spot_count=Count("spots")).order_by("id")


def canvas_payload(image: FishImage) -> dict:
    draft = AnnotationDraft.objects.filter(image=image).only("saved_at").first()
    return {
        "image": FishImageSerializer(image).data,
        "case_status": image.case.status,
        "is_locked": image.case.is_locked,
        "channels": (ensure_previews(image), available_channels(image.id))[1],
        "cells": CellSerializer(cells_qs(image), many=True).data,
        "spots": SpotSerializer(Spot.objects.filter(image=image).order_by("id"), many=True).data,
        "draft_saved_at": draft.saved_at if draft else None,
    }


def _plain(obj):
    if isinstance(obj, dict):
        return {k: _plain(v) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [_plain(v) for v in obj]
    return obj


def plain(obj):
    return _plain(obj)


def next_cell_index(image) -> int:
    """Số thứ tự nhân kế tiếp TRONG ảnh (ảnh chưa có nhân -> 1)."""
    return (Cell.objects.filter(image=image).aggregate(m=Max("index"))["m"] or 0) + 1


def reassign_spots(image: FishImage):
    index = CellIndex(Cell.objects.filter(image=image))
    changed = []
    for spot in Spot.objects.filter(image=image):
        try:
            new_cell = index.locate(spot.position["x"], spot.position["y"])
        except (KeyError, TypeError, ValueError):
            continue
        if new_cell != spot.cell_id:
            spot.cell_id = new_cell
            changed.append(spot)
    Spot.objects.bulk_update(changed, ["cell"])


def _check_unique_ids(items, label):
    ids = [i["id"] for i in items if i.get("id") is not None]
    if len(ids) != len(set(ids)):
        raise ValidationError({label: ["Có id bị trùng lặp."]})


def sync_annotations(image: FishImage, data: dict):
    cells_in, spots_in = data["cells"], data["spots"]
    existing_cells = {c.id: c for c in Cell.objects.filter(image=image)}
    existing_spots = {s.id: s for s in Spot.objects.filter(image=image)}

    _check_unique_ids(cells_in, "cells")
    _check_unique_ids(spots_in, "spots")
    for item in cells_in:
        if item.get("id") is not None and item["id"] not in existing_cells:
            raise ValidationError({"cells": [f"Tế bào id={item['id']} không thuộc ảnh này."]})
    for item in spots_in:
        if item.get("id") is not None and item["id"] not in existing_spots:
            raise ValidationError({"spots": [f"Đốm id={item['id']} không thuộc ảnh này."]})
    for n, item in enumerate(spots_in):
        try:
            check_in_image(image, item["position"])
        except ValidationError:
            raise ValidationError({"spots": [f"Đốm thứ {n + 1} nằm ngoài kích thước ảnh."]})

    next_idx = next_cell_index(image)
    keep_cells, to_update = set(), []
    for item in cells_in:
        position = plain(item["position"])
        if item.get("id") is not None:
            cell = existing_cells[item["id"]]
            cell.position, cell.is_excluded = position, item["is_excluded"]
            to_update.append(cell)
            keep_cells.add(cell.id)
        else:
            Cell.objects.create(
                image=image, index=next_idx, position=position, is_excluded=item["is_excluded"], is_manual=True
            )
            next_idx += 1
    Cell.objects.bulk_update(to_update, ["position", "is_excluded"])
    Cell.objects.filter(id__in=set(existing_cells) - keep_cells).delete()

    index = CellIndex(Cell.objects.filter(image=image))
    keep_spots, spot_update, spot_new = set(), [], []
    for item in spots_in:
        position = plain(item["position"])
        cell_id = index.locate(position["x"], position["y"])
        if item.get("id") is not None:
            spot = existing_spots[item["id"]]
            spot.position, spot.color, spot.cell_id = position, item["color"], cell_id
            spot_update.append(spot)
            keep_spots.add(spot.id)
        else:
            spot_new.append(Spot(image=image, cell_id=cell_id, position=position, color=item["color"], is_manual=True))
    Spot.objects.bulk_update(spot_update, ["position", "color", "cell"])
    Spot.objects.bulk_create(spot_new)
    Spot.objects.filter(id__in=set(existing_spots) - keep_spots).delete()

    mark_modified(image)
    AnnotationDraft.objects.filter(image=image).delete()
