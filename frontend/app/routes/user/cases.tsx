import { IconArrowUpRight, IconDownload, IconPlus, IconSearch } from "@tabler/icons-react";
import { useState } from "react";
import { Link } from "react-router";

import UploadModal from "@/components/user/UploadModal";
import { formatDate } from "@/lib/format";
import { useDocumentTitle } from "@/lib/hooks";
import {
  CASE_STATUS_META,
  loadCases,
  saveCases,
  type CaseStatus,
  type FishCase,
} from "@/lib/user-data";

const card = "rounded-2xl border border-white/8 bg-[#0c1526]";
const selectCls =
  "h-9 rounded-lg border border-white/10 bg-[#09111f] px-3 text-xs text-slate-200 outline-none focus:border-cyan-500/60";

export default function MyCasesRoute() {
  useDocumentTitle("Quản lý Ca xét nghiệm - FISH Diagnostic");
  const [cases, setCases] = useState<FishCase[]>(loadCases);
  const [tab, setTab] = useState<"all" | CaseStatus>("all");
  const [q, setQ] = useState("");
  const [testType, setTestType] = useState("all");
  const [minConfidence, setMinConfidence] = useState("0");
  const [sortOrder, setSortOrder] = useState<"newest" | "oldest">("newest");
  const [uploadOpen, setUploadOpen] = useState(false);

  const pendingCount = cases.filter((c) => c.status === "pending").length;

  const filtered = cases
    .filter((c) => (tab === "all" ? true : c.status === tab))
    .filter((c) => (testType === "all" ? true : c.testType === testType))
    .filter((c) => c.confidence >= Number(minConfidence))
    .filter((c) => {
      if (!q.trim()) return true;
      const needle = q.trim().toLowerCase();
      return (
        c.code.toLowerCase().includes(needle) ||
        c.patientName.toLowerCase().includes(needle) ||
        c.testType.toLowerCase().includes(needle)
      );
    });

  const rows = sortOrder === "oldest" ? [...filtered].reverse() : filtered;

  function handleCreated(newCase: FishCase) {
    const next = [newCase, ...cases];
    setCases(next);
    saveCases(next);
  }

  function handleExportCsv() {
    const header = ["Ma ho so", "Benh nhan", "Loai xet nghiem", "Do tin cay AI", "Trang thai"];
    const lines = [
      header.join(","),
      ...rows.map((r) =>
        [r.code, `"${r.patientName}"`, r.testType, `${r.confidence}%`, CASE_STATUS_META[r.status].label].join(","),
      ),
    ];
    const blob = new Blob(["\uFEFF" + lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "danh-sach-ca-fish.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  const tabs: { key: "all" | CaseStatus; label: string }[] = [
    { key: "all", label: "Tất cả ca" },
    { key: "pending", label: `Chờ xác nhận (${pendingCount})` },
    { key: "analyzing", label: "Đang phân tích" },
    { key: "completed", label: "Đã hoàn thành" },
  ];

  return (
    <div className="mx-auto max-w-[1094px]">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="text-[11px] font-semibold tracking-[0.2em] text-cyan-400">
            CA XÉT NGHIỆM / {formatDate(new Date())}
          </div>
          <h1 className="mt-2 text-3xl font-bold text-white md:text-4xl">
            Quản lý Ca xét nghiệm 🗂️
          </h1>
        </div>

        <div className="flex w-full flex-wrap items-center gap-3 sm:w-auto">
          <div className="relative flex-1 sm:w-72 sm:flex-none">
            <IconSearch
              size={14}
              className="absolute top-1/2 left-3 -translate-y-1/2 text-slate-500"
            />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Tìm theo mã hồ sơ hoặc tên..."
              className="h-10 w-full rounded-xl border border-white/10 bg-[#0c1526] pr-3 pl-9 text-xs text-slate-100 outline-none placeholder:text-slate-500 focus:border-cyan-500/60"
            />
          </div>
          <button
            type="button"
            onClick={() => setUploadOpen(true)}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-[#67e8f9] px-4 text-xs font-semibold text-slate-950 hover:bg-cyan-300"
          >
            <IconPlus size={15} />
            Tải ảnh mới
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="mt-6 flex gap-6 overflow-x-auto border-b border-white/8 text-xs font-semibold">
        {tabs.map((t) => {
          const active = tab === t.key;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className={`border-b-2 pb-3 whitespace-nowrap transition-colors ${
                active
                  ? "border-cyan-400 text-white"
                  : "border-transparent text-slate-400 hover:text-slate-200"
              }`}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      {/* Filter Toolbar */}
      <div className={`${card} mt-5 flex flex-wrap items-center justify-between gap-3 p-3.5`}>
        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={testType}
            onChange={(e) => setTestType(e.target.value)}
            aria-label="Loại xét nghiệm"
            className={selectCls}
          >
            <option value="all">Loại xét nghiệm (Tất cả)</option>
            <option value="HER2">HER2</option>
            <option value="ALK">ALK</option>
            <option value="BCR-ABL1">BCR-ABL1</option>
            <option value="ROS1">ROS1</option>
          </select>

          <select
            value={sortOrder}
            onChange={(e) => setSortOrder(e.target.value as "newest" | "oldest")}
            aria-label="Ngày tải lên"
            className={selectCls}
          >
            <option value="newest">Ngày tải lên (Gần nhất)</option>
            <option value="oldest">Ngày tải lên (Cũ nhất)</option>
          </select>

          <select
            value={minConfidence}
            onChange={(e) => setMinConfidence(e.target.value)}
            aria-label="Độ tin cậy AI"
            className={selectCls}
          >
            <option value="0">Độ tin cậy AI (Tất cả)</option>
            <option value="95">Trên 95% tin cậy</option>
            <option value="98">Trên 98% tin cậy</option>
          </select>
        </div>

        <button
          type="button"
          onClick={handleExportCsv}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-white/10 bg-[#09111f] px-3.5 text-xs font-semibold text-slate-300 hover:border-white/25 hover:text-white"
        >
          <IconDownload size={14} />
          Xuất danh sách
        </button>
      </div>

      {/* Cases Table */}
      <div className={`${card} mt-5 overflow-hidden`}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[740px] text-left">
            <thead>
              <tr className="border-b border-white/5 text-[10px] tracking-[0.15em] text-slate-500">
                <th className="px-5 py-4 font-medium">MÃ HỒ SƠ</th>
                <th className="px-4 py-4 font-medium">TÊN BỆNH NHÂN</th>
                <th className="px-4 py-4 font-medium">LOẠI XÉT NGHIỆM</th>
                <th className="px-4 py-4 font-medium">TÍN HIỆU PHÁT HIỆN</th>
                <th className="px-4 py-4 font-medium">TRẠNG THÁI</th>
                <th className="px-5 py-4 text-right font-medium">THAO TÁC</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-5 py-12 text-center text-xs text-slate-500">
                    Không tìm thấy ca xét nghiệm phù hợp.
                  </td>
                </tr>
              ) : (
                rows.map((c) => {
                  const meta = CASE_STATUS_META[c.status];
                  return (
                    <tr
                      key={c.id}
                      className="border-b border-white/5 transition-colors last:border-b-0 hover:bg-white/[0.02]"
                    >
                      <td className="px-5 py-4 text-xs font-bold text-white">{c.code}</td>
                      <td className="px-4 py-4 text-sm text-slate-200">{c.patientName}</td>
                      <td className="px-4 py-4">
                        <span className="rounded-md border border-white/10 bg-white/5 px-2.5 py-0.5 text-[11px] font-medium text-slate-300">
                          {c.testType}
                        </span>
                      </td>
                      <td className="px-4 py-4 text-xs text-slate-300">
                        {c.confidence.toFixed(1)}% tin cậy
                      </td>
                      <td className="px-4 py-4">
                        <span className="inline-flex items-center gap-1.5 text-xs font-medium">
                          <span className={`size-1.5 rounded-full ${meta.dot}`} />
                          <span
                            className={
                              c.status === "completed"
                                ? "text-emerald-400"
                                : c.status === "analyzing"
                                  ? "text-cyan-400"
                                  : "text-amber-400"
                            }
                          >
                            {meta.label}
                          </span>
                        </span>
                      </td>
                      <td className="px-5 py-4 text-right">
                        <Link
                          to={`/cases/${c.id}`}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-cyan-400 hover:text-cyan-300"
                        >
                          Xem & Hiệu chỉnh
                          <IconArrowUpRight size={14} />
                        </Link>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <UploadModal open={uploadOpen} onOpenChange={setUploadOpen} onCreated={handleCreated} />
    </div>
  );
}
