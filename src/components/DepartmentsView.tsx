import { useState, type FormEvent } from 'react';
import { Pencil, Plus, Trash2, X } from 'lucide-react';
import type { DepartmentRecord, StudentRecord } from '../types/models';
import { formatReadableDate, validateDepartmentInput } from '../utils/validation';

interface DepartmentsViewProps {
  departments: DepartmentRecord[];
  students: StudentRecord[];
  onSaveDepartment: (
    data: { departmentName: string; departmentCode: string; description?: string },
    existing?: DepartmentRecord
  ) => Promise<void>;
  onDeleteDepartment: (department: DepartmentRecord) => Promise<void>;
}

export function DepartmentsView({
  departments,
  students,
  onSaveDepartment,
  onDeleteDepartment,
}: DepartmentsViewProps) {
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<DepartmentRecord | null>(null);
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [description, setDescription] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');

  function openCreate() {
    setEditing(null);
    setName('');
    setCode('');
    setDescription('');
    setErrors({});
    setModalOpen(true);
  }

  function openEdit(dept: DepartmentRecord) {
    setEditing(dept);
    setName(dept.departmentName);
    setCode(dept.departmentCode);
    setDescription(dept.description ?? '');
    setErrors({});
    setModalOpen(true);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const res = validateDepartmentInput(
      { departmentName: name, departmentCode: code.toUpperCase(), description },
      departments,
      editing?.departmentId
    );
    if (!res.valid) {
      setErrors(res.errors);
      return;
    }

    setSaving(true);
    try {
      await onSaveDepartment(
        {
          departmentName: name.trim(),
          departmentCode: code.trim().toUpperCase(),
          description: description.trim() || undefined,
        },
        editing ?? undefined
      );
      setNotice(editing ? `Updated ${name.trim()}.` : `Created department ${name.trim()} (${code.trim().toUpperCase()}).`);
      setModalOpen(false);
    } catch (err) {
      setErrors({ form: err instanceof Error ? err.message : 'Unable to save department.' });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Department management
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1 tabular-nums">
            {departments.length} academic department(s) registered
          </p>
        </div>

        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0F2B5B] hover:bg-[#173a77] text-white text-xs font-semibold whitespace-nowrap self-start"
        >
          <Plus className="w-4 h-4" />
          Add Department
        </button>
      </div>

      {notice && (
        <div role="status" className="rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-200 flex items-center justify-between">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice('')} aria-label="Dismiss message">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {departments.length === 0 ? (
        <section className="bg-white dark:bg-slate-900 border border-dashed border-slate-300 dark:border-slate-700 rounded-xl p-12 text-center">
          <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
            No departments configured yet
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-sm mx-auto">
            Add your college departments (for example Computer Science, Electrical Engineering) before registering students.
          </p>
          <button
            type="button"
            onClick={openCreate}
            className="mt-4 px-4 py-2 rounded-lg bg-[#0F2B5B] text-white text-xs font-semibold hover:bg-[#173a77]"
          >
            Add First Department
          </button>
        </section>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {departments.map((dept) => {
            const count = students.filter((s) => s.departmentId === dept.departmentId).length;
            return (
              <article
                key={dept.departmentId}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col justify-between gap-4"
              >
                <div>
                  <p className="text-xs font-mono font-semibold text-[#0284C7] dark:text-sky-400">
                    {dept.departmentCode}
                  </p>
                  <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 mt-1">
                    {dept.departmentName}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 leading-relaxed">
                    {dept.description || 'No description provided.'}
                  </p>
                </div>

                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                  <span className="text-xs text-slate-600 dark:text-slate-400 tabular-nums">
                    {count} student{count === 1 ? '' : 's'} · Added {formatReadableDate(dept.createdAt)}
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      aria-label={`Edit ${dept.departmentName}`}
                      onClick={() => openEdit(dept)}
                      className="p-1.5 rounded-md text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete ${dept.departmentName}`}
                      disabled={count > 0}
                      title={count > 0 ? 'Remove or reassign enrolled students first' : 'Delete department'}
                      onClick={async () => {
                        await onDeleteDepartment(dept);
                        setNotice(`Deleted ${dept.departmentName}.`);
                      }}
                      className="p-1.5 rounded-md text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 disabled:opacity-30"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div role="dialog" aria-modal="true" className="max-w-md w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                {editing ? 'Edit department' : 'Add department'}
              </h3>
              <button type="button" onClick={() => setModalOpen(false)} aria-label="Close modal">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              {errors.form && <p role="alert" className="text-xs text-red-600">{errors.form}</p>}
              <div>
                <label htmlFor="dept-name" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Department Name *
                </label>
                <input
                  id="dept-name"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Computer Science"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
                {errors.departmentName && <p className="text-xs text-red-600 mt-1">{errors.departmentName}</p>}
              </div>
              <div>
                <label htmlFor="dept-code" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Department Code *
                </label>
                <input
                  id="dept-code"
                  type="text"
                  value={code}
                  onChange={(e) => setCode(e.target.value.toUpperCase())}
                  placeholder="e.g. CS"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono uppercase"
                />
                {errors.departmentCode && <p className="text-xs text-red-600 mt-1">{errors.departmentCode}</p>}
              </div>
              <div>
                <label htmlFor="dept-desc" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Description
                </label>
                <textarea
                  id="dept-desc"
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Academic focus areas and programs"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button type="button" onClick={() => setModalOpen(false)} className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-sm">
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 rounded-lg bg-[#0F2B5B] hover:bg-[#173a77] text-white text-sm font-semibold disabled:opacity-60"
                >
                  {saving ? 'Saving…' : editing ? 'Save Changes' : 'Create Department'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
