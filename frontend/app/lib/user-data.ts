/**
 * Dữ liệu & bộ lưu trữ cục bộ cho User Flow (Bác sĩ / KTV).
 * Dùng tạm cho các màn hình Module 3 & 4 (chưa có API Backend trên `main`),
 * sẵn sàng thay bằng lời gọi API thật khi nhánh module-3-4 hoàn thành.
 */

export type CaseStatus = "pending" | "analyzing" | "completed";

export interface FishCaseImage {
  id: string;
  filename: string;
  size: string;
}

export interface FishCellItem {
  id: number;
  label: string;
  green: number;
  red: number;
  statusNote?: string;
  cx: number;
  cy: number;
  rx: number;
  ry: number;
}

export interface FishCase {
  id: string;
  code: string;
  patientName: string;
  patientCode: string;
  gender: "Nam" | "Nữ";
  age: number;
  testType: "HER2" | "ALK" | "BCR-ABL1" | "ROS1";
  confidence: number;
  status: CaseStatus;
  uploadedAt: string;
  assignedDate: string;
  progress: number;
  notes: string;
  conclusion: string;
  images: FishCaseImage[];
  totalScannedCells: number;
  cells: FishCellItem[];
  timeline: { time: string; text: string }[];
}

export interface DiagnosticReport {
  id: string;
  caseId: string;
  code: string;
  patientName: string;
  testType: "HER2" | "ALK" | "BCR-ABL1" | "ROS1";
  conclusion: string;
  status: "completed" | "draft";
  createdBy: string;
  createdAt: string;
}

const CASES_KEY = "fish_user_cases_v1";
const REPORTS_KEY = "fish_user_reports_v1";

const DEFAULT_CELLS: FishCellItem[] = [
  { id: 1, label: "Cell 01", green: 2, red: 2, cx: 195, cy: 175, rx: 68, ry: 62 },
  {
    id: 2,
    label: "Cell 02",
    green: 1,
    red: 2,
    statusNote: "Cảnh báo bất thường",
    cx: 385,
    cy: 225,
    rx: 64,
    ry: 68,
  },
  { id: 3, label: "Cell 03", green: 2, red: 2, cx: 262, cy: 365, rx: 66, ry: 58 },
  {
    id: 4,
    label: "Cell 04",
    green: 2,
    red: 1,
    statusNote: "Cần kiểm tra lại",
    cx: 360,
    cy: 350,
    rx: 54,
    ry: 50,
  },
];

const INITIAL_CASES: FishCase[] = [
  {
    id: "1",
    code: "FISH-261029-004",
    patientName: "Nguyễn Văn A",
    patientCode: "BN-1024",
    gender: "Nam",
    age: 45,
    testType: "HER2",
    confidence: 98.5,
    status: "pending",
    uploadedAt: "29/10/2026 · 08:42",
    assignedDate: "29/10/2026",
    progress: 100,
    notes: "",
    conclusion: "HER2 Dương tính (Amplified)",
    totalScannedCells: 45,
    cells: DEFAULT_CELLS,
    images: [
      { id: "img-1", filename: "sample_01.tiff", size: "24MB" },
      { id: "img-2", filename: "sample_02.png", size: "18MB" },
      { id: "img-3", filename: "sample_03.png", size: "21MB" },
    ],
    timeline: [
      { time: "08:40 AM", text: "Hồ sơ được tạo" },
      { time: "08:42 AM", text: "Hoàn tất xử lý Pipeline AI, chờ bác sĩ xác nhận" },
    ],
  },
  {
    id: "2",
    code: "FISH-261029-003",
    patientName: "Trần Văn Minh",
    patientCode: "BN-1021",
    gender: "Nam",
    age: 52,
    testType: "ALK",
    confidence: 96.2,
    status: "pending",
    uploadedAt: "28/10/2026 · 16:18",
    assignedDate: "28/10/2026",
    progress: 100,
    notes: "Theo dõi vùng rìa mô phổi.",
    conclusion: "ALK Âm tính",
    totalScannedCells: 38,
    cells: DEFAULT_CELLS,
    images: [
      { id: "img-4", filename: "alk_slide_01.tiff", size: "22MB" },
      { id: "img-5", filename: "alk_slide_02.png", size: "15MB" },
    ],
    timeline: [
      { time: "16:15 PM", text: "Hồ sơ được tạo" },
      { time: "16:18 PM", text: "AI phát hiện 38 nhân tế bào" },
    ],
  },
  {
    id: "3",
    code: "FISH-261029-002",
    patientName: "Lê Thu Hà",
    patientCode: "BN-1019",
    gender: "Nữ",
    age: 39,
    testType: "BCR-ABL1",
    confidence: 91.8,
    status: "analyzing",
    uploadedAt: "28/10/2026 · 11:05",
    assignedDate: "28/10/2026",
    progress: 65,
    notes: "",
    conclusion: "Đang chờ kết quả phân tích",
    totalScannedCells: 26,
    cells: DEFAULT_CELLS,
    images: [
      { id: "img-6", filename: "sample_01.tiff", size: "24MB" },
      { id: "img-7", filename: "sample_02.png", size: "18MB" },
      { id: "img-8", filename: "sample_03.png", size: "21MB" },
    ],
    timeline: [
      { time: "10:00 AM", text: "Hồ sơ được tạo" },
      { time: "10:01 AM", text: "Bắt đầu đưa vào Pipeline AI" },
    ],
  },
  {
    id: "4",
    code: "FISH-261029-001",
    patientName: "Phạm Quốc Anh",
    patientCode: "BN-1012",
    gender: "Nam",
    age: 61,
    testType: "HER2",
    confidence: 99.1,
    status: "completed",
    uploadedAt: "27/10/2026 · 14:20",
    assignedDate: "27/10/2026",
    progress: 100,
    notes: "Đã đối chiếu kiểm duyệt 2 lượt.",
    conclusion: "HER2 Âm tính",
    totalScannedCells: 50,
    cells: DEFAULT_CELLS,
    images: [{ id: "img-9", filename: "her2_final_01.tiff", size: "27MB" }],
    timeline: [
      { time: "14:15 PM", text: "Hồ sơ được tạo" },
      { time: "14:20 PM", text: "Bác sĩ xác nhận kết quả chẩn đoán" },
    ],
  },
  {
    id: "5",
    code: "FISH-261028-009",
    patientName: "Vũ Ngọc Mai",
    patientCode: "BN-1008",
    gender: "Nữ",
    age: 47,
    testType: "ALK",
    confidence: 97.4,
    status: "completed",
    uploadedAt: "26/10/2026 · 09:30",
    assignedDate: "26/10/2026",
    progress: 100,
    notes: "",
    conclusion: "ALK Dương tính",
    totalScannedCells: 42,
    cells: DEFAULT_CELLS,
    images: [{ id: "img-10", filename: "alk_09.png", size: "19MB" }],
    timeline: [
      { time: "09:10 AM", text: "Hồ sơ được tạo" },
      { time: "09:30 AM", text: "Hoàn thành và xuất báo cáo PDF" },
    ],
  },
];

const INITIAL_REPORTS: DiagnosticReport[] = [
  {
    id: "r1",
    caseId: "1",
    code: "FISH-261029-004",
    patientName: "Nguyễn Văn A",
    testType: "HER2",
    conclusion: "HER2 Dương tính (Amplified)",
    status: "completed",
    createdBy: "BS. Minh Anh",
    createdAt: "29/10/2026",
  },
  {
    id: "r2",
    caseId: "2",
    code: "FISH-261028-011",
    patientName: "Trần Văn Bình",
    testType: "ALK",
    conclusion: "ALK Âm tính",
    status: "completed",
    createdBy: "BS. Minh Anh",
    createdAt: "28/10/2026",
  },
  {
    id: "r3",
    caseId: "3",
    code: "FISH-261027-008",
    patientName: "Lê Thu Hà",
    testType: "ROS1",
    conclusion: "ROS1 Dương tính",
    status: "draft",
    createdBy: "BS. Minh Anh",
    createdAt: "27/10/2026",
  },
  {
    id: "r4",
    caseId: "4",
    code: "FISH-261025-002",
    patientName: "Phạm Thị Mai",
    testType: "HER2",
    conclusion: "HER2 Âm tính",
    status: "completed",
    createdBy: "BS. Minh Anh",
    createdAt: "25/10/2026",
  },
  {
    id: "r5",
    caseId: "5",
    code: "FISH-261023-019",
    patientName: "Nguyễn Thị Hồng",
    testType: "HER2",
    conclusion: "HER2 Dương tính (Amplified)",
    status: "completed",
    createdBy: "BS. Minh Anh",
    createdAt: "23/10/2026",
  },
  {
    id: "r6",
    caseId: "5",
    code: "FISH-261020-006",
    patientName: "Đỗ Ngọc Anh",
    testType: "ALK",
    conclusion: "ALK Dương tính",
    status: "draft",
    createdBy: "BS. Minh Anh",
    createdAt: "20/10/2026",
  },
];

export function loadCases(): FishCase[] {
  try {
    const raw = localStorage.getItem(CASES_KEY);
    if (!raw) return INITIAL_CASES;
    const parsed = JSON.parse(raw) as FishCase[];
    return Array.isArray(parsed) && parsed.length ? parsed : INITIAL_CASES;
  } catch {
    return INITIAL_CASES;
  }
}

export function saveCases(cases: FishCase[]): void {
  try {
    localStorage.setItem(CASES_KEY, JSON.stringify(cases));
  } catch {
    /* bỏ qua */
  }
}

export function getCaseById(id: string): FishCase | undefined {
  return loadCases().find((c) => c.id === id);
}

export function updateCase(id: string, patch: Partial<FishCase>): FishCase[] {
  const next = loadCases().map((c) => (c.id === id ? { ...c, ...patch } : c));
  saveCases(next);
  return next;
}

export function loadReports(): DiagnosticReport[] {
  try {
    const raw = localStorage.getItem(REPORTS_KEY);
    if (!raw) return INITIAL_REPORTS;
    const parsed = JSON.parse(raw) as DiagnosticReport[];
    return Array.isArray(parsed) && parsed.length ? parsed : INITIAL_REPORTS;
  } catch {
    return INITIAL_REPORTS;
  }
}

export function saveReports(reports: DiagnosticReport[]): void {
  try {
    localStorage.setItem(REPORTS_KEY, JSON.stringify(reports));
  } catch {
    /* bỏ qua */
  }
}

export const CASE_STATUS_META: Record<
  CaseStatus,
  { label: string; dot: string; badge: string }
> = {
  pending: {
    label: "Chờ xác nhận",
    dot: "bg-amber-400",
    badge: "border-amber-500/30 bg-amber-500/10 text-amber-300",
  },
  analyzing: {
    label: "Đang phân tích",
    dot: "bg-cyan-400",
    badge: "border-cyan-500/30 bg-cyan-500/10 text-cyan-300",
  },
  completed: {
    label: "Đã hoàn thành",
    dot: "bg-emerald-400",
    badge: "border-emerald-500/30 bg-emerald-500/10 text-emerald-300",
  },
};
