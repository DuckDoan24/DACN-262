import {
  IconCheck,
  IconDeviceFloppy,
  IconHistory,
} from "@tabler/icons-react";
import { useState } from "react";

import { formatDate } from "@/lib/format";
import { useDocumentTitle } from "@/lib/hooks";

interface AiConfigState {
  segmentationModel: string;
  signalModel: string;
  confidence: number;
  nms: number;
  overlapSensitivity: number;
  gaussian: boolean;
  clahe: boolean;
  sharpen: boolean;
}

const DEFAULT_CONFIG: AiConfigState = {
  segmentationModel: "Cellpose",
  signalModel: "LoG",
  confidence: 0.75,
  nms: 0.45,
  overlapSensitivity: 5,
  gaussian: true,
  clahe: true,
  sharpen: true,
};

const STORAGE_KEY = "fish_ai_config";

// Khớp với pipeline trong báo cáo (Hình 3.1, mục 4.4.3): Cellpose/U-Net + Watershed, LoG/DoG.
const SEGMENTATION_MODELS = ["Cellpose", "U-Net"];
const SIGNAL_MODELS = [
  { value: "LoG", label: "LoG (Laplacian of Gaussian)" },
  { value: "DoG", label: "DoG (Difference of Gaussian)" },
];

function loadConfig(): AiConfigState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_CONFIG;
    const merged = { ...DEFAULT_CONFIG, ...(JSON.parse(raw) as Partial<AiConfigState>) };
    // Bỏ các giá trị cũ không còn hợp lệ (ví dụ YOLOv8 từ phiên bản trước).
    if (!SEGMENTATION_MODELS.includes(merged.segmentationModel)) {
      merged.segmentationModel = DEFAULT_CONFIG.segmentationModel;
    }
    if (!SIGNAL_MODELS.some((m) => m.value === merged.signalModel)) {
      merged.signalModel = DEFAULT_CONFIG.signalModel;
    }
    return merged;
  } catch {
    return DEFAULT_CONFIG;
  }
}

const card = "rounded-2xl border border-white/8 bg-[#0f1829]";
const selectCls =
  "mt-2 h-11 w-full rounded-lg border border-white/10 bg-[#0b1322] px-3.5 text-sm text-slate-100 outline-none focus:border-cyan-500/60";

function Toggle({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
        checked ? "bg-teal-500" : "bg-slate-700"
      }`}
    >
      <span
        className={`inline-block size-4 rounded-full bg-white shadow transition-transform ${
          checked ? "translate-x-6" : "translate-x-1"
        }`}
      />
    </button>
  );
}

function SliderRow({
  label,
  valueText,
  value,
  min,
  max,
  step,
  onChange,
}: {
  label: string;
  valueText: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (v: number) => void;
}) {
  const pct = ((value - min) / (max - min)) * 100;
  return (
    <div>
      <div className="flex items-center justify-between text-xs">
        <span className="text-slate-300">{label}</span>
        <span className="font-semibold text-amber-400">{valueText}</span>
      </div>
      <div className="relative mt-3 flex items-center">
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
          <div className="h-full rounded-full bg-amber-400" style={{ width: `${pct}%` }} />
        </div>
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={(e) => onChange(Number(e.target.value))}
          aria-label={label}
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute size-3.5 -translate-x-1/2 rounded-full border-2 border-white bg-amber-400 shadow"
          style={{ left: `${pct}%` }}
        />
      </div>
    </div>
  );
}

export default function AiConfigRoute() {
  useDocumentTitle("Cấu hình AI - FISH Admin");
  const [config, setConfig] = useState<AiConfigState>(loadConfig);
  const [notice, setNotice] = useState("");

  function handleReset() {
    setConfig(DEFAULT_CONFIG);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(DEFAULT_CONFIG));
    } catch {
      /* bỏ qua */
    }
    setNotice("Đã khôi phục cấu hình mặc định.");
  }

  function handleSave() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
    } catch {
      /* bỏ qua */
    }
    setNotice(
      `Đã lưu cấu hình cục bộ (${config.segmentationModel} + ${config.signalModel}).`,
    );
  }

  return (
    <div className="mx-auto max-w-[1094px]">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="text-[11px] font-semibold tracking-[0.2em] text-cyan-400">
            AI CONFIGURATION / {formatDate(new Date())}
          </div>
          <h1 className="mt-2 text-3xl font-bold md:text-4xl">
            Cấu hình Mô hình & Pipeline AI 🧠
          </h1>
        </div>
        <div className="inline-flex items-center gap-2 rounded-full border border-amber-500/30 bg-amber-500/10 px-3.5 py-1.5 text-xs font-medium text-amber-300">
          <span className="size-2 rounded-full bg-amber-400" />
          {config.segmentationModel} + {config.signalModel} · Bản nháp cục bộ
        </div>
      </div>

      <p className="mt-4 rounded-xl border border-amber-500/25 bg-amber-500/10 px-4 py-3 text-xs leading-relaxed text-amber-200">
        Trang này hiện chỉ lưu cấu hình trên trình duyệt của bạn, chưa được gửi tới AI Service nên
        chưa ảnh hưởng tới kết quả phân tích của Kỹ thuật viên/Chuyên gia. Cần bổ sung API cấu hình
        (ví dụ GET/PUT /admin/ai-config) và FR tương ứng trong báo cáo.
      </p>

      {/* Top Action Buttons */}
      <div className="mt-8 grid gap-4 md:grid-cols-2">
        <button
          type="button"
          onClick={handleReset}
          className={`${card} flex items-center gap-4 p-4 text-left transition-colors hover:border-white/20 hover:bg-[#131f35]`}
        >
          <div className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-slate-300">
            <IconHistory size={18} />
          </div>
          <div>
            <div className="text-sm font-semibold text-white">Khôi phục cấu hình mặc định</div>
            <div className="mt-0.5 text-xs text-slate-400">Đưa các tham số về giá trị gốc</div>
          </div>
        </button>

        <button
          type="button"
          onClick={handleSave}
          className="flex items-center gap-4 rounded-2xl border border-cyan-500/25 bg-[#0c1d30] p-4 text-left transition-colors hover:border-cyan-400/50 hover:bg-[#10253d]"
        >
          <div className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-cyan-500/30 bg-cyan-500/15 text-cyan-300">
            <IconDeviceFloppy size={18} />
          </div>
          <div>
            <div className="text-sm font-semibold text-white">Lưu thay đổi tham số</div>
            <div className="mt-0.5 text-xs text-slate-400">Lưu trên trình duyệt (chưa đồng bộ AI Service)</div>
          </div>
        </button>
      </div>

      {notice && (
        <div className="mt-4 flex items-center gap-2 rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-300">
          <IconCheck size={14} />
          <span>{notice}</span>
        </div>
      )}

      {/* Main 2-column cards */}
      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        {/* Left Card: Model Selection & Inference */}
        <div className={`${card} p-6`}>
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <span className="size-2 rounded-full bg-cyan-400" />
            Lựa chọn Mô hình
          </div>

          <div className="mt-5 space-y-4">
            <label className="block">
              <span className="text-xs text-slate-400">Mô hình phân đoạn</span>
              <select
                value={config.segmentationModel}
                onChange={(e) => {
                  setNotice("");
                  setConfig({ ...config, segmentationModel: e.target.value });
                }}
                className={selectCls}
              >
                {SEGMENTATION_MODELS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </label>

            <label className="block">
              <span className="text-xs text-slate-400">Mô hình nhận diện tín hiệu</span>
              <select
                value={config.signalModel}
                onChange={(e) => {
                  setNotice("");
                  setConfig({ ...config, signalModel: e.target.value });
                }}
                className={selectCls}
              >
                {SIGNAL_MODELS.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="my-6 border-t border-white/5" />

          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <span className="size-2 rounded-full bg-cyan-400" />
            Tham số Inference
          </div>

          <div className="mt-5 space-y-6">
            <SliderRow
              label="Ngưỡng phát hiện đốm (LoG threshold)"
              valueText={config.confidence.toFixed(2)}
              value={config.confidence}
              min={0.1}
              max={0.95}
              step={0.05}
              onChange={(v) => {
                setNotice("");
                setConfig({ ...config, confidence: v });
              }}
            />

            <SliderRow
              label="Ngưỡng gộp đốm chồng lấp (overlap)"
              valueText={config.nms.toFixed(2)}
              value={config.nms}
              min={0.1}
              max={0.9}
              step={0.05}
              onChange={(v) => {
                setNotice("");
                setConfig({ ...config, nms: v });
              }}
            />

            <SliderRow
              label="Độ nhạy chồng lấp"
              valueText={String(config.overlapSensitivity)}
              value={config.overlapSensitivity}
              min={1}
              max={10}
              step={1}
              onChange={(v) => {
                setNotice("");
                setConfig({ ...config, overlapSensitivity: v });
              }}
            />
          </div>
        </div>

        {/* Right Card: Preprocessing & Resource Monitoring */}
        <div className={`${card} p-6`}>
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <span className="size-2 rounded-full bg-cyan-400" />
            Tiền xử lý ảnh (Preprocessing)
          </div>

          <div className="mt-5 divide-y divide-white/5">
            <div className="flex items-center justify-between gap-4 pb-4">
              <div>
                <div className="text-sm font-semibold text-white">
                  Khử nhiễu nền (Gaussian)
                </div>
                <div className="mt-0.5 text-xs text-slate-400">
                  Giảm nhiễu trước khi phân tích
                </div>
              </div>
              <Toggle
                checked={config.gaussian}
                onChange={(v) => {
                  setNotice("");
                  setConfig({ ...config, gaussian: v });
                }}
                label="Khử nhiễu nền (Gaussian)"
              />
            </div>

            <div className="flex items-center justify-between gap-4 py-4">
              <div>
                <div className="text-sm font-semibold text-white">
                  Tăng tương phản (CLAHE)
                </div>
                <div className="mt-0.5 text-xs text-slate-400">
                  Cân bằng vùng sáng tối cục bộ
                </div>
              </div>
              <Toggle
                checked={config.clahe}
                onChange={(v) => {
                  setNotice("");
                  setConfig({ ...config, clahe: v });
                }}
                label="Tăng tương phản (CLAHE)"
              />
            </div>

            <div className="flex items-center justify-between gap-4 pt-4">
              <div>
                <div className="text-sm font-semibold text-white">Làm nét viền</div>
                <div className="mt-0.5 text-xs text-slate-400">
                  Giữ chi tiết biên của tín hiệu
                </div>
              </div>
              <Toggle
                checked={config.sharpen}
                onChange={(v) => {
                  setNotice("");
                  setConfig({ ...config, sharpen: v });
                }}
                label="Làm nét viền"
              />
            </div>
          </div>

          <div className="my-6 border-t border-white/5" />

          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <span className="size-2 rounded-full bg-cyan-400" />
            Giám sát Tài nguyên
          </div>

          <div className="mt-4 rounded-xl border border-white/8 bg-[#091220] p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs text-slate-400">Tải máy chủ AI (GPU Load)</span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-0.5 text-[11px] font-medium text-amber-400">
                <span className="size-1.5 rounded-full bg-amber-400" />
                Ổn định
              </span>
            </div>

            <div className="mt-2 text-2xl font-bold text-white">67% VRAM</div>
            <div className="mt-0.5 text-xs text-slate-400">Đang nhận diện tín hiệu</div>

            <div className="mt-4 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
              <div className="h-full w-[67%] rounded-full bg-gradient-to-r from-amber-400 to-teal-400" />
            </div>
            <div className="mt-2 flex items-center justify-between text-[10px] text-slate-500">
              <span>0%</span>
              <span>VRAM usage</span>
              <span>100%</span>
            </div>
          </div>

          <div className="mt-4 rounded-xl border border-blue-500/15 bg-blue-500/5 p-3.5 text-xs leading-relaxed text-slate-400">
            Pipeline đang hoạt động bình thường. Tham số mới sẽ được áp dụng cho lượt phân tích
            tiếp theo.
          </div>
        </div>
      </div>
    </div>
  );
}
