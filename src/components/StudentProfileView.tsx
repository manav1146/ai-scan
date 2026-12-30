import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Copy,
  Image as ImageIcon,
  Loader2,
  Pencil,
  Phone,
  Plus,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import type {
  FaceTemplateMetadata,
  ReferencePhotoLabel,
  StudentRecord,
  UserRecord,
} from '../types/models';
import { formatReadableDate, validateStudentPhotoFile } from '../utils/validation';
import {
  MAX_TOTAL_REFERENCE_PHOTOS,
  REFERENCE_PHOTO_LABELS,
  normalizePhotoFile,
} from './StudentPhotoInput';

interface StudentProfileViewProps {
  student: StudentRecord;
  user: UserRecord;
  onBack: () => void;
  onEdit: (student: StudentRecord) => void;
  onDelete: (student: StudentRecord) => void;
  onTemplateChanged?: (student: StudentRecord, enrolled: boolean) => Promise<void> | void;
}

export function StudentProfileView({
  student,
  user,
  onBack,
  onEdit,
  onDelete,
  onTemplateChanged,
}: StudentProfileViewProps) {
  const isAdmin = user.role === 'admin';
  const [copied, setCopied] = useState(false);
  const [templateInfo, setTemplateInfo] = useState<FaceTemplateMetadata | null>(null);
  const [templateLoading, setTemplateLoading] = useState(false);
  const [consentChecked, setConsentChecked] = useState(student.biometricConsent);
  const [enrollBusy, setEnrollBusy] = useState(false);
  const [enrollError, setEnrollError] = useState('');
  const [enrollSuccess, setEnrollSuccess] = useState('');
  const [addRefLabel, setAddRefLabel] = useState<ReferencePhotoLabel>('With Glasses');
  const [addRefBusy, setAddRefBusy] = useState(false);
  const [removingRefId, setRemovingRefId] = useState<string | null>(null);
  const addRefInputRef = useRef<HTMLInputElement | null>(null);

  const loadTemplateStatus = useCallback(async () => {
    setTemplateLoading(true);
    try {
      const res = await fetch(
        `/api/face-templates/status?enrollmentNumber=${encodeURIComponent(student.enrollmentNumber)}`
      );
      if (res.ok) {
        const data = (await res.json()) as { studentTemplate?: FaceTemplateMetadata | null };
        setTemplateInfo(data.studentTemplate ?? null);
      }
    } catch {
      // Leave null when API is unreachable
    } finally {
      setTemplateLoading(false);
    }
  }, [student.enrollmentNumber]);

  useEffect(() => {
    setConsentChecked(student.biometricConsent);
    setEnrollError('');
    setEnrollSuccess('');
    void loadTemplateStatus();
  }, [student.enrollmentNumber, student.biometricConsent, loadTemplateStatus]);

  async function handleCopyEnrollment() {
    try {
      await navigator.clipboard.writeText(student.enrollmentNumber);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable in restricted contexts
    }
  }

  async function handleEnrollFaceTemplate() {
    if (!student.profilePhotoUrl) {
      setEnrollError('Add a student photograph before enrolling a face template.');
      return;
    }
    if (!consentChecked) {
      setEnrollError('Confirm student biometric consent before generating a face template.');
      return;
    }
    setEnrollBusy(true);
    setEnrollError('');
    setEnrollSuccess('');
    try {
      const isLocalAsset =
        student.profilePhotoUrl.startsWith('/assets/') ||
        student.profilePhotoUrl.startsWith('/api/student-photos/');
      const body: Record<string, unknown> = {
        enrollmentNumber: student.enrollmentNumber,
        fullName: student.fullName,
        biometricConsent: true,
        enrolledBy: user.email,
        label: 'Front Portrait',
        append: true,
      };
      if (isLocalAsset) {
        body.studentPhotoPath = student.profilePhotoUrl;
      } else if (student.profilePhotoUrl.startsWith('data:image/')) {
        body.imageBase64 = student.profilePhotoUrl;
      } else {
        const imgRes = await fetch(student.profilePhotoUrl);
        if (!imgRes.ok) throw new Error('Unable to load student photograph for enrollment.');
        const blob = await imgRes.blob();
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = () => reject(new Error('Failed to encode student photograph.'));
          reader.readAsDataURL(blob);
        });
        body.imageBase64 = dataUrl;
        body.mimeType = blob.type || 'image/jpeg';
      }

      const res = await fetch('/api/enroll-face', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const payload = (await res.json()) as {
        status?: string;
        error?: string;
        template?: FaceTemplateMetadata;
        dimensions?: number;
        embeddingVersion?: string;
      };
      if (!res.ok || payload.status !== 'ENROLLED' || !payload.template) {
        throw new Error(payload.error || 'Failed to enroll student face template.');
      }
      setTemplateInfo(payload.template);
      setEnrollSuccess(
        `Enrolled ${payload.dimensions}-d template (${payload.embeddingVersion}). Face scan is now active for ${student.fullName}.`
      );
      if (onTemplateChanged) {
        await onTemplateChanged(student, true);
      }
    } catch (err) {
      setEnrollError(err instanceof Error ? err.message : 'Face template enrollment failed.');
    } finally {
      setEnrollBusy(false);
    }
  }

  async function handleAddReferenceFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (addRefInputRef.current) {
      addRefInputRef.current.value = '';
    }
    if (!file) return;

    const existingCount = templateInfo?.references?.length ?? 0;
    if (existingCount >= MAX_TOTAL_REFERENCE_PHOTOS) {
      setEnrollError(`Maximum of ${MAX_TOTAL_REFERENCE_PHOTOS} reference photos reached. Remove one before adding another.`);
      return;
    }

    const validation = validateStudentPhotoFile({
      type: file.type,
      size: file.size,
      name: file.name,
    });
    if (!validation.valid) {
      setEnrollError(validation.errors.file || 'Invalid image file.');
      return;
    }

    setAddRefBusy(true);
    setEnrollError('');
    setEnrollSuccess('');
    try {
      const normalized = await normalizePhotoFile(file);
      const uploadRes = await fetch('/api/upload-student-photo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: normalized.dataUrl,
          mimeType: normalized.mimeType,
          enrollmentNumber: student.enrollmentNumber,
        }),
      });
      const uploadPayload = (await uploadRes.json()) as { photoUrl?: string; error?: string };
      if (!uploadRes.ok || !uploadPayload.photoUrl) {
        throw new Error(uploadPayload.error || 'Failed to store reference photograph.');
      }

      const enrollRes = await fetch('/api/enroll-face', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          enrollmentNumber: student.enrollmentNumber,
          fullName: student.fullName,
          biometricConsent: true,
          enrolledBy: user.email,
          studentPhotoPath: uploadPayload.photoUrl,
          label: addRefLabel,
          append: true,
        }),
      });
      const enrollPayload = (await enrollRes.json()) as {
        status?: string;
        error?: string;
        guidance?: string;
        template?: FaceTemplateMetadata;
      };
      if (!enrollRes.ok || enrollPayload.status !== 'ENROLLED' || !enrollPayload.template) {
        throw new Error(
          enrollPayload.error || enrollPayload.guidance || 'Could not detect a usable face in the reference photo.'
        );
      }

      setTemplateInfo(enrollPayload.template);
      setEnrollSuccess(
        `Added "${addRefLabel}" reference photo (${enrollPayload.template.referenceCount} of ${MAX_TOTAL_REFERENCE_PHOTOS} enrolled for ${student.fullName}).`
      );
      if (onTemplateChanged) {
        await onTemplateChanged(student, true);
      }
    } catch (err) {
      setEnrollError(err instanceof Error ? err.message : 'Failed to add reference photo.');
    } finally {
      setAddRefBusy(false);
    }
  }

  async function handleRemoveReference(refId: string, label: string) {
    setRemovingRefId(refId);
    setEnrollError('');
    setEnrollSuccess('');
    try {
      const res = await fetch(
        `/api/face-templates/${encodeURIComponent(student.enrollmentNumber)}/references/${encodeURIComponent(refId)}`,
        { method: 'DELETE' }
      );
      const data = (await res.json()) as {
        removed?: boolean;
        remainingCount?: number;
        template?: FaceTemplateMetadata | null;
        error?: string;
      };
      if (!res.ok || !data.removed) {
        throw new Error(data.error || 'Failed to remove reference photo.');
      }
      setTemplateInfo(data.template ?? null);
      if (!data.template || data.remainingCount === 0) {
        setConsentChecked(false);
        setEnrollSuccess(`Removed "${label}" reference. No face templates remain enrolled.`);
        if (onTemplateChanged) {
          await onTemplateChanged(student, false);
        }
      } else {
        setEnrollSuccess(
          `Removed "${label}" reference (${data.remainingCount} remaining for ${student.fullName}).`
        );
      }
    } catch (err) {
      setEnrollError(err instanceof Error ? err.message : 'Failed to remove reference photo.');
    } finally {
      setRemovingRefId(null);
    }
  }

  async function handleRevokeTemplate() {
    setEnrollBusy(true);
    setEnrollError('');
    setEnrollSuccess('');
    try {
      const res = await fetch(`/api/face-templates/${encodeURIComponent(student.enrollmentNumber)}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        throw new Error('Failed to remove face template.');
      }
      setTemplateInfo(null);
      setConsentChecked(false);
      setEnrollSuccess('Face template removed. Manual enrollment lookup remains available.');
      if (onTemplateChanged) {
        await onTemplateChanged(student, false);
      }
    } catch (err) {
      setEnrollError(err instanceof Error ? err.message : 'Failed to revoke face template.');
    } finally {
      setEnrollBusy(false);
    }
  }

  const initials = student.fullName
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');

  const isEnrolledInEngine =
    Boolean(templateInfo && templateInfo.biometricConsent && templateInfo.faceTemplateStatus === 'Enrolled');

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Directory
        </button>

        {isAdmin && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onEdit(student)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Pencil className="w-3.5 h-3.5" />
              Edit Student
            </button>
            <button
              type="button"
              onClick={() => onDelete(student)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-red-200 dark:border-red-900 text-xs font-semibold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Delete
            </button>
          </div>
        )}
      </div>

      {/* Header Summary Card */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col sm:flex-row items-start sm:items-center gap-6">
        <div className="w-24 h-24 rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-[#0F2B5B] text-white flex items-center justify-center shrink-0">
          {student.profilePhotoUrl ? (
            <img
              src={student.profilePhotoUrl}
              alt={student.fullName}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          ) : (
            <span className="text-2xl font-bold tracking-tight">{initials || 'ST'}</span>
          )}
        </div>

        <div className="flex-1 min-w-0">
          <h2 className="text-2xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">
            {student.fullName}
          </h2>
          <p className="text-sm font-mono text-[#0F2B5B] dark:text-sky-400 mt-1 tabular-nums">
            Enrollment Number: {student.enrollmentNumber}
            {student.rollNumber ? ` · Roll Number: ${student.rollNumber}` : ''}
          </p>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            {student.departmentName} · {student.course} · Semester {student.semester.replace(/^semester\s*/i, '')} · {student.status}
          </p>
        </div>

        <div className="flex flex-wrap gap-2 shrink-0">
          <button
            type="button"
            onClick={handleCopyEnrollment}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? 'Copied' : 'Copy Enrollment No.'}
          </button>
          {student.mobileNumber && (
            <a
              href={`tel:${student.mobileNumber}`}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0F2B5B] hover:bg-[#173a77] dark:bg-sky-500 dark:hover:bg-sky-400 text-white dark:text-slate-950 text-xs font-semibold whitespace-nowrap"
            >
              <Phone className="w-3.5 h-3.5" />
              Call
            </a>
          )}
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Personal Information */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 mb-4">
            Personal information
          </h3>
          <dl className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
            <DetailRow label="Full Name" value={student.fullName} />
            <DetailRow label="Enrollment Number" value={student.enrollmentNumber} mono />
            {student.dateOfBirth && <DetailRow label="Date of Birth" value={student.dateOfBirth} />}
            {student.gender && <DetailRow label="Gender" value={student.gender} />}
            {student.mobileNumber && <DetailRow label="Mobile Number" value={student.mobileNumber} />}
            {student.email && <DetailRow label="Email" value={student.email} />}
            {isAdmin && student.address && <DetailRow label="Address" value={student.address} />}
          </dl>
        </section>

        {/* Academic Information */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 mb-4">
            Academic information
          </h3>
          <dl className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
            <DetailRow label="Department" value={student.departmentName} />
            <DetailRow label="Course" value={student.course} />
            <DetailRow label="Semester" value={student.semester} />
            {student.rollNumber && <DetailRow label="Roll Number" value={student.rollNumber} mono />}
            {student.division && <DetailRow label="Division" value={student.division} />}
            {student.academicYear && <DetailRow label="Academic Year" value={student.academicYear} />}
            {student.admissionYear && <DetailRow label="Admission Year" value={student.admissionYear} />}
            <DetailRow label="Academic Status" value={student.status} />
          </dl>
        </section>
      </div>

      {/* Additional & Consent Metadata + Face Enrollment */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
        <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 mb-4">
          Institutional &amp; consent information
        </h3>
        <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 text-sm">
          {student.collegeName && (
            <div>
              <dt className="text-xs text-slate-500 dark:text-slate-400">College Name</dt>
              <dd className="font-medium text-slate-900 dark:text-slate-100 mt-1">
                {student.collegeName}
              </dd>
            </div>
          )}
          {student.studentId && (
            <div>
              <dt className="text-xs text-slate-500 dark:text-slate-400">Student ID</dt>
              <dd className="font-medium font-mono text-slate-900 dark:text-slate-100 mt-1">
                {student.studentId}
              </dd>
            </div>
          )}
          {student.bloodGroup && (
            <div>
              <dt className="text-xs text-slate-500 dark:text-slate-400">Blood Group</dt>
              <dd className="font-medium text-slate-900 dark:text-slate-100 mt-1">
                {student.bloodGroup}
              </dd>
            </div>
          )}
          <div>
            <dt className="text-xs text-slate-500 dark:text-slate-400">Face Recognition Template</dt>
            <dd className="font-medium text-slate-900 dark:text-slate-100 mt-1">
              {templateLoading
                ? 'Checking status…'
                : isEnrolledInEngine && templateInfo
                  ? `Registered (${templateInfo.referenceCount ?? templateInfo.references?.length ?? 1} / ${MAX_TOTAL_REFERENCE_PHOTOS} ref · ${templateInfo.dimensions}-d)`
                  : 'Not Enrolled (Manual ID only)'}
            </dd>
          </div>
        </dl>

        {isEnrolledInEngine && templateInfo && (
          <div className="mt-4 space-y-4">
            <div className="rounded-lg border border-emerald-200 dark:border-emerald-900/70 bg-emerald-50 dark:bg-emerald-950/30 p-3.5 text-xs text-emerald-900 dark:text-emerald-200 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
                <div>
                  <p className="font-semibold">
                    Face embeddings active ({templateInfo.referenceCount ?? templateInfo.references?.length ?? 1} reference photo{(templateInfo.referenceCount ?? 1) === 1 ? '' : 's'} enrolled)
                  </p>
                  <p className="mt-0.5 font-mono text-[11px] opacity-90">
                    {templateInfo.modelId} · {templateInfo.embeddingVersion} · {templateInfo.dimensions} dims · Enrolled {formatReadableDate(templateInfo.enrolledAt)}
                  </p>
                </div>
              </div>
              {isAdmin && (
                <button
                  type="button"
                  disabled={enrollBusy}
                  onClick={handleRevokeTemplate}
                  className="px-3 py-1.5 rounded-md border border-red-300 dark:border-red-800 text-red-700 dark:text-red-300 font-semibold hover:bg-red-50 dark:hover:bg-red-950/40 disabled:opacity-50"
                >
                  {enrollBusy ? 'Removing…' : 'Revoke All'}
                </button>
              )}
            </div>

            {/* Enrolled Reference Photos Grid */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Enrolled Reference Photos ({templateInfo.references?.length ?? 0} / {MAX_TOTAL_REFERENCE_PHOTOS})
                  </h4>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Add both With Glasses and Without Glasses photos (or different lighting/angles) so scans match reliably under any appearance.
                  </p>
                </div>
              </div>

              {templateInfo.references && templateInfo.references.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {templateInfo.references.map((ref) => {
                    const hasThumb =
                      Boolean(ref.sourcePhotoRef) &&
                      (ref.sourcePhotoRef!.startsWith('/assets/') ||
                        ref.sourcePhotoRef!.startsWith('/api/student-photos/'));
                    return (
                      <div
                        key={ref.refId}
                        className="flex items-start gap-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3"
                      >
                        <div className="w-12 h-12 rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 flex items-center justify-center shrink-0">
                          {hasThumb ? (
                            <img
                              src={ref.sourcePhotoRef}
                              alt={ref.label}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <ImageIcon className="w-5 h-5 text-slate-400" />
                          )}
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {ref.label}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                            {typeof ref.detectionConfidence === 'number'
                              ? `Det ${(ref.detectionConfidence * 100).toFixed(0)}%`
                              : 'Enrolled'}
                            {ref.lightingQuality ? ` · ${ref.lightingQuality} light` : ''}
                          </p>
                          <p className="text-[10px] text-slate-400 dark:text-slate-500 mt-0.5 truncate">
                            {formatReadableDate(ref.enrolledAt)}
                          </p>
                        </div>
                        {isAdmin && (
                          <button
                            type="button"
                            disabled={removingRefId === ref.refId || enrollBusy}
                            onClick={() => void handleRemoveReference(ref.refId, ref.label)}
                            aria-label={`Remove ${ref.label} reference`}
                            className="p-1.5 rounded-md text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 disabled:opacity-50"
                          >
                            {removingRefId === ref.refId ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Trash2 className="w-3.5 h-3.5" />
                            )}
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {isAdmin && (templateInfo.references?.length ?? 0) < MAX_TOTAL_REFERENCE_PHOTOS && (
                <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <input
                    ref={addRefInputRef}
                    type="file"
                    accept="image/jpeg,image/jpg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
                    onChange={(e) => void handleAddReferenceFile(e)}
                    disabled={addRefBusy}
                    aria-label="Upload additional reference photo"
                    className="hidden"
                  />
                  <select
                    value={addRefLabel}
                    disabled={addRefBusy}
                    onChange={(e) => setAddRefLabel(e.target.value as ReferencePhotoLabel)}
                    aria-label="Reference photo type"
                    className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200"
                  >
                    {REFERENCE_PHOTO_LABELS.map((lbl) => (
                      <option key={lbl} value={lbl}>
                        {lbl}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={addRefBusy}
                    onClick={() => addRefInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#0F2B5B] hover:bg-[#173a77] text-white text-xs font-semibold disabled:opacity-50"
                  >
                    {addRefBusy ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Plus className="w-3.5 h-3.5" />
                    )}
                    {addRefBusy ? 'Adding Reference…' : 'Add Reference Photo'}
                  </button>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    JPG, JPEG, PNG, or WEBP
                  </span>
                </div>
              )}
            </div>
          </div>
        )}

        {!isEnrolledInEngine && student.profilePhotoUrl && (
          <div className="mt-4 space-y-3">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Note: Uploading a profile photograph does not automatically create a face recognition template.
            </p>
            {isAdmin && (
              <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950/60 p-4 space-y-3">
                <label className="flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={consentChecked}
                    onChange={(e) => setConsentChecked(e.target.checked)}
                    className="mt-0.5 rounded border-slate-300 text-[#0F2B5B] focus:ring-[#0284C7]"
                  />
                  <span>
                    I confirm authorized student consent has been collected for <strong>{student.fullName}</strong> ({student.enrollmentNumber}) to generate and store a 128-d ResNet-34 face embedding template on the server.
                  </span>
                </label>
                <button
                  type="button"
                  disabled={enrollBusy || !consentChecked}
                  onClick={handleEnrollFaceTemplate}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0F2B5B] hover:bg-[#173a77] text-white text-xs font-semibold disabled:opacity-50"
                >
                  <ShieldCheck className="w-4 h-4" />
                  {enrollBusy ? 'Generating Embedding…' : 'Enroll Face Template'}
                </button>
              </div>
            )}
          </div>
        )}

        {enrollError && (
          <p role="alert" className="mt-3 text-xs text-red-700 dark:text-red-400 font-medium">
            {enrollError}
          </p>
        )}
        {enrollSuccess && (
          <p role="status" className="mt-3 text-xs text-emerald-700 dark:text-emerald-400 font-medium">
            {enrollSuccess}
          </p>
        )}

        <p className="text-xs text-slate-500 dark:text-slate-400 mt-5 pt-4 border-t border-slate-100 dark:border-slate-800">
          Registered {formatReadableDate(student.createdAt)} · Last updated {formatReadableDate(student.updatedAt)}
        </p>
      </section>
    </div>
  );
}

function DetailRow({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="py-2.5 flex items-start justify-between gap-4">
      <dt className="text-xs font-medium text-slate-500 dark:text-slate-400 shrink-0">{label}</dt>
      <dd
        className={`text-right text-slate-900 dark:text-slate-100 break-words ${
          mono ? 'font-mono text-xs tabular-nums' : 'font-medium'
        }`}
      >
        {value}
      </dd>
    </div>
  );
}
