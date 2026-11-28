# FISH Admin UI

Giao diện quản trị (Vite + React 19 + React Router + Tailwind 4) nối với API Django `accounts`.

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
    login.tsx                       POST /auth/login
    _app.users.tsx                  GET/POST /admin/users, PATCH /admin/users/{id}/status
    _app.logs.tsx                   GET /admin/audit-logs
    _app.monitoring.tsx             placeholder
    _app.ai-config.tsx              placeholder
```

Các file `_app.*.tsx` giữ nguyên tên và vị trí so với bản gốc để dễ đối chiếu/thay thế.
