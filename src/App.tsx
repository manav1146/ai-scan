import { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import { AppShell } from './components/AppShell';
import { DashboardView } from './components/DashboardView';
import { DepartmentsView } from './components/DepartmentsView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { HistoryView } from './components/HistoryView';
import { IdentifyView } from './components/IdentifyView';
import { LoginScreen } from './components/LoginScreen';
import { ReportsView } from './components/ReportsView';
import { SettingsView } from './components/SettingsView';
import { SplashScreen } from './components/SplashScreen';
import { StudentDatabaseView } from './components/StudentDatabaseView';
import { StudentProfileView } from './components/StudentProfileView';
import { UsersView } from './components/UsersView';
import { auth, testFirestoreConnection } from './firebase/config';
import {
  clearSandboxData,
  ensureUserProfile,
  loadAllData,
  loadSandboxSampleDirectory,
  logExportAudit,
  recordIdentificationLog,
  removeDepartment,
  removeStudent,
  saveDepartment,
  saveStudent,
  seedManavSolankiRecord,
  updateUserAccess,
} from './services/dataService';
import type {
  AppRoute,
  AuditLogRecord,
  DataMode,
  DepartmentRecord,
  IdentificationLogRecord,
  StudentRecord,
  UserRecord,
  UserRole,
} from './types/models';

const THEME_STORAGE_KEY = 'smart_college_dark_mode';
const BIOMETRIC_STORAGE_KEY = 'smart_college_biometric_enabled';

function AppContent() {
  const skipSplashInitially =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('autostart') === '1';

  const [showSplash, setShowSplash] = useState(!skipSplashInitially);
  const [authReady, setAuthReady] = useState(false);
  const [mode, setMode] = useState<DataMode>('firebase');
  const [user, setUser] = useState<UserRecord | null>(null);
  const [route, setRoute] = useState<AppRoute>('dashboard');
  const [identifyTab, setIdentifyTab] = useState<'camera' | 'gallery' | 'enrollment'>('camera');
  const [selectedStudent, setSelectedStudent] = useState<StudentRecord | null>(null);
  const [editingStudentExternal, setEditingStudentExternal] = useState<StudentRecord | null>(null);
  const [openAddModalTrigger, setOpenAddModalTrigger] = useState(0);

  const [darkMode, setDarkMode] = useState(() => {
    try {
      return localStorage.getItem(THEME_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });

  const [biometricEnabled, setBiometricEnabled] = useState(() => {
    try {
      const saved = localStorage.getItem(BIOMETRIC_STORAGE_KEY);
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });

  const [departments, setDepartments] = useState<DepartmentRecord[]>([]);
  const [students, setStudents] = useState<StudentRecord[]>([]);
  const [users, setUsers] = useState<UserRecord[]>([]);
  const [logs, setLogs] = useState<IdentificationLogRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);
  const [dataLoading, setDataLoading] = useState(false);
  const [dataError, setDataError] = useState('');

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, String(darkMode));
    } catch {
      // ignore storage errors
    }
  }, [darkMode]);

  useEffect(() => {
    try {
      localStorage.setItem(BIOMETRIC_STORAGE_KEY, String(biometricEnabled));
    } catch {
      // ignore storage errors
    }
  }, [biometricEnabled]);

  useEffect(() => {
    testFirestoreConnection();
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      if (fbUser) {
        try {
          const profile = await ensureUserProfile({
            uid: fbUser.uid,
            email: fbUser.email,
            displayName: fbUser.displayName,
            emailVerified: fbUser.emailVerified,
          });
          setMode('firebase');
          setUser(profile);
          setShowSplash(false);
        } catch (err) {
          console.error('Failed to resolve user profile:', err);
          setDataError(
            'Unable to verify your staff profile in Cloud Firestore. Check your email verification or contact an administrator.'
          );
          setUser(null);
        }
      } else {
        setUser((prev) => (prev?.uid.startsWith('sandbox-') ? prev : null));
      }
      setAuthReady(true);
    });
    return unsub;
  }, []);

  const refreshData = useCallback(async (activeMode: DataMode, activeUser: UserRecord) => {
    setDataLoading(true);
    setDataError('');
    try {
      const snapshot = await loadAllData(activeMode, activeUser);
      setDepartments(snapshot.departments);
      setStudents(snapshot.students);
      setUsers(snapshot.users);
      setLogs(snapshot.logs);
      setAuditLogs(snapshot.auditLogs);
      setSelectedStudent((current) =>
        current
          ? snapshot.students.find((s) => s.enrollmentNumber === current.enrollmentNumber) ?? null
          : null
      );
    } catch (err) {
      let readable = 'Unable to load records from the database.';
      if (err instanceof Error) {
        try {
          const parsed = JSON.parse(err.message) as { error?: string };
          readable = parsed.error || err.message;
        } catch {
          readable = err.message;
        }
      }
      setDataError(readable);
    } finally {
      setDataLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!user) return;
    refreshData(mode, user);
  }, [user, mode, refreshData]);

  function handleEnterSandbox(role: UserRole) {
    const now = new Date().toISOString();
    const sandboxUser: UserRecord = {
      uid: role === 'admin' ? 'sandbox-admin-01' : 'sandbox-staff-01',
      fullName: role === 'admin' ? 'Dr. Registrar (Sandbox)' : 'Campus Desk Officer (Sandbox)',
      email: role === 'admin' ? 'admin@college.local' : 'desk.officer@college.local',
      role,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    };
    setMode('sandbox');
    setUser(sandboxUser);
    setRoute('dashboard');
    setShowSplash(false);
  }

  async function handleSignOut() {
    if (mode === 'firebase') {
      await signOut(auth);
    }
    setUser(null);
    setDepartments([]);
    setStudents([]);
    setUsers([]);
    setLogs([]);
    setAuditLogs([]);
    setSelectedStudent(null);
    setRoute('dashboard');
  }

  if (showSplash) {
    return <SplashScreen onContinue={() => setShowSplash(false)} />;
  }

  if (!authReady && !user) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950">
        <div className="w-8 h-8 rounded-full border-2 border-[#0F2B5B] border-t-transparent animate-spin" aria-label="Loading session" />
      </div>
    );
  }

  if (!user) {
    return (
      <LoginScreen
        darkMode={darkMode}
        onToggleDarkMode={() => setDarkMode((d) => !d)}
        onEnterSandbox={handleEnterSandbox}
      />
    );
  }

  const isAdmin = user.role === 'admin';

  return (
    <AppShell
      user={user}
      mode={mode}
      route={route}
      darkMode={darkMode}
      onNavigate={(nextRoute) => {
        if ((nextRoute === 'departments' || nextRoute === 'users' || nextRoute === 'reports') && !isAdmin) {
          setRoute('dashboard');
          return;
        }
        setRoute(nextRoute);
      }}
      onToggleDarkMode={() => setDarkMode((d) => !d)}
      onSignOut={handleSignOut}
    >
      {dataError && (
        <div role="alert" className="mb-6 rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-sm text-red-700 dark:text-red-300 flex items-center justify-between gap-4">
          <span>{dataError}</span>
          <button
            type="button"
            onClick={() => refreshData(mode, user)}
            className="text-xs font-semibold underline shrink-0"
          >
            Retry
          </button>
        </div>
      )}

      {dataLoading && students.length === 0 && departments.length === 0 ? (
        <div className="space-y-4">
          <div className="h-24 rounded-xl bg-slate-200/70 dark:bg-slate-800/70 animate-pulse" />
          <div className="h-64 rounded-xl bg-slate-200/70 dark:bg-slate-800/70 animate-pulse" />
        </div>
      ) : (
        <>
          {route === 'dashboard' && (
            <DashboardView
              user={user}
              mode={mode}
              students={students}
              departments={departments}
              users={users}
              logs={logs}
              onNavigate={setRoute}
              onOpenIdentifyTab={(tab) => {
                setIdentifyTab(tab);
                setRoute('identify');
              }}
              onOpenAddStudent={() => {
                setRoute('students');
                setOpenAddModalTrigger((n) => n + 1);
              }}
              onSelectStudent={(student) => {
                setSelectedStudent(student);
                setRoute('student_profile');
              }}
              onLoadSandboxSamples={async () => {
                await loadSandboxSampleDirectory(user);
                await refreshData(mode, user);
              }}
              onSeedManavRecord={async () => {
                await seedManavSolankiRecord(mode, user, departments, students);
                await refreshData(mode, user);
              }}
            />
          )}

          {route === 'identify' && (
            <IdentifyView
              initialTab={identifyTab}
              biometricEnabled={biometricEnabled}
              students={students}
              onSelectStudent={(student) => {
                setSelectedStudent(student);
                setRoute('student_profile');
              }}
              onLogIdentification={async (entry) => {
                await recordIdentificationLog(mode, user, entry);
                await refreshData(mode, user);
              }}
              onOpenSettings={() => setRoute('settings')}
            />
          )}

          {route === 'students' && (
            <StudentDatabaseView
              mode={mode}
              user={user}
              students={students}
              departments={departments}
              openAddModalTrigger={openAddModalTrigger}
              editingStudentExternal={editingStudentExternal}
              onClearExternalEdit={() => setEditingStudentExternal(null)}
              onSaveStudent={async (data, existing) => {
                await saveStudent(mode, user, data, existing);
                await refreshData(mode, user);
              }}
              onDeleteStudent={async (student) => {
                await removeStudent(mode, user, student);
                await refreshData(mode, user);
              }}
              onSelectStudent={(student) => {
                setSelectedStudent(student);
                setRoute('student_profile');
              }}
              onExportAudit={async (count) => {
                await logExportAudit(mode, user, count);
                await refreshData(mode, user);
              }}
              onSeedManavRecord={async () => {
                await seedManavSolankiRecord(mode, user, departments, students);
                await refreshData(mode, user);
              }}
            />
          )}

          {route === 'student_profile' && selectedStudent && (
            <StudentProfileView
              student={selectedStudent}
              user={user}
              onBack={() => setRoute('students')}
              onEdit={(student) => {
                setEditingStudentExternal(student);
                setRoute('students');
              }}
              onDelete={async (student) => {
                await removeStudent(mode, user, student);
                setSelectedStudent(null);
                setRoute('students');
                await refreshData(mode, user);
              }}
              onTemplateChanged={async (student, enrolled) => {
                await saveStudent(
                  mode,
                  user,
                  {
                    enrollmentNumber: student.enrollmentNumber,
                    fullName: student.fullName,
                    profilePhotoUrl: student.profilePhotoUrl,
                    rollNumber: student.rollNumber,
                    departmentId: student.departmentId,
                    departmentName: student.departmentName,
                    course: student.course,
                    semester: student.semester,
                    division: student.division,
                    academicYear: student.academicYear,
                    admissionYear: student.admissionYear,
                    dateOfBirth: student.dateOfBirth,
                    gender: student.gender,
                    address: student.address,
                    mobileNumber: student.mobileNumber,
                    email: student.email,
                    bloodGroup: student.bloodGroup,
                    collegeName: student.collegeName,
                    studentId: student.studentId,
                    status: student.status,
                    biometricConsent: enrolled,
                    faceTemplateStatus: enrolled ? 'Enrolled' : 'Not Enrolled',
                  },
                  student
                );
                await refreshData(mode, user);
              }}
            />
          )}

          {route === 'departments' && isAdmin && (
            <DepartmentsView
              departments={departments}
              students={students}
              onSaveDepartment={async (data, existing) => {
                await saveDepartment(mode, user, data, existing);
                await refreshData(mode, user);
              }}
              onDeleteDepartment={async (department) => {
                await removeDepartment(mode, user, department);
                await refreshData(mode, user);
              }}
            />
          )}

          {route === 'users' && isAdmin && (
            <UsersView
              currentUser={user}
              users={users}
              departments={departments}
              onUpdateAccess={async (target, patch) => {
                await updateUserAccess(mode, user, target, patch);
                await refreshData(mode, user);
              }}
            />
          )}

          {route === 'history' && (
            <HistoryView user={user} logs={logs} auditLogs={auditLogs} />
          )}

          {route === 'reports' && isAdmin && (
            <ReportsView students={students} departments={departments} logs={logs} />
          )}

          {route === 'settings' && (
            <SettingsView
              user={user}
              mode={mode}
              darkMode={darkMode}
              biometricEnabled={biometricEnabled}
              students={students}
              onToggleDarkMode={() => setDarkMode((d) => !d)}
              onToggleBiometric={() => setBiometricEnabled((b) => !b)}
              onResetSandbox={async () => {
                clearSandboxData();
                await refreshData(mode, user);
              }}
              onTemplateChanged={async (enrollmentNumber, enrolled) => {
                const target = students.find((s) => s.enrollmentNumber === enrollmentNumber);
                if (!target) return;
                await saveStudent(
                  mode,
                  user,
                  {
                    enrollmentNumber: target.enrollmentNumber,
                    fullName: target.fullName,
                    profilePhotoUrl: target.profilePhotoUrl,
                    rollNumber: target.rollNumber,
                    departmentId: target.departmentId,
                    departmentName: target.departmentName,
                    course: target.course,
                    semester: target.semester,
                    division: target.division,
                    academicYear: target.academicYear,
                    admissionYear: target.admissionYear,
                    dateOfBirth: target.dateOfBirth,
                    gender: target.gender,
                    address: target.address,
                    mobileNumber: target.mobileNumber,
                    email: target.email,
                    bloodGroup: target.bloodGroup,
                    collegeName: target.collegeName,
                    studentId: target.studentId,
                    status: target.status,
                    biometricConsent: enrolled,
                    faceTemplateStatus: enrolled ? 'Enrolled' : 'Not Enrolled',
                  },
                  target
                );
                await refreshData(mode, user);
              }}
            />
          )}
        </>
      )}
    </AppShell>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppContent />
    </ErrorBoundary>
  );
}
