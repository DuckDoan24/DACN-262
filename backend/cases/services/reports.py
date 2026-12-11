import logging
import os
from io import BytesIO
from xml.sax.saxutils import escape

from django.conf import settings
from django.utils import timezone
from PIL import Image, ImageDraw
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import cm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import Image as RLImage
from reportlab.platypus import KeepTogether, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from ..models import Case, Cell, Spot
from .classification import build_summary
from .storage import preview_path

logger = logging.getLogger(__name__)

_FONT_CANDIDATES = [
    ("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"),
    ("/usr/share/fonts/dejavu/DejaVuSans.ttf", "/usr/share/fonts/dejavu/DejaVuSans-Bold.ttf"),
    ("C:/Windows/Fonts/arial.ttf", "C:/Windows/Fonts/arialbd.ttf"),
]
_fonts = None


def _register_fonts():
    global _fonts
    if _fonts:
        return _fonts
    custom = getattr(settings, "REPORT_FONT_PATH", "")
    custom_bold = getattr(settings, "REPORT_FONT_BOLD_PATH", "") or custom
    candidates = ([(custom, custom_bold)] if custom else []) + _FONT_CANDIDATES
    for regular, bold in candidates:
        if os.path.isfile(regular) and os.path.isfile(bold):
            pdfmetrics.registerFont(TTFont("Report", regular))
            pdfmetrics.registerFont(TTFont("ReportBold", bold))
            _fonts = ("Report", "ReportBold")
            return _fonts
    logger.warning("Không tìm thấy font Unicode; PDF sẽ mất dấu tiếng Việt. Đặt REPORT_FONT_PATH.")
    _fonts = ("Helvetica", "Helvetica-Bold")
    return _fonts


def render_annotated_image(image, max_side: int = 1400):
    """Ảnh composite + viền nhân + đốm, trả về bytes PNG; None nếu chưa có ảnh xem trước."""
    path = preview_path(image.id, "composite")
    if not path.is_file():
        return None
    with Image.open(path) as src:
        im = src.convert("RGB")
    orig_w, orig_h = im.size
    ref_w = image.width or orig_w  
    scale = min(1.0, max_side / max(orig_w, orig_h))
    if scale < 1:
        im = im.resize((round(orig_w * scale), round(orig_h * scale)), Image.LANCZOS)
    k = im.size[0] / ref_w

    draw = ImageDraw.Draw(im)
    for cell in Cell.objects.filter(image=image):
        try:
            pts = [(p["x"] * k, p["y"] * k) for p in cell.position["points"]]
        except (KeyError, TypeError):
            continue
        if len(pts) >= 2:
            draw.line(pts + [pts[0]], fill=(150, 150, 150) if cell.is_excluded else (255, 215, 0), width=2)
    radius = max(3, round(4 * k))
    palette = {Spot.Color.GREEN: (0, 255, 0), Spot.Color.RED: (255, 0, 0)}
    for spot in Spot.objects.filter(image=image).values("position", "color", "cell__is_excluded"):
        if spot["cell__is_excluded"]:
            continue
        x, y = spot["position"]["x"] * k, spot["position"]["y"] * k
        draw.ellipse([x - radius, y - radius, x + radius, y + radius], outline=palette[spot["color"]], width=2)

    buf = BytesIO()
    im.save(buf, "PNG")
    return buf.getvalue()


def _p(text):
    return escape(str(text)).replace("\n", "<br/>")


def build_report_pdf(case: Case, user, conclusion: str = "", draft: bool = True) -> bytes:
    font, bold = _register_fonts()
    summary = build_summary(case)
    base = ParagraphStyle("base", fontName=font, fontSize=10, leading=14)
    h1 = ParagraphStyle("h1", parent=base, fontName=bold, fontSize=16, leading=20, spaceAfter=8, alignment=1)
    h2 = ParagraphStyle("h2", parent=base, fontName=bold, fontSize=12, leading=16, spaceBefore=12, spaceAfter=6)
    small = ParagraphStyle("small", parent=base, fontSize=8, textColor=colors.grey)

    def table(rows, widths):
        t = Table(rows, colWidths=widths)
        t.setStyle(
            TableStyle(
                [
                    ("FONTNAME", (0, 0), (-1, -1), font),
                    ("FONTSIZE", (0, 0), (-1, -1), 9),
                    ("GRID", (0, 0), (-1, -1), 0.4, colors.grey),
                    ("BACKGROUND", (0, 0), (0, -1), colors.whitesmoke),
                    ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ]
            )
        )
        return t

    story = [Paragraph("BÁO CÁO KẾT QUẢ PHÂN TÍCH FISH", h1)]

    info = [
        ["Mã mẫu", case.name],
        ["Loại xét nghiệm", case.test_type or "-"],
        ["Ngày lấy mẫu", case.sample_date.strftime("%d/%m/%Y") if case.sample_date else "-"],
        ["Độ phóng đại", case.magnification or "-"],
        ["Loại thuốc nhuộm", case.stain_type or "-"],
        ["Trạng thái", "Đã khóa (đã phê duyệt)" if case.is_locked else "BẢN NHÁP (chưa phê duyệt)"],
    ]
    if case.is_locked and case.verified_by_id:
        verified_at = timezone.localtime(case.verified_at).strftime("%d/%m/%Y %H:%M")
        info.append(["Người phê duyệt", f"{case.verified_by.get_full_name() or case.verified_by.get_username()} ({verified_at})"])
    story.append(table(info, [4.5 * cm, 12.5 * cm]))

    rules = summary["rules"]
    story.append(Paragraph("Kết quả định lượng", h2))
    story.append(
        table(
            [
                ["Tổng số tế bào", summary["total_cells"]],
                ["Tế bào hợp lệ", summary["valid_cells"]],
                ["Tế bào bị loại trừ", summary["excluded_cells"]],
                ["Bình thường", summary["normal_cells"]],
                ["Đột biến", summary["abnormal_cells"]],
                ["Chưa xác định", summary["unclassified_cells"]],
                [
                    "Quy tắc phân loại",
                    f"Kênh {rules['channel']}: bình thường = {rules['normal_spot_count']} đốm; "
                    f"đột biến khi ≥ {rules['abnormal_min_spot_count']} đốm",
                ],
            ],
            [4.5 * cm, 12.5 * cm],
        )
    )

    if summary["spot_distribution"]:
        story.append(Paragraph(f"Phân bố số đốm trên mỗi tế bào (kênh {rules['channel']})", h2))
        rows = [["Số đốm / tế bào", "Số tế bào"]] + [
            [d["spots_per_cell"], d["cell_count"]] for d in summary["spot_distribution"]
        ]
        dist = table(rows, [5 * cm, 5 * cm])
        dist.setStyle(TableStyle([("BACKGROUND", (0, 0), (-1, 0), colors.lightgrey), ("FONTNAME", (0, 0), (-1, 0), bold)]))
        story.append(dist)

    for image in case.images.order_by("id"):
        png = render_annotated_image(image)
        heading = Paragraph(_p(image.display_name), h2)
        if png is None:
            story.append(KeepTogether([heading, Paragraph("(Chưa có ảnh xem trước để minh họa.)", small)]))
            continue
        with Image.open(BytesIO(png)) as probe:
            w, h = probe.size
        width = 17 * cm
        
        story.append(KeepTogether([heading, RLImage(BytesIO(png), width=width, height=width * h / w)]))

    story.append(Paragraph("Nhận xét / Kết luận", h2))
    story.append(Paragraph(_p(conclusion) if conclusion.strip() else "(Chưa có kết luận.)", base))
    story.append(Spacer(1, 12))
    author = user.get_full_name() or user.get_username()
    now = timezone.localtime().strftime("%d/%m/%Y %H:%M")
    story.append(Paragraph(f"Lập bởi: {_p(author)} lúc {now}. Kết quả AI chỉ mang tính tham chiếu hỗ trợ chẩn đoán.", small))

    def decorate(canvas, doc):
        canvas.saveState()
        canvas.setFont(font, 8)
        canvas.setFillColor(colors.grey)
        canvas.drawRightString(A4[0] - 2 * cm, 1.2 * cm, f"Trang {doc.page}")
        if draft:
            canvas.setFont(bold, 60)
            canvas.setFillColor(colors.Color(0.8, 0.1, 0.1, alpha=0.15))
            canvas.translate(A4[0] / 2, A4[1] / 2)
            canvas.rotate(45)
            canvas.drawCentredString(0, 0, "BẢN NHÁP / DRAFT")
        canvas.restoreState()

    buf = BytesIO()
    doc = SimpleDocTemplate(
        buf, pagesize=A4, leftMargin=2 * cm, rightMargin=2 * cm, topMargin=2 * cm, bottomMargin=2 * cm,
        title=f"Báo cáo {case.name}",
    )
    doc.build(story, onFirstPage=decorate, onLaterPages=decorate)
    return buf.getvalue()
