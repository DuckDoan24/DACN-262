import { IconArrowUpRight, IconPlus, IconSearch } from "@tabler/icons-react";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router";

import UploadModal from "@/components/user/UploadModal";
import { casesApi, errorMessage, getSessionUser, type CaseItem, type CaseStatus } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { useDebouncedValue, useDocumentTitle } from "@/lib/hooks";

const card = "rounded-2xl border border-white/8 bg-[#0c1526]";
const selectCls =
  "h-9 rounded-lg border border-white/10 bg-[#09111f] px-3 text-xs text-slate-200 outline-none focus:border-cyan-500/60";

const STATUS_META: Record<CaseStatus, { label: string; dot: string; text: string }> = {
  pending: { label: "Chờ xử lý", dot: "bg-amber-400", text: "text-amber-400" },
  analyzing: { label: "Đang phân tích", dot: "bg-cyan-400", text: "text-cyan-400" },
  completed: { label: "Đã hoàn thành", dot: "bg-emerald-400", text: "text-emerald-400" },
  locked: { label: "Đã khóa", dot: "bg-slate-400", text: "text-slate-300" },
};

export default function MyCasesRoute() {
  useDocumentTitle("Quản lý Ca xét nghiệm - FISH Diagnostic");
  const isTechnician = getSessionUser()?.role === "KTV";
  const [tab, setTab] = useState<"all" | CaseStatus>("all");
  const [q, setQ] = useState("");
  const debouncedQ = useDebouncedValue(q.trim());
  const [testType, setTestType] = useState("all");
  const [sortOrder, setSortOrder] = useState<"newest" | "oldest">("newest");
  const [uploadOpen, setUploadOpen] = useState(false);

  const casesQuery = useQuery({
    queryKey: ["cases", { status: tab === "all" ? undefined : tab, q: debouncedQ }],
    queryFn: () =>
      casesApi.listCases({
        ...(tab !== "all" ? { status: tab } : {}),
        ...(debouncedQ ? { q: debouncedQ } : {}),
      }),
  });

  const allCases: CaseItem[] = casesQuery.data ?? [];
  const filtered = allCases.filter((c) => (testType === "all" ? true : c.test_type === testType));
  const rows = sortOrder === "oldest" ? [...filtered].reverse() : filtered;

  const tabs: { key: "all" | CaseStatus; label: string }[] = [
    { key: "all", label: "Tất cả ca" },
    { key: "pending", label: "Chờ xử lý" },
    { key: "analyzing", label: "Đang phân tích" },
    { key: "completed", label: "Đã hoàn thành" },
    { key: "locked", label: "Đã khóa" },
  ];

  return (
    <div className="mx-auto max-w-[1094px]">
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
              placeholder="Tìm theo mã hồ sơ hoặc mô tả..."
              className="h-10 w-full rounded-xl border border-white/10 bg-[#0c1526] pr-3 pl-9 text-xs text-slate-100 outline-none placeholder:text-slate-500 focus:border-cyan-500/60"
            />
          </div>
          {isTechnician && (
            <button
              type="button"
              onClick={() => setUploadOpen(true)}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-[#67e8f9] px-4 text-xs font-semibold text-slate-950 hover:bg-cyan-300"
            >
              <IconPlus size={15} />
              Tải ảnh mới
            </button>
          )}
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
            <option value="newest">Ngày tạo (Mới nhất)</option>
            <option value="oldest">Ngày tạo (Cũ nhất)</option>
          </select>
        </div>

        <span className="text-xs text-slate-500">{rows.length} hồ sơ</span>
      </div>

      {/* Table */}
      <div className={`${card} mt-5 overflow-hidden`}>
        {casesQuery.isError && (
          <p className="border-b border-rose-500/20 bg-rose-500/10 px-5 py-3 text-xs text-rose-300">
            {errorMessage(casesQuery.error)}
          </p>
        )}
        <div className="overflow-x-auto">
          <table className="w-full min-w-[740px] text-left">
            <thead>
              <tr className="border-b border-white/5 text-[10px] tracking-[0.15em] text-slate-500">
                <th className="px-5 py-4 font-medium">MÃ HỒ SƠ</th>
                <th className="px-4 py-4 font-medium">MÔ TẢ / BỆNH NHÂN</th>
                <th className="px-4 py-4 font-medium">LOẠI XÉT NGHIỆM</th>
                <th className="px-4 py-4 font-medium">SỐ ẢNH</th>
                <th className="px-4 py-4 font-medium">TRẠNG THÁI</th>
                <th className="px-5 py-4 text-right font-medium">THAO TÁC</th>
              </tr>
            </thead>
            <tbody>
              {casesQuery.isPending && (
                <tr>
                  <td colSpan={6} className="px-5 py-12 text-center text-xs text-slate-500">
                    Đang tải dữ liệu...
                  </td>
                </tr>
              )}
              {!casesQuery.isPending && rows.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-5 py-12 text-center text-xs text-slate-500">
                    Chưa có ca xét nghiệm nào. Bấm &quot;Tải ảnh mới&quot; để tạo hồ sơ đầu tiên.
                  </td>
                </tr>
              )}
              {rows.map((c) => {
                const meta = STATUS_META[c.status];
                return (
                  <tr
                    key={c.id}
                    className="border-b border-white/5 transition-colors last:border-b-0 hover:bg-white/[0.02]"
                  >
                    <td className="px-5 py-4 text-xs font-bold text-white">{c.case_code || c.name}</td>
                    <td className="px-4 py-4 text-sm text-slate-200">
                      {c.description || "Chưa có mô tả"}
                    </td>
                    <td className="px-4 py-4">
                      <span className="rounded-md border border-white/10 bg-white/5 px-2.5 py-0.5 text-[11px] font-medium text-slate-300">
                        {c.test_type || "FISH"}
                      </span>
                    </td>
                    <td className="px-4 py-4 text-xs text-slate-300">{c.images.length} ảnh</td>
                    <td className="px-4 py-4">
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium">
                        <span className={`size-1.5 rounded-full ${meta.dot}`} />
                        <span className={meta.text}>{meta.label}</span>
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
              })}
            </tbody>
          </table>
        </div>
      </div>

      <UploadModal open={uploadOpen} onOpenChange={setUploadOpen} />
    </div>
  );
}
