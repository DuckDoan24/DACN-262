import { IconActivity } from "@tabler/icons-react";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { Navigate, useNavigate } from "react-router";

import { authApi, errorMessage, getAccessToken } from "@/lib/api";

export function meta() {
  return [{ title: "Đăng nhập - FISH Admin" }];
}

const field =
  "h-11 w-full rounded-lg border border-[#334155] bg-[#182337] px-3.5 text-sm text-slate-100 outline-none placeholder:text-slate-500 focus:border-blue-500";

export default function LoginRoute() {
  const navigate = useNavigate();
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");

  // POST /auth/login
  const login = useMutation({
    mutationFn: () => authApi.login(identifier.trim(), password),
    onSuccess: () => navigate("/users", { replace: true }),
    onError: (e) => setError(errorMessage(e)),
  });

  if (getAccessToken() && !login.isPending) return <Navigate to="/users" replace />;

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#020617] px-4 text-slate-100">
      <form
        className="w-full max-w-[400px] rounded-2xl border border-white/8 bg-[#0f1829] p-8"
        onSubmit={(e) => {
          e.preventDefault();
          setError("");
          login.mutate();
        }}
      >
        <div className="flex items-center gap-3">
          <div className="flex size-10 items-center justify-center rounded-xl bg-blue-600 shadow-[0_0_20px_rgba(37,99,235,0.45)]">
            <IconActivity size={20} />
          </div>
          <div>
            <div className="text-sm font-bold leading-tight">FISH</div>
            <div className="text-[10px] tracking-[0.2em] text-slate-500">ADMIN CONSOLE</div>
          </div>
        </div>
        <h1 className="mt-6 text-2xl font-bold">Đăng nhập</h1>
        <p className="mt-1 text-sm text-slate-500">Dành cho quản trị viên hệ thống.</p>

        <label className="mt-6 flex flex-col gap-2 text-[13px] font-semibold text-slate-200">
          Email hoặc tên đăng nhập
          <input
            autoFocus
            required
            autoComplete="username"
            value={identifier}
            onChange={(e) => setIdentifier(e.target.value)}
            className={field}
          />
        </label>
        <label className="mt-4 flex flex-col gap-2 text-[13px] font-semibold text-slate-200">
          Mật khẩu
          <input
            required
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={field}
          />
        </label>

        {error && (
          <p role="alert" className="mt-4 text-sm text-rose-400">
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={login.isPending}
          className="mt-6 h-11 w-full rounded-lg bg-blue-600 text-sm font-semibold text-white shadow-[0_8px_20px_rgba(37,99,235,0.35)] hover:bg-blue-500 disabled:opacity-60"
        >
          {login.isPending ? "Đang đăng nhập..." : "Đăng nhập"}
        </button>
      </form>
    </div>
  );
}
