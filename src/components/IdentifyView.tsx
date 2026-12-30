import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  RefreshCw,
  Search,
  ShieldAlert,
  SwitchCamera,
  Upload,
  UserCheck,
  X,
} from 'lucide-react';
import type {
  FaceQualityResult,
  IdentificationLogRecord,
  IdentifyFaceResponse,
  RankedFaceMatch,
  StudentRecord,
} from '../types/models';
import { matchesStudentQuery, validateStudentPhotoFile } from '../utils/validation';
import { normalizePhotoFile } from './StudentPhotoInput';
import {
  CLIENT_STAGE_TIMEOUTS_MS,
  SCAN_STATE_META,
  analyzeImageQualityMetrics,
  resolveFaceQualityGuidance,
  type LocalImageQualityReport,
  type ScanState,
  type ScanTimings,
} from '../utils/facePipeline';

const IDENTIFY_REQUEST_TIMEOUT_MS = CLIENT_STAGE_TIMEOUTS_MS.identify;
const CAPTURE_MAX_DIM = 640;
const CAPTURE_JPEG_QUALITY = 0.82;

function getStudentInitials(fullName: string): string {
  return (
    fullName
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? '')
      .join('') || 'ST'
  );
}

interface IdentifyViewProps {
  initialTab: 'camera' | 'gallery' | 'enrollment';
  biometricEnabled: boolean;
  students: StudentRecord[];
  onSelectStudent: (student: StudentRecord) => void;
  onLogIdentification: (
    entry: Omit<IdentificationLogRecord, 'logId' | 'searchedBy' | 'searchedByName' | 'searchDate'>
  ) => Promise<void>;
  onOpenSettings: () => void;
}

type ActiveTab = 'camera' | 'gallery' | 'enrollment';

type OutcomeState =
  | { kind: 'idle' }
  | { kind: 'checking' }
  | {
      kind: 'match';
      student: StudentRecord;
      method: 'enrollment' | 'manual_search' | 'face_recognition';
      confidenceScore?: number;
      euclideanDistance?: number;
      normalizedDistance?: number;
      cosineSimilarity?: number;
      matchedReferenceLabel?: string;
      usedMirrorProbe?: boolean;
      usedLightingNormalization?: boolean;
      modelId?: string;
    }
  | {
      kind: 'match_missing_db_record';
      enrollmentNumber: string;
      fullName: string;
      confidenceScore?: number;
      euclideanDistance?: number;
      normalizedDistance?: number;
      cosineSimilarity?: number;
      matchedReferenceLabel?: string;
    }
  | {
      kind: 'low_confidence';
      guidance?: string;
      candidates?: RankedFaceMatch[];
      enrolledTemplateCount?: number;
      enrolledReferenceCount?: number;
    }
  | {
      kind: 'multiple';
      candidates: StudentRecord[];
      query: string;
      faceScores?: RankedFaceMatch[];
    }
  | {
      kind: 'no_match';
      query: string;
      enrolledTemplateCount?: number;
      enrolledReferenceCount?: number;
    }
  | { kind: 'no_face'; quality: FaceQualityResult }
  | { kind: 'face_ready_provider_missing'; quality: FaceQualityResult }
  | { kind: 'error'; message: string; category?: string };

interface CompressedFrame {
  dataUrl: string;
  mimeType: string;
  quality: LocalImageQualityReport;
  preprocessMs: number;
}

function encodeCanvasAndAnalyze(
  source: HTMLImageElement | HTMLVideoElement,
  naturalWidth: number,
  naturalHeight: number
): CompressedFrame {
  const startedAt = performance.now();
  const scale = Math.min(1, CAPTURE_MAX_DIM / Math.max(naturalWidth, naturalHeight));
  const width = Math.max(1, Math.round(naturalWidth * scale));
  const height = Math.max(1, Math.round(naturalHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    throw new Error('Unable to initialize image processor.');
  }
  ctx.drawImage(source, 0, 0, width, height);

  // Sample a lightweight downscaled frame for fast client-side luminance/sharpness check
  const sampleScale = Math.min(1, 160 / Math.max(width, height));
  const sw = Math.max(64, Math.round(width * sampleScale));
  const sh = Math.max(64, Math.round(height * sampleScale));
  const sampleCanvas = document.createElement('canvas');
  sampleCanvas.width = sw;
  sampleCanvas.height = sh;
  const sampleCtx = sampleCanvas.getContext('2d', { willReadFrequently: true });
  let quality: LocalImageQualityReport = {
    brightness: 120,
    sharpness: 80,
    lightingQuality: 'good',
    sharpnessQuality: 'good',
    acceptableForServerCheck: true,
    issues: [],
    guidance: 'Hold still for a moment.',
  };
  if (sampleCtx) {
    sampleCtx.drawImage(canvas, 0, 0, sw, sh);
    const pixels = sampleCtx.getImageData(0, 0, sw, sh).data;
    quality = analyzeImageQualityMetrics(pixels, sw, sh);
  }

  const dataUrl = canvas.toDataURL('image/jpeg', CAPTURE_JPEG_QUALITY);
  return {
    dataUrl,
    mimeType: 'image/jpeg',
    quality,
    preprocessMs: Math.round(performance.now() - startedAt),
  };
}

async function compressImageDataUrl(source: string): Promise<CompressedFrame> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      try {
        resolve(encodeCanvasAndAnalyze(img, img.width, img.height));
      } catch (err) {
        reject(err);
      }
    };
    img.onerror = () => reject(new Error('Could not decode the selected image.'));
    img.src = source;
  });
}

export function IdentifyView({
  initialTab,
  biometricEnabled,
  students,
  onSelectStudent,
  onLogIdentification,
  onOpenSettings,
}: IdentifyViewProps) {
  const [tab, setTab] = useState<ActiveTab>(biometricEnabled ? initialTab : 'enrollment');
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [previewUrl, setPreviewUrl] = useState('');
  const [previewMime, setPreviewMime] = useState('image/jpeg');
  const [previewSource, setPreviewSource] = useState<'camera' | 'gallery'>('gallery');
  const [fileError, setFileError] = useState('');
  const [uploadProgress, setUploadProgress] = useState(0);
  const [enrollmentQuery, setEnrollmentQuery] = useState('');
  const [outcome, setOutcome] = useState<OutcomeState>({ kind: 'idle' });
  const [scanState, setScanState] = useState<ScanState | null>(null);
  const [scanMessage, setScanMessage] = useState('');
  const [previewQuality, setPreviewQuality] = useState<LocalImageQualityReport | null>(null);
  const [providerInfo, setProviderInfo] = useState<{
    faceQualityCheckAvailable: boolean;
    biometricProviderConfigured: boolean;
    note: string;
  } | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraSessionRef = useRef(0);
  const inFlightRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const timingsRef = useRef<ScanTimings>({});

  const cancelPendingRequest = useCallback(() => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    inFlightRef.current = false;
  }, []);

  const logNonBlocking = useCallback(
    (entry: Omit<IdentificationLogRecord, 'logId' | 'searchedBy' | 'searchedByName' | 'searchDate'>) => {
      void onLogIdentification(entry).catch((err) => {
        console.warn('Non-blocking identification log error:', err);
      });
    },
    [onLogIdentification]
  );

  useEffect(() => {
    setTab(biometricEnabled ? initialTab : 'enrollment');
  }, [initialTab, biometricEnabled]);

  useEffect(() => {
    fetch('/api/provider-status')
      .then((r) => r.json())
      .then((d) => setProviderInfo(d))
      .catch(() => setProviderInfo(null));
  }, []);

  const stopCamera = useCallback(() => {
    cameraSessionRef.current += 1;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  }, []);

  useEffect(() => {
    return () => {
      cancelPendingRequest();
      stopCamera();
    };
  }, [cancelPendingRequest, stopCamera]);

  async function startCamera(nextFacing: 'environment' | 'user' = facingMode) {
    cancelPendingRequest();
    stopCamera();
    const sessionId = cameraSessionRef.current;
    setCameraError('');
    setOutcome({ kind: 'idle' });
    setScanState('INITIALIZING_CAMERA');
    setScanMessage(SCAN_STATE_META.INITIALIZING_CAMERA.message);

    if (!navigator.mediaDevices?.getUserMedia) {
      setScanState('SCAN_FAILED');
      setScanMessage('Camera access is not supported in this browser.');
      setCameraError('Camera access is not supported in this browser. Use Gallery Upload or Enrollment Lookup.');
      return;
    }

    const startedAt = performance.now();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: nextFacing },
          width: { ideal: 640, max: 1280 },
          height: { ideal: 480, max: 720 },
          frameRate: { ideal: 24, max: 30 },
        },
        audio: false,
      });

      // Prevent orphaned streams if user switched tabs or cameras during permission prompt
      if (cameraSessionRef.current !== sessionId) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      timingsRef.current = {
        ...timingsRef.current,
        cameraInitMs: Math.round(performance.now() - startedAt),
      };
      console.info('[FaceScanPerf] camera_init', { cameraInitMs: timingsRef.current.cameraInitMs });
      setCameraActive(true);
      setScanState('CAMERA_READY');
      setScanMessage(SCAN_STATE_META.CAMERA_READY.message);
    } catch (err) {
      if (cameraSessionRef.current !== sessionId) return;
      const name = err instanceof Error ? err.name : '';
      const msg = err instanceof Error ? err.message : 'Camera permission was denied.';
      setScanState('SCAN_FAILED');
      if (name === 'NotAllowedError' || msg.toLowerCase().includes('denied') || msg.toLowerCase().includes('permission')) {
        setCameraError('Camera permission denied. Allow camera access in browser settings or switch to Gallery Upload.');
      } else if (name === 'NotFoundError') {
        setCameraError('No camera device found. Use Gallery Upload or Enrollment Lookup.');
      } else if (name === 'NotReadableError') {
        setCameraError('Camera is busy in another application. Close it and retry, or use Gallery Upload.');
      } else {
        setCameraError('Unable to open camera device. Ensure no other app is using it, or use Gallery Upload.');
      }
      setScanMessage(SCAN_STATE_META.SCAN_FAILED.message);
    }
  }

  async function handleSwitchCamera() {
    const next = facingMode === 'environment' ? 'user' : 'environment';
    setFacingMode(next);
    if (cameraActive) {
      await startCamera(next);
    }
  }

  function handleCaptureFrame() {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) {
      setCameraError('Camera stream is not ready yet. Hold still for a moment.');
      return;
    }
    try {
      const frame = encodeCanvasAndAnalyze(video, video.videoWidth, video.videoHeight);
      stopCamera();
      setPreviewUrl(frame.dataUrl);
      setPreviewMime(frame.mimeType);
      setPreviewSource('camera');
      setPreviewQuality(frame.quality);
      timingsRef.current = { ...timingsRef.current, preprocessMs: frame.preprocessMs };
      setOutcome({ kind: 'idle' });
      if (!frame.quality.acceptableForServerCheck) {
        setScanState('INVALID_IMAGE');
        setScanMessage(frame.quality.guidance);
      } else {
        setScanState('FACE_DETECTED');
        setScanMessage('Frame captured. Click Identify Student to validate face visibility.');
      }
    } catch (err) {
      setScanState('SCAN_FAILED');
      setCameraError(err instanceof Error ? err.message : 'Unable to capture frame.');
    }
  }

  async function handleFileSelect(e: ChangeEvent<HTMLInputElement>) {
    cancelPendingRequest();
    setFileError('');
    setOutcome({ kind: 'idle' });
    setPreviewQuality(null);
    const file = e.target.files?.[0];
    if (!file) return;

    const validation = validateStudentPhotoFile({ type: file.type, size: file.size, name: file.name });
    if (!validation.valid) {
      setFileError(validation.errors.file);
      return;
    }

    try {
      setUploadProgress(35);
      setScanState('PROCESSING_IMAGE');
      setScanMessage(SCAN_STATE_META.PROCESSING_IMAGE.message);
      const normalized = await normalizePhotoFile(file);
      setUploadProgress(70);
      const compressed = await compressImageDataUrl(normalized.dataUrl);
      setPreviewUrl(compressed.dataUrl);
      setPreviewMime(compressed.mimeType);
      setPreviewSource('gallery');
      setPreviewQuality(compressed.quality);
      timingsRef.current = { ...timingsRef.current, preprocessMs: compressed.preprocessMs };
      setUploadProgress(100);
      if (!compressed.quality.acceptableForServerCheck) {
        setScanState('INVALID_IMAGE');
        setScanMessage(compressed.quality.guidance);
      } else {
        setScanState('CAMERA_READY');
        setScanMessage('Image ready. Click Identify Student to match against enrolled references.');
      }
    } catch (err) {
      setScanState('INVALID_IMAGE');
      setFileError(err instanceof Error ? err.message : 'Image processing failed.');
      setUploadProgress(0);
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }

  async function handleVerifyPhoto() {
    if (!previewUrl || inFlightRef.current) return;

    // Reject pitch-black / overexposed / severely blurry frames locally before spending a network call
    if (previewQuality && !previewQuality.acceptableForServerCheck) {
      setScanState('INVALID_IMAGE');
      setScanMessage(previewQuality.guidance);
      setOutcome({
        kind: 'error',
        category: 'INVALID_IMAGE',
        message: `${previewQuality.issues.join(' · ') || 'Image quality is too low.'} ${previewQuality.guidance}`,
      });
      logNonBlocking({
        searchMethod: previewSource,
        resultStatus: 'PROCESSING_ERROR',
        processingStatus: 'FAILED',
        notes: `Client pre-check rejected frame: ${previewQuality.issues.join(', ')}`,
      });
      return;
    }

    inFlightRef.current = true;
    const totalStart = performance.now();
    setOutcome({ kind: 'checking' });
    setScanState('MATCHING_STUDENT');
    setScanMessage('Detecting face, generating 128-d embedding, and matching enrolled templates…');

    const controller = new AbortController();
    abortRef.current = controller;
    const timeoutId = window.setTimeout(() => controller.abort(), IDENTIFY_REQUEST_TIMEOUT_MS);

    try {
      const apiStart = performance.now();
      const response = await fetch('/api/identify-face', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ imageBase64: previewUrl, mimeType: previewMime }),
        signal: controller.signal,
      });
      const roundTripMs = Math.round(performance.now() - apiStart);

      const payload = (await response.json()) as IdentifyFaceResponse;
      const timings: ScanTimings = {
        ...timingsRef.current,
        faceCheckMs: payload.timings?.faceDetectionMs,
        embeddingMs: payload.timings?.embeddingMs,
        backendMs: payload.timings?.recognitionMs,
        totalMs: Math.round(performance.now() - totalStart),
      };
      timingsRef.current = timings;
      console.info('[FaceScanPerf] identify_complete', { ...timings, roundTripMs, status: payload.status });

      // Never convert backend/timeout/provider errors into NO_MATCH
      if (!response.ok && payload.status !== 'NO_FACE_DETECTED' && payload.status !== 'MULTIPLE_FACES_IN_FRAME') {
        const category = payload.errorCategory || payload.status || 'PROCESSING_ERROR';
        if (category === 'PROVIDER_NOT_CONFIGURED') {
          setScanState('SCAN_FAILED');
          setScanMessage('Recognition provider not configured.');
          setOutcome({
            kind: 'face_ready_provider_missing',
            quality: {
              hasUsableFace: payload.faceCount === 1,
              faceCount: payload.faceCount,
              lightingQuality: payload.lightingQuality ?? 'fair',
              sharpnessQuality: payload.sharpnessQuality ?? 'fair',
              issues: payload.issues ?? [],
              guidance: payload.guidance ?? 'Configure a recognition backend in Settings.',
              providerStatus: 'NOT_CONFIGURED',
              providerNote: payload.error || 'Recognition provider is not configured.',
            },
          });
          logNonBlocking({
            searchMethod: previewSource,
            resultStatus: 'PROVIDER_NOT_CONFIGURED',
            processingStatus: 'PROVIDER_REQUIRED',
            notes: payload.error || 'PROVIDER_NOT_CONFIGURED',
          });
          return;
        }
        const isTimeout = category.includes('TIMEOUT');
        setScanState(isTimeout ? 'NETWORK_ERROR' : 'SCAN_FAILED');
        setScanMessage(payload.error || SCAN_STATE_META.SCAN_FAILED.message);
        setOutcome({
          kind: 'error',
          category,
          message: payload.error || `Identification failed (${category}).`,
        });
        logNonBlocking({
          searchMethod: previewSource,
          resultStatus: 'PROCESSING_ERROR',
          processingStatus: 'FAILED',
          notes: `[${category}] ${payload.error || 'Identification error'}`,
        });
        return;
      }

      if (payload.status === 'NO_FACE_DETECTED' || payload.status === 'MULTIPLE_FACES_IN_FRAME') {
        const guidance = resolveFaceQualityGuidance({
          faceCount: payload.faceCount,
          faceSizeOk: payload.faceSizeOk,
          orientationOk: payload.orientationOk,
          obstructed: payload.obstructed,
          lightingQuality: payload.lightingQuality ?? 'fair',
          sharpnessQuality: payload.sharpnessQuality ?? 'fair',
          fallback: payload.guidance,
        });
        setScanState(payload.status === 'MULTIPLE_FACES_IN_FRAME' ? 'MULTIPLE_POSSIBLE_MATCHES' : 'SEARCHING_FACE');
        setScanMessage(guidance);
        setOutcome({
          kind: 'no_face',
          quality: {
            hasUsableFace: false,
            faceCount: payload.faceCount,
            lightingQuality: payload.lightingQuality ?? 'fair',
            sharpnessQuality: payload.sharpnessQuality ?? 'fair',
            faceSizeOk: payload.faceSizeOk,
            orientationOk: payload.orientationOk,
            obstructed: payload.obstructed,
            issues: payload.issues ?? [],
            guidance,
            providerStatus: 'CONFIGURED',
            providerNote: '',
          },
        });
        logNonBlocking({
          searchMethod: previewSource,
          resultStatus: 'NO_FACE_DETECTED',
          processingStatus: 'FAILED',
          notes: `${payload.status}: ${guidance} (${timings.totalMs}ms)`,
        });
        return;
      }

      if (payload.status === 'MATCH_FOUND' && payload.matchedEnrollmentNumber) {
        const student = students.find((s) => s.enrollmentNumber === payload.matchedEnrollmentNumber);
        setScanState('STUDENT_FOUND');
        setScanMessage(SCAN_STATE_META.STUDENT_FOUND.message);
        if (student) {
          setOutcome({
            kind: 'match',
            student,
            method: 'face_recognition',
            confidenceScore: payload.confidenceScore,
            euclideanDistance: payload.euclideanDistance,
            normalizedDistance: payload.normalizedDistance,
            cosineSimilarity: payload.cosineSimilarity,
            matchedReferenceLabel: payload.matchedReferenceLabel,
            usedMirrorProbe: payload.usedMirrorProbe,
            usedLightingNormalization: payload.usedLightingNormalization,
            modelId: payload.modelId,
          });
        } else {
          setOutcome({
            kind: 'match_missing_db_record',
            enrollmentNumber: payload.matchedEnrollmentNumber,
            fullName: payload.matchedFullName || payload.matchedEnrollmentNumber,
            confidenceScore: payload.confidenceScore,
            euclideanDistance: payload.euclideanDistance,
            normalizedDistance: payload.normalizedDistance,
            cosineSimilarity: payload.cosineSimilarity,
            matchedReferenceLabel: payload.matchedReferenceLabel,
          });
        }
        logNonBlocking({
          searchMethod: previewSource,
          resultStatus: 'MATCH_FOUND',
          matchedEnrollmentNumber: payload.matchedEnrollmentNumber,
          confidenceScore: payload.confidenceScore,
          processingStatus: 'COMPLETED',
          notes: `ResNet-34 match via ${payload.matchedReferenceLabel || 'reference'} (normDist=${payload.normalizedDistance}, rawDist=${payload.euclideanDistance}, cos=${payload.cosineSimilarity}${payload.usedLightingNormalization ? ', lightNorm' : ''}${payload.usedMirrorProbe ? ', mirror' : ''}, ${timings.totalMs}ms)`,
        });
        return;
      }

      if (payload.status === 'LOW_CONFIDENCE') {
        setScanState('MULTIPLE_POSSIBLE_MATCHES');
        setScanMessage('Low Confidence – Please Scan Again');
        setOutcome({
          kind: 'low_confidence',
          guidance:
            payload.guidance ||
            'Move slightly closer, reduce harsh lens glare, face the camera with even lighting, and try again.',
          candidates: payload.candidates,
          enrolledTemplateCount: payload.enrolledTemplateCount,
          enrolledReferenceCount: payload.enrolledReferenceCount,
        });
        logNonBlocking({
          searchMethod: previewSource,
          resultStatus: 'LOW_CONFIDENCE',
          processingStatus: 'PENDING_REVIEW',
          notes: `LOW_CONFIDENCE borderline score against ${payload.compatibleTemplateCount}/${payload.enrolledTemplateCount} template(s) (${timings.totalMs}ms)`,
        });
        return;
      }

      if (payload.status === 'AMBIGUOUS_MATCH' && payload.candidates?.length) {
        const matchedStudents = payload.candidates
          .map((c) => students.find((s) => s.enrollmentNumber === c.enrollmentNumber))
          .filter((s): s is StudentRecord => Boolean(s));
        setScanState('MULTIPLE_POSSIBLE_MATCHES');
        setScanMessage(SCAN_STATE_META.MULTIPLE_POSSIBLE_MATCHES.message);
        setOutcome({
          kind: 'multiple',
          candidates: matchedStudents,
          query: 'face scan',
          faceScores: payload.candidates,
        });
        logNonBlocking({
          searchMethod: previewSource,
          resultStatus: 'MULTIPLE_POSSIBLE_MATCHES',
          processingStatus: 'PENDING_REVIEW',
          notes: `AMBIGUOUS_MATCH across ${payload.candidates.length} candidates (${timings.totalMs}ms)`,
        });
        return;
      }

      if (payload.status === 'NO_MATCH') {
        setScanState('NO_MATCH_FOUND');
        setScanMessage(
          payload.enrolledTemplateCount === 0
            ? 'No student face templates are enrolled yet.'
            : 'Student Not Found'
        );
        setOutcome({
          kind: 'no_match',
          query: previewSource === 'camera' ? 'camera capture' : 'uploaded photograph',
          enrolledTemplateCount: payload.enrolledTemplateCount,
          enrolledReferenceCount: payload.enrolledReferenceCount,
        });
        logNonBlocking({
          searchMethod: previewSource,
          resultStatus: 'NO_MATCH_FOUND',
          processingStatus: 'COMPLETED',
          notes: `NO_MATCH against ${payload.compatibleTemplateCount}/${payload.enrolledTemplateCount} template(s) and ${payload.enrolledReferenceCount ?? 'all'} reference(s) (${timings.totalMs}ms)`,
        });
        return;
      }

      // Any other explicit non-match status
      const category = payload.errorCategory || payload.status || 'PROCESSING_ERROR';
      setScanState('SCAN_FAILED');
      setScanMessage(payload.error || SCAN_STATE_META.SCAN_FAILED.message);
      setOutcome({
        kind: 'error',
        category,
        message: payload.error || `Unable to complete face identification (${category}).`,
      });
    } catch (err) {
      const isAbort = err instanceof Error && err.name === 'AbortError';
      const category = isAbort ? 'CLIENT_TIMEOUT' : 'NETWORK_ERROR';
      const message = isAbort
        ? `Scan request timed out after ${Math.round(IDENTIFY_REQUEST_TIMEOUT_MS / 1000)}s. Retry or check Settings -> Provider Diagnostics.`
        : err instanceof Error
          ? err.message
          : 'Unable to process photograph.';
      setScanState(isAbort ? 'NETWORK_ERROR' : 'SCAN_FAILED');
      setScanMessage(isAbort ? SCAN_STATE_META.NETWORK_ERROR.message : SCAN_STATE_META.SCAN_FAILED.message);
      setOutcome({ kind: 'error', category, message });
      logNonBlocking({
        searchMethod: previewSource,
        resultStatus: 'PROCESSING_ERROR',
        processingStatus: 'FAILED',
        notes: `[${category}] ${message}`,
      });
    } finally {
      window.clearTimeout(timeoutId);
      abortRef.current = null;
      inFlightRef.current = false;
    }
  }

  async function handleManualLookup(e: FormEvent) {
    e.preventDefault();
    const raw = enrollmentQuery.trim();
    if (!raw) {
      setOutcome({ kind: 'error', message: 'Enter a name, enrollment number, roll number, department, or semester.' });
      return;
    }

    const q = raw.toLowerCase();
    const exact = students.find((s) => s.enrollmentNumber.toLowerCase() === q);
    if (exact) {
      setScanState('STUDENT_FOUND');
      setScanMessage(SCAN_STATE_META.STUDENT_FOUND.message);
      setOutcome({ kind: 'match', student: exact, method: 'enrollment' });
      logNonBlocking({
        searchMethod: 'enrollment',
        resultStatus: 'MATCH_FOUND',
        matchedEnrollmentNumber: exact.enrollmentNumber,
        processingStatus: 'COMPLETED',
        notes: `Exact enrollment match for ${exact.enrollmentNumber}`,
      });
      return;
    }

    const partials = students.filter((s) => matchesStudentQuery(s, raw));

    if (partials.length === 1) {
      setScanState('STUDENT_FOUND');
      setScanMessage(SCAN_STATE_META.STUDENT_FOUND.message);
      setOutcome({ kind: 'match', student: partials[0], method: 'manual_search' });
      logNonBlocking({
        searchMethod: 'manual_search',
        resultStatus: 'MATCH_FOUND',
        matchedEnrollmentNumber: partials[0].enrollmentNumber,
        processingStatus: 'COMPLETED',
        notes: `Manual search match for query "${raw}"`,
      });
    } else if (partials.length > 1) {
      setScanState('MULTIPLE_POSSIBLE_MATCHES');
      setScanMessage(SCAN_STATE_META.MULTIPLE_POSSIBLE_MATCHES.message);
      setOutcome({ kind: 'multiple', candidates: partials.slice(0, 8), query: raw });
      logNonBlocking({
        searchMethod: 'manual_search',
        resultStatus: 'MULTIPLE_POSSIBLE_MATCHES',
        processingStatus: 'PENDING_REVIEW',
        notes: `${partials.length} records matched query "${raw}". Requires staff review.`,
      });
    } else {
      setScanState('NO_MATCH_FOUND');
      setScanMessage(SCAN_STATE_META.NO_MATCH_FOUND.message);
      setOutcome({ kind: 'no_match', query: raw });
      logNonBlocking({
        searchMethod: 'manual_search',
        resultStatus: 'NO_MATCH_FOUND',
        processingStatus: 'COMPLETED',
        notes: `No registered student found for "${raw}"`,
      });
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Student identification
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Validate a photograph for face visibility or look up an enrolled student directly by ID.
          </p>
        </div>

        <div className="inline-flex p-1 rounded-lg bg-slate-200/70 dark:bg-slate-800 self-start">
          {biometricEnabled && (
            <>
              <button
                type="button"
                onClick={() => {
                  cancelPendingRequest();
                  setTab('camera');
                  setOutcome({ kind: 'idle' });
                  setScanState(null);
                }}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                  tab === 'camera'
                    ? 'bg-white dark:bg-slate-900 text-[#0F2B5B] dark:text-sky-400 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Camera className="w-3.5 h-3.5" />
                Camera
              </button>
              <button
                type="button"
                onClick={() => {
                  cancelPendingRequest();
                  stopCamera();
                  setTab('gallery');
                  setOutcome({ kind: 'idle' });
                  setScanState(null);
                }}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                  tab === 'gallery'
                    ? 'bg-white dark:bg-slate-900 text-[#0F2B5B] dark:text-sky-400 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Upload className="w-3.5 h-3.5" />
                Gallery
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => {
              cancelPendingRequest();
              stopCamera();
              setTab('enrollment');
              setOutcome({ kind: 'idle' });
              setScanState(null);
            }}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              tab === 'enrollment'
                ? 'bg-white dark:bg-slate-900 text-[#0F2B5B] dark:text-sky-400 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Search className="w-3.5 h-3.5" />
            Enrollment ID
          </button>
        </div>
      </div>

      {!biometricEnabled && (
        <div className="rounded-xl border border-amber-200 dark:border-amber-900/70 bg-amber-50 dark:bg-amber-950/30 p-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-amber-900 dark:text-amber-200">
            Biometric photo identification is currently disabled in privacy settings. Manual enrollment lookup remains active.
          </p>
          <button
            type="button"
            onClick={onOpenSettings}
            className="text-xs font-semibold text-amber-900 dark:text-amber-200 underline whitespace-nowrap"
          >
            Open Settings
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Input Panel */}
        <section className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
          {tab === 'camera' && biometricEnabled && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Camera capture
                </h3>
                <button
                  type="button"
                  onClick={handleSwitchCamera}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                >
                  <SwitchCamera className="w-4 h-4" />
                  Switch ({facingMode === 'environment' ? 'Rear' : 'Front'})
                </button>
              </div>

              {cameraError && (
                <div role="alert" className="rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 p-3.5 text-sm text-red-700 dark:text-red-300">
                  {cameraError}
                </div>
              )}

              <div className="relative aspect-[4/3] w-full rounded-xl overflow-hidden bg-slate-900 flex items-center justify-center border border-slate-200 dark:border-slate-800">
                {previewUrl && previewSource === 'camera' ? (
                  <img src={previewUrl} alt="Captured student frame" className="w-full h-full object-cover" />
                ) : (
                  <>
                    <video
                      ref={videoRef}
                      playsInline
                      muted
                      className={`w-full h-full object-cover ${cameraActive ? 'block' : 'hidden'}`}
                    />
                    {!cameraActive && (
                      <div className="text-center p-6">
                        <Camera className="w-10 h-10 text-slate-400 mx-auto mb-3" />
                        <p className="text-sm font-medium text-slate-200">
                          Ready to capture photograph
                        </p>
                        <p className="text-xs text-slate-400 mt-1 max-w-xs mx-auto">
                          Confirm student consent before capturing a photograph for verification.
                        </p>
                      </div>
                    )}
                  </>
                )}
              </div>

              <div className="flex flex-wrap gap-3">
                {previewUrl && previewSource === 'camera' ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setPreviewUrl('');
                        setOutcome({ kind: 'idle' });
                        startCamera();
                      }}
                      className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      <RefreshCw className="w-4 h-4" />
                      Retake Photo
                    </button>
                    <button
                      type="button"
                      disabled={outcome.kind === 'checking'}
                      onClick={handleVerifyPhoto}
                      className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#0F2B5B] hover:bg-[#173a77] text-white text-sm font-semibold disabled:opacity-60"
                    >
                      <UserCheck className="w-4 h-4" />
                      {outcome.kind === 'checking' ? 'Validating…' : 'Identify Student'}
                    </button>
                  </>
                ) : cameraActive ? (
                  <>
                    <button
                      type="button"
                      onClick={handleCaptureFrame}
                      className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#0F2B5B] hover:bg-[#173a77] text-white text-sm font-semibold"
                    >
                      <Camera className="w-4 h-4" />
                      Capture Photograph
                    </button>
                    <button
                      type="button"
                      onClick={stopCamera}
                      className="px-4 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-300"
                    >
                      Stop
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => startCamera()}
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#0F2B5B] hover:bg-[#173a77] text-white text-sm font-semibold"
                  >
                    <Camera className="w-4 h-4" />
                    Open Camera
                  </button>
                )}
              </div>
            </div>
          )}

          {tab === 'gallery' && biometricEnabled && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Gallery image upload
                </h3>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  JPG, JPEG, PNG, WEBP · Max 5 MB
                </span>
              </div>

              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/jpg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
                onChange={handleFileSelect}
                className="sr-only"
                aria-label="Upload student photograph"
              />

              {fileError && (
                <div role="alert" className="rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 p-3.5 text-sm text-red-700 dark:text-red-300">
                  {fileError}
                </div>
              )}

              {previewUrl && previewSource === 'gallery' ? (
                <div className="space-y-4">
                  <div className="relative aspect-[4/3] w-full rounded-xl overflow-hidden bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                    <img
                      src={previewUrl}
                      alt="Selected student photograph preview"
                      className="w-full h-full object-contain"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setPreviewUrl('');
                        setUploadProgress(0);
                        setOutcome({ kind: 'idle' });
                        if (fileInputRef.current) fileInputRef.current.value = '';
                      }}
                      aria-label="Remove selected image"
                      className="absolute top-3 right-3 w-9 h-9 rounded-full bg-slate-900/75 text-white flex items-center justify-center hover:bg-slate-900"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  {uploadProgress > 0 && uploadProgress < 100 && (
                    <div className="w-full h-1.5 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                      <div className="h-full bg-[#0284C7] transition-[width]" style={{ width: `${uploadProgress}%` }} />
                    </div>
                  )}

                  <div className="flex flex-wrap gap-3">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="flex-1 px-4 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      Replace Image
                    </button>
                    <button
                      type="button"
                      disabled={outcome.kind === 'checking'}
                      onClick={handleVerifyPhoto}
                      className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#0F2B5B] hover:bg-[#173a77] text-white text-sm font-semibold disabled:opacity-60"
                    >
                      <UserCheck className="w-4 h-4" />
                      {outcome.kind === 'checking' ? 'Checking Image…' : 'Identify Student'}
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full aspect-[4/3] rounded-xl border-2 border-dashed border-slate-300 dark:border-slate-700 hover:border-[#0284C7] dark:hover:border-sky-500 bg-slate-50 dark:bg-slate-950/60 flex flex-col items-center justify-center p-6 text-center transition-colors"
                >
                  <Upload className="w-9 h-9 text-[#0F2B5B] dark:text-sky-400 mb-3" />
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Choose a photograph from gallery
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-xs">
                    Large photos are automatically compressed before server-side face-presence and quality checks.
                  </p>
                </button>
              )}
            </div>
          )}

          {tab === 'enrollment' && (
            <form onSubmit={handleManualLookup} className="space-y-4">
              <div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Manual enrollment-number search
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Recommended alternative when biometric identification is disabled, uncertain, or awaiting provider configuration.
                </p>
              </div>

              <div>
                <label
                  htmlFor="enrollment-lookup-input"
                  className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  Enrollment number, roll no., name, dept, or semester
                </label>
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="enrollment-lookup-input"
                      type="text"
                      value={enrollmentQuery}
                      onChange={(e) => setEnrollmentQuery(e.target.value)}
                      placeholder="e.g. 260441050, 42, Manav Solanki, MCA, or 2"
                      className="w-full pl-10 pr-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:ring-2 focus:ring-[#0284C7]"
                    />
                  </div>
                  <button
                    type="submit"
                    className="px-5 py-2.5 rounded-lg bg-[#0F2B5B] hover:bg-[#173a77] text-white text-sm font-semibold whitespace-nowrap shrink-0 transition-colors"
                  >
                    Search
                  </button>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                {students.length} registered student record(s) indexed in current workspace.
              </div>
            </form>
          )}
        </section>

        {/* Right Outcome & Compliance Panel */}
        <section className="lg:col-span-5 space-y-5">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 mb-3">
              Identification result
            </h3>

            {outcome.kind === 'idle' && (
              <p className="text-sm text-slate-500 dark:text-slate-400">
                {scanState && scanMessage
                  ? `${SCAN_STATE_META[scanState].label}: ${scanMessage}`
                  : 'Submit a photograph or enrollment number to view verification output here. Every lookup is recorded in Search History.'}
              </p>
            )}

            {outcome.kind === 'checking' && (
              <div className="py-6 text-center space-y-2">
                <div className="w-8 h-8 rounded-full border-2 border-[#0F2B5B] border-t-transparent animate-spin mx-auto mb-3" />
                <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                  {scanState ? SCAN_STATE_META[scanState].label : 'Processing Image'}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {scanMessage || 'Validating face presence and image quality…'}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    cancelPendingRequest();
                    setScanState('CAMERA_READY');
                    setScanMessage('Scan cancelled. Ready to retry.');
                    setOutcome({ kind: 'idle' });
                  }}
                  className="mt-2 inline-flex items-center px-3 py-1.5 rounded-md border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  Cancel
                </button>
              </div>
            )}

            {outcome.kind === 'match' && (
              <div className="space-y-4">
                <div className="flex items-start gap-3">
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                  <div>
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Match found
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      Matched via{' '}
                      {outcome.method === 'enrollment'
                        ? 'exact enrollment ID'
                        : outcome.method === 'face_recognition'
                          ? outcome.matchedReferenceLabel
                            ? `${outcome.matchedReferenceLabel}${/reference$/i.test(outcome.matchedReferenceLabel) ? '' : ' reference'} (ResNet-34 128-d)`
                            : 'face embedding recognition (ResNet-34 128-d)'
                          : 'unique manual lookup'}
                    </p>
                    {outcome.method === 'face_recognition' &&
                      typeof outcome.euclideanDistance === 'number' &&
                      typeof outcome.cosineSimilarity === 'number' && (
                        <p className="text-xs font-mono text-emerald-700 dark:text-emerald-400 mt-1 tabular-nums">
                          {typeof outcome.normalizedDistance === 'number'
                            ? `NormDist ${outcome.normalizedDistance.toFixed(4)} · `
                            : ''}
                          Dist {outcome.euclideanDistance.toFixed(4)} · Cosine {outcome.cosineSimilarity.toFixed(4)}
                          {typeof outcome.confidenceScore === 'number'
                            ? ` · Score ${(outcome.confidenceScore * 100).toFixed(1)}%`
                            : ''}
                        </p>
                      )}
                    {outcome.method === 'face_recognition' &&
                      (outcome.usedLightingNormalization || outcome.usedMirrorProbe) && (
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          Enhanced match using{' '}
                          {[
                            outcome.usedLightingNormalization ? 'lighting normalization' : '',
                            outcome.usedMirrorProbe ? 'mirrored selfie probe' : '',
                          ]
                            .filter(Boolean)
                            .join(' + ')}
                          .
                        </p>
                      )}
                  </div>
                </div>
                <div className="rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-4 flex items-center gap-3.5">
                  <div className="w-14 h-14 rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-[#0F2B5B] text-white flex items-center justify-center shrink-0">
                    {outcome.student.profilePhotoUrl ? (
                      <img
                        src={outcome.student.profilePhotoUrl}
                        alt={outcome.student.fullName}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <span className="text-sm font-bold">{getStudentInitials(outcome.student.fullName)}</span>
                    )}
                  </div>
                  <div className="min-w-0">
                    <p className="text-base font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {outcome.student.fullName}
                    </p>
                    <p className="text-xs font-mono text-[#0F2B5B] dark:text-sky-400 mt-0.5 tabular-nums">
                      {outcome.student.enrollmentNumber}
                      {outcome.student.rollNumber ? ` · Roll ${outcome.student.rollNumber}` : ''}
                    </p>
                    <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                      {outcome.student.departmentName} · {outcome.student.course} · Semester {outcome.student.semester.replace(/^semester\s*/i, '')}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onSelectStudent(outcome.student)}
                  className="w-full py-2.5 px-4 rounded-lg bg-[#0F2B5B] hover:bg-[#173a77] text-white text-sm font-semibold transition-colors"
                >
                  Open Student Profile
                </button>
              </div>
            )}

            {outcome.kind === 'match_missing_db_record' && (
              <div className="space-y-3">
                <div className="flex items-start gap-3">
                  <ShieldAlert className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                  <div>
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Face template matched ({outcome.enrollmentNumber})
                    </p>
                    <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                      Matched enrolled template for <strong>{outcome.fullName}</strong>, but the student record is not loaded in this database view yet.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setEnrollmentQuery(outcome.enrollmentNumber);
                    setTab('enrollment');
                  }}
                  className="w-full py-2 px-4 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold"
                >
                  Search Enrollment ID {outcome.enrollmentNumber}
                </button>
              </div>
            )}

            {outcome.kind === 'low_confidence' && (
              <div className="space-y-3">
                <div className="flex items-start gap-2.5 text-amber-800 dark:text-amber-300">
                  <ShieldAlert className="w-5 h-5 shrink-0 mt-0.5" />
                  <div>
                    <p className="text-sm font-semibold">Low Confidence – Please Scan Again</p>
                    <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                      This scan landed in the borderline confidence zone and was not auto-matched to prevent false identification.
                    </p>
                  </div>
                </div>
                <div className="rounded-lg border border-amber-200 dark:border-amber-900/70 bg-amber-50 dark:bg-amber-950/30 p-3 text-xs text-amber-900 dark:text-amber-200 space-y-1">
                  <p className="font-semibold">Tips for a clearer scan:</p>
                  <p>• {outcome.guidance || 'Use even front lighting and tilt slightly to reduce harsh lens glare.'}</p>
                  <p>• Keep the student’s face centered, level, and clearly visible.</p>
                  <p>• Add a “With Glasses” and “Without Glasses” reference photo in Student Profile for faster future matches.</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {tab !== 'enrollment' && previewUrl && (
                    <button
                      type="button"
                      onClick={handleVerifyPhoto}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      Scan Again
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      cancelPendingRequest();
                      stopCamera();
                      setTab('enrollment');
                      setOutcome({ kind: 'idle' });
                      setScanState(null);
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0F2B5B] text-white text-xs font-semibold"
                  >
                    <Search className="w-3.5 h-3.5" />
                    Enrollment ID Lookup
                  </button>
                </div>
              </div>
            )}

            {outcome.kind === 'multiple' && (
              <div className="space-y-3">
                <div className="flex items-start gap-3">
                  <ShieldAlert className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                  <div>
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {outcome.faceScores ? 'Ambiguous face match' : 'Multiple possible matches'}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      Uncertain results are never auto-confirmed. Review and select the exact student record.
                    </p>
                  </div>
                </div>
                <ul className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
                  {outcome.candidates.map((student) => {
                    const score = outcome.faceScores?.find((c) => c.enrollmentNumber === student.enrollmentNumber);
                    return (
                      <li key={student.enrollmentNumber} className="p-3 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-9 h-9 rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 bg-[#0F2B5B] text-white flex items-center justify-center shrink-0">
                            {student.profilePhotoUrl ? (
                              <img
                                src={student.profilePhotoUrl}
                                alt={student.fullName}
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <span className="text-xs font-bold">{getStudentInitials(student.fullName)}</span>
                            )}
                          </div>
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                              {student.fullName}
                            </p>
                            <p className="text-xs text-slate-500 dark:text-slate-400 font-mono truncate">
                              {student.enrollmentNumber}
                              {student.rollNumber ? ` · Roll ${student.rollNumber}` : ''}
                              {score
                                ? ` · norm ${(score.normalizedDistance ?? score.euclideanDistance).toFixed(3)}`
                                : ` · ${student.departmentName}`}
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => onSelectStudent(student)}
                          className="px-3 py-1.5 rounded-md border border-slate-300 dark:border-slate-700 text-xs font-semibold text-[#0F2B5B] dark:text-sky-400 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                        >
                          Review
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}

            {outcome.kind === 'no_match' && (
              <div className="space-y-2.5">
                <div className="flex items-center gap-2 text-slate-900 dark:text-slate-100">
                  <AlertCircle className="w-5 h-5 text-slate-500 shrink-0" />
                  <p className="text-sm font-semibold">Student Not Found</p>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {outcome.enrolledTemplateCount === 0
                    ? 'No consented student face templates are enrolled yet. Enroll a student face template from Student Profile or Settings → Provider Diagnostics.'
                    : outcome.enrolledReferenceCount
                      ? `No enrolled student matched “${outcome.query}”. Checked against ${outcome.enrolledReferenceCount} reference photo(s) across ${outcome.enrolledTemplateCount ?? 'registered'} enrolled student(s).`
                      : `No enrolled student matched “${outcome.query}”. Checked against ${outcome.enrolledTemplateCount ?? 'registered'} consented template(s).`}
                </p>
                {outcome.enrolledTemplateCount === 0 && (
                  <button
                    type="button"
                    onClick={onOpenSettings}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold"
                  >
                    Open Provider Diagnostics
                  </button>
                )}
              </div>
            )}

            {outcome.kind === 'no_face' && (
              <div className="space-y-2">
                <div className="flex items-center gap-2 text-red-700 dark:text-red-400">
                  <AlertCircle className="w-5 h-5 shrink-0" />
                  <p className="text-sm font-semibold">
                    {outcome.quality.faceCount > 1 ? 'Multiple faces detected' : 'No face detected'}
                  </p>
                </div>
                <p className="text-sm text-slate-700 dark:text-slate-300">
                  {outcome.quality.faceCount > 1
                    ? 'Please frame only one student face at a time.'
                    : 'Please upload a clear photograph containing a visible face.'}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {outcome.quality.guidance}
                </p>
              </div>
            )}

            {outcome.kind === 'face_ready_provider_missing' && (
              <div className="space-y-3">
                <div className="flex items-start gap-2.5 text-sky-800 dark:text-sky-300">
                  <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5" />
                  <div>
                    <p className="text-sm font-semibold">
                      Face pre-check passed ({outcome.quality.faceCount} face{outcome.quality.faceCount === 1 ? '' : 's'} detected)
                    </p>
                    <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                      Lighting: {outcome.quality.lightingQuality} · Sharpness: {outcome.quality.sharpnessQuality}
                    </p>
                  </div>
                </div>
                <div className="rounded-lg border border-amber-200 dark:border-amber-900/70 bg-amber-50 dark:bg-amber-950/30 p-3.5 text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
                  <strong>PROVIDER_NOT_CONFIGURED:</strong> {outcome.quality.providerNote}
                </div>
                <button
                  type="button"
                  onClick={() => setTab('enrollment')}
                  className="w-full py-2 px-4 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  Use Manual Enrollment Lookup
                </button>
              </div>
            )}

            {outcome.kind === 'error' && (
              <div className="space-y-3">
                <div className="flex items-center gap-2 text-red-700 dark:text-red-400">
                  <AlertCircle className="w-5 h-5 shrink-0" />
                  <p className="text-sm font-semibold">
                    {outcome.category || (scanState ? SCAN_STATE_META[scanState].label : 'Scan Failed')}
                  </p>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400">{outcome.message}</p>
                <div className="flex flex-wrap gap-2">
                  {tab !== 'enrollment' && previewUrl && previewQuality?.acceptableForServerCheck !== false && (
                    <button
                      type="button"
                      onClick={handleVerifyPhoto}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      Retry
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      cancelPendingRequest();
                      stopCamera();
                      setTab('enrollment');
                      setOutcome({ kind: 'idle' });
                      setScanState(null);
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0F2B5B] text-white text-xs font-semibold"
                  >
                    <Search className="w-3.5 h-3.5" />
                    Enrollment Lookup
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Honest Biometric Provider Notice */}
          <div className="bg-slate-100/80 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
            <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100 mb-1.5">
              Biometric verification backend status
            </h4>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              {providerInfo?.note ||
                'Built-in ResNet-34 128-d face recognition runs on the server with multi-reference support, L2 normalization, and glasses-safe lighting checks.'}
            </p>
          </div>
        </section>
      </div>
    </div>
  );
}
