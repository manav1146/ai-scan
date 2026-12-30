import { useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import Papa from 'papaparse';
import {
  Download,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  DataMode,
  DepartmentRecord,
  StudentRecord,
  StudentStatus,
  UserRecord,
} from '../types/models';
import {
  filterStudents,
  validatePhotoUrl,
  validateStudentCsvRows,
  validateStudentInput,
  type CsvImportRowResult,
} from '../utils/validation';
import { StudentPhotoInput, type PendingStudentPhoto } from './StudentPhotoInput';

interface StudentDatabaseViewProps {
  mode: DataMode;
  user: UserRecord;
  students: StudentRecord[];
  departments: DepartmentRecord[];
  openAddModalTrigger: number;
  editingStudentExternal: StudentRecord | null;
  onClearExternalEdit: () => void;
  onSaveStudent: (
    data: Omit<StudentRecord, 'createdAt' | 'updatedAt' | 'createdBy'>,
    existing?: StudentRecord
  ) => Promise<void>;
  onDeleteStudent: (student: StudentRecord) => Promise<void>;
  onSelectStudent: (student: StudentRecord) => void;
  onExportAudit: (count: number) => Promise<void>;
  onSeedManavRecord?: () => Promise<void>;
}

const PAGE_SIZE = 10;

const EMPTY_FORM = {
  enrollmentNumber: '',
  fullName: '',
  rollNumber: '',
  departmentId: '',
  course: '',
  semester: '',
  division: '',
  academicYear: '',
  admissionYear: '',
  dateOfBirth: '',
  gender: '',
  address: '',
  mobileNumber: '',
  email: '',
  bloodGroup: '',
  collegeName: '',
  studentId: '',
  profilePhotoUrl: '',
  status: 'Active' as StudentStatus,
  biometricConsent: false,
};

export function StudentDatabaseView({
  mode,
  user,
  students,
  departments,
  openAddModalTrigger,
  editingStudentExternal,
  onClearExternalEdit,
  onSaveStudent,
  onDeleteStudent,
  onSelectStudent,
  onExportAudit,
  onSeedManavRecord,
}: StudentDatabaseViewProps) {
  const isAdmin = user.role === 'admin';
  const [seedingManav, setSeedingManav] = useState(false);
  const [query, setQuery] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [semester, setSemester] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [page, setPage] = useState(1);

  const [lastTrigger, setLastTrigger] = useState(0);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<StudentRecord | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [savingLabel, setSavingLabel] = useState('Saving…');
  const [banner, setBanner] = useState('');
  const [pendingPhoto, setPendingPhoto] = useState<PendingStudentPhoto | null>(null);
  const [extraPhotos, setExtraPhotos] = useState<PendingStudentPhoto[]>([]);
  const [photoInputKey, setPhotoInputKey] = useState(0);

  const [deleteTarget, setDeleteTarget] = useState<StudentRecord | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [csvResults, setCsvResults] = useState<CsvImportRowResult[]>([]);
  const [csvMissingHeaders, setCsvMissingHeaders] = useState<string[]>([]);
  const [importing, setImporting] = useState(false);
  const csvInputRef = useRef<HTMLInputElement | null>(null);

  if (openAddModalTrigger !== lastTrigger) {
    setLastTrigger(openAddModalTrigger);
    setEditing(null);
    setForm({ ...EMPTY_FORM, departmentId: departments[0]?.departmentId ?? '' });
    setPendingPhoto(null);
    setExtraPhotos([]);
    setPhotoInputKey((k) => k + 1);
    setErrors({});
    setModalOpen(true);
  }

  if (editingStudentExternal && editing?.enrollmentNumber !== editingStudentExternal.enrollmentNumber) {
    setEditing(editingStudentExternal);
    setForm({
      enrollmentNumber: editingStudentExternal.enrollmentNumber,
      fullName: editingStudentExternal.fullName,
      rollNumber: editingStudentExternal.rollNumber ?? '',
      departmentId: editingStudentExternal.departmentId,
      course: editingStudentExternal.course,
      semester: editingStudentExternal.semester,
      division: editingStudentExternal.division ?? '',
      academicYear: editingStudentExternal.academicYear ?? '',
      admissionYear: editingStudentExternal.admissionYear ?? '',
      dateOfBirth: editingStudentExternal.dateOfBirth ?? '',
      gender: editingStudentExternal.gender ?? '',
      address: editingStudentExternal.address ?? '',
      mobileNumber: editingStudentExternal.mobileNumber ?? '',
      email: editingStudentExternal.email ?? '',
      bloodGroup: editingStudentExternal.bloodGroup ?? '',
      collegeName: editingStudentExternal.collegeName ?? '',
      studentId: editingStudentExternal.studentId ?? '',
      profilePhotoUrl: editingStudentExternal.profilePhotoUrl ?? '',
      status: editingStudentExternal.status,
      biometricConsent: editingStudentExternal.biometricConsent,
    });
    setPendingPhoto(null);
    setExtraPhotos([]);
    setPhotoInputKey((k) => k + 1);
    setErrors({});
    setModalOpen(true);
  }

  const semesters = useMemo(
    () => Array.from(new Set(students.map((s) => s.semester))).sort(),
    [students]
  );

  const filtered = useMemo(
    () =>
      filterStudents(students, {
        query,
        departmentId,
        semester,
        course: '',
        status: statusFilter,
      }),
    [students, query, departmentId, semester, statusFilter]
  );

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const paged = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  function openCreate() {
    setEditing(null);
    setForm({ ...EMPTY_FORM, departmentId: departments[0]?.departmentId ?? '' });
    setPendingPhoto(null);
    setExtraPhotos([]);
    setPhotoInputKey((k) => k + 1);
    setErrors({});
    setModalOpen(true);
  }

  function openEdit(student: StudentRecord) {
    setEditing(student);
    setForm({
      enrollmentNumber: student.enrollmentNumber,
      fullName: student.fullName,
      rollNumber: student.rollNumber ?? '',
      departmentId: student.departmentId,
      course: student.course,
      semester: student.semester,
      division: student.division ?? '',
      academicYear: student.academicYear ?? '',
      admissionYear: student.admissionYear ?? '',
      dateOfBirth: student.dateOfBirth ?? '',
      gender: student.gender ?? '',
      address: student.address ?? '',
      mobileNumber: student.mobileNumber ?? '',
      email: student.email ?? '',
      bloodGroup: student.bloodGroup ?? '',
      collegeName: student.collegeName ?? '',
      studentId: student.studentId ?? '',
      profilePhotoUrl: student.profilePhotoUrl ?? '',
      status: student.status,
      biometricConsent: student.biometricConsent,
    });
    setPendingPhoto(null);
    setExtraPhotos([]);
    setPhotoInputKey((k) => k + 1);
    setErrors({});
    setModalOpen(true);
  }

  function closeModal() {
    setModalOpen(false);
    setEditing(null);
    setPendingPhoto(null);
    setExtraPhotos([]);
    setSavingLabel('Saving…');
    onClearExternalEdit();
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const result = validateStudentInput(
      {
        enrollmentNumber: form.enrollmentNumber,
        fullName: form.fullName,
        rollNumber: form.rollNumber,
        departmentId: form.departmentId,
        course: form.course,
        semester: form.semester,
        division: form.division,
        academicYear: form.academicYear,
        admissionYear: form.admissionYear,
        dateOfBirth: form.dateOfBirth,
        gender: form.gender,
        address: form.address,
        mobileNumber: form.mobileNumber,
        email: form.email,
        bloodGroup: form.bloodGroup,
        collegeName: form.collegeName,
        studentId: form.studentId,
        status: form.status,
        biometricConsent: form.biometricConsent,
      },
      students,
      departments,
      editing?.enrollmentNumber
    );

    const combinedErrors = { ...result.errors };
    if (!pendingPhoto) {
      const urlCheck = validatePhotoUrl(form.profilePhotoUrl);
      if (!urlCheck.valid) {
        Object.assign(combinedErrors, urlCheck.errors);
      }
    }

    if (Object.keys(combinedErrors).length > 0) {
      setErrors(combinedErrors);
      return;
    }

    const dept = departments.find((d) => d.departmentId === form.departmentId);
    if (!dept) return;

    const cleanEnrollment = form.enrollmentNumber.trim();
    const cleanName = form.fullName.trim();

    setSaving(true);
    setSavingLabel(pendingPhoto || extraPhotos.length > 0 ? 'Uploading photo(s)…' : 'Saving…');
    setErrors({});
    try {
      let finalPhotoUrl = form.profilePhotoUrl.trim() || undefined;
      let uploadedNewPhoto = false;
      const refsToEnroll: Array<{ studentPhotoPath: string; label: string }> = [];

      const uploadOne = async (photo: PendingStudentPhoto): Promise<string> => {
        const uploadRes = await fetch('/api/upload-student-photo', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            imageBase64: photo.dataUrl,
            mimeType: photo.mimeType,
            enrollmentNumber: cleanEnrollment,
          }),
        });
        const uploadPayload = (await uploadRes.json()) as { url?: string; error?: string };
        if (!uploadRes.ok || !uploadPayload.url) {
          throw new Error(uploadPayload.error || `Failed to upload ${photo.fileName}.`);
        }
        return uploadPayload.url;
      };

      if (pendingPhoto) {
        finalPhotoUrl = await uploadOne(pendingPhoto);
        uploadedNewPhoto = true;
        if (pendingPhoto.faceCheck.faceCount === 1 || pendingPhoto.faceCheck.status === 'idle') {
          refsToEnroll.push({ studentPhotoPath: finalPhotoUrl, label: pendingPhoto.label });
        }
      } else if (
        form.biometricConsent &&
        finalPhotoUrl &&
        editing?.faceTemplateStatus !== 'Enrolled' &&
        (finalPhotoUrl.startsWith('/api/student-photos/') || finalPhotoUrl.startsWith('/assets/'))
      ) {
        refsToEnroll.push({ studentPhotoPath: finalPhotoUrl, label: 'Front Portrait' });
      }

      for (const extra of extraPhotos) {
        if (extra.faceCheck.faceCount === 0 || (extra.faceCheck.faceCount && extra.faceCheck.faceCount > 1)) {
          continue;
        }
        const extraUrl = await uploadOne(extra);
        refsToEnroll.push({ studentPhotoPath: extraUrl, label: extra.label });
      }

      let finalFaceTemplateStatus: StudentRecord['faceTemplateStatus'] = form.biometricConsent
        ? editing?.faceTemplateStatus === 'Enrolled' && !uploadedNewPhoto
          ? 'Enrolled'
          : 'Pending Provider'
        : 'Not Enrolled';
      let enrollNote = '';

      if (form.biometricConsent && refsToEnroll.length > 0) {
        setSavingLabel(
          refsToEnroll.length > 1 ? `Enrolling ${refsToEnroll.length} reference photos…` : 'Enrolling face…'
        );
        try {
          const enrollRes = await fetch('/api/enroll-face-batch', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              enrollmentNumber: cleanEnrollment,
              fullName: cleanName,
              biometricConsent: true,
              enrolledBy: user.email,
              references: refsToEnroll,
            }),
          });
          const enrollPayload = (await enrollRes.json()) as {
            status?: string;
            enrolledCount?: number;
            skippedCount?: number;
            error?: string;
          };
          if (enrollRes.ok && enrollPayload.status === 'ENROLLED' && (enrollPayload.enrolledCount ?? 0) > 0) {
            finalFaceTemplateStatus = 'Enrolled';
            const n = enrollPayload.enrolledCount ?? 1;
            const sk = enrollPayload.skippedCount ?? 0;
            enrollNote =
              sk > 0
                ? ` Enrolled ${n} reference photo(s) (${sk} skipped).`
                : ` Enrolled ${n} reference photo(s) for glasses-independent scanning.`;
          } else {
            enrollNote = ` Saved photo, but face enrollment was skipped: ${enrollPayload.error || 'no single clear face detected'}.`;
          }
        } catch {
          enrollNote = ' Saved photo, but face template enrollment can be retried from the student profile.';
        }
      } else if (form.biometricConsent && uploadedNewPhoto && pendingPhoto?.faceCheck.faceCount !== 1 && refsToEnroll.length === 0) {
        enrollNote = ' Saved photo without face enrollment because a single clear face was not confirmed.';
      }

      setSavingLabel('Saving…');
      await onSaveStudent(
        {
          enrollmentNumber: cleanEnrollment,
          fullName: cleanName,
          rollNumber: form.rollNumber.trim() || undefined,
          profilePhotoUrl: finalPhotoUrl,
          departmentId: dept.departmentId,
          departmentName: dept.departmentName,
          course: form.course.trim(),
          semester: form.semester.trim(),
          division: form.division.trim() || undefined,
          academicYear: form.academicYear.trim() || undefined,
          admissionYear: form.admissionYear.trim() || undefined,
          dateOfBirth: form.dateOfBirth.trim() || undefined,
          gender: form.gender.trim() || undefined,
          address: form.address.trim() || undefined,
          mobileNumber: form.mobileNumber.trim() || undefined,
          email: form.email.trim() || undefined,
          bloodGroup: form.bloodGroup.trim() || undefined,
          collegeName: form.collegeName.trim() || undefined,
          studentId: form.studentId.trim() || undefined,
          status: form.status,
          biometricConsent: form.biometricConsent,
          faceTemplateStatus: finalFaceTemplateStatus,
        },
        editing ?? undefined
      );
      setBanner(
        (editing ? `Updated ${cleanName}.` : `Registered ${cleanName} (${cleanEnrollment}).`) + enrollNote
      );
      closeModal();
    } catch (err) {
      setErrors({ form: err instanceof Error ? err.message : 'Unable to save student record.' });
    } finally {
      setSaving(false);
      setSavingLabel('Saving…');
    }
  }

  function handleCsvFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    Papa.parse<Record<string, string>>(file, {
      header: true,
      skipEmptyLines: true,
      complete: (results) => {
        const headers = results.meta.fields ?? [];
        const validated = validateStudentCsvRows(headers, results.data, departments, students);
        setCsvMissingHeaders(validated.missingHeaders);
        setCsvResults(validated.results);
      },
    });
  }

  async function handleConfirmImport() {
    const validRows = csvResults.filter((r) => r.valid && r.departmentId && r.departmentName);
    if (validRows.length === 0) return;
    setImporting(true);
    try {
      for (const row of validRows) {
        await onSaveStudent({
          enrollmentNumber: row.enrollmentNumber,
          fullName: row.fullName,
          departmentId: row.departmentId!,
          departmentName: row.departmentName!,
          course: row.course,
          semester: row.semester,
          division: row.division,
          email: row.email,
          mobileNumber: row.mobileNumber,
          status: 'Active',
          biometricConsent: row.biometricConsent,
          faceTemplateStatus: row.biometricConsent ? 'Pending Provider' : 'Not Enrolled',
        });
      }
      setBanner(`Imported ${validRows.length} student record(s). Skipped ${csvResults.length - validRows.length} invalid row(s).`);
      setImportOpen(false);
      setCsvResults([]);
      setCsvMissingHeaders([]);
    } finally {
      setImporting(false);
    }
  }

  async function handleExportCsv() {
    const rows = filtered.map((s) => ({
      enrollmentNumber: s.enrollmentNumber,
      fullName: s.fullName,
      rollNumber: s.rollNumber ?? '',
      departmentCode: departments.find((d) => d.departmentId === s.departmentId)?.departmentCode ?? '',
      departmentName: s.departmentName,
      course: s.course,
      semester: s.semester,
      division: s.division ?? '',
      status: s.status,
      email: isAdmin ? s.email ?? '' : '',
      mobileNumber: isAdmin ? s.mobileNumber ?? '' : '',
      biometricConsent: s.biometricConsent ? 'true' : 'false',
    }));
    const csv = Papa.unparse(rows);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `smart-college-students-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    if (isAdmin) {
      await onExportAudit(rows.length);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Student database
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1 tabular-nums">
            {filtered.length} matching of {students.length} total registered student(s)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={filtered.length === 0}
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
          {isAdmin && (
            <>
              {mode === 'firebase' && onSeedManavRecord && !students.some((s) => s.enrollmentNumber === '260441050') && (
                <button
                  type="button"
                  disabled={seedingManav}
                  onClick={async () => {
                    setSeedingManav(true);
                    try {
                      await onSeedManavRecord();
                      setBanner('Inserted MCA department and Manav Solanki (260441050).');
                    } catch (err) {
                      setBanner(err instanceof Error ? err.message : 'Unable to insert record.');
                    } finally {
                      setSeedingManav(false);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-sky-200 dark:border-sky-800 bg-sky-50 hover:bg-sky-100 dark:bg-sky-950/40 dark:hover:bg-sky-950/70 text-[#0F2B5B] dark:text-sky-300 text-xs font-semibold disabled:opacity-60 whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  {seedingManav ? 'Inserting…' : 'Insert MCA & Manav Solanki'}
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setCsvResults([]);
                  setCsvMissingHeaders([]);
                  setImportOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                <Upload className="w-3.5 h-3.5" />
                Import CSV
              </button>
              <button
                type="button"
                onClick={openCreate}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0F2B5B] hover:bg-[#173a77] text-white text-xs font-semibold whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                Add Student
              </button>
            </>
          )}
        </div>
      </div>

      {banner && (
        <div role="status" className="rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-200 flex items-center justify-between gap-2">
          <span>{banner}</span>
          <button type="button" onClick={() => setBanner('')} aria-label="Dismiss notice">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Search & Filter Toolbar */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="relative lg:col-span-2">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            aria-label="Search students"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(1);
            }}
            placeholder="Search name, enrollment ID, roll no., dept, semester…"
            className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#0284C7]"
          />
        </div>
        <select
          aria-label="Filter by department"
          value={departmentId}
          onChange={(e) => {
            setDepartmentId(e.target.value);
            setPage(1);
          }}
          className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
        >
          <option value="">All Departments</option>
          {departments.map((d) => (
            <option key={d.departmentId} value={d.departmentId}>
              {d.departmentName}
            </option>
          ))}
        </select>
        <select
          aria-label="Filter by semester"
          value={semester}
          onChange={(e) => {
            setSemester(e.target.value);
            setPage(1);
          }}
          className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
        >
          <option value="">All Semesters</option>
          {semesters.map((sem) => (
            <option key={sem} value={sem}>
              {sem}
            </option>
          ))}
        </select>
        <select
          aria-label="Filter by status"
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(1);
          }}
          className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
        >
          <option value="">All Statuses</option>
          <option value="Active">Active</option>
          <option value="Inactive">Inactive</option>
          <option value="Graduated">Graduated</option>
          <option value="Suspended">Suspended</option>
        </select>
      </section>

      {/* Table */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        {paged.length === 0 ? (
          <div className="p-12 text-center">
            <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
              {students.length === 0 ? 'No students registered yet' : 'No matching students found'}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-sm mx-auto">
              {students.length === 0
                ? 'Ensure at least one department exists, then add a student record or import a CSV sheet.'
                : 'Adjust your search query or clear filters.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-xs font-medium text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-4">Enrollment No.</th>
                  <th className="py-3 px-4">Student</th>
                  <th className="py-3 px-4">Roll No.</th>
                  <th className="py-3 px-4">Department</th>
                  <th className="py-3 px-4">Course</th>
                  <th className="py-3 px-4">Semester</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                {paged.map((student) => (
                  <tr
                    key={student.enrollmentNumber}
                    className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <td className="py-3 px-4 font-mono text-xs text-[#0F2B5B] dark:text-sky-400 tabular-nums whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onSelectStudent(student)}
                        className="font-semibold hover:underline"
                      >
                        {student.enrollmentNumber}
                      </button>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onSelectStudent(student)}
                        className="flex items-center gap-2.5 text-left group"
                      >
                        <div className="w-8 h-8 rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 bg-[#0F2B5B] text-white flex items-center justify-center shrink-0">
                          {student.profilePhotoUrl ? (
                            <img
                              src={student.profilePhotoUrl}
                              alt={student.fullName}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <span className="text-[11px] font-bold">
                              {student.fullName
                                .split(/\s+/)
                                .slice(0, 2)
                                .map((p) => p[0]?.toUpperCase() ?? '')
                                .join('') || 'ST'}
                            </span>
                          )}
                        </div>
                        <span className="font-medium text-slate-900 dark:text-slate-100 group-hover:underline">
                          {student.fullName}
                        </span>
                      </button>
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-600 dark:text-slate-400 tabular-nums whitespace-nowrap">
                      {student.rollNumber || '—'}
                    </td>
                    <td className="py-3 px-4 text-slate-600 dark:text-slate-400 whitespace-nowrap">
                      {student.departmentName}
                    </td>
                    <td className="py-3 px-4 text-slate-600 dark:text-slate-400 whitespace-nowrap">
                      {student.course}
                    </td>
                    <td className="py-3 px-4 text-slate-600 dark:text-slate-400 whitespace-nowrap tabular-nums">
                      {student.semester}
                    </td>
                    <td className="py-3 px-4 text-slate-600 dark:text-slate-400 whitespace-nowrap">
                      {student.status}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onSelectStudent(student)}
                          className="px-2.5 py-1.5 rounded-md text-xs font-medium text-[#0284C7] dark:text-sky-400 hover:bg-sky-50 dark:hover:bg-sky-950/50"
                        >
                          View
                        </button>
                        {isAdmin && (
                          <>
                            <button
                              type="button"
                              aria-label={`Edit ${student.fullName}`}
                              onClick={() => openEdit(student)}
                              className="p-1.5 rounded-md text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              aria-label={`Delete ${student.fullName}`}
                              onClick={() => setDeleteTarget(student)}
                              className="p-1.5 rounded-md text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {filtered.length > PAGE_SIZE && (
          <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs text-slate-600 dark:text-slate-400">
            <span className="tabular-nums">
              Page {currentPage} of {totalPages}
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={currentPage <= 1}
                onClick={() => setPage((p) => p - 1)}
                className="px-3 py-1.5 rounded-md border border-slate-300 dark:border-slate-700 disabled:opacity-40"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={currentPage >= totalPages}
                onClick={() => setPage((p) => p + 1)}
                className="px-3 py-1.5 rounded-md border border-slate-300 dark:border-slate-700 disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Add / Edit Student Modal */}
      {modalOpen && isAdmin && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4">
          <div role="dialog" aria-modal="true" aria-labelledby="student-modal-title" className="w-full max-w-2xl max-h-[90vh] overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6">
            <div className="flex items-center justify-between mb-5">
              <h3 id="student-modal-title" className="text-lg font-bold text-slate-900 dark:text-slate-100">
                {editing ? `Edit ${editing.enrollmentNumber}` : 'Register new student'}
              </h3>
              <button type="button" onClick={closeModal} aria-label="Close modal" className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800">
                <X className="w-5 h-5" />
              </button>
            </div>

            {departments.length === 0 ? (
              <p className="text-sm text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 rounded-lg p-4">
                Create at least one academic department before adding student records.
              </p>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-4">
                {errors.form && (
                  <p role="alert" className="text-sm text-red-600 dark:text-red-400">
                    {errors.form}
                  </p>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <Field label="Enrollment Number *" error={errors.enrollmentNumber}>
                    <input
                      type="text"
                      disabled={Boolean(editing)}
                      value={form.enrollmentNumber}
                      onChange={(e) => setForm({ ...form, enrollmentNumber: e.target.value })}
                      placeholder="e.g. CS2026001"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm disabled:opacity-60"
                    />
                  </Field>
                  <Field label="Full Name *" error={errors.fullName}>
                    <input
                      type="text"
                      value={form.fullName}
                      onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                      placeholder="Full legal name"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                    />
                  </Field>
                  <Field label="Department *" error={errors.departmentId}>
                    <select
                      value={form.departmentId}
                      onChange={(e) => setForm({ ...form, departmentId: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                    >
                      <option value="">Select department</option>
                      {departments.map((d) => (
                        <option key={d.departmentId} value={d.departmentId}>
                          {d.departmentName} ({d.departmentCode})
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Course *" error={errors.course}>
                    <input
                      type="text"
                      value={form.course}
                      onChange={(e) => setForm({ ...form, course: e.target.value })}
                      placeholder="e.g. B.Tech Computer Science"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                    />
                  </Field>
                  <Field label="Semester *" error={errors.semester}>
                    <input
                      type="text"
                      value={form.semester}
                      onChange={(e) => setForm({ ...form, semester: e.target.value })}
                      placeholder="e.g. Semester 4"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                    />
                  </Field>
                  <Field label="Roll Number" error={errors.rollNumber}>
                    <input
                      type="text"
                      value={form.rollNumber}
                      onChange={(e) => setForm({ ...form, rollNumber: e.target.value })}
                      placeholder="e.g. 42"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                    />
                  </Field>
                  <Field label="Division">
                    <input
                      type="text"
                      value={form.division}
                      onChange={(e) => setForm({ ...form, division: e.target.value })}
                      placeholder="e.g. A"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                    />
                  </Field>
                  <Field label="Email" error={errors.email}>
                    <input
                      type="email"
                      value={form.email}
                      onChange={(e) => setForm({ ...form, email: e.target.value })}
                      placeholder="student@college.edu"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                    />
                  </Field>
                  <Field label="Mobile Number" error={errors.mobileNumber}>
                    <input
                      type="text"
                      value={form.mobileNumber}
                      onChange={(e) => setForm({ ...form, mobileNumber: e.target.value })}
                      placeholder="+1-555-0100"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                    />
                  </Field>
                  <Field label="Status">
                    <select
                      value={form.status}
                      onChange={(e) => setForm({ ...form, status: e.target.value as StudentStatus })}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                    >
                      <option value="Active">Active</option>
                      <option value="Inactive">Inactive</option>
                      <option value="Graduated">Graduated</option>
                      <option value="Suspended">Suspended</option>
                    </select>
                  </Field>
                  <Field label="Admission Year">
                    <input
                      type="text"
                      value={form.admissionYear}
                      onChange={(e) => setForm({ ...form, admissionYear: e.target.value })}
                      placeholder="2025"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                    />
                  </Field>
                  <Field label="College Name">
                    <input
                      type="text"
                      value={form.collegeName}
                      onChange={(e) => setForm({ ...form, collegeName: e.target.value })}
                      placeholder="Institute name"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                    />
                  </Field>
                  <StudentPhotoInput
                    key={`${editing?.enrollmentNumber ?? 'new'}-${photoInputKey}`}
                    mode={mode}
                    photoUrl={form.profilePhotoUrl}
                    pendingPhoto={pendingPhoto}
                    extraPhotos={extraPhotos}
                    urlError={errors.profilePhotoUrl}
                    disabled={saving}
                    onPhotoUrlChange={(url) => {
                      setForm((prev) => ({ ...prev, profilePhotoUrl: url }));
                      setErrors((prev) => {
                        if (!prev.profilePhotoUrl) return prev;
                        const next = { ...prev };
                        delete next.profilePhotoUrl;
                        return next;
                      });
                    }}
                    onPendingPhotoChange={(photo) => setPendingPhoto(photo)}
                    onExtraPhotosChange={(photos) => setExtraPhotos(photos)}
                  />
                </div>

                <label className="flex items-start gap-2.5 pt-2 text-xs text-slate-700 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={form.biometricConsent}
                    onChange={(e) => setForm({ ...form, biometricConsent: e.target.checked })}
                    className="mt-0.5 rounded border-slate-300"
                  />
                  <span>
                    Authorized biometric consent recorded from student. All valid reference photos (2–5 recommended, e.g. with &amp; without glasses) will be enrolled under this Student ID.
                  </span>
                </label>

                <div className="flex justify-end gap-2 pt-4 border-t border-slate-200 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={closeModal}
                    className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-medium"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="px-5 py-2 rounded-lg bg-[#0F2B5B] hover:bg-[#173a77] text-white text-sm font-semibold disabled:opacity-60"
                  >
                    {saving ? savingLabel : editing ? 'Save Changes' : 'Register Student'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div role="dialog" aria-modal="true" className="max-w-md w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6">
            <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">
              Delete student record?
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-2">
              This permanently removes <strong>{deleteTarget.fullName}</strong> ({deleteTarget.enrollmentNumber}) and flags any associated biometric template for deletion under retention policy.
            </p>
            <div className="flex justify-end gap-2 mt-6">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-medium"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  await onDeleteStudent(deleteTarget);
                  setBanner(`Deleted ${deleteTarget.fullName}.`);
                  setDeleteTarget(null);
                }}
                className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-sm font-semibold"
              >
                Delete Record
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CSV Import Modal */}
      {importOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div role="dialog" aria-modal="true" className="max-w-2xl w-full max-h-[85vh] overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                Import students from CSV
              </h3>
              <button type="button" onClick={() => setImportOpen(false)} aria-label="Close import dialog">
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-xs text-slate-600 dark:text-slate-400">
              Required columns: <span className="font-mono">enrollmentNumber, fullName, departmentCode, course, semester</span>. Optional: <span className="font-mono">division, email, mobileNumber, biometricConsent</span>.
            </p>

            <input
              ref={csvInputRef}
              type="file"
              accept=".csv,text/csv"
              onChange={handleCsvFile}
              className="block w-full text-xs text-slate-600 dark:text-slate-300 file:mr-4 file:py-2 file:px-4 file:rounded-lg file:border-0 file:bg-[#0F2B5B] file:text-white file:text-xs file:font-semibold"
            />

            {csvMissingHeaders.length > 0 && (
              <div role="alert" className="rounded-lg border border-red-200 bg-red-50 dark:bg-red-950/40 p-3 text-xs text-red-700 dark:text-red-300">
                Missing required columns: {csvMissingHeaders.join(', ')}
              </div>
            )}

            {csvResults.length > 0 && (
              <div className="space-y-3">
                <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Preview: {csvResults.filter((r) => r.valid).length} valid · {csvResults.filter((r) => !r.valid).length} invalid
                </p>
                <div className="max-h-56 overflow-y-auto border border-slate-200 dark:border-slate-800 rounded-lg">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800">
                      <tr>
                        <th className="p-2">Row</th>
                        <th className="p-2">ID</th>
                        <th className="p-2">Name</th>
                        <th className="p-2">Validation</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {csvResults.map((row) => (
                        <tr key={row.rowNumber}>
                          <td className="p-2 tabular-nums">{row.rowNumber}</td>
                          <td className="p-2 font-mono">{row.enrollmentNumber || '—'}</td>
                          <td className="p-2">{row.fullName || '—'}</td>
                          <td className={`p-2 ${row.valid ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>
                            {row.valid ? 'Ready' : row.error}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={() => setImportOpen(false)} className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold">
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={importing || csvResults.filter((r) => r.valid).length === 0}
                    onClick={handleConfirmImport}
                    className="px-4 py-2 rounded-lg bg-[#0F2B5B] text-white text-xs font-semibold disabled:opacity-50"
                  >
                    {importing ? 'Importing…' : `Import ${csvResults.filter((r) => r.valid).length} Valid Row(s)`}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function Field({
  label,
  error,
  children,
}: {
  label: string;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <span className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
        {label}
      </span>
      {children}
      {error && <span className="block text-xs text-red-600 dark:text-red-400 mt-1">{error}</span>}
    </label>
  );
}
