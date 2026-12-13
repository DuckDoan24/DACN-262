import { IconFilter, IconSearch, IconTrash } from "@tabler/icons-react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { Pagination } from "@/components/ui/pagination";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  adminApi,
  CASE_STATUS_LABEL,
  errorMessage,
  type AdminCaseItem,
  type CaseStatus,
} from "@/lib/api";
import { formatDate } from "@/lib/format";
import { useDebouncedValue, useDocumentTitle } from "@/lib/hooks";

const PER_PAGE = 10;

const card = "rounded-2xl border border-white/8 bg-[#0f1829]";
const field =
  "h-10 rounded-lg border border-white/10 bg-transparent px-3 text-sm outline-none focus:border-blue-500/60";

const STATUS_STYLE: Record<CaseStatus, string> = {
  pending: "border-amber-500/30 bg-amber-500/10 text-amber-400",
  analyzing: "border-cyan-500/30 bg-cyan-500/10 text-cyan-400",
  completed: "border-emerald-500/30 bg-emerald-500/10 text-emerald-400",
  locked: "border-slate-500/30 bg-slate-500/10 text-slate-300",
};

export default function AdminCasesRoute() {
  useDocumentTitle("Quản lý ca xét nghiệm - FISH Admin");
  const queryClient = useQueryClient();

  const [q, setQ] = useState("");
  const [status, setStatus] = useState<"all" | CaseStatus>("all");
  const [page, setPage] = useState(1);
  const debouncedQ = useDebouncedValue(q.trim());

  const [target, setTarget] = useState<AdminCaseItem | null>(null);
  const [actionError, setActionError] = useState("");
  const [notice, setNotice] = useState("");

  const casesQuery = useQuery({
    queryKey: ["admin", "cases", { q: debouncedQ, status, page }],
    queryFn: () =>
      adminApi.listCases({
        q: debouncedQ || undefined,
        status: status === "all" ? undefined : status,
        page,
        per_page: PER_PAGE,
      }),
    placeholderData: keepPreviousData,
  });

  const rows = casesQuery.data?.data ?? [];
  const total = casesQuery.data?.meta.total ?? 0;
  const totalPages = casesQuery.data?.meta.total_pages ?? 1;
  const from = total === 0 ? 0 : (page - 1) * PER_PAGE + 1;
  const to = (page - 1) * PER_PAGE + rows.length;

  const deleteMutation = useMutation({
    mutationFn: (id: number) => adminApi.deleteCase(id),
    onSuccess: (_, id) => {
      const deleted = target;
      setTarget(null);
      setActionError("");
      setNotice(`Đã xóa ca ${deleted?.name ?? `#${id}`}.`);
      // Xóa phần tử cuối của trang cuối thì lùi về trang trước
      if (rows.length === 1 && page > 1) setPage(page - 1);
      void queryClient.invalidateQueries({ queryKey: ["admin", "cases"] });
      void queryClient.invalidateQueries({ queryKey: ["cases"] });
    },
    onError: (err) => setActionError(errorMessage(err)),
  });

  function openDelete(c: AdminCaseItem) {
    setNotice("");
    setActionError("");
    setTarget(c);
  }

  return (
    <div className="mx-auto max-w-[1086px]">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="text-[11px] font-semibold tracking-[0.2em] text-slate-400">
            CASE MANAGEMENT / {formatDate(new Date())}
          </div>
          <h1 className="mt-2 text-3xl font-bold md:text-4xl">Quản lý Ca xét nghiệm</h1>
          <p className="mt-2 text-sm text-slate-400">
            Xem toàn bộ ca xét nghiệm trong hệ thống và xóa các hồ sơ không còn cần thiết.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setQ("");
            setStatus("all");
            setPage(1);
          }}
          className="flex items-center gap-2 rounded-lg border border-white/10 px-4 py-2.5 text-xs font-semibold hover:bg-white/5"
        >
          <IconFilter size={12} /> Xóa bộ lọc
        </button>
      </div>

      <div className={`${card} mt-8 grid gap-4 p-4 md:grid-cols-[1fr_220px]`}>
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
              placeholder="Tìm theo mã mẫu hoặc mô tả..."
              className={`${field} w-full pl-9 placeholder:text-slate-500`}
            />
          </div>
        </label>
        <label className="block">
          <div className="mb-2 text-[10px] tracking-[0.15em] text-slate-500">TRẠNG THÁI</div>
          <select
            value={status}
            onChange={(e) => {
              setStatus(e.target.value as "all" | CaseStatus);
              setPage(1);
            }}
            className={`${field} w-full bg-[#0f1829]`}
          >
            <option value="all">Tất cả</option>
            {(Object.keys(CASE_STATUS_LABEL) as CaseStatus[]).map((st) => (
              <option key={st} value={st}>
                {CASE_STATUS_LABEL[st]}
              </option>
            ))}
          </select>
        </label>
      </div>

      {notice && (
        <p
          role="status"
          className="mt-4 rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-300"
        >
          {notice}
        </p>
      )}

      <div className={`${card} mt-6 overflow-hidden`}>
        <div className="flex items-center justify-between border-b border-white/5 p-5">
          <div className="text-sm font-semibold">Danh sách ca xét nghiệm</div>
          <div className="text-xs text-slate-500">{total.toLocaleString("en-US")} ca</div>
        </div>

        {casesQuery.isError && (
          <p
            role="alert"
            className="border-b border-rose-500/20 bg-rose-500/10 px-5 py-3 text-xs text-rose-300"
          >
            {errorMessage(casesQuery.error)}
          </p>
        )}

        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] text-left">
            <thead>
              <tr className="border-b border-white/5 text-[10px] tracking-[0.15em] text-slate-500">
                <th className="px-5 py-4 font-medium">MÃ MẪU</th>
                <th className="px-3 py-4 font-medium">LOẠI XN</th>
                <th className="px-3 py-4 font-medium">NGÀY LẤY MẪU</th>
                <th className="px-3 py-4 font-medium">SỐ ẢNH</th>
                <th className="px-3 py-4 font-medium">NGƯỜI TẠO</th>
                <th className="px-3 py-4 font-medium">TRẠNG THÁI</th>
                <th className="px-5 py-4 text-right font-medium">THAO TÁC</th>
              </tr>
            </thead>
            <tbody>
              {casesQuery.isPending && (
                <tr>
                  <td colSpan={7} className="px-5 py-10 text-center text-xs text-slate-500">
                    Đang tải...
                  </td>
                </tr>
              )}
              {!casesQuery.isPending && rows.length === 0 && !casesQuery.isError && (
                <tr>
                  <td colSpan={7} className="px-5 py-10 text-center text-xs text-slate-500">
                    Không có ca xét nghiệm phù hợp.
                  </td>
                </tr>
              )}
              {rows.map((c) => (
                <tr key={c.id} className="border-b border-white/5">
                  <td className="px-5 py-3.5">
                    <div className="text-sm font-semibold">{c.name}</div>
                    <div className="text-[11px] text-slate-500">
                      Tạo {formatDate(c.created_at)}
                    </div>
                  </td>
                  <td className="px-3 text-sm text-slate-300">{c.test_type}</td>
                  <td className="px-3 text-sm text-slate-400">
                    {c.sample_date ? formatDate(c.sample_date) : "—"}
                  </td>
                  <td className="px-3 text-sm text-slate-400">{c.image_count ?? "—"}</td>
                  <td className="px-3 text-sm text-slate-400">{c.created_by_name ?? "—"}</td>
                  <td className="px-3">
                    <span
                      className={`inline-flex rounded-full border px-2.5 py-1 text-[11px] font-semibold ${STATUS_STYLE[c.status]}`}
                    >
                      {CASE_STATUS_LABEL[c.status]}
                    </span>
                  </td>
                  <td className="px-5 text-right">
                    <button
                      type="button"
                      onClick={() => openDelete(c)}
                      title="Xóa ca xét nghiệm"
                      aria-label={`Xóa ca ${c.name}`}
                      className="inline-flex size-8 items-center justify-center rounded-lg text-slate-500 hover:bg-rose-500/10 hover:text-rose-400 disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-slate-500"
                    >
                      <IconTrash size={16} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 p-5">
          <div className="text-[11px] text-slate-500">
            Hiển thị {from}–{to} trong tổng số {total.toLocaleString("en-US")} ca
          </div>
          <Pagination page={page} totalPages={totalPages} onChange={setPage} />
        </div>
      </div>

      {/* Xác nhận xóa */}
      <Dialog
        open={target !== null}
        onOpenChange={(open) => {
          if (!open && !deleteMutation.isPending) setTarget(null);
        }}
      >
        <DialogContent
          overlayClassName="bg-[#020617]/80 backdrop-blur-[8px]"
          className="max-w-[440px] rounded-2xl border border-white/10 bg-[#0f1829] text-slate-100"
        >
          <DialogHeader>
            <DialogTitle className="text-lg font-bold text-white">Xóa ca xét nghiệm?</DialogTitle>
            <DialogDescription className="text-xs leading-relaxed text-slate-400">
              Ca <b className="text-slate-200">{target?.name}</b> cùng toàn bộ ảnh, tế bào, đốm tín
              hiệu và báo cáo liên quan sẽ bị xóa vĩnh viễn. Không thể hoàn tác.
            </DialogDescription>
          </DialogHeader>
          {actionError && (
            <p role="alert" className="text-xs text-rose-400">
              {actionError}
            </p>
          )}
          <div className="mt-2 flex justify-end gap-2">
            <button
              type="button"
              disabled={deleteMutation.isPending}
              onClick={() => setTarget(null)}
              className="h-9 rounded-lg border border-white/10 px-4 text-xs font-semibold text-slate-300 hover:bg-white/5"
            >
              Hủy
            </button>
            <button
              type="button"
              disabled={deleteMutation.isPending}
              onClick={() => target && deleteMutation.mutate(target.id)}
              className="h-9 rounded-lg bg-rose-600 px-4 text-xs font-semibold text-white hover:bg-rose-500 disabled:opacity-60"
            >
              {deleteMutation.isPending ? "Đang xóa..." : "Xóa ca"}
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}