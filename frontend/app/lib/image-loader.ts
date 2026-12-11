/**
 * Tải ảnh nền cho Canvas (Workspace).
 *
 * Vì sao không dùng thẳng <img src={original_file}>:
 *  1. Trình duyệt (Chrome, Firefox, Edge) KHÔNG hiển thị được TIFF — mà ảnh FISH thường là .tif/.tiff.
 *  2. Ảnh nằm trên máy chủ Django (khác origin với frontend) và có thể cần JWT: thẻ <img> không gửi
 *     header Authorization, còn crossOrigin="anonymous" sẽ làm ảnh lỗi nếu server không trả CORS.
 *
 * Cách làm: tải ảnh bằng fetch có kèm token → được Blob cùng origin → nếu là TIFF thì giải mã bằng
 * UTIF (kể cả TIFF 16-bit, nhiều trang/kênh) và vẽ ra <canvas>; Konva nhận canvas làm ảnh nguồn.
 */

import { getAccessToken } from "@/lib/api";

export interface ChannelMask {
  dapi: boolean;
  fitc: boolean;
  tritc: boolean;
}

export type BackgroundResult =
  | { kind: "ok"; source: HTMLImageElement | HTMLCanvasElement; revoke: () => void }
  | { kind: "error"; reason: string };

const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? "/api/v1").replace(/\/$/, "");

/** Đường dẫn media tương đối ("/media/...") phải trỏ về máy chủ API chứ không phải dev server của Vite. */
export function resolveMediaUrl(url: string): string {
  if (/^(https?:|blob:|data:)/i.test(url)) return url;
  if (/^https?:/i.test(API_BASE)) return new URL(url, API_BASE).toString();
  return url;
}

async function fetchBlob(url: string): Promise<Blob> {
  const headers: Record<string, string> = {};
  const token = getAccessToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  let res: Response;
  try {
    res = await fetch(resolveMediaUrl(url), { headers });
  } catch {
    throw new Error(
      "Không kết nối được tới máy chủ ảnh (sai địa chỉ media hoặc máy chủ chưa bật CORS cho frontend).",
    );
  }
  if (!res.ok) throw new Error(`Máy chủ trả lỗi ${res.status} khi tải ảnh (${url}).`);
  return res.blob();
}

function isTiff(blob: Blob, buf: ArrayBuffer): boolean {
  if (/tiff/i.test(blob.type)) return true;
  const b = new Uint8Array(buf, 0, Math.min(4, buf.byteLength));
  // "II*\0" (little-endian) hoặc "MM\0*" (big-endian)
  return (
    (b[0] === 0x49 && b[1] === 0x49 && b[2] === 0x2a && b[3] === 0x00) ||
    (b[0] === 0x4d && b[1] === 0x4d && b[2] === 0x00 && b[3] === 0x2a)
  );
}

/** Kéo giãn tương phản theo phân vị 0.5%–99.5% — ảnh huỳnh quang thô thường rất tối. */
function stretch(values: Float32Array): Uint8ClampedArray {
  const sorted = Float32Array.from(values).sort();
  const lo = sorted[Math.floor(sorted.length * 0.005)] ?? 0;
  const hi = sorted[Math.floor(sorted.length * 0.995)] ?? 255;
  const range = hi - lo || 1;
  const out = new Uint8ClampedArray(values.length);
  for (let i = 0; i < values.length; i++) out[i] = ((values[i] - lo) / range) * 255;
  return out;
}

type Rgb = [number, number, number];

const COLOR = {
  dapi: [0.35, 0.55, 1] as Rgb,
  fitc: [0.1, 1, 0.3] as Rgb,
  tritc: [1, 0.2, 0.25] as Rgb,
  gray: [1, 1, 1] as Rgb,
};

type UtifIfd = import("utif2").IFD;

function tag(ifd: UtifIfd, name: string): number | undefined {
  const v = ifd[name];
  return Array.isArray(v) ? Number(v[0]) : undefined;
}

/**
 * Đọc từng mẫu (sample) của một trang TIFF ở độ sâu gốc (8/16-bit), không cắt xuống 8-bit.
 * UTIF đã chuẩn hoá dữ liệu 16-bit về little-endian sau decodeImage.
 */
function readSamples(ifd: UtifIfd, buf: ArrayBuffer): Float32Array[] | null {
  const bps = tag(ifd, "t258") ?? 8;
  const spp = tag(ifd, "t277") ?? 1;
  const planar = tag(ifd, "t284") ?? 1;
  if (bps !== 8 && bps !== 16) return null;
  const bytes = bps / 8;
  const n = ifd.width * ifd.height;
  let d = ifd.data;

  // UTIF chỉ giải mã mặt phẳng đầu khi các kênh lưu tách riêng (PlanarConfiguration = 2).
  // Với TIFF không nén (kiểu tifffile/ImageJ xuất), tự ghép các strip từ tệp gốc.
  const compression = tag(ifd, "t259") ?? 1;
  const offsets = ifd["t273"];
  const counts = ifd["t279"];
  if (planar === 2 && spp > 1 && compression === 1 && Array.isArray(offsets) && Array.isArray(counts)) {
    const raw = new Uint8Array(n * spp * bytes);
    const src = new Uint8Array(buf);
    let pos = 0;
    for (let k = 0; k < offsets.length && pos < raw.length; k++) {
      const off = Number(offsets[k]);
      const len = Math.min(Number(counts[k]), raw.length - pos);
      raw.set(src.subarray(off, off + len), pos);
      pos += len;
    }
    if (bytes === 2 && (ifd as unknown as { isLE?: boolean }).isLE === false) {
      for (let i = 0; i < raw.length; i += 2) [raw[i], raw[i + 1]] = [raw[i + 1], raw[i]];
    }
    d = raw;
  }
  if (d.length < n * spp * bytes) return null;

  const out: Float32Array[] = [];
  for (let s = 0; s < spp; s++) {
    const ch = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const o = (planar === 2 ? s * n + i : i * spp + s) * bytes;
      ch[i] = bytes === 2 ? d[o] | (d[o + 1] << 8) : d[o];
    }
    out.push(ch);
  }
  return out;
}

async function decodeTiff(buf: ArrayBuffer, mask: ChannelMask): Promise<HTMLCanvasElement> {
  // utif2 là gói CommonJS: tuỳ bundler, API nằm ở default hoặc ngay trên namespace.
  const mod = (await import("utif2")) as typeof import("utif2") & { default?: typeof import("utif2") };
  const UTIF = mod.default ?? mod;
  const ifds = UTIF.decode(buf);
  if (ifds.length === 0) throw new Error("Tệp TIFF không có dữ liệu ảnh.");

  const first = ifds[0];
  UTIF.decodeImage(buf, first);
  const { width, height } = first;
  const n = width * height;

  // Gom các lớp cần trộn: { dữ liệu, màu giả, có bật không }
  const layers: { data: Float32Array; color: Rgb; on: boolean }[] = [];
  const firstSamples = readSamples(first, buf);

  if (firstSamples && firstSamples.length >= 3) {
    // Một trang nhiều mẫu (RGB): R = TRITC, G = FITC, B = DAPI.
    layers.push({ data: firstSamples[2], color: COLOR.dapi, on: mask.dapi });
    layers.push({ data: firstSamples[1], color: COLOR.fitc, on: mask.fitc });
    layers.push({ data: firstSamples[0], color: COLOR.tritc, on: mask.tritc });
  } else if (firstSamples) {
    // Các trang cùng kích thước được coi là các kênh: trang 1 = DAPI, 2 = FITC, 3 = TRITC.
    const pages = [firstSamples[0]];
    for (const ifd of ifds.slice(1, 3)) {
      UTIF.decodeImage(buf, ifd);
      const smp = ifd.width === width && ifd.height === height ? readSamples(ifd, buf) : null;
      if (smp) pages.push(smp[0]);
    }
    if (pages.length === 1) {
      layers.push({ data: pages[0], color: COLOR.gray, on: true });
    } else {
      const keys = ["dapi", "fitc", "tritc"] as const;
      pages.forEach((data, p) => layers.push({ data, color: COLOR[keys[p]], on: mask[keys[p]] }));
    }
  } else {
    // Định dạng lạ (32-bit float, bảng màu…): để UTIF tự chuyển về RGBA 8-bit.
    const rgba = UTIF.toRGBA8(first);
    const chans: Float32Array[] = [0, 1, 2].map((c) => {
      const ch = new Float32Array(n);
      for (let i = 0; i < n; i++) ch[i] = rgba[i * 4 + c];
      return ch;
    });
    layers.push({ data: chans[2], color: COLOR.dapi, on: mask.dapi });
    layers.push({ data: chans[1], color: COLOR.fitc, on: mask.fitc });
    layers.push({ data: chans[0], color: COLOR.tritc, on: mask.tritc });
  }

  const out = new Uint8ClampedArray(n * 4);
  for (const layer of layers) {
    if (!layer.on) continue;
    const s = stretch(layer.data);
    const [r, g, b] = layer.color;
    for (let i = 0; i < n; i++) {
      out[i * 4] += s[i] * r;
      out[i * 4 + 1] += s[i] * g;
      out[i * 4 + 2] += s[i] * b;
    }
  }
  for (let i = 0; i < n; i++) out[i * 4 + 3] = 255;

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  canvas.getContext("2d")!.putImageData(new ImageData(out, width, height), 0, 0);
  return canvas;
}

function loadImageElement(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new window.Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Trình duyệt không giải mã được tệp ảnh này."));
    img.src = url;
  });
}

/** Chuyển một Blob (PNG/JPEG/TIFF) thành nguồn ảnh cho Konva. */
export async function blobToSource(blob: Blob, mask: ChannelMask): Promise<BackgroundResult> {
  const buf = await blob.arrayBuffer();
  if (isTiff(blob, buf)) {
    try {
      const canvas = await decodeTiff(buf, mask);
      return { kind: "ok", source: canvas, revoke: () => {} };
    } catch (err) {
      return {
        kind: "error",
        reason: `Không giải mã được TIFF: ${err instanceof Error ? err.message : String(err)}`,
      };
    }
  }
  const url = URL.createObjectURL(blob);
  try {
    const img = await loadImageElement(url);
    return { kind: "ok", source: img, revoke: () => URL.revokeObjectURL(url) };
  } catch (err) {
    URL.revokeObjectURL(url);
    return { kind: "error", reason: err instanceof Error ? err.message : String(err) };
  }
}

/** Tải ảnh gốc (original_file) có kèm token, không phụ thuộc CORS của thẻ <img>. */
export async function loadOriginalImage(url: string, mask: ChannelMask): Promise<BackgroundResult> {
  try {
    return await blobToSource(await fetchBlob(url), mask);
  } catch (err) {
    return { kind: "error", reason: err instanceof Error ? err.message : String(err) };
  }
}
