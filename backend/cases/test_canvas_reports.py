from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase, override_settings
from PIL import Image
from rest_framework.test import APIClient

from accounts.models import User, UserRole
from cases.models import Cell, FishImage, Spot

SQUARE = {"type": "polygon", "points": [{"x": 10, "y": 10}, {"x": 60, "y": 10}, {"x": 60, "y": 60}, {"x": 10, "y": 60}]}


class CanvasReportsTests(TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        ov = override_settings(STORAGE_ROOT=Path(tmp.name), MEDIA_ROOT=Path(tmp.name) / "uploads")
        ov.enable()
        self.addCleanup(ov.disable)
        self.tech = User.objects.create_user("t", "t@x.test", "secret1", role=UserRole.TECHNICIAN)
        self.doc = User.objects.create_user("d", "d@x.test", "secret1", role=UserRole.DOCTOR)
        self.c = APIClient()
        self.c.force_authenticate(self.tech)
        self.case_id = self.c.post("/api/v1/cases", {"name": "C1", "test_type": "fish", "sample_date": "2026-01-01"}, format="json").data["id"]
        buf = BytesIO()
        Image.new("RGB", (100, 100)).save(buf, "PNG")
        up = SimpleUploadedFile("a.png", buf.getvalue(), content_type="image/png")
        self.image_id = self.c.post(f"/api/v1/cases/{self.case_id}/images", {"file": up}, format="multipart").data["id"]
        self.cell = Cell.objects.create(image_id=self.image_id, position=SQUARE)
        self.c.force_authenticate(self.doc)

    def test_spots_cells_annotations_flow(self):
        r = self.c.post(f"/api/v1/images/{self.image_id}/spots", {"position": {"x": 20, "y": 20}, "color": "green"}, format="json")
        self.assertEqual(r.status_code, 201)
        self.assertEqual(r.data["cell_spot_count"], 1)
        out = self.c.post(f"/api/v1/images/{self.image_id}/spots", {"position": {"x": 90, "y": 90}, "color": "red"}, format="json")
        self.assertIsNotNone(out.data["warning"])
        self.assertEqual(self.c.post(f"/api/v1/images/{self.image_id}/spots", {"position": {"x": 500, "y": 1}, "color": "red"}, format="json").status_code, 422)

        self.assertEqual(self.c.delete(f"/api/v1/cells/{self.cell.id}").status_code, 200)
        self.assertTrue(Cell.objects.get(pk=self.cell.id).is_excluded)
        self.assertEqual(self.c.post(f"/api/v1/cells/{self.cell.id}/restore").data["is_excluded"], False)

        canvas = self.c.get(f"/api/v1/images/{self.image_id}/canvas").data
        self.assertEqual(len(canvas["cells"]), 1)
        self.assertNotIn("analysis_result", canvas["image"])
        saved = self.c.put(f"/api/v1/images/{self.image_id}/annotations", {
            "cells": [{"id": self.cell.id, "position": SQUARE, "is_excluded": False}],
            "spots": [{"position": {"x": 30, "y": 30}, "color": "green"}, {"position": {"x": 40, "y": 40}, "color": "green"}],
        }, format="json")
        self.assertEqual(saved.status_code, 200)
        self.assertEqual(Spot.objects.filter(image_id=self.image_id).count(), 2)

    def test_summary_classify_lock_report_export(self):
        for x in (20, 30, 40):
            Spot.objects.create(image_id=self.image_id, cell=self.cell, position={"x": x, "y": 20}, color="green")
        s = self.c.get(f"/api/v1/cases/{self.case_id}/summary").data
        self.assertEqual((s["valid_cells"], s["abnormal_cells"]), (1, 1))
        self.assertEqual(self.c.post(f"/api/v1/cases/{self.case_id}/classify").data["abnormal_cells"], 1)

        draft = self.c.post(f"/api/v1/cases/{self.case_id}/reports", {"conclusion": "SĐT 0912345678"}, format="json")
        self.assertEqual((draft.status_code, draft.data["is_draft"]), (201, True))
        self.assertEqual(self.c.get(f"/api/v1/reports/{draft.data['id']}/download").status_code, 200)
        self.assertEqual(self.c.get(f"/api/v1/cases/{self.case_id}/reports/preview").status_code, 200)

        self.assertEqual(self.c.post(f"/api/v1/cases/{self.case_id}/lock").status_code, 200)
        final = self.c.post(f"/api/v1/cases/{self.case_id}/reports", {}, format="json")
        self.assertFalse(final.data["is_draft"])

        rows = self.c.get(f"/api/v1/cases/{self.case_id}/export?format=json&scope=all")
        self.assertEqual(rows.status_code, 200)
        self.assertEqual(rows.json()[0]["green_spots"], 3)
        self.assertEqual(self.c.get(f"/api/v1/cases/{self.case_id}/export").status_code, 422)
        self.assertEqual(self.c.post(f"/api/v1/images/{self.image_id}/spots", {"position": {"x": 1, "y": 1}, "color": "red"}, format="json").status_code, 423)


class DraftAndOrderingTests(CanvasReportsTests):
    def test_draft_lifecycle(self):
        url = f"/api/v1/images/{self.image_id}/annotations/draft"
        self.assertEqual(self.c.get(url).status_code, 404)  # chưa có nháp
        self.assertEqual(self.c.get("/api/v1/images/99999/annotations/draft").status_code, 404)

        body = {"cells": [{"id": self.cell.id, "position": SQUARE, "is_excluded": False}],
                "spots": [{"position": {"x": 20, "y": 20}, "color": "green"}]}
        self.assertEqual(self.c.put(url, body, format="json").status_code, 200)
        got = self.c.get(url)
        self.assertEqual(got.status_code, 200)
        self.assertEqual(len(got.data["cells"]), 1)
        self.assertEqual(got.data["spots"][0]["color"], "green")
        self.assertIn("saved_at", got.data)

        # lưu chính thức -> xóa nháp
        self.assertEqual(self.c.put(f"/api/v1/images/{self.image_id}/annotations", body, format="json").status_code, 200)
        self.assertEqual(self.c.get(url).status_code, 404)

        # nháp mới rồi khóa ca -> xóa nháp
        self.c.put(url, body, format="json")
        self.assertEqual(self.c.get(url).status_code, 200)
        self.assertEqual(self.c.post(f"/api/v1/cases/{self.case_id}/lock").status_code, 200)
        self.assertEqual(self.c.get(url).status_code, 404)

    def test_cases_test_type_filter_and_ordering(self):
        self.c.force_authenticate(self.tech)
        for name, tt, d in (("A1", "HER2", "2026-03-01"), ("B1", "ALK", "2026-01-01"), ("D1", "HER2", "2026-02-01")):
            self.c.post("/api/v1/cases", {"name": name, "test_type": tt, "sample_date": d}, format="json")
        names = lambda r: [c["name"] for c in r.data["data"]]
        self.assertEqual(sorted(names(self.c.get("/api/v1/cases?test_type=her2"))), ["A1", "D1"])
        self.assertEqual(names(self.c.get("/api/v1/cases?test_type=HER2&ordering=sample_date")), ["D1", "A1"])
        self.assertEqual(names(self.c.get("/api/v1/cases?test_type=HER2&ordering=-sample_date")), ["A1", "D1"])
        self.assertEqual(names(self.c.get("/api/v1/cases?ordering=name"))[:3], ["A1", "B1", "C1"])
        self.assertEqual(self.c.get("/api/v1/cases?ordering=password").status_code, 422)
        # mặc định: mới nhất trước
        self.assertEqual(names(self.c.get("/api/v1/cases"))[0], "D1")
