import type { DepartmentRecord, UserRecord, UserRole } from '../types/models';
import { formatReadableDate } from '../utils/validation';

interface UsersViewProps {
  currentUser: UserRecord;
  users: UserRecord[];
  departments: DepartmentRecord[];
  onUpdateAccess: (
    target: UserRecord,
    patch: { role: UserRole; isActive: boolean; departmentId?: string }
  ) => Promise<void>;
}

export function UsersView({
  currentUser,
  users,
  departments,
  onUpdateAccess,
}: UsersViewProps) {
  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
          User management
        </h2>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
          Manage role-based access and activation status for registered staff accounts.
        </p>
      </div>

      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-xs font-medium text-slate-500 dark:text-slate-400">
                <th className="py-3 px-4">Name</th>
                <th className="py-3 px-4">Email</th>
                <th className="py-3 px-4">Role</th>
                <th className="py-3 px-4">Department</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Joined</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
              {users.map((u) => {
                const isSelf = u.uid === currentUser.uid;
                return (
                  <tr key={u.uid} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-4 font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      {u.fullName}
                      {isSelf && <span className="text-xs text-slate-400 ml-1.5">(You)</span>}
                    </td>
                    <td className="py-3 px-4 text-slate-600 dark:text-slate-400 whitespace-nowrap">
                      {u.email}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <select
                        aria-label={`Role for ${u.fullName}`}
                        disabled={isSelf}
                        value={u.role}
                        onChange={(e) =>
                          onUpdateAccess(u, {
                            role: e.target.value as UserRole,
                            isActive: u.isActive,
                            departmentId: u.departmentId,
                          })
                        }
                        className="px-2.5 py-1 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-medium disabled:opacity-60"
                      >
                        <option value="staff">Staff</option>
                        <option value="admin">Admin</option>
                      </select>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <select
                        aria-label={`Department for ${u.fullName}`}
                        value={u.departmentId ?? ''}
                        onChange={(e) =>
                          onUpdateAccess(u, {
                            role: u.role,
                            isActive: u.isActive,
                            departmentId: e.target.value || undefined,
                          })
                        }
                        className="px-2.5 py-1 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                      >
                        <option value="">All / Campus-wide</option>
                        {departments.map((d) => (
                          <option key={d.departmentId} value={d.departmentId}>
                            {d.departmentName}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <button
                        type="button"
                        disabled={isSelf}
                        onClick={() =>
                          onUpdateAccess(u, {
                            role: u.role,
                            isActive: !u.isActive,
                            departmentId: u.departmentId,
                          })
                        }
                        className={`px-3 py-1 rounded-md text-xs font-semibold border transition-colors disabled:opacity-50 ${
                          u.isActive
                            ? 'border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                            : 'border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        {u.isActive ? 'Active' : 'Disabled'}
                      </button>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap tabular-nums">
                      {formatReadableDate(u.createdAt)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <p className="text-xs text-slate-500 dark:text-slate-400">
        New users are automatically provisioned with the Staff role upon verified sign-in. Only administrators configured in the Firestore <span className="font-mono">admins</span> collection can enforce server-side admin writes.
      </p>
    </div>
  );
}
