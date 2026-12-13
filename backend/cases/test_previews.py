from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

import numpy as np
import tifffile
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import call_command
from django.test import TestCase, override_settings
from PIL import Image
from rest_framework.test import APIClient

from accounts.models import User, UserRole
from cases.models import FishImage
from cases.services.previews import PreviewError
from cases.services.storage import preview_path


def _png(mode="RGB", size=(64, 48), fill=None):
    arr = np.random.default_rng(0).integers(0, 255, (size[1], size[0], 3), dtype=np.uint8)
    im = Image.fromarray(arr if mode == "RGB" else arr[:, :, 0])
    buf = BytesIO()
    im.save(buf, "PNG")
    return SimpleUploadedFile("p.png", buf.getvalue(), content_type="image/png")


def _tiff(channels=3, dtype=np.uint16, axes="CYX", shape=None):
    arr = np.random.default_rng(1).integers(0, 60000, shape or (channels, 48, 64)).astype(dtype)
    buf = BytesIO()
    tifffile.imwrite(buf, arr, metadata={"axes": axes})
    return SimpleUploadedFile("p.tiff", buf.getvalue())


class PreviewOnUploadTests(TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        ov = override_settings(STORAGE_ROOT=Path(tmp.name), MEDIA_ROOT=Path(tmp.name) / "uploads")
        ov.enable()
        self.addCleanup(ov.disable)
        self.tech = User.objects.create_user("t", "t@x.test", "secret1", role=UserRole.TECHNICIAN)
        self.c = APIClient()
        self.c.force_authenticate(self.tech)
        self.case_id = self.c.post("/api/v1/cases", {"name": "P", "test_type": "fish", "sample_date": "2026-01-01"}, format="json").data["id"]

    def _upload(self, f):
        return self.c.post(f"/api/v1/cases/{self.case_id}/images", {"file": f}, format="multipart")

    def _channels(self, image_id):
        return sorted(c for c in ("dapi", "red", "green", "composite") if preview_path(image_id, c).is_file())

    def test_rgb_png(self):
        r = self._upload(_png())
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(self._channels(r.data["id"]), ["composite", "dapi", "green", "red"])
        with Image.open(preview_path(r.data["id"], "dapi")) as im:
            self.assertEqual((im.mode, im.size), ("L", (64, 48)))   # 8-bit, cùng kích thước ảnh gốc

    def test_gray_png_only_dapi(self):
        r = self._upload(_png("L"))
        self.assertEqual(self._channels(r.data["id"]), ["composite", "dapi"])

    def test_multichannel_16bit_tiff_follows_channel_order(self):
        r = self._upload(_tiff(3))
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(self._channels(r.data["id"]), ["composite", "dapi", "green", "red"])
        with Image.open(preview_path(r.data["id"], "dapi")) as im:
            self.assertEqual(im.mode, "L")                          # 16-bit -> 8-bit

    def test_two_channel_tiff_and_zstack(self):
        r = self._upload(_tiff(2))
        self.assertEqual(self._channels(r.data["id"]), ["composite", "dapi", "green"])
        r = self._upload(_tiff(axes="ZCYX", shape=(4, 3, 48, 64)))   # Z-stack: max-projection
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(self._channels(r.data["id"]), ["composite", "dapi", "green", "red"])

    def test_channel_order_setting_changes_mapping(self):
        with override_settings(FISH_CHANNEL_ORDER="dapi,red,green"):
            r = self._upload(_tiff(3))
        self.assertEqual(self._channels(r.data["id"]), ["composite", "dapi", "green", "red"])
        self.assertEqual(self.c.get(f"/api/v1/images/{r.data['id']}/channels/red").status_code, 200)

    def test_too_many_channels_for_order_is_rejected_and_cleaned_up(self):
        r = self._upload(_tiff(5))
        self.assertEqual(r.status_code, 415)
        self.assertEqual(FishImage.objects.count(), 0)
        self.assertEqual(list((Path(self._storage()) / "uploads").glob("**/*.*")) if (Path(self._storage()) / "uploads").exists() else [], [])

    def _storage(self):
        from django.conf import settings
        return settings.STORAGE_ROOT

    def test_preview_failure_rolls_back_upload(self):
        with patch("cases.views.cases.generate_previews", side_effect=PreviewError("boom")):
            r = self._upload(_png())
        self.assertEqual(r.status_code, 415)
        self.assertEqual(FishImage.objects.count(), 0)
        uploads = Path(self._storage()) / "uploads"
        self.assertEqual([p for p in uploads.glob("**/*") if p.is_file()] if uploads.exists() else [], [])

    def test_lazy_backfill_and_management_command(self):
        image_id = self._upload(_png()).data["id"]
        for ch in ("dapi", "red", "green", "composite"):         # mô phỏng ảnh cũ chưa có preview
            preview_path(image_id, ch).unlink()
        self.assertEqual(self.c.get(f"/api/v1/images/{image_id}/channels/composite").status_code, 200)
        self.assertEqual(self._channels(image_id), ["composite", "dapi", "green", "red"])

        for ch in ("dapi", "composite"):
            preview_path(image_id, ch).unlink()
        call_command("generate_previews")
        self.assertEqual(self._channels(image_id), ["composite", "dapi", "green", "red"])


class ZStackPreviewTests(PreviewOnUploadTests):
    """Kế thừa setUp/_upload; chỉ chạy các test z-stack (test cha cũng chạy lại, chấp nhận được vì nhanh)."""

    def _stack(self, planes, **kw):
        arr = np.zeros((planes, 48, 64), np.uint16)
        for z in range(planes):
            arr[z] = 500
            arr[z, 20:28, 6 * z:6 * z + 6] = 40000  # mỗi lát một ô sáng ở vị trí khác nhau
        buf = BytesIO()
        tifffile.imwrite(buf, arr, **kw)
        return SimpleUploadedFile("z.tif", buf.getvalue())

    def test_untagged_multipage_tiff_is_projected_not_first_plane(self):
        r = self._upload(self._stack(9))
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(self._channels(r.data["id"]), ["composite", "dapi"])
        with Image.open(preview_path(r.data["id"], "dapi")) as im:
            arr = np.asarray(im)
        bright_cols = np.flatnonzero((arr > 128).any(axis=0))
        self.assertGreaterEqual(len(bright_cols), 8 * 6 - 6)   # đủ ô sáng của các lát (nếu chỉ lấy lát 0 sẽ chỉ có 6 cột)

    def test_focus_and_invalid_mode(self):
        with override_settings(FISH_ZSTACK_MODE="focus"):
            self.assertEqual(self._upload(self._stack(9)).status_code, 201)
        with override_settings(FISH_ZSTACK_MODE="bogus"):
            self.assertEqual(self._upload(self._stack(9)).status_code, 415)
        self.assertEqual(FishImage.objects.count(), 1)   # lần lỗi được hoàn tác

    def test_few_untagged_pages_are_channels(self):
        r = self._upload(self._stack(3, photometric="minisblack"))
        self.assertEqual(self._channels(r.data["id"]), ["composite", "dapi", "green", "red"])

    def test_large_file_within_limit(self):
        with override_settings(FISH_IMAGE_MAX_SIZE=10 * 1024 * 1024):
            self.assertEqual(self._upload(self._stack(9)).status_code, 201)
