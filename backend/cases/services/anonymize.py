"""Ẩn danh hóa tối thiểu cho dữ liệu nhập tự do (NFR: dữ liệu bệnh nhân phải được ẩn danh trước khi lưu).

Chỉ là lớp bảo vệ bổ sung: người dùng vẫn không được nhập họ tên/định danh bệnh nhân vào mã mẫu
hay mô tả. Hàm này che email, số điện thoại và số định danh (CCCD/CMND/BHYT 9-12 chữ số)."""
import re
import uuid
from pathlib import Path

_PATTERNS = [
    (re.compile(r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+"), "[EMAIL]"),
    (re.compile(r"(?<!\d)(?:\+?84|0)(?:[\s.-]?\d){9,10}(?!\d)"), "[PHONE]"),
    (re.compile(r"(?<!\d)\d{9,12}(?!\d)"), "[ID]"),
]


def anonymize_text(value):
    if not value:
        return value
    for pattern, token in _PATTERNS:
        value = pattern.sub(token, value)
    return value


def anonymous_filename(original_name: str) -> str:
    """Tên tệp gốc có thể chứa họ tên bệnh nhân; lưu bằng tên ngẫu nhiên, giữ phần mở rộng."""
    return f"{uuid.uuid4().hex}{Path(original_name).suffix.lower()}"
