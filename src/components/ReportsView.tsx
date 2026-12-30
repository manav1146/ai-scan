import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type {
  DepartmentRecord,
  IdentificationLogRecord,
  StudentRecord,
} from '../types/models';
import {
  buildDepartmentDistribution,
  buildSemesterDistribution,
} from '../utils/validation';

interface ReportsViewProps {
  students: StudentRecord[];
  departments: DepartmentRecord[];
  logs: IdentificationLogRecord[];
}

const PIE_COLORS = ['#0F2B5B', '#0284C7', '#38BDF8', '#64748B', '#F59E0B', '#DC2626'];

export function ReportsView({ students, departments, logs }: ReportsViewProps) {
  const deptData = buildDepartmentDistribution(departments, students);
  const semData = buildSemesterDistribution(students);

  const outcomeCounts = new Map<string, number>();
  for (const log of logs) {
    const label = log.resultStatus.replaceAll('_', ' ');
    outcomeCounts.set(label, (outcomeCounts.get(label) ?? 0) + 1);
  }
  const outcomeData = Array.from(outcomeCounts.entries()).map(([name, value]) => ({ name, value }));

  const consentedCount = students.filter((s) => s.biometricConsent).length;
  const activeCount = students.filter((s) => s.status === 'Active').length;

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
          Reports & analytics
        </h2>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
          Live enrollment totals, consent coverage, and identification activity breakdowns.
        </p>
      </div>

      {/* Summary Metrics */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <SummaryCard label="Registered Students" value={students.length} />
        <SummaryCard label="Active Status" value={activeCount} />
        <SummaryCard label="Consent Recorded" value={consentedCount} />
        <SummaryCard label="Logged Searches" value={logs.length} />
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 mb-4">
            Department-wise students
          </h3>
          {deptData.length === 0 ? (
            <EmptyChart message="Add departments and students to populate this report." />
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={deptData} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" opacity={0.45} />
                  <XAxis dataKey="code" tick={{ fontSize: 12, fill: '#64748b' }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#64748b' }} />
                  <Tooltip contentStyle={{ backgroundColor: '#0f172a', border: 'none', borderRadius: 8, color: '#f8fafc', fontSize: 12 }} />
                  <Bar dataKey="count" name="Students" fill="#0F2B5B" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 mb-4">
            Semester-wise students
          </h3>
          {semData.length === 0 ? (
            <EmptyChart message="Register student records to view semester counts." />
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={semData} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" opacity={0.45} />
                  <XAxis dataKey="semester" tick={{ fontSize: 11, fill: '#64748b' }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#64748b' }} />
                  <Tooltip contentStyle={{ backgroundColor: '#0f172a', border: 'none', borderRadius: 8, color: '#f8fafc', fontSize: 12 }} />
                  <Bar dataKey="count" name="Students" fill="#0284C7" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>
      </div>

      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
        <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 mb-4">
          Identification activity breakdown
        </h3>
        {outcomeData.length === 0 ? (
          <EmptyChart message="Perform identification checks or lookups to inspect outcome distributions." />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-center">
            <div className="h-60 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={outcomeData}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={52}
                    outerRadius={88}
                    paddingAngle={2}
                  >
                    {outcomeData.map((entry, idx) => (
                      <Cell key={entry.name} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <ul className="space-y-2.5 text-sm">
              {outcomeData.map((item, idx) => (
                <li key={item.name} className="flex items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-2">
                  <span className="flex items-center gap-2.5 text-slate-700 dark:text-slate-300">
                    <span
                      className="w-3 h-3 rounded-sm shrink-0"
                      style={{ backgroundColor: PIE_COLORS[idx % PIE_COLORS.length] }}
                      aria-hidden="true"
                    />
                    {item.name}
                  </span>
                  <span className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    {item.value}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>
    </div>
  );
}

function SummaryCard({ label, value }: { label: string; value: number }) {
  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
      <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{label}</p>
      <p className="text-3xl font-bold text-slate-900 dark:text-white mt-2 tabular-nums">{value}</p>
    </div>
  );
}

function EmptyChart({ message }: { message: string }) {
  return (
    <div className="h-52 flex items-center justify-center border border-dashed border-slate-200 dark:border-slate-700 rounded-lg p-6 text-center text-xs text-slate-500 dark:text-slate-400">
      {message}
    </div>
  );
}
