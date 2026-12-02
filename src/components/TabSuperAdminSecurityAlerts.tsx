import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import type { User } from 'firebase/auth';
import {
  Activity,
  AlertTriangle,
  Ban,
  Camera,
  CheckCheck,
  CheckCircle2,
  Clock,
  Cloud,
  Database,
  ExternalLink,
  Eye,
  EyeOff,
  HardDrive,
  KeyRound,
  Loader2,
  MonitorSmartphone,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldBan,
  ShieldCheck,
  Unlock,
  UserCheck,
  X,
} from 'lucide-react';
import {
  fetchEdgeInfraTelemetry,
  fetchFirestoreCapacityMetrics,
  saveUsageTelemetrySnapshot,
} from '../services/infraTelemetryService';
import {
  bulkMarkAlertsReviewed,
  evaluateSecurityAlerts,
  saveSecurityAlertStatus,
  setAccountRestriction,
  type ComputedSecurityAlert,
} from '../services/securityAlertService';
import type {
  FirestoreCapacityMetrics,
  InfraTelemetryResponse,
  LogAktivitasAdmin,
  PermohonanHapusAkun,
  Perumahan,
  SecurityAccountControl,
  SecurityAlert,
  SecurityAlertCategory,
  SecurityAlertSeverity,
  SecurityAlertStatus,
  SecurityLoginEvent,
  UsageTelemetrySnapshot,
} from '../types/guyub';
import { formatDateTimeId } from '../utils/imageCompressor';

export interface EscalatedIncidentPayload {
  scope: 'user' | 'perumahan' | 'all';
  perumahanId: string;
  targetUid?: string;
  targetLabel?: string;
  summary: string;
  affectedData: string;
}

interface TabSuperAdminSecurityAlertsProps {
  perumahanList: Perumahan[];
  adminLogs: LogAktivitasAdmin[];
  loginEvents: SecurityLoginEvent[];
  deletionRequests: PermohonanHapusAkun[];
  storedAlerts: SecurityAlert[];
  accountControls: SecurityAccountControl[];
  usageSnapshots: UsageTelemetrySnapshot[];
  currentUser: User | null;
  adminUid: string;
  adminEmail: string;
  onFeedback: (msg: string) => void;
  onEscalateToPdp: (payload: EscalatedIncidentPayload) => void;
}

interface AccountControlModalState {
  uid: string;
  label: string;
  perumahanId: string;
  mode: 'revoke_session' | 'block' | 'unblock';
}

const SEVERITY_STYLES: Record<
  SecurityAlertSeverity,
  { label: string; badge: string; border: string }
> = {
  kritis: {
    label: 'KRITIS',
    badge:
      'bg-rose-100 dark:bg-rose-950/70 text-rose-800 dark:text-rose-200 border border-rose-200 dark:border-rose-800',
    border: 'border-l-4 border-l-rose-600',
  },
  tinggi: {
    label: 'TINGGI',
    badge:
      'bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-200 border border-amber-200 dark:border-amber-800',
    border: 'border-l-4 border-l-amber-500',
  },
  sedang: {
    label: 'SEDANG',
    badge:
      'bg-sky-100 dark:bg-sky-950/70 text-sky-800 dark:text-sky-200 border border-sky-200 dark:border-sky-800',
    border: 'border-l-4 border-l-sky-500',
  },
  rendah: {
    label: 'RENDAH',
    badge:
      'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700',
    border: 'border-l-4 border-l-slate-400',
  },
};

const STATUS_STYLES: Record<SecurityAlertStatus, { label: string; badge: string }> = {
  baru: {
    label: 'Baru',
    badge:
      'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800',
  },
  ditinjau: {
    label: 'Ditinjau',
    badge:
      'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800',
  },
  selesai: {
    label: 'Selesai',
    badge:
      'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800',
  },
  diabaikan: {
    label: 'Diabaikan',
    badge:
      'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-slate-700',
  },
};

function formatBytesId(bytes?: number | null): string {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) return '-';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(2)} MB`;
  const gb = mb / 1024;
  return `${gb.toFixed(2)} GB`;
}

function getQuotaBarClass(pct: number): string {
  if (pct >= 90) return 'bg-rose-600';
  if (pct >= 75) return 'bg-amber-500';
  return 'bg-emerald-600';
}

export function TabSuperAdminSecurityAlerts({
  perumahanList,
  adminLogs,
  loginEvents,
  deletionRequests,
  storedAlerts,
  accountControls,
  usageSnapshots,
  currentUser,
  adminUid,
  adminEmail,
  onFeedback,
  onEscalateToPdp,
}: TabSuperAdminSecurityAlertsProps) {
  const [subView, setSubView] = useState<'alerts' | 'logins' | 'infra'>('alerts');
  const [statusFilter, setStatusFilter] = useState<'active' | 'all' | SecurityAlertStatus>('active');
  const [severityFilter, setSeverityFilter] = useState<'all' | SecurityAlertSeverity>('all');
  const [categoryFilter, setCategoryFilter] = useState<'all' | SecurityAlertCategory>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [loginFilter, setLoginFilter] = useState<'all' | 'anomalous' | 'unregistered' | 'privileged'>(
    'all'
  );
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);

  // Account Restriction Modal State
  const [controlModal, setControlModal] = useState<AccountControlModalState | null>(null);
  const [controlReason, setControlReason] = useState('');
  const [controlBusy, setControlBusy] = useState(false);
  const [controlError, setControlError] = useState<string | null>(null);

  // Infrastructure Telemetry State
  const [infraLoading, setInfraLoading] = useState(false);
  const [infraError, setInfraError] = useState<string | null>(null);
  const [infraData, setInfraData] = useState<InfraTelemetryResponse | null>(null);
  const [firestoreMetrics, setFirestoreMetrics] = useState<FirestoreCapacityMetrics | null>(null);
  const [savingSnapshot, setSavingSnapshot] = useState(false);

  const controlsByUid = useMemo(() => {
    const map = new Map<string, SecurityAccountControl>();
    accountControls.forEach((ctrl) => map.set(ctrl.uid, ctrl));
    return map;
  }, [accountControls]);

  const activeRestrictions = useMemo(
    () =>
      accountControls.filter(
        (ctrl) => ctrl.is_blocked || (ctrl.revoked_after_epoch_sec ?? 0) > 0
      ),
    [accountControls]
  );

  const computedAlerts = useMemo(
    () =>
      evaluateSecurityAlerts({
        adminLogs,
        loginEvents,
        deletionRequests,
        storedAlerts,
        perumahanList,
      }),
    [adminLogs, loginEvents, deletionRequests, storedAlerts, perumahanList]
  );

  const stats = useMemo(() => {
    const active = computedAlerts.filter((a) => a.status === 'baru' || a.status === 'ditinjau');
    const newlyDetected = computedAlerts.filter((a) => a.status === 'baru');
    const highOrCritical = active.filter(
      (a) => a.severity === 'kritis' || a.severity === 'tinggi'
    );
    const adminActivityAlerts = active.filter(
      (a) =>
        a.category === 'Aktivitas Sensitif Pengurus' ||
        a.category === 'Aksi Super Admin' ||
        a.category === 'Lonjakan Aktivitas'
    );
    const anomalousLogins = loginEvents.filter(
      (ev) => ev.is_new_device || ev.failed_attempts_before >= 2 || ev.outcome !== 'success'
    );
    const quotaAlerts = active.filter((a) => a.category === 'Kuota & Infrastruktur');
    const blockedCount = accountControls.filter((c) => c.is_blocked).length;
    return {
      activeCount: active.length,
      newCount: newlyDetected.length,
      highOrCriticalCount: highOrCritical.length,
      adminActivityCount: adminActivityAlerts.length,
      anomalousLoginCount: anomalousLogins.length,
      quotaAlertCount: quotaAlerts.length,
      blockedCount,
    };
  }, [computedAlerts, loginEvents, accountControls]);

  const filteredAlerts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return computedAlerts.filter((a) => {
      if (statusFilter === 'active' && a.status !== 'baru' && a.status !== 'ditinjau') return false;
      if (
        statusFilter !== 'active' &&
        statusFilter !== 'all' &&
        a.status !== statusFilter
      ) {
        return false;
      }
      if (severityFilter !== 'all' && a.severity !== severityFilter) return false;
      if (categoryFilter !== 'all' && a.category !== categoryFilter) return false;
      if (q) {
        const hay = `${a.title} ${a.description} ${a.actor_label} ${a.perumahan_nama || ''} ${a.category}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [computedAlerts, statusFilter, severityFilter, categoryFilter, searchQuery]);

  const filteredLogins = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return loginEvents.filter((ev) => {
      const isAnomalous =
        ev.is_new_device || ev.failed_attempts_before >= 2 || ev.outcome !== 'success';
      const isPrivileged = ['super_admin', 'ketua_rt', 'sekretaris', 'bendahara', 'pengurus'].includes(
        ev.role
      );
      if (loginFilter === 'anomalous' && !isAnomalous) return false;
      if (loginFilter === 'unregistered' && ev.outcome !== 'unregistered') return false;
      if (loginFilter === 'privileged' && !isPrivileged) return false;
      if (q) {
        const hay = `${ev.identifier_label} ${ev.role} ${ev.perumahan_id} ${ev.device_id} ${ev.user_agent_summary}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [loginEvents, loginFilter, searchQuery]);

  const loadInfraTelemetry = useCallback(async () => {
    setInfraLoading(true);
    setInfraError(null);
    try {
      const [fsRes, edgeRes] = await Promise.allSettled([
        fetchFirestoreCapacityMetrics(perumahanList),
        currentUser
          ? fetchEdgeInfraTelemetry(currentUser)
          : Promise.resolve<InfraTelemetryResponse>({
              endpointAvailable: false,
              endpointMessage: 'Sesi Super Admin diperlukan untuk membaca telemetry cloud.',
            }),
      ]);

      if (fsRes.status === 'fulfilled') {
        setFirestoreMetrics(fsRes.value);
      } else {
        setInfraError(
          fsRes.reason instanceof Error
            ? fsRes.reason.message
            : 'Gagal menghitung statistik Firestore.'
        );
      }

      if (edgeRes.status === 'fulfilled') {
        setInfraData(edgeRes.value);
      } else {
        setInfraError((prev) =>
          [
            prev,
            edgeRes.reason instanceof Error
              ? edgeRes.reason.message
              : 'Gagal memuat telemetry Cloudflare/Cloudinary.',
          ]
            .filter(Boolean)
            .join(' | ')
        );
      }
    } finally {
      setInfraLoading(false);
    }
  }, [perumahanList, currentUser]);

  useEffect(() => {
    if (subView === 'infra' && !firestoreMetrics && !infraLoading) {
      void loadInfraTelemetry();
    }
  }, [subView, firestoreMetrics, infraLoading, loadInfraTelemetry]);

  const handleSaveSnapshot = async () => {
    if (!firestoreMetrics || savingSnapshot) return;
    setSavingSnapshot(true);
    setInfraError(null);
    try {
      await saveUsageTelemetrySnapshot({
        capturedBy: adminEmail || adminUid || 'Super Admin',
        infra: infraData,
        firestore: firestoreMetrics,
      });
      onFeedback('Snapshot kapasitas Firestore & telemetry infrastruktur berhasil disimpan.');
    } catch (err) {
      setInfraError(err instanceof Error ? err.message : 'Gagal menyimpan snapshot telemetry.');
    } finally {
      setSavingSnapshot(false);
    }
  };

  const handleUpdateAlertStatus = async (
    alert: ComputedSecurityAlert,
    nextStatus: SecurityAlertStatus
  ) => {
    setBusyKey(alert.ref_key);
    setLocalError(null);
    try {
      await saveSecurityAlertStatus(
        alert,
        nextStatus,
        adminEmail || 'Super Admin',
        noteDrafts[alert.ref_key]
      );
      onFeedback(
        `Status alert "${alert.title}" diperbarui menjadi ${STATUS_STYLES[nextStatus].label}.`
      );
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Gagal memperbarui status alert.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleBulkReview = async () => {
    setBusyKey('bulk_review');
    setLocalError(null);
    try {
      const count = await bulkMarkAlertsReviewed(computedAlerts, adminEmail || 'Super Admin');
      onFeedback(
        count > 0
          ? `${count} alert berstatus Baru ditandai sebagai Ditinjau.`
          : 'Tidak ada alert berstatus Baru untuk ditandai.'
      );
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Gagal menandai alert secara massal.');
    } finally {
      setBusyKey(null);
    }
  };

  const openControlModal = (params: AccountControlModalState) => {
    setControlModal(params);
    setControlError(null);
    setControlReason(
      params.mode === 'block'
        ? 'Indikasi akses mencurigakan / penyalahgunaan akun oleh pengguna terkait'
        : params.mode === 'revoke_session'
        ? 'Wajib login ulang untuk verifikasi keamanan sesi'
        : 'Klarifikasi selesai — akun dipulihkan kembali'
    );
  };

  const handleSubmitControlModal = async (e: FormEvent) => {
    e.preventDefault();
    if (!controlModal || controlBusy) return;
    setControlBusy(true);
    setControlError(null);
    try {
      await setAccountRestriction({
        targetUid: controlModal.uid,
        targetLabel: controlModal.label,
        perumahanId: controlModal.perumahanId,
        mode: controlModal.mode,
        reason: controlReason,
        adminUid,
        adminEmail: adminEmail || 'Super Admin',
      });
      const verb =
        controlModal.mode === 'block'
          ? 'diblokir dan dikeluarkan otomatis'
          : controlModal.mode === 'revoke_session'
          ? 'dicabut sesinya (wajib login ulang)'
          : 'diaktifkan kembali';
      onFeedback(`Akun ${controlModal.label} berhasil ${verb}.`);
      setControlModal(null);
    } catch (err) {
      setControlError(err instanceof Error ? err.message : 'Gagal menerapkan kontrol akun.');
    } finally {
      setControlBusy(false);
    }
  };

  const cdn = infraData?.cloudinary;
  const cf = infraData?.cloudflare;
  const cdnStoragePct =
    cdn?.storageBytes && cdn?.storageLimitBytes
      ? Math.min(100, Math.round((cdn.storageBytes / cdn.storageLimitBytes) * 100))
      : null;
  const cdnCreditsPct =
    typeof cdn?.creditsUsedPercent === 'number'
      ? Math.min(100, Math.round(cdn.creditsUsedPercent))
      : null;

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <div className="bg-slate-900 dark:bg-slate-900 border border-slate-800 rounded-xl p-4 sm:p-5 text-white space-y-3">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-emerald-300">
              <ShieldAlert className="w-4 h-4 shrink-0" />
              <span>Pusat Alert Keamanan &amp; Infrastruktur · Tahap 1 &amp; 2</span>
            </div>
            <h2 className="text-base sm:text-lg font-bold text-white">
              Pemantauan Anomali, Kontrol Sesi Akun &amp; Kuota Infrastruktur Cloud
            </h2>
            <p className="text-xs text-slate-300 leading-relaxed max-w-3xl break-words">
              Memantau anomali aktivitas &amp; login, memungkinkan pencabutan sesi / blokir akun real-time dari Super Admin, serta melacak kuota Cloudinary, trafik Cloudflare, dan kapasitas dokumen Firestore.
            </p>
          </div>
          {stats.newCount > 0 && subView === 'alerts' && (
            <button
              type="button"
              disabled={busyKey === 'bulk_review'}
              onClick={() => void handleBulkReview()}
              className="w-full md:w-auto min-h-[44px] sm:min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-900 bg-emerald-400 hover:bg-emerald-300 disabled:opacity-50 rounded-lg shrink-0 cursor-pointer"
            >
              <CheckCheck className="w-4 h-4" />
              <span>Tandai {stats.newCount} Alert Baru Ditinjau</span>
            </button>
          )}
        </div>
        <div className="pt-2 border-t border-slate-800 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-400">
          <span>
            <strong className="text-slate-200">Tahap 1:</strong> Audit log, Auth Guard &amp; SLA hapus akun PDP.
          </span>
          <span>
            <strong className="text-slate-200">Tahap 2 Aktif:</strong> Cabut sesi / blokir akun real-time + kuota Cloudinary, Cloudflare &amp; Firestore.
          </span>
        </div>
      </div>

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 sm:p-4 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Alert Aktif
            </span>
            <ShieldAlert
              className={`w-4 h-4 shrink-0 ${
                stats.activeCount > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600'
              }`}
            />
          </div>
          <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
            {stats.activeCount}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            {stats.newCount} baru · {stats.highOrCriticalCount} kritis/tinggi
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 sm:p-4 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Kontrol Akun &amp; Sesi
            </span>
            <ShieldBan
              className={`w-4 h-4 shrink-0 ${
                stats.blockedCount > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-amber-600 dark:text-amber-400'
              }`}
            />
          </div>
          <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
            {activeRestrictions.length}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            {stats.blockedCount} diblokir · {Math.max(0, activeRestrictions.length - stats.blockedCount)} cabut sesi
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 sm:p-4 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Aktivitas Sensitif
            </span>
            <Activity className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
          </div>
          <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
            {stats.adminActivityCount}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            Dari {adminLogs.length} log · {stats.quotaAlertCount} alert kuota
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 sm:p-4 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Sesi Login
            </span>
            <MonitorSmartphone className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          </div>
          <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
            {loginEvents.length}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            {stats.anomalousLoginCount} berindikator anomali
          </p>
        </div>
      </div>

      {localError && (
        <div className="p-3 bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 rounded-lg text-xs text-rose-800 dark:text-rose-200 break-words">
          {localError}
        </div>
      )}

      {/* Sub-View Toggle + Filters */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg w-full lg:w-auto">
            <button
              type="button"
              onClick={() => setSubView('alerts')}
              className={`min-h-[44px] sm:min-h-[36px] px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap ${
                subView === 'alerts'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Daftar Alert ({computedAlerts.length})
            </button>
            <button
              type="button"
              onClick={() => setSubView('logins')}
              className={`min-h-[44px] sm:min-h-[36px] px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap ${
                subView === 'logins'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Telemetry Login ({loginEvents.length})
            </button>
            <button
              type="button"
              onClick={() => setSubView('infra')}
              className={`min-h-[44px] sm:min-h-[36px] px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap ${
                subView === 'infra'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Kuota &amp; Infrastruktur
            </button>
          </div>

          {subView !== 'infra' && (
            <div className="relative flex-1 lg:max-w-xs">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari akun, perumahan, atau detail..."
                className="w-full min-h-[44px] sm:min-h-[38px] pl-9 pr-3 py-2 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
              />
            </div>
          )}
        </div>

        {subView === 'alerts' && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <select
              aria-label="Filter status alert"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
              className="w-full min-h-[44px] sm:min-h-[38px] px-3 py-2 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-200"
            >
              <option value="active">Status: Aktif (Baru &amp; Ditinjau)</option>
              <option value="all">Status: Semua Status</option>
              <option value="baru">Baru Saja</option>
              <option value="ditinjau">Sedang Ditinjau</option>
              <option value="selesai">Selesai</option>
              <option value="diabaikan">Diabaikan</option>
            </select>

            <select
              aria-label="Filter tingkat risiko"
              value={severityFilter}
              onChange={(e) => setSeverityFilter(e.target.value as typeof severityFilter)}
              className="w-full min-h-[44px] sm:min-h-[38px] px-3 py-2 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-200"
            >
              <option value="all">Risiko: Semua Tingkat</option>
              <option value="kritis">Kritis</option>
              <option value="tinggi">Tinggi</option>
              <option value="sedang">Sedang</option>
              <option value="rendah">Rendah</option>
            </select>

            <select
              aria-label="Filter kategori alert"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value as typeof categoryFilter)}
              className="w-full min-h-[44px] sm:min-h-[38px] px-3 py-2 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-200"
            >
              <option value="all">Kategori: Semua</option>
              <option value="Aktivitas Sensitif Pengurus">Aktivitas Sensitif Pengurus</option>
              <option value="Aksi Super Admin">Aksi Super Admin</option>
              <option value="Lonjakan Aktivitas">Lonjakan Aktivitas / Jam Rawan</option>
              <option value="Login Tidak Wajar">Login Tidak Wajar / Perangkat Baru</option>
              <option value="Percobaan Gagal Berulang">Percobaan Gagal Berulang</option>
              <option value="Akses Akun Tak Terdaftar">Akses Akun Tak Terdaftar</option>
              <option value="Permohonan Hapus Akun / PDP">Permohonan Hapus Akun / PDP</option>
              <option value="Kuota & Infrastruktur">Kuota &amp; Infrastruktur</option>
            </select>
          </div>
        )}

        {subView === 'logins' && (
          <div className="flex flex-wrap gap-2">
            {(
              [
                ['all', 'Semua Sesi'],
                ['anomalous', 'Indikator Anomali / Perangkat Baru'],
                ['unregistered', 'Akun Tak Terdaftar'],
                ['privileged', 'Super Admin & Pengurus'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setLoginFilter(id)}
                className={`min-h-[44px] sm:min-h-[34px] px-3 py-1.5 text-xs font-medium rounded-lg border cursor-pointer ${
                  loginFilter === id
                    ? 'bg-emerald-700 text-white border-emerald-700'
                    : 'bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Content Area */}
      {subView === 'alerts' && (
        <div className="space-y-4">
          {/* Active Restricted / Revoked Accounts Summary */}
          {activeRestrictions.length > 0 && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="px-4 sm:px-5 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <ShieldBan className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                  <h3 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100">
                    Akun Dengan Pembatasan / Pencabutan Sesi ({activeRestrictions.length})
                  </h3>
                </div>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  Diterapkan real-time di client &amp; Firestore Rules
                </span>
              </div>
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {activeRestrictions.map((ctrl) => (
                  <div
                    key={ctrl.uid}
                    className="p-3.5 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`px-2 py-0.5 rounded-md font-semibold border ${
                            ctrl.is_blocked
                              ? 'bg-rose-50 dark:bg-rose-950/60 text-rose-800 dark:text-rose-200 border-rose-200 dark:border-rose-800'
                              : 'bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-200 border-amber-200 dark:border-amber-800'
                          }`}
                        >
                          {ctrl.is_blocked ? 'DIBLOKIR' : 'SESI DICABUT'}
                        </span>
                        <span className="font-semibold text-slate-900 dark:text-slate-100 break-all">
                          {ctrl.target_label}
                        </span>
                        <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 break-all">
                          UID: {ctrl.uid}
                        </span>
                      </div>
                      <p className="text-slate-600 dark:text-slate-300 break-words">
                        Alasan: {ctrl.reason} · Oleh: <span className="font-medium">{ctrl.action_by}</span> ·{' '}
                        <span className="font-mono tabular-nums">{formatDateTimeId(ctrl.updated_at)}</span>
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          openControlModal({
                            uid: ctrl.uid,
                            label: ctrl.target_label,
                            perumahanId: ctrl.perumahan_id,
                            mode: 'revoke_session',
                          })
                        }
                        className="min-h-[40px] sm:min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-amber-800 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 hover:bg-amber-100 dark:hover:bg-amber-900/50 rounded-lg cursor-pointer"
                      >
                        <KeyRound className="w-3.5 h-3.5" />
                        <span>Cabut Sesi</span>
                      </button>
                      {ctrl.is_blocked ? (
                        <button
                          type="button"
                          onClick={() =>
                            openControlModal({
                              uid: ctrl.uid,
                              label: ctrl.target_label,
                              perumahanId: ctrl.perumahan_id,
                              mode: 'unblock',
                            })
                          }
                          className="min-h-[40px] sm:min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-emerald-800 dark:text-emerald-200 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 rounded-lg cursor-pointer"
                        >
                          <Unlock className="w-3.5 h-3.5" />
                          <span>Aktifkan Kembali</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() =>
                            openControlModal({
                              uid: ctrl.uid,
                              label: ctrl.target_label,
                              perumahanId: ctrl.perumahan_id,
                              mode: 'block',
                            })
                          }
                          className="min-h-[40px] sm:min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-rose-700 dark:text-rose-200 bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 hover:bg-rose-100 dark:hover:bg-rose-900/50 rounded-lg cursor-pointer"
                        >
                          <Ban className="w-3.5 h-3.5" />
                          <span>Blokir Akun</span>
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {filteredAlerts.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center space-y-2">
              <ShieldCheck className="w-8 h-8 text-emerald-600 dark:text-emerald-400 mx-auto" />
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Tidak ada alert keamanan pada filter ini
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Sistem terus memantau log aktivitas pengurus, aksi Super Admin, kuota error, dan sesi login secara real-time.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredAlerts.map((alert) => {
                const sevStyle = SEVERITY_STYLES[alert.severity];
                const statStyle = STATUS_STYLES[alert.status];
                const isBusy = busyKey === alert.ref_key;
                const draftNote =
                  noteDrafts[alert.ref_key] !== undefined
                    ? noteDrafts[alert.ref_key]
                    : alert.catatan_admin || '';
                const hasValidUid =
                  Boolean(alert.actor_uid) &&
                  alert.actor_uid !== 'system' &&
                  alert.actor_uid !== 'unknown' &&
                  alert.actor_uid !== adminUid;
                const existingCtrl = hasValidUid ? controlsByUid.get(alert.actor_uid) : undefined;

                return (
                  <div
                    key={alert.ref_key}
                    className={`bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 ${sevStyle.border} rounded-xl p-4 sm:p-5 space-y-3 min-w-0`}
                  >
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${sevStyle.badge}`}>
                            {sevStyle.label}
                          </span>
                          <span className={`px-2 py-0.5 rounded-md text-[11px] font-semibold ${statStyle.badge}`}>
                            {statStyle.label}
                          </span>
                          <span className="px-2 py-0.5 rounded-md text-[11px] font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                            {alert.category}
                          </span>
                          {existingCtrl?.is_blocked && (
                            <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-rose-100 dark:bg-rose-950/70 text-rose-800 dark:text-rose-200 border border-rose-200 dark:border-rose-800">
                              Akun Diblokir
                            </span>
                          )}
                        </div>
                        <h3 className="text-sm sm:text-base font-semibold text-slate-900 dark:text-slate-100 break-words">
                          {alert.title}
                        </h3>
                      </div>
                      <span className="inline-flex items-center gap-1 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                        <Clock className="w-3.5 h-3.5" />
                        {alert.createdAt ? formatDateTimeId(alert.createdAt) : 'Baru saja'}
                      </span>
                    </div>

                    <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed break-words">
                      {alert.description}
                    </p>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs bg-slate-50 dark:bg-slate-950/70 border border-slate-200/80 dark:border-slate-800 rounded-lg p-3">
                      <div className="min-w-0">
                        <span className="text-slate-500 dark:text-slate-400">Aktor / Akun: </span>
                        <span className="font-semibold text-slate-900 dark:text-slate-100 break-all">
                          {alert.actor_label}
                        </span>
                      </div>
                      <div className="min-w-0">
                        <span className="text-slate-500 dark:text-slate-400">Lingkungan: </span>
                        <span className="font-medium text-slate-800 dark:text-slate-200 break-words">
                          {alert.perumahan_nama || alert.perumahan_id}
                        </span>
                      </div>
                      {alert.reviewed_by && (
                        <div className="sm:col-span-2 text-[11px] text-slate-500 dark:text-slate-400 break-all">
                          Terakhir ditinjau oleh: <span className="font-medium">{alert.reviewed_by}</span>
                        </div>
                      )}
                    </div>

                    <div className="flex flex-col lg:flex-row lg:items-center gap-2.5 pt-1">
                      <input
                        type="text"
                        value={draftNote}
                        onChange={(e) =>
                          setNoteDrafts((prev) => ({ ...prev, [alert.ref_key]: e.target.value }))
                        }
                        placeholder="Catatan investigasi Super Admin (opsional)..."
                        className="flex-1 min-h-[44px] sm:min-h-[36px] px-3 py-2 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
                      />
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {alert.status !== 'ditinjau' && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleUpdateAlertStatus(alert, 'ditinjau')}
                            className="min-h-[44px] sm:min-h-[36px] inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-amber-800 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 hover:bg-amber-100 dark:hover:bg-amber-900/50 rounded-lg cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>Ditinjau</span>
                          </button>
                        )}
                        {alert.status !== 'selesai' && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleUpdateAlertStatus(alert, 'selesai')}
                            className="min-h-[44px] sm:min-h-[36px] inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Selesai</span>
                          </button>
                        )}
                        {alert.status !== 'diabaikan' && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleUpdateAlertStatus(alert, 'diabaikan')}
                            className="min-h-[44px] sm:min-h-[36px] inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg cursor-pointer"
                          >
                            <EyeOff className="w-3.5 h-3.5" />
                            <span>Abaikan</span>
                          </button>
                        )}
                        {hasValidUid && (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                openControlModal({
                                  uid: alert.actor_uid,
                                  label: alert.actor_label,
                                  perumahanId: alert.perumahan_id || 'global_admin',
                                  mode: 'revoke_session',
                                })
                              }
                              className="min-h-[44px] sm:min-h-[36px] inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg cursor-pointer"
                            >
                              <KeyRound className="w-3.5 h-3.5" />
                              <span>Cabut Sesi</span>
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                openControlModal({
                                  uid: alert.actor_uid,
                                  label: alert.actor_label,
                                  perumahanId: alert.perumahan_id || 'global_admin',
                                  mode: existingCtrl?.is_blocked ? 'unblock' : 'block',
                                })
                              }
                              className={`min-h-[44px] sm:min-h-[36px] inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-lg border cursor-pointer ${
                                existingCtrl?.is_blocked
                                  ? 'text-emerald-800 dark:text-emerald-200 bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800 hover:bg-emerald-100'
                                  : 'text-rose-700 dark:text-rose-200 bg-rose-50 dark:bg-rose-950/60 border-rose-200 dark:border-rose-800 hover:bg-rose-100'
                              }`}
                            >
                              {existingCtrl?.is_blocked ? (
                                <>
                                  <Unlock className="w-3.5 h-3.5" />
                                  <span>Buka Blokir</span>
                                </>
                              ) : (
                                <>
                                  <Ban className="w-3.5 h-3.5" />
                                  <span>Blokir Akun</span>
                                </>
                              )}
                            </button>
                          </>
                        )}
                        {(alert.severity === 'kritis' || alert.severity === 'tinggi') && (
                          <button
                            type="button"
                            onClick={() => {
                              const hasValidPerumahan =
                                Boolean(alert.perumahan_id) &&
                                alert.perumahan_id !== 'global_admin' &&
                                alert.perumahan_id !== 'unregistered';
                              const isUserScopedCategory =
                                alert.category === 'Login Tidak Wajar' ||
                                alert.category === 'Percobaan Gagal Berulang' ||
                                alert.category === 'Akses Akun Tak Terdaftar' ||
                                alert.category === 'Permohonan Hapus Akun / PDP';
                              const scope: EscalatedIncidentPayload['scope'] =
                                isUserScopedCategory && hasValidUid
                                  ? 'user'
                                  : hasValidPerumahan
                                  ? 'perumahan'
                                  : hasValidUid
                                  ? 'user'
                                  : 'all';

                              onEscalateToPdp({
                                scope,
                                perumahanId: hasValidPerumahan ? alert.perumahan_id : 'ALL',
                                targetUid: hasValidUid ? alert.actor_uid : undefined,
                                targetLabel: alert.actor_label,
                                summary: `${alert.title} — ${alert.description}`,
                                affectedData: `Aktivitas / akun terkait ${alert.actor_label} pada ${alert.perumahan_nama || alert.perumahan_id}`,
                              });
                            }}
                            className="min-h-[44px] sm:min-h-[36px] inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 hover:bg-rose-100 dark:hover:bg-rose-900/50 rounded-lg cursor-pointer"
                          >
                            <ShieldAlert className="w-3.5 h-3.5" />
                            <span>Eskalasi UU PDP</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {subView === 'logins' && (
        /* Telemetry Login View */
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          {filteredLogins.length === 0 ? (
            <div className="p-8 text-center space-y-2">
              <KeyRound className="w-8 h-8 text-slate-400 mx-auto" />
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Belum ada riwayat telemetry login yang cocok
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Sesi login baru dari warga, satpam, pengurus, maupun Super Admin akan tercatat otomatis di sini.
              </p>
            </div>
          ) : (
            <>
              {/* Mobile Card View */}
              <div className="md:hidden divide-y divide-slate-200 dark:divide-slate-800">
                {filteredLogins.map((ev) => {
                  const ctrl = controlsByUid.get(ev.uid);
                  const canControl = Boolean(ev.uid && ev.uid !== adminUid);
                  return (
                    <div key={ev.id} className="p-4 space-y-2.5 text-xs">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-semibold text-slate-900 dark:text-slate-100 break-all">
                            {ev.identifier_label}
                          </p>
                          <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                            {ev.role} · {ev.perumahan_id}
                          </p>
                        </div>
                        <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                          {formatDateTimeId(ev.created_at)}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-medium">
                          {ev.method}
                        </span>
                        {ev.is_new_device && (
                          <span className="px-2 py-0.5 rounded-md bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-200 font-semibold">
                            Perangkat Baru
                          </span>
                        )}
                        {ev.failed_attempts_before > 0 && (
                          <span className="px-2 py-0.5 rounded-md bg-rose-100 dark:bg-rose-950/70 text-rose-800 dark:text-rose-200 font-semibold">
                            {ev.failed_attempts_before}x Gagal Sebelumnya
                          </span>
                        )}
                        {ev.outcome === 'unregistered' && (
                          <span className="px-2 py-0.5 rounded-md bg-rose-100 dark:bg-rose-950/70 text-rose-800 dark:text-rose-200 font-semibold">
                            Tak Terdaftar
                          </span>
                        )}
                        {ctrl?.is_blocked && (
                          <span className="px-2 py-0.5 rounded-md bg-rose-100 dark:bg-rose-950/70 text-rose-800 dark:text-rose-200 font-semibold">
                            Diblokir
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 break-all">
                        {ev.device_id} · {ev.user_agent_summary}
                      </p>
                      {canControl && (
                        <div className="grid grid-cols-2 gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() =>
                              openControlModal({
                                uid: ev.uid,
                                label: ev.identifier_label,
                                perumahanId: ev.perumahan_id || 'global_admin',
                                mode: 'revoke_session',
                              })
                            }
                            className="min-h-[44px] inline-flex items-center justify-center gap-1 px-2.5 py-2 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 bg-slate-50 dark:bg-slate-800 cursor-pointer"
                          >
                            <KeyRound className="w-3.5 h-3.5" />
                            <span>Cabut Sesi</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              openControlModal({
                                uid: ev.uid,
                                label: ev.identifier_label,
                                perumahanId: ev.perumahan_id || 'global_admin',
                                mode: ctrl?.is_blocked ? 'unblock' : 'block',
                              })
                            }
                            className={`min-h-[44px] inline-flex items-center justify-center gap-1 px-2.5 py-2 text-xs font-semibold rounded-lg border cursor-pointer ${
                              ctrl?.is_blocked
                                ? 'text-emerald-800 dark:text-emerald-200 bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800'
                                : 'text-rose-700 dark:text-rose-200 bg-rose-50 dark:bg-rose-950/60 border-rose-200 dark:border-rose-800'
                            }`}
                          >
                            {ctrl?.is_blocked ? <Unlock className="w-3.5 h-3.5" /> : <Ban className="w-3.5 h-3.5" />}
                            <span>{ctrl?.is_blocked ? 'Buka Blokir' : 'Blokir Akun'}</span>
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Desktop Table View */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 uppercase tracking-wider text-[11px]">
                    <tr>
                      <th className="px-4 py-3 font-semibold">Waktu</th>
                      <th className="px-4 py-3 font-semibold">Akun &amp; Peran</th>
                      <th className="px-4 py-3 font-semibold">Metode &amp; Lingkungan</th>
                      <th className="px-4 py-3 font-semibold">Perangkat / Browser</th>
                      <th className="px-4 py-3 font-semibold">Indikator</th>
                      <th className="px-4 py-3 font-semibold text-right">Kontrol Sesi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {filteredLogins.map((ev) => {
                      const ctrl = controlsByUid.get(ev.uid);
                      const canControl = Boolean(ev.uid && ev.uid !== adminUid);
                      return (
                        <tr key={ev.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                          <td className="px-4 py-3 font-mono tabular-nums whitespace-nowrap text-slate-600 dark:text-slate-300">
                            {formatDateTimeId(ev.created_at)}
                          </td>
                          <td className="px-4 py-3 min-w-0">
                            <p className="font-semibold text-slate-900 dark:text-slate-100 break-all">
                              {ev.identifier_label}
                            </p>
                            <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                              {ev.role}
                            </p>
                          </td>
                          <td className="px-4 py-3">
                            <p className="font-medium text-slate-800 dark:text-slate-200">{ev.method}</p>
                            <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                              {ev.perumahan_id}
                            </p>
                          </td>
                          <td className="px-4 py-3 max-w-xs">
                            <p className="font-mono text-[11px] text-slate-700 dark:text-slate-300 break-all">
                              {ev.device_id}
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                              {ev.user_agent_summary}
                            </p>
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex flex-wrap gap-1">
                              {ev.is_new_device && (
                                <span className="px-2 py-0.5 rounded-md bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-200 font-semibold">
                                  Perangkat Baru
                                </span>
                              )}
                              {ev.failed_attempts_before > 0 && (
                                <span className="px-2 py-0.5 rounded-md bg-rose-100 dark:bg-rose-950/70 text-rose-800 dark:text-rose-200 font-semibold">
                                  {ev.failed_attempts_before}x Gagal
                                </span>
                              )}
                              {ev.outcome === 'unregistered' && (
                                <span className="px-2 py-0.5 rounded-md bg-rose-100 dark:bg-rose-950/70 text-rose-800 dark:text-rose-200 font-semibold">
                                  Tak Terdaftar
                                </span>
                              )}
                              {ev.outcome === 'recovered' && (
                                <span className="px-2 py-0.5 rounded-md bg-sky-100 dark:bg-sky-950/70 text-sky-800 dark:text-sky-200 font-semibold">
                                  Auto-Recover
                                </span>
                              )}
                              {ctrl?.is_blocked && (
                                <span className="px-2 py-0.5 rounded-md bg-rose-100 dark:bg-rose-950/70 text-rose-800 dark:text-rose-200 font-semibold">
                                  Diblokir
                                </span>
                              )}
                              {!ev.is_new_device &&
                                ev.failed_attempts_before === 0 &&
                                ev.outcome === 'success' &&
                                !ctrl?.is_blocked && (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 font-medium">
                                    <UserCheck className="w-3 h-3" /> Normal
                                  </span>
                                )}
                            </div>
                          </td>
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            {canControl ? (
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() =>
                                    openControlModal({
                                      uid: ev.uid,
                                      label: ev.identifier_label,
                                      perumahanId: ev.perumahan_id || 'global_admin',
                                      mode: 'revoke_session',
                                    })
                                  }
                                  className="px-2.5 py-1 text-[11px] font-semibold rounded-md border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                >
                                  Cabut Sesi
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    openControlModal({
                                      uid: ev.uid,
                                      label: ev.identifier_label,
                                      perumahanId: ev.perumahan_id || 'global_admin',
                                      mode: ctrl?.is_blocked ? 'unblock' : 'block',
                                    })
                                  }
                                  className={`px-2.5 py-1 text-[11px] font-semibold rounded-md border cursor-pointer ${
                                    ctrl?.is_blocked
                                      ? 'text-emerald-800 dark:text-emerald-200 border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/60'
                                      : 'text-rose-700 dark:text-rose-200 border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/60'
                                  }`}
                                >
                                  {ctrl?.is_blocked ? 'Buka Blokir' : 'Blokir'}
                                </button>
                              </div>
                            ) : (
                              <span className="text-[11px] text-slate-400">Akun aktif</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}

      {subView === 'infra' && (
        /* Infrastructure & Quota Monitoring View */
        <div className="space-y-4">
          {/* Action Bar */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-0.5 min-w-0">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Telemetry Kuota Cloud &amp; Kapasitas Aplikasi
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 break-words">
                Data ditarik langsung dari Cloudflare Pages Functions (<code className="font-mono">/api/infra-telemetry</code>) dan hitung agregasi Firestore (<code className="font-mono">getCountFromServer</code>).
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={infraLoading}
                onClick={() => void loadInfraTelemetry()}
                className="min-h-[44px] sm:min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${infraLoading ? 'animate-spin' : ''}`} />
                <span>{infraLoading ? 'Memuat...' : 'Muat Ulang Metrik'}</span>
              </button>
              <button
                type="button"
                disabled={!firestoreMetrics || savingSnapshot}
                onClick={() => void handleSaveSnapshot()}
                className="min-h-[44px] sm:min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg cursor-pointer"
              >
                {savingSnapshot ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Camera className="w-3.5 h-3.5" />
                )}
                <span>Simpan Snapshot</span>
              </button>
            </div>
          </div>

          {infraError && (
            <div className="p-3.5 bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 rounded-xl text-xs text-rose-800 dark:text-rose-200 break-words">
              {infraError}
            </div>
          )}

          {infraData && !infraData.endpointAvailable && (
            <div className="p-4 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-xl text-xs text-amber-950 dark:text-amber-200 space-y-1.5">
              <p className="font-semibold">
                Mode Pratinjau Tanpa Cloudflare Pages Functions
              </p>
              <p className="leading-relaxed break-words">
                {infraData.endpointMessage} Pastikan Anda mengisi Environment Variables di Cloudflare Pages (Settings &rarr; Environment variables):{' '}
                <code className="font-mono">CLOUDINARY_CLOUD_NAME</code>,{' '}
                <code className="font-mono">CLOUDINARY_API_KEY</code>,{' '}
                <code className="font-mono">CLOUDINARY_API_SECRET</code>,{' '}
                <code className="font-mono">CLOUDFLARE_API_TOKEN</code>,{' '}
                <code className="font-mono">CLOUDFLARE_ZONE_ID</code>.
              </p>
            </div>
          )}

          {infraLoading && !firestoreMetrics ? (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              {[0, 1, 2].map((idx) => (
                <div
                  key={idx}
                  className="h-64 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl animate-pulse"
                />
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              {/* Card 1: Cloudinary */}
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 flex flex-col justify-between space-y-4 min-w-0">
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <HardDrive className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
                      <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                        Kuota Media Cloudinary
                      </h4>
                    </div>
                    <a
                      href="https://console.cloudinary.com/"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 hover:underline shrink-0"
                    >
                      <span>Console</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>

                  {!infraData?.endpointAvailable || !cdn?.configured ? (
                    <div className="p-3 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-xs text-slate-600 dark:text-slate-300 space-y-2">
                      <p className="font-medium text-slate-800 dark:text-slate-200">
                        {infraData?.endpointAvailable
                          ? 'Variabel lingkungan Cloudinary belum lengkap di Cloudflare Pages:'
                          : 'Aktif setelah deploy ke Cloudflare Pages + variabel berikut:'}
                      </p>
                      <ul className="font-mono text-[11px] space-y-1 text-slate-700 dark:text-slate-300">
                        <li>CLOUDINARY_CLOUD_NAME (pkzlsjuw)</li>
                        <li>CLOUDINARY_API_KEY</li>
                        <li>CLOUDINARY_API_SECRET</li>
                      </ul>
                    </div>
                  ) : cdn.error ? (
                    <div className="p-3 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 rounded-lg text-xs text-rose-800 dark:text-rose-200 break-words">
                      {cdn.error}
                    </div>
                  ) : (
                    <div className="space-y-3 text-xs">
                      <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                        <span>Cloud: <strong className="font-mono text-slate-800 dark:text-slate-200">{cdn.cloudName}</strong></span>
                        <span>Paket: <strong className="text-slate-800 dark:text-slate-200">{cdn.plan || 'Free'}</strong></span>
                      </div>

                      {cdnCreditsPct !== null && (
                        <div className="space-y-1">
                          <div className="flex items-center justify-between">
                            <span className="text-slate-600 dark:text-slate-300">Pemakaian Kredit</span>
                            <span className="font-mono tabular-nums font-bold text-slate-900 dark:text-white">
                              {cdnCreditsPct}% ({cdn.creditsUsage ?? '-'} / {cdn.creditsLimit ?? '-'})
                            </span>
                          </div>
                          <div className="h-1.5 w-full bg-slate-100 dark:bg-slate-800 rounded-sm overflow-hidden">
                            <div
                              className={`h-full ${getQuotaBarClass(cdnCreditsPct)}`}
                              style={{ width: `${cdnCreditsPct}%` }}
                            />
                          </div>
                        </div>
                      )}

                      <div className="grid grid-cols-2 gap-2.5 pt-1">
                        <div className="p-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 rounded-lg">
                          <span className="block text-[11px] text-slate-500 dark:text-slate-400">Penyimpanan</span>
                          <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                            {formatBytesId(cdn.storageBytes)}
                          </span>
                          {cdnStoragePct !== null && (
                            <span className="block text-[10px] font-mono text-slate-500">{cdnStoragePct}% kuota</span>
                          )}
                        </div>
                        <div className="p-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 rounded-lg">
                          <span className="block text-[11px] text-slate-500 dark:text-slate-400">Bandwidth (30h)</span>
                          <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                            {formatBytesId(cdn.bandwidthBytes)}
                          </span>
                        </div>
                        <div className="p-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 rounded-lg">
                          <span className="block text-[11px] text-slate-500 dark:text-slate-400">Total File / Objek</span>
                          <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                            {(cdn.objectsUsage ?? cdn.resourcesCount ?? 0).toLocaleString('id-ID')}
                          </span>
                        </div>
                        <div className="p-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 rounded-lg">
                          <span className="block text-[11px] text-slate-500 dark:text-slate-400">Transformasi</span>
                          <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                            {(cdn.transformationsUsage ?? 0).toLocaleString('id-ID')}
                          </span>
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {cdn?.lastUpdated && (
                  <p className="text-[11px] font-mono text-slate-400 pt-2 border-t border-slate-100 dark:border-slate-800">
                    Update Cloudinary: {cdn.lastUpdated}
                  </p>
                )}
              </div>

              {/* Card 2: Cloudflare Traffic & WAF */}
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 flex flex-col justify-between space-y-4 min-w-0">
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <Cloud className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                      <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                        Cloudflare Traffic &amp; WAF
                      </h4>
                    </div>
                    <a
                      href="https://dash.cloudflare.com/"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 hover:underline shrink-0"
                    >
                      <span>Dashboard</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>

                  {!infraData?.endpointAvailable || !cf?.configured ? (
                    <div className="p-3 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-xs text-slate-600 dark:text-slate-300 space-y-2">
                      <p className="font-medium text-slate-800 dark:text-slate-200">
                        {infraData?.endpointAvailable
                          ? 'Variabel Cloudflare belum dikonfigurasi:'
                          : 'Aktif setelah deploy ke Cloudflare Pages + variabel berikut:'}
                      </p>
                      <ul className="font-mono text-[11px] space-y-1 text-slate-700 dark:text-slate-300">
                        <li>CLOUDFLARE_API_TOKEN (Zone.Analytics:Read)</li>
                        <li>CLOUDFLARE_ZONE_ID (Zone domain homyx.id)</li>
                      </ul>
                    </div>
                  ) : cf.error ? (
                    <div className="p-3 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 rounded-lg text-xs text-rose-800 dark:text-rose-200 break-words">
                      {cf.error}
                    </div>
                  ) : (
                    <div className="space-y-3 text-xs">
                      <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                        <span>Periode: <strong className="font-mono text-slate-800 dark:text-slate-200">{cf.windowLabel}</strong></span>
                      </div>

                      <div className="grid grid-cols-2 gap-2.5">
                        <div className="p-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 rounded-lg">
                          <span className="block text-[11px] text-slate-500 dark:text-slate-400">Total Request</span>
                          <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                            {(cf.requestsTotal ?? 0).toLocaleString('id-ID')}
                          </span>
                          {cf.requestsTotal ? (
                            <span className="block text-[10px] font-mono text-slate-500">
                              {Math.round(((cf.cachedRequestsTotal ?? 0) / cf.requestsTotal) * 100)}% cached
                            </span>
                          ) : null}
                        </div>
                        <div className="p-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 rounded-lg">
                          <span className="block text-[11px] text-slate-500 dark:text-slate-400">Ancaman / Threats</span>
                          <span
                            className={`font-mono tabular-nums font-bold ${
                              (cf.threatsTotal ?? 0) > 0
                                ? 'text-rose-600 dark:text-rose-400'
                                : 'text-emerald-700 dark:text-emerald-400'
                            }`}
                          >
                            {(cf.threatsTotal ?? 0).toLocaleString('id-ID')}
                          </span>
                        </div>
                        <div className="p-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 rounded-lg">
                          <span className="block text-[11px] text-slate-500 dark:text-slate-400">Bandwidth Edge</span>
                          <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                            {formatBytesId(cf.bytesTotal)}
                          </span>
                        </div>
                        <div className="p-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 rounded-lg">
                          <span className="block text-[11px] text-slate-500 dark:text-slate-400">Pengunjung Unik</span>
                          <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                            {(cf.uniquesTotal ?? 0).toLocaleString('id-ID')}
                          </span>
                        </div>
                      </div>

                      {cf.wafAvailable && cf.wafEvents && cf.wafEvents.length > 0 && (
                        <div className="p-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 rounded-lg space-y-1">
                          <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                            Aksi WAF (24 Jam Terakhir):
                          </span>
                          <div className="flex flex-wrap gap-2 text-[11px] font-mono">
                            {cf.wafEvents.map((we) => (
                              <span key={we.action} className="text-slate-700 dark:text-slate-300">
                                {we.action}: <strong>{we.count}</strong>
                              </span>
                            ))}
                          </div>
                        </div>
                      )}
                      {cf.wafNote && (
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                          {cf.wafNote}
                        </p>
                      )}
                    </div>
                  )}
                </div>

                <p className="text-[11px] text-slate-400 pt-2 border-t border-slate-100 dark:border-slate-800">
                  Sumber: Cloudflare GraphQL Analytics API
                </p>
              </div>

              {/* Card 3: Firestore & Auth Starter Tier */}
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 flex flex-col justify-between space-y-4 min-w-0">
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <Database className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                        Kapasitas Firestore (Starter Tier)
                      </h4>
                    </div>
                    <a
                      href="https://console.firebase.google.com/project/gen-lang-client-0221162068/firestore/databases/ai-studio-9aed2c2a-ba31-46b2-ac32-e79fb9c5ae8d/usage"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 hover:underline shrink-0"
                    >
                      <span>Usage Console</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>

                  {firestoreMetrics ? (
                    <div className="space-y-3 text-xs">
                      <div className="grid grid-cols-2 gap-2.5">
                        <div className="p-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 rounded-lg">
                          <span className="block text-[11px] text-slate-500 dark:text-slate-400">Perumahan / Tenant</span>
                          <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                            {firestoreMetrics.tenantsCount.toLocaleString('id-ID')}
                          </span>
                        </div>
                        <div className="p-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 rounded-lg">
                          <span className="block text-[11px] text-slate-500 dark:text-slate-400">Akun Warga / Pengurus</span>
                          <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                            {firestoreMetrics.totalResidentDirCount.toLocaleString('id-ID')}
                          </span>
                        </div>
                        <div className="p-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 rounded-lg">
                          <span className="block text-[11px] text-slate-500 dark:text-slate-400">Tagihan &amp; Pembayaran</span>
                          <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                            {(firestoreMetrics.tagihanCount + firestoreMetrics.pembayaranCount).toLocaleString('id-ID')}
                          </span>
                        </div>
                        <div className="p-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 rounded-lg">
                          <span className="block text-[11px] text-slate-500 dark:text-slate-400">Log Audit &amp; Alert</span>
                          <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                            {(
                              firestoreMetrics.adminLogsCount +
                              firestoreMetrics.loginEventsCount +
                              firestoreMetrics.securityAlertsCount
                            ).toLocaleString('id-ID')}
                          </span>
                        </div>
                      </div>

                      <div className="p-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 rounded-lg flex items-center justify-between gap-2">
                        <span className="text-slate-600 dark:text-slate-300">Total Dokumen Terpantau</span>
                        <span className="font-mono tabular-nums font-bold text-slate-900 dark:text-white">
                          {firestoreMetrics.totalEstimatedDocs.toLocaleString('id-ID')} dok
                        </span>
                      </div>

                      <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                        Starter Tier tidak mengekspos API Cloud Monitoring read/write harian; bila error <code className="font-mono">resource-exhausted</code> terjadi di pengguna, sistem otomatis mencatat alert Kritis ke pusat keamanan.
                      </p>
                    </div>
                  ) : (
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Klik &quot;Muat Ulang Metrik&quot; untuk menghitung dokumen aktif Firestore.
                    </p>
                  )}
                </div>

                <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[11px]">
                  <span className="text-slate-400">Firebase Auth Users:</span>
                  <a
                    href="https://console.firebase.google.com/project/gen-lang-client-0221162068/authentication/users"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-400 hover:underline"
                  >
                    <span>Buka Auth Console</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              </div>
            </div>
          )}

          {/* Per-Tenant Document Footprint */}
          {firestoreMetrics && firestoreMetrics.tenantBreakdown.length > 0 && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Distribusi Dokumen Utama per Perumahan ({firestoreMetrics.tenantBreakdown.length})
                </h4>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  Diurutkan berdasarkan jumlah akun terbanyak
                </span>
              </div>
              <div className="md:hidden divide-y divide-slate-200 dark:divide-slate-800">
                {firestoreMetrics.tenantBreakdown.map((tb) => (
                  <div key={tb.perumahanId} className="p-3.5 flex items-center justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {tb.namaPerumahan}
                      </p>
                      <p className="font-mono text-[11px] text-slate-500 truncate">{tb.perumahanId}</p>
                    </div>
                    <div className="text-right font-mono tabular-nums shrink-0">
                      <p className="font-semibold text-slate-900 dark:text-slate-100">{tb.usersCount} akun</p>
                      <p className="text-[11px] text-slate-500">{tb.pembayaranCount} bayar</p>
                    </div>
                  </div>
                ))}
              </div>
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 uppercase tracking-wider text-[11px]">
                    <tr>
                      <th className="px-4 py-2.5 font-semibold">Nama Perumahan</th>
                      <th className="px-4 py-2.5 font-semibold">ID Tenant</th>
                      <th className="px-4 py-2.5 font-semibold text-right">Akun Direktori</th>
                      <th className="px-4 py-2.5 font-semibold text-right">Dokumen Pembayaran</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {firestoreMetrics.tenantBreakdown.map((tb) => (
                      <tr key={tb.perumahanId} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                        <td className="px-4 py-2.5 font-semibold text-slate-900 dark:text-slate-100">
                          {tb.namaPerumahan}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-slate-600 dark:text-slate-300">
                          {tb.perumahanId}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                          {tb.usersCount.toLocaleString('id-ID')}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                          {tb.pembayaranCount.toLocaleString('id-ID')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Saved Usage Snapshots History */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Riwayat Snapshot Kapasitas Infrastruktur ({usageSnapshots.length})
              </h4>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                Gunakan tombol &quot;Simpan Snapshot&quot; untuk mencatat jejak berkala
              </span>
            </div>
            {usageSnapshots.length === 0 ? (
              <p className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                Belum ada snapshot tersimpan. Klik &quot;Simpan Snapshot&quot; di atas setelah memuat metrik.
              </p>
            ) : (
              <>
                <div className="md:hidden divide-y divide-slate-200 dark:divide-slate-800">
                  {usageSnapshots.slice(0, 20).map((snap) => (
                    <div key={snap.id} className="p-3.5 space-y-1 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                          {formatDateTimeId(snap.created_at)}
                        </span>
                        <span className="text-[11px] text-slate-500 truncate">{snap.captured_by}</span>
                      </div>
                      <p className="text-slate-600 dark:text-slate-300 font-mono text-[11px]">
                        Firestore: {snap.firestore_tenants_count} tenant · {snap.firestore_users_count} akun · {snap.firestore_logs_count} log
                      </p>
                      {(typeof snap.cloudinary_credits_pct === 'number' ||
                        typeof snap.cloudflare_requests_24h === 'number') && (
                        <p className="text-slate-500 font-mono text-[11px]">
                          {typeof snap.cloudinary_credits_pct === 'number'
                            ? `Cloudinary: ${snap.cloudinary_credits_pct}% kredit (${formatBytesId(snap.cloudinary_storage_bytes)})`
                            : ''}
                          {typeof snap.cloudinary_credits_pct === 'number' &&
                          typeof snap.cloudflare_requests_24h === 'number'
                            ? ' · '
                            : ''}
                          {typeof snap.cloudflare_requests_24h === 'number'
                            ? `CF: ${snap.cloudflare_requests_24h.toLocaleString('id-ID')} req (${snap.cloudflare_threats_24h ?? 0} threats)`
                            : ''}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 uppercase tracking-wider text-[11px]">
                      <tr>
                        <th className="px-4 py-2.5 font-semibold">Waktu Snapshot</th>
                        <th className="px-4 py-2.5 font-semibold">Admin</th>
                        <th className="px-4 py-2.5 font-semibold text-right">Tenant / Akun / Log</th>
                        <th className="px-4 py-2.5 font-semibold text-right">Cloudinary</th>
                        <th className="px-4 py-2.5 font-semibold text-right">Cloudflare</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {usageSnapshots.slice(0, 20).map((snap) => (
                        <tr key={snap.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                          <td className="px-4 py-2.5 font-mono tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                            {formatDateTimeId(snap.created_at)}
                          </td>
                          <td className="px-4 py-2.5 text-slate-700 dark:text-slate-300 break-all">
                            {snap.captured_by}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                            {snap.firestore_tenants_count} / {snap.firestore_users_count} / {snap.firestore_logs_count}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                            {typeof snap.cloudinary_credits_pct === 'number'
                              ? `${snap.cloudinary_credits_pct}% (${formatBytesId(snap.cloudinary_storage_bytes)})`
                              : '-'}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                            {typeof snap.cloudflare_requests_24h === 'number'
                              ? `${snap.cloudflare_requests_24h.toLocaleString('id-ID')} req · ${snap.cloudflare_threats_24h ?? 0} threats`
                              : '-'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Account Control Modal */}
      {controlModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 dark:bg-black/75 flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={(e) => void handleSubmitControlModal(e)}
            className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 space-y-4 my-auto shadow-xl"
          >
            <div className="flex items-start justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
              <div className="min-w-0">
                <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  {controlModal.mode === 'block'
                    ? 'Blokir Akun Pengguna'
                    : controlModal.mode === 'revoke_session'
                    ? 'Cabut Sesi Login Aktif'
                    : 'Aktifkan Kembali Akun'}
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400 break-all mt-0.5">
                  Target: {controlModal.label} (UID: {controlModal.uid})
                </p>
              </div>
              <button
                type="button"
                disabled={controlBusy}
                onClick={() => setControlModal(null)}
                className="min-w-[44px] min-h-[44px] sm:min-w-[36px] sm:min-h-[36px] inline-flex items-center justify-center p-1.5 text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 rounded-lg cursor-pointer shrink-0"
                aria-label="Tutup"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              {controlModal.mode === 'block'
                ? 'Akun akan langsung dikeluarkan (sign-out) secara real-time di perangkat aktif dan akses baca/tulis Firestore diblokir sampai dibuka kembali.'
                : controlModal.mode === 'revoke_session'
                ? 'Semua sesi token yang dibuat sebelum detik ini akan ditolak oleh Firestore Rules dan pengguna diminta login ulang.'
                : 'Blokir akun akan dicabut sehingga pengguna dapat login dan mengakses portal perumahannya kembali.'}
            </p>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Alasan Tindakan (Wajib · Tercatat di Log Audit)
              </label>
              <textarea
                rows={3}
                required
                minLength={3}
                maxLength={500}
                disabled={controlBusy}
                value={controlReason}
                onChange={(e) => setControlReason(e.target.value)}
                placeholder="Tuliskan alasan keamanan atau administrasi..."
                className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg"
              />
            </div>

            {controlError && (
              <div className="p-2.5 bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 rounded-lg text-xs text-rose-800 dark:text-rose-200">
                {controlError}
              </div>
            )}

            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={controlBusy}
                onClick={() => setControlModal(null)}
                className="w-full sm:w-auto min-h-[44px] px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={controlBusy}
                className={`w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white rounded-lg cursor-pointer disabled:opacity-50 ${
                  controlModal.mode === 'block'
                    ? 'bg-rose-700 hover:bg-rose-800'
                    : controlModal.mode === 'revoke_session'
                    ? 'bg-amber-600 hover:bg-amber-700'
                    : 'bg-emerald-700 hover:bg-emerald-800'
                }`}
              >
                {controlBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>
                  {controlModal.mode === 'block'
                    ? 'Konfirmasi Blokir Akun'
                    : controlModal.mode === 'revoke_session'
                    ? 'Konfirmasi Cabut Sesi'
                    : 'Aktifkan Kembali'}
                </span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
