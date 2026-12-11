from django.urls import re_path

from .views import canvas, reports
from .views.cases import (
    CaseDetailView,
    CaseImagesView,
    CaseListCreateView,
    CaseStatusView,
    ImageAnalysisStatusView,
    ImageAnalysisSummaryView,
    ImageAnalyzeView,
    ImageDetailView,
)

# Quy ước chung: đường dẫn theo sheet 'Danh sách API' (không bắt buộc dấu '/' cuối, vẫn chấp nhận nếu có).
urlpatterns = [
    # ----- Module 3: Mẫu & Dữ liệu (STT 11 - 20) -----
    re_path(r"^cases/?$", CaseListCreateView.as_view(), name="case-list-create"),                       # 11, 12
    re_path(r"^cases/(?P<pk>\d+)/?$", CaseDetailView.as_view(), name="case-detail"),                      # 13, 14, 16
    re_path(r"^cases/(?P<pk>\d+)/status/?$", CaseStatusView.as_view(), name="case-status"),               # 15
    re_path(r"^cases/(?P<pk>\d+)/images/?$", CaseImagesView.as_view(), name="case-images"),               # 17, 18
    re_path(r"^images/(?P<pk>\d+)/?$", ImageDetailView.as_view(), name="image-detail"),                   # 19, 20
    # ----- Module 4: Pipeline phân tích (STT 21 - 23) -----
    re_path(r"^images/(?P<pk>\d+)/analyze/?$", ImageAnalyzeView.as_view(), name="image-analyze"),         # 21
    re_path(r"^images/(?P<pk>\d+)/analysis-status/?$", ImageAnalysisStatusView.as_view(), name="image-analysis-status"),  # 22
    re_path(r"^images/(?P<pk>\d+)/analysis-summary/?$", ImageAnalysisSummaryView.as_view(), name="image-analysis-summary"),  # 23
    # ----- Module 5: Canvas (STT 24 - 35) -----
    re_path(r"^images/(?P<pk>\d+)/canvas/?$", canvas.CanvasView.as_view()),                               # 24
    re_path(r"^images/(?P<pk>\d+)/channels/(?P<channel>[a-z]+)/?$", canvas.ChannelImageView.as_view()),   # 25
    re_path(r"^images/(?P<pk>\d+)/spots/?$", canvas.ImageSpotsView.as_view()),                            # 26, 27
    re_path(r"^spots/(?P<pk>\d+)/?$", canvas.SpotDetailView.as_view()),                                   # 28
    re_path(r"^images/(?P<pk>\d+)/cells/?$", canvas.ImageCellsView.as_view()),                            # 29
    re_path(r"^cells/(?P<pk>\d+)/?$", canvas.CellDetailView.as_view()),                                   # 30, 31
    re_path(r"^cells/(?P<pk>\d+)/restore/?$", canvas.CellRestoreView.as_view()),                          # 32
    re_path(r"^images/(?P<pk>\d+)/annotations/draft/?$", canvas.AnnotationDraftView.as_view()),           # 33 (+GET khôi phục nháp)
    re_path(r"^images/(?P<pk>\d+)/annotations/?$", canvas.AnnotationsView.as_view()),                     # 34
    re_path(r"^cases/(?P<pk>\d+)/lock/?$", canvas.CaseLockView.as_view()),                                # 35
    # ----- Module 6: Tổng hợp & Báo cáo (STT 36 - 44) -----
    re_path(r"^cases/(?P<pk>\d+)/summary/?$", reports.CaseSummaryView.as_view()),                         # 36
    re_path(r"^cases/(?P<pk>\d+)/classification-rules/?$", reports.ClassificationRulesView.as_view()),    # 37, 38
    re_path(r"^cases/(?P<pk>\d+)/classify/?$", reports.ClassifyView.as_view()),                           # 39
    re_path(r"^cases/(?P<pk>\d+)/reports/preview/?$", reports.ReportPreviewView.as_view()),               # 40
    re_path(r"^cases/(?P<pk>\d+)/reports/?$", reports.CaseReportsView.as_view()),                         # 41, 42
    re_path(r"^reports/(?P<pk>\d+)/download/?$", reports.ReportDownloadView.as_view()),                   # 43
    re_path(r"^cases/(?P<pk>\d+)/export/?$", reports.CaseExportView.as_view()),                           # 44
]
