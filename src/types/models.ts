export type UserRole = 'admin' | 'staff';

export type StudentStatus = 'Active' | 'Inactive' | 'Graduated' | 'Suspended';

export type FaceTemplateStatus =
  | 'Not Enrolled'
  | 'Pending Provider'
  | 'Enrolled'
  | 'Revoked';

export type SearchMethod = 'camera' | 'gallery' | 'enrollment' | 'manual_search';

export type IdentificationResultStatus =
  | 'MATCH_FOUND'
  | 'LOW_CONFIDENCE'
  | 'MULTIPLE_POSSIBLE_MATCHES'
  | 'NO_MATCH_FOUND'
  | 'NO_FACE_DETECTED'
  | 'PROVIDER_NOT_CONFIGURED'
  | 'PROCESSING_ERROR';

export type ProcessingStatus =
  | 'COMPLETED'
  | 'PENDING_REVIEW'
  | 'FAILED'
  | 'PROVIDER_REQUIRED';

export type AuditAction =
  | 'CREATE'
  | 'UPDATE'
  | 'DELETE'
  | 'IMPORT'
  | 'EXPORT'
  | 'ROLE_CHANGE';

export interface DepartmentRecord {
  departmentId: string;
  departmentName: string;
  departmentCode: string;
  courseName?: string;
  isActive?: boolean;
  description?: string;
  createdAt: string;
  updatedAt: string;
}

export interface UserRecord {
  uid: string;
  fullName: string;
  email: string;
  role: UserRole;
  departmentId?: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface StudentRecord {
  enrollmentNumber: string;
  fullName: string;
  profilePhotoUrl?: string;
  rollNumber?: string;
  departmentId: string;
  departmentName: string;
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
  faceTemplateStatus: FaceTemplateStatus;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface IdentificationLogRecord {
  logId: string;
  searchedBy: string;
  searchedByName: string;
  searchDate: string;
  searchMethod: SearchMethod;
  resultStatus: IdentificationResultStatus;
  matchedEnrollmentNumber?: string;
  confidenceScore?: number;
  imageReference?: string;
  processingStatus: ProcessingStatus;
  notes?: string;
}

export interface AuditLogRecord {
  auditId: string;
  actorUid: string;
  actorEmail: string;
  action: AuditAction;
  targetCollection: string;
  targetId: string;
  summary: string;
  createdAt: string;
}

export interface FaceQualityResult {
  hasUsableFace: boolean;
  faceCount: number;
  lightingQuality: 'good' | 'fair' | 'poor';
  sharpnessQuality: 'good' | 'fair' | 'poor';
  faceSizeOk?: boolean;
  orientationOk?: boolean;
  obstructed?: boolean;
  serverMs?: number;
  issues: string[];
  guidance: string;
  providerStatus: 'NOT_CONFIGURED' | 'CONFIGURED';
  providerNote: string;
}

export type ReferencePhotoLabel =
  | 'Front Portrait'
  | 'With Glasses'
  | 'Without Glasses'
  | 'Different Angle'
  | 'Different Lighting'
  | 'Additional Reference'
  | 'Primary Reference';

export interface FaceReferenceMetadata {
  refId: string;
  label: ReferencePhotoLabel | string;
  sourcePhotoRef?: string;
  detectionConfidence?: number;
  lightingQuality?: 'good' | 'fair' | 'poor';
  sharpnessQuality?: 'good' | 'fair' | 'poor';
  enrolledBy: string;
  enrolledAt: string;
}

export interface FaceTemplateMetadata {
  enrollmentNumber: string;
  fullName: string;
  modelId: string;
  embeddingVersion: string;
  dimensions: number;
  biometricConsent: boolean;
  faceTemplateStatus: 'Enrolled' | 'Revoked';
  sourcePhotoRef?: string;
  referenceCount: number;
  references: FaceReferenceMetadata[];
  enrolledBy: string;
  enrolledAt: string;
  updatedAt: string;
}

export interface RankedFaceMatch {
  enrollmentNumber: string;
  fullName: string;
  euclideanDistance: number;
  normalizedDistance?: number;
  cosineSimilarity: number;
  confidenceScore: number;
  matchedReferenceLabel?: string;
  matchedReferenceCount?: number;
}

export type IdentifyFaceStatus =
  | 'MATCH_FOUND'
  | 'LOW_CONFIDENCE'
  | 'NO_MATCH'
  | 'AMBIGUOUS_MATCH'
  | 'NO_FACE_DETECTED'
  | 'MULTIPLE_FACES_IN_FRAME'
  | 'INVALID_IMAGE'
  | 'PROVIDER_NOT_CONFIGURED'
  | 'MODEL_MISMATCH'
  | 'EMBEDDING_ERROR'
  | 'FACE_DETECTION_TIMEOUT'
  | 'EMBEDDING_TIMEOUT'
  | 'RECOGNITION_TIMEOUT'
  | 'PREPROCESS_TIMEOUT'
  | 'PROCESSING_ERROR';

export interface IdentifyFaceResponse {
  status: IdentifyFaceStatus;
  errorCategory?: string;
  error?: string;
  faceCount: number;
  faceSizeOk?: boolean;
  orientationOk?: boolean;
  obstructed?: boolean;
  lightingQuality?: 'good' | 'fair' | 'poor';
  sharpnessQuality?: 'good' | 'fair' | 'poor';
  issues?: string[];
  guidance?: string;
  matchedEnrollmentNumber?: string;
  matchedFullName?: string;
  matchedReferenceLabel?: string;
  matchedReferenceId?: string;
  confidenceScore?: number;
  euclideanDistance?: number;
  normalizedDistance?: number;
  cosineSimilarity?: number;
  candidates?: RankedFaceMatch[];
  enrolledTemplateCount: number;
  compatibleTemplateCount: number;
  enrolledReferenceCount?: number;
  usedMirrorProbe?: boolean;
  usedLightingNormalization?: boolean;
  modelId: string;
  embeddingVersion: string;
  dimensions: number;
  providerMode: 'local_wasm_resnet34' | 'external_endpoint';
  timings: {
    modelLoadMs?: number;
    preprocessMs?: number;
    faceDetectionMs?: number;
    embeddingMs?: number;
    recognitionMs?: number;
    totalMs?: number;
  };
}

export interface DiagnosticsReport {
  checkedAt: string;
  faceDetection: { status: 'Working' | 'Failed'; detail: string };
  embeddingModel: {
    status: 'Configured' | 'Missing';
    modelId: string;
    embeddingVersion: string;
    dimensions: number;
    detail: string;
  };
  recognitionProvider: {
    status: 'Connected' | 'Not Configured';
    mode: 'local_wasm_resnet34' | 'external_endpoint';
    detail: string;
  };
  backendApi: { status: 'Connected' | 'Failed'; latencyMs: number; detail: string };
  qualityCheckService: { status: 'Connected' | 'Unavailable'; detail: string };
  studentFaceEnrollment: {
    enrollmentNumber: string;
    status: 'Registered' | 'Missing';
    enrolledCount: number;
    template?: FaceTemplateMetadata;
    detail: string;
  };
}

export type AppRoute =
  | 'dashboard'
  | 'identify'
  | 'students'
  | 'student_profile'
  | 'departments'
  | 'users'
  | 'history'
  | 'reports'
  | 'settings';

export type DataMode = 'firebase' | 'sandbox';
