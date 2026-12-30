import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
} from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Image as ImageIcon,
  Link2,
  Loader2,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
} from 'lucide-react';
import type { ReferencePhotoLabel } from '../types/models';
import { validatePhotoUrl, validateStudentPhotoFile } from '../utils/validation';

export type PhotoInputMode = 'upload' | 'url';

export const REFERENCE_PHOTO_LABELS: ReferencePhotoLabel[] = [
  'Front Portrait',
  'With Glasses',
  'Without Glasses',
  'Different Angle',
  'Different Lighting',
  'Additional Reference',
];

export const MAX_TOTAL_REFERENCE_PHOTOS = 5;

export interface FaceCheckSummary {
  status: 'idle' | 'checking' | 'ready' | 'warning' | 'error';
  faceCount?: number;
  hasUsableFace?: boolean;
  lightingQuality?: 'good' | 'fair' | 'poor';
  sharpnessQuality?: 'good' | 'fair' | 'poor';
  message?: string;
  issues?: string[];
  guidance?: string;
}

export interface PendingStudentPhoto {
  id: string;
  label: ReferencePhotoLabel | string;
  dataUrl: string;
  mimeType: 'image/jpeg' | 'image/png';
  fileName: string;
  originalFormat: string;
  convertedFromWebp: boolean;
  sizeBytes: number;
  faceCheck: FaceCheckSummary;
}

interface StudentPhotoInputProps {
  mode: 'firebase' | 'sandbox';
  photoUrl: string;
  pendingPhoto: PendingStudentPhoto | null;
  extraPhotos?: PendingStudentPhoto[];
  existingReferenceCount?: number;
  urlError?: string;
  disabled?: boolean;
  onPhotoUrlChange: (url: string) => void;
  onPendingPhotoChange: (photo: PendingStudentPhoto | null) => void;
  onExtraPhotosChange?: (photos: PendingStudentPhoto[]) => void;
}

const MAX_NORMALIZED_DIMENSION = 1024;
const TARGET_JPEG_QUALITY = 0.9;

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function estimateDataUrlBytes(dataUrl: string): number {
  const commaIdx = dataUrl.indexOf(',');
  const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
  const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((base64.length * 3) / 4) - padding);
}

function inferFormatLabel(file: File): string {
  const mime = (file.type || '').toLowerCase();
  if (mime.includes('webp') || file.name.toLowerCase().endsWith('.webp')) return 'WEBP';
  if (mime.includes('png') || file.name.toLowerCase().endsWith('.png')) return 'PNG';
  if (mime.includes('jpeg') || mime.includes('jpg') || /\.jpe?g$/i.test(file.name)) return 'JPEG';
  return 'Image';
}

function makeTempId(): string {
  return `photo-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function suggestNextLabel(usedCount: number): ReferencePhotoLabel {
  const defaults: ReferencePhotoLabel[] = [
    'Front Portrait',
    'With Glasses',
    'Without Glasses',
    'Different Angle',
    'Different Lighting',
  ];
  return defaults[usedCount] || 'Additional Reference';
}

export async function normalizePhotoFile(file: File): Promise<{
  dataUrl: string;
  mimeType: 'image/jpeg' | 'image/png';
  convertedFromWebp: boolean;
  sizeBytes: number;
}> {
  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string' && reader.result.startsWith('data:image/')) {
        resolve(reader.result);
      } else {
        reject(new Error('Could not read the selected image file.'));
      }
    };
    reader.onerror = () => reject(new Error('Failed to read image data from device.'));
    reader.readAsDataURL(file);
  });

  const lowerType = (file.type || '').toLowerCase();
  const lowerName = file.name.toLowerCase();
  const isWebp = lowerType === 'image/webp' || lowerName.endsWith('.webp');
  const isPng = lowerType === 'image/png' || lowerName.endsWith('.png');

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => {
      if (el.naturalWidth < 16 || el.naturalHeight < 16) {
        reject(new Error('Image resolution is too small. Please upload a clearer photo.'));
        return;
      }
      resolve(el);
    };
    el.onerror = () => reject(new Error('Unable to decode this image. Please choose another JPG, PNG, or WEBP file.'));
    el.src = rawDataUrl;
  });

  const longest = Math.max(img.naturalWidth, img.naturalHeight);
  const needsResize = longest > MAX_NORMALIZED_DIMENSION;
  const shouldKeepRawPng = isPng && !needsResize && file.size <= 1.8 * 1024 * 1024;
  const shouldKeepRawJpeg = !isPng && !isWebp && !needsResize && file.size <= 1.8 * 1024 * 1024;

  if (shouldKeepRawPng) {
    return {
      dataUrl: rawDataUrl,
      mimeType: 'image/png',
      convertedFromWebp: false,
      sizeBytes: file.size,
    };
  }
  if (shouldKeepRawJpeg) {
    return {
      dataUrl: rawDataUrl,
      mimeType: 'image/jpeg',
      convertedFromWebp: false,
      sizeBytes: file.size,
    };
  }

  const scale = Math.min(1, MAX_NORMALIZED_DIMENSION / longest);
  const targetWidth = Math.max(1, Math.round(img.naturalWidth * scale));
  const targetHeight = Math.max(1, Math.round(img.naturalHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Browser canvas is unavailable to process this image.');
  }

  const outputMime: 'image/jpeg' | 'image/png' = isPng && !isWebp ? 'image/png' : 'image/jpeg';
  if (outputMime === 'image/jpeg') {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, targetWidth, targetHeight);
  }
  ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

  let dataUrl = canvas.toDataURL(outputMime, outputMime === 'image/jpeg' ? TARGET_JPEG_QUALITY : undefined);
  let finalMime: 'image/jpeg' | 'image/png' = outputMime;

  if (finalMime === 'image/png' && estimateDataUrlBytes(dataUrl) > 3.5 * 1024 * 1024) {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, targetWidth, targetHeight);
    ctx.drawImage(img, 0, 0, targetWidth, targetHeight);
    dataUrl = canvas.toDataURL('image/jpeg', TARGET_JPEG_QUALITY);
    finalMime = 'image/jpeg';
  }

  return {
    dataUrl,
    mimeType: finalMime,
    convertedFromWebp: isWebp,
    sizeBytes: estimateDataUrlBytes(dataUrl),
  };
}

async function performServerFaceCheck(
  photo: PendingStudentPhoto,
  signal?: AbortSignal
): Promise<FaceCheckSummary> {
  const res = await fetch('/api/check-face', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      imageBase64: photo.dataUrl,
      mimeType: photo.mimeType,
      includeCloudCheck: false,
    }),
    signal,
  });

  const payload = (await res.json()) as {
    hasUsableFace?: boolean;
    faceCount?: number;
    faceSizeOk?: boolean;
    orientationOk?: boolean;
    lightingQuality?: 'good' | 'fair' | 'poor';
    sharpnessQuality?: 'good' | 'fair' | 'poor';
    issues?: string[];
    guidance?: string;
    error?: string;
  };

  if (!res.ok) {
    return {
      status: 'error',
      message: payload.error || 'Face detection check failed. You can retry or still save the photo.',
    };
  }

  const faceCount = payload.faceCount ?? 0;
  const issues = payload.issues ?? [];

  if (faceCount === 0) {
    return {
      status: 'warning',
      faceCount: 0,
      hasUsableFace: false,
      lightingQuality: payload.lightingQuality,
      sharpnessQuality: payload.sharpnessQuality,
      issues,
      guidance: payload.guidance,
      message:
        'No face detected in this photo. Replace it if you want face identification, or continue saving without biometric enrollment.',
    };
  }

  if (faceCount > 1) {
    return {
      status: 'warning',
      faceCount,
      hasUsableFace: false,
      lightingQuality: payload.lightingQuality,
      sharpnessQuality: payload.sharpnessQuality,
      issues,
      guidance: payload.guidance,
      message: `${faceCount} faces detected. Upload a single-student portrait for accurate face identification.`,
    };
  }

  if (
    !payload.hasUsableFace ||
    payload.faceSizeOk === false ||
    payload.orientationOk === false ||
    payload.lightingQuality === 'poor' ||
    payload.sharpnessQuality === 'poor'
  ) {
    return {
      status: 'warning',
      faceCount: 1,
      hasUsableFace: Boolean(payload.hasUsableFace),
      lightingQuality: payload.lightingQuality,
      sharpnessQuality: payload.sharpnessQuality,
      issues,
      guidance: payload.guidance,
      message:
        issues.length > 0
          ? `1 face detected with quality warnings: ${issues.join(', ')}.`
          : payload.guidance || '1 face detected, though photo quality could be clearer.',
    };
  }

  return {
    status: 'ready',
    faceCount: 1,
    hasUsableFace: true,
    lightingQuality: payload.lightingQuality,
    sharpnessQuality: payload.sharpnessQuality,
    issues,
    guidance: payload.guidance,
    message: `1 clear face detected (lighting: ${payload.lightingQuality ?? 'good'}, sharpness: ${payload.sharpnessQuality ?? 'good'}). Ready for face enrollment.`,
  };
}

export function StudentPhotoInput({
  mode,
  photoUrl,
  pendingPhoto,
  extraPhotos = [],
  existingReferenceCount = 0,
  urlError,
  disabled = false,
  onPhotoUrlChange,
  onPendingPhotoChange,
  onExtraPhotosChange,
}: StudentPhotoInputProps) {
  const initialMode: PhotoInputMode =
    pendingPhoto || !photoUrl.trim() || photoUrl.startsWith('/api/student-photos/')
      ? 'upload'
      : 'url';

  const [inputMode, setInputMode] = useState<PhotoInputMode>(initialMode);
  const [dragging, setDragging] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [fileError, setFileError] = useState('');
  const [urlPreviewError, setUrlPreviewError] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const extraFileInputRef = useRef<HTMLInputElement | null>(null);
  const checkAbortRef = useRef<AbortController | null>(null);
  const pendingPhotoRef = useRef<PendingStudentPhoto | null>(pendingPhoto);
  const extraPhotosRef = useRef<PendingStudentPhoto[]>(extraPhotos);

  useEffect(() => {
    pendingPhotoRef.current = pendingPhoto;
  }, [pendingPhoto]);

  useEffect(() => {
    extraPhotosRef.current = extraPhotos;
  }, [extraPhotos]);

  useEffect(() => {
    return () => {
      checkAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    setUrlPreviewError(false);
  }, [photoUrl]);

  async function runPrimaryFaceCheck(photo: PendingStudentPhoto) {
    checkAbortRef.current?.abort();
    const controller = new AbortController();
    checkAbortRef.current = controller;

    onPendingPhotoChange({
      ...photo,
      faceCheck: { status: 'checking', message: 'Checking photo for face detection…' },
    });

    try {
      const faceCheck = await performServerFaceCheck(photo, controller.signal);
      if (controller.signal.aborted) return;
      onPendingPhotoChange({ ...photo, faceCheck });
    } catch (err) {
      if (controller.signal.aborted) return;
      onPendingPhotoChange({
        ...photo,
        faceCheck: {
          status: 'error',
          message:
            err instanceof Error
              ? `Face check unavailable: ${err.message}`
              : 'Face detection check could not complete. You can still save this photo.',
        },
      });
    }
  }

  async function runExtraFaceCheck(photo: PendingStudentPhoto) {
    if (!onExtraPhotosChange) return;
    try {
      const faceCheck = await performServerFaceCheck(photo);
      const current = extraPhotosRef.current;
      if (!current.some((p) => p.id === photo.id)) return;
      onExtraPhotosChange(current.map((p) => (p.id === photo.id ? { ...p, faceCheck } : p)));
    } catch (err) {
      const current = extraPhotosRef.current;
      if (!current.some((p) => p.id === photo.id)) return;
      onExtraPhotosChange(
        current.map((p) =>
          p.id === photo.id
            ? {
                ...p,
                faceCheck: {
                  status: 'error',
                  message: err instanceof Error ? err.message : 'Face check failed.',
                },
              }
            : p
        )
      );
    }
  }

  async function processPrimaryFile(file: File | undefined) {
    if (!file || disabled) return;
    setFileError('');

    const validation = validateStudentPhotoFile({
      type: file.type,
      size: file.size,
      name: file.name,
    });
    if (!validation.valid) {
      setFileError(validation.errors.file || 'Invalid image file.');
      return;
    }

    setProcessing(true);
    try {
      const normalized = await normalizePhotoFile(file);
      const nextPhoto: PendingStudentPhoto = {
        id: makeTempId(),
        label: pendingPhotoRef.current?.label || 'Front Portrait',
        dataUrl: normalized.dataUrl,
        mimeType: normalized.mimeType,
        fileName: file.name,
        originalFormat: inferFormatLabel(file),
        convertedFromWebp: normalized.convertedFromWebp,
        sizeBytes: normalized.sizeBytes,
        faceCheck: { status: 'checking', message: 'Checking photo for face detection…' },
      };

      onPhotoUrlChange('');
      onPendingPhotoChange(nextPhoto);
      setInputMode('upload');
      setProcessing(false);
      void runPrimaryFaceCheck(nextPhoto);
    } catch (err) {
      setProcessing(false);
      setFileError(err instanceof Error ? err.message : 'Unable to process the selected image.');
    } finally {
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  }

  async function processExtraFiles(fileList: FileList | null) {
    if (!fileList || !onExtraPhotosChange || disabled) return;
    setFileError('');

    const hasPrimary = Boolean(pendingPhotoRef.current || photoUrl.trim());
    const usedSlots = (hasPrimary ? 1 : 0) + extraPhotosRef.current.length + (hasPrimary ? 0 : existingReferenceCount);
    const remainingSlots = Math.max(0, MAX_TOTAL_REFERENCE_PHOTOS - Math.max(usedSlots, existingReferenceCount + extraPhotosRef.current.length));

    if (remainingSlots <= 0) {
      setFileError(`Maximum of ${MAX_TOTAL_REFERENCE_PHOTOS} reference photos allowed per student.`);
      return;
    }

    const files = Array.from(fileList).slice(0, remainingSlots);
    const added: PendingStudentPhoto[] = [];
    const errors: string[] = [];

    for (let i = 0; i < files.length; i += 1) {
      const file = files[i];
      const validation = validateStudentPhotoFile({ type: file.type, size: file.size, name: file.name });
      if (!validation.valid) {
        errors.push(`${file.name}: ${validation.errors.file}`);
        continue;
      }
      try {
        const normalized = await normalizePhotoFile(file);
        const slotIndex = (hasPrimary ? 1 : 0) + extraPhotosRef.current.length + added.length;
        added.push({
          id: makeTempId(),
          label: suggestNextLabel(slotIndex),
          dataUrl: normalized.dataUrl,
          mimeType: normalized.mimeType,
          fileName: file.name,
          originalFormat: inferFormatLabel(file),
          convertedFromWebp: normalized.convertedFromWebp,
          sizeBytes: normalized.sizeBytes,
          faceCheck: { status: 'checking', message: 'Checking face…' },
        });
      } catch (err) {
        errors.push(`${file.name}: ${err instanceof Error ? err.message : 'Unable to process image.'}`);
      }
    }

    if (errors.length > 0) {
      setFileError(errors.join(' '));
    }

    if (added.length > 0) {
      const nextExtra = [...extraPhotosRef.current, ...added];
      onExtraPhotosChange(nextExtra);
      extraPhotosRef.current = nextExtra;
      for (const item of added) {
        void runExtraFaceCheck(item);
      }
    }

    if (extraFileInputRef.current) {
      extraFileInputRef.current.value = '';
    }
  }

  function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    void processPrimaryFile(file);
  }

  function handleDragEnter(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    e.stopPropagation();
    if (!disabled) setDragging(true);
  }

  function handleDragOver(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    e.stopPropagation();
    if (!disabled && !dragging) setDragging(true);
  }

  function handleDragLeave(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    e.stopPropagation();
    const related = e.relatedTarget as Node | null;
    if (!related || !e.currentTarget.contains(related)) {
      setDragging(false);
    }
  }

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    e.stopPropagation();
    setDragging(false);
    if (disabled) return;
    const files = e.dataTransfer.files;
    if (!files || files.length === 0) return;

    if (!pendingPhotoRef.current && !photoUrl.trim()) {
      void processPrimaryFile(files[0]).then(() => {
        if (files.length > 1 && onExtraPhotosChange) {
          const dt = new DataTransfer();
          for (let i = 1; i < files.length; i += 1) dt.items.add(files[i]);
          void processExtraFiles(dt.files);
        }
      });
    } else if (onExtraPhotosChange) {
      void processExtraFiles(files);
    } else {
      void processPrimaryFile(files[0]);
    }
  }

  function handleRemovePhoto() {
    checkAbortRef.current?.abort();
    setFileError('');
    setUrlPreviewError(false);
    onPendingPhotoChange(null);
    onPhotoUrlChange('');
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  }

  function handleRemoveExtraPhoto(id: string) {
    if (!onExtraPhotosChange) return;
    onExtraPhotosChange(extraPhotos.filter((p) => p.id !== id));
  }

  function handleModeSwitch(next: PhotoInputMode) {
    setInputMode(next);
    setFileError('');
  }

  const trimmedUrl = photoUrl.trim();
  const urlValidation = validatePhotoUrl(trimmedUrl);
  const effectiveUrlError = urlError || (!urlValidation.valid ? urlValidation.errors.profilePhotoUrl : undefined);
  const activePreviewSrc = pendingPhoto?.dataUrl || (trimmedUrl && urlValidation.valid ? trimmedUrl : '');
  const isStoredUploadUrl = trimmedUrl.startsWith('/api/student-photos/');
  const totalSelectedCount =
    (pendingPhoto || trimmedUrl ? 1 : 0) + extraPhotos.length;
  const maxRemainingExtra = Math.max(
    0,
    MAX_TOTAL_REFERENCE_PHOTOS - Math.max(totalSelectedCount, existingReferenceCount + extraPhotos.length)
  );

  return (
    <div className="sm:col-span-2 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <span className="block text-xs font-medium text-slate-700 dark:text-slate-300">
            Student Photograph &amp; Reference Angles
          </span>
          <span className="block text-[11px] text-slate-500 dark:text-slate-400">
            Upload 2–5 photos (e.g., with &amp; without glasses) for best face recognition accuracy
          </span>
        </div>

        <div
          role="tablist"
          aria-label="Student photo input method"
          className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/80 p-0.5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={inputMode === 'upload'}
            disabled={disabled}
            onClick={() => handleModeSwitch('upload')}
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-semibold transition-colors ${
              inputMode === 'upload'
                ? 'bg-[#0F2B5B] text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Upload className="w-3.5 h-3.5" />
            Upload Photo
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={inputMode === 'url'}
            disabled={disabled}
            onClick={() => handleModeSwitch('url')}
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-semibold transition-colors ${
              inputMode === 'url'
                ? 'bg-[#0F2B5B] text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Link2 className="w-3.5 h-3.5" />
            Photo URL
          </button>
        </div>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/jpg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
        onChange={handleFileChange}
        disabled={disabled}
        aria-label="Upload student photo file"
        className="hidden"
      />
      <input
        ref={extraFileInputRef}
        type="file"
        multiple
        accept="image/jpeg,image/jpg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
        onChange={(e) => void processExtraFiles(e.target.files)}
        disabled={disabled}
        aria-label="Add additional reference photos"
        className="hidden"
      />

      {inputMode === 'upload' ? (
        <div
          onDragEnter={handleDragEnter}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          className={`rounded-xl border-2 border-dashed transition-colors p-4 ${
            dragging
              ? 'border-[#0284C7] bg-sky-50 dark:bg-sky-950/30'
              : 'border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950/40'
          }`}
        >
          {pendingPhoto || isStoredUploadUrl ? (
            <div className="space-y-3">
              <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4">
                <div className="w-24 h-24 rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shrink-0 flex items-center justify-center">
                  {activePreviewSrc && !urlPreviewError ? (
                    <img
                      src={activePreviewSrc}
                      alt="Selected student photo preview"
                      className="w-full h-full object-cover"
                      onError={() => setUrlPreviewError(true)}
                    />
                  ) : (
                    <ImageIcon className="w-8 h-8 text-slate-400" />
                  )}
                </div>

                <div className="flex-1 min-w-0 space-y-1.5">
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {pendingPhoto ? pendingPhoto.fileName : 'Stored student photograph'}
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    {pendingPhoto ? (
                      <>
                        {pendingPhoto.originalFormat} · {formatFileSize(pendingPhoto.sizeBytes)}
                        {pendingPhoto.convertedFromWebp ? ' · Prepared as JPEG for face detection' : ''}
                      </>
                    ) : (
                      'Saved persistently on server storage. Ready to replace or add reference angles.'
                    )}
                  </p>

                  {pendingPhoto && (
                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                      <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                        Reference type:
                      </span>
                      <select
                        value={pendingPhoto.label}
                        disabled={disabled}
                        onChange={(e) =>
                          onPendingPhotoChange({
                            ...pendingPhoto,
                            label: e.target.value,
                          })
                        }
                        aria-label="Primary photo reference label"
                        className="px-2 py-1 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-medium"
                      >
                        {REFERENCE_PHOTO_LABELS.map((lbl) => (
                          <option key={lbl} value={lbl}>
                            {lbl}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      disabled={disabled || processing}
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F2B5B] hover:bg-[#173a77] text-white text-xs font-semibold disabled:opacity-60"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      Change Photo
                    </button>
                    <button
                      type="button"
                      disabled={disabled || processing}
                      onClick={handleRemovePhoto}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-red-200 dark:border-red-900 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 text-xs font-semibold disabled:opacity-60"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Remove Photo
                    </button>
                  </div>
                </div>
              </div>

              {pendingPhoto && (
                <FaceCheckStatusBanner
                  faceCheck={pendingPhoto.faceCheck}
                  onRetry={() => void runPrimaryFaceCheck(pendingPhoto)}
                />
              )}

              {dragging && (
                <p className="text-xs font-medium text-[#0284C7] text-center">
                  Drop photo(s) here to add reference angles
                </p>
              )}
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center text-center py-4 px-2 gap-3">
              <div className="w-11 h-11 rounded-xl bg-[#0F2B5B]/10 dark:bg-sky-500/15 text-[#0F2B5B] dark:text-sky-400 flex items-center justify-center">
                {processing ? (
                  <Loader2 className="w-5 h-5 animate-spin" />
                ) : (
                  <Upload className="w-5 h-5" />
                )}
              </div>

              <div className="space-y-1">
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {processing
                    ? 'Preparing photograph…'
                    : dragging
                      ? 'Drop the student photo to upload'
                      : 'Upload a student portrait from your device'}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Drag and drop on desktop or choose from gallery · JPG, JPEG, PNG, or WEBP (max 5 MB)
                </p>
              </div>

              <button
                type="button"
                disabled={disabled || processing}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0F2B5B] hover:bg-[#173a77] text-white text-xs font-semibold transition-colors disabled:opacity-60"
              >
                <Upload className="w-4 h-4" />
                Upload Photo
              </button>

              {trimmedUrl && !isStoredUploadUrl && (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Currently using Photo URL. Uploading a file will replace it when you save.
                </p>
              )}
            </div>
          )}

          {fileError && (
            <div
              role="alert"
              className="mt-3 flex items-start gap-2 rounded-lg border border-red-200 dark:border-red-900/70 bg-red-50 dark:bg-red-950/40 px-3 py-2 text-xs text-red-700 dark:text-red-300"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{fileError}</span>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950/40 p-4">
          <label className="block">
            <span className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              {mode === 'firebase' ? 'Authorized Photo URL' : 'Photo URL (optional)'}
            </span>
            <input
              type="text"
              disabled={disabled}
              value={photoUrl}
              onChange={(e) => {
                if (pendingPhotoRef.current) {
                  checkAbortRef.current?.abort();
                  onPendingPhotoChange(null);
                }
                setUrlPreviewError(false);
                onPhotoUrlChange(e.target.value);
              }}
              placeholder="https://... or /assets/..."
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
          </label>

          {effectiveUrlError && (
            <p role="alert" className="text-xs text-red-600 dark:text-red-400 font-medium">
              {effectiveUrlError}
            </p>
          )}

          {trimmedUrl && !effectiveUrlError && (
            <div className="flex items-center gap-3 pt-1">
              <div className="w-16 h-16 rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shrink-0 flex items-center justify-center">
                {!urlPreviewError ? (
                  <img
                    src={trimmedUrl}
                    alt="Student photo URL preview"
                    referrerPolicy="no-referrer"
                    onError={() => setUrlPreviewError(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <ImageIcon className="w-6 h-6 text-slate-400" />
                )}
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-xs font-medium text-slate-700 dark:text-slate-300 truncate">
                  {urlPreviewError ? 'Unable to load preview from this URL' : 'Photo URL preview'}
                </p>
                {urlPreviewError && (
                  <p className="text-[11px] text-amber-700 dark:text-amber-300 mt-0.5">
                    Verify the URL is publicly reachable or switch to Upload Photo.
                  </p>
                )}
              </div>
              <button
                type="button"
                disabled={disabled}
                onClick={handleRemovePhoto}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Clear
              </button>
            </div>
          )}

          {pendingPhoto && (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              A local file is staged under Upload Photo. Entering a URL will switch to using that URL.
            </p>
          )}
        </div>
      )}

      {/* Multi-reference enrollment section (2–5 total photos: glasses, no-glasses, angles, lighting) */}
      {onExtraPhotosChange && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                Additional Reference Photos ({extraPhotos.length + existingReferenceCount} / {MAX_TOTAL_REFERENCE_PHOTOS} total)
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Add With Glasses, Without Glasses, Different Angle, or Different Lighting shots to improve recognition.
              </p>
            </div>
            <button
              type="button"
              disabled={disabled || maxRemainingExtra <= 0}
              onClick={() => extraFileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-[#0F2B5B] dark:text-sky-400 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Reference Photo
            </button>
          </div>

          {extraPhotos.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {extraPhotos.map((item) => (
                <div
                  key={item.id}
                  className="flex items-start gap-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950/50 p-2.5"
                >
                  <div className="w-12 h-12 rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 shrink-0 bg-white dark:bg-slate-900">
                    <img
                      src={item.dataUrl}
                      alt={item.label}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="flex-1 min-w-0 space-y-1">
                    <select
                      value={item.label}
                      disabled={disabled}
                      onChange={(e) => {
                        onExtraPhotosChange(
                          extraPhotos.map((p) => (p.id === item.id ? { ...p, label: e.target.value } : p))
                        );
                      }}
                      aria-label={`Reference label for ${item.fileName}`}
                      className="w-full px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-medium"
                    >
                      {REFERENCE_PHOTO_LABELS.map((lbl) => (
                        <option key={lbl} value={lbl}>
                          {lbl}
                        </option>
                      ))}
                    </select>
                    <p
                      className={`text-[11px] leading-snug ${
                        item.faceCheck.status === 'ready'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : item.faceCheck.status === 'checking'
                            ? 'text-sky-700 dark:text-sky-400'
                            : 'text-amber-700 dark:text-amber-400'
                      }`}
                    >
                      {item.faceCheck.status === 'checking'
                        ? 'Checking face…'
                        : item.faceCheck.status === 'ready'
                          ? '1 clear face ready'
                          : item.faceCheck.faceCount === 0
                            ? 'No face detected'
                            : item.faceCheck.faceCount && item.faceCheck.faceCount > 1
                              ? `${item.faceCheck.faceCount} faces detected`
                              : 'Quality warning'}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => handleRemoveExtraPhoto(item.id)}
                    aria-label={`Remove ${item.label} reference photo`}
                    className="p-1 rounded text-slate-400 hover:text-red-600 dark:hover:text-red-400"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function FaceCheckStatusBanner({
  faceCheck,
  onRetry,
}: {
  faceCheck: FaceCheckSummary;
  onRetry: () => void;
}) {
  if (faceCheck.status === 'idle') return null;

  if (faceCheck.status === 'checking') {
    return (
      <div
        role="status"
        className="flex items-center gap-2 rounded-lg border border-sky-200 dark:border-sky-900/60 bg-sky-50 dark:bg-sky-950/30 px-3 py-2 text-xs text-sky-900 dark:text-sky-200"
      >
        <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin text-[#0284C7]" />
        <span>{faceCheck.message || 'Analyzing photo with face detection…'}</span>
      </div>
    );
  }

  if (faceCheck.status === 'ready') {
    return (
      <div
        role="status"
        className="flex items-start gap-2 rounded-lg border border-emerald-200 dark:border-emerald-900/70 bg-emerald-50 dark:bg-emerald-950/30 px-3 py-2 text-xs text-emerald-900 dark:text-emerald-200"
      >
        <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
        <span>{faceCheck.message}</span>
      </div>
    );
  }

  if (faceCheck.status === 'warning') {
    return (
      <div
        role="status"
        className="flex items-start justify-between gap-2 rounded-lg border border-amber-200 dark:border-amber-900/70 bg-amber-50 dark:bg-amber-950/30 px-3 py-2 text-xs text-amber-900 dark:text-amber-200"
      >
        <div className="flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
          <span>{faceCheck.message}</span>
        </div>
        <button
          type="button"
          onClick={onRetry}
          className="shrink-0 font-semibold underline hover:no-underline"
        >
          Recheck
        </button>
      </div>
    );
  }

  return (
    <div
      role="alert"
      className="flex items-start justify-between gap-2 rounded-lg border border-red-200 dark:border-red-900/70 bg-red-50 dark:bg-red-950/30 px-3 py-2 text-xs text-red-800 dark:text-red-200"
    >
      <div className="flex items-start gap-2">
        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-600 dark:text-red-400" />
        <span>{faceCheck.message}</span>
      </div>
      <button
        type="button"
        onClick={onRetry}
        className="shrink-0 font-semibold underline hover:no-underline"
      >
        Retry
      </button>
    </div>
  );
}
