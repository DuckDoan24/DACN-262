/**
 * Lớp gọi API cho backend Django `accounts`.
 *
 *   Auth : POST /auth/login | POST /auth/logout | GET /auth/me | POST /auth/refresh
 *   Admin: GET|POST /admin/users | PATCH /admin/users/{id}/status | GET /admin/audit-logs
 *
 * Base URL lấy từ VITE_API_BASE_URL (mặc định "/api/v1").
 */

const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? "/api/v1").replace(
  /\/$/,
  "",
);

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

export type RoleCode = "AD" | "CG" | "KTV";

export const ROLE_LABEL: Record<RoleCode, string> = {
  AD: "Admin",
  CG: "Bác sĩ",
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

const ACCESS_KEY = "fish_admin_access";
const REFRESH_KEY = "fish_admin_refresh";
const USER_KEY = "fish_admin_user";

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    /* localStorage không khả dụng: bỏ qua */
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
  { params, body, auth = true }: RequestOptions = {},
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

  if (res.status === 401 && auth) {
    if (allowRefresh && (await refreshAccessToken())) {
      return request<T>(method, path, { params, body, auth }, false);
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
    return request<{ message: string }>("POST", "/auth/change-password", { body });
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
};

/* ------------------------------------------------------------------ */
/* Cases, Images, Canvas & Reports (Module 3 - 6)                      */
/* ------------------------------------------------------------------ */

export type CaseStatus = "pending" | "analyzing" | "completed" | "locked";

export interface FishImageItem {
  id: number;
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

export interface CaseItem {
  id: number;
  case_code: string;
  name: string;
  description: string | null;
  test_type: string;
  sample_date: string | null;
  sample_collected_at: string | null;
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
  const data = text ? (JSON.parse(text) as unknown) : null;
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

export const casesApi = {
  listCases(params: { status?: string; q?: string } = {}): Promise<CaseItem[]> {
    return request<CaseItem[]>("GET", "/cases/", { params });
  },

  createCase(body: {
    case_code: string;
    name?: string;
    description?: string;
    test_type?: string;
  }): Promise<CaseItem> {
    return request<CaseItem>("POST", "/cases/", { body });
  },

  getCase(id: number): Promise<CaseItem> {
    return request<CaseItem>("GET", `/cases/${id}/`);
  },

  updateCase(id: number, body: { description?: string; test_type?: string }): Promise<CaseItem> {
    return request<CaseItem>("PATCH", `/cases/${id}/`, { body });
  },

  uploadImage(caseId: number, file: File): Promise<FishImageItem> {
    const fd = new FormData();
    fd.append("original_file", file);
    return requestMultipart<FishImageItem>(`/cases/${caseId}/images/`, fd);
  },

  deleteImage(caseId: number, imgId: number): Promise<void> {
    return request<void>("DELETE", `/cases/${caseId}/images/${imgId}/`);
  },

  analyzeImage(caseId: number, imgId: number): Promise<unknown> {
    return request<unknown>("POST", `/cases/${caseId}/images/${imgId}/analyze/`);
  },

  getCanvas(imageId: number): Promise<CanvasPayload> {
    return request<CanvasPayload>("GET", `/images/${imageId}/canvas`);
  },

  fetchChannelImageUrl(imageId: number, channel: ChannelName): Promise<string | null> {
    return fetchBlobUrl(`/images/${imageId}/channels/${channel}`);
  },

  addSpot(imageId: number, position: CanvasPoint, color: "green" | "red"): Promise<AddSpotResponse> {
    return request<AddSpotResponse>("POST", `/images/${imageId}/spots`, {
      body: { position, color },
    });
  },

  deleteSpot(spotId: number): Promise<void> {
    return request<void>("DELETE", `/spots/${spotId}`);
  },

  updateCell(cellId: number, points: CanvasPoint[]): Promise<CanvasCell> {
    return request<CanvasCell>("PATCH", `/cells/${cellId}`, {
      body: { position: { type: "polygon", points } },
    });
  },

  excludeCell(cellId: number): Promise<CanvasCell> {
    return request<CanvasCell>("DELETE", `/cells/${cellId}`);
  },

  restoreCell(cellId: number): Promise<CanvasCell> {
    return request<CanvasCell>("POST", `/cells/${cellId}/restore`);
  },

  saveAnnotationsDraft(
    imageId: number,
    payload: AnnotationsPayload,
  ): Promise<{ saved_at: string }> {
    return request<{ saved_at: string }>("PUT", `/images/${imageId}/annotations/draft`, {
      body: payload,
    });
  },

  getAnnotationsDraft(
    imageId: number,
  ): Promise<{ payload: AnnotationsPayload; saved_at: string }> {
    return request<{ payload: AnnotationsPayload; saved_at: string }>(
      "GET",
      `/images/${imageId}/annotations/draft`,
    );
  },

  saveAnnotations(imageId: number, payload: AnnotationsPayload): Promise<CanvasPayload> {
    return request<CanvasPayload>("PUT", `/images/${imageId}/annotations`, {
      body: payload,
    });
  },

  lockCase(caseId: number): Promise<CaseItem> {
    return request<CaseItem>("POST", `/cases/${caseId}/lock`);
  },

  getSummary(caseId: number): Promise<CaseSummary> {
    return request<CaseSummary>("GET", `/cases/${caseId}/summary`);
  },

  getClassificationRules(caseId: number): Promise<ClassificationRule> {
    return request<ClassificationRule>("GET", `/cases/${caseId}/classification-rules`);
  },

  updateClassificationRules(
    caseId: number,
    body: ClassificationRule,
  ): Promise<ClassificationRule> {
    return request<ClassificationRule>("PUT", `/cases/${caseId}/classification-rules`, { body });
  },

  classifyCase(caseId: number): Promise<CaseSummary> {
    return request<CaseSummary>("POST", `/cases/${caseId}/classify`);
  },

  exportCsv(caseId: number): Promise<void> {
    return downloadFile(`/cases/${caseId}/export-csv/`, `case_${caseId}.csv`);
  },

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
