import { IconInfoCircle, IconUpload } from "@tabler/icons-react";
import { useRef, useState } from "react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { FishCase } from "@/lib/user-data";

interface UploadModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated?: (newCase: FishCase) => void;
}

export default function UploadModal({ open, onOpenChange, onCreated }: UploadModalProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState("sample_fish_01.tiff");
  const [patientName, setPatientName] = useState("");
  const [testType, setTestType] = useState<FishCase["testType"]>("HER2");
  const [progress, setProgress] = useState(68);
  const [isDragging, setIsDragging] = useState(false);

  function handleFile(file: File | undefined) {
    if (!file) return;
    setFileName(file.name);
    setProgress(100);
  }

  function handleSubmit() {
    const now = new Date();
    const id = String(Date.now());
    const pad = (n: number) => String(n).padStart(2, "0");
    const dateStr = `${pad(now.getDate())}/${pad(now.getMonth() + 1)}/${now.getFullYear()}`;
    const timeStr = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
    const num = String(Math.floor(100 + Math.random() * 899));

    const created: FishCase = {
      id,
      code: `FISH-26${pad(now.getMonth() + 1)}${pad(now.getDate())}-${num}`,
      patientName: patientName.trim() || "Bệnh nhân mới",
      patientCode: `BN-${Math.floor(1030 + Math.random() * 900)}`,
      gender: "Nữ",
      age: 42,
      testType,
      confidence: 95.4,
      status: "analyzing",
      uploadedAt: `${dateStr} · ${timeStr}`,
      assignedDate: dateStr,
      progress: 65,
      notes: "",
      conclusion: "Đang chờ kết quả phân tích",
      totalScannedCells: 32,
      cells: [
        { id: 1, label: "Cell 01", green: 2, red: 2, cx: 195, cy: 175, rx: 68, ry: 62 },
        {
          id: 2,
          label: "Cell 02",
          green: 1,
          red: 2,
          statusNote: "Cảnh báo bất thường",
          cx: 385,
          cy: 225,
          rx: 64,
          ry: 68,
        },
        { id: 3, label: "Cell 03", green: 2, red: 2, cx: 262, cy: 365, rx: 66, ry: 58 },
        {
          id: 4,
          label: "Cell 04",
          green: 2,
          red: 1,
          statusNote: "Cần kiểm tra lại",
          cx: 360,
          cy: 350,
          rx: 54,
          ry: 50,
        },
      ],
      images: [{ id: `img-${id}`, filename: fileName, size: "22MB" }],
      timeline: [
        { time: timeStr, text: "Hồ sơ được tạo" },
        { time: timeStr, text: `Đã tải lên ${fileName} và đưa vào Pipeline AI` },
      ],
    };

    onCreated?.(created);
    setPatientName("");
    setProgress(68);
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        overlayClassName="bg-[#020617]/80 backdrop-blur-[8px]"
        className="max-w-[540px] gap-0 rounded-2xl border border-white/10 bg-[#0d1524] p-0 text-slate-100 shadow-[0_25px_70px_rgba(0,0,0,0.65)]"
      >
        <DialogHeader className="space-y-1.5 border-b border-white/8 px-6 py-5 text-left">
          <DialogTitle className="text-lg font-bold text-white">Tải ảnh FISH lên</DialogTitle>
          <DialogDescription className="text-xs text-slate-400">
            Thêm ảnh huỳnh quang độ phân giải cao để bắt đầu phân tích.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 px-6 py-5">
          {/* Optional metadata row */}
          <div className="grid gap-3 sm:grid-cols-[1fr_140px]">
            <input
              value={patientName}
              onChange={(e) => setPatientName(e.target.value)}
              placeholder="Tên bệnh nhân (vd: Nguyễn Văn B)"
              className="h-10 rounded-lg border border-white/10 bg-[#08101d] px-3 text-xs text-slate-100 outline-none placeholder:text-slate-500 focus:border-cyan-500/60"
            />
            <select
              value={testType}
              onChange={(e) => setTestType(e.target.value as FishCase["testType"])}
              aria-label="Loại xét nghiệm"
              className="h-10 rounded-lg border border-white/10 bg-[#08101d] px-3 text-xs text-slate-100 outline-none focus:border-cyan-500/60"
            >
              <option value="HER2">HER2</option>
              <option value="ALK">ALK</option>
              <option value="BCR-ABL1">BCR-ABL1</option>
              <option value="ROS1">ROS1</option>
            </select>
          </div>

          {/* Drop zone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              handleFile(e.dataTransfer.files?.[0]);
            }}
            onClick={() => inputRef.current?.click()}
            className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed px-6 py-10 text-center transition-colors ${
              isDragging
                ? "border-cyan-400 bg-cyan-500/10"
                : "border-white/15 bg-[#121c2e]/70 hover:border-cyan-500/40"
            }`}
          >
            <input
              ref={inputRef}
              type="file"
              accept=".png,.jpg,.jpeg,.tif,.tiff"
              className="hidden"
              onChange={(e) => handleFile(e.target.files?.[0])}
            />
            <div className="flex size-11 items-center justify-center rounded-full bg-white/8 text-slate-300">
              <IconUpload size={18} />
            </div>
            <div className="mt-4 text-sm font-semibold text-white">Kéo thả ảnh vào đây</div>
            <div className="mt-1 text-xs text-slate-400">
              hoặc <span className="font-medium text-cyan-400">chọn file từ máy tính</span>
            </div>
            <div className="mt-2 text-[11px] text-slate-500">
              PNG, TIFF hoặc JPG · tối đa 2 GB
            </div>
          </div>

          {/* Status & Progress */}
          <div className="rounded-xl border border-white/8 bg-[#0b1322] p-4">
            <div className="flex items-center justify-between text-xs">
              <span className="truncate font-semibold text-white">
                {fileName ? `Ảnh mẫu đang sẵn sàng (${fileName})` : "Ảnh mẫu đang sẵn sàng"}
              </span>
              <span className="font-semibold text-cyan-400">{progress}%</span>
            </div>
            <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
              <div
                className="h-full rounded-full bg-cyan-400 transition-all"
                style={{ width: `${progress}%` }}
              />
            </div>
            <div className="mt-2.5 flex items-center gap-1.5 text-[11px] text-slate-500">
              <IconInfoCircle size={13} />
              <span>Tiến trình được mô phỏng cho bản xem trước giao diện.</span>
            </div>
          </div>

          {/* Actions */}
          <div className="flex items-center justify-between pt-2">
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              className="px-3 py-2 text-xs font-semibold text-slate-400 hover:text-white"
            >
              Hủy
            </button>
            <button
              type="button"
              onClick={handleSubmit}
              className="rounded-lg bg-[#67e8f9] px-5 py-2.5 text-xs font-semibold text-slate-950 shadow-[0_0_20px_rgba(103,232,249,0.28)] hover:bg-cyan-300"
            >
              Bắt đầu xử lý
            </button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
