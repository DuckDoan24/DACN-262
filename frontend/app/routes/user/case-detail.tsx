import {
  IconArrowLeft,
  IconCheck,
  IconLoader2,
  IconTrash,
} from "@tabler/icons-react";
import { useState } from "react";
import { Link, useParams } from "react-router";

import { useDocumentTitle } from "@/lib/hooks";
import {
  CASE_STATUS_META,
  getCaseById,
  loadCases,
  updateCase,
  type FishCase,
} from "@/lib/user-data";

const card = "rounded-2xl border border-white/8 bg-[#0c1526]";

const PIPELINE_STEPS = [
  "Tải ảnh lên thành công",
  "Tiền xử lý ảnh",
  "Phân đoạn vùng tế bào",
  "Nhận diện & đếm tín hiệu",
  "Sẵn sàng cho chuyên gia",
];

export default function CaseDetailRoute() {
  const { id } = useParams();
  const initial = (id ? getCaseById(id) : undefined) ?? loadCases()[0];
  useDocumentTitle(`Hồ sơ ${initial.code} - FISH Diagnostic`);

  const [item, setItem] = useState<FishCase>(initial);
  const [notes, setNotes] = useState(initial.notes);
  const [savedNote, setSavedNote] = useState(false);

  const meta = CASE_STATUS_META[item.status];
  const completedSteps =
    item.progress >= 100 ? 5 : item.progress >= 80 ? 4 : item.progress >= 60 ? 2 : 1;

  function handleSaveNotes() {
    updateCase(item.id, { notes });
    setItem({ ...item, notes });
    setSavedNote(true);
    window.setTimeout(() => setSavedNote(false), 2000);
  }

  function handleDeleteImage(imgId: string) {
    const nextImages = item.images.filter((img) => img.id !== imgId);
    updateCase(item.id, { images: nextImages });
    setItem({ ...item, images: nextImages });
  }

  return (
    <div className="mx-auto max-w-[1094px]">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="text-[11px] font-semibold tracking-[0.2em] text-cyan-400">
            CHI TIẾT HỒ SƠ / {item.code}
          </div>
          <h1 className="mt-2 text-3xl font-bold text-white md:text-4xl">
            Bệnh nhân: {item.patientName}
          </h1>
          <div className="mt-3">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium ${meta.badge}`}
            >
              <span className={`size-1.5 rounded-full ${meta.dot}`} />
              {item.status === "analyzing" ? "Đang xử lý AI" : meta.label}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <Link
            to="/cases"
            className="inline-flex h-10 items-center gap-2 rounded-xl border border-white/10 bg-[#0c1526] px-4 text-xs font-semibold text-slate-200 hover:border-white/25 hover:text-white"
          >
            <IconArrowLeft size={15} />
            Quay lại danh sách
          </Link>
          <Link
            to={`/workspace/${item.id}`}
            className="inline-flex h-10 items-center gap-2 rounded-xl bg-teal-600 px-4 text-xs font-semibold text-white shadow-[0_0_20px_rgba(20,184,166,0.3)] hover:bg-teal-500"
          >
            Vào không gian phân tích
          </Link>
        </div>
      </div>

      {/* Main 2-column content */}
      <div className="mt-8 grid gap-6 lg:grid-cols-[1.35fr_1fr]">
        {/* Left Column */}
        <div className="space-y-6">
          {/* AI Progress */}
          <div className={`${card} p-6`}>
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-white">Tiến trình phân tích AI</h2>
              <span className="text-xs text-slate-500">Tự động</span>
            </div>

            <div className="mt-4 flex items-center justify-between text-xs">
              <span className="text-slate-400">
                {item.progress >= 100 ? "Hoàn tất phân tích" : "Đang xử lý"}
              </span>
              <span className="text-lg font-bold text-white">{item.progress}%</span>
            </div>

            <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-white/10">
              <div
                className="h-full rounded-full bg-cyan-400 transition-all"
                style={{ width: `${item.progress}%` }}
              />
            </div>

            <div className="mt-5 space-y-3">
              {PIPELINE_STEPS.map((label, idx) => {
                const done = idx < completedSteps;
                const active = idx === completedSteps && item.progress < 100;
                return (
                  <div key={label} className="flex items-center gap-3 text-xs">
                    {done ? (
                      <span className="flex size-5 items-center justify-center rounded-full border border-emerald-500/40 bg-emerald-500/15 text-emerald-400">
                        <IconCheck size={12} />
                      </span>
                    ) : active ? (
                      <span className="flex size-5 items-center justify-center rounded-full border border-amber-400/50 bg-amber-500/10 text-amber-400">
                        <IconLoader2 size={12} className="animate-spin" />
                      </span>
                    ) : (
                      <span className="flex size-5 items-center justify-center rounded-full border border-white/15 text-[10px] text-slate-500">
                        {idx + 1}
                      </span>
                    )}
                    <span className={done || active ? "text-slate-200" : "text-slate-500"}>
                      {label}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Original Images */}
          <div className={`${card} p-6`}>
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-white">Danh sách ảnh gốc</h2>
              <span className="text-xs text-slate-500">{item.images.length} tệp</span>
            </div>

            {item.images.length === 0 ? (
              <p className="mt-4 text-xs text-slate-500">Chưa có ảnh gốc nào trong hồ sơ này.</p>
            ) : (
              <div className="mt-4 grid gap-3 sm:grid-cols-3">
                {item.images.map((img, i) => (
                  <div
                    key={img.id}
                    className="relative flex h-28 flex-col justify-end overflow-hidden rounded-xl border border-white/10 bg-gradient-to-br from-[#06111e] via-[#040914] to-[#081523] p-2.5"
                  >
                    {/* Simulated fluorescent dots preview */}
                    <span
                      className="pointer-events-none absolute top-5 left-6 size-2 rounded-full bg-cyan-300 shadow-[0_0_8px_#67e8f9]"
                      style={{ transform: `translate(${i * 6}px, ${i * 3}px)` }}
                    />
                    <span
                      className="pointer-events-none absolute top-11 right-8 size-2 rounded-full bg-rose-400 shadow-[0_0_8px_#fb7185]"
                      style={{ transform: `translate(-${i * 4}px, ${i * 2}px)` }}
                    />
                    <div className="flex items-center justify-between gap-1 text-[10px]">
                      <span className="truncate text-slate-300">{img.filename}</span>
                      <div className="flex shrink-0 items-center gap-1.5 text-slate-500">
                        <span>{img.size}</span>
                        <button
                          type="button"
                          onClick={() => handleDeleteImage(img.id)}
                          aria-label={`Xóa ${img.filename}`}
                          className="rounded p-0.5 hover:bg-white/10 hover:text-rose-400"
                        >
                          <IconTrash size={12} />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <p className="mt-4 text-[11px] text-slate-500">
              Ảnh gốc được mã hóa và lưu trữ an toàn trong hồ sơ xét nghiệm.
            </p>
          </div>
        </div>

        {/* Right Column */}
        <div className="space-y-6">
          {/* Clinical info */}
          <div className={`${card} p-6`}>
            <h2 className="text-sm font-bold text-white">Thông tin lâm sàng</h2>

            <dl className="mt-4 space-y-3.5 text-xs">
              <div>
                <dt className="text-[10px] tracking-[0.12em] text-slate-500">MÃ BỆNH NHÂN</dt>
                <dd className="mt-1 font-semibold text-white">{item.patientCode}</dd>
              </div>
              <div>
                <dt className="text-[10px] tracking-[0.12em] text-slate-500">GIỚI TÍNH</dt>
                <dd className="mt-1 font-semibold text-white">{item.gender}</dd>
              </div>
              <div>
                <dt className="text-[10px] tracking-[0.12em] text-slate-500">TUỔI</dt>
                <dd className="mt-1 font-semibold text-white">{item.age}</dd>
              </div>
              <div>
                <dt className="text-[10px] tracking-[0.12em] text-slate-500">LOẠI XÉT NGHIỆM</dt>
                <dd className="mt-1">
                  <span className="inline-block rounded border border-cyan-500/30 bg-cyan-500/10 px-2 py-0.5 text-[11px] font-semibold text-cyan-300">
                    {item.testType}
                  </span>
                </dd>
              </div>
              <div>
                <dt className="text-[10px] tracking-[0.12em] text-slate-500">NGÀY CHỈ ĐỊNH</dt>
                <dd className="mt-1 font-semibold text-white">{item.assignedDate}</dd>
              </div>
            </dl>

            <div className="mt-5">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="doctor-notes"
                  className="text-[10px] tracking-[0.12em] text-slate-500"
                >
                  GHI CHÚ CỦA BÁC SĨ
                </label>
                {savedNote && <span className="text-[11px] text-emerald-400">Đã lưu</span>}
              </div>
              <textarea
                id="doctor-notes"
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                onBlur={handleSaveNotes}
                placeholder="Chưa có ghi chú."
                className="mt-2 w-full rounded-xl border border-white/10 bg-[#08101d] p-3 text-xs text-slate-200 outline-none placeholder:text-slate-600 focus:border-cyan-500/50"
              />
            </div>
          </div>

          {/* Case timeline */}
          <div className={`${card} p-6`}>
            <h2 className="text-sm font-bold text-white">Nhật ký hồ sơ</h2>
            <div className="mt-4 space-y-4">
              {item.timeline.map((ev, idx) => (
                <div key={idx} className="relative flex gap-3 pl-1">
                  <div className="flex flex-col items-center">
                    <span className="mt-1 size-2 rounded-full bg-cyan-400" />
                    {idx < item.timeline.length - 1 && (
                      <span className="mt-1 h-full w-px bg-white/10" />
                    )}
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-500">{ev.time}</div>
                    <div className="mt-0.5 text-xs text-slate-200">{ev.text}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
