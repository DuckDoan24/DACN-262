import {
  IconActivity,
  IconArrowLeft,
  IconChartBar,
  IconFolder,
  IconHome,
  IconKey,
  IconLogout,
} from "@tabler/icons-react";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link, Navigate, NavLink, Outlet, useNavigate } from "react-router";

import ChangePasswordModal from "@/components/ChangePasswordModal";
import { authApi, getAccessToken, getSessionUser, ROLE_LABEL } from "@/lib/api";
import { initials } from "@/lib/format";

const NAV = [
  { to: "/dashboard", label: "Tổng quan", icon: IconHome },
  { to: "/cases", label: "Ca xét nghiệm của tôi", icon: IconFolder },
  { to: "/reports", label: "Báo cáo", icon: IconChartBar },
];

export default function UserShell() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [pwdOpen, setPwdOpen] = useState(false);

  if (!getAccessToken()) return <Navigate to="/login" replace />;

  const user = getSessionUser();
  if (user?.role === "AD") return <Navigate to="/monitoring" replace />;
  const displayName = user?.name || user?.email || "Bác sĩ Minh Anh";
  const roleTitle = user ? (ROLE_LABEL[user.role] ?? user.role_display) : "Chuyên gia y tế";
  const navItems = user?.role === "KTV" ? NAV.filter((item) => item.to !== "/reports") : NAV;

  async function handleLogout() {
    await authApi.logout();
    queryClient.clear();
    navigate("/login", { replace: true });
  }

  return (
    <div className="flex min-h-screen flex-col bg-[#020617] text-slate-100 md:flex-row">
      <aside className="flex shrink-0 flex-col border-b border-white/5 bg-[#040914] md:sticky md:top-0 md:h-screen md:w-[240px] md:border-r md:border-b-0">
        <div className="flex items-center gap-3 px-5 py-5">
          <Link to="/" title="Về Landing Page" className="flex items-center gap-3">
            <div className="flex size-9 items-center justify-center rounded-xl bg-gradient-to-br from-cyan-400 to-blue-600 text-slate-950 shadow-[0_0_20px_rgba(34,211,238,0.35)]">
              <IconActivity size={19} stroke={2.2} />
            </div>
            <div>
              <div className="text-sm font-bold leading-tight text-white">FISH Diagnostic</div>
              <div className="text-[10px] text-slate-500">Medical Intelligence</div>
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

        <nav className="flex gap-1 overflow-x-auto px-3 pb-3 md:mt-3 md:flex-col md:gap-1.5 md:px-4 md:pb-0">
          {navItems.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              className={({ isActive }) =>
                `flex shrink-0 items-center gap-3 rounded-lg border px-3 py-2.5 text-sm whitespace-nowrap transition-colors ${
                  isActive
                    ? "border-cyan-500/35 bg-cyan-500/10 text-white"
                    : "border-transparent text-slate-400 hover:bg-white/5 hover:text-white"
                }`
              }
            >
              <Icon size={17} stroke={1.6} />
              {label}
            </NavLink>
          ))}

          <Link
            to="/"
            className="mt-1 flex shrink-0 items-center gap-3 rounded-lg border border-white/8 px-3 py-2 text-xs text-slate-400 transition-colors hover:border-white/25 hover:text-white"
          >
            <IconArrowLeft size={15} />
            Về Landing Page
          </Link>
        </nav>

        <div className="mt-auto hidden border-t border-white/5 p-4 md:block">
          <div className="flex items-center gap-3">
            <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-cyan-400 to-blue-600 text-[11px] font-bold text-slate-950">
              {initials(displayName)}
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-xs font-semibold text-white">{displayName}</div>
              <div className="truncate text-[11px] text-slate-500">{roleTitle}</div>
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

      <main className="min-w-0 flex-1 px-4 py-8 md:px-10">
        <Outlet />
      </main>
      <ChangePasswordModal open={pwdOpen} onOpenChange={setPwdOpen} />
    </div>
  );
}
