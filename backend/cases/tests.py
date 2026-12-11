import codecs
import json
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import MagicMock, patch
from urllib.error import URLError

from django.test import TestCase, override_settings
from PIL import Image
from rest_framework.test import APIClient
from django.core.files.uploadedfile import SimpleUploadedFile

from accounts.models import User, UserRole
from cases.models import Case, Cell, FishImage
from cases.services.storage import preview_path


class CaseApiTestBase(TestCase):
    auto_analyze = False

    def setUp(self):
        self.storage = TemporaryDirectory()
        self.addCleanup(self.storage.cleanup)
        settings_override = override_settings(
            STORAGE_ROOT=Path(self.storage.name),
            MEDIA_ROOT=Path(self.storage.name) / "media",
            AI_ANALYZE_URL="http://analysis.test/analyze",
            AI_TIMEOUT=1,
            ANALYSIS_RUN_INLINE=True,
            AUTO_ANALYZE_ON_UPLOAD=self.auto_analyze,
        )
        settings_override.enable()
        self.addCleanup(settings_override.disable)
        self.tech = User.objects.create_user(
            username="tech", email="tech@example.test", password="test-password", role=UserRole.TECHNICIAN
        )
        self.doctor = User.objects.create_user(
            username="doctor", email="doctor@example.test", password="test-password", role=UserRole.DOCTOR
        )
        self.client = APIClient()
        self.client.force_authenticate(self.tech)

    def _as(self, user):
        self.client.force_authenticate(user)

    def _create_case(self, name="sample-001"):
        response = self.client.post(
            "/api/v1/cases/",
            {"name": name, "description": "Initial description", "test_type": "fish", "sample_date": "2026-01-01"},
            format="json",
        )
        self.assertEqual(response.status_code, 201, response.data)
        return response.data["id"]

    @staticmethod
    def _image_upload():
        buffer = BytesIO()
        Image.new("RGB", (20, 10), color="white").save(buffer, format="PNG")
        return SimpleUploadedFile("sample.png", buffer.getvalue(), content_type="image/png")


class CasesApiIntegrationTests(CaseApiTestBase):
    @patch("cases.services.analysis.urlopen")
    def test_full_case_image_analysis_export_and_delete_flow(self, mock_urlopen):
        mock_response = MagicMock()
        mock_response.__enter__.return_value = mock_response
        mock_response.read.return_value = json.dumps(
            {
                "cells": [
                    {
                        "position": {
                            "type": "polygon",
                            "points": [
                                {"x": 1, "y": 1},
                                {"x": 10, "y": 1},
                                {"x": 10, "y": 8},
                                {"x": 1, "y": 8},
                            ],
                        }
                    }
                ],
                "spots": [{"position": {"x": 5, "y": 5}, "color": "green"}],
            }
        ).encode("utf-8")

        # 1. Create a case.
        case_id = self._create_case()
        root = f"/api/v1/cases/{case_id}/"

        # 2. List cases: phân trang chuẩn {data, meta}
        response = self.client.get("/api/v1/cases?status=pending&q=sample-001")
        self.assertEqual(response.status_code, 200)
        self.assertEqual([case["id"] for case in response.data["data"]], [case_id])
        self.assertEqual(response.data["meta"]["total"], 1)

        # 3. Read case details
        response = self.client.get(f"/api/v1/cases/{case_id}")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["images"], [])

        # 4. Update metadata (expected_result + magnification hợp lệ)
        response = self.client.patch(
            f"/api/v1/cases/{case_id}",
            {"description": "Updated description", "expected_result": "HER2+", "magnification": "63x"},
            format="json",
        )
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data["expected_result"], "HER2+")
        self.assertEqual(response.data["magnification"], "63x")

        # 5. Status: chỉ nhận pending; completed chỉ có được khi chuyên gia khóa kết quả
        response = self.client.patch(f"/api/v1/cases/{case_id}/status", {"status": "pending"}, format="json")
        self.assertEqual((response.status_code, response.data["status"]), (200, "pending"))
        for bad in ("completed", "analyzing", "locked"):
            self.assertEqual(self.client.patch(f"/api/v1/cases/{case_id}/status", {"status": bad}, format="json").status_code, 422, bad)

        # 6. Upload (field `file`), tên tệp được ẩn danh
        response = self.client.post(f"/api/v1/cases/{case_id}/images", {"file": self._image_upload()}, format="multipart")
        self.assertEqual(response.status_code, 201, response.data)
        image_id = response.data["id"]
        self.assertNotIn("original_file", response.data)
        image_record = FishImage.objects.get(pk=image_id)
        stored_file = Path(image_record.original_file.path)
        self.assertTrue(stored_file.is_file())
        self.assertNotIn("sample", stored_file.name)
        for channel in ("dapi", "red", "green", "composite"):   # preview PNG có ngay sau upload, trước khi phân tích
            self.assertTrue(preview_path(image_id, channel).is_file(), channel)
        with Image.open(preview_path(image_id, "composite")) as im:
            self.assertEqual((im.mode, im.size), ("RGB", (20, 10)))
        self.assertEqual(self.client.get(f"/api/v1/images/{image_id}/channels/dapi").status_code, 200)
        self.assertEqual(
            sorted(self.client.get(f"/api/v1/images/{image_id}/canvas").data["channels"]),
            ["composite", "dapi", "green", "red"],
        )

        # 7. List images -> {"data": [...]}
        response = self.client.get(f"/api/v1/cases/{case_id}/images")
        self.assertEqual([image["id"] for image in response.data["data"]], [image_id])

        # 8. Image metadata ở /images/{id}
        response = self.client.get(f"/api/v1/images/{image_id}")
        self.assertEqual((response.data["width"], response.data["height"]), (20, 10))

        # 9. Analyze: 202; phân tích xong KHÔNG đổi trạng thái ca (vẫn Chờ xử lý)
        mock_urlopen.return_value = mock_response
        response = self.client.post(f"/api/v1/images/{image_id}/analyze")
        self.assertEqual(response.status_code, 202, response.data)
        self.assertEqual(response.data["status"], "done")
        self.assertEqual(Case.objects.get(pk=case_id).status, "pending")

        # 10. Status dùng từ vựng done
        response = self.client.get(f"/api/v1/images/{image_id}/analysis-status")
        self.assertEqual(response.data["status"], "done")

        # 11. Summary tính từ CSDL
        response = self.client.get(f"/api/v1/images/{image_id}/analysis-summary")
        self.assertEqual(response.data["total_cells"], 1)
        self.assertEqual(response.data["total_spots"], 1)
        self.assertEqual(response.data["spots_by_color"], {"green": 1, "red": 0})
        self.assertEqual(response.data["spot_distribution"], [{"spots_per_cell": 1, "cell_count": 1}])

        # 12. Export (route cũ /export-csv đã bỏ)
        response = self.client.get(f"/api/v1/cases/{case_id}/export?format=csv")
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.content.startswith(codecs.BOM_UTF8))
        self.assertEqual(self.client.get(f"/api/v1/cases/{case_id}/export-csv/").status_code, 404)

        # 13. Delete image & case
        self.assertEqual(self.client.delete(f"/api/v1/images/{image_id}").status_code, 204)
        self.assertFalse(stored_file.exists())
        self.assertFalse(preview_path(image_id, "composite").exists())
        self.assertEqual(self.client.delete(f"/api/v1/cases/{case_id}").status_code, 204)
        self.assertTrue(mock_urlopen.called)

    def test_locked_case_rejects_all_writes(self):
        case_id = self._create_case("locked-case")
        root = f"/api/v1/cases/{case_id}"
        # 'locked' không được đặt qua /status
        response = self.client.patch(f"{root}/status", {"status": "locked"}, format="json")
        self.assertEqual(response.status_code, 422)

        image_id = self.client.post(f"{root}/images", {"file": self._image_upload()}, format="multipart").data["id"]
        Cell.objects.create(image_id=image_id, position={"type": "polygon", "points": [
            {"x": 0, "y": 0}, {"x": 9, "y": 0}, {"x": 9, "y": 9}]})
        self._as(self.doctor)
        locked = self.client.post(f"{root}/lock")
        self.assertEqual(locked.status_code, 200)
        self.assertEqual((locked.data["status"], locked.data["is_locked"]), ("completed", True))
        self.assertEqual(self.client.post(f"{root}/lock").status_code, 409)
        # ca đã hoàn thành lọc được theo status=completed (tên cũ 'locked' vẫn nhận)
        self.assertEqual(self.client.get("/api/v1/cases?status=completed").data["meta"]["total"], 1)
        self.assertEqual(self.client.get("/api/v1/cases?status=locked").data["meta"]["total"], 1)
        self.assertEqual(self.client.get("/api/v1/cases?status=pending").data["meta"]["total"], 0)
        self.assertEqual(self.client.get("/api/v1/cases?status=analyzing").status_code, 422)

        self._as(self.tech)
        self.assertEqual(self.client.patch(f"{root}/status", {"status": "pending"}, format="json").status_code, 423)
        self.assertEqual(self.client.patch(root, {"description": "x"}, format="json").status_code, 423)
        self.assertEqual(self.client.post(f"/api/v1/images/{image_id}/analyze").status_code, 423)
        self.assertEqual(self.client.post(f"{root}/images", {"file": self._image_upload()}, format="multipart").status_code, 423)
        self.assertEqual(self.client.delete(f"/api/v1/images/{image_id}").status_code, 423)
        self.assertEqual(self.client.delete(root).status_code, 423)

        self._as(self.doctor)
        rules = {"channel": "red", "normal_spot_count": 1, "abnormal_min_spot_count": 5}
        self.assertEqual(self.client.put(f"{root}/classification-rules", rules, format="json").status_code, 423)
        self.assertEqual(self.client.post(f"{root}/classify").status_code, 423)
        self.assertTrue(Case.objects.filter(pk=case_id, is_locked=True).exists())

    def test_roles_follow_api_sheet(self):
        body = {"name": "r1", "test_type": "fish", "sample_date": "2026-01-01"}
        self._as(self.doctor)
        self.assertEqual(self.client.post("/api/v1/cases", body, format="json").status_code, 403)  # chỉ KTV tạo ca
        self._as(self.tech)
        case_id = self.client.post("/api/v1/cases", body, format="json").data["id"]
        self.assertEqual(self.client.post(f"/api/v1/cases/{case_id}/lock").status_code, 403)  # chỉ CG khóa
        self.assertEqual(self.client.post(f"/api/v1/cases/{case_id}/classify").status_code, 403)

    def test_create_requires_test_type_and_sample_date(self):
        response = self.client.post("/api/v1/cases", {"name": "x"}, format="json")
        self.assertEqual(response.status_code, 422)
        self.assertEqual(response.data["code"], "VALIDATION_ERROR")
        self.assertIn("test_type", response.data["errors"])
        self.assertIn("sample_date", response.data["errors"])

    def test_magnification_validated_and_description_anonymized(self):
        case_id = self._create_case("meta")
        bad = self.client.patch(f"/api/v1/cases/{case_id}", {"magnification": "999x"}, format="json")
        self.assertEqual(bad.status_code, 422)
        ok = self.client.patch(
            f"/api/v1/cases/{case_id}",
            {"description": "BN lien he 0912345678, mail a@b.com, CCCD 079123456789"}, format="json",
        )
        self.assertEqual(ok.data["description"], "BN lien he [PHONE], mail [EMAIL], CCCD [ID]")

    def test_url_with_or_without_trailing_slash(self):
        self._create_case("slash")
        self.assertEqual(self.client.get("/api/v1/cases").status_code, 200)
        self.assertEqual(self.client.get("/api/v1/cases/").status_code, 200)

    def test_analysis_without_configured_service_returns_503(self):
        case_id = self._create_case("no-ai")
        upload = self.client.post(
            f"/api/v1/cases/{case_id}/images/",
            {"file": self._image_upload()},
            format="multipart",
        )
        self.assertEqual(upload.status_code, 201, upload.data)

        with override_settings(AI_ANALYZE_URL=""):
            response = self.client.post(
                f"/api/v1/images/{upload.data['id']}/analyze", {}, format="json"
            )
        self.assertEqual(response.status_code, 503)

    def test_duplicate_case_code_and_paginated_search(self):
        first_id = self._create_case("duplicate-check")
        duplicate = self.client.post(
            "/api/v1/cases",
            {"case_code": "duplicate-check", "test_type": "HER2", "sample_date": "2026-01-01"},
            format="json",
        )
        self.assertEqual(duplicate.status_code, 422)
        self.assertIn("case_code", duplicate.data["errors"])

        self._create_case("another-case")
        response = self.client.get("/api/v1/cases?q=duplicate&page=1&per_page=1")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["meta"], {"page": 1, "per_page": 1, "total": 1, "total_pages": 1})
        self.assertEqual(response.data["data"][0]["id"], first_id)
        self.assertEqual(self.client.get("/api/v1/cases?per_page=0").status_code, 422)

    def test_upload_rejects_bad_extension_invalid_image_and_oversized_file(self):
        case_id = self._create_case("upload-validation")
        url = f"/api/v1/cases/{case_id}/images"

        wrong_extension = self.client.post(url, {"file": SimpleUploadedFile("sample.jpg", b"invalid")}, format="multipart")
        self.assertEqual(wrong_extension.status_code, 415)

        invalid_image = self.client.post(url, {"file": SimpleUploadedFile("sample.png", b"not an image")}, format="multipart")
        self.assertEqual(invalid_image.status_code, 415)

        with override_settings(FISH_IMAGE_MAX_SIZE=10):
            oversized = self.client.post(url, {"file": self._image_upload()}, format="multipart")
        self.assertEqual(oversized.status_code, 413)

        missing = self.client.post(url, {}, format="multipart")
        self.assertEqual(missing.status_code, 422)

        legacy = self.client.post(url, {"original_file": self._image_upload()}, format="multipart")
        self.assertEqual(legacy.status_code, 201)  # tên field cũ vẫn được chấp nhận

    @patch("cases.services.analysis.urlopen", side_effect=URLError("service unavailable"))
    def test_analysis_service_failure_is_saved_as_failed(self, mock_urlopen):
        case_id = self._create_case("ai-failure")
        image_id = self.client.post(
            f"/api/v1/cases/{case_id}/images", {"file": self._image_upload()}, format="multipart"
        ).data["id"]

        response = self.client.post(f"/api/v1/images/{image_id}/analyze")
        self.assertEqual(response.status_code, 202)
        self.assertEqual(response.data["status"], "failed")
        self.assertEqual(FishImage.objects.get(pk=image_id).status, FishImage.Status.FAILED)
        self.assertEqual(Case.objects.get(pk=case_id).status, "pending")

    def _ai_response(self, payload):
        mock_response = MagicMock()
        mock_response.__enter__.return_value = mock_response
        mock_response.read.return_value = json.dumps(payload).encode("utf-8")
        return mock_response

    @patch("cases.services.analysis.urlopen")
    def test_ai_job_id_is_polled_and_empty_response_never_wipes_data(self, mock_urlopen):
        case_id = self._create_case("ai-job")
        image_id = self.client.post(
            f"/api/v1/cases/{case_id}/images", {"file": self._image_upload()}, format="multipart"
        ).data["id"]
        poly = {"type": "polygon", "points": [{"x": 1, "y": 1}, {"x": 9, "y": 1}, {"x": 9, "y": 9}]}
        result = {"cells": [{"position": poly}], "spots": []}

        # AI trả job_id -> backend poll /jobs/{id} -> done
        mock_urlopen.side_effect = [
            self._ai_response({"job_id": "j1"}),
            self._ai_response({"status": "running"}),
            self._ai_response({"status": "done", "result": result}),
        ]
        with override_settings(AI_POLL_INTERVAL=0):
            response = self.client.post(f"/api/v1/images/{image_id}/analyze")
        self.assertEqual(response.data["status"], "done")
        self.assertIn("/jobs/j1", mock_urlopen.call_args_list[1][0][0].full_url)
        self.assertEqual(Cell.objects.filter(image_id=image_id).count(), 1)

        # AI trả object rỗng -> failed, dữ liệu cũ giữ nguyên
        mock_urlopen.side_effect = [self._ai_response({})]
        response = self.client.post(f"/api/v1/images/{image_id}/analyze")
        self.assertEqual(response.data["status"], "failed")
        self.assertEqual(Cell.objects.filter(image_id=image_id).count(), 1)

    def test_analyze_conflict_when_already_running(self):
        case_id = self._create_case("busy")
        image_id = self.client.post(
            f"/api/v1/cases/{case_id}/images", {"file": self._image_upload()}, format="multipart"
        ).data["id"]
        FishImage.objects.filter(pk=image_id).update(status=FishImage.Status.ANALYZING)
        self.assertEqual(self.client.post(f"/api/v1/images/{image_id}/analyze").status_code, 409)


class AutoAnalyzeOnUploadTests(CaseApiTestBase):
    auto_analyze = True

    def _ai_ok(self):
        resp = MagicMock()
        resp.__enter__.return_value = resp
        poly = {"type": "polygon", "points": [{"x": 1, "y": 1}, {"x": 18, "y": 1}, {"x": 18, "y": 9}, {"x": 1, "y": 9}]}
        resp.read.return_value = json.dumps({"cells": [{"position": poly}], "spots": [{"position": {"x": 5, "y": 5}, "color": "red"}]}).encode()
        return resp

    def _upload(self, case_id):
        return self.client.post(f"/api/v1/cases/{case_id}/images", {"file": self._image_upload()}, format="multipart")

    @patch("cases.services.analysis.urlopen")
    def test_upload_triggers_analysis_but_case_stays_pending(self, mock_urlopen):
        mock_urlopen.return_value = self._ai_ok()
        case_id = self._create_case("auto-1")
        response = self._upload(case_id)
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(response.data["status"], "analyzed")            # AI đã chạy ngay sau khi xác nhận tải lên
        self.assertEqual(Cell.objects.filter(image_id=response.data["id"]).count(), 1)
        self.assertEqual(Case.objects.get(pk=case_id).status, "pending")  # chưa ai xác nhận -> Chờ xử lý

        # chuyên gia xác nhận => Đã hoàn thành
        self._as(self.doctor)
        self.assertEqual(self.client.post(f"/api/v1/cases/{case_id}/lock").status_code, 200)
        case = Case.objects.get(pk=case_id)
        self.assertEqual((case.status, case.is_locked), ("completed", True))

    def test_upload_succeeds_when_ai_not_configured(self):
        with override_settings(AI_ANALYZE_URL=""):
            response = self._upload(self._create_case("auto-2"))
        self.assertEqual((response.status_code, response.data["status"]), (201, "uploaded"))

    @patch("cases.services.analysis.urlopen", side_effect=URLError("down"))
    def test_upload_succeeds_when_ai_fails_and_can_retry(self, _):
        case_id = self._create_case("auto-3")
        response = self._upload(case_id)
        self.assertEqual((response.status_code, response.data["status"]), (201, "failed"))
        self.assertEqual(Case.objects.get(pk=case_id).status, "pending")
        with patch("cases.services.analysis.urlopen", return_value=self._ai_ok()):
            retry = self.client.post(f"/api/v1/images/{response.data['id']}/analyze")
        self.assertEqual((retry.status_code, retry.data["status"]), (202, "done"))

    @override_settings(AUTO_ANALYZE_ON_UPLOAD=False)
    @patch("cases.services.analysis.urlopen")
    def test_auto_analysis_can_be_disabled(self, mock_urlopen):
        response = self._upload(self._create_case("auto-4"))
        self.assertEqual(response.data["status"], "uploaded")
        mock_urlopen.assert_not_called()
