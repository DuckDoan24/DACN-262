import {
  IconActivity,
  IconBell,
  IconFileText,
  IconPlus,
  IconSettings,
} from "@tabler/icons-react";
import { useState } from "react";
import { Link, useNavigate } from "react-router";

import UploadModal from "@/components/user/UploadModal";
import { getSessionUser } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { useDocumentTitle } from "@/lib/hooks";
import { CASE_STATUS_META, loadCases, saveCases, type FishCase } from "@/lib/user-data";

const card = "rounded-2xl border border-white/8 bg-[#0c1526]";

export default function DashboardRoute() {
  useDocumentTitle("Tổng quan Chuyên gia - FISH Diagnostic");
  const navigate = useNavigate();
  const user = getSessionUser();
  const displayName = user?.name || "Bác sĩ Minh Anh";

  const [cases, setCases] = useState<FishCase[]>(loadCases);
  const [uploadOpen, setUploadOpen] = useState(false);

  const pendingCases = cases.filter((c) => c.status === "pending");
  const completedCount = cases.filter((c) => c.status === "completed").length + 26;
  const latestCaseId = cases[0]?.id ?? "1";

  function handleCreated(newCase: FishCase) {
    const next = [newCase, ...cases];
    setCases(next);
    saveCases(next);
    navigate(`/cases/${newCase.id}`);
  }

  return (
    <div className="mx-auto max-w-[1094px]">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="text-[11px] font-semibold tracking-[0.2em] text-slate-400">
            TỔNG QUAN CHUYÊN GIA
          </div>
          <h1 className="mt-2 text-3xl font-bold text-white md:text-4xl">
            Xin chào, {displayName}! 👋
          </h1>
          <p className="mt-2 text-sm text-slate-400">
            Hôm nay là {formatDate(new Date())}. Bạn có {pendingCases.length} ca FISH đang chờ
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
          <Link
            to="/reports"
            aria-label="Cài đặt"
            className="flex size-10 items-center justify-center rounded-xl border border-white/10 bg-[#0c1526] text-slate-400 hover:border-cyan-500/40 hover:text-white"
          >
            <IconSettings size={17} />
          </Link>
        </div>
      </div>

      {/* Thao tác nhanh */}
      <div className="mt-8 flex items-center justify-between">
        <h2 className="text-sm font-semibold text-white">Thao tác nhanh</h2>
        <span className="text-xs text-slate-500">Truy cập công việc thường dùng</span>
      </div>

      <div className="mt-3 grid gap-4 md:grid-cols-3">
        <button
          type="button"
          onClick={() => setUploadOpen(true)}
          className={`${card} relative overflow-hidden p-5 text-left transition-colors hover:border-cyan-500/40 hover:bg-[#101c33]`}
        >
          <div className="flex size-9 items-center justify-center rounded-lg border border-cyan-500/25 bg-cyan-500/10 text-cyan-400">
            <IconPlus size={18} />
          </div>
          <div className="mt-5 text-sm font-bold text-white">Tải ảnh FISH lên</div>
          <div className="mt-1 text-xs text-slate-400">Tạo hồ sơ mẫu mới</div>
        </button>

        <Link
          to={`/workspace/${latestCaseId}`}
          className={`${card} relative overflow-hidden p-5 transition-colors hover:border-indigo-500/40 hover:bg-[#101c33]`}
        >
          <div className="flex size-9 items-center justify-center rounded-lg border border-indigo-500/25 bg-indigo-500/10 text-indigo-400">
            <IconActivity size={18} />
          </div>
          <div className="mt-5 text-sm font-bold text-white">Vào Không gian phân tích</div>
          <div className="mt-1 text-xs text-slate-400">Tiếp tục công việc đang dở</div>
        </Link>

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
      </div>

      {/* Thống kê cá nhân */}
      <div className="mt-8 flex items-center justify-between">
        <h2 className="text-sm font-semibold text-white">Thống kê cá nhân</h2>
        <span className="text-xs text-slate-500">Tháng {new Date().getMonth() + 1}, {new Date().getFullYear()}</span>
      </div>

      <div className="mt-3 grid gap-4 md:grid-cols-3">
        <div className={`${card} p-5`}>
          <div className="text-xs text-slate-400">Ca đã xác nhận (Tháng này)</div>
          <div className="mt-3 text-3xl font-bold text-white">{completedCount}</div>
          <div className="mt-3 text-xs text-emerald-400">↑ 12% so với tháng trước</div>
        </div>

        <div className={`${card} p-5`}>
          <div className="text-xs text-slate-400">Ca đang chờ duyệt (Cần ưu tiên)</div>
          <div className="mt-3 text-3xl font-bold text-white">{pendingCases.length}</div>
          <div className="mt-3 text-xs text-amber-400">Cần xử lý trong hôm nay</div>
        </div>

        <div className={`${card} p-5`}>
          <div className="text-xs text-slate-400">Tỉ lệ phát hiện bất thường</div>
          <div className="mt-3 text-3xl font-bold text-white">18.6%</div>
          <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
            <div className="h-full w-[72%] rounded-full bg-cyan-400" />
          </div>
          <div className="mt-2 text-xs text-emerald-400">↑ 2.4% so với trung bình</div>
        </div>
      </div>

      {/* Danh sách việc cần làm */}
      <div className="mt-8 flex items-center justify-between">
        <h2 className="text-sm font-semibold text-white">Danh sách việc cần làm</h2>
        <span className="text-xs text-slate-500">{pendingCases.length} ca đang chờ xử lý</span>
      </div>

      <div className={`${card} mt-3 overflow-hidden`}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-left">
            <thead>
              <tr className="border-b border-white/5 text-[10px] tracking-[0.15em] text-slate-500">
                <th className="px-6 py-4 font-medium">TÊN BỆNH NHÂN</th>
                <th className="px-4 py-4 font-medium">NGÀY TẢI LÊN</th>
                <th className="px-4 py-4 font-medium">TRẠNG THÁI</th>
                <th className="px-6 py-4 text-right font-medium">THAO TÁC</th>
              </tr>
            </thead>
            <tbody>
              {pendingCases.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-6 py-10 text-center text-xs text-slate-500">
                    Không có ca nào đang chờ duyệt.
                  </td>
                </tr>
              ) : (
                pendingCases.map((c) => {
                  const meta = CASE_STATUS_META[c.status];
                  return (
                    <tr key={c.id} className="border-b border-white/5 last:border-b-0">
                      <td className="px-6 py-4">
                        <div className="text-sm font-semibold text-white">{c.patientName}</div>
                        <div className="text-[11px] text-slate-500">
                          {c.code} · {c.testType}
                        </div>
                      </td>
                      <td className="px-4 py-4 text-xs text-slate-400">{c.uploadedAt}</td>
                      <td className="px-4 py-4">
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${meta.badge}`}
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
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <UploadModal open={uploadOpen} onOpenChange={setUploadOpen} onCreated={handleCreated} />
    </div>
  );
}
