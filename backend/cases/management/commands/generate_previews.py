from django.core.management.base import BaseCommand

from cases.models import FishImage
from cases.services.previews import PreviewError, generate_previews
from cases.services.storage import preview_path


class Command(BaseCommand):
    help = "Tạo ảnh xem trước PNG cho ảnh đã tải lên trước đây (mặc định chỉ ảnh còn thiếu)."

    def add_arguments(self, parser):
        parser.add_argument("--force", action="store_true", help="Tạo lại cả ảnh đã có preview")

    def handle(self, *args, **opts):
        ok = skipped = failed = 0
        for image in FishImage.objects.all().order_by("id"):
            if not opts["force"] and preview_path(image.id, "composite").is_file():
                skipped += 1
                continue
            try:
                generate_previews(image)
                ok += 1
            except (PreviewError, OSError, ValueError) as exc:
                failed += 1
                self.stderr.write(f"image {image.id}: {exc}")
        self.stdout.write(self.style.SUCCESS(f"Đã tạo {ok}, bỏ qua {skipped}, lỗi {failed}."))
