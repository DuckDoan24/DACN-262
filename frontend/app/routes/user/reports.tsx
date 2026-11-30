import { IconDownload, IconPencil, IconPlus, IconSearch } from "@tabler/icons-react";
import { useState } from "react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { getSessionUser } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { useDocumentTitle } from "@/lib/hooks";
import {
  loadCases,
  loadReports,
  saveReports,
  type DiagnosticReport,
} from "@/lib/user-data";

const card = "rounded-2xl border border-white/8 bg-[#0c1526]";
const selectCls =
  "h-10 rounded-xl border border-white/10 bg-[#0c1526] px-3 text-xs text-slate-200 outline-none focus:border-cyan-500/60";

function downloadPrintableReport(report: DiagnosticReport) {
  const html = `<!doctype html><html lang="vi"><head><meta charset="utf-8"/><title>Báo cáo ${report.code}</title>
  <style>body{font-family:Arial,sans-serif;padding:36px;color:#0f172a;max-width:720px;margin:auto}
  h1{font-size:20px;margin-bottom:4px} .sub{color:#64748b;font-size:13px}
  table{width:100%;border-collapse:collapse;margin-top:20px} td{padding:10px;border:1px solid #cbd5e1;font-size:14px}
  .k{font-weight:bold;background:#f8fafc;width:35%}</style></head>
  <body><h1>PHIẾU KẾT QUẢ XÉT NGHIỆM HUỲNH QUANG FISH</h1>
  <div class="sub">FISH Diagnostic CDSS · Mã báo cáo: ${report.code}</div>
  <table>
    <tr><td class="k">Bệnh nhân</td><td>${report.patientName}</td></tr>
    <tr><td class="k">Loại xét nghiệm</td><td>${report.testType}</td></tr>
    <tr><td class="k">Kết luận chẩn đoán</td><td><strong>${report.conclusion}</strong></td></tr>
    <tr><td class="k">Trạng thái</td><td>${report.status === "completed" ? "Hoàn thành" : "Bản thảo"}</td></tr>
    <tr><td class="k">Người lập báo cáo</td><td>${report.createdBy} (${report.createdAt})</td></tr>
  </table></body></html>`;
  const blob = new Blob([html], { type: "text/html;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const w = window.open(url, "_blank");
  if (!w) {
    const a = document.createElement("a");
    a.href = url;
    a.download = `Bao-cao-${report.code}.html`;
    a.click();
  }
}

export default function ReportsRoute() {
  useDocumentTitle("Báo cáo Chẩn đoán - FISH Diagnostic");
  const user = getSessionUser();
  const [reports, setReports] = useState<DiagnosticReport[]>(loadReports);
  const [q, setQ] = useState("");
  const [typeFilter, setTypeFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");

  const [editing, setEditing] = useState<DiagnosticReport | null>(null);
  const [editConclusion, setEditConclusion] = useState("");
  const [editStatus, setEditStatus] = useState<"completed" | "draft">("completed");

  const completedCount = reports.filter((r) => r.status === "completed").length + 41;
  const draftCount = reports.filter((r) => r.status === "draft").length + 10;

  const filtered = reports
    .filter((r) => (typeFilter === "all" ? true : r.testType === typeFilter))
    .filter((r) => (statusFilter === "all" ? true : r.status === statusFilter))
    .filter((r) => {
      if (!q.trim()) return true;
      const needle = q.trim().toLowerCase();
      return (
        r.code.toLowerCase().includes(needle) ||
        r.patientName.toLowerCase().includes(needle) ||
        r.createdBy.toLowerCase().includes(needle)
      );
    });

  function handleCreateNew() {
    const firstCase = loadCases()[0];
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, "0");
    const created: DiagnosticReport = {
      id: `r-${Date.now()}`,
      caseId: firstCase?.id ?? "1",
      code: firstCase?.code ?? `FISH-26${pad(now.getMonth() + 1)}${pad(now.getDate())}-099`,
      patientName: firstCase?.patientName ?? "Nguyễn Văn A",
      testType: firstCase?.testType ?? "HER2",
      conclusion: firstCase?.conclusion ?? "HER2 Dương tính (Amplified)",
      status: "draft",
      createdBy: user?.name || "BS. Minh Anh",
      createdAt: `${pad(now.getDate())}/${pad(now.getMonth() + 1)}/${now.getFullYear()}`,
    };
    const next = [created, ...reports];
    setReports(next);
    saveReports(next);
  }

  function openEdit(r: DiagnosticReport) {
    setEditing(r);
    setEditConclusion(r.conclusion);
    setEditStatus(r.status);
  }

  function saveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editing) return;
    const next = reports.map((r) =>
      r.id === editing.id ? { ...r, conclusion: editConclusion.trim() || r.conclusion, status: editStatus } : r,
    );
    setReports(next);
    saveReports(next);
    setEditing(null);
  }

  return (
    <div className="mx-auto max-w-[1094px]">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="text-[11px] font-semibold tracking-[0.2em] text-slate-400">
            KHO BÁO CÁO / {formatDate(new Date())}
          </div>
          <h1 className="mt-2 text-3xl font-bold text-white md:text-4xl">
            Báo cáo Chẩn đoán 📊
          </h1>
        </div>

        <button
          type="button"
          onClick={handleCreateNew}
          className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#67e8f9] px-4 text-xs font-semibold text-slate-950 shadow-[0_0_24px_rgba(103,232,249,0.28)] hover:bg-cyan-300"
        >
          <IconPlus size={15} />
          Tạo báo cáo tổng hợp mới
        </button>
      </div>

      {/* Summary Stats */}
      <h2 className="mt-7 text-sm font-semibold text-white">Tổng quan Báo cáo</h2>
      <div className="mt-3 grid gap-4 md:grid-cols-3">
        <div className={`${card} flex items-end justify-between p-5`}>
          <div>
            <div className="text-xs text-slate-400">Báo cáo đã xuất (Tháng này)</div>
            <div className="mt-3 text-3xl font-bold text-white">{completedCount}</div>
          </div>
          <span className="text-xs font-semibold text-cyan-400">↑ 5%</span>
        </div>

        <div className={`${card} flex items-end justify-between p-5`}>
          <div>
            <div className="text-xs text-slate-400">Bản thảo (Drafts)</div>
            <div className="mt-3 text-3xl font-bold text-white">{draftCount}</div>
          </div>
          <span className="text-xs font-semibold text-amber-400">Cần hoàn thiện</span>
        </div>

        <div className={`${card} flex items-end justify-between p-5`}>
          <div>
            <div className="text-xs text-slate-400">Mẫu báo cáo (Templates)</div>
            <div className="mt-3 text-3xl font-bold text-white">04</div>
          </div>
          <span className="text-xs font-medium text-cyan-400">Chuẩn bệnh viện</span>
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
            placeholder="Tìm kiếm báo cáo theo mã ca, tên bệnh nhân hoặc bác sĩ..."
            className="h-10 w-full rounded-xl border border-white/10 bg-[#0c1526] pr-3 pl-9 text-xs text-slate-100 outline-none placeholder:text-slate-500 focus:border-cyan-500/60"
          />
        </div>

        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          aria-label="Loại đột biến"
          className={selectCls}
        >
          <option value="all">Loại đột biến</option>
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
          <option value="completed">Hoàn thành</option>
          <option value="draft">Bản thảo</option>
        </select>
      </div>

      {/* Report Cards Grid */}
      {filtered.length === 0 ? (
        <div className={`${card} mt-6 p-12 text-center text-xs text-slate-500`}>
          Không tìm thấy báo cáo phù hợp.
        </div>
      ) : (
        <div className="mt-6 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
          {filtered.map((r) => {
            const done = r.status === "completed";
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
                      PDF
                    </span>
                  </div>

                  <h3 className="mt-4 text-sm font-bold text-white">Báo cáo {r.code}</h3>
                  <div className="mt-1 text-xs text-slate-400">
                    Bệnh nhân: <span className="font-medium text-slate-200">{r.patientName}</span>
                  </div>
                  <div className="mt-2.5 text-xs font-medium text-cyan-400">
                    Kết luận: {r.conclusion}
                  </div>
                </div>

                <div className="mt-5 border-t border-white/8 pt-3.5">
                  <div className="text-[11px] text-slate-500">
                    Tạo bởi: {r.createdBy} · {r.createdAt}
                  </div>
                  <div className="mt-3 flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => downloadPrintableReport(r)}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-3 text-[11px] font-semibold text-slate-300 hover:border-white/25 hover:text-white"
                    >
                      <IconDownload size={13} />
                      Tải PDF
                    </button>
                    <button
                      type="button"
                      onClick={() => openEdit(r)}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-3 text-[11px] font-semibold text-cyan-300 hover:bg-cyan-500/20"
                    >
                      <IconPencil size={13} />
                      Sửa
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Edit Report Dialog */}
      <Dialog open={editing !== null} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent
          overlayClassName="bg-[#020617]/80 backdrop-blur-[8px]"
          className="max-w-[460px] rounded-2xl border border-white/10 bg-[#0d1524] text-slate-100"
        >
          <DialogHeader>
            <DialogTitle className="text-lg font-bold text-white">
              Cập nhật Báo cáo {editing?.code}
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-400">
              Bệnh nhân: {editing?.patientName}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={saveEdit} className="mt-3 space-y-4">
            <label className="block text-xs font-semibold text-slate-300">
              Kết luận chẩn đoán
              <input
                required
                value={editConclusion}
                onChange={(e) => setEditConclusion(e.target.value)}
                className="mt-1.5 h-10 w-full rounded-lg border border-white/10 bg-[#08101d] px-3 text-sm text-white outline-none focus:border-cyan-500"
              />
            </label>
            <label className="block text-xs font-semibold text-slate-300">
              Trạng thái báo cáo
              <select
                value={editStatus}
                onChange={(e) => setEditStatus(e.target.value as "completed" | "draft")}
                className="mt-1.5 h-10 w-full rounded-lg border border-white/10 bg-[#08101d] px-3 text-sm text-white outline-none focus:border-cyan-500"
              >
                <option value="completed">Hoàn thành</option>
                <option value="draft">Bản thảo</option>
              </select>
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="h-9 rounded-lg border border-white/10 px-4 text-xs font-semibold text-slate-300 hover:bg-white/5"
              >
                Hủy
              </button>
              <button
                type="submit"
                className="h-9 rounded-lg bg-[#67e8f9] px-4 text-xs font-semibold text-slate-950 hover:bg-cyan-300"
              >
                Lưu thay đổi
              </button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
