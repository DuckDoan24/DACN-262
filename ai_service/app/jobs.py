"""Hàng đợi job đơn giản trong bộ nhớ (ThreadPoolExecutor). Job mất khi service khởi động lại."""
import threading
import time
import uuid
from concurrent.futures import Future, ThreadPoolExecutor
from typing import Callable, Dict, Optional


class JobStore:
    def __init__(self, workers: int, ttl: float, max_jobs: int):
        self._pool = ThreadPoolExecutor(max_workers=max(1, workers), thread_name_prefix="ai")
        self._ttl, self._max = ttl, max_jobs
        self._jobs: Dict[str, dict] = {}
        self._lock = threading.Lock()

    def _purge(self):
        now = time.time()
        for jid in [j for j, v in self._jobs.items() if v["finished"] and now - v["finished"] > self._ttl]:
            del self._jobs[jid]
        while len(self._jobs) > self._max:  # quá nhiều: bỏ job xong cũ nhất
            done = [(v["finished"], j) for j, v in self._jobs.items() if v["finished"]]
            if not done:
                break
            del self._jobs[min(done)[1]]

    def submit(self, fn: Callable[[], dict]) -> str:
        job_id = uuid.uuid4().hex
        with self._lock:
            self._purge()
            self._jobs[job_id] = {"status": "pending", "result": None, "error": None, "finished": None}

        def run():
            self._set(job_id, status="running")
            try:
                self._set(job_id, status="done", result=fn(), finished=time.time())
            except Exception as exc:  # noqa: BLE001
                self._set(job_id, status="failed", error=str(exc) or exc.__class__.__name__, finished=time.time())

        self._pool.submit(run)
        return job_id

    def run_sync(self, fn: Callable[[], dict], timeout: float) -> dict:
        """Chạy qua cùng pool để giới hạn đồng thời (tránh quá tải GPU/RAM)."""
        future: Future = self._pool.submit(fn)
        return future.result(timeout=timeout)

    def _set(self, job_id, **fields):
        with self._lock:
            if job_id in self._jobs:
                self._jobs[job_id].update(fields)

    def get(self, job_id: str) -> Optional[dict]:
        with self._lock:
            job = self._jobs.get(job_id)
            return dict(job) if job else None
