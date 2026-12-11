from collections import Counter

from django.db.models import Count, Q

from ..models import Case, Cell, ClassificationRule

NORMAL = Cell.Classification.NORMAL
ABNORMAL = Cell.Classification.ABNORMAL


def get_rule(case: Case) -> ClassificationRule:
    return ClassificationRule.objects.filter(case=case).first() or ClassificationRule(case=case)


def classify_count(spot_count: int, rule: ClassificationRule):
    if spot_count >= rule.abnormal_min_spot_count:
        return ABNORMAL
    if spot_count == rule.normal_spot_count:
        return NORMAL
    return None


def cells_with_counts(case: Case, rule: ClassificationRule, include_excluded=False):
    qs = Cell.objects.filter(image__case=case)
    if not include_excluded:
        qs = qs.filter(is_excluded=False)
    return qs.annotate(channel_spots=Count("spots", filter=Q(spots__color=rule.channel)))


def rule_to_dict(rule: ClassificationRule) -> dict:
    return {
        "channel": rule.channel,
        "normal_spot_count": rule.normal_spot_count,
        "abnormal_min_spot_count": rule.abnormal_min_spot_count,
    }


def build_summary(case: Case) -> dict:
    rule = get_rule(case)
    total = Cell.objects.filter(image__case=case).count()
    counts = list(cells_with_counts(case, rule).values_list("channel_spots", flat=True))
    kinds = Counter(classify_count(n, rule) for n in counts)
    distribution = sorted(Counter(counts).items())
    return {
        "case_id": case.id,
        "total_cells": total,
        "valid_cells": len(counts),
        "excluded_cells": total - len(counts),
        "normal_cells": kinds.get(NORMAL, 0),
        "abnormal_cells": kinds.get(ABNORMAL, 0),
        "unclassified_cells": kinds.get(None, 0),
        "spot_distribution": [{"spots_per_cell": n, "cell_count": c} for n, c in distribution],
        "rules": rule_to_dict(rule),
        "is_locked": case.is_locked,
    }


def persist_classification(case: Case) -> dict:
    rule = get_rule(case)
    changed = []
    for cell in cells_with_counts(case, rule, include_excluded=True):
        new_value = None if cell.is_excluded else classify_count(cell.channel_spots, rule)
        if cell.classification != new_value:
            cell.classification = new_value
            changed.append(cell)
    Cell.objects.bulk_update(changed, ["classification"])
    return build_summary(case)


def build_image_summary(image) -> dict:
    """Thống kê sơ bộ của một ảnh (STT 23), tính trực tiếp từ CSDL nên phản ánh cả các chỉnh sửa."""
    rule = get_rule(image.case)
    all_cells = Cell.objects.filter(image=image)
    total = all_cells.count()
    valid = all_cells.filter(is_excluded=False).annotate(
        channel_spots=Count("spots", filter=Q(spots__color=rule.channel))
    )
    counts = list(valid.values_list("channel_spots", flat=True))
    kinds = Counter(classify_count(n, rule) for n in counts)
    by_color = {c: 0 for c in ("green", "red")}
    for color, n in image.spots.filter(cell__is_excluded=False).values_list("color").annotate(n=Count("id")):
        by_color[color] = n
    return {
        "image_id": image.id,
        "image_status": image.status,
        "total_cells": total,
        "valid_cells": len(counts),
        "excluded_cells": total - len(counts),
        "normal_cells": kinds.get(NORMAL, 0),
        "abnormal_cells": kinds.get(ABNORMAL, 0),
        "unclassified_cells": kinds.get(None, 0),
        "total_spots": sum(by_color.values()),
        "spots_by_color": by_color,
        "spot_distribution": [{"spots_per_cell": n, "cell_count": c} for n, c in sorted(Counter(counts).items())],
        "rules": rule_to_dict(rule),
    }
