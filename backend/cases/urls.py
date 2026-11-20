from django.urls import path

from .views import canvas, reports

urlpatterns = [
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
