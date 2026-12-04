import {
  IconActivity,
  IconArrowBackUp,
  IconCheck,
  IconChevronLeft,
  IconCirclePlus,
  IconDeviceFloppy,
  IconEraser,
  IconEye,
  IconEyeOff,
  IconHandStop,
  IconLock,
  IconPencil,
  IconRefresh,
  IconRotateClockwise,
  IconTrash,
  IconZoomIn,
  IconZoomOut,
} from "@tabler/icons-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type Konva from "konva";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Circle, Image as KonvaImage, Layer, Line, Stage } from "react-konva";
import { Link, Navigate, useParams } from "react-router";

import {
  casesApi,
  errorMessage,
  getAccessToken,
  getSessionUser,
  type AnnotationsPayload,
  type CanvasCell,
  type CanvasPoint,
  type CanvasSpot,
  type ChannelName,
} from "@/lib/api";
import { useDocumentTitle } from "@/lib/hooks";

type Tool = "pan" | "edit" | "add-green" | "add-red" | "delete-spot";

interface Snapshot {
  cells: CanvasCell[];
  spots: CanvasSpot[];
}

function toAnnotationsPayload(cells: CanvasCell[], spots: CanvasSpot[]): AnnotationsPayload {
  return {
    cells: cells.map((c) => ({
      id: c.id,
      position: c.position,
      is_excluded: c.is_excluded,
      is_manual: c.is_manual,
    })),
    spots: spots.map((s) => ({
      id: s.id,
      cell_id: s.cell_id,
      position: s.position,
      color: s.color,
      is_manual: s.is_manual,
    })),
  };
}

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
  const caseId = Number(id);
  const queryClient = useQueryClient();
  const isDoctor = getSessionUser()?.role === "CG";

  const caseQuery = useQuery({
    queryKey: ["case", caseId],
    queryFn: () => casesApi.getCase(caseId),
    enabled: Number.isFinite(caseId) && caseId > 0,
  });

  const item = caseQuery.data;
  const images = item?.images ?? [];
  const [activeImageId, setActiveImageId] = useState<number | null>(null);
  const activeImage = useMemo(
    () => images.find((img) => img.id === activeImageId) ?? images[0] ?? null,
    [images, activeImageId],
  );

  const canvasQuery = useQuery({
    queryKey: ["canvas", activeImage?.id],
    queryFn: () => casesApi.getCanvas(activeImage!.id),
    enabled: Boolean(activeImage?.id),
  });

  // Local editable state + Undo history
  const [cells, setCells] = useState<CanvasCell[]>([]);
  const [spots, setSpots] = useState<CanvasSpot[]>([]);
  const [history, setHistory] = useState<Snapshot[]>([]);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    if (canvasQuery.data) {
      setCells(canvasQuery.data.cells);
      setSpots(canvasQuery.data.spots);
      setHistory([]);
      setDirty(false);
    }
  }, [canvasQuery.data]);

  const [selectedCellId, setSelectedCellId] = useState<number | null>(null);
  const [showExcluded, setShowExcluded] = useState(true);
  const [brightness, setBrightness] = useState(50);
  const [contrast, setContrast] = useState(50);
  const [channels, setChannels] = useState({ dapi: true, fitc: true, tritc: true });
  const [tool, setTool] = useState<Tool>("pan");
  const [statusMsg, setStatusMsg] = useState<{ kind: "ok" | "warn" | "err"; text: string } | null>(
    null,
  );
  const [draftSavedAt, setDraftSavedAt] = useState<string | null>(null);

  const canEdit = isDoctor && !item?.is_locked && Boolean(activeImage);
  const activeCellId = selectedCellId ?? cells[0]?.id ?? null;
  const imgW = activeImage?.width || 800;
  const imgH = activeImage?.height || 600;

  // Stage container measurement & zoom/pan state
  const containerRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<Konva.Stage | null>(null);
  const [stageSize, setStageSize] = useState({ width: 720, height: 520 });
  const [view, setView] = useState({ scale: 1, x: 0, y: 0 });

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setStageSize({ width: Math.floor(rect.width), height: Math.floor(rect.height) });
      }
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const fitToView = useCallback(() => {
    const pad = 32;
    const scaleX = (stageSize.width - pad * 2) / imgW;
    const scaleY = (stageSize.height - pad * 2) / imgH;
    const scale = Math.max(0.2, Math.min(2, Math.min(scaleX, scaleY)));
    const x = (stageSize.width - imgW * scale) / 2;
    const y = (stageSize.height - imgH * scale) / 2;
    setView({ scale, x, y });
  }, [stageSize.width, stageSize.height, imgW, imgH]);

  useEffect(() => {
    fitToView();
  }, [fitToView, activeImage?.id]);

  // Background image loading (channel preview -> fallback to original_file)
  const channelName: ChannelName = useMemo(() => {
    const { dapi, fitc, tritc } = channels;
    if (dapi && !fitc && !tritc) return "dapi";
    if (!dapi && fitc && !tritc) return "green";
    if (!dapi && !fitc && tritc) return "red";
    return "composite";
  }, [channels]);

  const [bgImage, setBgImage] = useState<HTMLImageElement | null>(null);

  useEffect(() => {
    if (!activeImage?.id) {
      setBgImage(null);
      return;
    }
    let cancelled = false;
    let objectUrl: string | null = null;

    async function load() {
      try {
        objectUrl = await casesApi.fetchChannelImageUrl(activeImage!.id, channelName);
      } catch {
        objectUrl = null;
      }
      const src = objectUrl ?? activeImage!.original_file;
      if (!src || cancelled) {
        if (!cancelled) setBgImage(null);
        return;
      }
      const img = new window.Image();
      img.crossOrigin = "anonymous";
      img.onload = () => {
        if (!cancelled) setBgImage(img);
      };
      img.onerror = () => {
        if (!cancelled) setBgImage(null);
      };
      img.src = src;
    }

    void load();
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [activeImage, channelName]);

  const pushHistory = useCallback(() => {
    setHistory((prev) => [...prev.slice(-29), { cells, spots }]);
  }, [cells, spots]);

  const handleUndo = useCallback(() => {
    if (!canEdit || history.length === 0) return;
    const last = history[history.length - 1];
    setHistory((prev) => prev.slice(0, -1));
    setCells(last.cells);
    setSpots(last.spots);
    setDirty(true);
    setStatusMsg({
      kind: "ok",
      text: "Đã hoàn tác 1 bước (bấm 'Lưu thay đổi' để đồng bộ máy chủ).",
    });
  }, [canEdit, history]);

  // Keyboard shortcut: Ctrl+Z / Cmd+Z
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && !e.shiftKey) {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag === "INPUT" || tag === "TEXTAREA") return;
        e.preventDefault();
        handleUndo();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleUndo]);

  // Auto-save draft every 30s when dirty (FR-20)
  useEffect(() => {
    if (!canEdit || !dirty || !activeImage?.id) return;
    const timer = window.setInterval(async () => {
      try {
        const res = await casesApi.saveAnnotationsDraft(
          activeImage.id,
          toAnnotationsPayload(cells, spots),
        );
        const dt = new Date(res.saved_at);
        setDraftSavedAt(dt.toLocaleTimeString("vi-VN"));
      } catch {
        /* ignore background draft error */
      }
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [canEdit, dirty, activeImage?.id, cells, spots]);

  // Mutations
  const addSpotMutation = useMutation({
    mutationFn: ({ pos, color }: { pos: CanvasPoint; color: "green" | "red" }) =>
      casesApi.addSpot(activeImage!.id, pos, color),
    onSuccess: (res) => {
      pushHistory();
      setSpots((prev) => [...prev, res.spot]);
      setDirty(true);
      if (res.warning) {
        setStatusMsg({ kind: "warn", text: res.warning });
      } else {
        setStatusMsg({ kind: "ok", text: `Đã thêm đốm tín hiệu #${res.spot.id}.` });
      }
    },
    onError: (err) => setStatusMsg({ kind: "err", text: errorMessage(err) }),
  });

  const deleteSpotMutation = useMutation({
    mutationFn: (spotId: number) => casesApi.deleteSpot(spotId),
    onSuccess: (_, spotId) => {
      pushHistory();
      setSpots((prev) => prev.filter((s) => s.id !== spotId));
      setDirty(true);
      setStatusMsg({ kind: "ok", text: `Đã xóa đốm tín hiệu #${spotId}.` });
    },
    onError: (err) => setStatusMsg({ kind: "err", text: errorMessage(err) }),
  });

  const updateCellMutation = useMutation({
    mutationFn: ({ cellId, points }: { cellId: number; points: CanvasPoint[] }) =>
      casesApi.updateCell(cellId, points),
    onSuccess: (updated) => {
      setCells((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
      setDirty(true);
      setStatusMsg({ kind: "ok", text: `Đã cập nhật ranh giới nhân #${updated.id}.` });
    },
    onError: (err) => setStatusMsg({ kind: "err", text: errorMessage(err) }),
  });

  const toggleCellExcludeMutation = useMutation({
    mutationFn: (cell: CanvasCell) =>
      cell.is_excluded ? casesApi.restoreCell(cell.id) : casesApi.excludeCell(cell.id),
    onSuccess: (updated) => {
      pushHistory();
      setCells((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
      setDirty(true);
      setStatusMsg({
        kind: "ok",
        text: updated.is_excluded
          ? `Đã loại bỏ nhân #${updated.id}.`
          : `Đã khôi phục nhân #${updated.id}.`,
      });
    },
    onError: (err) => setStatusMsg({ kind: "err", text: errorMessage(err) }),
  });

  const saveAnnotationsMutation = useMutation({
    mutationFn: () =>
      casesApi.saveAnnotations(activeImage!.id, toAnnotationsPayload(cells, spots)),
    onSuccess: (payload) => {
      setCells(payload.cells);
      setSpots(payload.spots);
      setDirty(false);
      void queryClient.invalidateQueries({ queryKey: ["canvas", activeImage?.id] });
      void queryClient.invalidateQueries({ queryKey: ["case-summary", caseId] });
      setStatusMsg({ kind: "ok", text: "Đã lưu toàn bộ hiệu chỉnh lên máy chủ." });
    },
    onError: (err) => setStatusMsg({ kind: "err", text: errorMessage(err) }),
  });

  const lockMutation = useMutation({
    mutationFn: async () => {
      if (dirty && activeImage?.id) {
        await casesApi.saveAnnotations(activeImage.id, toAnnotationsPayload(cells, spots));
      }
      return casesApi.lockCase(caseId);
    },
    onSuccess: () => {
      setDirty(false);
      void queryClient.invalidateQueries({ queryKey: ["case", caseId] });
      void queryClient.invalidateQueries({ queryKey: ["cases"] });
      void queryClient.invalidateQueries({ queryKey: ["case-summary", caseId] });
      setStatusMsg({ kind: "ok", text: "Đã phê duyệt & khóa kết quả ca xét nghiệm!" });
    },
    onError: (err) => setStatusMsg({ kind: "err", text: errorMessage(err) }),
  });

  // Canvas interactions
  function handleWheel(e: Konva.KonvaEventObject<WheelEvent>) {
    e.evt.preventDefault();
    const stage = stageRef.current;
    if (!stage) return;
    const pointer = stage.getPointerPosition();
    if (!pointer) return;
    const scaleBy = 1.12;
    const nextScale = e.evt.deltaY < 0 ? view.scale * scaleBy : view.scale / scaleBy;
    const clamped = Math.max(0.2, Math.min(6, nextScale));
    const mousePointTo = {
      x: (pointer.x - view.x) / view.scale,
      y: (pointer.y - view.y) / view.scale,
    };
    setView({
      scale: clamped,
      x: pointer.x - mousePointTo.x * clamped,
      y: pointer.y - mousePointTo.y * clamped,
    });
  }

  function handleStageClick(e: Konva.KonvaEventObject<MouseEvent>) {
    if (!canEdit) return;
    if (tool !== "add-green" && tool !== "add-red") return;
    const stage = e.target.getStage();
    const pointer = stage?.getPointerPosition();
    if (!pointer) return;
    const x = Math.round(((pointer.x - view.x) / view.scale) * 10) / 10;
    const y = Math.round(((pointer.y - view.y) / view.scale) * 10) / 10;
    if (x < 0 || y < 0 || x > imgW || y > imgH) {
      setStatusMsg({ kind: "warn", text: "Vui lòng bấm vào bên trong vùng ảnh FISH." });
      return;
    }
    addSpotMutation.mutate({
      pos: { x, y },
      color: tool === "add-green" ? "green" : "red",
    });
  }

  function handleVertexDragMove(cellId: number, vertexIdx: number, x: number, y: number) {
    const cx = Math.max(0, Math.min(imgW, Math.round(x * 10) / 10));
    const cy = Math.max(0, Math.min(imgH, Math.round(y * 10) / 10));
    setCells((prev) =>
      prev.map((c) => {
        if (c.id !== cellId) return c;
        const pts = c.position.points.map((p, idx) => (idx === vertexIdx ? { x: cx, y: cy } : p));
        return { ...c, position: { ...c.position, points: pts } };
      }),
    );
  }

  function handleVertexDragEnd(cellId: number) {
    const target = cells.find((c) => c.id === cellId);
    if (!target) return;
    updateCellMutation.mutate({ cellId, points: target.position.points });
  }

  const activeChannelLabel =
    channels.dapi && channels.fitc && channels.tritc
      ? "Kênh tổng hợp"
      : [channels.dapi && "DAPI", channels.fitc && "FITC", channels.tritc && "TRITC"]
          .filter(Boolean)
          .join(" + ") || "Đã tắt tất cả kênh";

  const visibleCells = showExcluded ? cells : cells.filter((c) => !c.is_excluded);
  const validCellsCount = cells.filter((c) => !c.is_excluded).length;
  const zoomPct = Math.round(view.scale * 100);

  return (
    <div className="flex min-h-screen flex-col bg-[#020617] text-slate-100 lg:h-screen lg:flex-row lg:overflow-hidden">
      {/* Left Control Sidebar */}
      <aside className="flex w-full shrink-0 flex-col border-b border-white/8 bg-[#0b1322] p-4 lg:w-[230px] lg:border-r lg:border-b-0">
        <Link to="/dashboard" className="flex items-center gap-2.5">
          <div className="flex size-8 items-center justify-center rounded-lg bg-gradient-to-br from-cyan-400 to-blue-600 text-slate-950">
            <IconActivity size={17} stroke={2.2} />
          </div>
          <span className="text-sm font-bold text-white">
            FISH <span className="text-cyan-400">Diagnostic</span>
          </span>
        </Link>

        <Link
          to={item ? `/cases/${item.id}` : "/cases"}
          className="mt-4 flex items-center gap-1.5 rounded-xl border border-white/10 bg-[#08101d] px-3 py-2 text-xs font-medium text-slate-300 hover:border-white/25 hover:text-white"
        >
          <IconChevronLeft size={14} />
          Quay lại Hồ sơ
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
        <div className="mt-6">
          <div className="text-[10px] font-semibold tracking-[0.15em] text-slate-500">
            TÁCH KÊNH MÀU
          </div>
          <div className="mt-3 space-y-2">
            <ChannelToggle
              label="DAPI (Nhân)"
              dotCls="bg-blue-400"
              borderCls="border-blue-500/40 bg-blue-500/10 text-blue-200"
              checked={channels.dapi}
              onChange={() => setChannels((c) => ({ ...c, dapi: !c.dapi }))}
            />
            <ChannelToggle
              label="FITC (Xanh)"
              dotCls="bg-emerald-400"
              borderCls="border-emerald-500/40 bg-emerald-500/10 text-emerald-200"
              checked={channels.fitc}
              onChange={() => setChannels((c) => ({ ...c, fitc: !c.fitc }))}
            />
            <ChannelToggle
              label="TRITC (Đỏ)"
              dotCls="bg-rose-400"
              borderCls="border-rose-500/40 bg-rose-500/10 text-rose-200"
              checked={channels.tritc}
              onChange={() => setChannels((c) => ({ ...c, tritc: !c.tritc }))}
            />
          </div>
        </div>

        <div className="mt-6">
          <button
            type="button"
            onClick={() => setShowExcluded((v) => !v)}
            className="flex w-full items-center justify-between rounded-xl border border-white/10 bg-[#08101d] px-3 py-2 text-xs text-slate-300 hover:border-white/25"
          >
            <span>Nhân đã loại bỏ</span>
            {showExcluded ? <IconEye size={14} className="text-cyan-400" /> : <IconEyeOff size={14} />}
          </button>
        </div>

        {draftSavedAt && (
          <div className="mt-auto pt-4 text-[10px] text-slate-500">
            Tự động lưu nháp lúc {draftSavedAt}
          </div>
        )}
      </aside>

      {/* Center Microscopy Canvas (Konva) */}
      <main className="relative flex min-h-[500px] flex-1 flex-col bg-[#030812]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/5 px-5 py-3 text-[11px]">
          <div className="flex items-center gap-3">
            <span className="flex items-center gap-2 font-medium text-slate-300">
              <span className="size-2 rounded-full bg-emerald-400" />
              {item?.case_code ?? `Case #${caseId}`}
            </span>
            {images.length > 1 && (
              <select
                value={activeImage?.id ?? ""}
                onChange={(e) => {
                  setActiveImageId(Number(e.target.value));
                  setSelectedCellId(null);
                }}
                aria-label="Chọn ảnh FISH"
                className="rounded-lg border border-white/10 bg-[#0b1322] px-2 py-1 text-[11px] text-slate-200 outline-none"
              >
                {images.map((img, i) => (
                  <option key={img.id} value={img.id}>
                    Ảnh #{i + 1} ({img.width}×{img.height})
                  </option>
                ))}
              </select>
            )}
          </div>
          <span className="text-slate-500">
            Zoom {zoomPct}% · {activeChannelLabel} ·{" "}
            {tool === "pan"
              ? "Di chuyển"
              : tool === "edit"
                ? "Kéo đỉnh ranh giới nhân"
                : tool === "add-green"
                  ? "Bấm để thêm đốm Xanh (FITC)"
                  : tool === "add-red"
                    ? "Bấm để thêm đốm Đỏ (TRITC)"
                    : "Bấm vào đốm để xóa"}
          </span>
        </div>

        {statusMsg && (
          <div
            className={`border-b px-5 py-2 text-xs ${
              statusMsg.kind === "err"
                ? "border-rose-500/20 bg-rose-500/10 text-rose-300"
                : statusMsg.kind === "warn"
                  ? "border-amber-500/20 bg-amber-500/10 text-amber-300"
                  : "border-emerald-500/20 bg-emerald-500/10 text-emerald-300"
            }`}
          >
            {statusMsg.text}
          </div>
        )}

        <div
          ref={containerRef}
          className="relative flex-1 overflow-hidden"
          style={{
            filter: `brightness(${0.5 + brightness / 100}) contrast(${0.5 + contrast / 100})`,
            cursor:
              tool === "pan"
                ? "grab"
                : tool === "add-green" || tool === "add-red"
                  ? "crosshair"
                  : "default",
          }}
        >
          {caseQuery.isPending || canvasQuery.isPending ? (
            <div className="flex h-full items-center justify-center text-xs text-slate-500">
              Đang tải dữ liệu canvas...
            </div>
          ) : !activeImage ? (
            <div className="flex h-full items-center justify-center px-6 text-center text-xs text-slate-500">
              Hồ sơ chưa có ảnh FISH nào. Hãy tải ảnh lên ở trang Chi tiết Hồ sơ.
            </div>
          ) : (
            <Stage
              ref={stageRef}
              width={stageSize.width}
              height={stageSize.height}
              scaleX={view.scale}
              scaleY={view.scale}
              x={view.x}
              y={view.y}
              draggable={tool === "pan"}
              onDragEnd={(e) => {
                if (e.target === e.target.getStage()) {
                  setView((v) => ({ ...v, x: e.target.x(), y: e.target.y() }));
                }
              }}
              onWheel={handleWheel}
              onClick={handleStageClick}
            >
              {/* Layer 1: Microscopy Background Image */}
              <Layer>
                {bgImage ? (
                  <KonvaImage image={bgImage} width={imgW} height={imgH} />
                ) : (
                  <Line
                    points={[0, 0, imgW, 0, imgW, imgH, 0, imgH]}
                    closed
                    fill="#050d1a"
                    stroke="rgba(255,255,255,0.12)"
                    strokeWidth={1.5 / view.scale}
                  />
                )}
              </Layer>

              {/* Layer 2: Cell Nuclei Polygons */}
              <Layer>
                {channels.dapi &&
                  visibleCells.map((cell) => {
                    const selected = cell.id === activeCellId;
                    const flatPoints = cell.position.points.flatMap((p) => [p.x, p.y]);
                    const strokeColor = cell.is_excluded
                      ? "#fb7185"
                      : selected
                        ? "#67e8f9"
                        : "#22d3ee";
                    return (
                      <Line
                        key={cell.id}
                        points={flatPoints}
                        closed
                        fill={
                          cell.is_excluded
                            ? "rgba(244, 63, 94, 0.12)"
                            : selected
                              ? "rgba(34, 211, 238, 0.18)"
                              : "rgba(59, 130, 246, 0.1)"
                        }
                        stroke={strokeColor}
                        strokeWidth={(selected ? 2.5 : 1.5) / view.scale}
                        dash={cell.is_excluded ? [6 / view.scale, 4 / view.scale] : [4 / view.scale, 3 / view.scale]}
                        onClick={(e) => {
                          if (tool === "add-green" || tool === "add-red") return;
                          e.cancelBubble = true;
                          setSelectedCellId(cell.id);
                        }}
                      />
                    );
                  })}

                {/* Draggable vertex handles in Edit mode for the selected cell */}
                {channels.dapi &&
                  canEdit &&
                  tool === "edit" &&
                  visibleCells
                    .filter((c) => c.id === activeCellId && !c.is_excluded)
                    .flatMap((cell) =>
                      cell.position.points.map((pt, idx) => (
                        <Circle
                          key={`${cell.id}-v-${idx}`}
                          x={pt.x}
                          y={pt.y}
                          radius={5 / view.scale}
                          fill="#67e8f9"
                          stroke="#020617"
                          strokeWidth={1.5 / view.scale}
                          draggable
                          onDragStart={() => pushHistory()}
                          onDragMove={(e) =>
                            handleVertexDragMove(cell.id, idx, e.target.x(), e.target.y())
                          }
                          onDragEnd={() => handleVertexDragEnd(cell.id)}
                        />
                      )),
                    )}
              </Layer>

              {/* Layer 3: Fluorescent Signal Spots */}
              <Layer>
                {spots
                  .filter((s) => (s.color === "green" ? channels.fitc : channels.tritc))
                  .map((s) => (
                    <Circle
                      key={s.id}
                      x={s.position.x}
                      y={s.position.y}
                      radius={(tool === "delete-spot" ? 6 : 4.5) / view.scale}
                      fill={s.color === "green" ? "#34d399" : "#fb7185"}
                      stroke={tool === "delete-spot" ? "#fef08a" : "#020617"}
                      strokeWidth={1.4 / view.scale}
                      onClick={(e) => {
                        if (!canEdit || tool !== "delete-spot") return;
                        e.cancelBubble = true;
                        deleteSpotMutation.mutate(s.id);
                      }}
                    />
                  ))}
              </Layer>
            </Stage>
          )}
        </div>

        {/* Floating Bottom Toolbar */}
        <div className="pointer-events-auto absolute bottom-5 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-xl border border-white/10 bg-[#0d1626]/95 p-1.5 shadow-xl">
          <button
            type="button"
            onClick={() => setView((v) => ({ ...v, scale: Math.min(6, v.scale * 1.2) }))}
            title="Phóng to"
            aria-label="Phóng to"
            className="flex size-8 items-center justify-center rounded-lg text-slate-400 hover:text-white"
          >
            <IconZoomIn size={16} />
          </button>
          <button
            type="button"
            onClick={() => setView((v) => ({ ...v, scale: Math.max(0.2, v.scale / 1.2) }))}
            title="Thu nhỏ"
            aria-label="Thu nhỏ"
            className="flex size-8 items-center justify-center rounded-lg text-slate-400 hover:text-white"
          >
            <IconZoomOut size={16} />
          </button>
          <button
            type="button"
            onClick={fitToView}
            title="Vừa khung hình"
            aria-label="Vừa khung hình"
            className="flex size-8 items-center justify-center rounded-lg text-slate-400 hover:text-white"
          >
            <IconRefresh size={15} />
          </button>

          <span className="mx-1 h-5 w-px bg-white/10" />

          <button
            type="button"
            onClick={() => setTool("pan")}
            title="Di chuyển (Pan)"
            aria-label="Di chuyển"
            className={`flex size-8 items-center justify-center rounded-lg ${
              tool === "pan" ? "bg-blue-600/35 text-cyan-300" : "text-slate-400 hover:text-white"
            }`}
          >
            <IconHandStop size={16} />
          </button>

          {canEdit && (
            <>
              <button
                type="button"
                onClick={() => setTool("edit")}
                title="Chỉnh ranh giới nhân (kéo đỉnh)"
                aria-label="Chỉnh ranh giới nhân"
                className={`flex size-8 items-center justify-center rounded-lg ${
                  tool === "edit" ? "bg-blue-600/35 text-cyan-300" : "text-slate-400 hover:text-white"
                }`}
              >
                <IconPencil size={16} />
              </button>
              <button
                type="button"
                onClick={() => setTool("add-green")}
                title="Thêm đốm Xanh (FITC)"
                aria-label="Thêm đốm Xanh"
                className={`flex size-8 items-center justify-center rounded-lg ${
                  tool === "add-green"
                    ? "bg-emerald-500/25 text-emerald-300"
                    : "text-emerald-400/70 hover:text-emerald-300"
                }`}
              >
                <IconCirclePlus size={16} />
              </button>
              <button
                type="button"
                onClick={() => setTool("add-red")}
                title="Thêm đốm Đỏ (TRITC)"
                aria-label="Thêm đốm Đỏ"
                className={`flex size-8 items-center justify-center rounded-lg ${
                  tool === "add-red"
                    ? "bg-rose-500/25 text-rose-300"
                    : "text-rose-400/70 hover:text-rose-300"
                }`}
              >
                <IconCirclePlus size={16} />
              </button>
              <button
                type="button"
                onClick={() => setTool("delete-spot")}
                title="Xóa đốm tín hiệu"
                aria-label="Xóa đốm tín hiệu"
                className={`flex size-8 items-center justify-center rounded-lg ${
                  tool === "delete-spot"
                    ? "bg-amber-500/25 text-amber-300"
                    : "text-slate-400 hover:text-white"
                }`}
              >
                <IconEraser size={16} />
              </button>

              <span className="mx-1 h-5 w-px bg-white/10" />

              <button
                type="button"
                disabled={history.length === 0}
                onClick={handleUndo}
                title="Hoàn tác (Ctrl+Z)"
                aria-label="Hoàn tác"
                className="flex size-8 items-center justify-center rounded-lg text-slate-400 hover:text-white disabled:opacity-35"
              >
                <IconArrowBackUp size={16} />
              </button>
            </>
          )}
        </div>
      </main>

      {/* Right Summary & Cells Panel */}
      <aside className="flex w-full shrink-0 flex-col border-t border-white/8 bg-[#0b1322] p-5 lg:w-[310px] lg:border-t-0 lg:border-l">
        <div>
          <h1 className="text-base font-bold text-white">
            {item?.description || item?.case_code || `Case #${caseId}`}
          </h1>
          <div className="mt-0.5 text-xs text-slate-500">
            Mã hồ sơ {item?.case_code || "—"}
          </div>
        </div>

        <div className="mt-4 rounded-xl border border-white/8 bg-[#0e192d] p-4">
          <div className="text-[11px] text-slate-400">Tổng quan phân tích</div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-white">{validCellsCount}</span>
            <span className="text-xs text-slate-400">
              / {cells.length} tế bào hợp lệ
            </span>
          </div>
          <div className="mt-2.5 inline-flex items-center gap-1.5 rounded-md border border-cyan-500/25 bg-cyan-500/10 px-2.5 py-1 text-[10px] font-semibold text-cyan-300">
            <span className="size-1.5 rounded-full bg-cyan-400" />
            {spots.length} TÍN HIỆU ĐÃ ĐÁNH DẤU
          </div>
        </div>

        <div className="mt-5 flex items-center justify-between text-[10px] font-semibold tracking-[0.15em] text-slate-400">
          <span>CHI TIẾT TẾ BÀO</span>
          <span className="rounded bg-white/5 px-2 py-0.5 text-slate-400">
            {cells.length} tế bào
          </span>
        </div>

        <div className="mt-3 flex-1 space-y-2.5 overflow-y-auto pr-0.5">
          {cells.length === 0 ? (
            <div className="rounded-xl border border-white/8 bg-[#0e1728] p-4 text-center text-xs text-slate-500">
              Chưa có tế bào nào được phân đoạn trên ảnh này.
            </div>
          ) : (
            cells.map((cell) => {
              const active = cell.id === activeCellId;
              const cellSpots = spots.filter((s) => s.cell_id === cell.id);
              const greenCount = cellSpots.filter((s) => s.color === "green").length;
              const redCount = cellSpots.filter((s) => s.color === "red").length;
              return (
                <div
                  key={cell.id}
                  onClick={() => setSelectedCellId(cell.id)}
                  className={`cursor-pointer rounded-xl border p-3 transition-colors ${
                    cell.is_excluded
                      ? "border-rose-500/25 bg-rose-500/5 opacity-75"
                      : active
                        ? "border-cyan-500/45 bg-[#122038]"
                        : "border-white/8 bg-[#0e1728] hover:border-white/20"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-white">
                      Cell #{cell.id}
                      {cell.is_excluded && (
                        <span className="ml-1.5 text-[10px] font-normal text-rose-400">
                          (Đã loại)
                        </span>
                      )}
                    </span>
                    <div className="flex items-center gap-1 text-[10px] font-semibold">
                      <span className="rounded border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 text-emerald-300">
                        {greenCount} Xanh
                      </span>
                      <span className="rounded border border-rose-500/30 bg-rose-500/10 px-1.5 py-0.5 text-rose-300">
                        {redCount} Đỏ
                      </span>
                    </div>
                  </div>
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <span className="text-[11px] text-slate-400">
                      {cell.classification === "abnormal"
                        ? "Bất thường"
                        : cell.classification === "normal"
                          ? "Bình thường"
                          : "Chưa phân loại"}
                    </span>
                    {canEdit && (
                      <button
                        type="button"
                        disabled={toggleCellExcludeMutation.isPending}
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleCellExcludeMutation.mutate(cell);
                        }}
                        className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-semibold transition-colors ${
                          cell.is_excluded
                            ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20"
                            : "border-rose-500/30 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20"
                        }`}
                      >
                        {cell.is_excluded ? (
                          <>
                            <IconRotateClockwise size={11} /> Khôi phục
                          </>
                        ) : (
                          <>
                            <IconTrash size={11} /> Loại nhân
                          </>
                        )}
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div className="mt-4 space-y-2 border-t border-white/8 pt-4">
          {canEdit && (
            <button
              type="button"
              disabled={saveAnnotationsMutation.isPending || !dirty}
              onClick={() => saveAnnotationsMutation.mutate()}
              className="flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-cyan-500/35 bg-cyan-500/10 text-xs font-semibold text-cyan-200 transition-colors hover:bg-cyan-500/20 disabled:opacity-50"
            >
              <IconDeviceFloppy size={15} />
              {saveAnnotationsMutation.isPending
                ? "Đang lưu..."
                : dirty
                  ? "Lưu thay đổi"
                  : "Đã đồng bộ"}
            </button>
          )}

          <button
            type="button"
            disabled={lockMutation.isPending || item?.is_locked || !isDoctor}
            onClick={() => lockMutation.mutate()}
            className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#22d3ee] text-xs font-bold text-slate-950 shadow-[0_0_24px_rgba(34,211,238,0.3)] transition-colors hover:bg-cyan-300 disabled:opacity-60"
          >
            {item?.is_locked ? <IconLock size={15} /> : <IconCheck size={15} />}
            {!isDoctor
              ? "Chỉ Chuyên gia y tế được khóa kết quả"
              : item?.is_locked
                ? "Ca đã được khóa"
                : lockMutation.isPending
                  ? "Đang xác nhận..."
                  : "Phê duyệt & Khóa kết quả"}
          </button>
        </div>
      </aside>
    </div>
  );
}
