import { IconDownload, IconFilter, IconSearch } from "@tabler/icons-react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { Pagination } from "@/components/admin/AdminShell";
import { adminApi, errorMessage } from "@/lib/api";
import { formatDate, initials, splitDateTime } from "@/lib/format";
import { useDebouncedValue, useDocumentTitle } from "@/lib/hooks";

const PER_PAGE = 10;

type Range = "all" | "today" | "7d" | "30d";

/** Mốc bắt đầu của khoảng thời gian (ISO) gửi lên tham số `from` của API. */
function rangeStart(range: Range): string | undefined {
  const now = new Date();
  if (range === "today") {
    now.setHours(0, 0, 0, 0);
    return now.toISOString();
  }
  if (range === "7d" || range === "30d") {
    now.setDate(now.getDate() - (range === "7d" ? 7 : 30));
    return now.toISOString();
  }
  return undefined;
}

const card = "rounded-2xl border border-white/8 bg-[#0f1829]";
const field =
  "h-10 rounded-lg border border-white/10 bg-transparent px-3 text-sm outline-none focus:border-blue-500/60";

export default function LogsRoute() {
  useDocumentTitle("Nhật ký hoạt động - FISH Admin");
  const [q, setQ] = useState("");
  const [range, setRange] = useState<Range>("all");
  const [page, setPage] = useState(1);
  const debouncedQ = useDebouncedValue(q.trim());
  const [userId, setUserId] = useState("");

  // Danh sách tài khoản cho bộ lọc "theo tài khoản cụ thể" (UC Theo dõi hoạt động, bước 3)
  const usersQuery = useQuery({
    queryKey: ["admin", "users", "log-filter"],
    queryFn: () => adminApi.listUsers({ per_page: 100 }),
    staleTime: 60_000,
  });

  // STT 10: lọc theo từ khóa hành động + khoảng thời gian, phân trang phía server
  const logs = useQuery({
    queryKey: ["admin", "audit-logs", { q: debouncedQ, range, userId, page }],
    queryFn: () =>
      adminApi.listAuditLogs({
        action: debouncedQ,
        user_id: userId ? Number(userId) : undefined,
        from: rangeStart(range),
        page,
        per_page: PER_PAGE,
      }),
    placeholderData: keepPreviousData,
  });

  const rows = logs.data?.data ?? [];
  const total = logs.data?.meta.total ?? 0;
  const totalPages = logs.data?.meta.total_pages ?? 1;
  const from = total === 0 ? 0 : (page - 1) * PER_PAGE + 1;
  const to = (page - 1) * PER_PAGE + rows.length;

  function handleExportCsv() {
    if (!rows.length) return;
    const esc = (v: string) => `"${v.replaceAll('"', '""')}"`;
    const header = ["ID", "Thoi gian", "Nguoi dung", "Hanh dong"].join(",");
    const body = rows.map((r) => [r.id, r.created_at, r.user_name, r.action].map((v) => esc(String(v))).join(","));
    const blob = new Blob(["\uFEFF" + [header, ...body].join("\n")], {
      type: "text/csv;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `audit_logs_page_${page}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="mx-auto max-w-[1086px]">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="text-[11px] font-semibold tracking-[0.2em] text-slate-400">
            AUDIT LOGS / {formatDate(new Date())}
          </div>
          <h1 className="mt-2 text-3xl font-bold md:text-4xl">Nhật ký Hoạt động Hệ thống</h1>
          <p className="mt-2 text-sm text-slate-400">
            Theo dõi và kiểm tra toàn bộ hoạt động bảo mật trong hệ thống FISH Diagnostic.
          </p>
        </div>
        <div className="flex gap-3">
          <button
            type="button"
            onClick={() => {
              setQ("");
              setRange("all");
              setUserId("");
              setPage(1);
            }}
            className="flex items-center gap-2 rounded-lg border border-white/10 px-4 py-2.5 text-xs font-semibold hover:bg-white/5"
          >
            <IconFilter size={12} /> Xóa bộ lọc
          </button>
          <button
            type="button"
            disabled={!rows.length}
            onClick={handleExportCsv}
            className="flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-xs font-semibold shadow-[0_0_20px_rgba(37,99,235,0.4)] hover:bg-blue-500 disabled:opacity-50"
          >
            <IconDownload size={12} /> Xuất trang hiện tại (CSV)
          </button>
        </div>
      </div>

      <div className={`${card} mt-8 grid gap-4 p-4 md:grid-cols-[1fr_220px_190px]`}>
        <label className="block">
          <div className="mb-2 text-[10px] tracking-[0.15em] text-slate-500">TỪ KHÓA</div>
          <div className="relative">
            <IconSearch
              size={13}
              className="absolute top-1/2 left-3 -translate-y-1/2 text-slate-500"
            />
            <input
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setPage(1);
              }}
              placeholder="Tìm theo nội dung hành động..."
              className={`${field} w-full pl-9 placeholder:text-slate-500`}
            />
          </div>
        </label>
        <label className="block">
          <div className="mb-2 text-[10px] tracking-[0.15em] text-slate-500">TÀI KHOẢN</div>
          <select
            value={userId}
            onChange={(e) => {
              setUserId(e.target.value);
              setPage(1);
            }}
            className={`${field} w-full bg-[#0f1829]`}
          >
            <option value="">Tất cả tài khoản</option>
            {(usersQuery.data?.data ?? []).map((u) => (
              <option key={u.id} value={u.id}>
                {u.name} ({u.email})
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <div className="mb-2 text-[10px] tracking-[0.15em] text-slate-500">THỜI GIAN</div>
          <select
            value={range}
            onChange={(e) => {
              setRange(e.target.value as Range);
              setPage(1);
            }}
            className={`${field} w-full bg-[#0f1829]`}
          >
            <option value="all">Tất cả</option>
            <option value="today">Hôm nay</option>
            <option value="7d">7 ngày qua</option>
            <option value="30d">30 ngày qua</option>
          </select>
        </label>
      </div>

      <div className={`${card} mt-6 overflow-hidden`}>
        <div className="flex items-center justify-between border-b border-white/5 p-5">
          <div className="text-sm font-semibold">Nhật ký hệ thống</div>
          <div className="text-xs text-slate-500">
            {total.toLocaleString("en-US")} bản ghi phù hợp
          </div>
        </div>

        {logs.isError && (
          <p role="alert" className="border-b border-rose-500/20 bg-rose-500/10 px-5 py-3 text-xs text-rose-300">
            {errorMessage(logs.error)}
          </p>
        )}

        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-left">
            <thead>
              <tr className="border-b border-white/5 text-[10px] tracking-[0.15em] text-slate-500">
                <th className="px-5 py-4 font-medium">THỜI GIAN</th>
                <th className="px-3 py-4 font-medium">NGƯỜI DÙNG</th>
                <th className="px-5 py-4 font-medium">HÀNH ĐỘNG</th>
              </tr>
            </thead>
            <tbody>
              {logs.isPending && (
                <tr>
                  <td colSpan={3} className="px-5 py-10 text-center text-xs text-slate-500">
                    Đang tải...
                  </td>
                </tr>
              )}
              {!logs.isPending && rows.length === 0 && !logs.isError && (
                <tr>
                  <td colSpan={3} className="px-5 py-10 text-center text-xs text-slate-500">
                    Không có bản ghi phù hợp.
                  </td>
                </tr>
              )}
              {rows.map((r) => {
                const [d, t] = splitDateTime(r.created_at);
                return (
                  <tr key={r.id} className="border-b border-white/5">
                    <td className="px-5 py-3.5 text-sm leading-5 text-slate-400">
                      <div className="text-slate-300">{d}</div>
                      {t}
                    </td>
                    <td className="px-3">
                      <div className="flex items-center gap-3">
                        <div className="flex size-8 items-center justify-center rounded-full bg-gradient-to-br from-blue-700 to-cyan-600 text-[10px] font-bold">
                          {initials(r.user_name)}
                        </div>
                        <div className="text-sm font-semibold">{r.user_name}</div>
                      </div>
                    </td>
                    <td className="px-5 text-sm text-slate-200">{r.action}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 p-5">
          <div className="text-[11px] text-slate-500">
            Hiển thị {from}–{to} trong tổng số {total.toLocaleString("en-US")} bản ghi
          </div>
          <Pagination page={page} totalPages={totalPages} onChange={setPage} />
        </div>
      </div>
    </div>
  );
}
