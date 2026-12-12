import {
  IconActivity,
  IconArrowLeft,
  IconFolders,
  IconKey,
  IconLayoutDashboard,
  IconListDetails,
  IconLogout,
  IconSparkles,
  IconUsers,
} from "@tabler/icons-react";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link, Navigate, NavLink, Outlet, useNavigate } from "react-router";

import ChangePasswordModal from "@/components/ChangePasswordModal";
import { authApi, getAccessToken, getSessionUser } from "@/lib/api";
import { initials } from "@/lib/format";

const NAV = [
  { to: "/users", label: "Quản lý người dùng", icon: IconUsers },
  { to: "/admin-cases", label: "Quản lý ca xét nghiệm", icon: IconFolders },
  { to: "/logs", label: "Nhật ký", icon: IconListDetails },
];

export default function AdminShell() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [pwdOpen, setPwdOpen] = useState(false);

  // Chưa đăng nhập thì chuyển về trang đăng nhập; không phải Admin thì về giao diện người dùng.
  if (!getAccessToken()) return <Navigate to="/login" replace />;

  const user = getSessionUser();
  if (user?.role !== "AD") return <Navigate to="/dashboard" replace />;
  const displayName = user?.name || user?.email || "Quản trị viên";

  async function handleLogout() {
    await authApi.logout();
    queryClient.clear();
    navigate("/login", { replace: true });
  }

  return (
    <div className="flex min-h-screen flex-col bg-[#020617] text-slate-100 md:flex-row">
      <aside className="flex shrink-0 flex-col border-b border-white/5 bg-[#050b1a] md:sticky md:top-0 md:h-screen md:w-[250px] md:border-r md:border-b-0">
        <div className="flex items-center gap-3 px-5 py-5 md:px-5">
          <Link to="/" title="Về Landing Page" className="flex items-center gap-3">
            <div className="flex size-10 items-center justify-center rounded-xl bg-blue-600 shadow-[0_0_20px_rgba(37,99,235,0.45)]">
              <IconActivity size={20} />
            </div>
            <div>
              <div className="text-sm font-bold leading-tight">FISH</div>
              <div className="text-[10px] tracking-[0.2em] text-slate-500">ADMIN CONSOLE</div>
            </div>
          </Link>
          <div className="ml-auto flex items-center gap-1.5 md:hidden">
            <button
              type="button"
              onClick={() => setPwdOpen(true)}
              aria-label="Đổi mật khẩu"
              className="flex size-9 items-center justify-center rounded-lg border border-white/10 text-slate-400 hover:text-white"
            >
              <IconKey size={16} />
            </button>
            <button
              type="button"
              onClick={handleLogout}
              aria-label="Đăng xuất"
              className="flex size-9 items-center justify-center rounded-lg border border-white/10 text-slate-400 hover:text-white"
            >
              <IconLogout size={16} />
            </button>
          </div>
        </div>
        <nav className="flex gap-1 overflow-x-auto px-3 pb-3 md:mt-4 md:flex-col md:gap-2 md:px-5 md:pb-0">
          {NAV.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              className={({ isActive }) =>
                `flex shrink-0 items-center gap-3 rounded-lg border px-3 py-2.5 text-sm whitespace-nowrap transition-colors ${
                  isActive
                    ? "border-blue-500/40 bg-blue-500/10 text-white"
                    : "border-transparent text-slate-400 hover:text-white"
                }`
              }
            >
              <Icon size={18} stroke={1.5} />
              {label}
            </NavLink>
          ))}
        </nav>
        <div className="mt-auto hidden border-t border-white/5 p-5 md:block">
          <div className="flex items-center gap-3">
            <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-orange-300 to-orange-700 text-[11px] font-bold">
              {initials(displayName)}
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-xs font-semibold">{displayName}</div>
              <div className="truncate text-[11px] text-slate-500">
                {user?.role_display ?? "System Administrator"}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setPwdOpen(true)}
              aria-label="Đổi mật khẩu"
              title="Đổi mật khẩu"
              className="flex size-8 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-white/5 hover:text-white"
            >
              <IconKey size={16} />
            </button>
            <button
              type="button"
              onClick={handleLogout}
              aria-label="Đăng xuất"
              title="Đăng xuất"
              className="flex size-8 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-white/5 hover:text-white"
            >
              <IconLogout size={16} />
            </button>
          </div>
        </div>
      </aside>
      <main className="min-w-0 flex-1 px-4 py-8 md:px-12">
        <Outlet />
      </main>
      <ChangePasswordModal open={pwdOpen} onOpenChange={setPwdOpen} />
    </div>
  );
}

// Giữ export cũ để các trang Admin không phải đổi import.
export { Pagination } from "@/components/ui/pagination";