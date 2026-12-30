import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Check,
  CheckCircle2,
  Copy,
  Download,
  FileCode2,
  Moon,
  RefreshCw,
  Shield,
  ShieldCheck,
  Sun,
  Trash2,
  XCircle,
} from 'lucide-react';
import { doc, getDocFromServer } from 'firebase/firestore';
import { db } from '../firebase/config';
import type { DataMode, DiagnosticsReport, StudentRecord, UserRecord } from '../types/models';
import { ANDROID_BLUEPRINT_FILES } from '../utils/androidBlueprints';

interface SettingsViewProps {
  user: UserRecord;
  mode: DataMode;
  darkMode: boolean;
  biometricEnabled: boolean;
  students?: StudentRecord[];
  onToggleDarkMode: () => void;
  onToggleBiometric: () => void;
  onResetSandbox: () => void;
  onTemplateChanged?: (enrollmentNumber: string, enrolled: boolean) => Promise<void> | void;
}

export function SettingsView({
  user,
  mode,
  darkMode,
  biometricEnabled,
  students = [],
  onToggleDarkMode,
  onToggleBiometric,
  onResetSandbox,
  onTemplateChanged,
}: SettingsViewProps) {
  const [selectedPath, setSelectedPath] = useState(ANDROID_BLUEPRINT_FILES[0].path);
  const [copiedPath, setCopiedPath] = useState('');
  const [diagnostics, setDiagnostics] = useState<DiagnosticsReport | null>(null);
  const [diagLoading, setDiagLoading] = useState(false);
  const [diagError, setDiagError] = useState('');
  const [dbStatus, setDbStatus] = useState<{ status: 'Connected' | 'Failed' | 'Checking'; detail: string }>({
    status: 'Checking',
    detail: 'Checking database connectivity…',
  });
  const [consentEnroll, setConsentEnroll] = useState(false);
  const [enrollingManav, setEnrollingManav] = useState(false);
  const [enrollNotice, setEnrollNotice] = useState('');

  const activeFile =
    ANDROID_BLUEPRINT_FILES.find((f) => f.path === selectedPath) ?? ANDROID_BLUEPRINT_FILES[0];

  const targetEnrollment = '260441050';
  const manavRecord = students.find((s) => s.enrollmentNumber === targetEnrollment);

  const checkDatabaseHealth = useCallback(async () => {
    setDbStatus({ status: 'Checking', detail: 'Testing database connectivity…' });
    if (mode === 'sandbox') {
      try {
        const probeKey = '__scif_diag_probe__';
        localStorage.setItem(probeKey, '1');
        localStorage.removeItem(probeKey);
        setDbStatus({
          status: 'Connected',
          detail: `Local browser sandbox connected (${students.length} student record(s) loaded).`,
        });
      } catch (err) {
        setDbStatus({
          status: 'Failed',
          detail: err instanceof Error ? err.message : 'Browser storage unavailable.',
        });
      }
      return;
    }
    try {
      await getDocFromServer(doc(db, 'test', 'connection'));
      setDbStatus({
        status: 'Connected',
        detail: `Cloud Firestore connected (${students.length} student record(s) loaded).`,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Firestore unreachable.';
      if (message.toLowerCase().includes('permission') || message.toLowerCase().includes('insufficient')) {
        setDbStatus({
          status: 'Connected',
          detail: `Cloud Firestore reachable (${students.length} student record(s) loaded).`,
        });
      } else {
        setDbStatus({ status: 'Failed', detail: message });
      }
    }
  }, [mode, students.length]);

  const runDiagnostics = useCallback(
    async (isManualTest = false) => {
      setDiagLoading(true);
      setDiagError('');
      try {
        const started = performance.now();
        const res = await fetch(isManualTest ? '/api/diagnostics/test' : `/api/diagnostics?enrollmentNumber=${targetEnrollment}`, {
          method: isManualTest ? 'POST' : 'GET',
          headers: isManualTest ? { 'Content-Type': 'application/json' } : undefined,
          body: isManualTest ? JSON.stringify({ enrollmentNumber: targetEnrollment }) : undefined,
        });
        if (!res.ok) {
          const errPayload = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(errPayload.error || `Diagnostics API returned HTTP ${res.status}.`);
        }
        const report = (await res.json()) as DiagnosticsReport;
        report.backendApi = {
          ...report.backendApi,
          latencyMs: Math.round(performance.now() - started),
        };
        setDiagnostics(report);
      } catch (err) {
        setDiagError(err instanceof Error ? err.message : 'Unable to reach diagnostics backend.');
      } finally {
        setDiagLoading(false);
      }
      await checkDatabaseHealth();
    },
    [checkDatabaseHealth]
  );

  useEffect(() => {
    void runDiagnostics(false);
  }, [runDiagnostics]);

  async function handleEnrollManavTemplate() {
    if (!consentEnroll) return;
    setEnrollingManav(true);
    setEnrollNotice('');
    setDiagError('');
    try {
      const res = await fetch('/api/enroll-face', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          enrollmentNumber: '260441050',
          fullName: manavRecord?.fullName || 'Manav Solanki',
          biometricConsent: true,
          studentPhotoPath: manavRecord?.profilePhotoUrl || '/assets/aistudio/Passport_Photo1_ce975c78.png',
          enrolledBy: user.email,
        }),
      });
      const payload = (await res.json()) as {
        status?: string;
        error?: string;
        dimensions?: number;
        embeddingVersion?: string;
      };
      if (!res.ok || payload.status !== 'ENROLLED') {
        throw new Error(payload.error || 'Failed to enroll face template.');
      }
      setEnrollNotice(
        `Registered 260441050 (${payload.dimensions}-d, ${payload.embeddingVersion}). Camera and Gallery scans can now match Manav Solanki.`
      );
      if (onTemplateChanged) {
        await onTemplateChanged('260441050', true);
      }
      await runDiagnostics(true);
    } catch (err) {
      setDiagError(err instanceof Error ? err.message : 'Enrollment failed.');
    } finally {
      setEnrollingManav(false);
    }
  }

  async function handleCopyFile(content: string, path: string) {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedPath(path);
      window.setTimeout(() => setCopiedPath(''), 1800);
    } catch {
      // Clipboard blocked
    }
  }

  function handleDownloadFile(file: { path: string; content: string }) {
    const filename = file.path.split('/').pop() ?? 'source.txt';
    const blob = new Blob([file.content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-8">
      <div>
        <h2 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
          Settings, privacy & Android blueprint
        </h2>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
          Configure privacy preferences, test face recognition diagnostics, and download Kotlin / Jetpack Compose source files.
        </p>
      </div>

      {/* Preferences */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-100 dark:divide-slate-800">
        <div className="p-5 flex items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            {darkMode ? (
              <Moon className="w-5 h-5 text-sky-400 shrink-0 mt-0.5" />
            ) : (
              <Sun className="w-5 h-5 text-[#0F2B5B] shrink-0 mt-0.5" />
            )}
            <div>
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Dark mode
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Switch between light campus daylight and low-glare dark surfaces.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onToggleDarkMode}
            className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            {darkMode ? 'Switch to Light' : 'Switch to Dark'}
          </button>
        </div>

        <div className="p-5 flex items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <Shield className="w-5 h-5 text-[#0F2B5B] dark:text-sky-400 shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Biometric photo identification module
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Disable camera and gallery verification to restrict staff strictly to manual enrollment-number lookup.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onToggleBiometric}
            className={`px-4 py-2 rounded-lg text-xs font-semibold border whitespace-nowrap transition-colors ${
              biometricEnabled
                ? 'bg-[#0F2B5B] border-[#0F2B5B] text-white dark:bg-sky-500 dark:border-sky-500 dark:text-slate-950'
                : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300'
            }`}
          >
            {biometricEnabled ? 'Enabled' : 'Disabled'}
          </button>
        </div>

        {mode === 'sandbox' && (
          <div className="p-5 flex items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <Trash2 className="w-5 h-5 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Reset local sandbox data
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Removes all departments, students, logs, and audit history stored in this browser.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onResetSandbox}
              className="px-4 py-2 rounded-lg border border-red-200 dark:border-red-900 text-xs font-semibold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 whitespace-nowrap"
            >
              Clear Sandbox
            </button>
          </div>
        )}
      </section>

      {/* Provider Diagnostics */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <Activity className="w-5 h-5 text-[#0F2B5B] dark:text-sky-400 shrink-0 mt-0.5" />
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Provider diagnostics
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Live health checks for face detection, embedding model, recognition backend, database, and student enrollment.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={diagLoading}
            onClick={() => runDiagnostics(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0F2B5B] hover:bg-[#173a77] text-white text-xs font-semibold disabled:opacity-60 whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${diagLoading ? 'animate-spin' : ''}`} />
            {diagLoading ? 'Testing…' : 'Test Connection'}
          </button>
        </div>

        {diagError && (
          <div role="alert" className="rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 p-3 text-xs text-red-700 dark:text-red-300">
            {diagError}
          </div>
        )}
        {enrollNotice && (
          <div role="status" className="rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 p-3 text-xs text-emerald-800 dark:text-emerald-200">
            {enrollNotice}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          <DiagnosticTile
            label="Face Detection"
            value={diagnostics?.faceDetection.status ?? (diagLoading ? 'Checking…' : 'Failed')}
            ok={diagnostics?.faceDetection.status === 'Working'}
            detail={diagnostics?.faceDetection.detail ?? 'Waiting for server response…'}
          />
          <DiagnosticTile
            label="Embedding Model"
            value={diagnostics?.embeddingModel.status ?? (diagLoading ? 'Checking…' : 'Missing')}
            ok={diagnostics?.embeddingModel.status === 'Configured'}
            detail={
              diagnostics
                ? `${diagnostics.embeddingModel.modelId} (${diagnostics.embeddingModel.dimensions}-d · ${diagnostics.embeddingModel.embeddingVersion})`
                : 'Waiting for model metadata…'
            }
          />
          <DiagnosticTile
            label="Recognition Provider"
            value={diagnostics?.recognitionProvider.status ?? (diagLoading ? 'Checking…' : 'Not Configured')}
            ok={diagnostics?.recognitionProvider.status === 'Connected'}
            detail={diagnostics?.recognitionProvider.detail ?? 'Checking recognition endpoint…'}
          />
          <DiagnosticTile
            label="Backend API"
            value={diagnostics?.backendApi.status ?? (diagLoading ? 'Checking…' : 'Failed')}
            ok={diagnostics?.backendApi.status === 'Connected'}
            detail={
              diagnostics
                ? `${diagnostics.backendApi.detail} (${diagnostics.backendApi.latencyMs} ms round-trip)`
                : 'Testing Express API…'
            }
          />
          <DiagnosticTile
            label="Student Face Enrollment"
            value={diagnostics?.studentFaceEnrollment.status ?? (diagLoading ? 'Checking…' : 'Missing')}
            ok={diagnostics?.studentFaceEnrollment.status === 'Registered'}
            detail={
              diagnostics
                ? `${diagnostics.studentFaceEnrollment.enrollmentNumber} · ${diagnostics.studentFaceEnrollment.detail}`
                : 'Checking enrollment template store…'
            }
          />
          <DiagnosticTile
            label="Database"
            value={dbStatus.status}
            ok={dbStatus.status === 'Connected'}
            detail={dbStatus.detail}
          />
        </div>

        {user.role === 'admin' && diagnostics?.studentFaceEnrollment.status === 'Missing' && (
          <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950/60 p-4 space-y-3">
            <label className="flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={consentEnroll}
                onChange={(e) => setConsentEnroll(e.target.checked)}
                className="mt-0.5 rounded border-slate-300 text-[#0F2B5B]"
              />
              <span>
                Confirm authorized biometric consent to generate and store a 128-d ResNet-34 face template for <strong>Manav Solanki (260441050)</strong> using the uploaded student photograph.
              </span>
            </label>
            <button
              type="button"
              disabled={!consentEnroll || enrollingManav}
              onClick={handleEnrollManavTemplate}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0F2B5B] hover:bg-[#173a77] text-white text-xs font-semibold disabled:opacity-50"
            >
              <ShieldCheck className="w-4 h-4" />
              {enrollingManav ? 'Generating Template…' : 'Enroll Manav Solanki Face Template'}
            </button>
          </div>
        )}
      </section>

      {/* Configuration Status */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-3">
        <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
          Deployment & compliance checklist
        </h3>
        <ul className="space-y-2 text-sm text-slate-600 dark:text-slate-400 list-disc pl-5">
          <li>
            Active session: <strong className="text-slate-900 dark:text-slate-100">{user.email}</strong> ({user.role}) in {mode === 'firebase' ? 'Cloud Firestore mode' : 'Local browser sandbox'}.
          </li>
          <li>
            Firebase Cloud Firestore rules enforce verified emails, server timestamps, strict key allowlists, and role-based read/write boundaries.
          </li>
          <li>
            To enable Email/Password sign-in in production, turn on the Email/Password provider in Firebase Console Authentication.
          </li>
          <li>
            Built-in server-side ResNet-34 (128-d WASM) recognition works without external keys. Optionally set <span className="font-mono text-xs">FACE_RECOGNITION_ENDPOINT</span> and <span className="font-mono text-xs">FACE_RECOGNITION_API_KEY</span> to route matching to an external service.
          </li>
        </ul>
      </section>

      {/* Android Kotlin / Jetpack Compose Source Export */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="p-6 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <FileCode2 className="w-5 h-5 text-[#0F2B5B] dark:text-sky-400 shrink-0 mt-0.5" />
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Android Studio project blueprints (Kotlin & Jetpack Compose)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Inspect, copy, or download the native Android MVVM, CameraX, Material 3, Cloud Functions, and Storage Rules files.
              </p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12">
          <aside className="lg:col-span-4 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800 max-h-[520px] overflow-y-auto">
            {ANDROID_BLUEPRINT_FILES.map((file) => {
              const selected = file.path === activeFile.path;
              return (
                <button
                  key={file.path}
                  type="button"
                  onClick={() => setSelectedPath(file.path)}
                  className={`w-full text-left px-4 py-3 transition-colors ${
                    selected
                      ? 'bg-sky-50 dark:bg-sky-950/50 text-[#0F2B5B] dark:text-sky-300'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/50 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  <p className="text-xs font-semibold">{file.category}</p>
                  <p className="text-xs font-mono mt-0.5 break-all">{file.path}</p>
                </button>
              );
            })}
          </aside>

          <div className="lg:col-span-8 flex flex-col">
            <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-mono font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {activeFile.path}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {activeFile.description}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => handleCopyFile(activeFile.content, activeFile.path)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold"
                >
                  {copiedPath === activeFile.path ? (
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  {copiedPath === activeFile.path ? 'Copied' : 'Copy'}
                </button>
                <button
                  type="button"
                  onClick={() => handleDownloadFile(activeFile)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#0F2B5B] text-white text-xs font-semibold hover:bg-[#173a77]"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download
                </button>
              </div>
            </div>
            <pre className="p-5 overflow-x-auto max-h-[440px] text-xs font-mono leading-relaxed bg-slate-950 text-slate-100">
              <code>{activeFile.content}</code>
            </pre>
          </div>
        </div>
      </section>
    </div>
  );
}

function DiagnosticTile({
  label,
  value,
  ok,
  detail,
}: {
  label: string;
  value: string;
  ok: boolean;
  detail: string;
}) {
  return (
    <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-4 space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-slate-500 dark:text-slate-400">{label}</span>
        {ok ? (
          <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
        ) : (
          <XCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
        )}
      </div>
      <p
        className={`text-sm font-semibold ${
          ok ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'
        }`}
      >
        {value}
      </p>
      <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed break-words">
        {detail}
      </p>
    </div>
  );
}
