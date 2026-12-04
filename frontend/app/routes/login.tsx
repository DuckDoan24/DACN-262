import { IconActivity } from "@tabler/icons-react";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { Navigate, useNavigate, useSearchParams } from "react-router";

import { authApi, errorMessage, getAccessToken, getSessionUser } from "@/lib/api";
import { useDocumentTitle } from "@/lib/hooks";

const field =
  "h-11 w-full rounded-lg border border-[#334155] bg-[#182337] px-3.5 text-sm text-slate-100 outline-none placeholder:text-slate-500 focus:border-blue-500";

const DEMO_ACCOUNTS = [
  { label: "Admin (AD)", email: "admin@fishcdss.vn", pass: "Admin@123456" },
  { label: "Bác sĩ (CG)", email: "doctor@fishcdss.vn", pass: "Doctor@123456" },
];

function homePathForRole(role?: string): string {
  return role === "AD" ? "/monitoring" : "/dashboard";
}

export default function LoginRoute() {
  useDocumentTitle("Đăng nhập - FISH Diagnostic");
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const isDemo = searchParams.get("demo") === "1";

  const [identifier, setIdentifier] = useState(isDemo ? "doctor@fishcdss.vn" : "");
  const [password, setPassword] = useState(isDemo ? "Doctor@123456" : "");
  const [error, setError] = useState("");

  // POST /auth/login
  const login = useMutation({
    mutationFn: () => authApi.login(identifier.trim(), password),
    onSuccess: (user) => navigate(homePathForRole(user.role), { replace: true }),
    onError: (e) => setError(errorMessage(e)),
  });

  if (!isDemo && getAccessToken() && !login.isPending) {
    return <Navigate to={homePathForRole(getSessionUser()?.role)} replace />;
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#020617] px-4 text-slate-100">
      <form
        className="w-full max-w-[420px] rounded-2xl border border-white/8 bg-[#0f1829] p-8"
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
            <div className="text-sm font-bold leading-tight">FISH Diagnostic</div>
            <div className="text-[10px] tracking-[0.2em] text-slate-500">MEDICAL INTELLIGENCE</div>
          </div>
        </div>
        <h1 className="mt-6 text-2xl font-bold">Đăng nhập</h1>
        <p className="mt-1 text-sm text-slate-500">Chọn nhanh tài khoản demo hoặc nhập thông tin bên dưới.</p>

        {/* Quick demo account switcher */}
        <div className="mt-4 flex flex-wrap gap-2">
          {DEMO_ACCOUNTS.map((acc) => {
            const active = identifier === acc.email;
            return (
              <button
                key={acc.email}
                type="button"
                onClick={() => {
                  setIdentifier(acc.email);
                  setPassword(acc.pass);
                  setError("");
                }}
                className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition-colors ${
                  active
                    ? "border-cyan-400/50 bg-cyan-500/15 text-cyan-300"
                    : "border-white/10 bg-white/5 text-slate-400 hover:text-white"
                }`}
              >
                {acc.label}
              </button>
            );
          })}
        </div>

        <label className="mt-5 flex flex-col gap-2 text-[13px] font-semibold text-slate-200">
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
