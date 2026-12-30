import { useMemo, useState } from 'react';
import type { AuditLogRecord, IdentificationLogRecord, UserRecord } from '../types/models';
import { filterLogsByRange, formatReadableDateTime, type HistoryRange } from '../utils/validation';

interface HistoryViewProps {
  user: UserRecord;
  logs: IdentificationLogRecord[];
  auditLogs: AuditLogRecord[];
}

const RANGE_OPTIONS: Array<{ id: HistoryRange; label: string }> = [
  { id: 'all', label: 'All Time' },
  { id: 'today', label: 'Today' },
  { id: '7d', label: 'Last 7 Days' },
  { id: '30d', label: 'Last 30 Days' },
];

export function HistoryView({ user, logs, auditLogs }: HistoryViewProps) {
  const isAdmin = user.role === 'admin';
  const [range, setRange] = useState<HistoryRange>('all');
  const [viewMode, setViewMode] = useState<'searches' | 'audit'>('searches');

  const filteredLogs = useMemo(() => filterLogsByRange(logs, range), [logs, range]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            {viewMode === 'searches' ? 'Search history' : 'Administrative audit logs'}
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            {isAdmin
              ? 'Review all campus identification attempts and administrative mutations.'
              : 'Review identification lookups performed under your staff account.'}
          </p>
        </div>

        {isAdmin && (
          <div className="inline-flex p-1 rounded-lg bg-slate-200/70 dark:bg-slate-800 self-start">
            <button
              type="button"
              onClick={() => setViewMode('searches')}
              className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                viewMode === 'searches'
                  ? 'bg-white dark:bg-slate-900 text-[#0F2B5B] dark:text-sky-400 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Identification Logs
            </button>
            <button
              type="button"
              onClick={() => setViewMode('audit')}
              className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                viewMode === 'audit'
                  ? 'bg-white dark:bg-slate-900 text-[#0F2B5B] dark:text-sky-400 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Admin Audit Trail
            </button>
          </div>
        )}
      </div>

      {viewMode === 'searches' ? (
        <>
          <div className="flex flex-wrap gap-2">
            {RANGE_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setRange(opt.id)}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap ${
                  range === opt.id
                    ? 'bg-[#0F2B5B] border-[#0F2B5B] text-white dark:bg-sky-500 dark:border-sky-500 dark:text-slate-950'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-slate-300'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            {filteredLogs.length === 0 ? (
              <div className="p-12 text-center">
                <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                  No identification logs in this period
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Run a photo validation check or enrollment lookup from the Identify module.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-xs font-medium text-slate-500 dark:text-slate-400">
                      <th className="py-3 px-4">Date & Time</th>
                      <th className="py-3 px-4">Staff Name</th>
                      <th className="py-3 px-4">Method</th>
                      <th className="py-3 px-4">Result</th>
                      <th className="py-3 px-4">Enrollment No.</th>
                      <th className="py-3 px-4">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                    {filteredLogs.map((log) => (
                      <tr key={log.logId} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-400 tabular-nums whitespace-nowrap">
                          {formatReadableDateTime(log.searchDate)}
                        </td>
                        <td className="py-3 px-4 font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                          {log.searchedByName}
                        </td>
                        <td className="py-3 px-4 text-slate-600 dark:text-slate-400 capitalize whitespace-nowrap">
                          {log.searchMethod.replace('_', ' ')}
                        </td>
                        <td className="py-3 px-4 text-slate-900 dark:text-slate-100 whitespace-nowrap">
                          {log.resultStatus.replaceAll('_', ' ')}
                        </td>
                        <td className="py-3 px-4 font-mono text-xs text-[#0F2B5B] dark:text-sky-400 tabular-nums whitespace-nowrap">
                          {log.matchedEnrollmentNumber || '—'}
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-400 whitespace-nowrap">
                          {log.processingStatus.replaceAll('_', ' ')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      ) : (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          {auditLogs.length === 0 ? (
            <div className="p-12 text-center text-sm text-slate-500 dark:text-slate-400">
              No administrative audit entries recorded yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-xs font-medium text-slate-500 dark:text-slate-400">
                    <th className="py-3 px-4">Timestamp</th>
                    <th className="py-3 px-4">Actor</th>
                    <th className="py-3 px-4">Action</th>
                    <th className="py-3 px-4">Summary</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                  {auditLogs.map((entry) => (
                    <tr key={entry.auditId}>
                      <td className="py-3 px-4 text-xs text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                        {formatReadableDateTime(entry.createdAt)}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {entry.actorEmail}
                      </td>
                      <td className="py-3 px-4 text-xs font-semibold text-[#0F2B5B] dark:text-sky-400 whitespace-nowrap">
                        {entry.action}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-700 dark:text-slate-300">
                        {entry.summary}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
