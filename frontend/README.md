# FISH Diagnostic Web UI

Giao diện web (Vite + React 19 + React Router + Tailwind 4) nối với API Django `accounts` & `cases`.

## Chạy

```bash
cp .env.example .env     # chỉnh nếu cần
npm install
npm run dev              # http://localhost:5173
npm run build            # typecheck + build ra dist/
```

Khi chạy dev, Vite proxy `/api` → `VITE_PROXY_TARGET` (mặc định `http://localhost:8000`), nên không cần cấu hình CORS.
Khi deploy khác domain với backend, đặt `VITE_API_BASE_URL` là URL đầy đủ và bật CORS ở backend.

API gốc mặc định: `/api/v1` (`/api/v1/auth/*`, `/api/v1/admin/*`).

## Cấu trúc

```
app/
  main.tsx, router.tsx              khởi chạy + khai báo route
  global.css
  lib/api.ts                        client API: JWT, tự refresh token, mọi endpoint
  lib/format.ts, hooks.ts, utils.ts
  components/admin/AdminShell.tsx   layout, guard đăng nhập, đăng xuất, Pagination
  components/ui/dialog.tsx
  routes/
    landing.tsx                     Trang giới thiệu (/)
    login.tsx                       POST /auth/login
    admin/
      monitoring.tsx                Giám sát hệ thống
      users.tsx                     GET/POST /admin/users, PATCH /admin/users/{id}/status
      ai-config.tsx                 Cấu hình mô hình & pipeline AI
      logs.tsx                      GET /admin/audit-logs
```
