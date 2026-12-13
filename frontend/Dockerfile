# ---- Giai đoạn 1: build bản tĩnh bằng Vite ----
FROM node:22-alpine AS build
WORKDIR /app

COPY package.json package-lock.json* ./
RUN if [ -f package-lock.json ]; then npm ci; else npm install; fi

COPY . .
# API gọi cùng origin (/api/v1) qua nginx nên không đặt VITE_API_BASE_URL.
# CLIENT_AUTO_ANALYZE=0: backend đã tự phân tích khi nhận ảnh (AUTO_ANALYZE_ON_UPLOAD=1), frontend không gọi lại.
ARG VITE_CLIENT_AUTO_ANALYZE=0
ENV VITE_CLIENT_AUTO_ANALYZE=$VITE_CLIENT_AUTO_ANALYZE
RUN npm run build

# ---- Giai đoạn 2: nginx phục vụ bản tĩnh + chuyển tiếp API ----
FROM nginx:1.27-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD wget -qO- http://127.0.0.1/healthz || exit 1
