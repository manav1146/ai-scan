import type {
  DepartmentRecord,
  IdentificationLogRecord,
  StudentRecord,
  StudentStatus,
} from '../types/models';

export const ID_PATTERN = /^[a-zA-Z0-9_-]+$/;
export const DEPT_CODE_PATTERN = /^[A-Z0-9_-]+$/;
export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/jpg', 'image/png'];
export const ALLOWED_STUDENT_PHOTO_TYPES = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
export const ALLOWED_STUDENT_PHOTO_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp'];

export const REQUIRED_STUDENT_CSV_HEADERS = [
  'enrollmentNumber',
  'fullName',
  'departmentCode',
  'course',
  'semester',
] as const;

export interface ValidationResult {
  valid: boolean;
  errors: Record<string, string>;
}

export interface StudentInput {
  enrollmentNumber: string;
  fullName: string;
  rollNumber?: string;
  departmentId: string;
  course: string;
  semester: string;
  division?: string;
  academicYear?: string;
  admissionYear?: string;
  dateOfBirth?: string;
  gender?: string;
  address?: string;
  mobileNumber?: string;
  email?: string;
  bloodGroup?: string;
  collegeName?: string;
  studentId?: string;
  status: StudentStatus;
  biometricConsent: boolean;
}

export interface DepartmentInput {
  departmentName: string;
  departmentCode: string;
  description?: string;
}

export function sanitizeId(raw: string): string {
  return raw
    .trim()
    .replace(/\s+/g, '-')
    .replace(/[^a-zA-Z0-9_-]/g, '');
}

export function validateDepartmentInput(
  input: DepartmentInput,
  existingDepartments: DepartmentRecord[],
  editingDepartmentId?: string
): ValidationResult {
  const errors: Record<string, string> = {};
  const name = input.departmentName.trim();
  const code = input.departmentCode.trim().toUpperCase();
  const description = (input.description ?? '').trim();

  if (name.length < 2 || name.length > 120) {
    errors.departmentName = 'Department name must be between 2 and 120 characters.';
  }

  if (code.length < 2 || code.length > 16 || !DEPT_CODE_PATTERN.test(code)) {
    errors.departmentCode = 'Use 2-16 uppercase letters, digits, hyphens, or underscores.';
  } else {
    const duplicate = existingDepartments.find(
      (d) => d.departmentCode.toUpperCase() === code && d.departmentId !== editingDepartmentId
    );
    if (duplicate) {
      errors.departmentCode = `Department code "${code}" is already in use.`;
    }
  }

  if (description.length > 500) {
    errors.description = 'Description cannot exceed 500 characters.';
  }

  return { valid: Object.keys(errors).length === 0, errors };
}

export function validateStudentInput(
  input: StudentInput,
  existingStudents: StudentRecord[],
  departments: DepartmentRecord[],
  editingEnrollment?: string
): ValidationResult {
  const errors: Record<string, string> = {};
  const enrollment = input.enrollmentNumber.trim();
  const fullName = input.fullName.trim();
  const course = input.course.trim();
  const semester = input.semester.trim();
  const email = (input.email ?? '').trim();
  const mobile = (input.mobileNumber ?? '').trim();

  if (enrollment.length < 3 || enrollment.length > 40 || !ID_PATTERN.test(enrollment)) {
    errors.enrollmentNumber =
      'Enrollment number must be 3-40 characters (letters, digits, hyphens, or underscores).';
  } else if (!editingEnrollment) {
    const exists = existingStudents.some(
      (s) => s.enrollmentNumber.toLowerCase() === enrollment.toLowerCase()
    );
    if (exists) {
      errors.enrollmentNumber = `Enrollment number "${enrollment}" is already registered.`;
    }
  }

  if (fullName.length < 2 || fullName.length > 120) {
    errors.fullName = 'Full name must be between 2 and 120 characters.';
  }

  if (!input.departmentId || !departments.some((d) => d.departmentId === input.departmentId)) {
    errors.departmentId = 'Select a valid department.';
  }

  if (course.length < 2 || course.length > 120) {
    errors.course = 'Course must be between 2 and 120 characters.';
  }

  if (semester.length < 1 || semester.length > 32) {
    errors.semester = 'Semester is required.';
  }

  if (email && (email.length > 180 || !EMAIL_PATTERN.test(email))) {
    errors.email = 'Enter a valid email address.';
  }

  if (mobile && mobile.length > 24) {
    errors.mobileNumber = 'Mobile number cannot exceed 24 characters.';
  }

  if (input.rollNumber && input.rollNumber.trim().length > 24) {
    errors.rollNumber = 'Roll number cannot exceed 24 characters.';
  }

  return { valid: Object.keys(errors).length === 0, errors };
}

export function validateImageFile(file: { type: string; size: number; name?: string }): ValidationResult {
  const errors: Record<string, string> = {};
  if (!ALLOWED_IMAGE_TYPES.includes(file.type.toLowerCase())) {
    errors.file = 'Only JPG, JPEG, and PNG images are supported.';
  } else if (file.size <= 0) {
    errors.file = 'The selected file is empty.';
  } else if (file.size > MAX_IMAGE_BYTES) {
    errors.file = 'Image must be 5 MB or smaller before compression.';
  }
  return { valid: Object.keys(errors).length === 0, errors };
}

export function validateStudentPhotoFile(file: { type: string; size: number; name?: string }): ValidationResult {
  const errors: Record<string, string> = {};
  const mime = (file.type || '').toLowerCase().trim();
  const lowerName = (file.name || '').toLowerCase().trim();
  const hasAllowedMime = ALLOWED_STUDENT_PHOTO_TYPES.includes(mime);
  const hasAllowedExt = ALLOWED_STUDENT_PHOTO_EXTENSIONS.some((ext) => lowerName.endsWith(ext));

  if (!hasAllowedMime && !(mime === '' && hasAllowedExt)) {
    errors.file = 'Unsupported format. Please select a JPG, JPEG, PNG, or WEBP image.';
  } else if (file.size <= 0) {
    errors.file = 'The selected image file is empty.';
  } else if (file.size > MAX_IMAGE_BYTES) {
    errors.file = `Image is too large (${(file.size / (1024 * 1024)).toFixed(1)} MB). Maximum allowed size is 5 MB.`;
  }
  return { valid: Object.keys(errors).length === 0, errors };
}

export function validatePhotoUrl(rawUrl: string): ValidationResult {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { valid: true, errors: {} };
  }
  if (/^(?:javascript|vbscript|data|blob):/i.test(trimmed)) {
    return {
      valid: false,
      errors: {
        profilePhotoUrl: 'Enter a permanent http(s) URL, /assets/ path, or use Upload Photo instead of temporary links.',
      },
    };
  }
  if (trimmed.startsWith('/assets/') || trimmed.startsWith('/api/student-photos/')) {
    if (trimmed.includes('..')) {
      return { valid: false, errors: { profilePhotoUrl: 'Invalid local photo path.' } };
    }
    return { valid: true, errors: {} };
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return { valid: false, errors: { profilePhotoUrl: 'Photo URL must start with https:// or http://.' } };
    }
    return { valid: true, errors: {} };
  } catch {
    return {
      valid: false,
      errors: { profilePhotoUrl: 'Enter a valid photo URL (https://..., http://..., or /assets/...).' },
    };
  }
}

export interface StudentFilters {
  query: string;
  departmentId: string;
  semester: string;
  course: string;
  status: string;
}

export function matchesStudentQuery(student: StudentRecord, rawQuery: string): boolean {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return true;
  const semNormalized = student.semester.toLowerCase();
  const semDigits = semNormalized.replace(/\D+/g, '');
  const qDigits = q.replace(/^semester\s*/i, '').trim();
  return (
    student.fullName.toLowerCase().includes(q) ||
    student.enrollmentNumber.toLowerCase().includes(q) ||
    (student.rollNumber ?? '').toLowerCase() === q ||
    (student.rollNumber ?? '').toLowerCase().includes(q) ||
    student.departmentName.toLowerCase().includes(q) ||
    student.course.toLowerCase().includes(q) ||
    semNormalized === q ||
    (semDigits.length > 0 && semDigits === qDigits) ||
    (student.email ?? '').toLowerCase().includes(q)
  );
}

export function filterStudents(students: StudentRecord[], filters: StudentFilters): StudentRecord[] {
  return students.filter((s) => {
    if (filters.departmentId && s.departmentId !== filters.departmentId) return false;
    if (filters.semester && s.semester !== filters.semester) return false;
    if (filters.course && s.course.toLowerCase() !== filters.course.toLowerCase()) return false;
    if (filters.status && s.status !== filters.status) return false;
    return matchesStudentQuery(s, filters.query);
  });
}

export type HistoryRange = 'all' | 'today' | '7d' | '30d';

export function filterLogsByRange(
  logs: IdentificationLogRecord[],
  range: HistoryRange,
  nowMs: number = Date.now()
): IdentificationLogRecord[] {
  if (range === 'all') return logs;
  const now = new Date(nowMs);
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const cutoff =
    range === 'today'
      ? startOfToday
      : range === '7d'
        ? nowMs - 7 * 24 * 60 * 60 * 1000
        : nowMs - 30 * 24 * 60 * 60 * 1000;
  return logs.filter((log) => new Date(log.searchDate).getTime() >= cutoff);
}

export interface CsvImportRowResult {
  rowNumber: number;
  enrollmentNumber: string;
  fullName: string;
  departmentCode: string;
  course: string;
  semester: string;
  division?: string;
  email?: string;
  mobileNumber?: string;
  biometricConsent: boolean;
  valid: boolean;
  error?: string;
  departmentId?: string;
  departmentName?: string;
}

export function validateStudentCsvRows(
  headers: string[],
  rows: Record<string, string>[],
  departments: DepartmentRecord[],
  existingStudents: StudentRecord[]
): { missingHeaders: string[]; results: CsvImportRowResult[] } {
  const normalizedHeaders = headers.map((h) => h.trim());
  const missingHeaders = REQUIRED_STUDENT_CSV_HEADERS.filter(
    (req) => !normalizedHeaders.includes(req)
  );
  if (missingHeaders.length > 0) {
    return { missingHeaders: [...missingHeaders], results: [] };
  }

  const existingIds = new Set(existingStudents.map((s) => s.enrollmentNumber.toLowerCase()));
  const seenInCsv = new Set<string>();
  const deptByCode = new Map(departments.map((d) => [d.departmentCode.toUpperCase(), d]));

  const results: CsvImportRowResult[] = rows.map((raw, idx) => {
    const enrollmentNumber = (raw.enrollmentNumber ?? '').trim();
    const fullName = (raw.fullName ?? '').trim();
    const departmentCode = (raw.departmentCode ?? '').trim().toUpperCase();
    const course = (raw.course ?? '').trim();
    const semester = (raw.semester ?? '').trim();
    const division = (raw.division ?? '').trim();
    const email = (raw.email ?? '').trim();
    const mobileNumber = (raw.mobileNumber ?? '').trim();
    const consentRaw = (raw.biometricConsent ?? '').trim().toLowerCase();
    const biometricConsent = consentRaw === 'true' || consentRaw === 'yes' || consentRaw === '1';

    let error: string | undefined;
    const dept = deptByCode.get(departmentCode);

    if (!enrollmentNumber || enrollmentNumber.length < 3 || !ID_PATTERN.test(enrollmentNumber)) {
      error = 'Invalid enrollment number';
    } else if (existingIds.has(enrollmentNumber.toLowerCase())) {
      error = 'Duplicate enrollment number in database';
    } else if (seenInCsv.has(enrollmentNumber.toLowerCase())) {
      error = 'Duplicate enrollment number in CSV file';
    } else if (fullName.length < 2) {
      error = 'Full name is required';
    } else if (!dept) {
      error = `Unknown department code "${departmentCode}"`;
    } else if (course.length < 2) {
      error = 'Course is required';
    } else if (!semester) {
      error = 'Semester is required';
    } else if (email && !EMAIL_PATTERN.test(email)) {
      error = 'Invalid email format';
    }

    if (!error) {
      seenInCsv.add(enrollmentNumber.toLowerCase());
    }

    return {
      rowNumber: idx + 2,
      enrollmentNumber,
      fullName,
      departmentCode,
      course,
      semester,
      division: division || undefined,
      email: email || undefined,
      mobileNumber: mobileNumber || undefined,
      biometricConsent,
      valid: !error,
      error,
      departmentId: dept?.departmentId,
      departmentName: dept?.departmentName,
    };
  });

  return { missingHeaders: [], results };
}

export function buildDepartmentDistribution(
  departments: DepartmentRecord[],
  students: StudentRecord[]
): Array<{ name: string; code: string; count: number }> {
  const counts = new Map<string, number>();
  for (const s of students) {
    counts.set(s.departmentId, (counts.get(s.departmentId) ?? 0) + 1);
  }
  return departments
    .map((d) => ({
      name: d.departmentName,
      code: d.departmentCode,
      count: counts.get(d.departmentId) ?? 0,
    }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

export function buildSemesterDistribution(
  students: StudentRecord[]
): Array<{ semester: string; count: number }> {
  const counts = new Map<string, number>();
  for (const s of students) {
    const key = s.semester.trim() || 'Unspecified';
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return Array.from(counts.entries())
    .map(([semester, count]) => ({ semester, count }))
    .sort((a, b) => a.semester.localeCompare(b.semester, undefined, { numeric: true }));
}

export function formatReadableDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function formatReadableDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}
