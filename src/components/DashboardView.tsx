import { useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  BarChart3,
  Camera,
  Database,
  FileSpreadsheet,
  Search,
  Upload,
  UserPlus,
} from 'lucide-react';
import type {
  AppRoute,
  DataMode,
  DepartmentRecord,
  IdentificationLogRecord,
  StudentRecord,
  UserRecord,
} from '../types/models';
import { buildDepartmentDistribution, formatReadableDateTime } from '../utils/validation';

interface DashboardViewProps {
  user: UserRecord;
  mode: DataMode;
  students: StudentRecord[];
  departments: DepartmentRecord[];
  users: UserRecord[];
  logs: IdentificationLogRecord[];
  onNavigate: (route: AppRoute) => void;
  onOpenIdentifyTab: (tab: 'camera' | 'gallery' | 'enrollment') => void;
  onOpenAddStudent: () => void;
  onSelectStudent: (student: StudentRecord) => void;
  onLoadSandboxSamples: () => void;
  onSeedManavRecord?: () => Promise<void>;
}

const RESULT_LABELS: Record<IdentificationLogRecord['resultStatus'], string> = {
  MATCH_FOUND: 'Match found',
  LOW_CONFIDENCE: 'Low confidence',
  MULTIPLE_POSSIBLE_MATCHES: 'Needs review',
  NO_MATCH_FOUND: 'No match',
  NO_FACE_DETECTED: 'No face detected',
  PROVIDER_NOT_CONFIGURED: 'Pre-check only',
  PROCESSING_ERROR: 'Error',
};

export function DashboardView({
  user,
  mode,
  students,
  departments,
  users,
  logs,
  onNavigate,
  onOpenIdentifyTab,
  onOpenAddStudent,
  onSelectStudent,
  onLoadSandboxSamples,
  onSeedManavRecord,
}: DashboardViewProps) {
  const isAdmin = user.role === 'admin';
  const [seedingManav, setSeedingManav] = useState(false);
  const [seedMessage, setSeedMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const deptChartData = buildDepartmentDistribution(departments, students).slice(0, 8);
  const recentStudents = students.slice(0, 5);
  const recentLogs = logs.slice(0, 6);

  return (
    <div className="space-y-8">
      {/* Greeting & Primary Context */}
      <section className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            {isAdmin ? 'Administrator overview' : 'Identification desk'}
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Signed in as {user.fullName} · {isAdmin ? 'Full database & audit access' : 'Authorized lookup access'}
          </p>
        </div>

        {mode === 'firebase' && isAdmin && onSeedManavRecord && !students.some((s) => s.enrollmentNumber === '260441050') && (
          <button
            type="button"
            disabled={seedingManav}
            onClick={async () => {
              setSeedingManav(true);
              setSeedMessage(null);
              try {
                await onSeedManavRecord();
                setSeedMessage({ kind: 'ok', text: 'Inserted MCA department and Manav Solanki (260441050).' });
              } catch (err) {
                let readable = 'Unable to insert MCA and Manav Solanki into Firestore.';
                if (err instanceof Error) {
                  try {
                    const parsed = JSON.parse(err.message) as { error?: string };
                    readable = parsed.error || err.message;
                  } catch {
                    readable = err.message;
                  }
                }
                setSeedMessage({ kind: 'error', text: readable });
              } finally {
                setSeedingManav(false);
              }
            }}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg border border-sky-200 dark:border-sky-800 bg-sky-50 hover:bg-sky-100 dark:bg-sky-950/40 dark:hover:bg-sky-950/70 text-[#0F2B5B] dark:text-sky-300 text-xs font-semibold disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
          >
            <UserPlus className="w-4 h-4" />
            {seedingManav ? 'Inserting…' : 'Insert MCA & Manav Solanki'}
          </button>
        )}

        {mode === 'sandbox' && isAdmin && students.length === 0 && departments.length === 0 && (
          <button
            type="button"
            onClick={onLoadSandboxSamples}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg border border-sky-200 dark:border-sky-800 bg-sky-50 hover:bg-sky-100 dark:bg-sky-950/40 dark:hover:bg-sky-950/70 text-[#0F2B5B] dark:text-sky-300 text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
          >
            <FileSpreadsheet className="w-4 h-4" />
            Load 3 Sample Records
          </button>
        )}
      </section>

      {seedMessage && (
        <div
          role={seedMessage.kind === 'error' ? 'alert' : 'status'}
          className={`rounded-xl border px-4 py-3 text-sm ${
            seedMessage.kind === 'error'
              ? 'border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300'
              : 'border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200'
          }`}
        >
          {seedMessage.text}
        </div>
      )}

      {/* KPI Metrics Row */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Total Students
          </p>
          <p className="text-3xl font-bold tracking-tight text-slate-900 dark:text-white mt-2 tabular-nums">
            {students.length}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
            {students.filter((s) => s.status === 'Active').length} active enrolled
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Departments
          </p>
          <p className="text-3xl font-bold tracking-tight text-slate-900 dark:text-white mt-2 tabular-nums">
            {departments.length}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Academic units configured
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {isAdmin ? 'Authorized Staff' : 'Consented Profiles'}
          </p>
          <p className="text-3xl font-bold tracking-tight text-slate-900 dark:text-white mt-2 tabular-nums">
            {isAdmin
              ? users.filter((u) => u.isActive).length
              : students.filter((s) => s.biometricConsent).length}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            {isAdmin ? `${users.length} total accounts` : 'Biometric consent recorded'}
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Total Searches
          </p>
          <p className="text-3xl font-bold tracking-tight text-slate-900 dark:text-white mt-2 tabular-nums">
            {logs.length}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
            {logs.filter((l) => l.resultStatus === 'MATCH_FOUND').length} confirmed matches
          </p>
        </div>
      </section>

      {/* Quick Actions */}
      <section>
        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3">
          Quick actions
        </h3>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {isAdmin && (
            <button
              type="button"
              onClick={onOpenAddStudent}
              className="flex flex-col items-start gap-2.5 p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-[#0284C7] dark:hover:border-sky-500 text-left transition-colors"
            >
              <UserPlus className="w-5 h-5 text-[#0F2B5B] dark:text-sky-400" />
              <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Add Student
              </span>
            </button>
          )}
          <button
            type="button"
            onClick={() => onOpenIdentifyTab('camera')}
            className="flex flex-col items-start gap-2.5 p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-[#0284C7] dark:hover:border-sky-500 text-left transition-colors"
          >
            <Camera className="w-5 h-5 text-[#0F2B5B] dark:text-sky-400" />
            <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              Scan Student
            </span>
          </button>
          <button
            type="button"
            onClick={() => onOpenIdentifyTab('gallery')}
            className="flex flex-col items-start gap-2.5 p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-[#0284C7] dark:hover:border-sky-500 text-left transition-colors"
          >
            <Upload className="w-5 h-5 text-[#0F2B5B] dark:text-sky-400" />
            <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              Upload Photo
            </span>
          </button>
          <button
            type="button"
            onClick={() => onOpenIdentifyTab('enrollment')}
            className="flex flex-col items-start gap-2.5 p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-[#0284C7] dark:hover:border-sky-500 text-left transition-colors"
          >
            <Search className="w-5 h-5 text-[#0F2B5B] dark:text-sky-400" />
            <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              Search Student
            </span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('students')}
            className="flex flex-col items-start gap-2.5 p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-[#0284C7] dark:hover:border-sky-500 text-left transition-colors"
          >
            <Database className="w-5 h-5 text-[#0F2B5B] dark:text-sky-400" />
            <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              {isAdmin ? 'Manage Database' : 'Student Directory'}
            </span>
          </button>
          {isAdmin && (
            <button
              type="button"
              onClick={() => onNavigate('reports')}
              className="flex flex-col items-start gap-2.5 p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-[#0284C7] dark:hover:border-sky-500 text-left transition-colors"
            >
              <BarChart3 className="w-5 h-5 text-[#0F2B5B] dark:text-sky-400" />
              <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                View Reports
              </span>
            </button>
          )}
        </div>
      </section>

      {/* Main Split Panels */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Department Enrollment Chart */}
        <section className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col">
          <div className="flex items-center justify-between gap-4 mb-5">
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Students by department
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Current registered enrollment distribution
              </p>
            </div>
            {isAdmin && (
              <button
                type="button"
                onClick={() => onNavigate('departments')}
                className="text-xs font-semibold text-[#0284C7] dark:text-sky-400 hover:underline whitespace-nowrap"
              >
                Manage departments
              </button>
            )}
          </div>

          {deptChartData.length === 0 ? (
            <div className="flex-1 min-h-56 flex flex-col items-center justify-center text-center border border-dashed border-slate-200 dark:border-slate-700 rounded-lg p-6">
              <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                No departments registered yet
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-xs">
                {isAdmin
                  ? 'Create academic departments before registering or importing student records.'
                  : 'Ask an administrator to configure academic departments.'}
              </p>
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => onNavigate('departments')}
                  className="mt-4 px-4 py-2 rounded-lg bg-[#0F2B5B] dark:bg-sky-500 text-white dark:text-slate-950 text-xs font-semibold hover:bg-[#173a77] dark:hover:bg-sky-400 transition-colors"
                >
                  Add First Department
                </button>
              )}
            </div>
          ) : (
            <div className="h-64 w-full mt-auto">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={deptChartData} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" opacity={0.45} />
                  <XAxis dataKey="code" tick={{ fontSize: 12, fill: '#64748b' }} />
                  <YAxis allowDecimals={false} domain={[0, (max: number) => Math.max(2, max + 1)]} tick={{ fontSize: 12, fill: '#64748b' }} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0f172a',
                      border: 'none',
                      borderRadius: '8px',
                      color: '#f8fafc',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="count" name="Students" fill="#0F2B5B" maxBarSize={68} radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        {/* Recent Identification Activity */}
        <section className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col">
          <div className="flex items-center justify-between gap-4 mb-4">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Recent activity
            </h3>
            <button
              type="button"
              onClick={() => onNavigate('history')}
              className="text-xs font-semibold text-[#0284C7] dark:text-sky-400 hover:underline whitespace-nowrap"
            >
              View all
            </button>
          </div>

          {recentLogs.length === 0 ? (
            <div className="flex-1 min-h-48 flex flex-col items-center justify-center text-center border border-dashed border-slate-200 dark:border-slate-700 rounded-lg px-4 py-8">
              <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                No identification searches logged
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Camera captures, photo checks, and enrollment lookups appear here automatically.
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {recentLogs.map((log) => (
                <li key={log.logId} className="py-3 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                      {RESULT_LABELS[log.resultStatus]}
                      {log.matchedEnrollmentNumber ? ` · ${log.matchedEnrollmentNumber}` : ''}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                      {log.searchedByName} · {log.searchMethod} · {formatReadableDateTime(log.searchDate)}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* Recently Added Students */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
        <div className="flex items-center justify-between gap-4 mb-4">
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Recently added students
          </h3>
          <button
            type="button"
            onClick={() => onNavigate('students')}
            className="text-xs font-semibold text-[#0284C7] dark:text-sky-400 hover:underline whitespace-nowrap"
          >
            Open directory
          </button>
        </div>

        {recentStudents.length === 0 ? (
          <div className="py-8 text-center border border-dashed border-slate-200 dark:border-slate-700 rounded-lg px-4">
            <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
              Student database is empty
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              {isAdmin
                ? 'Register students individually or bulk import records from CSV.'
                : 'No student records have been published yet.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 pr-4">Enrollment ID</th>
                  <th className="py-2.5 pr-4">Student</th>
                  <th className="py-2.5 pr-4">Roll No.</th>
                  <th className="py-2.5 pr-4">Department</th>
                  <th className="py-2.5 pr-4">Semester</th>
                  <th className="py-2.5">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                {recentStudents.map((student) => (
                  <tr
                    key={student.enrollmentNumber}
                    className="hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
                  >
                    <td className="py-3 pr-4 font-mono text-xs text-[#0F2B5B] dark:text-sky-400 tabular-nums whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onSelectStudent(student)}
                        className="hover:underline font-semibold"
                      >
                        {student.enrollmentNumber}
                      </button>
                    </td>
                    <td className="py-3 pr-4 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onSelectStudent(student)}
                        className="flex items-center gap-2.5 text-left group"
                      >
                        <div className="w-8 h-8 rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 bg-[#0F2B5B] text-white flex items-center justify-center shrink-0">
                          {student.profilePhotoUrl ? (
                            <img
                              src={student.profilePhotoUrl}
                              alt={student.fullName}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <span className="text-[11px] font-bold">
                              {student.fullName
                                .split(/\s+/)
                                .slice(0, 2)
                                .map((p) => p[0]?.toUpperCase() ?? '')
                                .join('') || 'ST'}
                            </span>
                          )}
                        </div>
                        <span className="font-medium text-slate-900 dark:text-slate-100 group-hover:underline">
                          {student.fullName}
                        </span>
                      </button>
                    </td>
                    <td className="py-3 pr-4 font-mono text-xs text-slate-600 dark:text-slate-400 tabular-nums whitespace-nowrap">
                      {student.rollNumber || '—'}
                    </td>
                    <td className="py-3 pr-4 text-slate-600 dark:text-slate-400">
                      {student.departmentName}
                    </td>
                    <td className="py-3 pr-4 text-slate-600 dark:text-slate-400 tabular-nums">
                      {student.semester}
                    </td>
                    <td className="py-3 text-slate-600 dark:text-slate-400">
                      {student.status}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
