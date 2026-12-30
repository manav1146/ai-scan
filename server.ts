import express from 'express';
import crypto from 'crypto';
import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import {
  ACTIVE_EMBEDDING_DIMENSIONS,
  ACTIVE_EMBEDDING_VERSION,
  ACTIVE_FACE_MODEL_ID,
  MAX_REFERENCE_EMBEDDINGS_PER_STUDENT,
  STAGE_TIMEOUTS_MS,
  STUDENT_PHOTOS_DIR,
  STUDENT_PHOTO_FILENAME_PATTERN,
  detectImageMagicBytes,
  ensureFaceEngineLoaded,
  extractFaceAnalysisFromBuffer,
  extractLightingNormalizedEmbeddingFromBuffer,
  extractMirroredEmbeddingFromBuffer,
  getEnrolledReferenceCount,
  getLastEngineError,
  getSafeTemplateList,
  isEngineReady,
  loadTemplates,
  matchEmbeddingLocally,
  removeFaceReference,
  removeFaceTemplate,
  resolveLocalPublicPhotoPath,
  upsertFaceTemplate,
  validateEmbeddingVector,
  withStageTimeout,
} from './server/faceEngine.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 40;
const MAX_IMAGE_BASE64_LENGTH = 7_000_000; // ~5 MB binary

const requestCounts = new Map<string, { count: number; resetAt: number }>();

function checkRateLimit(clientKey: string): boolean {
  const now = Date.now();
  if (requestCounts.size > 500) {
    for (const [key, value] of requestCounts.entries()) {
      if (now > value.resetAt) requestCounts.delete(key);
    }
  }
  const entry = requestCounts.get(clientKey);
  if (!entry || now > entry.resetAt) {
    requestCounts.set(clientKey, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return true;
  }
  if (entry.count >= RATE_LIMIT_MAX_REQUESTS) {
    return false;
  }
  entry.count += 1;
  return true;
}

function parseImagePayload(
  imageBase64?: unknown,
  mimeType?: unknown
): { buffer: Buffer; mimeType: 'image/jpeg' | 'image/png'; cleanBase64: string } | { error: string } {
  if (!imageBase64 || typeof imageBase64 !== 'string') {
    return { error: 'A valid image payload is required.' };
  }
  const declaredMime = typeof mimeType === 'string' ? mimeType.toLowerCase() : '';
  const dataUrlMatch = imageBase64.match(/^data:(image\/(?:jpeg|jpg|png));base64,(.*)$/s);
  const effectiveMime = dataUrlMatch ? dataUrlMatch[1] : declaredMime || 'image/jpeg';
  if (effectiveMime !== 'image/jpeg' && effectiveMime !== 'image/jpg' && effectiveMime !== 'image/png') {
    return { error: 'Unsupported image format. Please upload a JPG, JPEG, or PNG photo.' };
  }
  const normalizedMime: 'image/jpeg' | 'image/png' = effectiveMime === 'image/png' ? 'image/png' : 'image/jpeg';
  const cleanBase64 = dataUrlMatch
    ? dataUrlMatch[2].trim()
    : imageBase64.includes(',')
      ? imageBase64.split(',')[1].trim()
      : imageBase64.trim();

  if (!cleanBase64 || cleanBase64.length > MAX_IMAGE_BASE64_LENGTH) {
    return { error: 'Image payload exceeds maximum permitted size (5 MB) or is empty.' };
  }
  const buffer = Buffer.from(cleanBase64, 'base64');
  if (buffer.length < 32) {
    return { error: 'Decoded image data is corrupted or too small.' };
  }
  return { buffer, mimeType: normalizedMime, cleanBase64 };
}

function pickGuidance(parsed: {
  faceCount: number;
  faceSizeOk?: boolean;
  orientationOk?: boolean;
  obstructed?: boolean;
  lightingQuality: 'good' | 'fair' | 'poor';
  sharpnessQuality: 'good' | 'fair' | 'poor';
  guidance?: string;
}): string {
  if (parsed.faceCount === 0) return 'Move closer to the camera.';
  if (parsed.faceCount > 1) return 'Ensure only one student face is in the frame.';
  if (parsed.obstructed) return 'Remove obstructions.';
  if (parsed.faceSizeOk === false) return 'Move closer to the camera.';
  if (parsed.orientationOk === false) return 'Keep your face straight.';
  if (parsed.lightingQuality === 'poor') return 'Improve lighting.';
  if (parsed.sharpnessQuality === 'poor') return 'Hold still for a moment.';
  return parsed.guidance?.trim() || 'Hold still for a moment.';
}

const geminiApiKey = process.env.GEMINI_API_KEY;
const ai = geminiApiKey
  ? new GoogleGenAI({
      apiKey: geminiApiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    })
  : null;

const app = express();
app.use(express.json({ limit: '8mb' }));

function getExternalEndpoint(): string {
  return process.env.FACE_RECOGNITION_ENDPOINT?.trim() || '';
}

function getEnrolledCount(): number {
  return loadTemplates().filter((t) => t.biometricConsent && t.faceTemplateStatus === 'Enrolled').length;
}

app.get('/api/provider-status', async (_req, res) => {
  const externalEndpoint = getExternalEndpoint();
  const enrolledCount = getEnrolledCount();
  const enrolledRefCount = getEnrolledReferenceCount();
  const ready = isEngineReady();
  const lastErr = getLastEngineError();
  res.json({
    faceQualityCheckAvailable: true,
    cloudQualityCheckConfigured: Boolean(ai),
    biometricProviderConfigured: Boolean(externalEndpoint) || !lastErr,
    biometricProviderMode: externalEndpoint ? 'external_endpoint' : 'local_wasm_resnet34',
    biometricProviderName: externalEndpoint
      ? process.env.FACE_RECOGNITION_PROVIDER_NAME?.trim() || 'External Biometric Service'
      : 'Built-in ResNet-34 Face Engine (Multi-Reference 128-d WASM)',
    modelId: ACTIVE_FACE_MODEL_ID,
    embeddingVersion: ACTIVE_EMBEDDING_VERSION,
    dimensions: ACTIVE_EMBEDDING_DIMENSIONS,
    maxReferencesPerStudent: MAX_REFERENCE_EMBEDDINGS_PER_STUDENT,
    engineLoaded: ready,
    enrolledTemplateCount: enrolledCount,
    enrolledReferenceCount: enrolledRefCount,
    note: externalEndpoint
      ? 'External face recognition endpoint is configured and active.'
      : enrolledCount > 0
        ? `Built-in ResNet-34 multi-reference engine active (${ACTIVE_EMBEDDING_DIMENSIONS}-d, L2-normalized). ${enrolledCount} student(s) enrolled with ${enrolledRefCount} total reference photo(s).`
        : `Built-in ResNet-34 face engine active (${ACTIVE_EMBEDDING_DIMENSIONS}-d). Enroll 2–5 consented reference photos (e.g., with & without glasses) for best accuracy.`,
  });
});

app.get('/api/face-templates/status', (req, res) => {
  const enrollmentNumber =
    typeof req.query.enrollmentNumber === 'string' ? req.query.enrollmentNumber.trim() : '';
  const all = getSafeTemplateList();
  const enrolled = all.filter((t) => t.biometricConsent && t.faceTemplateStatus === 'Enrolled');
  const match = enrollmentNumber ? all.find((t) => t.enrollmentNumber === enrollmentNumber) : undefined;
  res.json({
    modelId: ACTIVE_FACE_MODEL_ID,
    embeddingVersion: ACTIVE_EMBEDDING_VERSION,
    dimensions: ACTIVE_EMBEDDING_DIMENSIONS,
    enrolledCount: enrolled.length,
    templates: all,
    ...(enrollmentNumber ? { studentTemplate: match || null, isRegistered: Boolean(match && match.faceTemplateStatus === 'Enrolled' && match.biometricConsent) } : {}),
  });
});

app.post('/api/upload-student-photo', (req, res) => {
  const clientKey = req.ip || 'unknown';
  if (!checkRateLimit(clientKey)) {
    res.status(429).json({
      error: 'Too many upload requests. Please wait one minute before trying again.',
    });
    return;
  }

  const body = req.body as {
    imageBase64?: unknown;
    mimeType?: unknown;
    enrollmentNumber?: unknown;
  };

  const parsed = parseImagePayload(body.imageBase64, body.mimeType);
  if ('error' in parsed) {
    res.status(400).json({ error: parsed.error });
    return;
  }

  const MAX_DECODED_BYTES = 5 * 1024 * 1024;
  if (parsed.buffer.length > MAX_DECODED_BYTES) {
    res.status(413).json({ error: 'Student photo exceeds the 5 MB file size limit.' });
    return;
  }

  const detectedMime = detectImageMagicBytes(parsed.buffer);
  if (!detectedMime) {
    res.status(400).json({
      error: 'The uploaded file is not a valid JPG, JPEG, or PNG image. Please select a genuine photograph.',
    });
    return;
  }

  const rawEnroll = typeof body.enrollmentNumber === 'string' ? body.enrollmentNumber.trim() : '';
  const safeEnroll = rawEnroll.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32) || 'student';
  const ext = detectedMime === 'image/png' ? 'png' : 'jpg';
  const rand = crypto.randomBytes(4).toString('hex');
  const filename = `${safeEnroll}-${Date.now()}-${rand}.${ext}`;

  if (!STUDENT_PHOTO_FILENAME_PATTERN.test(filename)) {
    res.status(400).json({ error: 'Unable to generate a safe storage filename.' });
    return;
  }

  try {
    fs.mkdirSync(STUDENT_PHOTOS_DIR, { recursive: true });
    const targetPath = path.resolve(STUDENT_PHOTOS_DIR, filename);
    if (!targetPath.startsWith(STUDENT_PHOTOS_DIR + path.sep)) {
      res.status(400).json({ error: 'Invalid photo storage path.' });
      return;
    }
    const tempPath = `${targetPath}.tmp`;
    fs.writeFileSync(tempPath, parsed.buffer);
    fs.renameSync(tempPath, targetPath);

    res.status(201).json({
      url: `/api/student-photos/${filename}`,
      filename,
      mimeType: detectedMime,
      sizeBytes: parsed.buffer.length,
    });
  } catch (err) {
    console.error('Failed to persist student photo:', err);
    res.status(500).json({ error: 'Failed to store the student photo on the server.' });
  }
});

app.get('/api/student-photos/:filename', (req, res) => {
  const filename = req.params.filename?.trim() || '';
  if (!STUDENT_PHOTO_FILENAME_PATTERN.test(filename)) {
    res.status(400).json({ error: 'Invalid student photo filename.' });
    return;
  }
  const resolved = path.resolve(STUDENT_PHOTOS_DIR, filename);
  if (!resolved.startsWith(STUDENT_PHOTOS_DIR + path.sep)) {
    res.status(400).json({ error: 'Invalid student photo path.' });
    return;
  }
  if (!fs.existsSync(resolved)) {
    res.status(404).json({ error: 'Student photo not found.' });
    return;
  }
  const contentType = filename.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg';
  res.setHeader('Content-Type', contentType);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  res.sendFile(resolved);
});

app.post('/api/enroll-face', async (req, res) => {
  const clientKey = req.ip || 'unknown';
  if (!checkRateLimit(clientKey)) {
    res.status(429).json({
      status: 'RATE_LIMITED',
      error: 'Too many enrollment requests. Please wait one minute before trying again.',
    });
    return;
  }

  const body = req.body as {
    enrollmentNumber?: unknown;
    fullName?: unknown;
    biometricConsent?: unknown;
    imageBase64?: unknown;
    mimeType?: unknown;
    studentPhotoPath?: unknown;
    enrolledBy?: unknown;
    label?: unknown;
    refId?: unknown;
    append?: unknown;
  };

  const enrollmentNumber = typeof body.enrollmentNumber === 'string' ? body.enrollmentNumber.trim() : '';
  const fullName = typeof body.fullName === 'string' ? body.fullName.trim() : '';
  const enrolledBy = typeof body.enrolledBy === 'string' && body.enrolledBy.trim() ? body.enrolledBy.trim() : 'admin';
  const label = typeof body.label === 'string' && body.label.trim() ? body.label.trim().slice(0, 48) : 'Front Portrait';
  const refId = typeof body.refId === 'string' && body.refId.trim() ? body.refId.trim() : undefined;
  const append = body.append !== false;

  if (!enrollmentNumber || !/^[a-zA-Z0-9_-]+$/.test(enrollmentNumber)) {
    res.status(400).json({ status: 'INVALID_REQUEST', error: 'A valid enrollment number is required.' });
    return;
  }
  if (!fullName) {
    res.status(400).json({ status: 'INVALID_REQUEST', error: 'Student full name is required.' });
    return;
  }
  if (body.biometricConsent !== true) {
    res.status(400).json({
      status: 'CONSENT_REQUIRED',
      error: 'Explicit student biometric consent is required before generating and storing a face template.',
    });
    return;
  }

  let imageBuffer: Buffer;
  let mimeType: 'image/jpeg' | 'image/png' = 'image/jpeg';
  let sourcePhotoRef: string | undefined;

  try {
    if (typeof body.studentPhotoPath === 'string' && body.studentPhotoPath.trim()) {
      const localPath = resolveLocalPublicPhotoPath(body.studentPhotoPath);
      imageBuffer = fs.readFileSync(localPath);
      mimeType = localPath.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg';
      sourcePhotoRef = body.studentPhotoPath.trim();
    } else {
      const parsed = parseImagePayload(body.imageBase64, body.mimeType);
      if ('error' in parsed) {
        res.status(400).json({ status: 'INVALID_IMAGE', error: parsed.error });
        return;
      }
      imageBuffer = parsed.buffer;
      mimeType = parsed.mimeType;
      sourcePhotoRef = 'uploaded_photo';
    }
  } catch (err) {
    res.status(400).json({
      status: 'INVALID_IMAGE',
      error: err instanceof Error ? err.message : 'Unable to read student photograph.',
    });
    return;
  }

  const startedAt = Date.now();
  try {
    const analysis = await extractFaceAnalysisFromBuffer(imageBuffer, mimeType);
    if (analysis.status !== 'OK' || !analysis.embedding) {
      res.status(422).json({
        status: analysis.status,
        errorCategory: analysis.status,
        error: analysis.errorMessage || analysis.guidance,
        faceCount: analysis.faceCount,
        issues: analysis.issues,
        guidance: analysis.guidance,
        timings: { ...analysis.timings, totalMs: Date.now() - startedAt },
      });
      return;
    }

    const { metadata, reference } = upsertFaceTemplate({
      enrollmentNumber,
      fullName,
      embedding: analysis.embedding,
      biometricConsent: true,
      sourcePhotoRef,
      enrolledBy,
      label,
      refId,
      append,
      detectionConfidence: analysis.confidence,
      lightingQuality: analysis.lightingQuality,
      sharpnessQuality: analysis.sharpnessQuality,
    });

    res.json({
      status: 'ENROLLED',
      template: metadata,
      reference,
      modelId: ACTIVE_FACE_MODEL_ID,
      embeddingVersion: ACTIVE_EMBEDDING_VERSION,
      dimensions: ACTIVE_EMBEDDING_DIMENSIONS,
      detectionConfidence: analysis.confidence,
      lightingQuality: analysis.lightingQuality,
      sharpnessQuality: analysis.sharpnessQuality,
      usedLightingNormalization: Boolean(analysis.usedLightingNormalization),
      timings: { ...analysis.timings, totalMs: Date.now() - startedAt },
    });
  } catch (err) {
    const tagged = err as Error & { category?: string; isTimeout?: boolean };
    console.error('Face enrollment error:', err);
    res.status(tagged.isTimeout ? 504 : 400).json({
      status: tagged.category || 'PROCESSING_ERROR',
      errorCategory: tagged.category || 'PROCESSING_ERROR',
      error: err instanceof Error ? err.message : 'Failed to enroll student face template.',
    });
  }
});

app.post('/api/enroll-face-batch', async (req, res) => {
  const clientKey = req.ip || 'unknown';
  if (!checkRateLimit(clientKey)) {
    res.status(429).json({
      status: 'RATE_LIMITED',
      error: 'Too many enrollment requests. Please wait one minute before trying again.',
    });
    return;
  }

  const body = req.body as {
    enrollmentNumber?: unknown;
    fullName?: unknown;
    biometricConsent?: unknown;
    enrolledBy?: unknown;
    references?: unknown;
  };

  const enrollmentNumber = typeof body.enrollmentNumber === 'string' ? body.enrollmentNumber.trim() : '';
  const fullName = typeof body.fullName === 'string' ? body.fullName.trim() : '';
  const enrolledBy = typeof body.enrolledBy === 'string' && body.enrolledBy.trim() ? body.enrolledBy.trim() : 'admin';

  if (!enrollmentNumber || !/^[a-zA-Z0-9_-]+$/.test(enrollmentNumber)) {
    res.status(400).json({ status: 'INVALID_REQUEST', error: 'A valid enrollment number is required.' });
    return;
  }
  if (!fullName) {
    res.status(400).json({ status: 'INVALID_REQUEST', error: 'Student full name is required.' });
    return;
  }
  if (body.biometricConsent !== true) {
    res.status(400).json({
      status: 'CONSENT_REQUIRED',
      error: 'Explicit student biometric consent is required before generating face templates.',
    });
    return;
  }
  if (!Array.isArray(body.references) || body.references.length === 0) {
    res.status(400).json({ status: 'INVALID_REQUEST', error: 'Provide at least one reference photograph.' });
    return;
  }

  const items = body.references.slice(0, MAX_REFERENCE_EMBEDDINGS_PER_STUDENT) as Array<{
    studentPhotoPath?: unknown;
    imageBase64?: unknown;
    mimeType?: unknown;
    label?: unknown;
  }>;

  const enrolled: Array<{ label: string; sourcePhotoRef?: string; confidence?: number }> = [];
  const skipped: Array<{ label: string; reason: string }> = [];
  let latestTemplate = null;

  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    const label =
      typeof item?.label === 'string' && item.label.trim()
        ? item.label.trim().slice(0, 48)
        : `Reference ${i + 1}`;
    try {
      let imageBuffer: Buffer;
      let mimeType: 'image/jpeg' | 'image/png' = 'image/jpeg';
      let sourcePhotoRef: string | undefined;

      if (typeof item?.studentPhotoPath === 'string' && item.studentPhotoPath.trim()) {
        const localPath = resolveLocalPublicPhotoPath(item.studentPhotoPath);
        imageBuffer = fs.readFileSync(localPath);
        mimeType = localPath.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg';
        sourcePhotoRef = item.studentPhotoPath.trim();
      } else {
        const parsed = parseImagePayload(item?.imageBase64, item?.mimeType);
        if ('error' in parsed) {
          skipped.push({ label, reason: parsed.error });
          continue;
        }
        imageBuffer = parsed.buffer;
        mimeType = parsed.mimeType;
        sourcePhotoRef = 'uploaded_photo';
      }

      const analysis = await extractFaceAnalysisFromBuffer(imageBuffer, mimeType);
      if (analysis.status !== 'OK' || !analysis.embedding) {
        skipped.push({ label, reason: analysis.guidance || analysis.errorMessage || analysis.status });
        continue;
      }

      const saved = upsertFaceTemplate({
        enrollmentNumber,
        fullName,
        embedding: analysis.embedding,
        biometricConsent: true,
        sourcePhotoRef,
        enrolledBy,
        label,
        append: true,
        detectionConfidence: analysis.confidence,
        lightingQuality: analysis.lightingQuality,
        sharpnessQuality: analysis.sharpnessQuality,
      });
      latestTemplate = saved.metadata;
      enrolled.push({ label, sourcePhotoRef, confidence: analysis.confidence });
    } catch (err) {
      skipped.push({
        label,
        reason: err instanceof Error ? err.message : 'Unable to process reference photograph.',
      });
    }
  }

  res.status(enrolled.length > 0 ? 200 : 422).json({
    status: enrolled.length > 0 ? 'ENROLLED' : 'NO_VALID_REFERENCES',
    enrolledCount: enrolled.length,
    skippedCount: skipped.length,
    enrolled,
    skipped,
    template: latestTemplate,
  });
});

app.delete('/api/face-templates/:enrollmentNumber/references/:refId', (req, res) => {
  const enrollmentNumber = req.params.enrollmentNumber?.trim() || '';
  const refId = req.params.refId?.trim() || '';
  if (!enrollmentNumber || !/^[a-zA-Z0-9_-]+$/.test(enrollmentNumber)) {
    res.status(400).json({ error: 'Invalid enrollment number.' });
    return;
  }
  if (!refId || !/^[a-zA-Z0-9_-]+$/.test(refId)) {
    res.status(400).json({ error: 'Invalid reference photo ID.' });
    return;
  }
  const result = removeFaceReference(enrollmentNumber, refId);
  res.json({ ...result, enrollmentNumber, refId });
});

app.delete('/api/face-templates/:enrollmentNumber', (req, res) => {
  const enrollmentNumber = req.params.enrollmentNumber?.trim() || '';
  if (!enrollmentNumber || !/^[a-zA-Z0-9_-]+$/.test(enrollmentNumber)) {
    res.status(400).json({ error: 'Invalid enrollment number.' });
    return;
  }
  const removed = removeFaceTemplate(enrollmentNumber);
  res.json({ removed, enrollmentNumber });
});

app.post('/api/check-face', async (req, res) => {
  const clientKey = req.ip || 'unknown';
  if (!checkRateLimit(clientKey)) {
    res.status(429).json({
      errorCategory: 'RATE_LIMITED',
      error: 'Too many verification requests. Please wait one minute before trying again.',
    });
    return;
  }

  const parsedInput = parseImagePayload(req.body?.imageBase64, req.body?.mimeType);
  if ('error' in parsedInput) {
    res.status(400).json({ errorCategory: 'INVALID_IMAGE', error: parsedInput.error });
    return;
  }

  const externalEndpoint = getExternalEndpoint();
  const startedAt = Date.now();

  // Primary: fast local SSD MobileNet v1 face detection + pixel quality (~1.4s, never depends on cloud LLM latency)
  try {
    const local = await extractFaceAnalysisFromBuffer(parsedInput.buffer, parsedInput.mimeType);
    let finalResult = {
      hasUsableFace: local.status === 'OK' && local.faceCount === 1,
      faceCount: local.faceCount,
      faceSizeOk: local.faceSizeOk,
      orientationOk: local.orientationOk,
      obstructed: local.obstructed,
      lightingQuality: local.lightingQuality,
      sharpnessQuality: local.sharpnessQuality,
      issues: local.issues,
      guidance: local.guidance,
      serverMs: Date.now() - startedAt,
      providerStatus: 'CONFIGURED' as const,
      providerNote: externalEndpoint
        ? 'External face recognition provider is active.'
        : `Built-in ResNet-34 face recognition engine active (${ACTIVE_EMBEDDING_DIMENSIONS}-d, ${getEnrolledCount()} template(s) enrolled).`,
    };

    // Optional fast Gemini obstruction/quality refinement using gemini-3.5-flash-lite (minimal thinking, ~2-3s)
    if (ai && req.body?.includeCloudCheck === true) {
      try {
        const interaction = await withStageTimeout(
          ai.interactions.create({
            model: 'gemini-3.5-flash-lite',
            generation_config: { thinking_level: 'minimal' },
            system_instruction:
              'You are a strict photo quality validator for a college ID desk. Never identify or name any person. IMPORTANT: Normal prescription eyeglasses, reading glasses, thin frames, and mild lens reflections are ALLOWED and must NOT be marked as obstructed. Only report true obstructions such as dark sunglasses covering the eyes, face masks, hands, or objects blocking the face.',
            input: [
              { type: 'image', mime_type: parsedInput.mimeType, data: parsedInput.cleanBase64 },
              { type: 'text', text: 'Check only for major facial obstruction (NOT eyeglasses) and capture quality issues.' },
            ],
            store: false,
            response_format: {
              type: 'text',
              mime_type: 'application/json',
              schema: {
                type: 'object',
                properties: {
                  obstructed: { type: 'boolean' },
                  issues: { type: 'array', items: { type: 'string' } },
                  guidance: { type: 'string' },
                },
                required: ['obstructed', 'issues', 'guidance'],
              },
            },
          }),
          STAGE_TIMEOUTS_MS.qualityCheck,
          'Cloud face quality check',
          'QUALITY_CHECK_TIMEOUT'
        );
        const rawText = interaction.output_text?.trim();
        if (rawText) {
          const parsed = JSON.parse(rawText) as {
            obstructed?: boolean;
            issues?: string[];
            guidance?: string;
          };
          finalResult = {
            ...finalResult,
            obstructed: Boolean(parsed.obstructed),
            issues: Array.from(new Set([...finalResult.issues, ...(parsed.issues ?? [])])),
            guidance: pickGuidance({
              ...finalResult,
              obstructed: Boolean(parsed.obstructed),
              guidance: parsed.guidance || finalResult.guidance,
            }),
            hasUsableFace: finalResult.hasUsableFace && !parsed.obstructed,
            serverMs: Date.now() - startedAt,
          };
        }
      } catch (cloudErr) {
        console.warn('Optional cloud quality refinement skipped:', cloudErr instanceof Error ? cloudErr.message : cloudErr);
      }
    }

    res.json(finalResult);
  } catch (err) {
    const tagged = err as Error & { category?: string; isTimeout?: boolean };
    console.error('Face check error:', err);
    res.status(tagged.isTimeout ? 504 : 500).json({
      errorCategory: tagged.category || 'FACE_DETECTION_ERROR',
      error: tagged.isTimeout
        ? `${tagged.message} Retry with a smaller photo or use manual enrollment lookup.`
        : err instanceof Error
          ? err.message
          : 'Unable to validate the photo right now.',
    });
  }
});

app.post('/api/identify-face', async (req, res) => {
  const clientKey = req.ip || 'unknown';
  if (!checkRateLimit(clientKey)) {
    res.status(429).json({
      status: 'PROCESSING_ERROR',
      errorCategory: 'RATE_LIMITED',
      error: 'Too many identification requests. Please wait one minute before trying again.',
    });
    return;
  }

  const parsedInput = parseImagePayload(req.body?.imageBase64, req.body?.mimeType);
  if ('error' in parsedInput) {
    res.status(400).json({
      status: 'INVALID_IMAGE',
      errorCategory: 'INVALID_IMAGE',
      error: parsedInput.error,
      faceCount: 0,
      enrolledTemplateCount: getEnrolledCount(),
      compatibleTemplateCount: 0,
      modelId: ACTIVE_FACE_MODEL_ID,
      embeddingVersion: ACTIVE_EMBEDDING_VERSION,
      dimensions: ACTIVE_EMBEDDING_DIMENSIONS,
      providerMode: getExternalEndpoint() ? 'external_endpoint' : 'local_wasm_resnet34',
      timings: {},
    });
    return;
  }

  const totalStart = Date.now();
  const externalEndpoint = getExternalEndpoint();
  const providerMode: 'local_wasm_resnet34' | 'external_endpoint' = externalEndpoint
    ? 'external_endpoint'
    : 'local_wasm_resnet34';

  try {
    const extraction = await extractFaceAnalysisFromBuffer(parsedInput.buffer, parsedInput.mimeType);

    if (extraction.status === 'NO_FACE_DETECTED' || extraction.status === 'MULTIPLE_FACES_IN_FRAME') {
      res.status(200).json({
        status: extraction.status,
        faceCount: extraction.faceCount,
        faceSizeOk: extraction.faceSizeOk,
        orientationOk: extraction.orientationOk,
        obstructed: extraction.obstructed,
        lightingQuality: extraction.lightingQuality,
        sharpnessQuality: extraction.sharpnessQuality,
        issues: extraction.issues,
        guidance: extraction.guidance,
        enrolledTemplateCount: getEnrolledCount(),
        compatibleTemplateCount: getEnrolledCount(),
        modelId: ACTIVE_FACE_MODEL_ID,
        embeddingVersion: ACTIVE_EMBEDDING_VERSION,
        dimensions: ACTIVE_EMBEDDING_DIMENSIONS,
        providerMode,
        timings: { ...extraction.timings, recognitionMs: 0, totalMs: Date.now() - totalStart },
      });
      return;
    }

    if (extraction.status !== 'OK' || !extraction.embedding) {
      res.status(500).json({
        status: extraction.status,
        errorCategory: extraction.status,
        error: extraction.errorMessage || extraction.guidance,
        faceCount: extraction.faceCount,
        issues: extraction.issues,
        guidance: extraction.guidance,
        enrolledTemplateCount: getEnrolledCount(),
        compatibleTemplateCount: 0,
        modelId: ACTIVE_FACE_MODEL_ID,
        embeddingVersion: ACTIVE_EMBEDDING_VERSION,
        dimensions: ACTIVE_EMBEDDING_DIMENSIONS,
        providerMode,
        timings: { ...extraction.timings, recognitionMs: 0, totalMs: Date.now() - totalStart },
      });
      return;
    }

    const matchStart = Date.now();
    let matchResult;
    let usedMirrorProbe = false;
    let usedLightingNormalization = Boolean(extraction.usedLightingNormalization);

    if (externalEndpoint) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), STAGE_TIMEOUTS_MS.recognition);
      try {
        const extRes = await fetch(`${externalEndpoint.replace(/\/$/, '')}/match-embedding`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(process.env.FACE_RECOGNITION_API_KEY
              ? { Authorization: `Bearer ${process.env.FACE_RECOGNITION_API_KEY}` }
              : {}),
          },
          body: JSON.stringify({
            embedding: extraction.embedding,
            modelId: ACTIVE_FACE_MODEL_ID,
            embeddingVersion: ACTIVE_EMBEDDING_VERSION,
            dimensions: ACTIVE_EMBEDDING_DIMENSIONS,
          }),
          signal: controller.signal,
        });
        if (!extRes.ok) {
          throw new Error(`External biometric provider returned HTTP ${extRes.status}.`);
        }
        matchResult = await extRes.json();
      } catch (extErr) {
        const isAbort = extErr instanceof Error && extErr.name === 'AbortError';
        res.status(isAbort ? 504 : 502).json({
          status: isAbort ? 'RECOGNITION_TIMEOUT' : 'PROCESSING_ERROR',
          errorCategory: isAbort ? 'RECOGNITION_TIMEOUT' : 'EXTERNAL_PROVIDER_ERROR',
          error: isAbort
            ? `External biometric recognition timed out after ${STAGE_TIMEOUTS_MS.recognition}ms.`
            : extErr instanceof Error
              ? extErr.message
              : 'External biometric provider failed.',
          faceCount: extraction.faceCount,
          enrolledTemplateCount: getEnrolledCount(),
          compatibleTemplateCount: 0,
          modelId: ACTIVE_FACE_MODEL_ID,
          embeddingVersion: ACTIVE_EMBEDDING_VERSION,
          dimensions: ACTIVE_EMBEDDING_DIMENSIONS,
          providerMode,
          timings: {
            ...extraction.timings,
            recognitionMs: Date.now() - matchStart,
            totalMs: Date.now() - totalStart,
          },
        });
        return;
      } finally {
        clearTimeout(timer);
      }
    } else {
      matchResult = await withStageTimeout(
        Promise.resolve().then(() =>
          matchEmbeddingLocally(extraction.embedding, {
            modelId: ACTIVE_FACE_MODEL_ID,
            embeddingVersion: ACTIVE_EMBEDDING_VERSION,
          })
        ),
        STAGE_TIMEOUTS_MS.recognition,
        'Template matching',
        'RECOGNITION_TIMEOUT'
      );

      // Glasses / glare / selfie-mirror resilience: when primary upright scan is borderline or misses
      // (and there are enrolled templates to check), try lighting-normalized and horizontally mirrored probes.
      // Thresholds stay strictly unchanged so false matches remain blocked.
      const rankOf = (s: string) =>
        s === 'MATCH_FOUND' ? 4 : s === 'AMBIGUOUS_MATCH' ? 3 : s === 'LOW_CONFIDENCE' ? 2 : 1;

      if (
        matchResult.enrolledTemplateCount > 0 &&
        (matchResult.status === 'LOW_CONFIDENCE' || matchResult.status === 'NO_MATCH')
      ) {
        // 1. Lighting-normalized probe (only if not already normalized)
        if (!extraction.usedLightingNormalization) {
          const normProbe = await extractLightingNormalizedEmbeddingFromBuffer(
            parsedInput.buffer,
            parsedInput.mimeType
          );
          if (normProbe?.embedding) {
            const normOutcome = matchEmbeddingLocally(normProbe.embedding, {
              modelId: ACTIVE_FACE_MODEL_ID,
              embeddingVersion: ACTIVE_EMBEDDING_VERSION,
            });
            const betterNorm =
              rankOf(normOutcome.status) > rankOf(matchResult.status) ||
              (rankOf(normOutcome.status) === rankOf(matchResult.status) &&
                (normOutcome.candidates[0]?.normalizedDistance ?? 99) <
                  (matchResult.candidates[0]?.normalizedDistance ?? 99));
            if (betterNorm) {
              matchResult = normOutcome;
              usedLightingNormalization = true;
            }
          }
        }

        // 2. Mirror probe (handles flipped front cameras and asymmetric lens glare)
        if (matchResult.status === 'LOW_CONFIDENCE' || matchResult.status === 'NO_MATCH') {
          const mirrorProbe = await extractMirroredEmbeddingFromBuffer(
            parsedInput.buffer,
            parsedInput.mimeType
          );
          if (mirrorProbe?.embedding) {
            const mirrorOutcome = matchEmbeddingLocally(mirrorProbe.embedding, {
              modelId: ACTIVE_FACE_MODEL_ID,
              embeddingVersion: ACTIVE_EMBEDDING_VERSION,
            });
            const betterMirror =
              rankOf(mirrorOutcome.status) > rankOf(matchResult.status) ||
              (rankOf(mirrorOutcome.status) === rankOf(matchResult.status) &&
                (mirrorOutcome.candidates[0]?.normalizedDistance ?? 99) <
                  (matchResult.candidates[0]?.normalizedDistance ?? 99));
            if (betterMirror) {
              matchResult = mirrorOutcome;
              usedMirrorProbe = true;
            }
          }
        }
      }
    }

    const recognitionMs = Date.now() - matchStart;
    res.status(matchResult.status === 'INVALID_EMBEDDING' ? 400 : 200).json({
      ...matchResult,
      faceCount: extraction.faceCount,
      faceSizeOk: extraction.faceSizeOk,
      orientationOk: extraction.orientationOk,
      obstructed: extraction.obstructed,
      lightingQuality: extraction.lightingQuality,
      sharpnessQuality: extraction.sharpnessQuality,
      issues: extraction.issues,
      guidance: extraction.guidance,
      usedMirrorProbe,
      usedLightingNormalization,
      providerMode,
      timings: {
        ...extraction.timings,
        recognitionMs,
        totalMs: Date.now() - totalStart,
      },
    });
  } catch (err) {
    const tagged = err as Error & { category?: string; isTimeout?: boolean };
    console.error('Face identification error:', err);
    const category = tagged.category || 'PROCESSING_ERROR';
    res.status(tagged.isTimeout ? 504 : 500).json({
      status: category,
      errorCategory: category,
      error: err instanceof Error ? err.message : 'Unable to identify student photograph.',
      faceCount: 0,
      enrolledTemplateCount: getEnrolledCount(),
      compatibleTemplateCount: 0,
      modelId: ACTIVE_FACE_MODEL_ID,
      embeddingVersion: ACTIVE_EMBEDDING_VERSION,
      dimensions: ACTIVE_EMBEDDING_DIMENSIONS,
      providerMode,
      timings: { totalMs: Date.now() - totalStart },
    });
  }
});

app.post('/api/match-embedding', async (req, res) => {
  const clientKey = req.ip || 'unknown';
  if (!checkRateLimit(clientKey)) {
    res.status(429).json({
      status: 'PROCESSING_ERROR',
      errorCategory: 'RATE_LIMITED',
      error: 'Too many matching requests. Please wait one minute before trying again.',
    });
    return;
  }

  const { embedding, modelId, embeddingVersion, euclideanThreshold, cosineThreshold } = req.body as {
    embedding?: unknown;
    modelId?: string;
    embeddingVersion?: string;
    euclideanThreshold?: number;
    cosineThreshold?: number;
  };

  const vectorCheck = validateEmbeddingVector(embedding, ACTIVE_EMBEDDING_DIMENSIONS);
  if (!vectorCheck.valid) {
    res.status(400).json({
      status: 'INVALID_EMBEDDING',
      errorCategory: 'INVALID_EMBEDDING',
      error: vectorCheck.error,
      expectedDimensions: ACTIVE_EMBEDDING_DIMENSIONS,
      modelId: ACTIVE_FACE_MODEL_ID,
      embeddingVersion: ACTIVE_EMBEDDING_VERSION,
    });
    return;
  }

  const externalEndpoint = getExternalEndpoint();
  const startedAt = Date.now();
  if (externalEndpoint) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), STAGE_TIMEOUTS_MS.recognition);
    try {
      const response = await fetch(`${externalEndpoint.replace(/\/$/, '')}/match-embedding`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(process.env.FACE_RECOGNITION_API_KEY
            ? { Authorization: `Bearer ${process.env.FACE_RECOGNITION_API_KEY}` }
            : {}),
        },
        body: JSON.stringify({
          embedding: vectorCheck.values,
          modelId: modelId || ACTIVE_FACE_MODEL_ID,
          embeddingVersion: embeddingVersion || ACTIVE_EMBEDDING_VERSION,
        }),
        signal: controller.signal,
      });
      if (!response.ok) {
        res.status(502).json({
          status: 'PROCESSING_ERROR',
          errorCategory: 'EXTERNAL_PROVIDER_ERROR',
          error: `Configured biometric provider returned HTTP ${response.status}.`,
        });
        return;
      }
      const payload = await response.json();
      res.json({ ...payload, serverMs: Date.now() - startedAt, providerMode: 'external_endpoint' });
      return;
    } catch (err) {
      const aborted = err instanceof Error && err.name === 'AbortError';
      res.status(aborted ? 504 : 502).json({
        status: aborted ? 'RECOGNITION_TIMEOUT' : 'PROCESSING_ERROR',
        errorCategory: aborted ? 'RECOGNITION_TIMEOUT' : 'EXTERNAL_PROVIDER_ERROR',
        error: aborted
          ? 'Biometric matching request timed out.'
          : 'Unable to reach the configured biometric matching service.',
      });
      return;
    } finally {
      clearTimeout(timer);
    }
  }

  const matchResult = matchEmbeddingLocally(vectorCheck.values, {
    modelId,
    embeddingVersion,
    euclideanThreshold,
    cosineThreshold,
  });

  const httpStatus =
    matchResult.status === 'MODEL_MISMATCH'
      ? 409
      : matchResult.status === 'INVALID_EMBEDDING'
        ? 400
        : 200;

  res.status(httpStatus).json({
    ...matchResult,
    providerMode: 'local_wasm_resnet34',
    serverMs: Date.now() - startedAt,
  });
});

async function buildDiagnosticsReport(enrollmentNumber: string) {
  const startedAt = Date.now();
  const externalEndpoint = getExternalEndpoint();
  let engineOk = false;
  let engineDetail = '';

  try {
    const loadMs = await ensureFaceEngineLoaded();
    engineOk = true;
    engineDetail =
      loadMs > 0
        ? `SSD MobileNet v1 + 68 Landmarks loaded in ${loadMs}ms (WASM backend).`
        : 'SSD MobileNet v1 + 68 Landmarks ready (warm WASM backend).';
  } catch (err) {
    engineOk = false;
    engineDetail = err instanceof Error ? err.message : 'Failed to initialize face detection engine.';
  }

  const templates = getSafeTemplateList();
  const enrolled = templates.filter((t) => t.biometricConsent && t.faceTemplateStatus === 'Enrolled');
  const studentTemplate = templates.find(
    (t) => t.enrollmentNumber === enrollmentNumber && t.biometricConsent && t.faceTemplateStatus === 'Enrolled'
  );

  return {
    checkedAt: new Date().toISOString(),
    faceDetection: {
      status: engineOk ? 'Working' : 'Failed',
      detail: engineDetail,
    },
    embeddingModel: {
      status: engineOk ? 'Configured' : 'Missing',
      modelId: ACTIVE_FACE_MODEL_ID,
      embeddingVersion: ACTIVE_EMBEDDING_VERSION,
      dimensions: ACTIVE_EMBEDDING_DIMENSIONS,
      detail: engineOk
        ? `ResNet-34 faceRecognitionNet ready (${ACTIVE_EMBEDDING_DIMENSIONS}-d descriptor, version ${ACTIVE_EMBEDDING_VERSION}).`
        : getLastEngineError() || 'Face recognition model failed to load.',
    },
    recognitionProvider: {
      status: externalEndpoint || engineOk ? 'Connected' : 'Not Configured',
      mode: externalEndpoint ? 'external_endpoint' : 'local_wasm_resnet34',
      detail: externalEndpoint
        ? `External provider endpoint configured (${externalEndpoint}).`
        : engineOk
          ? `Built-in server-side WASM ResNet-34 matching engine connected (${enrolled.length} enrolled template(s)).`
          : 'No active face recognition provider available.',
    },
    backendApi: {
      status: 'Connected',
      latencyMs: Date.now() - startedAt,
      detail: `Express API responding on port ${PORT}.`,
    },
    qualityCheckService: {
      status: ai ? 'Connected' : 'Unavailable',
      detail: ai
        ? 'gemini-3.5-flash-lite (minimal thinking) available for optional cloud obstruction checks.'
        : 'GEMINI_API_KEY not set; local pixel quality & SSD face detection active.',
    },
    studentFaceEnrollment: {
      enrollmentNumber,
      status: studentTemplate ? 'Registered' : 'Missing',
      enrolledCount: enrolled.length,
      ...(studentTemplate ? { template: studentTemplate } : {}),
      detail: studentTemplate
        ? `Template enrolled for ${studentTemplate.fullName} (${studentTemplate.enrollmentNumber}) with ${studentTemplate.dimensions}-d vector (${studentTemplate.embeddingVersion}).`
        : `No consented face template found for enrollment ${enrollmentNumber}. Enroll from Student Profile or Diagnostics.`,
    },
  };
}

app.get('/api/diagnostics', async (req, res) => {
  const enrollmentNumber =
    typeof req.query.enrollmentNumber === 'string' && req.query.enrollmentNumber.trim()
      ? req.query.enrollmentNumber.trim()
      : '260441050';
  try {
    res.json(await buildDiagnosticsReport(enrollmentNumber));
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Diagnostics failed.' });
  }
});

app.post('/api/diagnostics/test', async (req, res) => {
  const enrollmentNumber =
    typeof req.body?.enrollmentNumber === 'string' && req.body.enrollmentNumber.trim()
      ? req.body.enrollmentNumber.trim()
      : '260441050';
  try {
    const report = await buildDiagnosticsReport(enrollmentNumber);
    res.json(report);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Diagnostic connection test failed.' });
  }
});

async function startServer() {
  // Warm the WASM face engine in the background so first scan does not pay cold-load delay
  void ensureFaceEngineLoaded()
    .then((ms) => console.log(`[FaceEngine] ResNet-34 128-d WASM ready in ${ms}ms`))
    .catch((err) => console.error('[FaceEngine] Background warm-up failed:', err));

  if (process.env.NODE_ENV === 'production') {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Smart College ID Finder server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Server startup failed:', err);
  process.exit(1);
});
