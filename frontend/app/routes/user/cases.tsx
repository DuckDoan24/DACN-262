import { IconArrowUpRight, IconPlus, IconSearch } from "@tabler/icons-react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router";

import { Pagination } from "@/components/ui/pagination";
import UploadModal from "@/components/user/UploadModal";
import {
  CASE_STATUS_LABEL,
  casesApi,
  errorMessage,
  getSessionUser,
  TEST_TYPES,
  type CaseItem,
  type CaseStatus,
} from "@/lib/api";
import { formatDate } from "@/lib/format";
import { useDebouncedValue, useDocumentTitle } from "@/lib/hooks";

const card = "rounded-2xl border border-white/8 bg-[#0c1526]";
const selectCls =
  "h-9 rounded-lg border border-white/10 bg-[#09111f] px-3 text-xs text-slate-200 outline-none focus:border-cyan-500/60";

const PER_PAGE = 10;

const STATUS_META: Record<CaseStatus, { dot: string; text: string }> = {
  pending: { dot: "bg-amber-400", text: "text-amber-400" },
  analyzing: { dot: "bg-cyan-400", text: "text-cyan-400" },
  completed: { dot: "bg-emerald-400", text: "text-emerald-400" },
  locked: { dot: "bg-slate-400", text: "text-slate-300" },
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
  const [page, setPage] = useState(1);

  // STT 11: tìm kiếm, lọc, sắp xếp và phân trang đều thực hiện phía server
  const casesQuery = useQuery({
    queryKey: ["cases", { tab, q: debouncedQ, testType, sortOrder, page }],
    queryFn: () =>
      casesApi.listCases({
        status: tab === "all" ? undefined : tab,
        q: debouncedQ || undefined,
        test_type: testType === "all" ? undefined : testType,
        ordering: sortOrder === "oldest" ? "created_at" : "-created_at",
        page,
        per_page: PER_PAGE,
      }),
    placeholderData: keepPreviousData,
  });

  const rows: CaseItem[] = casesQuery.data?.data ?? [];
  const total = casesQuery.data?.meta.total ?? 0;
  const totalPages = casesQuery.data?.meta.total_pages ?? 1;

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
              onChange={(e) => {
                setQ(e.target.value);
                setPage(1);
              }}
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
              onClick={() => {
                setTab(t.key);
                setPage(1);
              }}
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
            onChange={(e) => {
              setTestType(e.target.value);
              setPage(1);
            }}
            aria-label="Loại xét nghiệm"
            className={selectCls}
          >
            <option value="all">Loại xét nghiệm (Tất cả)</option>
            {TEST_TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>

          <select
            value={sortOrder}
            onChange={(e) => {
              setSortOrder(e.target.value as "newest" | "oldest");
              setPage(1);
            }}
            aria-label="Ngày tải lên"
            className={selectCls}
          >
            <option value="newest">Ngày tạo (Mới nhất)</option>
            <option value="oldest">Ngày tạo (Cũ nhất)</option>
          </select>
        </div>

        <span className="text-xs text-slate-500">{total.toLocaleString("en-US")} hồ sơ</span>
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
                <th className="px-4 py-4 font-medium">MÔ TẢ MẪU</th>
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
              {!casesQuery.isPending && rows.length === 0 && !casesQuery.isError && (
                <tr>
                  <td colSpan={6} className="px-5 py-12 text-center text-xs text-slate-500">
                    {isTechnician
                      ? "Chưa có ca xét nghiệm nào. Bấm “Tải ảnh mới” để tạo hồ sơ đầu tiên."
                      : "Danh sách trống."}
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
                    <td className="px-5 py-4 text-xs font-bold text-white">{c.name}</td>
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
                        <span className={meta.text}>{CASE_STATUS_LABEL[c.status]}</span>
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
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/5 p-4">
          <div className="text-[11px] text-slate-500">
            Trang {page}/{totalPages}
          </div>
          <Pagination page={page} totalPages={totalPages} onChange={setPage} />
        </div>
      </div>

      <UploadModal open={uploadOpen} onOpenChange={setUploadOpen} />
    </div>
  );
}
