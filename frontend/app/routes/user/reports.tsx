import { IconDownload, IconEye, IconPlus, IconSearch } from "@tabler/icons-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Navigate } from "react-router";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { casesApi, errorMessage, getSessionUser, reportsApi, type CaseItem, type ReportItem } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { useDocumentTitle } from "@/lib/hooks";

interface EnrichedReport extends ReportItem {
  caseCode: string;
  patientDesc: string;
  testType: string;
}

const card = "rounded-2xl border border-white/8 bg-[#0c1526]";
const selectCls =
  "h-10 rounded-xl border border-white/10 bg-[#0c1526] px-3 text-xs text-slate-200 outline-none focus:border-cyan-500/60";

export default function ReportsRoute() {
  useDocumentTitle("Báo cáo Chẩn đoán - FISH Diagnostic");
  const queryClient = useQueryClient();
  const isDoctor = getSessionUser()?.role === "CG";
  const [q, setQ] = useState("");
  const [typeFilter, setTypeFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");

  const [createOpen, setCreateOpen] = useState(false);
  const [selectedCaseId, setSelectedCaseId] = useState<string>("");
  // Không điền sẵn kết luận: chuyên gia phải tự nhập (hệ hỗ trợ quyết định, không thay thế người).
  const [conclusion, setConclusion] = useState("");
  const [createError, setCreateError] = useState("");
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  async function handlePreviewPdf() {
    const targetId = Number(selectedCaseId || cases[0]?.id);
    if (!targetId) return;
    if (!conclusion.trim()) {
      setCreateError("Vui lòng nhập kết luận chẩn đoán trước khi xem trước.");
      return;
    }
    setCreateError("");
    setPreviewLoading(true);
    try {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      const url = await reportsApi.fetchPreviewPdfUrl(targetId, conclusion.trim());
      setPreviewUrl(url);
    } catch (err) {
      setCreateError(errorMessage(err));
    } finally {
      setPreviewLoading(false);
    }
  }

  const casesQuery = useQuery({
    queryKey: ["cases"],
    // Lấy tối đa 100 ca gần nhất. Nên bổ sung API GET /reports (toàn hệ thống) để bỏ N+1 request bên dưới.
    queryFn: async () => (await casesApi.listCases({ per_page: 100, ordering: "-created_at" })).data,
  });

  const cases: CaseItem[] = casesQuery.data ?? [];

  const reportsQuery = useQuery({
    queryKey: ["all-reports", cases.map((c) => c.id)],
    enabled: cases.length > 0,
    queryFn: async (): Promise<EnrichedReport[]> => {
      const chunks = await Promise.all(
        cases.map(async (c) => {
          const list = await reportsApi.listByCase(c.id);
          return list.map((r) => ({
            ...r,
            caseCode: c.name,
            patientDesc: c.description || "Chưa có mô tả",
            testType: c.test_type || "FISH",
          }));
        }),
      );
      return chunks.flat().sort((a, b) => b.id - a.id);
    },
  });

  const createMutation = useMutation({
    mutationFn: () => {
      const targetId = Number(selectedCaseId || cases[0]?.id);
      return reportsApi.createReport(targetId, conclusion.trim());
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["all-reports"] });
      setCreateOpen(false);
      setCreateError("");
      setConclusion("");
    },
    onError: (err) => setCreateError(errorMessage(err)),
  });

  const allReports: EnrichedReport[] = reportsQuery.data ?? [];
  const selectedCase = cases.find((c) => c.id === Number(selectedCaseId || cases[0]?.id));
  const completedCount = allReports.filter((r) => !r.is_draft).length;
  const draftCount = allReports.filter((r) => r.is_draft).length;

  const filtered = allReports
    .filter((r) => (typeFilter === "all" ? true : r.testType === typeFilter))
    .filter((r) =>
      statusFilter === "all" ? true : statusFilter === "draft" ? r.is_draft : !r.is_draft,
    )
    .filter((r) => {
      if (!q.trim()) return true;
      const needle = q.trim().toLowerCase();
      return (
        r.caseCode.toLowerCase().includes(needle) ||
        r.patientDesc.toLowerCase().includes(needle)
      );
    });

  if (!isDoctor) return <Navigate to="/cases" replace />;

  return (
    <div className="mx-auto max-w-[1094px]">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="text-[11px] font-semibold tracking-[0.2em] text-slate-400">
            KHO BÁO CÁO / {formatDate(new Date())}
          </div>
          <h1 className="mt-2 text-3xl font-bold text-white md:text-4xl">
            Báo cáo Chẩn đoán 📊
          </h1>
        </div>

        {isDoctor && (
          <button
            type="button"
            disabled={cases.length === 0}
            onClick={() => {
              setCreateError("");
              setSelectedCaseId(String(cases[0]?.id ?? ""));
              setCreateOpen(true);
            }}
            className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#67e8f9] px-4 text-xs font-semibold text-slate-950 shadow-[0_0_24px_rgba(103,232,249,0.28)] hover:bg-cyan-300 disabled:opacity-50"
          >
            <IconPlus size={15} />
            Tạo báo cáo tổng hợp mới
          </button>
        )}
      </div>

      {/* Summary Stats */}
      <h2 className="mt-7 text-sm font-semibold text-white">Tổng quan Báo cáo</h2>
      <div className="mt-3 grid gap-4 md:grid-cols-3">
        <div className={`${card} flex items-end justify-between p-5`}>
          <div>
            <div className="text-xs text-slate-400">Báo cáo chính thức</div>
            <div className="mt-3 text-3xl font-bold text-white">{completedCount}</div>
          </div>
          <span className="text-xs font-semibold text-cyan-400">PDF</span>
        </div>

        <div className={`${card} flex items-end justify-between p-5`}>
          <div>
            <div className="text-xs text-slate-400">Bản thảo (Drafts)</div>
            <div className="mt-3 text-3xl font-bold text-white">{draftCount}</div>
          </div>
          <span className="text-xs font-semibold text-amber-400">Ca chưa khóa</span>
        </div>

        <div className={`${card} flex items-end justify-between p-5`}>
          <div>
            <div className="text-xs text-slate-400">Tổng số báo cáo</div>
            <div className="mt-3 text-3xl font-bold text-white">{allReports.length}</div>
          </div>
          <span className="text-xs font-medium text-cyan-400">Đồng bộ máy chủ</span>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="mt-6 grid gap-3 md:grid-cols-[1fr_160px_160px]">
        <div className="relative">
          <IconSearch
            size={14}
            className="absolute top-1/2 left-3.5 -translate-y-1/2 text-slate-500"
          />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Tìm kiếm báo cáo theo mã ca hoặc mô tả..."
            className="h-10 w-full rounded-xl border border-white/10 bg-[#0c1526] pr-3 pl-9 text-xs text-slate-100 outline-none placeholder:text-slate-500 focus:border-cyan-500/60"
          />
        </div>

        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          aria-label="Loại xét nghiệm"
          className={selectCls}
        >
          <option value="all">Loại xét nghiệm</option>
          <option value="HER2">HER2</option>
          <option value="ALK">ALK</option>
          <option value="ROS1">ROS1</option>
          <option value="BCR-ABL1">BCR-ABL1</option>
        </select>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          aria-label="Trạng thái"
          className={selectCls}
        >
          <option value="all">Tất cả trạng thái</option>
          <option value="completed">Chính thức</option>
          <option value="draft">Bản thảo</option>
        </select>
      </div>

      {/* Report Cards */}
      {casesQuery.isPending || (cases.length > 0 && reportsQuery.isPending) ? (
        <div className={`${card} mt-6 p-12 text-center text-xs text-slate-500`}>
          Đang tải danh sách báo cáo...
        </div>
      ) : filtered.length === 0 ? (
        <div className={`${card} mt-6 p-12 text-center text-xs text-slate-500`}>
          Chưa có báo cáo nào. Hãy bấm &quot;Tạo báo cáo tổng hợp mới&quot; để xuất PDF từ Backend.
        </div>
      ) : (
        <div className="mt-6 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
          {filtered.map((r) => {
            const done = !r.is_draft;
            return (
              <div
                key={r.id}
                className={`${card} flex flex-col justify-between p-5 transition-colors hover:border-cyan-500/30`}
              >
                <div>
                  <div className="flex items-center justify-between">
                    <span
                      className={`rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${
                        done
                          ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-400"
                          : "border-amber-500/30 bg-amber-500/10 text-amber-400"
                      }`}
                    >
                      {done ? "Hoàn thành" : "Bản thảo"}
                    </span>
                    <span className="rounded border border-white/10 bg-white/5 px-2 py-0.5 text-[10px] font-semibold text-slate-400">
                      {r.format.toUpperCase()}
                    </span>
                  </div>

                  <h3 className="mt-4 text-sm font-bold text-white">Báo cáo {r.caseCode}</h3>
                  <div className="mt-1 text-xs text-slate-400">{r.patientDesc}</div>
                  <div className="mt-2.5 text-xs font-medium text-cyan-400">
                    Loại xét nghiệm: {r.testType}
                  </div>
                </div>

                <div className="mt-5 border-t border-white/8 pt-3.5">
                  <div className="text-[11px] text-slate-500">Ngày tạo: {formatDate(r.created_at)}</div>
                  <div className="mt-3 flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => void reportsApi.downloadReport(r.id, `${r.caseCode}_report.pdf`)}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-3 text-[11px] font-semibold text-cyan-300 hover:bg-cyan-500/20"
                    >
                      <IconDownload size={13} />
                      Tải PDF
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create Report Dialog with Live PDF Preview */}
      <Dialog
        open={createOpen}
        onOpenChange={(open) => {
          if (!open && previewUrl) {
            URL.revokeObjectURL(previewUrl);
            setPreviewUrl(null);
          }
          setCreateOpen(open);
        }}
      >
        <DialogContent
          overlayClassName="bg-[#020617]/80 backdrop-blur-[8px]"
          className={`${previewUrl ? "max-w-[780px]" : "max-w-[480px]"} rounded-2xl border border-white/10 bg-[#0d1524] text-slate-100`}
        >
          <DialogHeader>
            <DialogTitle className="text-lg font-bold text-white">
              Tạo báo cáo PDF mới
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-400">
              Xem trước bản PDF tổng hợp từ Backend trước khi lưu chính thức.
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              createMutation.mutate();
            }}
            className="mt-3 space-y-4"
          >
            <label className="block text-xs font-semibold text-slate-300">
              Chọn hồ sơ xét nghiệm
              <select
                value={selectedCaseId}
                onChange={(e) => {
                  setSelectedCaseId(e.target.value);
                  if (previewUrl) {
                    URL.revokeObjectURL(previewUrl);
                    setPreviewUrl(null);
                  }
                }}
                className="mt-1.5 h-10 w-full rounded-lg border border-white/10 bg-[#08101d] px-3 text-sm text-white outline-none focus:border-cyan-500"
              >
                {cases.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} — {c.description || c.test_type}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-xs font-semibold text-slate-300">
              Kết luận chẩn đoán
              <textarea
                required
                rows={3}
                value={conclusion}
                placeholder="Nhập nhận xét / kết luận chẩn đoán…"
                onChange={(e) => setConclusion(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#08101d] px-3 py-2 text-sm text-white outline-none placeholder:text-slate-500 focus:border-cyan-500"
              />
            </label>
            {selectedCase && !selectedCase.is_locked && (
              <p className="rounded-lg border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
                Ca này chưa được khóa phê duyệt: báo cáo sẽ có watermark “BẢN NHÁP / DRAFT”.
              </p>
            )}
            {previewUrl && (
              <div className="overflow-hidden rounded-xl border border-white/10 bg-black">
                <iframe
                  title="Xem trước báo cáo PDF"
                  src={previewUrl}
                  className="h-[360px] w-full"
                />
              </div>
            )}
            {createError && <p className="text-xs text-rose-400">{createError}</p>}
            <div className="flex flex-wrap justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="h-9 rounded-lg border border-white/10 px-4 text-xs font-semibold text-slate-300 hover:bg-white/5"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={previewLoading || cases.length === 0}
                onClick={() => void handlePreviewPdf()}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-cyan-500/35 bg-cyan-500/10 px-4 text-xs font-semibold text-cyan-300 hover:bg-cyan-500/20 disabled:opacity-60"
              >
                <IconEye size={14} />
                {previewLoading ? "Đang tải xem trước..." : "Xem trước PDF"}
              </button>
              <button
                type="submit"
                disabled={createMutation.isPending}
                className="h-9 rounded-lg bg-[#67e8f9] px-4 text-xs font-semibold text-slate-950 hover:bg-cyan-300 disabled:opacity-60"
              >
                {createMutation.isPending ? "Đang tạo PDF..." : "Tạo & Lưu PDF"}
              </button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
