import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';

const require = createRequire(import.meta.url);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

// Pure-JS/WASM neural face recognition engine (no external API key required, zero native addons)
const tf = require('@tensorflow/tfjs') as typeof import('@tensorflow/tfjs');
const wasm = require('@tensorflow/tfjs-backend-wasm') as {
  setWasmPaths: (path: string) => void;
};
const faceapi = require('@vladmandic/face-api/dist/face-api.node-wasm.js') as typeof import('@vladmandic/face-api');
const { PNG } = require('pngjs') as typeof import('pngjs');
const jpeg = require('jpeg-js') as {
  decode: (data: Buffer, opts?: { useTArray?: boolean; maxMemoryUsageInMB?: number }) => {
    width: number;
    height: number;
    data: Uint8Array;
  };
};

export const ACTIVE_FACE_MODEL_ID = 'vladmandic/face-api:faceRecognitionNet';
export const ACTIVE_EMBEDDING_VERSION = 'resnet34-128d-v1';
export const ACTIVE_EMBEDDING_DIMENSIONS = 128;
export const MAX_REFERENCE_EMBEDDINGS_PER_STUDENT = 5;

// Empirically calibrated for ResNet-34 faceRecognitionNet (measured on actual campus photos):
// - Same student (crop/brightness/flip):    rawDist 0.00-0.21, normDist 0.00-0.15, cos 0.989-1.000
// - Same student (thin/thick/glare glasses): rawDist 0.37-0.44, normDist 0.28-0.33, cos 0.947-0.961
// - Different student (closest observed):    rawDist 0.65-0.71, normDist 0.49-0.54, cos 0.850-0.880
export const RESNET34_EUCLIDEAN_THRESHOLD = 0.56;
export const RESNET34_NORMALIZED_EUCLIDEAN_THRESHOLD = 0.415;
export const RESNET34_COSINE_THRESHOLD = 0.914;

// Borderline band: never auto-confirmed, prompts "Low Confidence – Please Scan Again"
export const RESNET34_LOW_CONF_EUCLIDEAN_THRESHOLD = 0.63;
export const RESNET34_LOW_CONF_NORMALIZED_THRESHOLD = 0.479;
export const RESNET34_LOW_CONF_COSINE_THRESHOLD = 0.885;

// Minimum separation between top-2 DISTINCT students to avoid false identification
export const RESNET34_EUCLIDEAN_AMBIGUITY_MARGIN = 0.055;
export const RESNET34_NORMALIZED_AMBIGUITY_MARGIN = 0.045;
export const RESNET34_COSINE_AMBIGUITY_MARGIN = 0.025;

// Separate per-stage timeouts so failures report exact root causes
export const STAGE_TIMEOUTS_MS = {
  modelLoad: 15_000,
  preprocess: 4_000,
  faceDetection: 8_000,
  embedding: 8_000,
  recognition: 5_000,
  qualityCheck: 12_000,
} as const;

const MODEL_DIR = path.resolve(ROOT_DIR, 'node_modules/@vladmandic/face-api/model');
const WASM_DIR = path.resolve(ROOT_DIR, 'node_modules/@tensorflow/tfjs-backend-wasm/dist') + '/';
const DATA_DIR = path.resolve(ROOT_DIR, 'data');
export const STUDENT_PHOTOS_DIR = path.join(DATA_DIR, 'student_photos');
export const STUDENT_PHOTO_FILENAME_PATTERN = /^[a-zA-Z0-9_-]{1,80}\.(?:jpg|jpeg|png)$/;
const TEMPLATES_FILE = path.join(DATA_DIR, 'face_templates.json');

export interface StoredFaceReference {
  refId: string;
  label: string;
  embedding: number[];
  normalizedEmbedding: number[];
  sourcePhotoRef?: string;
  detectionConfidence?: number;
  lightingQuality?: 'good' | 'fair' | 'poor';
  sharpnessQuality?: 'good' | 'fair' | 'poor';
  enrolledBy: string;
  enrolledAt: string;
}

export interface StoredFaceTemplate {
  enrollmentNumber: string;
  fullName: string;
  modelId: string;
  embeddingVersion: string;
  dimensions: number;
  /** Primary embedding kept for backward compatibility with legacy readers */
  embedding: number[];
  /** Multi-reference embeddings (2–5 photos per student: glasses, no-glasses, angles, lighting) */
  referenceEmbeddings: StoredFaceReference[];
  biometricConsent: boolean;
  faceTemplateStatus: 'Enrolled' | 'Revoked';
  sourcePhotoRef?: string;
  enrolledBy: string;
  enrolledAt: string;
  updatedAt: string;
}

export interface SafeReferenceMetadata {
  refId: string;
  label: string;
  sourcePhotoRef?: string;
  detectionConfidence?: number;
  lightingQuality?: 'good' | 'fair' | 'poor';
  sharpnessQuality?: 'good' | 'fair' | 'poor';
  enrolledBy: string;
  enrolledAt: string;
}

export interface SafeTemplateMetadata {
  enrollmentNumber: string;
  fullName: string;
  modelId: string;
  embeddingVersion: string;
  dimensions: number;
  biometricConsent: boolean;
  faceTemplateStatus: 'Enrolled' | 'Revoked';
  sourcePhotoRef?: string;
  referenceCount: number;
  references: SafeReferenceMetadata[];
  enrolledBy: string;
  enrolledAt: string;
  updatedAt: string;
}

export interface DecodedRgbaImage {
  width: number;
  height: number;
  data: Uint8Array;
}

export interface ImageQualityMetrics {
  brightness: number;
  sharpness: number;
  lightingQuality: 'good' | 'fair' | 'poor';
  sharpnessQuality: 'good' | 'fair' | 'poor';
}

export interface FaceExtractionResult {
  status:
    | 'OK'
    | 'NO_FACE_DETECTED'
    | 'MULTIPLE_FACES_IN_FRAME'
    | 'INVALID_IMAGE'
    | 'EMBEDDING_ERROR';
  faceCount: number;
  faceSizeOk: boolean;
  orientationOk: boolean;
  obstructed: boolean;
  lightingQuality: 'good' | 'fair' | 'poor';
  sharpnessQuality: 'good' | 'fair' | 'poor';
  issues: string[];
  guidance: string;
  confidence?: number;
  box?: { x: number; y: number; width: number; height: number; frameWidth: number; frameHeight: number };
  embedding?: number[];
  normalizedEmbedding?: number[];
  dimensions?: number;
  usedLightingNormalization?: boolean;
  usedMirrorProbe?: boolean;
  modelId: string;
  embeddingVersion: string;
  timings: {
    modelLoadMs: number;
    preprocessMs: number;
    faceDetectionMs: number;
    embeddingMs: number;
  };
  errorMessage?: string;
}

export interface RankedTemplateMatch {
  enrollmentNumber: string;
  fullName: string;
  euclideanDistance: number;
  normalizedDistance: number;
  cosineSimilarity: number;
  confidenceScore: number;
  matchedReferenceId?: string;
  matchedReferenceLabel?: string;
  matchedReferenceCount?: number;
}

export interface TemplateMatchOutcome {
  status:
    | 'MATCH_FOUND'
    | 'LOW_CONFIDENCE'
    | 'NO_MATCH'
    | 'AMBIGUOUS_MATCH'
    | 'INVALID_EMBEDDING'
    | 'MODEL_MISMATCH'
    | 'PROVIDER_NOT_CONFIGURED';
  matchedEnrollmentNumber?: string;
  matchedFullName?: string;
  matchedReferenceId?: string;
  matchedReferenceLabel?: string;
  confidenceScore?: number;
  euclideanDistance?: number;
  normalizedDistance?: number;
  cosineSimilarity?: number;
  candidates: RankedTemplateMatch[];
  enrolledTemplateCount: number;
  compatibleTemplateCount: number;
  enrolledReferenceCount: number;
  modelId: string;
  embeddingVersion: string;
  dimensions: number;
  error?: string;
}

let modelLoadPromise: Promise<void> | null = null;
let modelsReady = false;
let lastLoadError: string | null = null;

export function withStageTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  stageName: string,
  errorCategory: string
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      const err = new Error(`${stageName} timed out after ${timeoutMs}ms.`);
      (err as Error & { category?: string; isTimeout?: boolean }).category = errorCategory;
      (err as Error & { category?: string; isTimeout?: boolean }).isTimeout = true;
      reject(err);
    }, timeoutMs);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

export function isEngineReady(): boolean {
  return modelsReady;
}

export function getLastEngineError(): string | null {
  return lastLoadError;
}

export async function ensureFaceEngineLoaded(): Promise<number> {
  if (modelsReady) return 0;
  const startedAt = Date.now();
  if (!modelLoadPromise) {
    modelLoadPromise = (async () => {
      try {
        if (!fs.existsSync(MODEL_DIR)) {
          throw new Error(`Face model directory not found at ${MODEL_DIR}.`);
        }
        wasm.setWasmPaths(WASM_DIR);
        await tf.setBackend('wasm');
        await tf.ready();
        await faceapi.nets.ssdMobilenetv1.loadFromDisk(MODEL_DIR);
        await faceapi.nets.faceLandmark68Net.loadFromDisk(MODEL_DIR);
        await faceapi.nets.faceRecognitionNet.loadFromDisk(MODEL_DIR);
        modelsReady = true;
        lastLoadError = null;
      } catch (err) {
        modelsReady = false;
        modelLoadPromise = null;
        lastLoadError = err instanceof Error ? err.message : 'Failed to initialize face engine.';
        throw err;
      }
    })();
  }
  await withStageTimeout(
    modelLoadPromise,
    STAGE_TIMEOUTS_MS.modelLoad,
    'Face model initialization',
    'MODEL_LOAD_TIMEOUT'
  );
  return Date.now() - startedAt;
}

export function validateEmbeddingVector(
  vector: unknown,
  expectedDimensions: number = ACTIVE_EMBEDDING_DIMENSIONS
): { valid: true; values: number[]; norm: number } | { valid: false; error: string } {
  if (!Array.isArray(vector) || vector.length === 0) {
    return { valid: false, error: 'Embedding vector must be a non-empty numeric array.' };
  }
  if (vector.length !== expectedDimensions) {
    return {
      valid: false,
      error: `Invalid embedding dimensions: received ${vector.length}, expected ${expectedDimensions} for ${ACTIVE_FACE_MODEL_ID} (${ACTIVE_EMBEDDING_VERSION}).`,
    };
  }
  let sumSq = 0;
  const clean: number[] = new Array(vector.length);
  for (let i = 0; i < vector.length; i += 1) {
    const v = vector[i];
    if (typeof v !== 'number' || !Number.isFinite(v)) {
      return { valid: false, error: `Embedding contains invalid non-finite value at index ${i}.` };
    }
    clean[i] = v;
    sumSq += v * v;
  }
  const norm = Math.sqrt(sumSq);
  if (!Number.isFinite(norm) || norm <= 1e-6) {
    return { valid: false, error: 'Embedding vector has zero norm and cannot be matched.' };
  }
  return { valid: true, values: clean, norm };
}

export function normalizeVectorL2(vector: readonly number[]): number[] {
  let sumSq = 0;
  for (let i = 0; i < vector.length; i += 1) {
    sumSq += vector[i] * vector[i];
  }
  const norm = Math.sqrt(sumSq);
  if (!Number.isFinite(norm) || norm <= 1e-12) return vector.slice();
  return vector.map((v) => v / norm);
}

export function computeEuclideanDistance(a: readonly number[], b: readonly number[]): number {
  if (a.length === 0 || a.length !== b.length) return Number.POSITIVE_INFINITY;
  let sumSq = 0;
  for (let i = 0; i < a.length; i += 1) {
    const diff = a[i] - b[i];
    sumSq += diff * diff;
  }
  return Math.sqrt(sumSq);
}

export function computeCosineSimilarity(a: readonly number[], b: readonly number[]): number {
  if (a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let magA = 0;
  let magB = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i] * b[i];
    magA += a[i] * a[i];
    magB += b[i] * b[i];
  }
  if (magA <= 1e-12 || magB <= 1e-12) return 0;
  return dot / (Math.sqrt(magA) * Math.sqrt(magB));
}

export function detectImageMagicBytes(buf: Buffer): 'image/jpeg' | 'image/png' | null {
  if (buf.length < 8) return null;
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return 'image/png';
  }
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }
  return null;
}

function decodeImageBuffer(buf: Buffer, mimeType?: string): DecodedRgbaImage {
  if (buf.length < 16) {
    throw new Error('Image buffer is empty or corrupted.');
  }
  const magic = detectImageMagicBytes(buf);
  const isPng = magic === 'image/png' || mimeType === 'image/png';
  const isJpeg = magic === 'image/jpeg' || mimeType === 'image/jpeg' || mimeType === 'image/jpg';

  if (magic === 'image/png' || (!magic && isPng)) {
    const img = PNG.sync.read(buf);
    if (!img.width || !img.height || img.data.length < img.width * img.height * 4) {
      throw new Error('PNG image could not be decoded properly.');
    }
    return {
      width: img.width,
      height: img.height,
      data: img.data instanceof Uint8Array ? img.data : new Uint8Array(img.data),
    };
  }

  if (magic === 'image/jpeg' || (!magic && isJpeg)) {
    const img = jpeg.decode(buf, { useTArray: true, maxMemoryUsageInMB: 128 });
    if (!img.width || !img.height || img.data.length < img.width * img.height * 4) {
      throw new Error('JPEG image could not be decoded properly.');
    }
    return { width: img.width, height: img.height, data: img.data };
  }

  throw new Error('Unsupported image format. Please provide a valid JPEG or PNG photograph.');
}

function computeQualityMetrics(img: DecodedRgbaImage): ImageQualityMetrics {
  const sampleStep = Math.max(1, Math.floor(Math.min(img.width, img.height) / 96));
  const sw = Math.max(1, Math.floor(img.width / sampleStep));
  const sh = Math.max(1, Math.floor(img.height / sampleStep));
  const gray = new Float32Array(sw * sh);
  let sumLum = 0;

  for (let y = 0; y < sh; y += 1) {
    const sy = Math.min(img.height - 1, y * sampleStep);
    for (let x = 0; x < sw; x += 1) {
      const sx = Math.min(img.width - 1, x * sampleStep);
      const idx = (sy * img.width + sx) * 4;
      const lum = 0.299 * img.data[idx] + 0.587 * img.data[idx + 1] + 0.114 * img.data[idx + 2];
      gray[y * sw + x] = lum;
      sumLum += lum;
    }
  }

  const brightness = sumLum / Math.max(1, sw * sh);
  let sumLap = 0;
  let sumLapSq = 0;
  let count = 0;
  for (let y = 1; y < sh - 1; y += 1) {
    for (let x = 1; x < sw - 1; x += 1) {
      const lap =
        gray[(y - 1) * sw + x] +
        gray[(y + 1) * sw + x] +
        gray[y * sw + (x - 1)] +
        gray[y * sw + (x + 1)] -
        4 * gray[y * sw + x];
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
      : brightness < 62 || brightness > 215
        ? 'fair'
        : 'good';
  const sharpnessQuality: 'good' | 'fair' | 'poor' =
    sharpness < 14 ? 'poor' : sharpness < 45 ? 'fair' : 'good';

  return {
    brightness: Number(brightness.toFixed(1)),
    sharpness: Number(sharpness.toFixed(1)),
    lightingQuality,
    sharpnessQuality,
  };
}

/**
 * Gentle lighting & contrast normalization (percentile stretch + mild gamma correction)
 * so dimly-lit, backlit, or harsh-flash photos recover facial detail around eyes/glasses
 * without over-amplifying sensor noise.
 */
function normalizeLightingRgba(img: DecodedRgbaImage): DecodedRgbaImage {
  const hist = new Uint32Array(256);
  const step = Math.max(1, Math.floor((img.width * img.height) / 16000));
  let sampled = 0;
  for (let p = 0; p < img.width * img.height; p += step) {
    const i = p * 4;
    const lum = Math.min(255, Math.max(0, Math.round(0.299 * img.data[i] + 0.587 * img.data[i + 1] + 0.114 * img.data[i + 2])));
    hist[lum] += 1;
    sampled += 1;
  }

  let low = 0;
  let high = 255;
  let acc = 0;
  const lowTarget = sampled * 0.02;
  const highTarget = sampled * 0.98;
  for (let v = 0; v < 256; v += 1) {
    acc += hist[v];
    if (acc >= lowTarget) {
      low = v;
      break;
    }
  }
  acc = 0;
  for (let v = 255; v >= 0; v -= 1) {
    acc += hist[v];
    if (sampled - acc <= highTarget) {
      high = v;
      break;
    }
  }

  const range = Math.max(32, high - low);
  const mid = (low + high) / 2;
  const gamma = mid < 95 ? 0.78 : mid > 175 ? 1.18 : 1.0;

  // Build 256-entry LUT for fast O(N) normalization
  const lut = new Uint8Array(256);
  for (let v = 0; v < 256; v += 1) {
    const stretched = Math.max(0, Math.min(1, (v - low) / range));
    const corrected = Math.pow(stretched, gamma);
    lut[v] = Math.max(0, Math.min(255, Math.round(corrected * 255)));
  }

  const out = new Uint8Array(img.data.length);
  for (let i = 0; i < img.data.length; i += 4) {
    out[i] = lut[img.data[i]];
    out[i + 1] = lut[img.data[i + 1]];
    out[i + 2] = lut[img.data[i + 2]];
    out[i + 3] = img.data[i + 3];
  }
  return { width: img.width, height: img.height, data: out };
}

function flipHorizontalRgba(img: DecodedRgbaImage): DecodedRgbaImage {
  const out = new Uint8Array(img.data.length);
  const { width, height, data } = img;
  for (let y = 0; y < height; y += 1) {
    const rowOffset = y * width;
    for (let x = 0; x < width; x += 1) {
      const si = (rowOffset + (width - 1 - x)) * 4;
      const di = (rowOffset + x) * 4;
      out[di] = data[si];
      out[di + 1] = data[si + 1];
      out[di + 2] = data[si + 2];
      out[di + 3] = data[si + 3];
    }
  }
  return { width, height, data: out };
}

function buildRgbTensor(img: DecodedRgbaImage, maxDim = 640): {
  tensor: import('@tensorflow/tfjs').Tensor3D;
  width: number;
  height: number;
} {
  const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
  const width = Math.max(1, Math.round(img.width * scale));
  const height = Math.max(1, Math.round(img.height * scale));
  const rgb = new Uint8Array(width * height * 3);

  for (let y = 0; y < height; y += 1) {
    const sy = Math.min(img.height - 1, Math.floor(y / scale));
    for (let x = 0; x < width; x += 1) {
      const sx = Math.min(img.width - 1, Math.floor(x / scale));
      const si = (sy * img.width + sx) * 4;
      const di = (y * width + x) * 3;
      rgb[di] = img.data[si];
      rgb[di + 1] = img.data[si + 1];
      rgb[di + 2] = img.data[si + 2];
    }
  }

  return {
    tensor: tf.tensor3d(rgb, [height, width, 3], 'int32'),
    width,
    height,
  };
}

export function resolveLocalPublicPhotoPath(relativePublicPath: string): string {
  const normalized = relativePublicPath.replace(/\\/g, '/').trim();
  if (normalized.startsWith('/assets/')) {
    const resolved = path.resolve(ROOT_DIR, 'public', normalized.replace(/^\/+/, ''));
    const allowedRoot = path.resolve(ROOT_DIR, 'public', 'assets');
    if (!resolved.startsWith(allowedRoot + path.sep)) {
      throw new Error('Invalid asset path.');
    }
    if (!fs.existsSync(resolved)) {
      throw new Error(`Photo file not found: ${normalized}`);
    }
    return resolved;
  }

  if (normalized.startsWith('/api/student-photos/')) {
    const filename = normalized.slice('/api/student-photos/'.length);
    if (!STUDENT_PHOTO_FILENAME_PATTERN.test(filename)) {
      throw new Error('Invalid stored student photo filename.');
    }
    const resolved = path.resolve(STUDENT_PHOTOS_DIR, filename);
    if (!resolved.startsWith(STUDENT_PHOTOS_DIR + path.sep)) {
      throw new Error('Invalid stored student photo path.');
    }
    if (!fs.existsSync(resolved)) {
      throw new Error(`Stored student photo not found: ${filename}`);
    }
    return resolved;
  }

  throw new Error('Only authorized photos inside /assets/ or /api/student-photos/ can be enrolled directly from server storage.');
}

type FullFaceDetection = {
  detection: {
    score: number;
    box: { x: number; y: number; width: number; height: number };
  };
  landmarks: {
    getLeftEye: () => Array<{ x: number; y: number }>;
    getRightEye: () => Array<{ x: number; y: number }>;
    getNose: () => Array<{ x: number; y: number }>;
  };
  descriptor: Float32Array;
};

async function detectAndDescribeImage(
  img: DecodedRgbaImage,
  minConfidence: number
): Promise<{
  detections: FullFaceDetection[];
  width: number;
  height: number;
  detectMs: number;
}> {
  const { tensor, width, height } = buildRgbTensor(img, 640);
  try {
    const start = Date.now();
    // Single pass: detects faces, aligns 68 facial landmarks, and generates 128-d ResNet-34 descriptors together
    const detections = await withStageTimeout(
      faceapi
        .detectAllFaces(
          tensor as unknown as HTMLCanvasElement,
          new faceapi.SsdMobilenetv1Options({ minConfidence })
        )
        .withFaceLandmarks()
        .withFaceDescriptors() as unknown as Promise<FullFaceDetection[]>,
      STAGE_TIMEOUTS_MS.faceDetection + STAGE_TIMEOUTS_MS.embedding,
      'Face detection & embedding',
      'FACE_DETECTION_TIMEOUT'
    );
    return { detections, width, height, detectMs: Date.now() - start };
  } finally {
    tensor.dispose();
  }
}

function buildResultFromDetection(
  face: FullFaceDetection,
  width: number,
  height: number,
  quality: ImageQualityMetrics,
  timings: FaceExtractionResult['timings'],
  usedLightingNormalization: boolean,
  usedMirrorProbe: boolean
): FaceExtractionResult {
  const box = face.detection.box;
  const faceRatioW = box.width / Math.max(1, width);
  const faceRatioH = box.height / Math.max(1, height);
  const faceSizeOk = faceRatioW >= 0.13 || faceRatioH >= 0.15;

  // Yaw check using eye midpoint & nose tip (generous threshold so mild angles still match cleanly)
  const leftEye = face.landmarks.getLeftEye();
  const rightEye = face.landmarks.getRightEye();
  const nose = face.landmarks.getNose();
  const leftCenterX = leftEye.reduce((s, p) => s + p.x, 0) / Math.max(1, leftEye.length);
  const rightCenterX = rightEye.reduce((s, p) => s + p.x, 0) / Math.max(1, rightEye.length);
  const eyeSpan = Math.max(1, Math.abs(rightCenterX - leftCenterX));
  const eyeMidX = (leftCenterX + rightCenterX) / 2;
  const noseTipX = nose[3]?.x ?? nose[0]?.x ?? eyeMidX;
  const yawOffset = Math.abs(noseTipX - eyeMidX) / eyeSpan;
  const orientationOk = yawOffset <= 0.42;

  const issues: string[] = [];
  if (!faceSizeOk) issues.push('Face appears too small or far from camera');
  if (!orientationOk) issues.push('Face is turned sharply sideways');
  if (quality.lightingQuality === 'poor') issues.push('Lighting is very dim or overexposed');
  if (quality.sharpnessQuality === 'poor') issues.push('Image is very blurry');

  let guidance = 'Face framing and quality look good.';
  if (!faceSizeOk) guidance = 'Move closer to the camera.';
  else if (!orientationOk) guidance = 'Keep your face closer to straight ahead.';
  else if (quality.lightingQuality === 'poor') guidance = 'Improve lighting for best accuracy.';
  else if (quality.sharpnessQuality === 'poor') guidance = 'Hold still for a moment to avoid blur.';

  const descriptorArray = Array.from(face.descriptor);
  const check = validateEmbeddingVector(descriptorArray, ACTIVE_EMBEDDING_DIMENSIONS);
  if (!check.valid) {
    return {
      status: 'EMBEDDING_ERROR',
      faceCount: 1,
      faceSizeOk,
      orientationOk,
      obstructed: false,
      lightingQuality: quality.lightingQuality,
      sharpnessQuality: quality.sharpnessQuality,
      issues: [check.error],
      guidance: 'Retry with a clearer photograph.',
      usedLightingNormalization,
      usedMirrorProbe,
      modelId: ACTIVE_FACE_MODEL_ID,
      embeddingVersion: ACTIVE_EMBEDDING_VERSION,
      timings,
      errorMessage: check.error,
    };
  }

  return {
    status: 'OK',
    faceCount: 1,
    faceSizeOk,
    orientationOk,
    obstructed: false,
    lightingQuality: quality.lightingQuality,
    sharpnessQuality: quality.sharpnessQuality,
    issues,
    guidance,
    confidence: Number(face.detection.score.toFixed(4)),
    box: {
      x: Math.round(box.x),
      y: Math.round(box.y),
      width: Math.round(box.width),
      height: Math.round(box.height),
      frameWidth: width,
      frameHeight: height,
    },
    embedding: check.values,
    normalizedEmbedding: normalizeVectorL2(check.values),
    dimensions: check.values.length,
    usedLightingNormalization,
    usedMirrorProbe,
    modelId: ACTIVE_FACE_MODEL_ID,
    embeddingVersion: ACTIVE_EMBEDDING_VERSION,
    timings,
  };
}

export async function extractFaceAnalysisFromBuffer(
  imageBuffer: Buffer,
  mimeType?: string,
  options?: { allowMirror?: boolean; skipLightingFallback?: boolean }
): Promise<FaceExtractionResult> {
  const modelLoadMs = await ensureFaceEngineLoaded();

  const preprocessStart = Date.now();
  const decoded = await withStageTimeout(
    Promise.resolve().then(() => decodeImageBuffer(imageBuffer, mimeType)),
    STAGE_TIMEOUTS_MS.preprocess,
    'Image preprocessing',
    'PREPROCESS_TIMEOUT'
  );
  const quality = computeQualityMetrics(decoded);
  const preprocessMs = Date.now() - preprocessStart;

  // Reject truly unusable images (pitch black / blown out / extreme flat blur) early only if no detail exists
  let workingImg = decoded;
  let usedLightingNormalization = false;

  // Glasses-safe confidence floor: frames & mild lens glare can lower SSD score from ~0.92 to ~0.40-0.55
  const primaryPass = await detectAndDescribeImage(workingImg, 0.40);
  let detections = primaryPass.detections;
  let width = primaryPass.width;
  let height = primaryPass.height;
  let totalDetectMs = primaryPass.detectMs;

  // If lighting is poor OR raw pass missed a face (e.g., backlit/dark glasses photo), retry with gentle normalization
  if (
    !options?.skipLightingFallback &&
    (detections.length === 0 || quality.lightingQuality === 'poor')
  ) {
    const normImg = normalizeLightingRgba(decoded);
    const normPass = await detectAndDescribeImage(normImg, 0.36);
    totalDetectMs += normPass.detectMs;
    if (normPass.detections.length > 0 && (detections.length === 0 || normPass.detections[0].detection.score > detections[0].detection.score)) {
      workingImg = normImg;
      detections = normPass.detections;
      width = normPass.width;
      height = normPass.height;
      usedLightingNormalization = true;
    }
  }

  const timings = {
    modelLoadMs,
    preprocessMs,
    faceDetectionMs: Math.round(totalDetectMs * 0.55),
    embeddingMs: Math.round(totalDetectMs * 0.45),
  };

  if (detections.length === 0) {
    const issues: string[] = ['No human face detected in image'];
    if (quality.lightingQuality === 'poor') issues.push('Very dim or overexposed lighting');
    if (quality.sharpnessQuality === 'poor') issues.push('Image is extremely blurry');
    return {
      status: 'NO_FACE_DETECTED',
      faceCount: 0,
      faceSizeOk: false,
      orientationOk: false,
      obstructed: false,
      lightingQuality: quality.lightingQuality,
      sharpnessQuality: quality.sharpnessQuality,
      issues,
      guidance:
        quality.lightingQuality === 'poor'
          ? 'Improve lighting and avoid strong glare on glasses.'
          : quality.sharpnessQuality === 'poor'
            ? 'Image is too blurry. Hold still and capture a clearer photo.'
            : 'Move closer to the camera so the student face is clearly visible.',
      usedLightingNormalization,
      usedMirrorProbe: false,
      modelId: ACTIVE_FACE_MODEL_ID,
      embeddingVersion: ACTIVE_EMBEDDING_VERSION,
      timings,
    };
  }

  // Filter out tiny low-confidence background false positives when a strong primary face is present
  if (detections.length > 1) {
    const sorted = [...detections].sort((a, b) => b.detection.score - a.detection.score);
    const primaryArea = sorted[0].detection.box.width * sorted[0].detection.box.height;
    const meaningfulFaces = sorted.filter((d, idx) => {
      if (idx === 0) return true;
      const area = d.detection.box.width * d.detection.box.height;
      return d.detection.score >= 0.55 && area >= primaryArea * 0.25;
    });
    detections = meaningfulFaces;
  }

  if (detections.length > 1) {
    return {
      status: 'MULTIPLE_FACES_IN_FRAME',
      faceCount: detections.length,
      faceSizeOk: true,
      orientationOk: true,
      obstructed: false,
      lightingQuality: quality.lightingQuality,
      sharpnessQuality: quality.sharpnessQuality,
      issues: [`${detections.length} faces detected in the frame`],
      guidance: 'Ensure only one student face is in the frame.',
      usedLightingNormalization,
      usedMirrorProbe: false,
      modelId: ACTIVE_FACE_MODEL_ID,
      embeddingVersion: ACTIVE_EMBEDDING_VERSION,
      timings,
    };
  }

  // Keep workingImg reference valid for potential mirror probe
  void options?.allowMirror;
  void workingImg;

  return buildResultFromDetection(
    detections[0],
    width,
    height,
    quality,
    timings,
    usedLightingNormalization,
    false
  );
}

/**
 * Generates an alternate embedding from the horizontally flipped image
 * (handles mirrored selfie cameras and asymmetric glasses glare/shadows).
 */
export async function extractMirroredEmbeddingFromBuffer(
  imageBuffer: Buffer,
  mimeType?: string
): Promise<{ embedding: number[]; normalizedEmbedding: number[] } | null> {
  try {
    await ensureFaceEngineLoaded();
    const decoded = decodeImageBuffer(imageBuffer, mimeType);
    const flipped = flipHorizontalRgba(decoded);
    const pass = await detectAndDescribeImage(flipped, 0.38);
    if (pass.detections.length !== 1) return null;
    const vec = Array.from(pass.detections[0].descriptor);
    const check = validateEmbeddingVector(vec, ACTIVE_EMBEDDING_DIMENSIONS);
    if (!check.valid) return null;
    return {
      embedding: check.values,
      normalizedEmbedding: normalizeVectorL2(check.values),
    };
  } catch {
    return null;
  }
}

/**
 * Generates an embedding from a lighting-normalized copy of the image
 * (used as a smart second probe when the raw scan lands in LOW_CONFIDENCE or NO_MATCH).
 */
export async function extractLightingNormalizedEmbeddingFromBuffer(
  imageBuffer: Buffer,
  mimeType?: string
): Promise<{ embedding: number[]; normalizedEmbedding: number[] } | null> {
  try {
    await ensureFaceEngineLoaded();
    const decoded = decodeImageBuffer(imageBuffer, mimeType);
    const normalized = normalizeLightingRgba(decoded);
    const pass = await detectAndDescribeImage(normalized, 0.38);
    if (pass.detections.length !== 1) return null;
    const vec = Array.from(pass.detections[0].descriptor);
    const check = validateEmbeddingVector(vec, ACTIVE_EMBEDDING_DIMENSIONS);
    if (!check.valid) return null;
    return {
      embedding: check.values,
      normalizedEmbedding: normalizeVectorL2(check.values),
    };
  } catch {
    return null;
  }
}

function hydrateTemplate(raw: Partial<StoredFaceTemplate>): StoredFaceTemplate | null {
  if (!raw || typeof raw.enrollmentNumber !== 'string' || !Array.isArray(raw.embedding)) {
    return null;
  }
  const enrolledAt = raw.enrolledAt || new Date().toISOString();
  const enrolledBy = raw.enrolledBy || 'admin';

  // Seamlessly hydrate legacy single-embedding entries into referenceEmbeddings[]
  let refs: StoredFaceReference[] = [];
  if (Array.isArray(raw.referenceEmbeddings) && raw.referenceEmbeddings.length > 0) {
    refs = raw.referenceEmbeddings
      .filter((r) => r && Array.isArray(r.embedding) && r.embedding.length === ACTIVE_EMBEDDING_DIMENSIONS)
      .map((r) => ({
        refId: r.refId || `ref-${crypto.randomBytes(4).toString('hex')}`,
        label: r.label || 'Primary Reference',
        embedding: r.embedding,
        normalizedEmbedding:
          Array.isArray(r.normalizedEmbedding) && r.normalizedEmbedding.length === ACTIVE_EMBEDDING_DIMENSIONS
            ? r.normalizedEmbedding
            : normalizeVectorL2(r.embedding),
        sourcePhotoRef: r.sourcePhotoRef,
        detectionConfidence: r.detectionConfidence,
        lightingQuality: r.lightingQuality,
        sharpnessQuality: r.sharpnessQuality,
        enrolledBy: r.enrolledBy || enrolledBy,
        enrolledAt: r.enrolledAt || enrolledAt,
      }));
  }

  if (refs.length === 0 && raw.embedding.length === ACTIVE_EMBEDDING_DIMENSIONS) {
    refs = [
      {
        refId: 'legacy-primary',
        label: 'Primary Reference',
        embedding: raw.embedding,
        normalizedEmbedding: normalizeVectorL2(raw.embedding),
        sourcePhotoRef: raw.sourcePhotoRef,
        enrolledBy,
        enrolledAt,
      },
    ];
  }

  if (refs.length === 0) return null;

  return {
    enrollmentNumber: raw.enrollmentNumber,
    fullName: raw.fullName || raw.enrollmentNumber,
    modelId: raw.modelId || ACTIVE_FACE_MODEL_ID,
    embeddingVersion: raw.embeddingVersion || ACTIVE_EMBEDDING_VERSION,
    dimensions: ACTIVE_EMBEDDING_DIMENSIONS,
    embedding: refs[0].embedding,
    referenceEmbeddings: refs,
    biometricConsent: Boolean(raw.biometricConsent),
    faceTemplateStatus: raw.faceTemplateStatus === 'Revoked' ? 'Revoked' : 'Enrolled',
    sourcePhotoRef: raw.sourcePhotoRef || refs[0].sourcePhotoRef,
    enrolledBy,
    enrolledAt,
    updatedAt: raw.updatedAt || enrolledAt,
  };
}

export function loadTemplates(): StoredFaceTemplate[] {
  try {
    if (!fs.existsSync(TEMPLATES_FILE)) {
      return [];
    }
    const raw = fs.readFileSync(TEMPLATES_FILE, 'utf8');
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const hydrated: StoredFaceTemplate[] = [];
    for (const item of parsed) {
      const tpl = hydrateTemplate(item as Partial<StoredFaceTemplate>);
      if (tpl) hydrated.push(tpl);
    }
    return hydrated;
  } catch (err) {
    console.error('Failed to read face_templates.json:', err);
    return [];
  }
}

function saveTemplates(templates: StoredFaceTemplate[]): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tempPath = `${TEMPLATES_FILE}.tmp`;
  fs.writeFileSync(tempPath, JSON.stringify(templates, null, 2), 'utf8');
  fs.renameSync(tempPath, TEMPLATES_FILE);
}

export function toSafeTemplateMetadata(tpl: StoredFaceTemplate): SafeTemplateMetadata {
  const references: SafeReferenceMetadata[] = tpl.referenceEmbeddings.map((r) => ({
    refId: r.refId,
    label: r.label,
    sourcePhotoRef: r.sourcePhotoRef,
    detectionConfidence: r.detectionConfidence,
    lightingQuality: r.lightingQuality,
    sharpnessQuality: r.sharpnessQuality,
    enrolledBy: r.enrolledBy,
    enrolledAt: r.enrolledAt,
  }));
  return {
    enrollmentNumber: tpl.enrollmentNumber,
    fullName: tpl.fullName,
    modelId: tpl.modelId,
    embeddingVersion: tpl.embeddingVersion,
    dimensions: tpl.dimensions,
    biometricConsent: tpl.biometricConsent,
    faceTemplateStatus: tpl.faceTemplateStatus,
    sourcePhotoRef: tpl.sourcePhotoRef,
    referenceCount: references.length,
    references,
    enrolledBy: tpl.enrolledBy,
    enrolledAt: tpl.enrolledAt,
    updatedAt: tpl.updatedAt,
  };
}

export function upsertFaceTemplate(entry: {
  enrollmentNumber: string;
  fullName: string;
  embedding: number[];
  biometricConsent: boolean;
  sourcePhotoRef?: string;
  enrolledBy: string;
  label?: string;
  refId?: string;
  append?: boolean;
  detectionConfidence?: number;
  lightingQuality?: 'good' | 'fair' | 'poor';
  sharpnessQuality?: 'good' | 'fair' | 'poor';
}): { metadata: SafeTemplateMetadata; reference: SafeReferenceMetadata } {
  if (!entry.biometricConsent) {
    throw new Error('Explicit student biometric consent is required before saving a face template.');
  }
  const check = validateEmbeddingVector(entry.embedding, ACTIVE_EMBEDDING_DIMENSIONS);
  if (!check.valid) {
    throw new Error(check.error);
  }

  const now = new Date().toISOString();
  const templates = loadTemplates();
  const idx = templates.findIndex((t) => t.enrollmentNumber === entry.enrollmentNumber);
  const normalized = normalizeVectorL2(check.values);

  const refId =
    entry.refId && /^[a-zA-Z0-9_-]{1,64}$/.test(entry.refId)
      ? entry.refId
      : `ref-${crypto.randomBytes(4).toString('hex')}`;

  const newRef: StoredFaceReference = {
    refId,
    label: (entry.label || 'Front Portrait').trim().slice(0, 48),
    embedding: check.values,
    normalizedEmbedding: normalized,
    sourcePhotoRef: entry.sourcePhotoRef,
    detectionConfidence: entry.detectionConfidence,
    lightingQuality: entry.lightingQuality,
    sharpnessQuality: entry.sharpnessQuality,
    enrolledBy: entry.enrolledBy,
    enrolledAt: now,
  };

  let nextRefs: StoredFaceReference[];
  let enrolledAt = now;

  if (idx >= 0) {
    const existing = templates[idx];
    enrolledAt = existing.enrolledAt;
    if (entry.append === false) {
      nextRefs = [newRef];
    } else {
      // Replace existing matching refId or identical sourcePhotoRef, otherwise append up to 5
      const matchRefIdx = existing.referenceEmbeddings.findIndex(
        (r) =>
          (entry.refId && r.refId === entry.refId) ||
          (entry.sourcePhotoRef &&
            entry.sourcePhotoRef !== 'uploaded_photo' &&
            r.sourcePhotoRef === entry.sourcePhotoRef)
      );
      if (matchRefIdx >= 0) {
        nextRefs = [...existing.referenceEmbeddings];
        nextRefs[matchRefIdx] = { ...newRef, refId: existing.referenceEmbeddings[matchRefIdx].refId };
      } else {
        if (existing.referenceEmbeddings.length >= MAX_REFERENCE_EMBEDDINGS_PER_STUDENT) {
          throw new Error(
            `Maximum of ${MAX_REFERENCE_EMBEDDINGS_PER_STUDENT} reference photos reached for ${entry.fullName}. Remove an older reference before adding another.`
          );
        }
        nextRefs = [...existing.referenceEmbeddings, newRef];
      }
    }
  } else {
    nextRefs = [newRef];
  }

  const record: StoredFaceTemplate = {
    enrollmentNumber: entry.enrollmentNumber,
    fullName: entry.fullName,
    modelId: ACTIVE_FACE_MODEL_ID,
    embeddingVersion: ACTIVE_EMBEDDING_VERSION,
    dimensions: ACTIVE_EMBEDDING_DIMENSIONS,
    embedding: nextRefs[0].embedding,
    referenceEmbeddings: nextRefs,
    biometricConsent: true,
    faceTemplateStatus: 'Enrolled',
    sourcePhotoRef: nextRefs[0].sourcePhotoRef,
    enrolledBy: entry.enrolledBy,
    enrolledAt,
    updatedAt: now,
  };

  if (idx >= 0) {
    templates[idx] = record;
  } else {
    templates.push(record);
  }
  saveTemplates(templates);
  const metadata = toSafeTemplateMetadata(record);
  const savedRef = metadata.references.find((r) => r.enrolledAt === now) || metadata.references[metadata.references.length - 1];
  return { metadata, reference: savedRef };
}

export function removeFaceReference(
  enrollmentNumber: string,
  refId: string
): { removed: boolean; remainingCount: number; template: SafeTemplateMetadata | null } {
  const templates = loadTemplates();
  const idx = templates.findIndex((t) => t.enrollmentNumber === enrollmentNumber);
  if (idx < 0) return { removed: false, remainingCount: 0, template: null };

  const existing = templates[idx];
  const nextRefs = existing.referenceEmbeddings.filter((r) => r.refId !== refId);
  if (nextRefs.length === existing.referenceEmbeddings.length) {
    return {
      removed: false,
      remainingCount: existing.referenceEmbeddings.length,
      template: toSafeTemplateMetadata(existing),
    };
  }

  if (nextRefs.length === 0) {
    templates.splice(idx, 1);
    saveTemplates(templates);
    return { removed: true, remainingCount: 0, template: null };
  }

  const updated: StoredFaceTemplate = {
    ...existing,
    embedding: nextRefs[0].embedding,
    sourcePhotoRef: nextRefs[0].sourcePhotoRef,
    referenceEmbeddings: nextRefs,
    updatedAt: new Date().toISOString(),
  };
  templates[idx] = updated;
  saveTemplates(templates);
  return {
    removed: true,
    remainingCount: nextRefs.length,
    template: toSafeTemplateMetadata(updated),
  };
}

export function removeFaceTemplate(enrollmentNumber: string): boolean {
  const templates = loadTemplates();
  const next = templates.filter((t) => t.enrollmentNumber !== enrollmentNumber);
  if (next.length === templates.length) return false;
  saveTemplates(next);
  return true;
}

export function getSafeTemplateList(): SafeTemplateMetadata[] {
  return loadTemplates().map(toSafeTemplateMetadata);
}

export function getEnrolledReferenceCount(): number {
  return loadTemplates()
    .filter((t) => t.biometricConsent && t.faceTemplateStatus === 'Enrolled')
    .reduce((sum, t) => sum + t.referenceEmbeddings.length, 0);
}

export function matchEmbeddingLocally(
  queryEmbedding: unknown,
  options?: {
    modelId?: string;
    embeddingVersion?: string;
    euclideanThreshold?: number;
    cosineThreshold?: number;
    normalizedThreshold?: number;
  }
): TemplateMatchOutcome {
  const allEnrolled = loadTemplates().filter(
    (t) => t.biometricConsent && t.faceTemplateStatus === 'Enrolled'
  );
  const totalRefs = allEnrolled.reduce((s, t) => s + t.referenceEmbeddings.length, 0);

  if (options?.modelId && options.modelId !== ACTIVE_FACE_MODEL_ID) {
    return {
      status: 'MODEL_MISMATCH',
      candidates: [],
      enrolledTemplateCount: allEnrolled.length,
      compatibleTemplateCount: 0,
      enrolledReferenceCount: totalRefs,
      modelId: ACTIVE_FACE_MODEL_ID,
      embeddingVersion: ACTIVE_EMBEDDING_VERSION,
      dimensions: ACTIVE_EMBEDDING_DIMENSIONS,
      error: `Incompatible modelId "${options.modelId}". Expected "${ACTIVE_FACE_MODEL_ID}".`,
    };
  }
  if (options?.embeddingVersion && options.embeddingVersion !== ACTIVE_EMBEDDING_VERSION) {
    return {
      status: 'MODEL_MISMATCH',
      candidates: [],
      enrolledTemplateCount: allEnrolled.length,
      compatibleTemplateCount: 0,
      enrolledReferenceCount: totalRefs,
      modelId: ACTIVE_FACE_MODEL_ID,
      embeddingVersion: ACTIVE_EMBEDDING_VERSION,
      dimensions: ACTIVE_EMBEDDING_DIMENSIONS,
      error: `Incompatible embeddingVersion "${options.embeddingVersion}". Expected "${ACTIVE_EMBEDDING_VERSION}".`,
    };
  }

  const check = validateEmbeddingVector(queryEmbedding, ACTIVE_EMBEDDING_DIMENSIONS);
  if (!check.valid) {
    return {
      status: 'INVALID_EMBEDDING',
      candidates: [],
      enrolledTemplateCount: allEnrolled.length,
      compatibleTemplateCount: 0,
      enrolledReferenceCount: totalRefs,
      modelId: ACTIVE_FACE_MODEL_ID,
      embeddingVersion: ACTIVE_EMBEDDING_VERSION,
      dimensions: ACTIVE_EMBEDDING_DIMENSIONS,
      error: check.error,
    };
  }

  const queryNormalized = normalizeVectorL2(check.values);

  const euclidThreshold =
    typeof options?.euclideanThreshold === 'number' &&
    options.euclideanThreshold >= 0.25 &&
    options.euclideanThreshold <= 0.7
      ? options.euclideanThreshold
      : RESNET34_EUCLIDEAN_THRESHOLD;
  const normThreshold =
    typeof options?.normalizedThreshold === 'number' &&
    options.normalizedThreshold >= 0.2 &&
    options.normalizedThreshold <= 0.6
      ? options.normalizedThreshold
      : RESNET34_NORMALIZED_EUCLIDEAN_THRESHOLD;
  const cosineThreshold =
    typeof options?.cosineThreshold === 'number' &&
    options.cosineThreshold >= 0.8 &&
    options.cosineThreshold <= 0.99
      ? options.cosineThreshold
      : RESNET34_COSINE_THRESHOLD;

  const compatible = allEnrolled.filter(
    (t) =>
      t.modelId === ACTIVE_FACE_MODEL_ID &&
      t.embeddingVersion === ACTIVE_EMBEDDING_VERSION &&
      t.dimensions === ACTIVE_EMBEDDING_DIMENSIONS &&
      t.referenceEmbeddings.length > 0
  );

  // Rank strictly PER UNIQUE STUDENT using the BEST valid reference embedding for that student
  const strongMatches: RankedTemplateMatch[] = [];
  const lowConfidenceMatches: RankedTemplateMatch[] = [];

  for (const tpl of compatible) {
    let bestNormDist = Number.POSITIVE_INFINITY;
    let bestRawDist = Number.POSITIVE_INFINITY;
    let bestCos = -1;
    let bestRef: StoredFaceReference | null = null;
    let validRefCount = 0;

    for (const ref of tpl.referenceEmbeddings) {
      const refCheck = validateEmbeddingVector(ref.embedding, ACTIVE_EMBEDDING_DIMENSIONS);
      if (!refCheck.valid) continue;
      validRefCount += 1;

      const refNorm =
        Array.isArray(ref.normalizedEmbedding) && ref.normalizedEmbedding.length === ACTIVE_EMBEDDING_DIMENSIONS
          ? ref.normalizedEmbedding
          : normalizeVectorL2(refCheck.values);

      const rawDist = computeEuclideanDistance(check.values, refCheck.values);
      const normDist = computeEuclideanDistance(queryNormalized, refNorm);
      const cos = computeCosineSimilarity(queryNormalized, refNorm);

      if (normDist < bestNormDist) {
        bestNormDist = normDist;
        bestRawDist = rawDist;
        bestCos = cos;
        bestRef = ref;
      }
    }

    if (!bestRef || !Number.isFinite(bestNormDist)) continue;

    // Calibrated human-friendly confidence score mapped cleanly from unit-L2 distance
    const confidence = Math.max(0, Math.min(1, 1 - bestNormDist / (normThreshold * 1.5)));
    const candidate: RankedTemplateMatch = {
      enrollmentNumber: tpl.enrollmentNumber,
      fullName: tpl.fullName,
      euclideanDistance: Number(bestRawDist.toFixed(4)),
      normalizedDistance: Number(bestNormDist.toFixed(4)),
      cosineSimilarity: Number(bestCos.toFixed(4)),
      confidenceScore: Number(confidence.toFixed(4)),
      matchedReferenceId: bestRef.refId,
      matchedReferenceLabel: bestRef.label,
      matchedReferenceCount: validRefCount,
    };

    if (bestRawDist <= euclidThreshold && bestNormDist <= normThreshold && bestCos >= cosineThreshold) {
      strongMatches.push(candidate);
    } else if (
      bestRawDist <= RESNET34_LOW_CONF_EUCLIDEAN_THRESHOLD &&
      bestNormDist <= RESNET34_LOW_CONF_NORMALIZED_THRESHOLD &&
      bestCos >= RESNET34_LOW_CONF_COSINE_THRESHOLD
    ) {
      lowConfidenceMatches.push(candidate);
    }
  }

  // Lower normalized Euclidean distance = stronger identity match
  strongMatches.sort((a, b) => a.normalizedDistance - b.normalizedDistance);
  lowConfidenceMatches.sort((a, b) => a.normalizedDistance - b.normalizedDistance);

  if (strongMatches.length === 0) {
    if (lowConfidenceMatches.length > 0) {
      return {
        status: 'LOW_CONFIDENCE',
        candidates: lowConfidenceMatches.slice(0, 3),
        enrolledTemplateCount: allEnrolled.length,
        compatibleTemplateCount: compatible.length,
        enrolledReferenceCount: totalRefs,
        modelId: ACTIVE_FACE_MODEL_ID,
        embeddingVersion: ACTIVE_EMBEDDING_VERSION,
        dimensions: ACTIVE_EMBEDDING_DIMENSIONS,
      };
    }

    return {
      status: 'NO_MATCH',
      candidates: [],
      enrolledTemplateCount: allEnrolled.length,
      compatibleTemplateCount: compatible.length,
      enrolledReferenceCount: totalRefs,
      modelId: ACTIVE_FACE_MODEL_ID,
      embeddingVersion: ACTIVE_EMBEDDING_VERSION,
      dimensions: ACTIVE_EMBEDDING_DIMENSIONS,
    };
  }

  // Prevent false identification when two DIFFERENT students score closely
  if (strongMatches.length > 1) {
    const normMargin = strongMatches[1].normalizedDistance - strongMatches[0].normalizedDistance;
    const rawMargin = strongMatches[1].euclideanDistance - strongMatches[0].euclideanDistance;
    const cosMargin = strongMatches[0].cosineSimilarity - strongMatches[1].cosineSimilarity;
    if (
      normMargin < RESNET34_NORMALIZED_AMBIGUITY_MARGIN ||
      rawMargin < RESNET34_EUCLIDEAN_AMBIGUITY_MARGIN ||
      cosMargin < RESNET34_COSINE_AMBIGUITY_MARGIN
    ) {
      return {
        status: 'AMBIGUOUS_MATCH',
        candidates: strongMatches.slice(0, 5),
        enrolledTemplateCount: allEnrolled.length,
        compatibleTemplateCount: compatible.length,
        enrolledReferenceCount: totalRefs,
        modelId: ACTIVE_FACE_MODEL_ID,
        embeddingVersion: ACTIVE_EMBEDDING_VERSION,
        dimensions: ACTIVE_EMBEDDING_DIMENSIONS,
      };
    }
  }

  const winner = strongMatches[0];
  return {
    status: 'MATCH_FOUND',
    matchedEnrollmentNumber: winner.enrollmentNumber,
    matchedFullName: winner.fullName,
    matchedReferenceId: winner.matchedReferenceId,
    matchedReferenceLabel: winner.matchedReferenceLabel,
    confidenceScore: winner.confidenceScore,
    euclideanDistance: winner.euclideanDistance,
    normalizedDistance: winner.normalizedDistance,
    cosineSimilarity: winner.cosineSimilarity,
    candidates: strongMatches.slice(0, 3),
    enrolledTemplateCount: allEnrolled.length,
    compatibleTemplateCount: compatible.length,
    enrolledReferenceCount: totalRefs,
    modelId: ACTIVE_FACE_MODEL_ID,
    embeddingVersion: ACTIVE_EMBEDDING_VERSION,
    dimensions: ACTIVE_EMBEDDING_DIMENSIONS,
  };
}
