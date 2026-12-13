/** Phân trang dùng chung cho Admin Flow và User Flow. */

/** Các số trang cần hiển thị: luôn có trang đầu, cuối, trang hiện tại và hai trang kề. */
function pageWindow(page: number, total: number): (number | "gap-left" | "gap-right")[] {
  const wanted = [1, page - 1, page, page + 1, total]
    .filter((p) => p >= 1 && p <= total)
    .filter((p, i, arr) => arr.indexOf(p) === i)
    .sort((a, b) => a - b);
  const out: (number | "gap-left" | "gap-right")[] = [];
  wanted.forEach((p, i) => {
    if (i > 0 && p - wanted[i - 1] > 1) out.push(i === 1 ? "gap-left" : "gap-right");
    out.push(p);
  });
  return out;
}

export function Pagination({
  page,
  totalPages,
  onChange,
}: {
  page: number;
  totalPages: number;
  onChange: (page: number) => void;
}) {
  const btn =
    "flex h-7 min-w-7 items-center justify-center rounded-md border border-white/10 px-2 text-xs text-slate-400 enabled:hover:text-white disabled:opacity-40";
  return (
    <div className="flex items-center gap-1.5">
      <button
        type="button"
        className={btn}
        disabled={page <= 1}
        onClick={() => onChange(page - 1)}
        aria-label="Trang trước"
      >
        ‹
      </button>
      {pageWindow(page, totalPages).map((p) =>
        typeof p === "string" ? (
          <span key={p} className="px-1 text-xs text-slate-500">
            ...
          </span>
        ) : (
          <button
            key={p}
            type="button"
            onClick={() => onChange(p)}
            aria-current={p === page ? "page" : undefined}
            className={`${btn} ${p === page ? "border-blue-600 bg-blue-600 text-white" : ""}`}
          >
            {p}
          </button>
        ),
      )}
      <button
        type="button"
        className={btn}
        disabled={page >= totalPages}
        onClick={() => onChange(page + 1)}
        aria-label="Trang sau"
      >
        ›
      </button>
    </div>
  );
}
