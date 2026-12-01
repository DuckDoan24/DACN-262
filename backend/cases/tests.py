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
from cases.models import Case, FishImage


class CasesApiIntegrationTests(TestCase):
    def setUp(self):
        self.storage = TemporaryDirectory()
        self.addCleanup(self.storage.cleanup)
        settings_override = override_settings(
            STORAGE_ROOT=Path(self.storage.name),
            MEDIA_ROOT=Path(self.storage.name) / "media",
            AI_ANALYZE_URL="http://analysis.test/analyze",
            AI_TIMEOUT=1,
        )
        settings_override.enable()
        self.addCleanup(settings_override.disable)
        self.user = User.objects.create_user(
            username="doctor",
            email="doctor@example.test",
            password="test-password",
            role=UserRole.DOCTOR,
        )
        self.client = APIClient()
        self.client.force_authenticate(self.user)

    def _create_case(self, name="sample-001"):
        response = self.client.post(
            "/api/v1/cases/",
            {"name": name, "description": "Initial description", "test_type": "fish"},
            format="json",
        )
        self.assertEqual(response.status_code, 201, response.data)
        return response.data["id"]

    @staticmethod
    def _image_upload():
        buffer = BytesIO()
        Image.new("RGB", (20, 10), color="white").save(buffer, format="PNG")
        return SimpleUploadedFile("sample.png", buffer.getvalue(), content_type="image/png")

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

        # 2. List cases with both supported filters.
        response = self.client.get("/api/v1/cases/?status=pending&q=sample-001")
        self.assertEqual(response.status_code, 200)
        self.assertEqual([case["id"] for case in response.data], [case_id])

        # 3. Read case details.
        response = self.client.get(root)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["images"], [])

        # 4. Update metadata.
        response = self.client.patch(root, {"description": "Updated description"}, format="json")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["description"], "Updated description")

        # 5. Change status.
        response = self.client.patch(f"{root}status/", {"status": "analyzing"}, format="json")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["status"], "analyzing")

        # 6. Upload a Pillow-generated image.
        response = self.client.post(
            f"{root}images/", {"original_file": self._image_upload()}, format="multipart"
        )
        self.assertEqual(response.status_code, 201, response.data)
        image_id = response.data["id"]
        image_root = f"{root}images/{image_id}/"
        image_record = FishImage.objects.get(pk=image_id)
        stored_file = Path(image_record.original_file.path)
        self.assertTrue(stored_file.is_file())

        # 7. List images belonging to the case.
        response = self.client.get(f"{root}images/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual([image["id"] for image in response.data], [image_id])

        # 8. Read image metadata.
        response = self.client.get(image_root)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["width"], 20)
        self.assertEqual(response.data["height"], 10)

        # 9. Trigger analysis with a mocked FastAPI response.
        mock_urlopen.return_value = mock_response
        response = self.client.post(f"{image_root}analyze/", {}, format="json")
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data["status"], "analyzed")

        # 10. Read analysis status.
        response = self.client.get(f"{image_root}analysis-status/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["status"], "completed")
        self.assertEqual(response.data["image_status"], "analyzed")

        # 11. Read case analysis summary.
        response = self.client.get(f"{image_root}analysis-summary/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["total_cells"], 1)
        self.assertEqual(response.data["total_spots"], 1)
        self.assertEqual(response.data["spot_distribution"], {"green": 1})

        # 12. Read results and verify their JSON shape.
        response = self.client.get(f"{image_root}results/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(response.data["cells"]), 1)
        self.assertEqual(len(response.data["spots"]), 1)

        # 13. Export CSV with a UTF-8 BOM.
        response = self.client.get(f"/api/v1/cases/{case_id}/export-csv/")
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response["Content-Type"].startswith("text/csv"))
        self.assertTrue(response.content.startswith(codecs.BOM_UTF8))
        self.assertIn(b",False,1,0,", response.content)

        # 14. Delete the image.
        response = self.client.delete(image_root)
        self.assertEqual(response.status_code, 204)
        self.assertFalse(stored_file.exists())

        # 15. Delete the case.
        response = self.client.delete(root)
        self.assertEqual(response.status_code, 204)
        self.assertTrue(mock_urlopen.called)

    def test_locked_case_rejects_status_and_metadata_changes(self):
        case_id = self._create_case("locked-case")
        root = f"/api/v1/cases/{case_id}/"
        response = self.client.patch(f"{root}status/", {"status": "locked"}, format="json")
        self.assertEqual(response.status_code, 200)

        response = self.client.patch(f"{root}status/", {"status": "pending"}, format="json")
        self.assertEqual(response.status_code, 423)

        response = self.client.patch(root, {"description": "must not change"}, format="json")
        self.assertEqual(response.status_code, 423)

        response = self.client.delete(root)
        self.assertEqual(response.status_code, 423)
        self.assertTrue(Case.objects.filter(pk=case_id, is_locked=True).exists())

    def test_analysis_without_configured_service_returns_503(self):
        case_id = self._create_case("no-ai")
        upload = self.client.post(
            f"/api/v1/cases/{case_id}/images/",
            {"original_file": self._image_upload()},
            format="multipart",
        )
        self.assertEqual(upload.status_code, 201, upload.data)

        with override_settings(AI_ANALYZE_URL=""):
            response = self.client.post(
                f"/api/v1/cases/{case_id}/images/{upload.data['id']}/analyze/", {}, format="json"
            )
        self.assertEqual(response.status_code, 503)

    def test_duplicate_case_code_and_paginated_search(self):
        first_id = self._create_case("duplicate-check")
        duplicate = self.client.post(
            "/api/v1/cases/",
            {"case_code": "duplicate-check", "test_type": "HER2"},
            format="json",
        )
        self.assertEqual(duplicate.status_code, 422)
        self.assertIn("case_code", duplicate.data["errors"])

        self._create_case("another-case")
        response = self.client.get("/api/v1/cases/?q=duplicate&page=1&page_size=1")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["count"], 1)
        self.assertEqual(response.data["results"][0]["id"], first_id)

    def test_upload_rejects_bad_extension_invalid_image_and_oversized_file(self):
        case_id = self._create_case("upload-validation")

        wrong_extension = self.client.post(
            f"/api/v1/cases/{case_id}/images/",
            {"original_file": SimpleUploadedFile("sample.jpg", b"invalid")},
            format="multipart",
        )
        self.assertEqual(wrong_extension.status_code, 422)

        invalid_image = self.client.post(
            f"/api/v1/cases/{case_id}/images/",
            {"original_file": SimpleUploadedFile("sample.png", b"not an image")},
            format="multipart",
        )
        self.assertEqual(invalid_image.status_code, 422)

        with override_settings(FISH_IMAGE_MAX_SIZE=10):
            oversized = self.client.post(
                f"/api/v1/cases/{case_id}/images/",
                {"original_file": self._image_upload()},
                format="multipart",
            )
        self.assertEqual(oversized.status_code, 422)

    @patch("cases.services.analysis.urlopen", side_effect=URLError("service unavailable"))
    def test_analysis_service_failure_is_reported_and_saved(self, mock_urlopen):
        case_id = self._create_case("ai-failure")
        upload = self.client.post(
            f"/api/v1/cases/{case_id}/images/",
            {"original_file": self._image_upload()},
            format="multipart",
        )
        self.assertEqual(upload.status_code, 201)

        response = self.client.post(
            f"/api/v1/cases/{case_id}/images/{upload.data['id']}/analyze/", {}, format="json"
        )
        self.assertEqual(response.status_code, 502)
        self.assertTrue(mock_urlopen.called)
        self.assertEqual(FishImage.objects.get(pk=upload.data["id"]).status, FishImage.Status.FAILED)
