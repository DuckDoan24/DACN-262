/**
 * Lớp gọi API cho backend Django `accounts`.
 *
 * Quy ước chung (theo fish-cdss-api-list.xlsx, áp dụng cho CẢ Admin Flow và User Flow):
 *   - Tiền tố /api/v1, KHÔNG có dấu "/" ở cuối đường dẫn.
 *   - API danh sách trả { data, meta: { page, per_page, total } }, phân trang bằng page/per_page.
 *   - Ảnh được định danh trực tiếp bằng /images/{id} (không lồng dưới /cases).
 *
 * Base URL lấy từ VITE_API_BASE_URL (mặc định "/api/v1").
 */

const API_BASE = (import.meta.env.VITE_API_BASE_URL || "/api/v1").replace(
  /\/$/,
  "",
);

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

export type RoleCode = "AD" | "CG" | "KTV";

export const ROLE_LABEL: Record<RoleCode, string> = {
  AD: "Admin",
  CG: "Chuyên gia y tế",
  KTV: "Kỹ thuật viên",
};

export interface ApiUser {
  id: number;
  username: string;
  email: string;
  name: string;
  first_name: string;
  last_name: string;
  role: RoleCode;
  role_display: string;
  phone: string | null;
  is_active: boolean;
  date_joined: string;
  last_login: string | null;
}

export interface SessionUser {
  id: number;
  name: string;
  email: string;
  role: RoleCode;
  role_display: string;
  is_active: boolean;
}

export interface AuditLog {
  id: number;
  created_at: string;
  user_id: number | null;
  user_name: string;
  action: string;
}

export interface Paginated<T> {
  count: number;
  data: T[];
  meta: {
    page: number;
    per_page: number;
    total: number;
    total_pages: number;
  };
}

/* ------------------------------------------------------------------ */
/* Lưu phiên đăng nhập                                                 */
/* ------------------------------------------------------------------ */

// Phiên dùng chung cho mọi vai trò (AD, CG, KTV).
const ACCESS_KEY = "fish_access";
const REFRESH_KEY = "fish_refresh";
const USER_KEY = "fish_user";

function read(key: string): string | null {
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string | null) {
  try {
    if (value === null) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, value);
  } catch {
    /* sessionStorage không khả dụng: bỏ qua */
  }
}

export function getAccessToken(): string | null {
  return read(ACCESS_KEY);
}

export function getSessionUser(): SessionUser | null {
  const raw = read(USER_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as SessionUser;
  } catch {
    return null;
  }
}

function saveSession(access: string, refresh: string | null, user?: SessionUser) {
  write(ACCESS_KEY, access);
  if (refresh) write(REFRESH_KEY, refresh);
  if (user) write(USER_KEY, JSON.stringify(user));
}

export function clearSession() {
  write(ACCESS_KEY, null);
  write(REFRESH_KEY, null);
  write(USER_KEY, null);
}

/* ------------------------------------------------------------------ */
/* Lỗi                                                                 */
/* ------------------------------------------------------------------ */

export class ApiError extends Error {
  status: number;
  data: unknown;
  constructor(status: number, data: unknown, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.data = data;
  }
}

/** Gom mọi dạng lỗi của DRF ({detail}, {error}, {field: [msg]}) thành một chuỗi. */
function flatten(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(flatten);
  if (value && typeof value === "object") {
    return Object.values(value as Record<string, unknown>).flatMap(flatten);
  }
  return [];
}

function buildMessage(data: unknown, status: number): string {
  if (status === 413) return "Tệp vượt quá dung lượng cho phép.";
  if (status === 415) return "Định dạng tệp không được hỗ trợ (chỉ nhận .tif, .tiff, .png).";
  if (status === 423) return "Ca xét nghiệm đã bị khóa, không thể chỉnh sửa.";
  if (status === 403) return "Bạn không có quyền thực hiện thao tác này.";
  if (status >= 500) return "Máy chủ gặp lỗi. Vui lòng thử lại sau.";
  if (typeof data === "string") {
    // Trang lỗi HTML (ví dụ 404 của proxy) không nên hiển thị thô.
    return data.trimStart().startsWith("<") ? `Lỗi ${status}` : data;
  }
  const messages = flatten(data);
  if (messages.length) return messages.join(" ");
  if (status === 404) return "Không tìm thấy dữ liệu.";
  return `Yêu cầu thất bại (${status}).`;
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return "Đã xảy ra lỗi không xác định.";
}

/* ------------------------------------------------------------------ */
/* HTTP client                                                         */
/* ------------------------------------------------------------------ */

type Params = Record<string, string | number | boolean | null | undefined>;

interface RequestOptions {
  params?: Params;
  body?: unknown;
  /** false cho các endpoint công khai (login, refresh). */
  auth?: boolean;
  /**
   * false: 401 KHÔNG bị coi là hết phiên (không refresh, không đá về /login).
   * Dùng cho endpoint mà 401 mang nghĩa nghiệp vụ, ví dụ sai mật khẩu hiện tại.
   */
  sessionOn401?: boolean;
}

function buildUrl(path: string, params?: Params): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params ?? {})) {
    if (value !== undefined && value !== null && value !== "") {
      query.set(key, String(value));
    }
  }
  const qs = query.toString();
  return `${API_BASE}${path}${qs ? `?${qs}` : ""}`;
}

let refreshInFlight: Promise<boolean> | null = null;

/** Đổi refresh token lấy access token mới. Gộp các lần gọi đồng thời thành một. */
function refreshAccessToken(): Promise<boolean> {
  const refresh = read(REFRESH_KEY);
  if (!refresh) return Promise.resolve(false);
  if (!refreshInFlight) {
    refreshInFlight = (async () => {
      try {
        const res = await fetch(buildUrl("/auth/refresh"), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ refresh }),
        });
        if (!res.ok) return false;
        const data = (await res.json()) as { access?: string; refresh?: string };
        if (!data.access) return false;
        saveSession(data.access, data.refresh ?? null);
        return true;
      } catch {
        return false;
      } finally {
        refreshInFlight = null;
      }
    })();
  }
  return refreshInFlight;
}

async function request<T>(
  method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE",
  path: string,
  { params, body, auth = true, sessionOn401 = true }: RequestOptions = {},
  allowRefresh = true,
): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const token = getAccessToken();
  if (auth && token) headers.Authorization = `Bearer ${token}`;

  let res: Response;
  try {
    res = await fetch(buildUrl(path, params), {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, null, "Không thể kết nối tới máy chủ. Vui lòng thử lại.");
  }

  if (res.status === 401 && auth && sessionOn401) {
    if (allowRefresh && (await refreshAccessToken())) {
      return request<T>(method, path, { params, body, auth, sessionOn401 }, false);
    }
    // Phiên hết hạn và không làm mới được: đăng xuất và về trang đăng nhập.
    clearSession();
    if (window.location.pathname !== "/login") window.location.assign("/login");
  }

  if (res.status === 204) return undefined as T;

  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }

  if (!res.ok) throw new ApiError(res.status, data, buildMessage(data, res.status));
  return data as T;
}

/* ------------------------------------------------------------------ */
/* Auth                                                                */
/* ------------------------------------------------------------------ */

interface LoginResponse {
  token: string;
  access: string;
  refresh: string;
  user: SessionUser;
}

export const authApi = {
  /** POST /auth/login — `identifier` là email hoặc username. */
  async login(identifier: string, password: string): Promise<SessionUser> {
    const data = await request<LoginResponse>("POST", "/auth/login", {
      auth: false,
      body: { email: identifier, password },
    });
    saveSession(data.access ?? data.token, data.refresh, data.user);
    return data.user;
  },

  /** POST /auth/change-password — Đổi mật khẩu (FR-03). */
  changePassword(body: {
    current_password: string;
    new_password: string;
    new_password_confirmation: string;
  }): Promise<{ message: string }> {
    // Backend trả 401 khi sai mật khẩu hiện tại: hiển thị lỗi, không đăng xuất người dùng.
    return request<{ message: string }>("POST", "/auth/change-password", {
      body,
      sessionOn401: false,
    });
  },

  /** POST /auth/logout — hủy refresh token trên server (lỗi mạng cũng vẫn đăng xuất cục bộ). */
  async logout(): Promise<void> {
    const refresh = read(REFRESH_KEY);
    try {
      await request<void>("POST", "/auth/logout", { body: { refresh } });
    } catch {
      /* bỏ qua */
    } finally {
      clearSession();
    }
  },
};

/* ------------------------------------------------------------------ */
/* Admin                                                               */
/* ------------------------------------------------------------------ */

function withTotalPages<T>(
  res: Omit<Paginated<T>, "meta"> & {
    meta: Omit<Paginated<T>["meta"], "total_pages"> & { total_pages?: number };
  },
): Paginated<T> {
  const { total, per_page } = res.meta;
  return {
    ...res,
    meta: {
      ...res.meta,
      total_pages: res.meta.total_pages ?? Math.max(1, Math.ceil(total / (per_page || 1))),
    },
  };
}

export interface ListUsersParams {
  q?: string;
  role?: RoleCode;
  is_active?: boolean;
  page?: number;
  per_page?: number;
}

export interface CreateUserBody {
  name: string;
  email: string;
  password: string;
  role: RoleCode;
  phone?: string;
}

export interface UpdateUserBody {
  name?: string;
  email?: string;
  role?: RoleCode;
  phone?: string;
  password?: string;
  is_active?: boolean;
}

export interface ListAuditLogsParams {
  action?: string;
  user_id?: number;
  /** ISO datetime */
  from?: string;
  /** ISO datetime */
  to?: string;
  page?: number;
  per_page?: number;
}

export const adminApi = {
  /** STT 5 — GET /admin/users */
  async listUsers(params: ListUsersParams = {}): Promise<Paginated<ApiUser>> {
    const res = await request<Paginated<ApiUser>>("GET", "/admin/users", {
      params: { ...params },
    });
    return withTotalPages(res);
  },

  /** STT 6 — POST /admin/users */
  createUser(body: CreateUserBody): Promise<ApiUser> {
    return request<ApiUser>("POST", "/admin/users", {
      body: {
        name: body.name,
        email: body.email,
        password: body.password,
        role: body.role,
        ...(body.phone ? { phone: body.phone } : {}),
      },
    });
  },

  /** STT 8 — PUT /admin/users/{id} */
  updateUser(id: number, body: UpdateUserBody): Promise<ApiUser> {
    return request<ApiUser>("PUT", `/admin/users/${id}`, { body });
  },

  /** STT 9 — PATCH /admin/users/{id}/status */
  setUserActive(id: number, isActive: boolean): Promise<ApiUser> {
    return request<ApiUser>("PATCH", `/admin/users/${id}/status`, {
      body: { is_active: isActive },
    });
  },

  /** STT 10 — GET /admin/audit-logs */
  async listAuditLogs(params: ListAuditLogsParams = {}): Promise<Paginated<AuditLog>> {
    const res = await request<Paginated<AuditLog>>("GET", "/admin/audit-logs", {
      params: { ...params },
    });
    return withTotalPages(res);
  },

  async listCases(params: ListAdminCasesParams = {}): Promise<Paginated<AdminCaseItem>> {
    const res = await request<Paginated<AdminCaseItem>>("GET", "/cases", {
      params: { ...params },
    });
    return withTotalPages(res);
  },

  deleteCase(id: number): Promise<void> {
    return request<void>("DELETE", `/cases/${id}`);
  },
};

export interface ListAdminCasesParams {
  q?: string;
  status?: CaseStatus;
  page?: number;
  per_page?: number;
}

/** Dòng trong bảng quản lý ca của Admin. */
export interface AdminCaseItem {
  id: number;
  /** Mã mẫu. */
  name: string;
  test_type: string;
  sample_date: string | null;
  status: CaseStatus;
  is_locked: boolean;
  /** Số ảnh thuộc ca (nếu backend trả). */
  image_count?: number;
  /** Tên người tạo (nếu backend trả). */
  created_by_name?: string | null;
  created_at: string;
}

/* ------------------------------------------------------------------ */
/* Cases, Images, Canvas & Reports (Module 3 - 6)                      */
/* ------------------------------------------------------------------ */

export type CaseStatus = "pending" | "analyzing" | "completed" | "locked";

export interface FishImageItem {
  id: number;
  name: string;
  case_id: number;
  original_file: string | null;
  image_path: string;
  width: number;
  height: number;
  status: "uploaded" | "analyzing" | "analyzed" | "failed";
  is_modified: boolean;
  analysis_result: unknown;
  uploaded_at: string;
  created_at: string;
}

export const CASE_STATUS_LABEL: Record<CaseStatus, string> = {
  pending: "Chờ xử lý",
  analyzing: "Đang phân tích",
  completed: "Đã hoàn thành",
  locked: "Đã khóa",
};

export const IMAGE_STATUS_LABEL: Record<FishImageItem["status"], string> = {
  uploaded: "Đã tải lên",
  analyzing: "Đang phân tích",
  analyzed: "Đã phân tích",
  failed: "Phân tích lỗi",
};

export const MAGNIFICATIONS = ["40x", "63x", "100x"] as const;
export const TEST_TYPES = ["HER2", "ALK", "BCR-ABL1", "ROS1"] as const;

/** Định dạng tệp và dung lượng tối đa được chấp nhận khi tải ảnh (FR-09). */
export const UPLOAD_ACCEPT = ".png,.tif,.tiff";
export const UPLOAD_MAX_MB = 200;

export function validateUploadFile(file: File): string | null {
  if (!/\.(png|tiff?)$/i.test(file.name)) {
    return `Tệp "${file.name}" sai định dạng (chỉ nhận .tif, .tiff, .png).`;
  }
  if (file.size > UPLOAD_MAX_MB * 1024 * 1024) {
    return `Tệp "${file.name}" vượt quá ${UPLOAD_MAX_MB} MB.`;
  }
  return null;
}

export interface CaseItem {
  id: number;
  /** Mã mẫu, duy nhất (FR-07). */
  name: string;
  description: string | null;
  test_type: string;
  sample_date: string | null;
  magnification: string | null;
  stain_type: string | null;
  status: CaseStatus;
  is_locked: boolean;
  result: string | null;
  expected_result: string | null;
  created_by: number;
  created_at: string;
  updated_at: string;
  verified_by: number | null;
  verified_at: string | null;
  images: FishImageItem[];
}

export interface CanvasPoint {
  x: number;
  y: number;
}

export interface CanvasCell {
  id: number;
  index: number;
  image_id: number;
  position: { type: "polygon"; points: CanvasPoint[] };
  is_manual: boolean;
  is_excluded: boolean;
  classification: "normal" | "abnormal" | null;
  spot_count: number;
}

export interface CanvasSpot {
  id: number;
  image_id: number;
  cell_id: number | null;
  position: CanvasPoint;
  color: "green" | "red";
  is_manual: boolean;
}

export interface CanvasPayload {
  image: FishImageItem;
  cells: CanvasCell[];
  spots: CanvasSpot[];
}

export interface ReportItem {
  id: number;
  case_id: number;
  format: string;
  path: string;
  is_draft: boolean;
  created_at: string;
}

export interface ClassificationRule {
  channel: "green" | "red";
  normal_spot_count: number;
  abnormal_min_spot_count: number;
}

export interface CaseSummary {
  case_id: number;
  total_cells: number;
  valid_cells: number;
  excluded_cells: number;
  normal_cells: number;
  abnormal_cells: number;
  unclassified_cells: number;
  spot_distribution: { spots_per_cell: number; cell_count: number }[];
  rules: ClassificationRule;
  is_locked: boolean;
}

export interface AnnotationsPayload {
  cells: {
    id?: number | null;
    position: { type: "polygon"; points: CanvasPoint[] };
    is_excluded: boolean;
    is_manual: boolean;
  }[];
  spots: {
    id?: number | null;
    cell_id?: number | null;
    position: CanvasPoint;
    color: "green" | "red";
    is_manual: boolean;
  }[];
}

export interface AddSpotResponse {
  spot: CanvasSpot;
  warning: string | null;
  cell_spot_count: number | null;
  cell_spot_counts: Record<string, number> | null;
}

export type ChannelName = "composite" | "dapi" | "green" | "red";

/** Tải nhị phân có kèm token; trả null nếu 404 (chưa có dữ liệu). */
async function fetchBlob(path: string, params?: Params, allowRefresh = true): Promise<Blob | null> {
  const headers: Record<string, string> = {};
  const token = getAccessToken();
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(buildUrl(path, params), { method: "GET", headers });
  if (res.status === 401 && allowRefresh && (await refreshAccessToken())) {
    return fetchBlob(path, params, false);
  }
  if (res.status === 404) return null;
  if (!res.ok) throw new ApiError(res.status, null, `Tải dữ liệu thất bại (${res.status}).`);
  return res.blob();
}

async function fetchBlobUrl(
  path: string,
  params?: Params,
  allowRefresh = true,
): Promise<string | null> {
  const headers: Record<string, string> = {};
  const token = getAccessToken();
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(buildUrl(path, params), { method: "GET", headers });
  if (res.status === 401 && allowRefresh && (await refreshAccessToken())) {
    return fetchBlobUrl(path, params, false);
  }
  if (res.status === 404) return null;
  if (!res.ok) {
    throw new ApiError(res.status, null, `Tải dữ liệu thất bại (${res.status}).`);
  }
  const blob = await res.blob();
  return URL.createObjectURL(blob);
}

async function requestMultipart<T>(path: string, formData: FormData, allowRefresh = true): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json" };
  const token = getAccessToken();
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(buildUrl(path), { method: "POST", headers, body: formData });
  if (res.status === 401 && allowRefresh && (await refreshAccessToken())) {
    return requestMultipart<T>(path, formData, false);
  }
  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }
  if (!res.ok) throw new ApiError(res.status, data, buildMessage(data, res.status));
  return data as T;
}

async function downloadFile(
  path: string,
  fallbackName: string,
  params?: Params,
  allowRefresh = true,
): Promise<void> {
  const headers: Record<string, string> = {};
  const token = getAccessToken();
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(buildUrl(path, params), { method: "GET", headers });
  if (res.status === 401 && allowRefresh && (await refreshAccessToken())) {
    return downloadFile(path, fallbackName, params, false);
  }
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    let data: unknown = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = text;
      }
    }
    throw new ApiError(res.status, data, buildMessage(data, res.status));
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fallbackName;
  a.click();
  URL.revokeObjectURL(url);
}

export interface ListCasesParams {
  q?: string;
  status?: CaseStatus;
  /** Lọc theo loại xét nghiệm — cần backend hỗ trợ tham số này. */
  test_type?: string;
  /** "-created_at" (mới nhất) | "created_at" (cũ nhất) — cần backend hỗ trợ (DRF OrderingFilter). */
  ordering?: string;
  page?: number;
  per_page?: number;
}

export interface CreateCaseBody {
  name: string;
  test_type: string;
  sample_date: string;
  description?: string;
}

export interface UpdateCaseBody {
  description?: string;
  magnification?: string | null;
  stain_type?: string | null;
  expected_result?: string | null;
}

export interface AnalysisStatus {
  image_id: number;
  status: "pending" | "running" | "done" | "failed";
  progress?: number;
  error?: string | null;
}

export const casesApi = {
  /** STT 11 — GET /cases */
  async listCases(params: ListCasesParams = {}): Promise<Paginated<CaseItem>> {
    const res = await request<Paginated<CaseItem>>("GET", "/cases", { params: { ...params } });
    return withTotalPages(res);
  },

  /** STT 12 — POST /cases */
  createCase(body: CreateCaseBody): Promise<CaseItem> {
    return request<CaseItem>("POST", "/cases", { body });
  },

  /** STT 13 — GET /cases/{id} */
  getCase(id: number): Promise<CaseItem> {
    return request<CaseItem>("GET", `/cases/${id}`);
  },

  /** STT 14 — PATCH /cases/{id} (FR-08) */
  updateCase(id: number, body: UpdateCaseBody): Promise<CaseItem> {
    return request<CaseItem>("PATCH", `/cases/${id}`, { body });
  },

  /** STT 15 — PATCH /cases/{id}/status */
  updateCaseStatus(id: number, status: Exclude<CaseStatus, "locked">): Promise<CaseItem> {
    return request<CaseItem>("PATCH", `/cases/${id}/status`, { body: { status } });
  },

  /** STT 17 — POST /cases/{caseId}/images (multipart, trường `file`) */
  uploadImage(caseId: number, file: File): Promise<FishImageItem> {
    const fd = new FormData();
    fd.append("file", file);
    return requestMultipart<FishImageItem>(`/cases/${caseId}/images`, fd);
  },

  /** STT 20 — DELETE /images/{id} */
  deleteImage(imageId: number): Promise<void> {
    return request<void>("DELETE", `/images/${imageId}`);
  },

  /** STT 21 — POST /images/{id}/analyze (202: job đã vào hàng đợi) */
  analyzeImage(imageId: number): Promise<AnalysisStatus> {
    return request<AnalysisStatus>("POST", `/images/${imageId}/analyze`);
  },

  /** STT 22 — GET /images/{id}/analysis-status */
  getAnalysisStatus(imageId: number): Promise<AnalysisStatus> {
    return request<AnalysisStatus>("GET", `/images/${imageId}/analysis-status`);
  },

  /** STT 24 */
  getCanvas(imageId: number): Promise<CanvasPayload> {
    return request<CanvasPayload>("GET", `/images/${imageId}/canvas`);
  },

  /** STT 25 */
  fetchChannelImageUrl(imageId: number, channel: ChannelName): Promise<string | null> {
    return fetchBlobUrl(`/images/${imageId}/channels/${channel}`);
  },

  /** STT 25 — dạng Blob. null = chưa có ảnh xem trước (thường do ảnh chưa được AI phân tích). */
  fetchChannelImageBlob(imageId: number, channel: ChannelName): Promise<Blob | null> {
    return fetchBlob(`/images/${imageId}/channels/${channel}`);
  },

  /** STT 27 */
  addSpot(imageId: number, position: CanvasPoint, color: "green" | "red"): Promise<AddSpotResponse> {
    return request<AddSpotResponse>("POST", `/images/${imageId}/spots`, {
      body: { position, color },
    });
  },

  /** STT 28 */
  deleteSpot(spotId: number): Promise<void> {
    return request<void>("DELETE", `/spots/${spotId}`);
  },

  /** STT 30 */
  updateCell(cellId: number, points: CanvasPoint[]): Promise<CanvasCell> {
    return request<CanvasCell>("PATCH", `/cells/${cellId}`, {
      body: { position: { type: "polygon", points } },
    });
  },

  /** STT 31 */
  excludeCell(cellId: number): Promise<CanvasCell> {
    return request<CanvasCell>("DELETE", `/cells/${cellId}`);
  },

  /** STT 32 */
  restoreCell(cellId: number): Promise<CanvasCell> {
    return request<CanvasCell>("POST", `/cells/${cellId}/restore`);
  },

  /** STT 33 */
  saveAnnotationsDraft(
    imageId: number,
    payload: AnnotationsPayload,
  ): Promise<{ saved_at: string }> {
    return request<{ saved_at: string }>("PUT", `/images/${imageId}/annotations/draft`, {
      body: payload,
    });
  },

  /** Đọc bản nháp (đi kèm STT 33). Trả null nếu chưa có nháp. */
  async getAnnotationsDraft(
    imageId: number,
  ): Promise<{ payload: AnnotationsPayload; saved_at: string } | null> {
    try {
      return await request<{ payload: AnnotationsPayload; saved_at: string }>(
        "GET",
        `/images/${imageId}/annotations/draft`,
      );
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) return null;
      throw err;
    }
  },

  /** STT 34 */
  saveAnnotations(imageId: number, payload: AnnotationsPayload): Promise<CanvasPayload> {
    return request<CanvasPayload>("PUT", `/images/${imageId}/annotations`, {
      body: payload,
    });
  },

  /** STT 35 */
  lockCase(caseId: number): Promise<CaseItem> {
    return request<CaseItem>("POST", `/cases/${caseId}/lock`);
  },

  /** STT 36 */
  getSummary(caseId: number): Promise<CaseSummary> {
    return request<CaseSummary>("GET", `/cases/${caseId}/summary`);
  },

  /** STT 37 */
  getClassificationRules(caseId: number): Promise<ClassificationRule> {
    return request<ClassificationRule>("GET", `/cases/${caseId}/classification-rules`);
  },

  /** STT 38 */
  updateClassificationRules(
    caseId: number,
    body: ClassificationRule,
  ): Promise<ClassificationRule> {
    return request<ClassificationRule>("PUT", `/cases/${caseId}/classification-rules`, { body });
  },

  /** STT 39 */
  classifyCase(caseId: number): Promise<CaseSummary> {
    return request<CaseSummary>("POST", `/cases/${caseId}/classify`);
  },

  /** STT 44 — GET /cases/{id}/export?format=&scope= */
  exportCaseData(
    caseId: number,
    format: "csv" | "json",
    scope: "valid" | "all" = "valid",
  ): Promise<void> {
    return downloadFile(
      `/cases/${caseId}/export`,
      `case_${caseId}_${scope}.${format}`,
      { format, scope },
    );
  },
};

export const reportsApi = {
  async listByCase(caseId: number): Promise<ReportItem[]> {
    const res = await request<{ data: ReportItem[] }>("GET", `/cases/${caseId}/reports`);
    return res.data;
  },

  createReport(caseId: number, conclusion: string): Promise<ReportItem> {
    return request<ReportItem>("POST", `/cases/${caseId}/reports`, { body: { conclusion } });
  },

  fetchPreviewPdfUrl(caseId: number, conclusion: string): Promise<string | null> {
    return fetchBlobUrl(`/cases/${caseId}/reports/preview`, { conclusion });
  },

  downloadReport(reportId: number, filename?: string): Promise<void> {
    return downloadFile(`/reports/${reportId}/download`, filename ?? `report_${reportId}.pdf`);
  },
};