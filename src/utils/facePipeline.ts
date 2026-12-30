export type ScanState =
  | 'INITIALIZING_CAMERA'
  | 'CAMERA_READY'
  | 'SEARCHING_FACE'
  | 'FACE_DETECTED'
  | 'PROCESSING_IMAGE'
  | 'MATCHING_STUDENT'
  | 'STUDENT_FOUND'
  | 'NO_MATCH_FOUND'
  | 'MULTIPLE_POSSIBLE_MATCHES'
  | 'INVALID_IMAGE'
  | 'NETWORK_ERROR'
  | 'SCAN_FAILED';

export interface ScanStateMeta {
  label: string;
  message: string;
}

export const SCAN_STATE_META: Record<ScanState, ScanStateMeta> = {
  INITIALIZING_CAMERA: {
    label: 'Initializing Camera',
    message: 'Starting camera preview…',
  },
  CAMERA_READY: {
    label: 'Camera Ready',
    message: 'Position the student face inside the frame.',
  },
  SEARCHING_FACE: {
    label: 'Searching Face',
    message: 'Move closer to the camera and look straight ahead.',
  },
  FACE_DETECTED: {
    label: 'Face Detected',
    message: 'Hold still for a moment.',
  },
  PROCESSING_IMAGE: {
    label: 'Processing Image',
    message: 'Checking lighting, sharpness, and face visibility…',
  },
  MATCHING_STUDENT: {
    label: 'Matching Student',
    message: 'Checking authorized recognition backend…',
  },
  STUDENT_FOUND: {
    label: 'Student Found',
    message: 'Verified matching student record retrieved.',
  },
  NO_MATCH_FOUND: {
    label: 'No Match Found',
    message: 'No authorized student matched this query.',
  },
  MULTIPLE_POSSIBLE_MATCHES: {
    label: 'Multiple Possible Matches',
    message: 'Review candidate records manually before confirming.',
  },
  INVALID_IMAGE: {
    label: 'Invalid Image',
    message: 'Please capture or upload a clear, well-lit face photo.',
  },
  NETWORK_ERROR: {
    label: 'Network Error',
    message: 'Request timed out or lost connection. Check your network and retry.',
  },
  SCAN_FAILED: {
    label: 'Scan Failed',
    message: 'Unable to complete the scan. Retry or use enrollment-number lookup.',
  },
};

export const DEFAULT_MATCH_THRESHOLD = 0.72;
export const DEFAULT_AMBIGUITY_MARGIN = 0.05;

export const MAX_REFERENCE_PHOTOS = 5;
export const RESNET34_MODEL_ID = 'vladmandic/face-api:faceRecognitionNet';
export const RESNET34_EMBEDDING_VERSION = 'resnet34-128d-v1';
export const RESNET34_EMBEDDING_DIMENSIONS = 128;

// Empirically calibrated dual-gate thresholds on unit L2-normalized ResNet-34 128-d descriptors:
// Same person (normal / lighting / flip / crop): cos 0.989-1.000, normDist 0.00-0.15, rawDist 0.00-0.21
// Same person (glasses / glare / dark+glasses): cos 0.947-0.961, normDist 0.28-0.33, rawDist 0.37-0.44
// Different student (closest observed imposter): cos 0.872-0.880, normDist 0.49-0.51, rawDist 0.65-0.67
export const RESNET34_EUCLIDEAN_THRESHOLD = 0.56;
export const RESNET34_NORMALIZED_EUCLIDEAN_THRESHOLD = 0.415;
export const RESNET34_COSINE_THRESHOLD = 0.914;
export const RESNET34_LOW_CONF_EUCLIDEAN_THRESHOLD = 0.63;
export const RESNET34_LOW_CONF_NORMALIZED_THRESHOLD = 0.479;
export const RESNET34_LOW_CONF_COSINE_THRESHOLD = 0.885;
export const RESNET34_EUCLIDEAN_MARGIN = 0.055;
export const RESNET34_NORMALIZED_MARGIN = 0.045;
export const RESNET34_COSINE_MARGIN = 0.025;

export const CLIENT_STAGE_TIMEOUTS_MS = {
  preprocess: 6_000,
  faceCheck: 15_000,
  identify: 28_000,
  enroll: 25_000,
  diagnostics: 20_000,
} as const;

export interface FaceTemplateCandidate {
  enrollmentNumber: string;
  embedding: number[];
  biometricConsent: boolean;
  faceTemplateStatus: 'Not Enrolled' | 'Pending Provider' | 'Enrolled' | 'Revoked';
  modelId?: string;
  embeddingVersion?: string;
}

export interface RankedMatchCandidate {
  enrollmentNumber: string;
  similarity: number;
  euclideanDistance?: number;
  normalizedDistance?: number;
  referenceLabel?: string;
}

export type EmbeddingMatchResult =
  | {
      status: 'MATCH_FOUND';
      matchedEnrollmentNumber: string;
      confidenceScore: number;
      candidates: RankedMatchCandidate[];
    }
  | {
      status: 'LOW_CONFIDENCE';
      candidates: RankedMatchCandidate[];
    }
  | {
      status: 'MULTIPLE_POSSIBLE_MATCHES';
      candidates: RankedMatchCandidate[];
    }
  | {
      status: 'NO_MATCH_FOUND';
      candidates: RankedMatchCandidate[];
    };

export function validateEmbeddingVector(
  vector: readonly unknown[],
  expectedDimensions?: number
): { valid: true; values: number[]; norm: number } | { valid: false; error: string } {
  if (!Array.isArray(vector) || vector.length === 0) {
    return { valid: false, error: 'Embedding vector must be a non-empty array.' };
  }
  if (typeof expectedDimensions === 'number' && vector.length !== expectedDimensions) {
    return {
      valid: false,
      error: `Expected ${expectedDimensions} dimensions, got ${vector.length}.`,
    };
  }
  let sumSq = 0;
  const values: number[] = [];
  for (let i = 0; i < vector.length; i += 1) {
    const v = vector[i];
    if (typeof v !== 'number' || !Number.isFinite(v)) {
      return { valid: false, error: `Invalid non-finite embedding value at index ${i}.` };
    }
    values.push(v);
    sumSq += v * v;
  }
  const norm = Math.sqrt(sumSq);
  if (!Number.isFinite(norm) || norm <= 1e-6) {
    return { valid: false, error: 'Embedding vector has zero norm.' };
  }
  return { valid: true, values, norm };
}

export function euclideanDistance(a: readonly number[], b: readonly number[]): number {
  if (a.length === 0 || b.length === 0 || a.length !== b.length) return Number.POSITIVE_INFINITY;
  let sumSq = 0;
  for (let i = 0; i < a.length; i += 1) {
    const av = a[i];
    const bv = b[i];
    if (!Number.isFinite(av) || !Number.isFinite(bv)) return Number.POSITIVE_INFINITY;
    const diff = av - bv;
    sumSq += diff * diff;
  }
  return Math.sqrt(sumSq);
}

export function l2Normalize(vector: readonly number[]): number[] {
  if (vector.length === 0) return [];
  let sumSq = 0;
  for (let i = 0; i < vector.length; i += 1) {
    const v = vector[i];
    if (!Number.isFinite(v)) return [];
    sumSq += v * v;
  }
  const norm = Math.sqrt(sumSq);
  if (norm === 0) return [];
  return vector.map((v) => v / norm);
}

export function cosineSimilarity(a: readonly number[], b: readonly number[]): number {
  if (a.length === 0 || b.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let magA = 0;
  let magB = 0;
  for (let i = 0; i < a.length; i += 1) {
    const av = a[i];
    const bv = b[i];
    if (!Number.isFinite(av) || !Number.isFinite(bv)) return 0;
    dot += av * bv;
    magA += av * av;
    magB += bv * bv;
  }
  if (magA === 0 || magB === 0) return 0;
  return dot / (Math.sqrt(magA) * Math.sqrt(magB));
}

export function matchFaceEmbedding(
  queryEmbedding: readonly number[],
  templates: readonly FaceTemplateCandidate[],
  threshold: number = DEFAULT_MATCH_THRESHOLD,
  ambiguityMargin: number = DEFAULT_AMBIGUITY_MARGIN
): EmbeddingMatchResult {
  const normalizedQuery = l2Normalize(queryEmbedding);
  if (normalizedQuery.length === 0) {
    return { status: 'NO_MATCH_FOUND', candidates: [] };
  }

  const scored: RankedMatchCandidate[] = [];
  for (const tpl of templates) {
    if (!tpl.biometricConsent || tpl.faceTemplateStatus !== 'Enrolled') continue;
    const normalizedTpl = l2Normalize(tpl.embedding);
    if (normalizedTpl.length !== normalizedQuery.length) continue;
    const similarity = cosineSimilarity(normalizedQuery, normalizedTpl);
    if (similarity >= threshold) {
      scored.push({
        enrollmentNumber: tpl.enrollmentNumber,
        similarity: Number(similarity.toFixed(4)),
      });
    }
  }

  scored.sort((a, b) => b.similarity - a.similarity);

  if (scored.length === 0) {
    return { status: 'NO_MATCH_FOUND', candidates: [] };
  }

  if (scored.length > 1 && scored[0].similarity - scored[1].similarity < ambiguityMargin) {
    return {
      status: 'MULTIPLE_POSSIBLE_MATCHES',
      candidates: scored.slice(0, 5),
    };
  }

  return {
    status: 'MATCH_FOUND',
    matchedEnrollmentNumber: scored[0].enrollmentNumber,
    confidenceScore: scored[0].similarity,
    candidates: scored.slice(0, 3),
  };
}

export function matchFaceEmbeddingResNet34(
  queryEmbedding: readonly number[],
  templates: readonly FaceTemplateCandidate[],
  euclideanThreshold: number = RESNET34_EUCLIDEAN_THRESHOLD,
  cosineThreshold: number = RESNET34_COSINE_THRESHOLD
): EmbeddingMatchResult {
  const check = validateEmbeddingVector(queryEmbedding, RESNET34_EMBEDDING_DIMENSIONS);
  if (!check.valid) {
    return { status: 'NO_MATCH_FOUND', candidates: [] };
  }
  const normalizedQuery = l2Normalize(check.values);

  // Aggregate best score per UNIQUE student enrollmentNumber so multiple reference photos
  // of the same student help matching and never collide as ambiguous matches against each other.
  const bestByStudent = new Map<string, RankedMatchCandidate>();
  const borderlineByStudent = new Map<string, RankedMatchCandidate>();

  for (const tpl of templates) {
    if (!tpl.biometricConsent || tpl.faceTemplateStatus !== 'Enrolled') continue;
    if (tpl.modelId && tpl.modelId !== RESNET34_MODEL_ID) continue;
    if (tpl.embeddingVersion && tpl.embeddingVersion !== RESNET34_EMBEDDING_VERSION) continue;
    const tplCheck = validateEmbeddingVector(tpl.embedding, RESNET34_EMBEDDING_DIMENSIONS);
    if (!tplCheck.valid) continue;

    const normalizedTpl = l2Normalize(tplCheck.values);
    const rawDist = euclideanDistance(check.values, tplCheck.values);
    const normDist = euclideanDistance(normalizedQuery, normalizedTpl);
    const cos = cosineSimilarity(normalizedQuery, normalizedTpl);

    const candidate: RankedMatchCandidate = {
      enrollmentNumber: tpl.enrollmentNumber,
      similarity: Number(cos.toFixed(4)),
      euclideanDistance: Number(rawDist.toFixed(4)),
      normalizedDistance: Number(normDist.toFixed(4)),
    };

    if (
      rawDist <= euclideanThreshold &&
      normDist <= RESNET34_NORMALIZED_EUCLIDEAN_THRESHOLD &&
      cos >= cosineThreshold
    ) {
      const prev = bestByStudent.get(tpl.enrollmentNumber);
      if (!prev || normDist < (prev.normalizedDistance ?? 99)) {
        bestByStudent.set(tpl.enrollmentNumber, candidate);
      }
    } else if (
      rawDist <= RESNET34_LOW_CONF_EUCLIDEAN_THRESHOLD &&
      normDist <= RESNET34_LOW_CONF_NORMALIZED_THRESHOLD &&
      cos >= RESNET34_LOW_CONF_COSINE_THRESHOLD
    ) {
      const prev = borderlineByStudent.get(tpl.enrollmentNumber);
      if (!prev || normDist < (prev.normalizedDistance ?? 99)) {
        borderlineByStudent.set(tpl.enrollmentNumber, candidate);
      }
    }
  }

  const scored = Array.from(bestByStudent.values()).sort(
    (a, b) => (a.normalizedDistance ?? 99) - (b.normalizedDistance ?? 99)
  );

  if (scored.length === 0) {
    const borderline = Array.from(borderlineByStudent.values()).sort(
      (a, b) => (a.normalizedDistance ?? 99) - (b.normalizedDistance ?? 99)
    );
    if (borderline.length > 0) {
      return {
        status: 'LOW_CONFIDENCE',
        candidates: borderline.slice(0, 3),
      };
    }
    return { status: 'NO_MATCH_FOUND', candidates: [] };
  }

  if (scored.length > 1) {
    const distMargin = (scored[1].normalizedDistance ?? 99) - (scored[0].normalizedDistance ?? 0);
    const cosMargin = scored[0].similarity - scored[1].similarity;
    if (distMargin < RESNET34_NORMALIZED_MARGIN || cosMargin < RESNET34_COSINE_MARGIN) {
      return {
        status: 'MULTIPLE_POSSIBLE_MATCHES',
        candidates: scored.slice(0, 5),
      };
    }
  }

  const bestNormDist = scored[0].normalizedDistance ?? RESNET34_NORMALIZED_EUCLIDEAN_THRESHOLD;
  const confidence = Math.max(
    0,
    Math.min(1, 1 - bestNormDist / (RESNET34_NORMALIZED_EUCLIDEAN_THRESHOLD * 1.5))
  );
  return {
    status: 'MATCH_FOUND',
    matchedEnrollmentNumber: scored[0].enrollmentNumber,
    confidenceScore: Number(confidence.toFixed(4)),
    candidates: scored.slice(0, 3),
  };
}

export interface LocalImageQualityReport {
  brightness: number;
  sharpness: number;
  lightingQuality: 'good' | 'fair' | 'poor';
  sharpnessQuality: 'good' | 'fair' | 'poor';
  acceptableForServerCheck: boolean;
  issues: string[];
  guidance: string;
}

/**
 * Fast pixel-level pre-check (luminance + Laplacian edge variance proxy).
 * Used strictly to reject unusable frames (pitch black, overexposed, severely blurry)
 * before making a network round-trip. Never performs identity recognition.
 */
export function analyzeImageQualityMetrics(
  pixelsRgba: Uint8ClampedArray | number[],
  width: number,
  height: number
): LocalImageQualityReport {
  if (width < 64 || height < 64 || pixelsRgba.length < width * height * 4) {
    return {
      brightness: 0,
      sharpness: 0,
      lightingQuality: 'poor',
      sharpnessQuality: 'poor',
      acceptableForServerCheck: false,
      issues: ['Resolution too low'],
      guidance: 'Move closer to the camera.',
    };
  }

  const totalPixels = width * height;
  const gray = new Float32Array(totalPixels);
  let sumLum = 0;

  for (let i = 0; i < totalPixels; i += 1) {
    const idx = i * 4;
    const lum = 0.299 * pixelsRgba[idx] + 0.587 * pixelsRgba[idx + 1] + 0.114 * pixelsRgba[idx + 2];
    gray[i] = lum;
    sumLum += lum;
  }

  const brightness = sumLum / totalPixels;

  // Approximate sharpness using 4-neighbor Laplacian variance on sampled interior grid
  const step = Math.max(1, Math.floor(Math.min(width, height) / 96));
  let sumLap = 0;
  let sumLapSq = 0;
  let count = 0;

  for (let y = step; y < height - step; y += step) {
    for (let x = step; x < width - step; x += step) {
      const center = gray[y * width + x];
      const lap =
        gray[(y - step) * width + x] +
        gray[(y + step) * width + x] +
        gray[y * width + (x - step)] +
        gray[y * width + (x + step)] -
        4 * center;
      sumLap += lap;
      sumLapSq += lap * lap;
      count += 1;
    }
  }

  const meanLap = count > 0 ? sumLap / count : 0;
  const sharpness = count > 0 ? Math.max(0, sumLapSq / count - meanLap * meanLap) : 0;

  const lightingQuality: 'good' | 'fair' | 'poor' =
    brightness < 38 || brightness > 235
      ? 'poor'
      : brightness < 60 || brightness > 215
        ? 'fair'
        : 'good';

  const sharpnessQuality: 'good' | 'fair' | 'poor' =
    sharpness < 18 ? 'poor' : sharpness < 60 ? 'fair' : 'good';

  const issues: string[] = [];
  if (lightingQuality === 'poor') {
    issues.push(brightness < 38 ? 'Image is too dark' : 'Image is overexposed');
  }
  if (sharpnessQuality === 'poor') {
    issues.push('Image is blurry or lacks detail');
  }

  const acceptableForServerCheck = brightness >= 24 && brightness <= 246 && sharpness >= 12;

  let guidance = 'Hold still for a moment.';
  if (lightingQuality === 'poor') {
    guidance = 'Improve lighting.';
  } else if (sharpnessQuality === 'poor') {
    guidance = 'Hold still for a moment.';
  }

  return {
    brightness: Number(brightness.toFixed(1)),
    sharpness: Number(sharpness.toFixed(1)),
    lightingQuality,
    sharpnessQuality,
    acceptableForServerCheck,
    issues,
    guidance,
  };
}

export function resolveFaceQualityGuidance(input: {
  faceCount: number;
  faceSizeOk?: boolean;
  orientationOk?: boolean;
  obstructed?: boolean;
  lightingQuality: 'good' | 'fair' | 'poor';
  sharpnessQuality: 'good' | 'fair' | 'poor';
  fallback?: string;
}): string {
  if (input.faceCount === 0) return 'Move closer to the camera.';
  if (input.faceCount > 1) return 'Ensure only one student face is in the frame.';
  if (input.obstructed) return 'Remove obstructions.';
  if (input.faceSizeOk === false) return 'Move closer to the camera.';
  if (input.orientationOk === false) return 'Keep your face straight.';
  if (input.lightingQuality === 'poor') return 'Improve lighting.';
  if (input.sharpnessQuality === 'poor') return 'Hold still for a moment.';
  return input.fallback?.trim() || 'Hold still for a moment.';
}

export interface ScanTimings {
  cameraInitMs?: number;
  preprocessMs?: number;
  faceCheckMs?: number;
  embeddingMs?: number;
  backendMs?: number;
  dbLookupMs?: number;
  totalMs?: number;
}
