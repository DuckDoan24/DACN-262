import {
  IconChevronRight,
  IconDatabase,
  IconPhoto,
  IconPlus,
  IconSettings,
  IconSparkles,
  IconUser,
} from "@tabler/icons-react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";

import { adminApi, errorMessage, type AuditLog } from "@/lib/api";
import { formatDate, initials, splitDateTime } from "@/lib/format";
import { useDocumentTitle } from "@/lib/hooks";

const card = "rounded-2xl border border-white/8 bg-[#0f1829]";

function inferLevel(action: string): { label: "Warning" | "Info"; cls: string } {
  if (/khóa|xóa|cập nhật tham số|warning|lỗi|failed/i.test(action)) {
    return {
      label: "Warning",
      cls: "border-amber-500/30 bg-amber-500/10 text-amber-400",
    };
  }
  return {
    label: "Info",
    cls: "border-cyan-500/30 bg-cyan-500/10 text-cyan-400",
  };
}

function PendingMetric({ label, icon }: { label: string; icon: React.ReactNode }) {
  return (
    <div className={`${card} p-5`}>
      <div className="flex items-start justify-between">
        <span className="text-xs text-slate-400">{label}</span>
        <div className="flex size-8 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-slate-500">
          {icon}
        </div>
      </div>
      <div className="mt-3 text-3xl font-bold text-slate-600">—</div>
      <div className="mt-3 text-[11px] text-slate-500">Chưa có API thống kê</div>
    </div>
  );
}

export default function MonitoringRoute() {
  useDocumentTitle("Giám sát hệ thống - FISH Admin");
  // Số liệu người dùng thật từ Backend (STT 5)
  const userStats = useQuery({
    queryKey: ["admin", "monitoring", "user-stats"],
    queryFn: async () => {
      const [all, active] = await Promise.all([
        adminApi.listUsers({ per_page: 1 }),
        adminApi.listUsers({ per_page: 1, is_active: true }),
      ]);
      return {
        total: all.meta.total,
        active: active.meta.total,
      };
    },
  });

  // 5 nhật ký hoạt động mới nhất từ Backend (STT 10)
  const recentLogs = useQuery({
    queryKey: ["admin", "monitoring", "recent-logs"],
    queryFn: () => adminApi.listAuditLogs({ page: 1, per_page: 5 }),
  });

  const logs: AuditLog[] = recentLogs.data?.data ?? [];
  const totalUsers = userStats.data?.total;
  const activeUsers = userStats.data?.active;

  return (
    <div className="mx-auto max-w-[1094px]">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="text-[11px] font-semibold tracking-[0.2em] text-cyan-400">
            SYSTEM OVERVIEW / {formatDate(new Date())}
          </div>
          <h1 className="mt-2 text-3xl font-bold md:text-4xl">
            Tổng quan Quản trị Hệ thống ⚙️
          </h1>
          <p className="mt-2 text-sm text-slate-400">
            Theo dõi tài khoản và hoạt động gần đây trên hệ thống.
          </p>
        </div>
        <div
          className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-medium ${
            userStats.isError || recentLogs.isError
              ? "border-rose-500/30 bg-rose-500/10 text-rose-400"
              : "border-emerald-500/30 bg-emerald-500/10 text-emerald-400"
          }`}
        >
          <span
            className={`size-2 rounded-full ${
              userStats.isError || recentLogs.isError ? "bg-rose-400" : "bg-emerald-400"
            }`}
          />
          {userStats.isError || recentLogs.isError ? "Không kết nối được API" : "API quản trị hoạt động"}
        </div>
      </div>

      {/* Thống kê toàn cục */}
      <div className="mt-8 flex items-center justify-between">
        <h2 className="text-sm font-semibold text-white">Thống kê toàn cục</h2>
        <span className="text-xs text-slate-500">Cập nhật theo thời gian thực</span>
      </div>

      <div className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {/* Card 1: Tổng số người dùng (dữ liệu thật) */}
        <div className={`${card} p-5`}>
          <div className="flex items-start justify-between">
            <span className="text-xs text-slate-400">Tổng số người dùng</span>
            <div className="flex size-8 items-center justify-center rounded-lg border border-cyan-500/20 bg-cyan-500/10 text-cyan-400">
              <IconUser size={15} />
            </div>
          </div>
          <div className="mt-3 text-3xl font-bold text-white">
            {totalUsers === undefined ? "—" : totalUsers.toLocaleString("en-US")}
          </div>
          <div className="mt-3 text-xs text-slate-400">
            <span className="font-medium text-emerald-400">
              ↑ {activeUsers === undefined ? "—" : activeUsers.toLocaleString("en-US")}
            </span>{" "}
            đang hoạt động
          </div>
        </div>

        {/*
          Card 2–4: Admin không có quyền gọi /cases (chỉ KTV, CG) và danh sách API chưa có endpoint
          thống kê hệ thống, nên KHÔNG hiển thị số liệu giả. Khi backend bổ sung
          GET /admin/stats (số ảnh đã xử lý, dung lượng volume, trạng thái AI /ai/v1/health),
          chỉ cần thay PendingMetric bằng giá trị thật.
        */}
        <PendingMetric label="Tổng số ảnh FISH đã xử lý" icon={<IconPhoto size={15} />} />
        <PendingMetric label="Dung lượng lưu trữ" icon={<IconDatabase size={15} />} />
        <PendingMetric label="Trạng thái dịch vụ AI" icon={<IconSparkles size={15} />} />
      </div>

      {/* Thao tác nhanh */}
      <div className="mt-8 flex items-center justify-between">
        <h2 className="text-sm font-semibold text-white">Thao tác nhanh</h2>
        <span className="text-xs text-slate-500">Quản lý quyền truy cập và mô hình</span>
      </div>

      <div className="mt-3 grid gap-4 md:grid-cols-2">
        <Link
          to="/users"
          className={`${card} flex items-center gap-4 p-4 transition-colors hover:border-blue-500/35 hover:bg-[#131f35]`}
        >
          <div className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-blue-500/20 bg-blue-500/10 text-blue-400">
            <IconPlus size={18} />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-sm font-semibold text-white">Thêm tài khoản y tế mới</div>
            <div className="mt-0.5 text-xs text-slate-400">Tạo người dùng và phân quyền</div>
          </div>
          <IconChevronRight size={16} className="text-slate-500" />
        </Link>

        <Link
          to="/ai-config"
          className={`${card} flex items-center gap-4 p-4 transition-colors hover:border-blue-500/35 hover:bg-[#131f35]`}
        >
          <div className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-cyan-500/20 bg-cyan-500/10 text-cyan-400">
            <IconSettings size={18} />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-sm font-semibold text-white">Điều chỉnh tham số AI</div>
            <div className="mt-0.5 text-xs text-slate-400">Tối ưu mô hình nhận diện</div>
          </div>
          <IconChevronRight size={16} className="text-slate-500" />
        </Link>
      </div>

      {/* Giám sát hoạt động */}
      <div className="mt-8 flex items-center justify-between">
        <h2 className="text-sm font-semibold text-white">Giám sát hoạt động</h2>
        <Link to="/logs" className="text-xs text-slate-400 hover:text-white">
          Nhật ký hệ thống mới nhất →
        </Link>
      </div>

      <div className={`${card} mt-3 overflow-hidden`}>
        {recentLogs.isError && (
          <p
            role="alert"
            className="border-b border-rose-500/20 bg-rose-500/10 px-5 py-3 text-xs text-rose-300"
          >
            {errorMessage(recentLogs.error)}
          </p>
        )}

        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-left">
            <thead>
              <tr className="border-b border-white/5 text-[10px] tracking-[0.15em] text-slate-500">
                <th className="px-5 py-4 font-medium">THỜI GIAN</th>
                <th className="px-3 py-4 font-medium">NGƯỜI DÙNG</th>
                <th className="px-3 py-4 font-medium">HÀNH ĐỘNG</th>
                <th className="px-5 py-4 text-right font-medium">MỨC ĐỘ</th>
              </tr>
            </thead>
            <tbody>
              {recentLogs.isPending && (
                <tr>
                  <td colSpan={4} className="px-5 py-10 text-center text-xs text-slate-500">
                    Đang tải dữ liệu giám sát...
                  </td>
                </tr>
              )}
              {!recentLogs.isPending && logs.length === 0 && !recentLogs.isError && (
                <tr>
                  <td colSpan={4} className="px-5 py-10 text-center text-xs text-slate-500">
                    Chưa có hoạt động hệ thống nào được ghi nhận.
                  </td>
                </tr>
              )}
              {logs.map((log) => {
                const [d, t] = splitDateTime(log.created_at);
                const level = inferLevel(log.action);
                return (
                  <tr key={log.id} className="border-b border-white/5 last:border-b-0">
                    <td className="px-5 py-3.5 text-xs text-slate-400">
                      {t ? `${t} • ${d}` : d}
                    </td>
                    <td className="px-3 py-3.5">
                      <div className="flex items-center gap-3">
                        <div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-blue-700 to-cyan-600 text-[10px] font-bold text-white">
                          {initials(log.user_name)}
                        </div>
                        <div className="text-sm font-semibold text-white">{log.user_name}</div>
                      </div>
                    </td>
                    <td className="px-3 py-3.5 text-sm text-slate-300">{log.action}</td>
                    <td className="px-5 py-3.5 text-right">
                      <span
                        className={`inline-block rounded-md border px-2.5 py-0.5 text-[11px] font-medium ${level.cls}`}
                      >
                        {level.label}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
