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

import { blobToSource, loadOriginalImage } from "@/lib/image-loader";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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

/**
 * Mỗi thao tác hiệu chỉnh đã được ghi lên server ngay (POST/DELETE spot, PATCH/DELETE cell),
 * nên Undo phải gọi API NGƯỢC lại chứ không chỉ khôi phục state phía client.
 */
type HistoryEntry =
  | { kind: "add-spot"; spotId: number }
  | { kind: "delete-spot"; spot: CanvasSpot }
  | { kind: "cell-points"; cellId: number; points: CanvasPoint[] }
  | { kind: "toggle-cell"; cellId: number; wasExcluded: boolean };

const HISTORY_LIMIT = 30;

/** id âm = bản ghi tạm (khôi phục từ nháp, chưa có trên server) → gửi null để server tạo mới. */
const serverId = (id: number) => (id > 0 ? id : null);

function toAnnotationsPayload(cells: CanvasCell[], spots: CanvasSpot[]): AnnotationsPayload {
  return {
    cells: cells.map((c) => ({
      id: serverId(c.id),
      position: c.position,
      is_excluded: c.is_excluded,
      is_manual: c.is_manual,
    })),
    spots: spots.map((s) => ({
      id: serverId(s.id),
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
  // Workspace nằm ngoài UserShell nên phải tự chặn Admin (API Canvas chỉ dành cho KTV, CG).
  if (getSessionUser()?.role === "AD") return <Navigate to="/monitoring" replace />;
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
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [dirty, setDirty] = useState(false);
  const [lockConfirmOpen, setLockConfirmOpen] = useState(false);
  const [draftOffer, setDraftOffer] = useState<{ payload: AnnotationsPayload; saved_at: string } | null>(
    null,
  );

  // Luôn giữ bản mới nhất của cells/spots cho timer lưu nháp mà không phải tạo lại interval.
  const cellsRef = useRef<CanvasCell[]>([]);
  const spotsRef = useRef<CanvasSpot[]>([]);
  useEffect(() => {
    cellsRef.current = cells;
    spotsRef.current = spots;
  }, [cells, spots]);

  useEffect(() => {
    if (canvasQuery.data) {
      setCells(canvasQuery.data.cells);
      setSpots(canvasQuery.data.spots);
      setHistory([]);
      setDirty(false);
      setDraftOffer(null);
    }
  }, [canvasQuery.data]);

  const pushHistory = useCallback((entry: HistoryEntry) => {
    setHistory((prev) => [...prev.slice(-(HISTORY_LIMIT - 1)), entry]);
  }, []);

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

  // Có bản nháp tự động lưu trên server → đề nghị khôi phục (FR-20, NFR lưu nháp 30 giây).
  const loadedImageId = canvasQuery.data?.image.id;
  useEffect(() => {
    if (!canEdit || !loadedImageId) return;
    let cancelled = false;
    casesApi
      .getAnnotationsDraft(loadedImageId)
      .then((draft) => {
        if (!cancelled && draft) setDraftOffer(draft);
      })
      .catch(() => {
        /* không có nháp hoặc lỗi mạng: bỏ qua */
      });
    return () => {
      cancelled = true;
    };
  }, [canEdit, loadedImageId]);

  function restoreDraft() {
    if (!draftOffer || !activeImage) return;
    const imageId = activeImage.id;
    const restoredSpots: CanvasSpot[] = draftOffer.payload.spots.map((sp, i) => ({
      id: sp.id ?? -(i + 1),
      image_id: imageId,
      cell_id: sp.cell_id ?? null,
      position: sp.position,
      color: sp.color,
      is_manual: sp.is_manual,
    }));
    const restoredCells: CanvasCell[] = draftOffer.payload.cells.map((c, i) => ({
      id: c.id ?? -(i + 1),
      index: cells.find((x) => x.id === c.id)?.index ?? Math.max(0, ...cells.map((x) => x.index)) + i + 1,
      image_id: imageId,
      position: c.position,
      is_manual: c.is_manual,
      is_excluded: c.is_excluded,
      classification: null,
      spot_count: restoredSpots.filter((sp) => sp.cell_id === c.id).length,
    }));
    setCells(restoredCells);
    setSpots(restoredSpots);
    setHistory([]);
    setDirty(true);
    setDraftOffer(null);
    setStatusMsg({
      kind: "warn",
      text: "Đã khôi phục bản nháp. Bấm “Lưu thay đổi” để ghi chính thức lên máy chủ.",
    });
  }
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

  const [bgImage, setBgImage] = useState<HTMLImageElement | HTMLCanvasElement | null>(null);
  const [bgStatus, setBgStatus] = useState<{ kind: "loading" | "ok" | "error"; text?: string }>({
    kind: "loading",
  });

  useEffect(() => {
    if (!activeImage?.id) {
      setBgImage(null);
      setBgStatus({ kind: "error", text: "Ca này chưa có ảnh nào." });
      return;
    }
    const image = activeImage;
    let cancelled = false;
    let revoke: () => void = () => {};
    setBgStatus({ kind: "loading" });

    async function load() {
      // 1) Ảnh xem trước PNG 8-bit do AI Service sinh ra (chỉ có sau khi phân tích).
      let previewNote = "";
      try {
        const blob = await casesApi.fetchChannelImageBlob(image.id, channelName);
        if (blob) {
          const res = await blobToSource(blob, channels);
          if (cancelled) return res.kind === "ok" ? res.revoke() : undefined;
          if (res.kind === "ok") {
            revoke = res.revoke;
            setBgImage(res.source);
            setBgStatus({ kind: "ok" });
            return;
          }
          previewNote = res.reason;
        } else {
          previewNote = "chưa có ảnh xem trước theo kênh (ảnh chưa được AI phân tích)";
        }
      } catch (err) {
        previewNote = errorMessage(err);
      }

      // 2) Dự phòng: tải ảnh gốc có kèm token, tự giải mã TIFF trong trình duyệt.
      if (!image.original_file) {
        if (!cancelled) {
          setBgImage(null);
          setBgStatus({ kind: "error", text: `Không có ảnh để hiển thị: ${previewNote}.` });
        }
        return;
      }
      const res = await loadOriginalImage(image.original_file, channels);
      if (cancelled) {
        if (res.kind === "ok") res.revoke();
        return;
      }
      if (res.kind === "ok") {
        revoke = res.revoke;
        setBgImage(res.source);
        setBgStatus({ kind: "ok" });
      } else {
        setBgImage(null);
        setBgStatus({ kind: "error", text: `${res.reason} (Ảnh xem trước: ${previewNote}.)` });
      }
    }

    void load();
    return () => {
      cancelled = true;
      revoke();
    };
    // channels chỉ ảnh hưởng khi tự giải mã TIFF nhiều trang; channelName đã đổi theo channels.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeImage, channelName, channels.dapi, channels.fitc, channels.tritc]);

  // Undo: thực hiện thao tác ngược trên server rồi cập nhật state (FR-18, luồng A1).
  const undoMutation = useMutation({
    mutationFn: async (entry: HistoryEntry) => {
      switch (entry.kind) {
        case "add-spot":
          if (entry.spotId > 0) await casesApi.deleteSpot(entry.spotId);
          return { entry } as const;
        case "delete-spot": {
          const res = await casesApi.addSpot(activeImage!.id, entry.spot.position, entry.spot.color);
          return { entry, spot: res.spot } as const;
        }
        case "cell-points":
          return { entry, cell: await casesApi.updateCell(entry.cellId, entry.points) } as const;
        case "toggle-cell":
          return {
            entry,
            cell: entry.wasExcluded
              ? await casesApi.excludeCell(entry.cellId)
              : await casesApi.restoreCell(entry.cellId),
          } as const;
      }
    },
    onSuccess: (res) => {
      const { entry } = res;
      setHistory((prev) => prev.slice(0, -1));
      if (entry.kind === "add-spot") {
        setSpots((prev) => prev.filter((sp) => sp.id !== entry.spotId));
      } else if (entry.kind === "delete-spot" && "spot" in res && res.spot) {
        const newSpot: CanvasSpot = res.spot;
        setSpots((prev) => [...prev, newSpot]);
        // Đốm được tạo lại có id mới: cập nhật các bước cũ còn tham chiếu id cũ.
        setHistory((prev) =>
          prev.map((h) =>
            h.kind === "add-spot" && h.spotId === entry.spot.id ? { ...h, spotId: newSpot.id } : h,
          ),
        );
      } else if ("cell" in res && res.cell) {
        const updated = res.cell;
        setCells((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
      }
      setDirty(true);
      setStatusMsg({ kind: "ok", text: "Đã hoàn tác 1 bước." });
    },
    onError: (err) => setStatusMsg({ kind: "err", text: `Không hoàn tác được: ${errorMessage(err)}` }),
  });

  const handleUndo = useCallback(() => {
    if (!canEdit || history.length === 0 || undoMutation.isPending) return;
    undoMutation.mutate(history[history.length - 1]);
  }, [canEdit, history, undoMutation]);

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

  // Tự động lưu nháp mỗi 30 giây khi có thay đổi (FR-20 / NFR).
  // Đọc dữ liệu qua ref để timer không bị khởi động lại sau mỗi lần chỉnh sửa.
  useEffect(() => {
    if (!canEdit || !dirty || !activeImage?.id) return;
    const imageId = activeImage.id;
    const timer = window.setInterval(async () => {
      try {
        const res = await casesApi.saveAnnotationsDraft(
          imageId,
          toAnnotationsPayload(cellsRef.current, spotsRef.current),
        );
        setDraftSavedAt(new Date(res.saved_at).toLocaleTimeString("vi-VN"));
      } catch {
        /* lỗi lưu nháp nền: bỏ qua, lần sau thử lại */
      }
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [canEdit, dirty, activeImage?.id]);

  // Cảnh báo khi đóng/tải lại tab mà chưa lưu chính thức.
  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  // Mutations
  const addSpotMutation = useMutation({
    mutationFn: ({ pos, color }: { pos: CanvasPoint; color: "green" | "red" }) =>
      casesApi.addSpot(activeImage!.id, pos, color),
    onSuccess: (res) => {
      pushHistory({ kind: "add-spot", spotId: res.spot.id });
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
    // Đốm tạm (id âm, từ nháp) chưa có trên server: chỉ xóa phía client.
    mutationFn: (spotId: number) => (spotId > 0 ? casesApi.deleteSpot(spotId) : Promise.resolve()),
    onSuccess: (_, spotId) => {
      const removed = spots.find((s) => s.id === spotId);
      if (removed) pushHistory({ kind: "delete-spot", spot: removed });
      setSpots((prev) => prev.filter((s) => s.id !== spotId));
      setDirty(true);
      setStatusMsg({ kind: "ok", text: `Đã xóa đốm tín hiệu #${spotId}.` });
    },
    onError: (err) => setStatusMsg({ kind: "err", text: errorMessage(err) }),
  });

  const updateCellMutation = useMutation({
    mutationFn: ({ cellId, points }: { cellId: number; points: CanvasPoint[]; before: CanvasPoint[] }) =>
      casesApi.updateCell(cellId, points),
    onSuccess: (updated, { before }) => {
      pushHistory({ kind: "cell-points", cellId: updated.id, points: before });
      setCells((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
      setDirty(true);
      setStatusMsg({ kind: "ok", text: `Đã cập nhật ranh giới Cell#${updated.index}.` });
    },
    onError: (err, { cellId, before }) => {
      // Ghi thất bại: trả viền nhân về vị trí trước khi kéo.
      setCells((prev) =>
        prev.map((c) => (c.id === cellId ? { ...c, position: { ...c.position, points: before } } : c)),
      );
      setStatusMsg({ kind: "err", text: errorMessage(err) });
    },
  });

  const toggleCellExcludeMutation = useMutation({
    mutationFn: (cell: CanvasCell) =>
      cell.is_excluded ? casesApi.restoreCell(cell.id) : casesApi.excludeCell(cell.id),
    onSuccess: (updated) => {
      pushHistory({ kind: "toggle-cell", cellId: updated.id, wasExcluded: !updated.is_excluded });
      setCells((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
      setDirty(true);
      setStatusMsg({
        kind: "ok",
        text: updated.is_excluded
          ? `Đã loại bỏ Cell#${updated.index}.`
          : `Đã khôi phục Cell#${updated.index}.`,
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
      setHistory([]); // id có thể đã đổi sau khi ghi hàng loạt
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
      setHistory([]);
      setLockConfirmOpen(false);
      void queryClient.invalidateQueries({ queryKey: ["case", caseId] });
      void queryClient.invalidateQueries({ queryKey: ["cases"] });
      void queryClient.invalidateQueries({ queryKey: ["case-summary", caseId] });
      setStatusMsg({ kind: "ok", text: "Đã phê duyệt & khóa kết quả ca xét nghiệm!" });
    },
    onError: (err) => {
      setLockConfirmOpen(false);
      setStatusMsg({ kind: "err", text: errorMessage(err) });
    },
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

  // Toạ độ viền nhân trước khi kéo, dùng cho Undo và để hoàn lại nếu ghi thất bại.
  const dragOriginRef = useRef<CanvasPoint[] | null>(null);

  function handleVertexDragStart(cellId: number) {
    dragOriginRef.current = cells.find((c) => c.id === cellId)?.position.points ?? null;
  }

  function handleVertexDragEnd(cellId: number) {
    const target = cells.find((c) => c.id === cellId);
    const before = dragOriginRef.current;
    dragOriginRef.current = null;
    if (!target || !before) return;
    updateCellMutation.mutate({ cellId, points: target.position.points, before });
  }

  function handleSelectImage(imageId: number) {
    if (
      dirty &&
      !window.confirm("Ảnh hiện tại có hiệu chỉnh chưa “Lưu thay đổi”. Chuyển ảnh và bỏ các hiệu chỉnh này?")
    ) {
      return;
    }
    setActiveImageId(imageId);
    setSelectedCellId(null);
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
              {item?.name ?? `Case #${caseId}`}
            </span>
            {images.length > 1 && (
              <select
                value={activeImage?.id ?? ""}
                onChange={(e) => handleSelectImage(Number(e.target.value))}
                aria-label="Chọn ảnh FISH"
                className="rounded-lg border border-white/10 bg-[#0b1322] px-2 py-1 text-[11px] text-slate-200 outline-none"
              >
                {images.map((img) => (
                  <option key={img.id} value={img.id}>
                    {img.name} ({img.width}×{img.height})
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

        {draftOffer && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-cyan-500/20 bg-cyan-500/10 px-5 py-2 text-xs text-cyan-200">
            <span>
              Có bản nháp tự động lưu lúc{" "}
              {new Date(draftOffer.saved_at).toLocaleString("vi-VN")}. Khôi phục bản nháp này?
            </span>
            <span className="flex gap-2">
              <button
                type="button"
                onClick={restoreDraft}
                className="rounded-md bg-cyan-400 px-2.5 py-1 font-semibold text-slate-950 hover:bg-cyan-300"
              >
                Khôi phục
              </button>
              <button
                type="button"
                onClick={() => setDraftOffer(null)}
                className="rounded-md border border-white/15 px-2.5 py-1 text-slate-300 hover:text-white"
              >
                Bỏ qua
              </button>
            </span>
          </div>
        )}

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
            <>
            {bgStatus.kind !== "ok" && (
              <div className="pointer-events-none absolute inset-x-0 top-6 z-10 flex justify-center px-6">
                <div
                  role="status"
                  className={`max-w-xl rounded-xl border px-4 py-2.5 text-center text-xs leading-relaxed ${
                    bgStatus.kind === "loading"
                      ? "border-white/10 bg-[#0c1526]/90 text-slate-400"
                      : "border-amber-500/30 bg-amber-500/10 text-amber-200"
                  }`}
                >
                  {bgStatus.kind === "loading" ? "Đang tải ảnh tiêu bản…" : bgStatus.text}
                </div>
              </div>
            )}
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
                          onDragStart={() => handleVertexDragStart(cell.id)}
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
            </>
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
                disabled={history.length === 0 || undoMutation.isPending}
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
            {item?.description || item?.name || `Case #${caseId}`}
          </h1>
          <div className="mt-0.5 text-xs text-slate-500">
            Mã hồ sơ {item?.name || "—"}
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
                      Cell#{cell.index}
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
            onClick={() => setLockConfirmOpen(true)}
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

      {/* Hộp thoại xác nhận khóa kết quả (FR-20, luồng thay thế A1) */}
      <Dialog
        open={lockConfirmOpen}
        onOpenChange={(open) => {
          if (!lockMutation.isPending) setLockConfirmOpen(open);
        }}
      >
        <DialogContent
          overlayClassName="bg-[#020617]/80 backdrop-blur-[8px]"
          className="max-w-[440px] rounded-2xl border border-white/10 bg-[#0d1524] text-slate-100"
        >
          <DialogHeader>
            <DialogTitle className="text-lg font-bold text-white">Phê duyệt & khóa kết quả?</DialogTitle>
            <DialogDescription className="text-xs leading-relaxed text-slate-400">
              Sau khi khóa, mọi công cụ hiệu chỉnh của ca <b className="text-slate-200">{item?.name}</b> sẽ
              bị vô hiệu hóa và không thể mở lại.
              {dirty && " Các hiệu chỉnh chưa lưu của ảnh hiện tại sẽ được lưu trước khi khóa."}
            </DialogDescription>
          </DialogHeader>
          <div className="mt-2 flex justify-end gap-2">
            <button
              type="button"
              disabled={lockMutation.isPending}
              onClick={() => setLockConfirmOpen(false)}
              className="h-9 rounded-lg border border-white/10 px-4 text-xs font-semibold text-slate-300 hover:bg-white/5"
            >
              Hủy bỏ
            </button>
            <button
              type="button"
              disabled={lockMutation.isPending}
              onClick={() => lockMutation.mutate()}
              className="h-9 rounded-lg bg-cyan-400 px-4 text-xs font-semibold text-slate-950 hover:bg-cyan-300 disabled:opacity-60"
            >
              {lockMutation.isPending ? "Đang khóa..." : "Xác nhận khóa"}
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}