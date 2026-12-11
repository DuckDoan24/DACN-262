import time

import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app
from tests.synth import make_fish, save_tiff


@pytest.fixture
def env(tmp_path):
    chans, nuclei, truth = make_fish()
    up = tmp_path / "uploads"
    up.mkdir()
    save_tiff(up / "a.tiff", chans)
    (up / "bad.tiff").write_bytes(b"not a tiff")
    (up / "x.txt").write_text("hi")
    client = TestClient(create_app(Settings(storage_root=tmp_path)))
    return client, tmp_path


def test_health(env):
    client, root = env
    body = client.get("/ai/v1/health").json()
    assert body["status"] == "ok" and body["storage_readable"] and body["storage_writable"]


def test_sync_analyze_matches_backend_contract(env):
    client, root = env
    r = client.post("/ai/v1/analyze", json={"image_id": 5, "case_id": 1, "image_path": str(root / "uploads/a.tiff"), "async": False})
    assert r.status_code == 200, r.text
    body = r.json()
    assert set(body) == {"cells", "spots", "summary"}
    cell = body["cells"][0]
    assert cell["position"]["type"] == "polygon" and len(cell["position"]["points"]) >= 3
    assert {"is_excluded", "classification"} <= set(cell)
    assert body["spots"][0]["color"] in ("red", "green")
    assert (root / "previews/5/composite.png").is_file()


def test_relative_path_and_default_sync(env):
    client, _ = env
    r = client.post("/ai/v1/analyze", json={"image_id": 1, "image_path": "uploads/a.tiff"})
    assert r.status_code == 200


def test_async_job_flow(env):
    client, root = env
    r = client.post("/ai/v1/analyze", json={"image_id": 2, "image_path": str(root / "uploads/a.tiff"), "async": True})
    assert r.status_code == 202
    job_id = r.json()["job_id"]
    for _ in range(100):
        job = client.get(f"/ai/v1/jobs/{job_id}").json()
        if job["status"] in ("done", "failed"):
            break
        time.sleep(0.1)
    assert job["status"] == "done" and job["result"]["cells"]
    assert client.get("/ai/v1/jobs/unknown").status_code == 404


def test_async_failed_job_reports_error(env):
    client, root = env
    r = client.post("/ai/v1/analyze", json={"image_id": 3, "image_path": str(root / "uploads/bad.tiff"), "async": True})
    job_id = r.json()["job_id"]
    for _ in range(50):
        job = client.get(f"/ai/v1/jobs/{job_id}").json()
        if job["status"] in ("done", "failed"):
            break
        time.sleep(0.1)
    assert job["status"] == "failed" and job["error"]


def test_errors(env):
    client, root = env
    assert client.post("/ai/v1/analyze", json={"image_id": 1, "image_path": "/etc/passwd"}).status_code == 400
    assert client.post("/ai/v1/analyze", json={"image_id": 1, "image_path": "../../etc/passwd"}).status_code == 400
    assert client.post("/ai/v1/analyze", json={"image_id": 1, "image_path": "uploads/missing.tiff"}).status_code == 404
    assert client.post("/ai/v1/analyze", json={"image_id": 1, "image_path": "uploads/bad.tiff"}).status_code == 422
    assert client.post("/ai/v1/analyze", json={"image_id": 1, "image_path": "uploads/x.txt"}).status_code == 422
    r = client.post("/ai/v1/analyze", json={"image_path": "uploads/a.tiff"})
    assert r.status_code == 422 and r.json()["code"] == "VALIDATION_ERROR"
