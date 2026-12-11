import uuid
from pathlib import Path

from django.db import transaction
from django.http import FileResponse, HttpResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import status
from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.negotiation import BaseContentNegotiation
from rest_framework.response import Response
from rest_framework.views import APIView

from ..audit import log
from ..models import Case, ClassificationRule, Report
from ..permissions import IsDoctor, IsTechnicianOrDoctor, MethodPermissionsMixin
from ..serializers import ClassificationRuleSerializer, ReportCreateSerializer, ReportSerializer
from ..services.anonymize import anonymize_text
from ..services.canvas import lock_case_row
from ..services.classification import build_summary, get_rule, persist_classification, rule_to_dict
from ..services.exporting import export_rows, rows_to_csv
from ..services.reports import build_report_pdf
from ..services.storage import resolve_in_storage, storage_root


class CaseSummaryView(APIView):
    """GET /cases/{id}/summary (FR-15, FR-21)"""

    permission_classes = [IsTechnicianOrDoctor]

    def get(self, request, pk):
        return Response(build_summary(get_object_or_404(Case, pk=pk)))


class ClassificationRulesView(MethodPermissionsMixin, APIView):
    """GET/PUT /cases/{id}/classification-rules (FR-21)"""

    permission_classes = [IsTechnicianOrDoctor]
    permissions_by_method = {"GET": [IsTechnicianOrDoctor], "PUT": [IsDoctor]}

    def get(self, request, pk):
        return Response(rule_to_dict(get_rule(get_object_or_404(Case, pk=pk))))

    def put(self, request, pk):
        case = get_object_or_404(Case, pk=pk)
        ser = ClassificationRuleSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        with transaction.atomic():
            lock_case_row(case.id)  # 423 nếu ca đã khóa
            ClassificationRule.objects.update_or_create(case=case, defaults=ser.validated_data)
            log(request.user, f"classification.rules case={case.id}")
        return Response(rule_to_dict(get_rule(case)))


class ClassifyView(APIView):
    """POST /cases/{id}/classify (FR-21)"""

    permission_classes = [IsDoctor]

    def post(self, request, pk):
        case = get_object_or_404(Case, pk=pk)
        with transaction.atomic():
            lock_case_row(case.id)  # 423 nếu ca đã khóa
            summary = persist_classification(case)
            log(request.user, f"classification.run case={case.id}")
        return Response(summary)


class ReportPreviewView(APIView):
    """GET /cases/{id}/reports/preview (FR-22)"""

    permission_classes = [IsTechnicianOrDoctor]

    def get(self, request, pk):
        case = get_object_or_404(Case.objects.select_related("verified_by"), pk=pk)
        pdf = build_report_pdf(
            case, request.user, conclusion=anonymize_text(request.query_params.get("conclusion", "")), draft=not case.is_locked
        )
        response = HttpResponse(pdf, content_type="application/pdf")
        response["Content-Disposition"] = 'inline; filename="preview.pdf"'
        return response


class CaseReportsView(MethodPermissionsMixin, APIView):
    """GET: danh sách báo cáo. POST: tạo báo cáo PDF (FR-22)"""

    permission_classes = [IsTechnicianOrDoctor]

    def get(self, request, pk):
        case = get_object_or_404(Case, pk=pk)
        return Response({"data": ReportSerializer(case.reports.all(), many=True).data})

    def post(self, request, pk):
        case = get_object_or_404(Case.objects.select_related("verified_by"), pk=pk)
        ser = ReportCreateSerializer(data=request.data)
        ser.is_valid(raise_exception=True)

        draft = not case.is_locked
        pdf = build_report_pdf(case, request.user, conclusion=ser.validated_data["conclusion"], draft=draft)

        relative = f"reports/{case.id}/report_{timezone.now():%Y%m%d_%H%M%S}_{uuid.uuid4().hex[:6]}.pdf"
        target = storage_root() / relative
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(pdf)
        try:
            with transaction.atomic():
                report = Report.objects.create(case=case, format="pdf", path=relative, is_draft=draft)
                log(request.user, f"report.create case={case.id} report={report.id} draft={draft}")
        except Exception:
            target.unlink(missing_ok=True)
            raise
        return Response(ReportSerializer(report).data, status=status.HTTP_201_CREATED)


class ReportDownloadView(APIView):
    """GET /reports/{id}/download (FR-22)"""

    permission_classes = [IsTechnicianOrDoctor]

    def get(self, request, pk):
        report = get_object_or_404(Report, pk=pk)
        try:
            path = resolve_in_storage(report.path)
        except ValueError:
            raise NotFound()
        if not path.is_file():
            raise NotFound("Tệp báo cáo không còn tồn tại.")
        return FileResponse(open(path, "rb"), as_attachment=True, filename=Path(report.path).name,
                            content_type="application/pdf")


class IgnoreFormatNegotiation(BaseContentNegotiation):
    def select_parser(self, request, parsers):
        return parsers[0]

    def select_renderer(self, request, renderers, format_suffix=None):
        return renderers[0], renderers[0].media_type


class CaseExportView(APIView):
    """GET /cases/{id}/export?format=csv|json&scope=valid|all (FR-23)"""

    permission_classes = [IsTechnicianOrDoctor]
    content_negotiation_class = IgnoreFormatNegotiation

    def get(self, request, pk):
        case = get_object_or_404(Case, pk=pk)
        fmt = request.query_params.get("format")
        scope = request.query_params.get("scope", "valid")
        errors = {}
        if fmt not in ("csv", "json"):
            errors["format"] = ["Bắt buộc, giá trị hợp lệ: csv, json."]
        if scope not in ("valid", "all"):
            errors["scope"] = ["Giá trị hợp lệ: valid, all."]
        if errors:
            raise ValidationError(errors)

        rows = export_rows(case, scope)
        if not rows:
            raise ValidationError({"detail": ["Ca chưa có dữ liệu tế bào để xuất."]})
        log(request.user, f"export case={case.id} format={fmt} scope={scope}")

        if fmt == "json":
            return Response(rows)
        response = HttpResponse(rows_to_csv(rows), content_type="text/csv; charset=utf-8")
        response["Content-Disposition"] = f'attachment; filename="case_{case.id}_cells.csv"'
        return response
