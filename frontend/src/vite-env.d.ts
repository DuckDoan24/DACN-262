/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Mặc định "/api/v1" (cùng origin, qua nginx). Chỉ đặt khi API ở tên miền khác. */
  readonly VITE_API_BASE_URL?: string;
  /** "0" = frontend không gọi /analyze sau khi tải ảnh (backend đã tự phân tích). */
  readonly VITE_CLIENT_AUTO_ANALYZE?: string;
}
interface ImportMeta {
  readonly env: ImportMetaEnv;
}
