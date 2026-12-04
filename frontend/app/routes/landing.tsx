import {
  IconArrowRight,
  IconBolt,
  IconCheck,
  IconFileText,
  IconHeart,
  IconMicroscope,
  IconPlayerPlay,
  IconShield,
  IconSparkles,
  IconStethoscope,
  IconUserCheck,
} from "@tabler/icons-react";
import { useState } from "react";
import { Link, useNavigate } from "react-router";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { authApi, errorMessage } from "@/lib/api";
import { useDocumentTitle } from "@/lib/hooks";

const DEMO_ROLES = [
  {
    role: "CG",
    title: "Bác sĩ / Chuyên gia y tế",
    desc: "Kiểm duyệt kết quả AI, chỉnh sửa nhân/đốm trên Canvas, phân loại, khóa ca và xuất PDF.",
    email: "doctor@fishcdss.vn",
    pass: "Doctor@123456",
    home: "/dashboard",
    icon: IconStethoscope,
    accent: "border-cyan-500/35 bg-cyan-500/10 text-cyan-300",
  },
  {
    role: "KTV",
    title: "Kỹ thuật viên PTN",
    desc: "Tạo hồ sơ ca xét nghiệm, tải ảnh FISH đa kênh, chạy phân tích AI và xuất dữ liệu CSV/JSON.",
    email: "tech@fishcdss.vn",
    pass: "Tech@123456",
    home: "/dashboard",
    icon: IconMicroscope,
    accent: "border-emerald-500/35 bg-emerald-500/10 text-emerald-300",
  },
  {
    role: "AD",
    title: "Quản trị viên hệ thống",
    desc: "Quản lý tài khoản nhân sự, phân quyền, cấu hình AI và theo dõi nhật ký hệ thống.",
    email: "admin@fishcdss.vn",
    pass: "Admin@123456",
    home: "/monitoring",
    icon: IconShield,
    accent: "border-blue-500/35 bg-blue-500/10 text-blue-300",
  },
];

const FEATURES = [
  {
    icon: IconBolt,
    title: "Nhận diện tín hiệu AI",
    desc: "Tự động phát hiện và định lượng tín hiệu nhiễm sắc thể với mô hình AI được tối ưu cho ảnh FISH.",
  },
  {
    icon: IconUserCheck,
    title: "Kiểm duyệt chuyên gia",
    desc: "Quyền quyết định cuối cùng thuộc về chuyên gia y tế, với quy trình kiểm duyệt minh bạch.",
  },
  {
    icon: IconFileText,
    title: "Báo cáo tự động",
    desc: "Tạo báo cáo phân tích rõ ràng, nhất quán và sẵn sàng chia sẻ chỉ trong vài giây.",
  },
];

const BAR_HEIGHTS = [58, 92, 46, 76, 36];

export default function LandingRoute() {
  useDocumentTitle("FISH Diagnostic - Hỗ trợ Chẩn đoán Ảnh Huỳnh quang FISH");
  const navigate = useNavigate();
  const [demoOpen, setDemoOpen] = useState(false);
  const [loadingRole, setLoadingRole] = useState<string | null>(null);
  const [demoError, setDemoError] = useState("");

  async function enterDemo(acc: (typeof DEMO_ROLES)[number]) {
    setDemoError("");
    setLoadingRole(acc.role);
    try {
      await authApi.login(acc.email, acc.pass);
      setDemoOpen(false);
      navigate(acc.home);
    } catch (err) {
      setDemoError(errorMessage(err));
    } finally {
      setLoadingRole(null);
    }
  }

  return (
    <div className="min-h-screen bg-[#020617] text-slate-100">
      {/* Header */}
      <header className="sticky top-0 z-30 border-b border-white/5 bg-[#020617]/85 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <Link to="/" className="flex items-center gap-2.5">
            <div className="flex size-8 items-center justify-center rounded-lg border border-cyan-400/40 bg-cyan-500/10 text-[10px] font-bold tracking-wider text-cyan-300 shadow-[0_0_15px_rgba(34,211,238,0.18)]">
              DNA
            </div>
            <span className="text-sm font-bold tracking-tight text-white">FISH Diagnostic</span>
          </Link>

          <nav className="hidden items-center gap-8 text-xs font-medium text-slate-400 md:flex">
            <a href="#features" className="transition-colors hover:text-white">
              Tính năng
            </a>
            <a href="#solutions" className="transition-colors hover:text-white">
              Giải pháp
            </a>
            <a href="#contact" className="transition-colors hover:text-white">
              Liên hệ
            </a>
          </nav>

          <div className="flex items-center gap-3">
            <Link
              to="/login"
              className="rounded-lg bg-[#67e8f9] px-4 py-2 text-xs font-semibold text-slate-950 shadow-[0_0_20px_rgba(103,232,249,0.28)] transition-colors hover:bg-cyan-300"
            >
              Đăng nhập
            </Link>
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <section className="relative overflow-hidden">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-10 right-1/4 size-[420px] rounded-full bg-cyan-500/10 blur-[120px]"
        />
        <div className="mx-auto grid max-w-6xl items-center gap-12 px-4 py-16 sm:px-6 md:grid-cols-2 md:py-24">
          {/* Left column */}
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-cyan-500/25 bg-cyan-500/10 px-3 py-1 text-[11px] font-medium text-cyan-300">
              <IconSparkles size={13} />
              Phân tích FISH thế hệ mới
            </div>

            <h1 className="mt-6 text-4xl font-extrabold leading-[1.12] tracking-tight text-white sm:text-5xl">
              Hệ thống AI Hỗ trợ
              <br />
              Chẩn đoán Ảnh
              <br />
              Huỳnh quang FISH
            </h1>

            <p className="mt-5 max-w-lg text-sm leading-relaxed text-slate-400 sm:text-base">
              Nền tảng tự động phát hiện, định lượng tín hiệu nhiễm sắc thể, giúp chuyên gia y tế
              tăng tốc độ phân tích và đảm bảo độ chính xác cao.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link
                to="/login"
                className="inline-flex items-center gap-2 rounded-lg bg-[#67e8f9] px-5 py-2.5 text-xs font-semibold text-slate-950 shadow-[0_0_24px_rgba(103,232,249,0.3)] transition-colors hover:bg-cyan-300"
              >
                Bắt đầu ngay
                <IconArrowRight size={15} />
              </Link>
              <button
                type="button"
                onClick={() => {
                  setDemoError("");
                  setDemoOpen(true);
                }}
                className="inline-flex items-center gap-2 rounded-lg border border-white/10 bg-[#0b1324] px-5 py-2.5 text-xs font-semibold text-slate-200 transition-colors hover:border-white/20 hover:bg-[#111c33]"
              >
                <span className="flex size-4 items-center justify-center rounded bg-blue-500/20 text-blue-400">
                  <IconPlayerPlay size={10} />
                </span>
                Xem Demo
              </button>
            </div>

            <div className="mt-6 flex flex-wrap items-center gap-6 text-[11px] text-slate-500">
              <span className="inline-flex items-center gap-1.5">
                <IconCheck size={13} className="text-slate-400" />
                Không cần cài đặt
              </span>
              <span className="inline-flex items-center gap-1.5">
                <IconCheck size={13} className="text-slate-400" />
                Bảo mật dữ liệu y tế
              </span>
            </div>
          </div>

          {/* Right column: Preview Mockup Window */}
          <div className="relative">
            <div className="overflow-hidden rounded-2xl border border-white/10 bg-[#08101f] shadow-[0_24px_60px_rgba(0,0,0,0.65)]">
              {/* Window Top Bar */}
              <div className="flex items-center justify-between border-b border-white/5 px-4 py-3">
                <div className="flex items-center gap-1.5">
                  <span className="size-2.5 rounded-full bg-rose-500/80" />
                  <span className="size-2.5 rounded-full bg-amber-400/80" />
                  <span className="size-2.5 rounded-full bg-emerald-400/80" />
                </div>
                <span className="text-[11px] text-slate-500">fish-analysis / case_0248</span>
                <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold tracking-wider text-emerald-400">
                  <span className="size-1.5 rounded-full bg-emerald-400" />
                  AI READY
                </span>
              </div>

              {/* Window Body */}
              <div className="grid gap-3 p-4 sm:grid-cols-[1.45fr_1fr]">
                {/* Nucleus Preview */}
                <div className="relative flex min-h-[240px] items-center justify-center overflow-hidden rounded-xl border border-white/5 bg-gradient-to-br from-[#06121c] via-[#040b14] to-[#081523]">
                  <div className="relative flex size-44 items-center justify-center rounded-full border border-cyan-500/20">
                    {/* Glowing fluorescent signals */}
                    <span className="absolute top-7 left-7 size-8 rounded-full bg-fuchsia-400/75 blur-[6px]" />
                    <span className="absolute top-14 right-6 size-6 rounded-full bg-cyan-300/85 blur-[5px]" />
                    <span className="absolute bottom-6 left-16 size-7 rounded-full bg-violet-400/75 blur-[6px]" />
                  </div>
                  <span className="absolute bottom-3 left-3 rounded border border-white/10 bg-[#020617]/80 px-2 py-0.5 text-[10px] text-slate-400">
                    Ảnh mẫu · 100×
                  </span>
                </div>

                {/* Metrics Column */}
                <div className="flex flex-col gap-3">
                  <div className="rounded-xl border border-white/5 bg-[#0d172a] p-3.5">
                    <div className="flex items-center justify-between text-[11px] text-slate-400">
                      <span>Tín hiệu phát hiện</span>
                      <span className="size-2 rounded-full bg-cyan-400" />
                    </div>
                    <div className="mt-2 flex items-baseline gap-0.5 text-2xl font-bold text-white">
                      98.4<span className="text-xs font-semibold text-cyan-400">%</span>
                    </div>
                    <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                      <div className="h-full w-[92%] rounded-full bg-cyan-400" />
                    </div>
                  </div>

                  <div className="rounded-xl border border-white/5 bg-[#0d172a] p-3.5">
                    <div className="text-[11px] text-slate-400">Kết quả phân tích</div>
                    <div className="mt-3 flex h-12 items-end gap-1.5">
                      {BAR_HEIGHTS.map((h, idx) => (
                        <div
                          key={idx}
                          className="w-2 rounded-t bg-cyan-400/80"
                          style={{ height: `${h}%` }}
                        />
                      ))}
                    </div>
                  </div>

                  <div className="mt-auto rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-3">
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-400">
                      <IconCheck size={13} />
                      Đã xác thực AI
                    </div>
                    <div className="mt-0.5 text-[10px] text-slate-500">
                      Chờ chuyên gia kiểm duyệt
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Features / Solutions Section */}
      <section
        id="features"
        className="border-t border-white/5 bg-[#050c19] py-20"
      >
        <div id="solutions" className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="mx-auto max-w-xl text-center">
            <div className="text-xs font-medium text-cyan-400">
              Nền tảng tin cậy cho chuyên gia
            </div>
            <h2 className="mt-3 text-3xl font-bold tracking-tight text-white sm:text-4xl">
              Từ tín hiệu đến quyết định, rõ ràng hơn
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-slate-400">
              FISH Diagnostic kết hợp sức mạnh AI với kinh nghiệm lâm sàng trong một quy trình liền
              mạch.
            </p>
          </div>

          <div className="mt-12 grid gap-6 md:grid-cols-3">
            {FEATURES.map(({ icon: Icon, title, desc }) => (
              <div
                key={title}
                className="rounded-2xl border border-white/8 bg-[#091223] p-6 transition-colors hover:border-cyan-500/25"
              >
                <div className="flex size-10 items-center justify-center rounded-xl border border-cyan-500/20 bg-cyan-500/10 text-cyan-400">
                  <Icon size={18} stroke={1.7} />
                </div>
                <h3 className="mt-5 text-sm font-bold text-white">{title}</h3>
                <p className="mt-2 text-xs leading-relaxed text-slate-400">{desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer id="contact" className="border-t border-white/5 bg-[#020617] py-6">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 text-[11px] text-slate-500 sm:px-6">
          <div className="flex items-center gap-1.5">
            <IconHeart size={12} className="text-slate-600" />
            <span>© 2026 FISH Diagnostic. Bản quyền đồ án.</span>
          </div>
          <a
            href="mailto:contact@fishdiagnostic.vn"
            className="transition-colors hover:text-slate-300"
          >
            contact@fishdiagnostic.vn
          </a>
        </div>
      </footer>

      <Dialog open={demoOpen} onOpenChange={setDemoOpen}>
        <DialogContent
          overlayClassName="bg-[#020617]/80 backdrop-blur-[8px]"
          className="max-w-[500px] rounded-2xl border border-white/10 bg-[#0d1524] text-slate-100"
        >
          <DialogHeader>
            <DialogTitle className="text-lg font-bold text-white">
              Chọn vai trò trải nghiệm Demo
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-400">
              Hệ thống sẽ tự động đăng nhập vào tài khoản mẫu tương ứng để bạn trải nghiệm ngay.
            </DialogDescription>
          </DialogHeader>
          <div className="mt-2 space-y-2.5">
            {DEMO_ROLES.map((acc) => {
              const Icon = acc.icon;
              const busy = loadingRole === acc.role;
              return (
                <button
                  key={acc.role}
                  type="button"
                  disabled={loadingRole !== null}
                  onClick={() => void enterDemo(acc)}
                  className="flex w-full items-start gap-3.5 rounded-xl border border-white/10 bg-[#08101d] p-3.5 text-left transition-colors hover:border-cyan-500/40 hover:bg-[#0d182b] disabled:opacity-60"
                >
                  <div
                    className={`flex size-10 shrink-0 items-center justify-center rounded-xl border ${acc.accent}`}
                  >
                    <Icon size={18} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-white">{acc.title}</span>
                      <span className="text-[11px] font-medium text-cyan-400">
                        {busy ? "Đang vào..." : "Vào ngay →"}
                      </span>
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-slate-400">{acc.desc}</p>
                  </div>
                </button>
              );
            })}
            {demoError && (
              <p role="alert" className="pt-1 text-xs text-rose-400">
                {demoError}
              </p>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
