import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { BOOTSTRAP_ADMIN_EMAIL, db } from '../firebase/config';
import { OperationType, handleFirestoreError } from '../firebase/errors';
import type {
  AuditAction,
  AuditLogRecord,
  DataMode,
  DepartmentRecord,
  IdentificationLogRecord,
  StudentRecord,
  UserRecord,
  UserRole,
} from '../types/models';
import { sanitizeId } from '../utils/validation';

const SANDBOX_KEY = 'smart_college_id_finder_sandbox_v1';

interface SandboxStore {
  departments: DepartmentRecord[];
  students: StudentRecord[];
  users: UserRecord[];
  logs: IdentificationLogRecord[];
  auditLogs: AuditLogRecord[];
}

function emptySandbox(): SandboxStore {
  return {
    departments: [],
    students: [],
    users: [],
    logs: [],
    auditLogs: [],
  };
}

function readSandbox(): SandboxStore {
  try {
    const raw = localStorage.getItem(SANDBOX_KEY);
    if (!raw) return emptySandbox();
    const parsed = JSON.parse(raw) as Partial<SandboxStore>;
    return {
      departments: Array.isArray(parsed.departments) ? parsed.departments : [],
      students: Array.isArray(parsed.students) ? parsed.students : [],
      users: Array.isArray(parsed.users) ? parsed.users : [],
      logs: Array.isArray(parsed.logs) ? parsed.logs : [],
      auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs : [],
    };
  } catch {
    return emptySandbox();
  }
}

function writeSandbox(store: SandboxStore): void {
  localStorage.setItem(SANDBOX_KEY, JSON.stringify(store));
}

function toIso(value: unknown): string {
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (typeof value === 'string') return value;
  return new Date().toISOString();
}

function stripUndefined<T extends Record<string, unknown>>(obj: T): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined && v !== '') {
      out[k] = v;
    }
  }
  return out;
}

export function makeUniqueId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${Date.now()}-${rand}`;
}

export async function ensureUserProfile(firebaseUser: {
  uid: string;
  email: string | null;
  displayName: string | null;
  emailVerified: boolean;
}): Promise<UserRecord> {
  const email = firebaseUser.email ?? '';
  const isBootstrap = firebaseUser.emailVerified && email === BOOTSTRAP_ADMIN_EMAIL;
  const userRef = doc(db, 'users', firebaseUser.uid);

  if (isBootstrap) {
    try {
      const adminRef = doc(db, 'admins', firebaseUser.uid);
      const adminSnap = await getDoc(adminRef);
      if (!adminSnap.exists()) {
        await setDoc(adminRef, {
          uid: firebaseUser.uid,
          email,
          createdAt: serverTimestamp(),
        });
      }
    } catch {
      // Non-fatal if already bootstrapped or awaiting rules sync
    }
  }

  try {
    const snap = await getDoc(userRef);
    if (snap.exists()) {
      const d = snap.data();
      return {
        uid: String(d.uid),
        fullName: String(d.fullName),
        email: String(d.email),
        role: isBootstrap ? 'admin' : (d.role as UserRole),
        departmentId: d.departmentId ? String(d.departmentId) : undefined,
        isActive: Boolean(d.isActive),
        createdAt: toIso(d.createdAt),
        updatedAt: toIso(d.updatedAt),
      };
    }

    const fullName = (firebaseUser.displayName?.trim() || email.split('@')[0] || 'College User').slice(0, 120);
    const payload = {
      uid: firebaseUser.uid,
      fullName,
      email,
      role: isBootstrap ? 'admin' : 'staff',
      isActive: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(userRef, payload);
    const nowIso = new Date().toISOString();
    return {
      uid: firebaseUser.uid,
      fullName,
      email,
      role: isBootstrap ? 'admin' : 'staff',
      isActive: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${firebaseUser.uid}`);
  }
}

export async function loadAllData(
  mode: DataMode,
  user: UserRecord
): Promise<{
  departments: DepartmentRecord[];
  students: StudentRecord[];
  users: UserRecord[];
  logs: IdentificationLogRecord[];
  auditLogs: AuditLogRecord[];
}> {
  if (mode === 'sandbox') {
    const store = readSandbox();
    if (store.departments.length === 0 && store.students.length === 0) {
      const now = new Date().toISOString();
      store.departments = [
        {
          departmentId: 'dept-mca',
          departmentName: 'MCA',
          departmentCode: 'MCA',
          courseName: 'Master of Computer Applications',
          isActive: true,
          createdAt: now,
          updatedAt: now,
        },
      ];
      store.students = [
        {
          enrollmentNumber: '260441050',
          fullName: 'Manav Solanki',
          rollNumber: '42',
          profilePhotoUrl: '/assets/aistudio/Passport_Photo1_ce975c78.png',
          departmentId: 'dept-mca',
          departmentName: 'MCA',
          course: 'Master of Computer Applications',
          semester: '2',
          status: 'Active',
          biometricConsent: false,
          faceTemplateStatus: 'Not Enrolled',
          createdBy: user.uid,
          createdAt: now,
          updatedAt: now,
        },
      ];
      writeSandbox(store);
    }
    if (!store.users.some((u) => u.uid === user.uid)) {
      store.users = [
        user,
        {
          uid: 'sandbox-staff-01',
          fullName: 'Campus Desk Officer (Sandbox)',
          email: 'desk.officer@college.local',
          role: 'staff',
          isActive: true,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
      ];
      writeSandbox(store);
    }
    return {
      departments: [...store.departments].sort((a, b) => a.departmentName.localeCompare(b.departmentName)),
      students: [...store.students].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
      users: store.users,
      logs:
        user.role === 'admin'
          ? [...store.logs].sort((a, b) => b.searchDate.localeCompare(a.searchDate))
          : store.logs
              .filter((l) => l.searchedBy === user.uid)
              .sort((a, b) => b.searchDate.localeCompare(a.searchDate)),
      auditLogs:
        user.role === 'admin'
          ? [...store.auditLogs].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
          : [],
    };
  }

  try {
    const [deptSnap, studentSnap, logSnap] = await Promise.all([
      getDocs(query(collection(db, 'departments'), orderBy('departmentName'), limit(100))),
      getDocs(query(collection(db, 'students'), limit(300))),
      user.role === 'admin'
        ? getDocs(query(collection(db, 'identification_logs'), orderBy('searchDate', 'desc'), limit(150)))
        : getDocs(
            query(
              collection(db, 'identification_logs'),
              where('searchedBy', '==', user.uid),
              limit(150)
            )
          ),
    ]);

    const departments: DepartmentRecord[] = deptSnap.docs.map((docSnap) => {
      const d = docSnap.data();
      return {
        departmentId: String(d.departmentId),
        departmentName: String(d.departmentName),
        departmentCode: String(d.departmentCode),
        courseName: d.courseName ? String(d.courseName) : undefined,
        isActive: typeof d.isActive === 'boolean' ? d.isActive : true,
        description: d.description ? String(d.description) : undefined,
        createdAt: toIso(d.createdAt),
        updatedAt: toIso(d.updatedAt),
      };
    });

    const students: StudentRecord[] = studentSnap.docs
      .map((docSnap) => {
        const d = docSnap.data();
        return {
          enrollmentNumber: String(d.enrollmentNumber),
          fullName: String(d.fullName),
          profilePhotoUrl: d.profilePhotoUrl ? String(d.profilePhotoUrl) : undefined,
          rollNumber: d.rollNumber ? String(d.rollNumber) : undefined,
          departmentId: String(d.departmentId),
          departmentName: String(d.departmentName),
          course: String(d.course),
          semester: String(d.semester),
          division: d.division ? String(d.division) : undefined,
          academicYear: d.academicYear ? String(d.academicYear) : undefined,
          admissionYear: d.admissionYear ? String(d.admissionYear) : undefined,
          dateOfBirth: d.dateOfBirth ? String(d.dateOfBirth) : undefined,
          gender: d.gender ? String(d.gender) : undefined,
          address: d.address ? String(d.address) : undefined,
          mobileNumber: d.mobileNumber ? String(d.mobileNumber) : undefined,
          email: d.email ? String(d.email) : undefined,
          bloodGroup: d.bloodGroup ? String(d.bloodGroup) : undefined,
          collegeName: d.collegeName ? String(d.collegeName) : undefined,
          studentId: d.studentId ? String(d.studentId) : undefined,
          status: d.status as StudentRecord['status'],
          biometricConsent: Boolean(d.biometricConsent),
          faceTemplateStatus: d.faceTemplateStatus as StudentRecord['faceTemplateStatus'],
          createdBy: String(d.createdBy),
          createdAt: toIso(d.createdAt),
          updatedAt: toIso(d.updatedAt),
        };
      })
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

    const logs: IdentificationLogRecord[] = logSnap.docs
      .map((docSnap) => {
        const d = docSnap.data();
        return {
          logId: String(d.logId),
          searchedBy: String(d.searchedBy),
          searchedByName: String(d.searchedByName),
          searchDate: toIso(d.searchDate),
          searchMethod: d.searchMethod as IdentificationLogRecord['searchMethod'],
          resultStatus: d.resultStatus as IdentificationLogRecord['resultStatus'],
          matchedEnrollmentNumber: d.matchedEnrollmentNumber
            ? String(d.matchedEnrollmentNumber)
            : undefined,
          confidenceScore: typeof d.confidenceScore === 'number' ? d.confidenceScore : undefined,
          imageReference: d.imageReference ? String(d.imageReference) : undefined,
          processingStatus: d.processingStatus as IdentificationLogRecord['processingStatus'],
          notes: d.notes ? String(d.notes) : undefined,
        };
      })
      .sort((a, b) => b.searchDate.localeCompare(a.searchDate));

    let users: UserRecord[] = [user];
    let auditLogs: AuditLogRecord[] = [];
    if (user.role === 'admin') {
      const [userSnap, auditSnap] = await Promise.all([
        getDocs(query(collection(db, 'users'), limit(100))),
        getDocs(query(collection(db, 'audit_logs'), orderBy('createdAt', 'desc'), limit(100))),
      ]);
      users = userSnap.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          uid: String(d.uid),
          fullName: String(d.fullName),
          email: String(d.email),
          role: d.role as UserRole,
          departmentId: d.departmentId ? String(d.departmentId) : undefined,
          isActive: Boolean(d.isActive),
          createdAt: toIso(d.createdAt),
          updatedAt: toIso(d.updatedAt),
        };
      });
      auditLogs = auditSnap.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          auditId: String(d.auditId),
          actorUid: String(d.actorUid),
          actorEmail: String(d.actorEmail),
          action: d.action as AuditAction,
          targetCollection: String(d.targetCollection),
          targetId: String(d.targetId),
          summary: String(d.summary),
          createdAt: toIso(d.createdAt),
        };
      });
    }

    return { departments, students, users, logs, auditLogs };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'students/departments/logs');
  }
}

async function appendAudit(
  mode: DataMode,
  actor: UserRecord,
  action: AuditAction,
  targetCollection: string,
  targetId: string,
  summary: string
): Promise<AuditLogRecord> {
  const auditId = makeUniqueId('aud');
  const nowIso = new Date().toISOString();
  const record: AuditLogRecord = {
    auditId,
    actorUid: actor.uid,
    actorEmail: actor.email,
    action,
    targetCollection,
    targetId,
    summary: summary.slice(0, 400),
    createdAt: nowIso,
  };

  if (mode === 'sandbox') {
    const store = readSandbox();
    store.auditLogs.unshift(record);
    writeSandbox(store);
    return record;
  }

  try {
    await setDoc(doc(db, 'audit_logs', auditId), {
      ...record,
      createdAt: serverTimestamp(),
    });
    return record;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `audit_logs/${auditId}`);
  }
}

export async function saveDepartment(
  mode: DataMode,
  actor: UserRecord,
  data: { departmentName: string; departmentCode: string; description?: string },
  existing?: DepartmentRecord
): Promise<DepartmentRecord> {
  const code = data.departmentCode.trim().toUpperCase();
  const departmentId = existing?.departmentId || sanitizeId(`dept-${code.toLowerCase()}`);
  const nowIso = new Date().toISOString();
  const record: DepartmentRecord = {
    departmentId,
    departmentName: data.departmentName.trim(),
    departmentCode: code,
    description: data.description?.trim() || undefined,
    createdAt: existing?.createdAt || nowIso,
    updatedAt: nowIso,
  };

  if (mode === 'sandbox') {
    const store = readSandbox();
    if (existing) {
      store.departments = store.departments.map((d) => (d.departmentId === departmentId ? record : d));
      // Keep student department names aligned in sandbox
      store.students = store.students.map((s) =>
        s.departmentId === departmentId ? { ...s, departmentName: record.departmentName } : s
      );
    } else {
      store.departments.push(record);
    }
    writeSandbox(store);
    await appendAudit(
      mode,
      actor,
      existing ? 'UPDATE' : 'CREATE',
      'departments',
      departmentId,
      `${existing ? 'Updated' : 'Created'} department ${record.departmentName} (${code})`
    );
    return record;
  }

  try {
    if (existing) {
      await updateDoc(doc(db, 'departments', departmentId), {
        ...stripUndefined({
          departmentName: record.departmentName,
          departmentCode: record.departmentCode,
          description: record.description,
        }),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(doc(db, 'departments', departmentId), {
        ...stripUndefined({
          departmentId,
          departmentName: record.departmentName,
          departmentCode: record.departmentCode,
          description: record.description,
        }),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await appendAudit(
      mode,
      actor,
      existing ? 'UPDATE' : 'CREATE',
      'departments',
      departmentId,
      `${existing ? 'Updated' : 'Created'} department ${record.departmentName} (${code})`
    );
    return record;
  } catch (err) {
    handleFirestoreError(err, existing ? OperationType.UPDATE : OperationType.CREATE, `departments/${departmentId}`);
  }
}

export async function removeDepartment(
  mode: DataMode,
  actor: UserRecord,
  department: DepartmentRecord
): Promise<void> {
  if (mode === 'sandbox') {
    const store = readSandbox();
    store.departments = store.departments.filter((d) => d.departmentId !== department.departmentId);
    writeSandbox(store);
    await appendAudit(
      mode,
      actor,
      'DELETE',
      'departments',
      department.departmentId,
      `Deleted department ${department.departmentName}`
    );
    return;
  }

  try {
    await deleteDoc(doc(db, 'departments', department.departmentId));
    await appendAudit(
      mode,
      actor,
      'DELETE',
      'departments',
      department.departmentId,
      `Deleted department ${department.departmentName}`
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `departments/${department.departmentId}`);
  }
}

export async function saveStudent(
  mode: DataMode,
  actor: UserRecord,
  recordInput: Omit<StudentRecord, 'createdAt' | 'updatedAt' | 'createdBy'>,
  existing?: StudentRecord
): Promise<StudentRecord> {
  const nowIso = new Date().toISOString();
  const safePhoto =
    mode === 'firebase' && recordInput.profilePhotoUrl?.startsWith('data:')
      ? undefined
      : recordInput.profilePhotoUrl?.trim() || undefined;

  const record: StudentRecord = {
    ...recordInput,
    enrollmentNumber: existing ? existing.enrollmentNumber : recordInput.enrollmentNumber.trim(),
    fullName: recordInput.fullName.trim(),
    profilePhotoUrl: safePhoto,
    course: recordInput.course.trim(),
    semester: recordInput.semester.trim(),
    faceTemplateStatus: recordInput.biometricConsent ? 'Pending Provider' : 'Not Enrolled',
    createdBy: existing?.createdBy || actor.uid,
    createdAt: existing?.createdAt || nowIso,
    updatedAt: nowIso,
  };

  if (mode === 'sandbox') {
    const store = readSandbox();
    if (existing) {
      store.students = store.students.map((s) =>
        s.enrollmentNumber === record.enrollmentNumber ? record : s
      );
    } else {
      store.students.unshift(record);
    }
    writeSandbox(store);
    await appendAudit(
      mode,
      actor,
      existing ? 'UPDATE' : 'CREATE',
      'students',
      record.enrollmentNumber,
      `${existing ? 'Updated' : 'Registered'} student ${record.fullName} (${record.enrollmentNumber})`
    );
    return record;
  }

  try {
    const ref = doc(db, 'students', record.enrollmentNumber);
    if (existing) {
      const updatePayload = stripUndefined({
        fullName: record.fullName,
        profilePhotoUrl: record.profilePhotoUrl,
        rollNumber: record.rollNumber,
        departmentId: record.departmentId,
        departmentName: record.departmentName,
        course: record.course,
        semester: record.semester,
        division: record.division,
        academicYear: record.academicYear,
        admissionYear: record.admissionYear,
        dateOfBirth: record.dateOfBirth,
        gender: record.gender,
        address: record.address,
        mobileNumber: record.mobileNumber,
        email: record.email,
        bloodGroup: record.bloodGroup,
        collegeName: record.collegeName,
        studentId: record.studentId,
        status: record.status,
        biometricConsent: record.biometricConsent,
        faceTemplateStatus: record.faceTemplateStatus,
      });
      await updateDoc(ref, { ...updatePayload, updatedAt: serverTimestamp() });
    } else {
      const createPayload = stripUndefined({
        enrollmentNumber: record.enrollmentNumber,
        fullName: record.fullName,
        profilePhotoUrl: record.profilePhotoUrl,
        rollNumber: record.rollNumber,
        departmentId: record.departmentId,
        departmentName: record.departmentName,
        course: record.course,
        semester: record.semester,
        division: record.division,
        academicYear: record.academicYear,
        admissionYear: record.admissionYear,
        dateOfBirth: record.dateOfBirth,
        gender: record.gender,
        address: record.address,
        mobileNumber: record.mobileNumber,
        email: record.email,
        bloodGroup: record.bloodGroup,
        collegeName: record.collegeName,
        studentId: record.studentId,
        status: record.status,
        biometricConsent: record.biometricConsent,
        faceTemplateStatus: record.faceTemplateStatus,
        createdBy: actor.uid,
      });
      await setDoc(ref, {
        ...createPayload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await appendAudit(
      mode,
      actor,
      existing ? 'UPDATE' : 'CREATE',
      'students',
      record.enrollmentNumber,
      `${existing ? 'Updated' : 'Registered'} student ${record.fullName} (${record.enrollmentNumber})`
    );
    return record;
  } catch (err) {
    handleFirestoreError(
      err,
      existing ? OperationType.UPDATE : OperationType.CREATE,
      `students/${record.enrollmentNumber}`
    );
  }
}

export async function removeStudent(
  mode: DataMode,
  actor: UserRecord,
  student: StudentRecord
): Promise<void> {
  if (mode === 'sandbox') {
    const store = readSandbox();
    store.students = store.students.filter((s) => s.enrollmentNumber !== student.enrollmentNumber);
    writeSandbox(store);
    await appendAudit(
      mode,
      actor,
      'DELETE',
      'students',
      student.enrollmentNumber,
      `Deleted student ${student.fullName} (${student.enrollmentNumber}) and flagged biometric template removal`
    );
    return;
  }

  try {
    await deleteDoc(doc(db, 'students', student.enrollmentNumber));
    await appendAudit(
      mode,
      actor,
      'DELETE',
      'students',
      student.enrollmentNumber,
      `Deleted student ${student.fullName} (${student.enrollmentNumber}) and flagged biometric template removal`
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `students/${student.enrollmentNumber}`);
  }
}

export async function updateUserAccess(
  mode: DataMode,
  actor: UserRecord,
  target: UserRecord,
  patch: { role: UserRole; isActive: boolean; departmentId?: string }
): Promise<UserRecord> {
  const updated: UserRecord = {
    ...target,
    ...patch,
    updatedAt: new Date().toISOString(),
  };

  if (mode === 'sandbox') {
    const store = readSandbox();
    store.users = store.users.map((u) => (u.uid === target.uid ? updated : u));
    writeSandbox(store);
    await appendAudit(
      mode,
      actor,
      'ROLE_CHANGE',
      'users',
      target.uid,
      `Updated ${target.email} role=${patch.role}, active=${patch.isActive}`
    );
    return updated;
  }

  try {
    await updateDoc(doc(db, 'users', target.uid), {
      ...stripUndefined({
        role: patch.role,
        isActive: patch.isActive,
        departmentId: patch.departmentId,
      }),
      updatedAt: serverTimestamp(),
    });
    await appendAudit(
      mode,
      actor,
      'ROLE_CHANGE',
      'users',
      target.uid,
      `Updated ${target.email} role=${patch.role}, active=${patch.isActive}`
    );
    return updated;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${target.uid}`);
  }
}

export async function recordIdentificationLog(
  mode: DataMode,
  actor: UserRecord,
  entry: Omit<IdentificationLogRecord, 'logId' | 'searchedBy' | 'searchedByName' | 'searchDate'>
): Promise<IdentificationLogRecord> {
  const logId = makeUniqueId('log');
  const nowIso = new Date().toISOString();
  const record: IdentificationLogRecord = {
    logId,
    searchedBy: actor.uid,
    searchedByName: actor.fullName,
    searchDate: nowIso,
    ...entry,
  };

  if (mode === 'sandbox') {
    const store = readSandbox();
    store.logs.unshift(record);
    writeSandbox(store);
    return record;
  }

  try {
    const payload = stripUndefined({
      logId: record.logId,
      searchedBy: record.searchedBy,
      searchedByName: record.searchedByName,
      searchMethod: record.searchMethod,
      resultStatus: record.resultStatus,
      matchedEnrollmentNumber: record.matchedEnrollmentNumber,
      imageReference: record.imageReference,
      processingStatus: record.processingStatus,
      notes: record.notes,
    });
    if (typeof record.confidenceScore === 'number') {
      payload.confidenceScore = record.confidenceScore;
    }
    await setDoc(doc(db, 'identification_logs', logId), {
      ...payload,
      searchDate: serverTimestamp(),
    });
    return record;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `identification_logs/${logId}`);
  }
}

export async function loadSandboxSampleDirectory(actor: UserRecord): Promise<void> {
  const store = readSandbox();
  if (store.departments.length > 0 || store.students.length > 0) return;
  const now = new Date().toISOString();
  store.departments = [
    {
      departmentId: 'dept-cs',
      departmentName: 'Computer Science',
      departmentCode: 'CS',
      description: 'Software Engineering, AI, and Computing Systems',
      createdAt: now,
      updatedAt: now,
    },
    {
      departmentId: 'dept-ee',
      departmentName: 'Electrical Engineering',
      departmentCode: 'EE',
      description: 'Power Systems, Embedded Electronics, and Signal Processing',
      createdAt: now,
      updatedAt: now,
    },
    {
      departmentId: 'dept-me',
      departmentName: 'Mechanical Engineering',
      departmentCode: 'ME',
      description: 'Thermodynamics, Robotics, and Manufacturing',
      createdAt: now,
      updatedAt: now,
    },
  ];
  store.students = [
    {
      enrollmentNumber: 'CS2026001',
      fullName: 'Sample Student One',
      departmentId: 'dept-cs',
      departmentName: 'Computer Science',
      course: 'B.Tech Computer Science',
      semester: 'Semester 6',
      division: 'A',
      academicYear: '2025-26',
      admissionYear: '2023',
      email: 'sample.cs001@college.local',
      mobileNumber: '+1-555-0101',
      collegeName: 'Northbridge Institute of Technology',
      studentId: 'NIT-CS-001',
      status: 'Active',
      biometricConsent: true,
      faceTemplateStatus: 'Pending Provider',
      createdBy: actor.uid,
      createdAt: now,
      updatedAt: now,
    },
    {
      enrollmentNumber: 'EE2026002',
      fullName: 'Sample Student Two',
      departmentId: 'dept-ee',
      departmentName: 'Electrical Engineering',
      course: 'B.Tech Electrical',
      semester: 'Semester 4',
      division: 'B',
      academicYear: '2025-26',
      admissionYear: '2024',
      email: 'sample.ee002@college.local',
      mobileNumber: '+1-555-0102',
      collegeName: 'Northbridge Institute of Technology',
      studentId: 'NIT-EE-002',
      status: 'Active',
      biometricConsent: false,
      faceTemplateStatus: 'Not Enrolled',
      createdBy: actor.uid,
      createdAt: now,
      updatedAt: now,
    },
    {
      enrollmentNumber: 'ME2026003',
      fullName: 'Sample Student Three',
      departmentId: 'dept-me',
      departmentName: 'Mechanical Engineering',
      course: 'B.Tech Mechanical',
      semester: 'Semester 2',
      division: 'A',
      academicYear: '2025-26',
      admissionYear: '2025',
      email: 'sample.me003@college.local',
      mobileNumber: '+1-555-0103',
      collegeName: 'Northbridge Institute of Technology',
      studentId: 'NIT-ME-003',
      status: 'Active',
      biometricConsent: true,
      faceTemplateStatus: 'Pending Provider',
      createdBy: actor.uid,
      createdAt: now,
      updatedAt: now,
    },
  ];
  writeSandbox(store);
}

export async function seedManavSolankiRecord(
  mode: DataMode,
  actor: UserRecord,
  existingDepartments: DepartmentRecord[],
  existingStudents: StudentRecord[]
): Promise<{ departmentCreated: boolean; studentSaved: boolean }> {
  const existingDept = existingDepartments.find(
    (d) => d.departmentCode.toUpperCase() === 'MCA' || d.departmentName.toUpperCase() === 'MCA'
  );
  const existingStudent = existingStudents.find((s) => s.enrollmentNumber === '260441050');

  let deptId = existingDept?.departmentId ?? 'dept-mca';
  let deptName = existingDept?.departmentName ?? 'MCA';
  let departmentCreated = false;

  if (!existingDept) {
    const nowIso = new Date().toISOString();
    if (mode === 'sandbox') {
      const store = readSandbox();
      store.departments.push({
        departmentId: deptId,
        departmentName: 'MCA',
        departmentCode: 'MCA',
        courseName: 'Master of Computer Applications',
        isActive: true,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
      writeSandbox(store);
      await appendAudit(mode, actor, 'CREATE', 'departments', deptId, 'Created department MCA');
      departmentCreated = true;
    } else {
      const deptRef = doc(db, 'departments', deptId);
      let deptAlreadyExists = false;
      try {
        const deptSnap = await getDoc(deptRef);
        if (deptSnap.exists()) {
          deptAlreadyExists = true;
          const d = deptSnap.data();
          if (d.departmentName) {
            deptName = String(d.departmentName);
          }
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.GET, `departments/${deptId}`);
      }

      if (!deptAlreadyExists) {
        try {
          await setDoc(deptRef, {
            departmentId: deptId,
            departmentName: 'MCA',
            departmentCode: 'MCA',
            courseName: 'Master of Computer Applications',
            isActive: true,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, `departments/${deptId}`);
        }
        await appendAudit(mode, actor, 'CREATE', 'departments', deptId, 'Created department MCA');
        departmentCreated = true;
      }
    }
  }

  let resolvedExistingStudent = existingStudent;
  if (mode === 'firebase' && !resolvedExistingStudent) {
    try {
      const studentSnap = await getDoc(doc(db, 'students', '260441050'));
      if (studentSnap.exists()) {
        const d = studentSnap.data();
        resolvedExistingStudent = {
          enrollmentNumber: String(d.enrollmentNumber),
          fullName: String(d.fullName),
          profilePhotoUrl: d.profilePhotoUrl ? String(d.profilePhotoUrl) : undefined,
          rollNumber: d.rollNumber ? String(d.rollNumber) : undefined,
          departmentId: String(d.departmentId),
          departmentName: String(d.departmentName),
          course: String(d.course),
          semester: String(d.semester),
          status: d.status as StudentRecord['status'],
          biometricConsent: Boolean(d.biometricConsent),
          faceTemplateStatus: d.faceTemplateStatus as StudentRecord['faceTemplateStatus'],
          createdBy: String(d.createdBy),
          createdAt: toIso(d.createdAt),
          updatedAt: toIso(d.updatedAt),
        };
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, 'students/260441050');
    }
  }

  await saveStudent(
    mode,
    actor,
    {
      enrollmentNumber: '260441050',
      fullName: 'Manav Solanki',
      rollNumber: '42',
      profilePhotoUrl: '/assets/aistudio/Passport_Photo1_ce975c78.png',
      departmentId: deptId,
      departmentName: deptName,
      course: 'Master of Computer Applications',
      semester: '2',
      status: 'Active',
      biometricConsent: false,
      faceTemplateStatus: 'Not Enrolled',
    },
    resolvedExistingStudent
  );

  return { departmentCreated, studentSaved: true };
}

export function clearSandboxData(): void {
  localStorage.removeItem(SANDBOX_KEY);
}

export function logExportAudit(
  mode: DataMode,
  actor: UserRecord,
  count: number
): Promise<AuditLogRecord> {
  return appendAudit(
    mode,
    actor,
    'EXPORT',
    'students',
    'csv-export',
    `Exported ${count} student record(s) to CSV`
  );
}
