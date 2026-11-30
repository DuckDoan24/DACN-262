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
            Hệ thống hoạt động ổn định. Máy chủ AI đang sẵn sàng.
          </p>
        </div>
        <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-1.5 text-xs font-medium text-emerald-400">
          <span className="size-2 rounded-full bg-emerald-400" />
          All systems operational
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

        {/* Card 2: Tổng số ảnh FISH đã xử lý (chờ Module 3-4 / AI) */}
        <div className={`${card} p-5`}>
          <div className="flex items-start justify-between">
            <span className="text-xs text-slate-400">Tổng số ảnh FISH đã xử lý</span>
            <div className="flex size-8 items-center justify-center rounded-lg border border-cyan-500/20 bg-cyan-500/10 text-cyan-400">
              <IconPhoto size={15} />
            </div>
          </div>
          <div className="mt-3 text-3xl font-bold text-white">248,642</div>
          <div className="mt-3 text-xs text-slate-400">
            <span className="font-medium text-emerald-400">↑ 12.5%</span> trong 30 ngày{" "}
            <span className="text-[10px] text-slate-500">(mẫu)</span>
          </div>
        </div>

        {/* Card 3: Dung lượng lưu trữ */}
        <div className={`${card} p-5`}>
          <div className="flex items-start justify-between">
            <span className="text-xs text-slate-400">Dung lượng lưu trữ</span>
            <div className="flex size-8 items-center justify-center rounded-lg border border-cyan-500/20 bg-cyan-500/10 text-cyan-400">
              <IconDatabase size={15} />
            </div>
          </div>
          <div className="mt-3 text-3xl font-bold text-white">8.5 TB</div>
          <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
            <div className="h-full w-[85%] rounded-full bg-blue-500" />
          </div>
          <div className="mt-2 flex items-center justify-between text-[11px]">
            <span className="text-slate-500">Đã sử dụng</span>
            <span className="font-medium text-slate-300">85% / 10 TB</span>
          </div>
        </div>

        {/* Card 4: Tải máy chủ AI */}
        <div className={`${card} p-5`}>
          <div className="flex items-start justify-between">
            <span className="text-xs text-slate-400">Tải máy chủ AI (GPU Load)</span>
            <div className="flex size-8 items-center justify-center rounded-lg border border-cyan-500/20 bg-cyan-500/10 text-cyan-400">
              <IconSparkles size={15} />
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-1.5">
            <span className="text-3xl font-bold text-white">67%</span>
            <span className="text-xs font-medium text-slate-400">VRAM</span>
          </div>
          <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
            <div className="h-full w-[67%] rounded-full bg-amber-400" />
          </div>
          <div className="mt-2 flex items-center justify-between text-[11px]">
            <span className="text-slate-500">Đang nhận diện tín hiệu</span>
            <span className="font-medium text-amber-400">Ổn định</span>
          </div>
        </div>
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
