import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import path from "node:path";
import { defineConfig } from "vite";

// Dev: `npm run dev` → http://localhost:5173, /api được chuyển tới backend (mặc định http://localhost:8000).
// Production (Docker): nginx phục vụ bản build và chuyển tiếp /api tới backend, xem nginx.conf.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": path.resolve(__dirname, "src") } },
  server: {
    proxy: {
      "/api": process.env.VITE_DEV_BACKEND ?? "http://localhost:8000",
    },
  },
});
