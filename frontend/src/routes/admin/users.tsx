import {
  IconChevronRight,
  IconEdit,
  IconLock,
  IconLockOpen,
  IconPlus,
  IconSearch,
  IconStethoscope,
  IconTable,
  IconUser,
} from "@tabler/icons-react";
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useState } from "react";

import { Pagination } from "@/components/admin/AdminShell";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  adminApi,
  ApiError,
  errorMessage,
  getSessionUser,
  ROLE_LABEL,
  type ApiUser,
  type RoleCode,
  type UpdateUserBody,
} from "@/lib/api";
import { formatDate, formatLastLogin, initials } from "@/lib/format";
import { useDebouncedValue, useDocumentTitle } from "@/lib/hooks";

const PER_PAGE = 10;

const roleStyle: Record<RoleCode, string> = {
  AD: "border-amber-500/30 bg-amber-500/10 text-amber-300",
  CG: "border-blue-500/30 bg-blue-500/10 text-blue-300",
  KTV: "border-white/10 bg-white/5 text-slate-200",
};

const card = "rounded-2xl border border-white/8 bg-[#0f1829]";
const dialogField =
  "h-11 w-full rounded-lg border border-[#334155] bg-[#182337] px-3.5 text-sm font-normal text-slate-100 outline-none placeholder:text-slate-500 focus:border-blue-500";

const FIELD_LABEL: Record<string, string> = {
  name: "Họ và tên",
  email: "Email",
  password: "Mật khẩu",
  role: "Phân quyền",
  phone: "Số điện thoại",
  username: "Tên đăng nhập",
};

/** Việt hóa các thông báo mặc định (tiếng Anh) của DRF cho form tạo tài khoản. */
function createUserErrorMessage(error: unknown): string {
  if (
    error instanceof ApiError &&
    (error.status === 400 || error.status === 422) &&
    error.data &&
    typeof error.data === "object"
  ) {
    const raw = error.data as Record<string, unknown>;
    const fieldErrors =
      raw.errors && typeof raw.errors === "object" ? (raw.errors as Record<string, unknown>) : raw;
    const lines = Object.entries(fieldErrors).flatMap(([field, value]) =>
      (Array.isArray(value) ? value : [value])
        .filter((m): m is string => typeof m === "string")
        .map((m) => {
          const label = FIELD_LABEL[field] ?? field;
          if (/already exists|đã được sử dụng|đã tồn tại/i.test(m)) return `${label} này đã được sử dụng.`;
          const min = m.match(/at least (\d+) characters/i);
          if (min) return `${label} phải có ít nhất ${min[1]} ký tự.`;
          if (/valid email/i.test(m)) return `${label} không hợp lệ.`;
          if (/blank|required|null/i.test(m)) return `${label} không được để trống.`;
          return m;
        }),
    );
    if (lines.length) return lines.join(" ");
  }
  return errorMessage(error);
}

const emptyForm = {
  name: "",
  email: "",
  password: "",
  role: "" as RoleCode | "",
  phone: "",
};

function Stat({
  label,
  value,
  icon,
  children,
}: {
  label: string;
  value: string;
  icon: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className={`${card} p-5`}>
      <div className="flex items-start justify-between">
        <div>
          <div className="text-xs text-slate-400">{label}</div>
          <div className="mt-2 text-[26px] font-bold">{value}</div>
        </div>
        <div className="flex size-9 items-center justify-center rounded-lg border border-white/10 text-slate-300">
          {icon}
        </div>
      </div>
      <div className="mt-3">{children}</div>
    </div>
  );
}

export default function UsersRoute() {
  useDocumentTitle("Quản lý người dùng - FISH Admin");
  const queryClient = useQueryClient();
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const debouncedQ = useDebouncedValue(q.trim());
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [saveError, setSaveError] = useState("");
  const [editUser, setEditUser] = useState<ApiUser | null>(null);
  const [editForm, setEditForm] = useState({
    name: "",
    email: "",
    role: "KTV" as RoleCode,
    phone: "",
    password: "",
    confirm_password: "",
    is_active: true,
  });
  const [editError, setEditError] = useState("");
  const [actionError, setActionError] = useState("");
  const currentUserId = getSessionUser()?.id;

  // STT 5: danh sách có tìm kiếm + phân trang phía server
  const list = useQuery({
    queryKey: ["admin", "users", { q: debouncedQ, page }],
    queryFn: () => adminApi.listUsers({ q: debouncedQ, page, per_page: PER_PAGE }),
    placeholderData: keepPreviousData,
  });

  // Số liệu thống kê: dùng `meta.total` của các truy vấn per_page=1
  const stats = useQuery({
    queryKey: ["admin", "user-stats"],
    queryFn: async () => {
      const [all, active, doctors, technicians] = await Promise.all([
        adminApi.listUsers({ per_page: 1 }),
        adminApi.listUsers({ per_page: 1, is_active: true }),
        adminApi.listUsers({ per_page: 1, role: "CG" }),
        adminApi.listUsers({ per_page: 1, role: "KTV" }),
      ]);
      return {
        total: all.meta.total,
        active: active.meta.total,
        doctors: doctors.meta.total,
        technicians: technicians.meta.total,
      };
    },
  });

  function refresh() {
    void queryClient.invalidateQueries({ queryKey: ["admin", "users"] });
    void queryClient.invalidateQueries({ queryKey: ["admin", "user-stats"] });
  }

  // STT 6: tạo tài khoản
  const createUser = useMutation({
    mutationFn: adminApi.createUser,
    onSuccess: () => {
      refresh();
      setPage(1);
      setCreateOpen(false);
      setForm(emptyForm);
    },
    onError: (error) => setSaveError(createUserErrorMessage(error)),
  });

  // STT 8: cập nhật tài khoản
  const updateUser = useMutation({
    mutationFn: ({ id, body }: { id: number; body: UpdateUserBody }) =>
      adminApi.updateUser(id, body),
    onSuccess: () => {
      refresh();
      setEditUser(null);
      setEditError("");
    },
    onError: (error) => setEditError(createUserErrorMessage(error)),
  });

  // STT 9: khóa / mở khóa
  const toggleStatus = useMutation({
    mutationFn: ({ id, isActive }: { id: number; isActive: boolean }) =>
      adminApi.setUserActive(id, isActive),
    onSuccess: refresh,
    onError: (error) => setActionError(errorMessage(error)),
  });

  function handleCreate(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaveError("");
    if (!form.role) return;
    createUser.mutate({
      name: form.name.trim(),
      email: form.email.trim(),
      password: form.password,
      role: form.role,
      phone: form.phone.trim(),
    });
  }

  function openEdit(user: ApiUser) {
    setEditError("");
    setEditUser(user);
    setEditForm({
      name: user.name,
      email: user.email,
      role: user.role,
      phone: user.phone ?? "",
      password: "",
      confirm_password: "",
      is_active: user.is_active,
    });
  }

  function handleUpdate(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editUser) return;
    setEditError("");
    if (editForm.password !== editForm.confirm_password) {
      setEditError("Mật khẩu xác nhận không khớp.");
      return;
    }
    updateUser.mutate({
      id: editUser.id,
      body: {
        name: editForm.name.trim(),
        email: editForm.email.trim(),
        role: editForm.role,
        phone: editForm.phone.trim(),
        password: editForm.password,
        is_active: editForm.is_active,
      },
    });
  }

  function handleToggle(user: ApiUser) {
    const next = !user.is_active;
    const verb = next ? "mở khóa" : "khóa";
    if (!window.confirm(`Bạn có chắc muốn ${verb} tài khoản ${user.email}?`)) return;
    setActionError("");
    toggleStatus.mutate({ id: user.id, isActive: next });
  }

  const users = list.data?.data ?? [];
  const total = list.data?.meta.total ?? 0;
  const totalPages = list.data?.meta.total_pages ?? 1;
  const from = total === 0 ? 0 : (page - 1) * PER_PAGE + 1;
  const to = (page - 1) * PER_PAGE + users.length;

  const s = stats.data;
  const technicianPct = s && s.total > 0 ? Math.round((s.technicians / s.total) * 100) : 0;
  const doctorPct = s && s.total > 0 ? Math.round((s.doctors / s.total) * 100) : 0;
  const fmt = (n: number | undefined) => (n === undefined ? "—" : n.toLocaleString("en-US"));

  return (
    <div className="mx-auto max-w-[1094px]">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="text-[11px] font-semibold tracking-[0.2em] text-cyan-400">
            USER MANAGEMENT / {formatDate(new Date())}
          </div>
          <h1 className="mt-2 text-4xl font-bold">Quản lý Người dùng 👥</h1>
          <p className="mt-2 text-sm text-slate-500">
            Quản lý quyền truy cập và tài khoản y tế trong hệ thống.
          </p>
        </div>
      </div>

      <div className="mt-8 grid gap-4 md:grid-cols-3">
        <Stat label="Tổng người dùng" value={fmt(s?.total)} icon={<IconUser size={16} />}>
          <span className="text-xs text-emerald-400">
            {fmt(s?.active)} <span className="text-slate-500">đang hoạt động</span>
          </span>
        </Stat>
        <Stat
          label="Bác sĩ chuyên khoa"
          value={fmt(s?.doctors)}
          icon={<IconStethoscope size={16} className="text-cyan-400" />}
        >
          <span className="text-xs text-cyan-400">
            {doctorPct}% <span className="text-slate-500">tổng số người dùng</span>
          </span>
        </Stat>
        <Stat label="Kỹ thuật viên" value={fmt(s?.technicians)} icon={<IconTable size={16} />}>
          <div className="h-1 rounded-full bg-white/10">
            <div
              className="h-1 rounded-full bg-blue-500"
              style={{ width: `${technicianPct}%` }}
            />
          </div>
          <div className="mt-2 text-[11px] text-slate-500">
            {technicianPct}% tổng số người dùng
          </div>
        </Stat>
      </div>

      <div className={`${card} mt-4 flex flex-wrap items-center justify-between gap-3 p-3`}>
        <div className="flex items-center gap-3">
          <div className="flex size-9 items-center justify-center rounded-lg bg-blue-500/10 text-blue-400">
            <IconPlus size={16} />
          </div>
          <div>
            <div className="text-xs font-semibold">Thao tác nhanh</div>
            <div className="text-[11px] text-slate-500">Tạo tài khoản cho nhân sự y tế</div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            setSaveError("");
            setCreateOpen(true);
          }}
          className="flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-xs font-semibold hover:bg-blue-500"
        >
          Thêm tài khoản y tế mới <IconChevronRight size={12} />
        </button>
      </div>

      <div className={`${card} mt-6 overflow-hidden`}>
        <div className="flex flex-wrap items-center justify-between gap-3 p-5">
          <div>
            <div className="text-sm font-semibold">Danh sách người dùng</div>
            <div className="mt-1 text-[11px] text-slate-500">
              Hiển thị {users.length} trong {total.toLocaleString("en-US")} tài khoản
            </div>
          </div>
          <div className="relative w-full sm:w-72">
            <IconSearch
              size={14}
              className="absolute top-1/2 left-3 -translate-y-1/2 text-slate-500"
            />
            <input
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setPage(1);
              }}
              placeholder="Tìm theo tên, email hoặc số điện thoại..."
              className="h-9 w-full rounded-lg border border-white/10 bg-transparent pr-3 pl-9 text-xs outline-none placeholder:text-slate-500 focus:border-blue-500/60"
            />
          </div>
        </div>

        {(list.isError || actionError) && (
          <p role="alert" className="border-y border-rose-500/20 bg-rose-500/10 px-5 py-3 text-xs text-rose-300">
            {list.isError ? errorMessage(list.error) : actionError}
          </p>
        )}

        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-left">
            <thead>
              <tr className="border-y border-white/5 text-[10px] tracking-[0.15em] text-slate-500">
                <th className="px-5 py-4 font-medium">NGƯỜI DÙNG</th>
                <th className="px-3 py-4 font-medium">VAI TRÒ</th>
                <th className="px-3 py-4 font-medium">TRẠNG THÁI</th>
                <th className="px-3 py-4 font-medium">ĐĂNG NHẬP CUỐI</th>
                <th className="px-5 py-4 text-right font-medium">THAO TÁC</th>
              </tr>
            </thead>
            <tbody>
              {list.isPending && (
                <tr>
                  <td colSpan={5} className="px-5 py-10 text-center text-xs text-slate-500">
                    Đang tải...
                  </td>
                </tr>
              )}
              {!list.isPending && users.length === 0 && !list.isError && (
                <tr>
                  <td colSpan={5} className="px-5 py-10 text-center text-xs text-slate-500">
                    Không có người dùng phù hợp.
                  </td>
                </tr>
              )}
              {users.map((u) => (
                <tr key={u.id} className="border-b border-white/5">
                  <td className="px-5 py-4">
                    <div className="flex items-center gap-3">
                      <div className="flex size-9 items-center justify-center rounded-full bg-slate-700/60 text-[11px] font-bold">
                        {initials(u.name)}
                      </div>
                      <div>
                        <div className="text-sm font-semibold">{u.name}</div>
                        <div className="text-[11px] text-slate-500">{u.email}</div>
                      </div>
                    </div>
                  </td>
                  <td className="px-3">
                    <span
                      className={`rounded-md border px-2 py-1 text-[10px] font-semibold ${roleStyle[u.role] ?? roleStyle.KTV}`}
                    >
                      {ROLE_LABEL[u.role] ?? u.role_display}
                    </span>
                  </td>
                  <td className="px-3 text-xs">
                    {u.is_active ? (
                      <span className="flex items-center gap-1.5 text-emerald-400">
                        <span className="size-1.5 rounded-full bg-emerald-400" /> Hoạt động
                      </span>
                    ) : (
                      <span className="flex items-center gap-1.5 text-rose-400">
                        <span className="size-1.5 rounded-full bg-rose-400" /> Đã khóa
                      </span>
                    )}
                  </td>
                  <td className="px-3 text-xs text-slate-400">{formatLastLogin(u.last_login)}</td>
                  <td className="px-5 text-right">
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => openEdit(u)}
                        title="Chỉnh sửa tài khoản"
                        aria-label="Chỉnh sửa tài khoản"
                        className="inline-flex size-8 items-center justify-center rounded-lg text-slate-500 hover:bg-white/5 hover:text-cyan-300"
                      >
                        <IconEdit size={16} />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggle(u)}
                        // Không cho Admin tự khóa chính mình (tránh mất quyền truy cập hệ thống).
                        disabled={toggleStatus.isPending || u.id === currentUserId}
                        title={
                          u.id === currentUserId
                            ? "Không thể khóa tài khoản đang đăng nhập"
                            : u.is_active
                              ? "Khóa tài khoản"
                              : "Mở khóa tài khoản"
                        }
                        aria-label={u.is_active ? "Khóa tài khoản" : "Mở khóa tài khoản"}
                        className="inline-flex size-8 items-center justify-center rounded-lg text-slate-500 hover:bg-white/5 hover:text-white disabled:opacity-40"
                      >
                        {u.is_active ? <IconLock size={16} /> : <IconLockOpen size={16} />}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 p-5">
          <div className="text-[11px] text-slate-500">
            Hiển thị {from}–{to} trên {total.toLocaleString("en-US")} người dùng
          </div>
          <Pagination page={page} totalPages={totalPages} onChange={setPage} />
        </div>
      </div>

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent
          aria-describedby={undefined}
          overlayClassName="bg-[#020617]/75 backdrop-blur-[8px]"
          className="max-w-[780px] gap-0 rounded-[14px] border-[#334155] bg-[#131C2D] p-0 text-slate-100 shadow-[0_25px_70px_rgba(0,0,0,0.5)]"
        >
          <DialogHeader className="space-y-2 border-b border-slate-600/30 px-6 pt-7 pb-5 text-left sm:px-8">
            <DialogTitle className="text-2xl leading-[1.2] font-bold text-slate-50">
              Thêm tài khoản y tế mới
            </DialogTitle>
            <DialogDescription className="text-sm text-slate-400">
              Tạo tài khoản cho nhân sự y tế và cấp quyền truy cập hệ thống.
            </DialogDescription>
          </DialogHeader>
          <form className="px-6 pt-6 pb-8 sm:px-8" onSubmit={handleCreate}>
            <div className="grid gap-x-5 gap-y-[22px] sm:grid-cols-2">
              <label className="flex flex-col gap-2 text-[13px] font-semibold text-slate-200">
                <span>
                  Họ và tên <span className="text-blue-400">*</span>
                </span>
                <input
                  autoFocus
                  required
                  maxLength={120}
                  value={form.name}
                  onChange={(e) => setForm((c) => ({ ...c, name: e.target.value }))}
                  placeholder="Nhập họ và tên"
                  className={dialogField}
                />
              </label>
              <label className="flex flex-col gap-2 text-[13px] font-semibold text-slate-200">
                <span>
                  Email công việc <span className="text-blue-400">*</span>
                </span>
                <input
                  required
                  type="email"
                  maxLength={254}
                  value={form.email}
                  onChange={(e) => setForm((c) => ({ ...c, email: e.target.value }))}
                  placeholder="ten@benhvien.vn"
                  className={dialogField}
                />
              </label>
              <label className="flex flex-col gap-2 text-[13px] font-semibold text-slate-200">
                <span>
                  Phân quyền (Role) <span className="text-blue-400">*</span>
                </span>
                <select
                  required
                  value={form.role}
                  onChange={(e) => setForm((c) => ({ ...c, role: e.target.value as RoleCode | "" }))}
                  className={dialogField}
                >
                  <option value="" disabled>
                    Chọn vai trò
                  </option>
                  {/* UC Tạo tài khoản: Admin chỉ cấp tài khoản Chuyên gia y tế / Kỹ thuật viên */}
                  <option value="CG">{ROLE_LABEL.CG}</option>
                  <option value="KTV">{ROLE_LABEL.KTV}</option>
                </select>
              </label>
              <label className="flex flex-col gap-2 text-[13px] font-semibold text-slate-200">
                <span>
                  Mật khẩu ban đầu <span className="text-blue-400">*</span>
                </span>
                <input
                  required
                  type="password"
                  minLength={6}
                  autoComplete="new-password"
                  value={form.password}
                  onChange={(e) => setForm((c) => ({ ...c, password: e.target.value }))}
                  placeholder="Tối thiểu 6 ký tự"
                  className={dialogField}
                />
              </label>
              <label className="flex flex-col gap-2 text-[13px] font-semibold text-slate-200">
                Số điện thoại
                <input
                  type="tel"
                  maxLength={20}
                  value={form.phone}
                  onChange={(e) => setForm((c) => ({ ...c, phone: e.target.value }))}
                  placeholder="+84 9xx xxx xxx"
                  className={dialogField}
                />
              </label>
            </div>
            {saveError && (
              <p role="alert" className="mt-4 text-sm text-rose-400">
                {saveError}
              </p>
            )}
            <div className="mt-7 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="h-11 rounded-lg border border-[#334155] bg-[#0f1829] px-5 text-sm font-semibold text-slate-200 hover:bg-white/5"
              >
                Hủy bỏ
              </button>
              <button
                type="submit"
                disabled={createUser.isPending}
                className="h-11 rounded-lg bg-blue-600 px-5 text-sm font-semibold text-white shadow-[0_8px_20px_rgba(37,99,235,0.35)] hover:bg-blue-500 disabled:opacity-60"
              >
                {createUser.isPending ? "Đang tạo..." : "Tạo tài khoản"}
              </button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(editUser)} onOpenChange={(open) => !open && setEditUser(null)}>
        <DialogContent
          aria-describedby={undefined}
          overlayClassName="bg-[#020617]/75 backdrop-blur-[8px]"
          className="max-w-[680px] gap-0 rounded-[14px] border-[#334155] bg-[#131C2D] p-0 text-slate-100 shadow-[0_25px_70px_rgba(0,0,0,0.5)]"
        >
          <DialogHeader className="space-y-2 border-b border-slate-600/30 px-6 pt-7 pb-5 text-left sm:px-8">
            <DialogTitle className="text-2xl leading-[1.2] font-bold text-slate-50">
              Chỉnh sửa tài khoản
            </DialogTitle>
            <DialogDescription className="text-sm text-slate-400">
              Cập nhật họ tên, email, số điện thoại, mật khẩu và phân quyền của nhân sự.
            </DialogDescription>
          </DialogHeader>
          <form className="px-6 pt-6 pb-8 sm:px-8" onSubmit={handleUpdate}>
            <div className="grid gap-x-5 gap-y-5 sm:grid-cols-2">
              <label className="flex flex-col gap-2 text-[13px] font-semibold text-slate-200">
                <span>
                  Họ và tên <span className="text-blue-400">*</span>
                </span>
                <input
                  required
                  maxLength={120}
                  value={editForm.name}
                  onChange={(e) => setEditForm((c) => ({ ...c, name: e.target.value }))}
                  className={dialogField}
                />
              </label>
              <label className="flex flex-col gap-2 text-[13px] font-semibold text-slate-200">
                <span>
                  Email công việc <span className="text-blue-400">*</span>
                </span>
                <input
                  required
                  type="email"
                  maxLength={254}
                  value={editForm.email}
                  onChange={(e) => setEditForm((c) => ({ ...c, email: e.target.value }))}
                  className={dialogField}
                />
              </label>
              <label className="flex flex-col gap-2 text-[13px] font-semibold text-slate-200">
                <span>
                  Phân quyền (Role) <span className="text-blue-400">*</span>
                </span>
                <select
                  required
                  value={editForm.role}
                  onChange={(e) => setEditForm((c) => ({ ...c, role: e.target.value as RoleCode }))}
                  className={dialogField}
                >
                  <option value="CG">{ROLE_LABEL.CG}</option>
                  <option value="KTV">{ROLE_LABEL.KTV}</option>
                  {editUser?.role === "AD" && <option value="AD">{ROLE_LABEL.AD}</option>}
                </select>
              </label>
              <label className="flex flex-col gap-2 text-[13px] font-semibold text-slate-200">
                Số điện thoại
                <input
                  type="tel"
                  maxLength={20}
                  value={editForm.phone}
                  onChange={(e) => setEditForm((c) => ({ ...c, phone: e.target.value }))}
                  placeholder="+84 9xx xxx xxx"
                  className={dialogField}
                />
              </label>
              <label className="flex flex-col gap-2 text-[13px] font-semibold text-slate-200">
                Mật khẩu
                <input
                  maxLength={120}
                  value={editForm.password}
                  onChange={(e) => setEditForm((c) => ({ ...c, password: e.target.value }))}
                  placeholder="Để trống nếu không muốn thay đổi"
                  className={dialogField}
                />
              </label>
              <label className="flex flex-col gap-2 text-[13px] font-semibold text-slate-200">
                Xác nhận mật khẩu
                <input
                  maxLength={120}
                  value={editForm.confirm_password}
                  onChange={(e) => setEditForm((c) => ({ ...c, confirm_password: e.target.value }))}
                  placeholder=""
                  className={dialogField}
                />
              </label>
            </div>
            {editError && (
              <p role="alert" className="mt-4 text-sm text-rose-400">
                {editError}
              </p>
            )}
            <div className="mt-7 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setEditUser(null)}
                className="h-11 rounded-lg border border-[#334155] bg-[#0f1829] px-5 text-sm font-semibold text-slate-200 hover:bg-white/5"
              >
                Hủy bỏ
              </button>
              <button
                type="submit"
                disabled={updateUser.isPending}
                className="h-11 rounded-lg bg-blue-600 px-5 text-sm font-semibold text-white shadow-[0_8px_20px_rgba(37,99,235,0.35)] hover:bg-blue-500 disabled:opacity-60"
              >
                {updateUser.isPending ? "Đang lưu..." : "Lưu thay đổi"}
              </button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
