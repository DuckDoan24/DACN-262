import {
  IconAdjustments,
  IconArrowLeft,
  IconCheck,
  IconDownload,
  IconLoader2,
  IconPlayerPlay,
  IconSparkles,
  IconTrash,
} from "@tabler/icons-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Link, useParams } from "react-router";

import { casesApi, errorMessage, getSessionUser, type ClassificationRule } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { useDocumentTitle } from "@/lib/hooks";

const card = "rounded-2xl border border-white/8 bg-[#0c1526]";

const PIPELINE_STEPS = [
  "Hồ sơ đã được tạo",
  "Tải ảnh FISH lên hệ thống",
  "Chạy Pipeline phân tích AI",
  "Sẵn sàng cho chuyên gia kiểm duyệt",
];

export default function CaseDetailRoute() {
  const { id } = useParams();
  const caseId = Number(id);
  const queryClient = useQueryClient();
  const role = getSessionUser()?.role;
  const isTechnician = role === "KTV";
  const isDoctor = role === "CG";

  const caseQuery = useQuery({
    queryKey: ["case", caseId],
    queryFn: () => casesApi.getCase(caseId),
    enabled: Number.isFinite(caseId) && caseId > 0,
  });

  const summaryQuery = useQuery({
    queryKey: ["case-summary", caseId],
    queryFn: () => casesApi.getSummary(caseId),
    enabled: Number.isFinite(caseId) && caseId > 0,
  });

  const item = caseQuery.data;
  const summary = summaryQuery.data;
  useDocumentTitle(item ? `Hồ sơ ${item.case_code} - FISH Diagnostic` : "Chi tiết Hồ sơ - FISH Diagnostic");

  const [notes, setNotes] = useState("");
  const [savedNote, setSavedNote] = useState(false);
  const [exportScope, setExportScope] = useState<"valid" | "all">("valid");
  const [exportErr, setExportErr] = useState("");
  const [ruleForm, setRuleForm] = useState<ClassificationRule>({
    channel: "red",
    normal_spot_count: 2,
    abnormal_min_spot_count: 3,
  });
  const [ruleMsg, setRuleMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  useEffect(() => {
    if (item) setNotes(item.description ?? "");
  }, [item]);

  useEffect(() => {
    if (summary?.rules) setRuleForm(summary.rules);
  }, [summary?.rules]);

  const classifyMutation = useMutation({
    mutationFn: async () => {
      await casesApi.updateClassificationRules(caseId, ruleForm);
      return casesApi.classifyCase(caseId);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["case-summary", caseId] });
      void queryClient.invalidateQueries({ queryKey: ["case", caseId] });
      setRuleMsg({ kind: "ok", text: "Đã lưu quy tắc và phân loại lại toàn bộ tế bào." });
    },
    onError: (err) => setRuleMsg({ kind: "err", text: errorMessage(err) }),
  });

  async function handleExport(format: "csv" | "json") {
    if (!item) return;
    setExportErr("");
    try {
      await casesApi.exportCaseData(item.id, format, exportScope);
    } catch (err) {
      setExportErr(errorMessage(err));
    }
  }

  const saveNotesMutation = useMutation({
    mutationFn: () => casesApi.updateCase(caseId, { description: notes }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["case", caseId] });
      setSavedNote(true);
      window.setTimeout(() => setSavedNote(false), 2000);
    },
  });

  const deleteImageMutation = useMutation({
    mutationFn: (imgId: number) => casesApi.deleteImage(caseId, imgId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["case", caseId] });
      void queryClient.invalidateQueries({ queryKey: ["cases"] });
    },
  });

  const analyzeMutation = useMutation({
    mutationFn: (imgId: number) => casesApi.analyzeImage(caseId, imgId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["case", caseId] });
      void queryClient.invalidateQueries({ queryKey: ["cases"] });
    },
  });

  if (caseQuery.isPending) {
    return <div className="mx-auto max-w-[1094px] py-16 text-center text-sm text-slate-400">Đang tải hồ sơ...</div>;
  }

  if (caseQuery.isError || !item) {
    return (
      <div className="mx-auto max-w-[1094px] py-16 text-center">
        <p className="text-sm text-rose-400">
          {caseQuery.isError ? errorMessage(caseQuery.error) : "Không tìm thấy hồ sơ."}
        </p>
        <Link to="/cases" className="mt-4 inline-block text-xs text-cyan-400 hover:underline">
          ← Quay lại danh sách
        </Link>
      </div>
    );
  }

  const hasImage = item.images.length > 0;
  const analyzed = item.images.some((img) => img.status === "analyzed") || item.status === "completed" || item.status === "locked";
  const completedSteps = analyzed ? 4 : hasImage ? 2 : 1;
  const progress = Math.round((completedSteps / PIPELINE_STEPS.length) * 100);

  return (
    <div className="mx-auto max-w-[1094px]">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="text-[11px] font-semibold tracking-[0.2em] text-cyan-400">
            CHI TIẾT HỒ SƠ / {item.case_code || item.name}
          </div>
          <h1 className="mt-2 text-3xl font-bold text-white md:text-4xl">
            {item.description || item.case_code}
          </h1>
          <div className="mt-3">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-cyan-500/30 bg-cyan-500/10 px-3 py-1 text-xs font-medium text-cyan-300">
              <span className="size-1.5 rounded-full bg-cyan-400" />
              {item.status}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Link
            to="/cases"
            className="inline-flex h-10 items-center gap-2 rounded-xl border border-white/10 bg-[#0c1526] px-4 text-xs font-semibold text-slate-200 hover:border-white/25 hover:text-white"
          >
            <IconArrowLeft size={15} />
            Quay lại
          </Link>
          <select
            value={exportScope}
            onChange={(e) => setExportScope(e.target.value as "valid" | "all")}
            aria-label="Phạm vi xuất dữ liệu"
            className="h-10 rounded-xl border border-white/10 bg-[#0c1526] px-3 text-xs text-slate-200 outline-none focus:border-cyan-500/50"
          >
            <option value="valid">Tế bào hợp lệ</option>
            <option value="all">Tất cả tế bào</option>
          </select>
          <button
            type="button"
            onClick={() => void handleExport("csv")}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-white/10 bg-[#0c1526] px-3.5 text-xs font-semibold text-slate-200 hover:border-cyan-500/40 hover:text-white"
          >
            <IconDownload size={14} />
            CSV
          </button>
          <button
            type="button"
            onClick={() => void handleExport("json")}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-white/10 bg-[#0c1526] px-3.5 text-xs font-semibold text-slate-200 hover:border-cyan-500/40 hover:text-white"
          >
            <IconDownload size={14} />
            JSON
          </button>
          <Link
            to={`/workspace/${item.id}`}
            className="inline-flex h-10 items-center gap-2 rounded-xl bg-teal-600 px-4 text-xs font-semibold text-white shadow-[0_0_20px_rgba(20,184,166,0.3)] hover:bg-teal-500"
          >
            Vào không gian phân tích
          </Link>
        </div>
      </div>

      {exportErr && (
        <div role="alert" className="mt-4 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-300">
          {exportErr}
        </div>
      )}

      <div className="mt-8 grid gap-6 lg:grid-cols-[1.35fr_1fr]">
        {/* Left Column */}
        <div className="space-y-6">
          <div className={`${card} p-6`}>
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-white">Tiến trình phân tích AI</h2>
              <span className="text-lg font-bold text-white">{progress}%</span>
            </div>
            <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-white/10">
              <div
                className="h-full rounded-full bg-cyan-400 transition-all"
                style={{ width: `${progress}%` }}
              />
            </div>
            <div className="mt-5 space-y-3">
              {PIPELINE_STEPS.map((label, idx) => {
                const done = idx < completedSteps;
                return (
                  <div key={label} className="flex items-center gap-3 text-xs">
                    {done ? (
                      <span className="flex size-5 items-center justify-center rounded-full border border-emerald-500/40 bg-emerald-500/15 text-emerald-400">
                        <IconCheck size={12} />
                      </span>
                    ) : (
                      <span className="flex size-5 items-center justify-center rounded-full border border-white/15 text-[10px] text-slate-500">
                        {idx + 1}
                      </span>
                    )}
                    <span className={done ? "text-slate-200" : "text-slate-500"}>{label}</span>
                  </div>
                );
              })}
            </div>
          </div>

          <div className={`${card} p-6`}>
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-white">Danh sách ảnh gốc</h2>
              <span className="text-xs text-slate-500">{item.images.length} tệp</span>
            </div>

            {item.images.length === 0 ? (
              <p className="mt-4 text-xs text-slate-500">Chưa có ảnh gốc nào trong hồ sơ này.</p>
            ) : (
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                {item.images.map((img) => (
                  <div
                    key={img.id}
                    className="flex flex-col justify-between rounded-xl border border-white/10 bg-[#08101d] p-3.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-xs font-semibold text-white">
                        Ảnh #{img.id} ({img.width}×{img.height})
                      </span>
                      <span className="rounded bg-white/5 px-2 py-0.5 text-[10px] text-cyan-300">
                        {img.status}
                      </span>
                    </div>
                    <div className="mt-3 flex items-center justify-between gap-2">
                      <button
                        type="button"
                        disabled={analyzeMutation.isPending || item.is_locked}
                        onClick={() => analyzeMutation.mutate(img.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-2.5 py-1 text-[11px] font-semibold text-cyan-300 hover:bg-cyan-500/20 disabled:opacity-50"
                      >
                        {analyzeMutation.isPending ? (
                          <IconLoader2 size={12} className="animate-spin" />
                        ) : (
                          <IconPlayerPlay size={12} />
                        )}
                        Phân tích AI
                      </button>
                      {isTechnician && (
                        <button
                          type="button"
                          disabled={deleteImageMutation.isPending || item.is_locked}
                          onClick={() => deleteImageMutation.mutate(img.id)}
                          aria-label={`Xóa ảnh ${img.id}`}
                          className="rounded p-1 text-slate-500 hover:bg-white/10 hover:text-rose-400 disabled:opacity-40"
                        >
                          <IconTrash size={14} />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right Column */}
        <div className="space-y-6">
          <div className={`${card} p-6`}>
            <h2 className="text-sm font-bold text-white">Thông tin lâm sàng</h2>
            <dl className="mt-4 space-y-3.5 text-xs">
              <div>
                <dt className="text-[10px] tracking-[0.12em] text-slate-500">MÃ HỒ SƠ</dt>
                <dd className="mt-1 font-semibold text-white">{item.case_code || item.name}</dd>
              </div>
              <div>
                <dt className="text-[10px] tracking-[0.12em] text-slate-500">LOẠI XÉT NGHIỆM</dt>
                <dd className="mt-1">
                  <span className="inline-block rounded border border-cyan-500/30 bg-cyan-500/10 px-2 py-0.5 text-[11px] font-semibold text-cyan-300">
                    {item.test_type || "FISH"}
                  </span>
                </dd>
              </div>
              <div>
                <dt className="text-[10px] tracking-[0.12em] text-slate-500">NGÀY TẠO</dt>
                <dd className="mt-1 font-semibold text-white">{formatDate(item.created_at)}</dd>
              </div>
            </dl>

            <div className="mt-5">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="doctor-notes"
                  className="text-[10px] tracking-[0.12em] text-slate-500"
                >
                  GHI CHÚ / MÔ TẢ LÂM SÀNG
                </label>
                {savedNote && <span className="text-[11px] text-emerald-400">Đã lưu lên server</span>}
              </div>
              <textarea
                id="doctor-notes"
                rows={3}
                disabled={item.is_locked || !isTechnician}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                onBlur={() => {
                  if (isTechnician && notes !== (item.description ?? "")) saveNotesMutation.mutate();
                }}
                placeholder={isTechnician ? "Nhập ghi chú / metadata..." : "Chỉ KTV có quyền cập nhật metadata."}
                className="mt-2 w-full rounded-xl border border-white/10 bg-[#08101d] p-3 text-xs text-slate-200 outline-none placeholder:text-slate-600 focus:border-cyan-500/50 disabled:opacity-60"
              />
            </div>
          </div>

          {/* Classification Summary & Rules (FR-21) */}
          <div className={`${card} p-6`}>
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-sm font-bold text-white">
                <IconAdjustments size={16} className="text-cyan-400" />
                Tổng hợp & Quy tắc phân loại
              </h2>
              {summary && (
                <span className="text-[11px] text-slate-400">
                  {summary.valid_cells}/{summary.total_cells} hợp lệ
                </span>
              )}
            </div>

            {summary && (
              <div className="mt-4 grid grid-cols-3 gap-2.5 text-center">
                <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/10 p-2.5">
                  <div className="text-lg font-bold text-emerald-300">{summary.normal_cells}</div>
                  <div className="text-[10px] text-slate-400">Bình thường</div>
                </div>
                <div className="rounded-xl border border-rose-500/20 bg-rose-500/10 p-2.5">
                  <div className="text-lg font-bold text-rose-300">{summary.abnormal_cells}</div>
                  <div className="text-[10px] text-slate-400">Bất thường</div>
                </div>
                <div className="rounded-xl border border-white/10 bg-[#08101d] p-2.5">
                  <div className="text-lg font-bold text-slate-200">{summary.excluded_cells}</div>
                  <div className="text-[10px] text-slate-400">Đã loại</div>
                </div>
              </div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                setRuleMsg(null);
                classifyMutation.mutate();
              }}
              className="mt-4 space-y-3 border-t border-white/8 pt-4"
            >
              <label className="block text-[11px] font-semibold text-slate-300">
                Kênh tín hiệu phân loại
                <select
                  disabled={!isDoctor || item.is_locked}
                  value={ruleForm.channel}
                  onChange={(e) =>
                    setRuleForm((r) => ({ ...r, channel: e.target.value as "green" | "red" }))
                  }
                  className="mt-1 h-9 w-full rounded-lg border border-white/10 bg-[#08101d] px-2.5 text-xs text-white outline-none focus:border-cyan-500 disabled:opacity-60"
                >
                  <option value="red">TRITC (Đỏ)</option>
                  <option value="green">FITC (Xanh)</option>
                </select>
              </label>

              <div className="grid grid-cols-2 gap-3">
                <label className="block text-[11px] font-semibold text-slate-300">
                  Số đốm bình thường
                  <input
                    type="number"
                    min={0}
                    max={20}
                    disabled={!isDoctor || item.is_locked}
                    value={ruleForm.normal_spot_count}
                    onChange={(e) =>
                      setRuleForm((r) => ({ ...r, normal_spot_count: Number(e.target.value) }))
                    }
                    className="mt-1 h-9 w-full rounded-lg border border-white/10 bg-[#08101d] px-2.5 text-xs text-white outline-none focus:border-cyan-500 disabled:opacity-60"
                  />
                </label>
                <label className="block text-[11px] font-semibold text-slate-300">
                  Ngưỡng bất thường (≥)
                  <input
                    type="number"
                    min={1}
                    max={30}
                    disabled={!isDoctor || item.is_locked}
                    value={ruleForm.abnormal_min_spot_count}
                    onChange={(e) =>
                      setRuleForm((r) => ({
                        ...r,
                        abnormal_min_spot_count: Number(e.target.value),
                      }))
                    }
                    className="mt-1 h-9 w-full rounded-lg border border-white/10 bg-[#08101d] px-2.5 text-xs text-white outline-none focus:border-cyan-500 disabled:opacity-60"
                  />
                </label>
              </div>

              {ruleMsg && (
                <p
                  className={`text-[11px] ${
                    ruleMsg.kind === "err" ? "text-rose-400" : "text-emerald-400"
                  }`}
                >
                  {ruleMsg.text}
                </p>
              )}

              {isDoctor && (
                <button
                  type="submit"
                  disabled={classifyMutation.isPending || item.is_locked}
                  className="flex h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-cyan-500/15 text-xs font-semibold text-cyan-300 ring-1 ring-cyan-500/35 hover:bg-cyan-500/25 disabled:opacity-50"
                >
                  <IconSparkles size={14} />
                  {classifyMutation.isPending
                    ? "Đang phân loại..."
                    : "Lưu quy tắc & Chạy phân loại"}
                </button>
              )}
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}
