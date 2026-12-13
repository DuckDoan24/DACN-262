"""E2E Django <-> AI service thật. Bỏ qua nếu không đặt AI_E2E_URL (vd http://127.0.0.1:8001/ai/v1/analyze).
Hai tiến trình phải dùng cùng STORAGE_ROOT."""
import os
import unittest
from io import BytesIO

import numpy as np
import tifffile
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from accounts.models import User, UserRole
from cases.models import Cell, FishImage, Spot

URL = os.environ.get("AI_E2E_URL", "")


@unittest.skipUnless(URL, "AI_E2E_URL chưa được đặt")
@override_settings(AI_ANALYZE_URL=URL, ANALYSIS_RUN_INLINE=True, AI_TIMEOUT=120, AUTO_ANALYZE_ON_UPLOAD=False)
class AiServiceEndToEnd(TestCase):
    def test_upload_analyze_canvas_summary(self):
        import sys
        sys.path.insert(0, os.environ.get("AI_SERVICE_DIR", "../ai_service"))
        from tests.synth import make_fish

        chans, nuclei, truth = make_fish()
        buf = BytesIO()
        tifffile.imwrite(buf, np.stack([chans["dapi"], chans["green"], chans["red"]]), metadata={"axes": "CYX"})

        tech = User.objects.create_user("t", "t@x.test", "secret1", role=UserRole.TECHNICIAN)
        doc = User.objects.create_user("d", "d@x.test", "secret1", role=UserRole.DOCTOR)
        c = APIClient()
        c.force_authenticate(tech)
        case_id = c.post("/api/v1/cases", {"name": "E2E", "test_type": "HER2", "sample_date": "2026-01-01"}, format="json").data["id"]
        up = c.post(f"/api/v1/cases/{case_id}/images", {"file": SimpleUploadedFile("p.tiff", buf.getvalue())}, format="multipart")
        self.assertEqual(up.status_code, 201, up.data)
        image_id = up.data["id"]

        # Preview có ngay sau upload, trước khi phân tích
        from PIL import Image
        from cases.services.storage import preview_path

        before = {ch: np.asarray(Image.open(preview_path(image_id, ch))) for ch in ("dapi", "red", "green", "composite")}

        r = c.post(f"/api/v1/images/{image_id}/analyze")
        self.assertEqual((r.status_code, r.data["status"]), (202, "done"), r.data)
        self.assertEqual(FishImage.objects.get(pk=image_id).case.status, "pending")  # AI xong nhưng chưa ai xác nhận

        # AI ghi đè preview: phải giống hệt bản Django tạo lúc upload (cùng quy ước kênh + chuẩn hóa)
        for ch, arr in before.items():
            after = np.asarray(Image.open(preview_path(image_id, ch)))
            self.assertTrue(np.array_equal(arr, after), f"preview {ch} khác nhau giữa Django và AI")

        cells = Cell.objects.filter(image_id=image_id)
        self.assertEqual(cells.count(), 9)                       # cặp nhân dính đã được tách
        self.assertGreaterEqual(Spot.objects.filter(image_id=image_id, cell__isnull=False).count(), 40)
        self.assertEqual(Spot.objects.filter(image_id=image_id, cell__isnull=True).count(), 0)

        c.force_authenticate(doc)
        canvas = c.get(f"/api/v1/images/{image_id}/canvas").data
        self.assertEqual(sorted(canvas["channels"]), ["composite", "dapi", "green", "red"])
        self.assertEqual(c.get(f"/api/v1/images/{image_id}/channels/composite").status_code, 200)

        s = c.get(f"/api/v1/images/{image_id}/analysis-summary").data
        self.assertEqual(s["total_cells"], 9)
        self.assertEqual(s["excluded_cells"], 1)                 # nhân chạm mép ảnh


@unittest.skipUnless(URL, "AI_E2E_URL chưa được đặt")
@override_settings(AI_ANALYZE_URL=URL, ANALYSIS_RUN_INLINE=True, AI_TIMEOUT=120, AUTO_ANALYZE_ON_UPLOAD=False)
class ZStackEndToEnd(TestCase):
    def test_zstack_previews_identical_between_django_and_ai(self):
        import cv2
        import sys
        sys.path.insert(0, os.environ.get("AI_SERVICE_DIR", "../ai_service"))
        from tests.synth import make_fish
        from PIL import Image
        from cases.services.storage import preview_path

        chans, nuclei, _ = make_fish()
        # z-stack DAPI 9 lát không metadata (trục 'I'): lát 0 nhòe, lát 4 nét
        stack = []
        for z in range(9):
            d = abs(z - 4)
            img = chans["dapi"].astype(np.float32)
            stack.append((cv2.GaussianBlur(img, (0, 0), 6 * d) * (1 - 0.07 * d) if d else img).astype(np.uint16))
        buf = BytesIO()
        tifffile.imwrite(buf, np.stack(stack))

        tech = User.objects.create_user("t", "t@x.test", "secret1", role=UserRole.TECHNICIAN)
        c = APIClient()
        c.force_authenticate(tech)
        case_id = c.post("/api/v1/cases", {"name": "Z", "test_type": "x", "sample_date": "2026-01-01"}, format="json").data["id"]
        up = c.post(f"/api/v1/cases/{case_id}/images", {"file": SimpleUploadedFile("z.tif", buf.getvalue())}, format="multipart")
        self.assertEqual(up.status_code, 201, up.data)
        image_id = up.data["id"]
        before = {ch: np.asarray(Image.open(preview_path(image_id, ch))) for ch in ("dapi", "composite")}

        self.assertEqual(c.post(f"/api/v1/images/{image_id}/analyze").data["status"], "done")
        for ch, arr in before.items():
            self.assertTrue(np.array_equal(arr, np.asarray(Image.open(preview_path(image_id, ch)))), ch)
        self.assertLessEqual(abs(Cell.objects.filter(image_id=image_id).count() - len(nuclei)), 1)
