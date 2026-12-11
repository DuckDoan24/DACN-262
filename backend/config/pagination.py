"""Phân trang thống nhất cho mọi API danh sách: {count, data, meta{page, per_page, total, total_pages}}."""
import math

from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

DEFAULT_PER_PAGE = 10
MAX_PER_PAGE = 100


def _positive_int(request, names, default):
    for name in names:
        raw = request.query_params.get(name)
        if raw not in (None, ""):
            try:
                value = int(raw)
            except (TypeError, ValueError):
                value = 0
            if value < 1:
                raise ValidationError({name: ["Phải là số nguyên dương."]})
            return value
    return default


def paginate(request, queryset, serialize, default_per_page=DEFAULT_PER_PAGE):
    """`serialize(items) -> list`. Chấp nhận per_page (chuẩn) và page_size (tương thích cũ)."""
    per_page = _positive_int(request, ("per_page", "page_size"), default_per_page)
    if per_page > MAX_PER_PAGE:
        raise ValidationError({"per_page": [f"Tối đa {MAX_PER_PAGE}."]})
    page = _positive_int(request, ("page",), 1)
    total = queryset.count() if hasattr(queryset, "count") and callable(queryset.count) and not isinstance(queryset, list) else len(queryset)
    total_pages = max(1, math.ceil(total / per_page))
    start = (page - 1) * per_page
    items = queryset[start:start + per_page]
    return Response({
        "count": total,
        "data": serialize(items),
        "meta": {"page": page, "per_page": per_page, "total": total, "total_pages": total_pages},
    })
