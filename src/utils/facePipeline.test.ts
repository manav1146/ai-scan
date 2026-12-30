import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SCAN_STATE_META,
  analyzeImageQualityMetrics,
  cosineSimilarity,
  l2Normalize,
  matchFaceEmbedding,
  matchFaceEmbeddingResNet34,
  resolveFaceQualityGuidance,
  type FaceTemplateCandidate,
  type ScanState,
} from './facePipeline';

const REQUIRED_STATES: ScanState[] = [
  'INITIALIZING_CAMERA',
  'CAMERA_READY',
  'SEARCHING_FACE',
  'FACE_DETECTED',
  'PROCESSING_IMAGE',
  'MATCHING_STUDENT',
  'STUDENT_FOUND',
  'NO_MATCH_FOUND',
  'MULTIPLE_POSSIBLE_MATCHES',
  'INVALID_IMAGE',
  'NETWORK_ERROR',
  'SCAN_FAILED',
];

test('SCAN_STATE_META defines all 12 smart scanning states with clear messages', () => {
  for (const state of REQUIRED_STATES) {
    assert.ok(SCAN_STATE_META[state]?.label.length > 0, `Missing label for ${state}`);
    assert.ok(SCAN_STATE_META[state]?.message.length > 0, `Missing message for ${state}`);
  }
});

test('l2Normalize and cosineSimilarity handle valid and invalid vectors accurately', () => {
  const norm = l2Normalize([3, 4]);
  assert.ok(Math.abs(norm[0] - 0.6) < 1e-6);
  assert.ok(Math.abs(norm[1] - 0.8) < 1e-6);
  assert.deepEqual(l2Normalize([0, 0, 0]), []);

  assert.ok(Math.abs(cosineSimilarity([1, 2, 3], [2, 4, 6]) - 1) < 1e-6);
  assert.ok(Math.abs(cosineSimilarity([1, 0], [0, 1])) < 1e-6);
  assert.ok(Math.abs(cosineSimilarity([1, 0], [-1, 0]) - -1) < 1e-6);
  assert.equal(cosineSimilarity([1, 2], [1, 2, 3]), 0);
});

test('matchFaceEmbedding respects consent, enrollment status, threshold, and ambiguity margin', () => {
  const enrolledManav: FaceTemplateCandidate = {
    enrollmentNumber: '260441050',
    embedding: [0.9, 0.2, 0.1, 0.05],
    biometricConsent: true,
    faceTemplateStatus: 'Enrolled',
  };

  // Unconsented / Not Enrolled template must NEVER match
  const notEnrolledManav: FaceTemplateCandidate = {
    ...enrolledManav,
    biometricConsent: false,
    faceTemplateStatus: 'Not Enrolled',
  };
  assert.equal(
    matchFaceEmbedding([0.9, 0.2, 0.1, 0.05], [notEnrolledManav]).status,
    'NO_MATCH_FOUND'
  );

  // Clear match above threshold
  const hit = matchFaceEmbedding([0.89, 0.21, 0.09, 0.06], [enrolledManav]);
  assert.equal(hit.status, 'MATCH_FOUND');
  if (hit.status === 'MATCH_FOUND') {
    assert.equal(hit.matchedEnrollmentNumber, '260441050');
    assert.ok(hit.confidenceScore >= 0.72);
  }

  // Orthogonal query -> no match
  assert.equal(
    matchFaceEmbedding([0, 0, 0, 1], [enrolledManav]).status,
    'NO_MATCH_FOUND'
  );

  // Close top-2 scores -> MULTIPLE_POSSIBLE_MATCHES
  const twin: FaceTemplateCandidate = {
    enrollmentNumber: '260441099',
    embedding: [0.89, 0.21, 0.1, 0.05],
    biometricConsent: true,
    faceTemplateStatus: 'Enrolled',
  };
  const ambiguous = matchFaceEmbedding([0.9, 0.2, 0.1, 0.05], [enrolledManav, twin]);
  assert.equal(ambiguous.status, 'MULTIPLE_POSSIBLE_MATCHES');
});

test('analyzeImageQualityMetrics flags dark/blurry frames and passes sharp well-lit frames', () => {
  const w = 96;
  const h = 96;

  // Pitch dark frame
  const dark = new Uint8ClampedArray(w * h * 4).fill(5);
  const darkReport = analyzeImageQualityMetrics(dark, w, h);
  assert.equal(darkReport.lightingQuality, 'poor');
  assert.equal(darkReport.acceptableForServerCheck, false);
  assert.equal(darkReport.guidance, 'Improve lighting.');

  // Flat gray (blurry) frame
  const flat = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h * 4; i += 4) {
    flat[i] = 128;
    flat[i + 1] = 128;
    flat[i + 2] = 128;
    flat[i + 3] = 255;
  }
  const flatReport = analyzeImageQualityMetrics(flat, w, h);
  assert.equal(flatReport.sharpnessQuality, 'poor');
  assert.equal(flatReport.acceptableForServerCheck, false);

  // High-contrast checkerboard (well-lit + sharp edges)
  const sharp = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const idx = (y * w + x) * 4;
      const val = (Math.floor(x / 2) + Math.floor(y / 2)) % 2 === 0 ? 180 : 90;
      sharp[idx] = val;
      sharp[idx + 1] = val;
      sharp[idx + 2] = val;
      sharp[idx + 3] = 255;
    }
  }
  const sharpReport = analyzeImageQualityMetrics(sharp, w, h);
  assert.equal(sharpReport.lightingQuality, 'good');
  assert.equal(sharpReport.sharpnessQuality, 'good');
  assert.equal(sharpReport.acceptableForServerCheck, true);
});

test('resolveFaceQualityGuidance prioritizes actionable messages', () => {
  assert.equal(
    resolveFaceQualityGuidance({
      faceCount: 0,
      lightingQuality: 'good',
      sharpnessQuality: 'good',
    }),
    'Move closer to the camera.'
  );
  assert.equal(
    resolveFaceQualityGuidance({
      faceCount: 1,
      obstructed: true,
      lightingQuality: 'good',
      sharpnessQuality: 'good',
    }),
    'Remove obstructions.'
  );
  assert.equal(
    resolveFaceQualityGuidance({
      faceCount: 1,
      faceSizeOk: false,
      lightingQuality: 'good',
      sharpnessQuality: 'good',
    }),
    'Move closer to the camera.'
  );
  assert.equal(
    resolveFaceQualityGuidance({
      faceCount: 1,
      orientationOk: false,
      lightingQuality: 'good',
      sharpnessQuality: 'good',
    }),
    'Keep your face straight.'
  );
  assert.equal(
    resolveFaceQualityGuidance({
      faceCount: 1,
      lightingQuality: 'poor',
      sharpnessQuality: 'good',
    }),
    'Improve lighting.'
  );
});

test('validateEmbeddingVector rejects wrong dimensions, NaN, Infinity, and zero norm', async () => {
  const {
    validateEmbeddingVector,
    RESNET34_EMBEDDING_DIMENSIONS,
    RESNET34_MODEL_ID,
    RESNET34_EMBEDDING_VERSION,
    euclideanDistance,
  } = await import('./facePipeline');

  assert.equal(validateEmbeddingVector([1, 2, 3], 128).valid, false);
  assert.equal(validateEmbeddingVector([Number.NaN, ...new Array(127).fill(0.1)], 128).valid, false);
  assert.equal(validateEmbeddingVector([Number.POSITIVE_INFINITY, ...new Array(127).fill(0.1)], 128).valid, false);
  assert.equal(validateEmbeddingVector(new Array(128).fill(0), 128).valid, false);

  const valid = new Array(RESNET34_EMBEDDING_DIMENSIONS).fill(0.1);
  assert.equal(validateEmbeddingVector(valid, 128).valid, true);
  assert.ok(Math.abs(euclideanDistance([0, 0], [3, 4]) - 5) < 1e-6);

  const tpl: FaceTemplateCandidate = {
    enrollmentNumber: '260441050',
    embedding: valid,
    biometricConsent: true,
    faceTemplateStatus: 'Enrolled',
    modelId: RESNET34_MODEL_ID,
    embeddingVersion: RESNET34_EMBEDDING_VERSION,
  };

  // Same vector matches cleanly
  const matched = matchFaceEmbeddingResNet34(valid, [tpl]);
  assert.equal(matched.status, 'MATCH_FOUND');
  if (matched.status === 'MATCH_FOUND') {
    assert.equal(matched.matchedEnrollmentNumber, '260441050');
  }

  // Incompatible modelId is never compared
  assert.equal(
    matchFaceEmbeddingResNet34(valid, [{ ...tpl, modelId: 'other-model' }]).status,
    'NO_MATCH_FOUND'
  );

  // Far unrelated 128-d vector -> NO_MATCH_FOUND
  const unrelated = valid.map((v, i) => (i % 2 === 0 ? -v : v));
  assert.equal(matchFaceEmbeddingResNet34(unrelated, [tpl]).status, 'NO_MATCH_FOUND');
});

test('matchFaceEmbeddingResNet34 aggregates multiple references per student without self-ambiguity', () => {
  const dim = 128;
  const baseNoGlasses = new Array<number>(dim).fill(0);
  baseNoGlasses[0] = 1.0;
  baseNoGlasses[1] = 0.2;

  // Simulate same student wearing glasses (shifted slightly in feature space)
  const withGlasses = [...baseNoGlasses];
  withGlasses[2] = 0.3;

  // Second reference is closer to glasses probe than first reference
  const refs: FaceTemplateCandidate[] = [
    {
      enrollmentNumber: '260441050',
      embedding: baseNoGlasses,
      biometricConsent: true,
      faceTemplateStatus: 'Enrolled',
      modelId: 'vladmandic/face-api:faceRecognitionNet',
      embeddingVersion: 'resnet34-128d-v1',
    },
    {
      enrollmentNumber: '260441050',
      embedding: withGlasses,
      biometricConsent: true,
      faceTemplateStatus: 'Enrolled',
      modelId: 'vladmandic/face-api:faceRecognitionNet',
      embeddingVersion: 'resnet34-128d-v1',
    },
  ];

  // Exact same student scanned with glasses matches cleanly (NEVER triggers MULTIPLE_POSSIBLE_MATCHES against itself)
  const res = matchFaceEmbeddingResNet34(withGlasses, refs);
  assert.equal(res.status, 'MATCH_FOUND');
  if (res.status === 'MATCH_FOUND') {
    assert.equal(res.matchedEnrollmentNumber, '260441050');
    assert.equal(res.candidates.length, 1);
  }
});

test('matchFaceEmbeddingResNet34 returns LOW_CONFIDENCE in borderline band and rejects imposters', () => {
  const makeUnitPair = (angleRad: number): [number[], number[]] => {
    const a = new Array<number>(128).fill(0);
    const b = new Array<number>(128).fill(0);
    a[0] = 1;
    b[0] = Math.cos(angleRad);
    b[1] = Math.sin(angleRad);
    return [a, b];
  };

  // cos(0.44 rad) ≈ 0.9048, normDist ≈ 0.436 -> inside borderline band (0.415 < normDist <= 0.479, 0.885 <= cos < 0.914)
  const [refBorderline, queryBorderline] = makeUnitPair(0.44);
  const resBorderline = matchFaceEmbeddingResNet34(queryBorderline, [
    {
      enrollmentNumber: '260441050',
      embedding: refBorderline,
      biometricConsent: true,
      faceTemplateStatus: 'Enrolled',
      modelId: 'vladmandic/face-api:faceRecognitionNet',
      embeddingVersion: 'resnet34-128d-v1',
    },
  ]);
  assert.equal(resBorderline.status, 'LOW_CONFIDENCE');

  // cos(0.51 rad) ≈ 0.8727, normDist ≈ 0.504 -> imposter range (observed real different student ~0.872-0.880)
  const [refImposter, queryImposter] = makeUnitPair(0.51);
  const resImposter = matchFaceEmbeddingResNet34(queryImposter, [
    {
      enrollmentNumber: '260441050',
      embedding: refImposter,
      biometricConsent: true,
      faceTemplateStatus: 'Enrolled',
      modelId: 'vladmandic/face-api:faceRecognitionNet',
      embeddingVersion: 'resnet34-128d-v1',
    },
  ]);
  assert.equal(resImposter.status, 'NO_MATCH_FOUND');
});

test('matchFaceEmbeddingResNet34 prevents auto-selection when two different students match closely', () => {
  const dim = 128;
  const studentA = new Array<number>(dim).fill(0);
  studentA[0] = 1;
  studentA[1] = 0.01;
  const studentB = new Array<number>(dim).fill(0);
  studentB[0] = 1;
  studentB[1] = -0.01;
  const probe = new Array<number>(dim).fill(0);
  probe[0] = 1;

  const res = matchFaceEmbeddingResNet34(probe, [
    {
      enrollmentNumber: '260441050',
      embedding: studentA,
      biometricConsent: true,
      faceTemplateStatus: 'Enrolled',
      modelId: 'vladmandic/face-api:faceRecognitionNet',
      embeddingVersion: 'resnet34-128d-v1',
    },
    {
      enrollmentNumber: '260441099',
      embedding: studentB,
      biometricConsent: true,
      faceTemplateStatus: 'Enrolled',
      modelId: 'vladmandic/face-api:faceRecognitionNet',
      embeddingVersion: 'resnet34-128d-v1',
    },
  ]);
  assert.equal(res.status, 'MULTIPLE_POSSIBLE_MATCHES');
});

test('matchFaceEmbeddingResNet34 handles raw vector magnitude drift via unit L2 normalization', () => {
  const dim = 128;
  const base = new Array<number>(dim).fill(0.05);
  base[0] = 0.9;
  // Simulate slight scaling drift (1.29x vs 1.0x)
  const scaled = base.map((v) => v * 1.29);
  const res = matchFaceEmbeddingResNet34(scaled, [
    {
      enrollmentNumber: '260441050',
      embedding: base,
      biometricConsent: true,
      faceTemplateStatus: 'Enrolled',
      modelId: 'vladmandic/face-api:faceRecognitionNet',
      embeddingVersion: 'resnet34-128d-v1',
    },
  ]);
  assert.equal(res.status, 'MATCH_FOUND');
});

