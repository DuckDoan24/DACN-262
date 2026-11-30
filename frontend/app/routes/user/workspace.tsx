import {
  IconActivity,
  IconCheck,
  IconChevronLeft,
  IconHandStop,
  IconPencil,
  IconZoomIn,
  IconZoomOut,
} from "@tabler/icons-react";
import { useState } from "react";
import { Link, Navigate, useParams } from "react-router";

import { getAccessToken } from "@/lib/api";
import { useDocumentTitle } from "@/lib/hooks";
import {
  getCaseById,
  loadCases,
  updateCase,
  type FishCase,
  type FishCellItem,
} from "@/lib/user-data";

type Tool = "zoom" | "pan" | "edit";

function ChannelToggle({
  label,
  dotCls,
  borderCls,
  checked,
  onChange,
}: {
  label: string;
  dotCls: string;
  borderCls: string;
  checked: boolean;
  onChange: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onChange}
      className={`flex w-full items-center justify-between rounded-xl border px-3.5 py-2.5 text-xs font-semibold transition-colors ${
        checked ? borderCls : "border-white/10 bg-[#0b1322] text-slate-500"
      }`}
    >
      <span className="flex items-center gap-2">
        <span className={`size-2 rounded-full ${checked ? dotCls : "bg-slate-600"}`} />
        {label}
      </span>
      <span
        className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${
          checked ? dotCls : "bg-slate-700"
        }`}
      >
        <span
          className={`inline-block size-3.5 rounded-full bg-[#020617] transition-transform ${
            checked ? "translate-x-4.5" : "translate-x-1"
          }`}
        />
      </span>
    </button>
  );
}

export default function WorkspaceRoute() {
  if (!getAccessToken()) return <Navigate to="/login" replace />;
  return <WorkspaceCanvas />;
}

function WorkspaceCanvas() {
  useDocumentTitle("Không gian Phân tích FISH - FISH Diagnostic");
  const { id } = useParams();
  const initial = (id ? getCaseById(id) : undefined) ?? loadCases()[0];

  const [item, setItem] = useState<FishCase>(initial);
  const [cells, setCells] = useState<FishCellItem[]>(initial.cells);
  const [selectedCellId, setSelectedCellId] = useState<number>(initial.cells[0]?.id ?? 1);
  const [brightness, setBrightness] = useState(50);
  const [contrast, setContrast] = useState(50);
  const [channels, setChannels] = useState({ dapi: true, fitc: true, tritc: true });
  const [zoom, setZoom] = useState(100);
  const [tool, setTool] = useState<Tool>("zoom");
  const [savedBanner, setSavedBanner] = useState(false);

  const activeChannelLabel =
    channels.dapi && channels.fitc && channels.tritc
      ? "Kênh tổng hợp"
      : [channels.dapi && "DAPI", channels.fitc && "FITC", channels.tritc && "TRITC"]
          .filter(Boolean)
          .join(" + ") || "Đã tắt tất cả kênh";

  function adjustSignal(cellId: number, color: "green" | "red", delta: number) {
    setCells((prev) =>
      prev.map((c) => {
        if (c.id !== cellId) return c;
        const nextVal = Math.max(0, Math.min(9, c[color] + delta));
        return { ...c, [color]: nextVal };
      }),
    );
  }

  function handleConfirmAndSave() {
    updateCase(item.id, {
      cells,
      status: "completed",
      progress: 100,
    });
    setItem({ ...item, cells, status: "completed", progress: 100 });
    setSavedBanner(true);
    window.setTimeout(() => setSavedBanner(false), 3000);
  }

  const filterStyle = {
    filter: `brightness(${0.5 + brightness / 100}) contrast(${0.5 + contrast / 100})`,
    transform: `scale(${zoom / 100})`,
  };

  return (
    <div className="flex min-h-screen flex-col bg-[#020617] text-slate-100 lg:h-screen lg:flex-row lg:overflow-hidden">
      {/* Left Control Sidebar */}
      <aside className="flex w-full shrink-0 flex-col border-b border-white/8 bg-[#0b1322] p-4 lg:w-[220px] lg:border-r lg:border-b-0">
        <Link to="/dashboard" className="flex items-center gap-2.5">
          <div className="flex size-8 items-center justify-center rounded-lg bg-gradient-to-br from-cyan-400 to-blue-600 text-slate-950">
            <IconActivity size={17} stroke={2.2} />
          </div>
          <span className="text-sm font-bold text-white">
            FISH <span className="text-cyan-400">Diagnostic</span>
          </span>
        </Link>

        <Link
          to="/dashboard"
          className="mt-4 flex items-center gap-1.5 rounded-xl border border-white/10 bg-[#08101d] px-3 py-2 text-xs font-medium text-slate-300 hover:border-white/25 hover:text-white"
        >
          <IconChevronLeft size={14} />
          Quay lại Tổng quan
        </Link>

        {/* Image Adjustment */}
        <div className="mt-6">
          <div className="text-[10px] font-semibold tracking-[0.15em] text-slate-500">
            CHỈNH ẢNH
          </div>
          <div className="mt-3 space-y-4">
            <label className="block">
              <div className="flex justify-between text-xs">
                <span className="text-slate-300">Độ sáng</span>
                <span className="font-semibold text-cyan-400">{brightness}%</span>
              </div>
              <input
                type="range"
                min={10}
                max={100}
                value={brightness}
                onChange={(e) => setBrightness(Number(e.target.value))}
                className="mt-2 w-full accent-cyan-400"
              />
            </label>

            <label className="block">
              <div className="flex justify-between text-xs">
                <span className="text-slate-300">Độ tương phản</span>
                <span className="font-semibold text-cyan-400">{contrast}%</span>
              </div>
              <input
                type="range"
                min={10}
                max={100}
                value={contrast}
                onChange={(e) => setContrast(Number(e.target.value))}
                className="mt-2 w-full accent-cyan-400"
              />
            </label>
          </div>
        </div>

        {/* Channel Split */}
        <div className="mt-7">
          <div className="text-[10px] font-semibold tracking-[0.15em] text-slate-500">
            TÁCH KÊNH MÀU
          </div>
          <div className="mt-3 space-y-2.5">
            <ChannelToggle
              label="DAPI"
              dotCls="bg-blue-400"
              borderCls="border-blue-500/40 bg-blue-500/10 text-blue-200"
              checked={channels.dapi}
              onChange={() => setChannels((c) => ({ ...c, dapi: !c.dapi }))}
            />
            <ChannelToggle
              label="FITC"
              dotCls="bg-emerald-400"
              borderCls="border-emerald-500/40 bg-emerald-500/10 text-emerald-200"
              checked={channels.fitc}
              onChange={() => setChannels((c) => ({ ...c, fitc: !c.fitc }))}
            />
            <ChannelToggle
              label="TRITC"
              dotCls="bg-rose-400"
              borderCls="border-rose-500/40 bg-rose-500/10 text-rose-200"
              checked={channels.tritc}
              onChange={() => setChannels((c) => ({ ...c, tritc: !c.tritc }))}
            />
          </div>
        </div>
      </aside>

      {/* Center Microscopy Canvas */}
      <main className="relative flex min-h-[480px] flex-1 flex-col bg-[#030812]">
        <div className="flex items-center justify-between border-b border-white/5 px-5 py-3 text-[11px]">
          <span className="flex items-center gap-2 font-medium text-slate-300">
            <span className="size-2 rounded-full bg-emerald-400" />
            ẢNH HIỆN TẠI / <span className="text-slate-400">{item.code}</span>
          </span>
          <span className="text-slate-500">
            Zoom {zoom}% · {activeChannelLabel}
          </span>
        </div>

        <div className="relative flex flex-1 items-center justify-center overflow-hidden p-4">
          <div
            className="relative flex size-[480px] max-w-full items-center justify-center rounded-full bg-radial from-[#0a1d30] via-[#040c18] to-transparent transition-transform duration-150"
            style={filterStyle}
          >
            <svg viewBox="0 0 560 500" className="h-full w-full select-none">
              {cells.map((cell) => {
                const selected = cell.id === selectedCellId;
                return (
                  <g
                    key={cell.id}
                    onClick={() => setSelectedCellId(cell.id)}
                    className="cursor-pointer"
                  >
                    {/* DAPI Nucleus Glow */}
                    {channels.dapi && (
                      <ellipse
                        cx={cell.cx}
                        cy={cell.cy}
                        rx={cell.rx}
                        ry={cell.ry}
                        fill="rgba(59, 130, 246, 0.08)"
                        stroke={selected ? "#67e8f9" : "#22d3ee"}
                        strokeWidth={selected ? 2.4 : 1.5}
                        strokeDasharray="4 4"
                      />
                    )}
                    {/* Label tag */}
                    <rect
                      x={cell.cx - cell.rx}
                      y={cell.cy - cell.ry - 24}
                      width="52"
                      height="18"
                      rx="5"
                      fill={selected ? "rgba(34,211,238,0.22)" : "rgba(15,23,42,0.85)"}
                      stroke={selected ? "#67e8f9" : "rgba(255,255,255,0.12)"}
                    />
                    <text
                      x={cell.cx - cell.rx + 8}
                      y={cell.cy - cell.ry - 11}
                      fill="#e2e8f0"
                      fontSize="10"
                      fontWeight="600"
                    >
                      {cell.label}
                    </text>

                    {/* FITC Green Signals */}
                    {channels.fitc &&
                      Array.from({ length: cell.green }).map((_, idx) => (
                        <circle
                          key={`g-${idx}`}
                          cx={cell.cx - 18 + idx * 20}
                          cy={cell.cy - 10 + (idx % 2) * 14}
                          r="4"
                          fill="#34d399"
                        />
                      ))}

                    {/* TRITC Red Signals */}
                    {channels.tritc &&
                      Array.from({ length: cell.red }).map((_, idx) => (
                        <circle
                          key={`r-${idx}`}
                          cx={cell.cx - 12 + idx * 22}
                          cy={cell.cy + 16 - (idx % 2) * 10}
                          r="4"
                          fill="#fb7185"
                        />
                      ))}
                  </g>
                );
              })}
            </svg>
          </div>

          {/* Floating Bottom Toolbar */}
          <div className="absolute bottom-5 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-xl border border-white/10 bg-[#0d1626]/95 p-1.5 shadow-xl">
            <button
              type="button"
              onClick={() => {
                setTool("zoom");
                setZoom((z) => Math.min(160, z + 15));
              }}
              aria-label="Phóng to"
              className={`flex size-8 items-center justify-center rounded-lg ${
                tool === "zoom" ? "bg-blue-600/30 text-cyan-300" : "text-slate-400 hover:text-white"
              }`}
            >
              <IconZoomIn size={16} />
            </button>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(60, z - 15))}
              aria-label="Thu nhỏ"
              className="flex size-8 items-center justify-center rounded-lg text-slate-400 hover:text-white"
            >
              <IconZoomOut size={16} />
            </button>
            <button
              type="button"
              onClick={() => setTool("pan")}
              aria-label="Di chuyển"
              className={`flex size-8 items-center justify-center rounded-lg ${
                tool === "pan" ? "bg-blue-600/30 text-cyan-300" : "text-slate-400 hover:text-white"
              }`}
            >
              <IconHandStop size={16} />
            </button>
            <button
              type="button"
              onClick={() => setTool("edit")}
              aria-label="Hiệu chỉnh tín hiệu"
              className={`flex size-8 items-center justify-center rounded-lg ${
                tool === "edit" ? "bg-blue-600/30 text-cyan-300" : "text-slate-400 hover:text-white"
              }`}
            >
              <IconPencil size={16} />
            </button>
          </div>
        </div>
      </main>

      {/* Right Summary & Cells Panel */}
      <aside className="flex w-full shrink-0 flex-col border-t border-white/8 bg-[#0b1322] p-5 lg:w-[300px] lg:border-t-0 lg:border-l">
        <div>
          <h1 className="text-base font-bold text-white">Ca xét nghiệm: {item.patientName}</h1>
          <div className="mt-0.5 text-xs text-slate-500">Mã hồ sơ {item.code}</div>
        </div>

        <div className="mt-4 rounded-xl border border-white/8 bg-[#0e192d] p-4">
          <div className="text-[11px] text-slate-400">Tổng quan phân tích</div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-white">{item.totalScannedCells}</span>
            <span className="text-xs text-slate-400">tế bào đã quét</span>
          </div>
          <div className="mt-2.5 inline-flex items-center gap-1.5 rounded-md border border-cyan-500/25 bg-cyan-500/10 px-2.5 py-1 text-[10px] font-semibold text-cyan-300">
            <span className="size-1.5 rounded-full bg-cyan-400" />
            AI ĐÃ NHẬN DIỆN VÙNG TẾ BÀO
          </div>
        </div>

        <div className="mt-5 flex items-center justify-between text-[10px] font-semibold tracking-[0.15em] text-slate-400">
          <span>CHI TIẾT TẾ BÀO</span>
          <span className="rounded bg-white/5 px-2 py-0.5 text-slate-400">
            {item.totalScannedCells} tổng
          </span>
        </div>

        <div className="mt-3 flex-1 space-y-2.5 overflow-y-auto pr-0.5">
          {cells.map((cell) => {
            const active = cell.id === selectedCellId;
            return (
              <div
                key={cell.id}
                onClick={() => setSelectedCellId(cell.id)}
                className={`cursor-pointer rounded-xl border p-3 transition-colors ${
                  active
                    ? "border-cyan-500/45 bg-[#122038]"
                    : "border-white/8 bg-[#0e1728] hover:border-white/20"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-white">{cell.label}</span>
                  <div className="flex items-center gap-1.5 text-[10px] font-semibold">
                    <span className="rounded border border-cyan-500/30 bg-cyan-500/10 px-1.5 py-0.5 text-cyan-300">
                      {cell.green} Xanh
                    </span>
                    <span className="rounded border border-rose-500/30 bg-rose-500/10 px-1.5 py-0.5 text-rose-300">
                      {cell.red} Đỏ
                    </span>
                  </div>
                </div>
                <div className="mt-1 text-[11px] text-slate-400">
                  {cell.green} tín hiệu Xanh · {cell.red} tín hiệu Đỏ
                </div>
                {cell.statusNote && (
                  <div className="mt-1 text-[10px] font-medium text-amber-400">
                    • {cell.statusNote}
                  </div>
                )}
                {tool === "edit" && active && (
                  <div className="mt-2.5 flex items-center gap-2 border-t border-white/8 pt-2 text-[10px]">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        adjustSignal(cell.id, "green", 1);
                      }}
                      className="rounded border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-emerald-300 hover:bg-emerald-500/20"
                    >
                      +1 Xanh
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        adjustSignal(cell.id, "red", 1);
                      }}
                      className="rounded border border-rose-500/30 bg-rose-500/10 px-2 py-0.5 text-rose-300 hover:bg-rose-500/20"
                    >
                      +1 Đỏ
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div className="mt-4 border-t border-white/8 pt-4">
          {savedBanner && (
            <div className="mb-2.5 flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-[11px] text-emerald-300">
              <IconCheck size={13} />
              Đã lưu kết quả vào hồ sơ!
            </div>
          )}
          <button
            type="button"
            onClick={handleConfirmAndSave}
            className="h-11 w-full rounded-xl bg-[#22d3ee] text-xs font-bold text-slate-950 shadow-[0_0_24px_rgba(34,211,238,0.3)] transition-colors hover:bg-cyan-300"
          >
            Xác nhận & Lưu kết quả
          </button>
          <p className="mt-2 text-center text-[10px] text-slate-500">
            Kết quả sẽ được ghi vào hồ sơ bệnh nhân
          </p>
        </div>
      </aside>
    </div>
  );
}
