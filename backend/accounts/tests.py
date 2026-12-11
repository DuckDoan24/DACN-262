from django.test import TestCase
from rest_framework.test import APIClient

from accounts.models import User, UserRole
from cases.models import AuditLog


class AccountsApiTests(TestCase):
    def setUp(self):
        self.admin = User.objects.create_user("ad", "ad@x.test", "secret1", role=UserRole.ADMIN)
        self.ktv = User.objects.create_user("ktv", "ktv@x.test", "secret1", role=UserRole.TECHNICIAN)
        self.c = APIClient()

    def test_login_codes_and_audit(self):
        ok = self.c.post("/api/v1/auth/login", {"email": "ktv@x.test", "password": "secret1"}, format="json")
        self.assertEqual(ok.status_code, 200)
        self.assertIn("token", ok.data)
        self.assertEqual(ok.data["user"]["role"], "KTV")

        bad = self.c.post("/api/v1/auth/login", {"email": "ktv@x.test", "password": "nope"}, format="json")
        self.assertEqual(bad.status_code, 401)
        self.assertEqual(bad.data["code"], "AUTHENTICATION_FAILED")
        self.assertIn("không chính xác", bad.data["message"])
        unknown = self.c.post("/api/v1/auth/login", {"email": "no@x.test", "password": "nope"}, format="json")
        self.assertEqual(unknown.data["message"], bad.data["message"])  # không lộ email nào tồn tại

        self.assertEqual(self.c.post("/api/v1/auth/login", {"email": "ktv@x.test"}, format="json").status_code, 422)

        User.objects.filter(pk=self.ktv.pk).update(is_active=False)
        locked = self.c.post("/api/v1/auth/login", {"email": "ktv@x.test", "password": "secret1"}, format="json")
        self.assertEqual(locked.status_code, 403)

        actions = set(AuditLog.objects.values_list("action", flat=True))
        self.assertIn("auth.login", actions)
        self.assertTrue(any(a.startswith("auth.login_failed") for a in actions))

    def test_change_password_returns_422(self):
        self.c.force_authenticate(self.ktv)
        wrong = self.c.post("/api/v1/auth/change-password", {
            "current_password": "bad", "new_password": "abcdef1", "new_password_confirmation": "abcdef1"}, format="json")
        self.assertEqual(wrong.status_code, 422)
        mismatch = self.c.post("/api/v1/auth/change-password", {
            "current_password": "secret1", "new_password": "abcdef1", "new_password_confirmation": "x"}, format="json")
        self.assertEqual(mismatch.status_code, 422)
        ok = self.c.post("/api/v1/auth/change-password", {
            "current_password": "secret1", "new_password": "abcdef1", "new_password_confirmation": "abcdef1"}, format="json")
        self.assertEqual(ok.status_code, 200)
        self.assertTrue(AuditLog.objects.filter(action="auth.change_password").exists())

    def test_me_patch_cannot_escalate_role(self):
        self.c.force_authenticate(self.ktv)
        self.c.patch("/api/v1/auth/me", {"role": "AD", "is_active": True, "phone": "0901"}, format="json")
        self.ktv.refresh_from_db()
        self.assertEqual(self.ktv.role, "KTV")
        self.assertEqual(self.ktv.phone, "0901")

    def test_admin_users_status_pagination_and_rbac(self):
        self.c.force_authenticate(self.ktv)
        self.assertEqual(self.c.get("/api/v1/admin/users").status_code, 403)

        self.c.force_authenticate(self.admin)
        page = self.c.get("/api/v1/admin/users?per_page=1&page=2")
        self.assertEqual(page.status_code, 200)
        self.assertEqual(page.data["meta"], {"page": 2, "per_page": 1, "total": 2, "total_pages": 2})
        self.assertEqual(self.c.get("/api/v1/admin/users?per_page=abc").status_code, 422)

        created = self.c.post("/api/v1/admin/users", {
            "name": "Nguyen Van A", "email": "a@x.test", "password": "secret1", "role": "CG"}, format="json")
        self.assertEqual(created.status_code, 201)
        dup = self.c.post("/api/v1/admin/users", {
            "name": "B", "email": "A@x.test", "password": "secret1", "role": "CG"}, format="json")
        self.assertEqual(dup.status_code, 422)

        uid = self.ktv.id
        r = self.c.patch(f"/api/v1/admin/users/{uid}/status", {"is_active": "false"}, format="json")
        self.assertEqual(r.data["is_active"], False)  # chuỗi "false" không còn bị hiểu là True
        self.assertEqual(self.c.patch(f"/api/v1/admin/users/{uid}/status", {"is_active": "maybe"}, format="json").status_code, 422)
        self.assertEqual(self.c.patch(f"/api/v1/admin/users/{self.admin.id}/status", {"is_active": False}, format="json").status_code, 422)
        self.assertEqual(self.c.patch("/api/v1/admin/users/9999/status", {}, format="json").status_code, 404)

        # PUT không còn là đường vòng để tự khóa; không tự đổi role
        put = self.c.put(f"/api/v1/admin/users/{self.admin.id}", {
            "name": "Admin", "email": "ad@x.test", "role": "KTV", "is_active": False}, format="json")
        self.assertEqual(put.status_code, 422)
        self.admin.refresh_from_db()
        self.assertTrue(self.admin.is_active)

        logs = self.c.get("/api/v1/admin/audit-logs?action=user.")
        self.assertEqual(logs.status_code, 200)
        self.assertGreaterEqual(logs.data["meta"]["total"], 2)
        self.assertEqual(self.c.get("/api/v1/admin/audit-logs?from=not-a-date").status_code, 422)

    def test_admin_can_reset_password_via_edit(self):
        self.c.force_authenticate(self.admin)
        uid = self.ktv.id
        login = lambda pw: APIClient().post("/api/v1/auth/login", {"email": "ktv@x.test", "password": pw}, format="json")
        refresh = login("secret1").data["refresh"]
        base = {"name": "KTV", "email": "ktv@x.test", "role": "KTV"}

        # không gửi / gửi rỗng => giữ nguyên mật khẩu
        for extra in ({}, {"password": ""}):
            self.assertEqual(self.c.put(f"/api/v1/admin/users/{uid}", {**base, **extra}, format="json").status_code, 200)
        self.assertEqual(login("secret1").status_code, 200)

        # quá ngắn -> 422, mật khẩu không đổi
        short = self.c.put(f"/api/v1/admin/users/{uid}", {**base, "password": "123"}, format="json")
        self.assertEqual(short.status_code, 422)
        self.assertIn("password", short.data["errors"])
        self.assertEqual(login("secret1").status_code, 200)

        # đổi mật khẩu: PUT; phản hồi không lộ mật khẩu/hash
        r = self.c.put(f"/api/v1/admin/users/{uid}", {**base, "password": "newpass9"}, format="json")
        self.assertEqual(r.status_code, 200)
        self.assertNotIn("password", r.data)
        self.assertEqual(login("secret1").status_code, 401)
        self.assertEqual(login("newpass9").status_code, 200)
        # phiên cũ bị thu hồi
        self.assertEqual(APIClient().post("/api/v1/auth/refresh", {"refresh": refresh}, format="json").status_code, 401)

        # PATCH chỉ gửi password cũng được; audit ghi sự kiện nhưng không chứa mật khẩu
        self.assertEqual(self.c.patch(f"/api/v1/admin/users/{uid}", {"password": "another77"}, format="json").status_code, 200)
        self.assertEqual(login("another77").status_code, 200)
        actions = list(AuditLog.objects.values_list("action", flat=True))
        self.assertTrue(any("password_changed" in a for a in actions))
        self.assertFalse(any("newpass9" in a or "another77" in a for a in actions))

        # chỉ admin: KTV không đặt lại được mật khẩu người khác
        self.c.force_authenticate(self.ktv)
        self.assertEqual(self.c.patch(f"/api/v1/admin/users/{self.admin.id}", {"password": "hack1234"}, format="json").status_code, 403)

    def test_admin_changing_own_password_keeps_own_session(self):
        self.c.force_authenticate(self.admin)
        refresh = APIClient().post("/api/v1/auth/login", {"email": "ad@x.test", "password": "secret1"}, format="json").data["refresh"]
        r = self.c.patch(f"/api/v1/admin/users/{self.admin.id}", {"password": "adminnew1"}, format="json")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(APIClient().post("/api/v1/auth/refresh", {"refresh": refresh}, format="json").status_code, 200)
        self.assertEqual(APIClient().post("/api/v1/auth/login", {"email": "ad@x.test", "password": "adminnew1"}, format="json").status_code, 200)
