import os, shutil, tempfile, time
from pathlib import Path
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase, override_settings
from rest_framework.test import APIClient
from accounts.models import User, UserRole
from cases.models import Cell
from cases.services.storage import preview_path

@override_settings(AI_ANALYZE_URL=os.environ["AI_E2E_URL"], ANALYSIS_RUN_INLINE=True, AI_TIMEOUT=120, AUTO_ANALYZE_ON_UPLOAD=True)
class T(TestCase):
    def test_it(self):
        tech = User.objects.create_user("t","t@x.t","p",role=UserRole.TECHNICIAN); c = APIClient(); c.force_authenticate(tech)
        cid = c.post("/api/v1/cases", {"name":"zs","test_type":"x","sample_date":"2026-01-01"}, format="json").data["id"]
        data = Path("/mnt/user-data/uploads/dapi_001.tif").read_bytes()
        t = time.time()
        r = c.post(f"/api/v1/cases/{cid}/images", {"file": SimpleUploadedFile("dapi_001.tif", data)}, format="multipart")
        print("UPLOAD", r.status_code, "size MB", len(data)//2**20, "took", round(time.time()-t,2), "s", {k: r.data.get(k) for k in ("id","width","height","status")} if r.status_code==201 else r.data)
        iid = r.data["id"]
        print("cells", Cell.objects.filter(image_id=iid).count(), "excluded", Cell.objects.filter(image_id=iid, is_excluded=True).count())
        print("case status:", c.get(f"/api/v1/cases/{cid}").data["status"])
        print("channels:", c.get(f"/api/v1/images/{iid}/canvas").data["channels"])
        shutil.copy(preview_path(iid, "dapi"), "/tmp/user_preview_dapi.png")
