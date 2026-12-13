"""Healthcheck: tiến trình web có trả lời HTTP không (401 cũng tính là sống, vì /auth/me cần đăng nhập)."""
import sys
import urllib.error
import urllib.request

try:
    urllib.request.urlopen("http://127.0.0.1:8000/api/v1/auth/me", timeout=4)
except urllib.error.HTTPError:
    pass
except Exception:
    sys.exit(1)
