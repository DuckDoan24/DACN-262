import { IconUpload, IconX } from "@tabler/icons-react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  casesApi,
  errorMessage,
  TEST_TYPES,
  UPLOAD_ACCEPT,
  UPLOAD_MAX_MB,
  validateUploadFile,
  type CaseItem,
} from "@/lib/api";

interface UploadModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated?: (newCase: CaseItem) => void;
  /**
   * Có caseId: chỉ tải thêm ảnh vào ca đã tồn tại (FR-09, nút "Tải ảnh" trong hồ sơ).
   * Không có: khởi tạo hồ sơ ca mới (FR-07) rồi tải ảnh (FR-09).
   */
  caseId?: number;
}

const fieldCls =
  "h-10 w-full rounded-lg border border-white/10 bg-[#08101d] px-3 text-xs text-slate-100 outline-none placeholder:text-slate-500 focus:border-cyan-500/60";

function today(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export default function UploadModal({ open, onOpenChange, onCreated, caseId }: UploadModalProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const queryClient = useQueryClient();
  const addMode = caseId !== undefined;

  const [sampleCode, setSampleCode] = useState("");
  const [description, setDescription] = useState("");
  const [testType, setTestType] = useState<string>(TEST_TYPES[0]);
  const [sampleDate, setSampleDate] = useState(today);
  const [files, setFiles] = useState<File[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [error, setError] = useState("");
  /**
   * Ca đã được tạo nhưng tải ảnh thất bại: lần bấm tiếp theo chỉ tải lại ảnh,
   * không tạo thêm ca trùng.
   */
  const [pendingCase, setPendingCase] = useState<CaseItem | null>(null);

  function reset() {
    setSampleCode("");
    setDescription("");
    setTestType(TEST_TYPES[0]);
    setSampleDate(today());
    setFiles([]);
    setError("");
    setPendingCase(null);
  }

  const mutation = useMutation({
    mutationFn: async () => {
      let targetId = caseId ?? pendingCase?.id;
      if (targetId === undefined) {
        const code =
          sampleCode.trim() ||
          `FISH-${new Date().toISOString().slice(2, 10).replace(/-/g, "")}-${Math.floor(100 + Math.random() * 899)}`;
        const created = await casesApi.createCase({
          name: code,
          test_type: testType,
          sample_date: sampleDate,
          description: description.trim() || undefined,
        });
        setPendingCase(created);
        targetId = created.id;
      }
      // Tải tuần tự; ảnh đã tải thành công được bỏ khỏi danh sách để không tải lại.
      for (const file of [...files]) {
        await casesApi.uploadImage(targetId, file);
        setFiles((prev) => prev.filter((f) => f !== file));
      }
      return casesApi.getCase(targetId);
    },
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: ["cases"] });
      void queryClient.invalidateQueries({ queryKey: ["case", result.id] });
      reset();
      onOpenChange(false);
      onCreated?.(result);
    },
    onError: (err) => {
      void queryClient.invalidateQueries({ queryKey: ["cases"] });
      setError(
        pendingCase || addMode
          ? `${errorMessage(err)} Hồ sơ đã được lưu — bấm "Thử tải lại" để tải các ảnh còn lại.`
          : errorMessage(err),
      );
    },
  });

  function handleFiles(list: FileList | null | undefined) {
    if (!list?.length) return;
    const accepted: File[] = [];
    const errors: string[] = [];
    for (const file of Array.from(list)) {
      const msg = validateUploadFile(file);
      if (msg) errors.push(msg);
      else accepted.push(file);
    }
    setFiles((prev) => [...prev, ...accepted]);
    setError(errors.join(" "));
  }

  function handleSubmit() {
    setError("");
    if (!addMode && !pendingCase && !sampleDate) {
      setError("Vui lòng chọn ngày lấy mẫu.");
      return;
    }
    if (addMode && files.length === 0) {
      setError("Vui lòng chọn ít nhất một tệp ảnh.");
      return;
    }
    mutation.mutate();
  }

  const lockedFields = Boolean(pendingCase);
  const submitLabel = mutation.isPending
    ? "Đang lưu..."
    : pendingCase
      ? "Thử tải lại"
      : addMode
        ? "Tải ảnh lên"
        : "Tạo & Lưu hồ sơ";

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !mutation.isPending) {
          if (pendingCase) onCreated?.(pendingCase);
          reset();
        }
        onOpenChange(next);
      }}
    >
      <DialogContent
        overlayClassName="bg-[#020617]/80 backdrop-blur-[8px]"
        className="max-w-[540px] gap-0 rounded-2xl border border-white/10 bg-[#0d1524] p-0 text-slate-100 shadow-[0_25px_70px_rgba(0,0,0,0.65)]"
      >
        <DialogHeader className="space-y-1.5 border-b border-white/8 px-6 py-5 text-left">
          <DialogTitle className="text-lg font-bold text-white">
            {addMode ? "Tải thêm ảnh FISH" : "Tạo hồ sơ & Tải ảnh FISH"}
          </DialogTitle>
          <DialogDescription className="text-xs text-slate-400">
            {addMode
              ? "Tải ảnh huỳnh quang đa kênh (PNG, TIFF) vào hồ sơ hiện tại."
              : "Khởi tạo ca xét nghiệm (mã mẫu, loại xét nghiệm, ngày lấy mẫu) và tải ảnh huỳnh quang."}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 px-6 py-5">
          {!addMode && (
            <>
              <div className="grid gap-3 sm:grid-cols-[1fr_140px]">
                <label className="block text-[11px] font-semibold text-slate-300">
                  Mã mẫu
                  <input
                    value={sampleCode}
                    disabled={lockedFields}
                    onChange={(e) => setSampleCode(e.target.value)}
                    placeholder="Để trống để tự sinh"
                    className={`${fieldCls} mt-1.5`}
                  />
                </label>
                <label className="block text-[11px] font-semibold text-slate-300">
                  Loại xét nghiệm
                  <select
                    value={testType}
                    disabled={lockedFields}
                    onChange={(e) => setTestType(e.target.value)}
                    className={`${fieldCls} mt-1.5`}
                  >
                    {TEST_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="grid gap-3 sm:grid-cols-[160px_1fr]">
                <label className="block text-[11px] font-semibold text-slate-300">
                  Ngày lấy mẫu <span className="text-cyan-400">*</span>
                  <input
                    type="date"
                    required
                    max={today()}
                    value={sampleDate}
                    disabled={lockedFields}
                    onChange={(e) => setSampleDate(e.target.value)}
                    className={`${fieldCls} mt-1.5 [color-scheme:dark]`}
                  />
                </label>
                <label className="block text-[11px] font-semibold text-slate-300">
                  Mô tả mẫu
                  <input
                    value={description}
                    disabled={lockedFields}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Mô tả lâm sàng (không ghi tên bệnh nhân)"
                    className={`${fieldCls} mt-1.5`}
                  />
                </label>
              </div>
            </>
          )}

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
              handleFiles(e.dataTransfer.files);
            }}
            onClick={() => inputRef.current?.click()}
            className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed px-6 py-7 text-center transition-colors ${
              isDragging
                ? "border-cyan-400 bg-cyan-500/10"
                : "border-white/15 bg-[#121c2e]/70 hover:border-cyan-500/40"
            }`}
          >
            <input
              ref={inputRef}
              type="file"
              multiple
              accept={UPLOAD_ACCEPT}
              className="hidden"
              onChange={(e) => {
                handleFiles(e.target.files);
                e.target.value = "";
              }}
            />
            <div className="flex size-10 items-center justify-center rounded-full bg-white/8 text-slate-300">
              <IconUpload size={18} />
            </div>
            <div className="mt-3 text-sm font-semibold text-white">Kéo thả ảnh vào đây</div>
            <div className="mt-1 text-xs text-slate-400">
              hoặc bấm để chọn file (PNG, TIFF · tối đa {UPLOAD_MAX_MB} MB/tệp)
            </div>
          </div>

          {files.length > 0 && (
            <ul className="max-h-32 space-y-1.5 overflow-y-auto">
              {files.map((f, i) => (
                <li
                  key={`${f.name}-${i}`}
                  className="flex items-center justify-between rounded-lg border border-white/8 bg-white/[0.03] px-3 py-1.5 text-xs"
                >
                  <span className="truncate text-slate-200">{f.name}</span>
                  <span className="ml-3 flex shrink-0 items-center gap-2 text-slate-500">
                    {(f.size / (1024 * 1024)).toFixed(2)} MB
                    <button
                      type="button"
                      disabled={mutation.isPending}
                      onClick={() => setFiles((prev) => prev.filter((_, idx) => idx !== i))}
                      aria-label={`Bỏ ${f.name}`}
                      className="text-slate-500 hover:text-rose-400"
                    >
                      <IconX size={13} />
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          )}

          {error && (
            <p role="alert" className="text-xs text-rose-400">
              {error}
            </p>
          )}

          <div className="flex items-center justify-between pt-2">
            <button
              type="button"
              disabled={mutation.isPending}
              onClick={() => {
                if (pendingCase) onCreated?.(pendingCase);
                reset();
                onOpenChange(false);
              }}
              className="px-3 py-2 text-xs font-semibold text-slate-400 hover:text-white disabled:opacity-50"
            >
              {pendingCase ? "Đóng" : "Hủy"}
            </button>
            <button
              type="button"
              disabled={mutation.isPending}
              onClick={handleSubmit}
              className="rounded-lg bg-[#67e8f9] px-5 py-2.5 text-xs font-semibold text-slate-950 shadow-[0_0_20px_rgba(103,232,249,0.28)] hover:bg-cyan-300 disabled:opacity-60"
            >
              {submitLabel}
            </button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
