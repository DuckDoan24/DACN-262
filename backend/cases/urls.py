from django.urls import path

from .views import canvas, reports
from .views.cases import (
    CaseDetailView,
    CaseExportCsvView,
    CaseImageDetailView,
    CaseImagesView,
    CaseListCreateView,
    CaseStatusView,
    ImageAnalysisStatusView,
    ImageAnalysisSummaryView,
    ImageAnalyzeView,
    ImageResultsView,
)

urlpatterns = [
    # ----- Module 3 & 4: Hồ sơ, ảnh FISH và phân tích -----
    path("cases/", CaseListCreateView.as_view(), name="case-list-create"),
    path("cases/<int:pk>/", CaseDetailView.as_view(), name="case-detail"),
    path("cases/<int:pk>/status/", CaseStatusView.as_view(), name="case-status"),
    path("cases/<int:pk>/images/", CaseImagesView.as_view(), name="case-images"),
    path("cases/<int:pk>/images/<int:img_id>/", CaseImageDetailView.as_view(), name="case-image-detail"),
    path(
        "cases/<int:pk>/images/<int:img_id>/analyze/",
        ImageAnalyzeView.as_view(),
        name="case-image-analyze",
    ),
    path(
        "cases/<int:pk>/images/<int:img_id>/analysis-status/",
        ImageAnalysisStatusView.as_view(),
        name="case-image-analysis-status",
    ),
    path(
        "cases/<int:pk>/images/<int:img_id>/analysis-summary/",
        ImageAnalysisSummaryView.as_view(),
        name="case-image-analysis-summary",
    ),
    path(
        "cases/<int:pk>/images/<int:img_id>/results/",
        ImageResultsView.as_view(),
        name="case-image-results",
    ),
    path("cases/<int:pk>/export-csv/", CaseExportCsvView.as_view(), name="case-export-csv"),
    # ----- Module 5: Canvas -----
    path("images/<int:pk>/canvas", canvas.CanvasView.as_view()),
    path("images/<int:pk>/channels/<str:channel>", canvas.ChannelImageView.as_view()),
    path("images/<int:pk>/spots", canvas.ImageSpotsView.as_view()),
    path("spots/<int:pk>", canvas.SpotDetailView.as_view()),
    path("images/<int:pk>/cells", canvas.ImageCellsView.as_view()),
    path("cells/<int:pk>", canvas.CellDetailView.as_view()),
    path("cells/<int:pk>/restore", canvas.CellRestoreView.as_view()),
    path("images/<int:pk>/annotations/draft", canvas.AnnotationDraftView.as_view()),
    path("images/<int:pk>/annotations", canvas.AnnotationsView.as_view()),
    path("cases/<int:pk>/lock", canvas.CaseLockView.as_view()),
    # ----- Module 6: Tổng hợp & Báo cáo -----
    path("cases/<int:pk>/summary", reports.CaseSummaryView.as_view()),
    path("cases/<int:pk>/classification-rules", reports.ClassificationRulesView.as_view()),
    path("cases/<int:pk>/classify", reports.ClassifyView.as_view()),
    path("cases/<int:pk>/reports/preview", reports.ReportPreviewView.as_view()),
    path("cases/<int:pk>/reports", reports.CaseReportsView.as_view()),
    path("reports/<int:pk>/download", reports.ReportDownloadView.as_view()),
    path("cases/<int:pk>/export", reports.CaseExportView.as_view()),
]
