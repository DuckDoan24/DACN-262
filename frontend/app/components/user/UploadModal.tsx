import { IconUpload } from "@tabler/icons-react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { casesApi, errorMessage, type CaseItem } from "@/lib/api";

interface UploadModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated?: (newCase: CaseItem) => void;
}

export default function UploadModal({ open, onOpenChange, onCreated }: UploadModalProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const queryClient = useQueryClient();

  const [caseCode, setCaseCode] = useState("");
  const [description, setDescription] = useState("");
  const [testType, setTestType] = useState("HER2");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [error, setError] = useState("");

  const createMutation = useMutation({
    mutationFn: async () => {
      const code =
        caseCode.trim() || `FISH-${new Date().toISOString().slice(2, 10).replace(/-/g, "")}-${Math.floor(100 + Math.random() * 899)}`;
      const created = await casesApi.createCase({
        case_code: code,
        name: code,
        test_type: testType,
        description: description.trim() || undefined,
      });
      if (selectedFile) {
        await casesApi.uploadImage(created.id, selectedFile);
      }
      return casesApi.getCase(created.id);
    },
    onSuccess: (createdCase) => {
      void queryClient.invalidateQueries({ queryKey: ["cases"] });
      setCaseCode("");
      setDescription("");
      setSelectedFile(null);
      setError("");
      onOpenChange(false);
      onCreated?.(createdCase);
    },
    onError: (err) => setError(errorMessage(err)),
  });

  function handleFile(file: File | undefined) {
    if (!file) return;
    setSelectedFile(file);
    setError("");
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        overlayClassName="bg-[#020617]/80 backdrop-blur-[8px]"
        className="max-w-[540px] gap-0 rounded-2xl border border-white/10 bg-[#0d1524] p-0 text-slate-100 shadow-[0_25px_70px_rgba(0,0,0,0.65)]"
      >
        <DialogHeader className="space-y-1.5 border-b border-white/8 px-6 py-5 text-left">
          <DialogTitle className="text-lg font-bold text-white">Tạo hồ sơ & Tải ảnh FISH</DialogTitle>
          <DialogDescription className="text-xs text-slate-400">
            Tạo ca xét nghiệm mới trên hệ thống và tải ảnh huỳnh quang (PNG, TIFF).
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 px-6 py-5">
          <div className="grid gap-3 sm:grid-cols-[1fr_140px]">
            <input
              value={caseCode}
              onChange={(e) => setCaseCode(e.target.value)}
              placeholder="Mã hồ sơ (để trống tự sinh)"
              className="h-10 rounded-lg border border-white/10 bg-[#08101d] px-3 text-xs text-slate-100 outline-none placeholder:text-slate-500 focus:border-cyan-500/60"
            />
            <select
              value={testType}
              onChange={(e) => setTestType(e.target.value)}
              aria-label="Loại xét nghiệm"
              className="h-10 rounded-lg border border-white/10 bg-[#08101d] px-3 text-xs text-slate-100 outline-none focus:border-cyan-500/60"
            >
              <option value="HER2">HER2</option>
              <option value="ALK">ALK</option>
              <option value="BCR-ABL1">BCR-ABL1</option>
              <option value="ROS1">ROS1</option>
            </select>
          </div>

          <input
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Tên bệnh nhân / Mô tả lâm sàng..."
            className="h-10 w-full rounded-lg border border-white/10 bg-[#08101d] px-3 text-xs text-slate-100 outline-none placeholder:text-slate-500 focus:border-cyan-500/60"
          />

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
            className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed px-6 py-8 text-center transition-colors ${
              isDragging
                ? "border-cyan-400 bg-cyan-500/10"
                : "border-white/15 bg-[#121c2e]/70 hover:border-cyan-500/40"
            }`}
          >
            <input
              ref={inputRef}
              type="file"
              accept=".png,.tif,.tiff"
              className="hidden"
              onChange={(e) => handleFile(e.target.files?.[0])}
            />
            <div className="flex size-10 items-center justify-center rounded-full bg-white/8 text-slate-300">
              <IconUpload size={18} />
            </div>
            <div className="mt-3 text-sm font-semibold text-white">
              {selectedFile ? selectedFile.name : "Kéo thả ảnh vào đây"}
            </div>
            <div className="mt-1 text-xs text-slate-400">
              {selectedFile
                ? `${(selectedFile.size / (1024 * 1024)).toFixed(2)} MB`
                : "hoặc bấm để chọn file (PNG, TIFF)"}
            </div>
          </div>

          {error && (
            <p role="alert" className="text-xs text-rose-400">
              {error}
            </p>
          )}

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
              disabled={createMutation.isPending}
              onClick={() => createMutation.mutate()}
              className="rounded-lg bg-[#67e8f9] px-5 py-2.5 text-xs font-semibold text-slate-950 shadow-[0_0_20px_rgba(103,232,249,0.28)] hover:bg-cyan-300 disabled:opacity-60"
            >
              {createMutation.isPending ? "Đang tạo hồ sơ..." : "Tạo & Lưu hồ sơ"}
            </button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
