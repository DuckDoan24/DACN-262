import {
  IconActivity,
  IconBell,
  IconFileText,
  IconPlus,
} from "@tabler/icons-react";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useNavigate } from "react-router";

import UploadModal from "@/components/user/UploadModal";
import { casesApi, errorMessage, getSessionUser, type CaseItem, type CaseStatus } from "@/lib/api";
import { formatDate, splitDateTime } from "@/lib/format";
import { useDocumentTitle } from "@/lib/hooks";

const card = "rounded-2xl border border-white/8 bg-[#0c1526]";

const STATUS_BADGE: Record<CaseStatus, { label: string; dot: string; cls: string }> = {
  pending: {
    label: "Chờ xử lý",
    dot: "bg-amber-400",
    cls: "border-amber-500/30 bg-amber-500/10 text-amber-300",
  },
  analyzing: {
    label: "Đang phân tích",
    dot: "bg-cyan-400",
    cls: "border-cyan-500/30 bg-cyan-500/10 text-cyan-300",
  },
  completed: {
    label: "Đã hoàn thành",
    dot: "bg-emerald-400",
    cls: "border-emerald-500/30 bg-emerald-500/10 text-emerald-300",
  },
  locked: {
    label: "Đã khóa",
    dot: "bg-slate-400",
    cls: "border-slate-500/30 bg-slate-500/10 text-slate-300",
  },
};

export default function DashboardRoute() {
  useDocumentTitle("Tổng quan Chuyên gia - FISH Diagnostic");
  const navigate = useNavigate();
  const user = getSessionUser();
  const isTechnician = user?.role === "KTV";
  const displayName = user?.name || "bạn";
  const [uploadOpen, setUploadOpen] = useState(false);

  // Danh sách ca gần đây để hiển thị bảng chờ xử lý
  const casesQuery = useQuery({
    queryKey: ["cases", "dashboard-recent"],
    queryFn: () => casesApi.listCases({ per_page: 50, ordering: "-created_at" }),
  });

  // Số liệu thống kê lấy từ meta.total (đúng cả khi có hơn 1 trang dữ liệu)
  const countsQuery = useQuery({
    queryKey: ["cases", "dashboard-counts"],
    queryFn: async () => {
      const count = async (status?: CaseStatus) =>
        (await casesApi.listCases({ status, per_page: 1 })).meta.total;
      const [all, pending, completed] = await Promise.all([
        count(),
        count("pending"),
        count("completed"),
      ]);
      return { all, waiting: pending, done: completed };
    },
  });

  const cases: CaseItem[] = casesQuery.data?.data ?? [];
  const pendingCases = cases.filter((c) => c.status === "pending" || c.status === "analyzing");
  const counts = countsQuery.data;
  const waitingCount = counts?.waiting ?? pendingCases.length;
  const latestCaseId = cases[0]?.id;

  return (
    <div className="mx-auto max-w-[1094px]">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="text-[11px] font-semibold tracking-[0.2em] text-slate-400">
            TỔNG QUAN CHUYÊN GIA
          </div>
          <h1 className="mt-2 text-3xl font-bold text-white md:text-4xl">
            Xin chào, {displayName}! 👋
          </h1>
          <p className="mt-2 text-sm text-slate-400">
            Hôm nay là {formatDate(new Date())}. Hệ thống đang có {waitingCount} ca FISH chờ
            kiểm tra và xác nhận.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Link
            to="/cases"
            aria-label="Thông báo"
            className="flex size-10 items-center justify-center rounded-xl border border-white/10 bg-[#0c1526] text-slate-400 hover:border-cyan-500/40 hover:text-white"
          >
            <IconBell size={17} />
          </Link>
          {!isTechnician && (
            <Link
              to="/reports"
              aria-label="Báo cáo"
              title="Kho báo cáo"
              className="flex size-10 items-center justify-center rounded-xl border border-white/10 bg-[#0c1526] text-slate-400 hover:border-cyan-500/40 hover:text-white"
            >
              <IconFileText size={17} />
            </Link>
          )}
        </div>
      </div>

      {/* Thao tác nhanh */}
      <div className="mt-8 flex items-center justify-between">
        <h2 className="text-sm font-semibold text-white">Thao tác nhanh</h2>
        <span className="text-xs text-slate-500">Truy cập công việc thường dùng</span>
      </div>

      <div className="mt-3 grid gap-4 md:grid-cols-3">
        {isTechnician && (
          <button
            type="button"
            onClick={() => setUploadOpen(true)}
            className={`${card} relative overflow-hidden p-5 text-left transition-colors hover:border-cyan-500/40 hover:bg-[#101c33]`}
          >
            <div className="flex size-9 items-center justify-center rounded-lg border border-cyan-500/25 bg-cyan-500/10 text-cyan-400">
              <IconPlus size={18} />
            </div>
            <div className="mt-5 text-sm font-bold text-white">Tải ảnh FISH lên</div>
            <div className="mt-1 text-xs text-slate-400">Khởi tạo hồ sơ mẫu mới (KTV)</div>
          </button>
        )}

        <Link
          to={latestCaseId ? `/workspace/${latestCaseId}` : "/cases"}
          className={`${card} relative overflow-hidden p-5 transition-colors hover:border-indigo-500/40 hover:bg-[#101c33]`}
        >
          <div className="flex size-9 items-center justify-center rounded-lg border border-indigo-500/25 bg-indigo-500/10 text-indigo-400">
            <IconActivity size={18} />
          </div>
          <div className="mt-5 text-sm font-bold text-white">Vào Không gian phân tích</div>
          <div className="mt-1 text-xs text-slate-400">Tiếp tục công việc đang dở</div>
        </Link>

        {/* Kho báo cáo chỉ dành cho Chuyên gia y tế (UC Xuất báo cáo PDF) */}
        {!isTechnician && (
          <Link
            to="/reports"
            className={`${card} relative overflow-hidden p-5 transition-colors hover:border-emerald-500/40 hover:bg-[#101c33]`}
          >
            <div className="flex size-9 items-center justify-center rounded-lg border border-emerald-500/25 bg-emerald-500/10 text-emerald-400">
              <IconFileText size={18} />
            </div>
            <div className="mt-5 text-sm font-bold text-white">Kho Báo cáo</div>
            <div className="mt-1 text-xs text-slate-400">Xem các báo cáo đã xuất</div>
          </Link>
        )}
      </div>

      {/* Thống kê cá nhân */}
      <div className="mt-8 flex items-center justify-between">
        <h2 className="text-sm font-semibold text-white">Thống kê thực tế</h2>
        <span className="text-xs text-slate-500">
          Tháng {new Date().getMonth() + 1}, {new Date().getFullYear()}
        </span>
      </div>

      <div className="mt-3 grid gap-4 md:grid-cols-3">
        <div className={`${card} p-5`}>
          <div className="text-xs text-slate-400">Ca đã hoàn thành / khóa</div>
          <div className="mt-3 text-3xl font-bold text-white">
            {counts ? counts.done : "—"}
          </div>
          <div className="mt-3 text-xs text-emerald-400">Đồng bộ từ máy chủ</div>
        </div>

        <div className={`${card} p-5`}>
          <div className="text-xs text-slate-400">Ca đang chờ xử lý</div>
          <div className="mt-3 text-3xl font-bold text-white">
            {counts ? counts.waiting : "—"}
          </div>
          <div className="mt-3 text-xs text-amber-400">Cần xử lý</div>
        </div>

        <div className={`${card} p-5`}>
          <div className="text-xs text-slate-400">Tổng số hồ sơ trên hệ thống</div>
          <div className="mt-3 text-3xl font-bold text-white">
            {counts ? counts.all : "—"}
          </div>
          <div className="mt-3 text-xs text-cyan-400">Dữ liệu trực tiếp</div>
        </div>
      </div>

      {/* Danh sách việc cần làm */}
      <div className="mt-8 flex items-center justify-between">
        <h2 className="text-sm font-semibold text-white">Danh sách việc cần làm</h2>
        <span className="text-xs text-slate-500">{waitingCount} ca đang chờ xử lý</span>
      </div>

      <div className={`${card} mt-3 overflow-hidden`}>
        {casesQuery.isError && (
          <p className="border-b border-rose-500/20 bg-rose-500/10 px-6 py-3 text-xs text-rose-300">
            {errorMessage(casesQuery.error)}
          </p>
        )}
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-left">
            <thead>
              <tr className="border-b border-white/5 text-[10px] tracking-[0.15em] text-slate-500">
                <th className="px-6 py-4 font-medium">MÃ HỒ SƠ / MÔ TẢ</th>
                <th className="px-4 py-4 font-medium">NGÀY TẠO</th>
                <th className="px-4 py-4 font-medium">TRẠNG THÁI</th>
                <th className="px-6 py-4 text-right font-medium">THAO TÁC</th>
              </tr>
            </thead>
            <tbody>
              {casesQuery.isPending && (
                <tr>
                  <td colSpan={4} className="px-6 py-10 text-center text-xs text-slate-500">
                    Đang tải danh sách ca...
                  </td>
                </tr>
              )}
              {!casesQuery.isPending && pendingCases.length === 0 && (
                <tr>
                  <td colSpan={4} className="px-6 py-10 text-center text-xs text-slate-500">
                    Chưa có ca nào đang chờ xử lý. Hãy bấm &quot;Tải ảnh FISH lên&quot; để tạo ca mới.
                  </td>
                </tr>
              )}
              {pendingCases.map((c) => {
                const meta = STATUS_BADGE[c.status];
                const [d, t] = splitDateTime(c.created_at);
                return (
                  <tr key={c.id} className="border-b border-white/5 last:border-b-0">
                    <td className="px-6 py-4">
                      <div className="text-sm font-semibold text-white">{c.name}</div>
                      <div className="text-[11px] text-slate-500">
                        {c.description || c.test_type || "Chưa có mô tả"}
                      </div>
                    </td>
                    <td className="px-4 py-4 text-xs text-slate-400">
                      {d} {t ? `· ${t}` : ""}
                    </td>
                    <td className="px-4 py-4">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${meta.cls}`}
                      >
                        <span className={`size-1.5 rounded-full ${meta.dot}`} />
                        {meta.label}
                      </span>
                    </td>
                    <td className="px-6 py-4 text-right">
                      <Link
                        to={`/cases/${c.id}`}
                        className="inline-flex items-center rounded-lg border border-cyan-500/35 bg-cyan-500/10 px-3.5 py-1.5 text-xs font-semibold text-cyan-300 transition-colors hover:bg-cyan-500/20"
                      >
                        Xem & Hiệu chỉnh
                      </Link>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <UploadModal
        open={uploadOpen}
        onOpenChange={setUploadOpen}
        onCreated={(created) => navigate(`/cases/${created.id}`)}
      />
    </div>
  );
}
