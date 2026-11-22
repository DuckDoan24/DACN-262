from django.http import Http404
from rest_framework import status
from rest_framework.exceptions import APIException, ValidationError
from rest_framework.views import exception_handler

MESSAGES = {
    "not_found": "Không tìm thấy tài nguyên.",
    "permission_denied": "Không đủ quyền truy cập theo vai trò.",
    "not_authenticated": "Chưa xác thực hoặc token hết hạn.",
    "authentication_failed": "Chưa xác thực hoặc token hết hạn.",
}


class CaseLocked(APIException):
    status_code = 423
    default_detail = "Ca đã khóa kết quả, không cho phép chỉnh sửa."
    default_code = "case_locked"


class Conflict(APIException):
    status_code = status.HTTP_409_CONFLICT
    default_detail = "Xung đột trạng thái."
    default_code = "conflict"


def api_exception_handler(exc, context):
    response = exception_handler(exc, context)
    if response is None:
        return None

    if isinstance(exc, ValidationError):
        errors = response.data
        if not isinstance(errors, dict):
            errors = {"non_field_errors": errors}
        response.data = {"message": "Dữ liệu không hợp lệ.", "errors": errors}
        response.status_code = status.HTTP_422_UNPROCESSABLE_ENTITY
        return response

    if isinstance(exc, Http404):
        code = "not_found"
    elif hasattr(exc, "get_codes") and isinstance(exc.get_codes(), str):
        code = exc.get_codes()
    else:
        code = {404: "not_found", 403: "permission_denied"}.get(response.status_code, "error")

    detail = getattr(exc, "detail", None)
    response.data = {"message": MESSAGES.get(code) or (str(detail) if detail else "Lỗi."), "code": code.upper()}
    return response
