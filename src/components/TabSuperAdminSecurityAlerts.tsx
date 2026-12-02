import { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCheck,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  KeyRound,
  MonitorSmartphone,
  Search,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import {
  bulkMarkAlertsReviewed,
  evaluateSecurityAlerts,
  saveSecurityAlertStatus,
  type ComputedSecurityAlert,
} from '../services/securityAlertService';
import type {
  LogAktivitasAdmin,
  PermohonanHapusAkun,
  Perumahan,
  SecurityAlert,
  SecurityAlertCategory,
  SecurityAlertSeverity,
  SecurityAlertStatus,
  SecurityLoginEvent,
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
  adminEmail: string;
  onFeedback: (msg: string) => void;
  onEscalateToPdp: (payload: EscalatedIncidentPayload) => void;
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

export function TabSuperAdminSecurityAlerts({
  perumahanList,
  adminLogs,
  loginEvents,
  deletionRequests,
  storedAlerts,
  adminEmail,
  onFeedback,
  onEscalateToPdp,
}: TabSuperAdminSecurityAlertsProps) {
  const [subView, setSubView] = useState<'alerts' | 'logins'>('alerts');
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
    return {
      activeCount: active.length,
      newCount: newlyDetected.length,
      highOrCriticalCount: highOrCritical.length,
      adminActivityCount: adminActivityAlerts.length,
      anomalousLoginCount: anomalousLogins.length,
    };
  }, [computedAlerts, loginEvents]);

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

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <div className="bg-slate-900 dark:bg-slate-900 border border-slate-800 rounded-xl p-4 sm:p-5 text-white space-y-3">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-emerald-300">
              <ShieldAlert className="w-4 h-4 shrink-0" />
              <span>Pusat Alert Keamanan · Tahap 1 (Aplikasi &amp; Auth Guard)</span>
            </div>
            <h2 className="text-base sm:text-lg font-bold text-white">
              Pemantauan Anomali Aktivitas Pengurus, Super Admin &amp; Login Aplikasi
            </h2>
            <p className="text-xs text-slate-300 leading-relaxed max-w-3xl break-words">
              Mendeteksi otomatis perubahan sensitif (rekening/QRIS, penghapusan warga, perubahan peran, aksi Super Admin, lonjakan aktivitas/jam tidak wajar 00–05 WIB) serta login perangkat baru, percobaan gagal berulang, dan akun tak terdaftar.
            </p>
          </div>
          {stats.newCount > 0 && (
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
            <strong className="text-slate-200">Cakupan Tahap 1:</strong> Audit log internal + login sesi aplikasi + SLA hapus akun PDP.
          </span>
          <span>
            <strong className="text-slate-200">Tahap 2 (Opsional Cloud):</strong> Metrik Firestore storage, Cloudflare WAF, &amp; Cloudinary usage via backend webhook/Cloud Function.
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
            {stats.newCount} baru · perlu perhatian
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 sm:p-4 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Kritis / Tinggi
            </span>
            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
          </div>
          <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
            {stats.highOrCriticalCount}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            Prioritas peninjauan cepat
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
            Dari {adminLogs.length} log audit admin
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
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg w-full sm:w-auto">
            <button
              type="button"
              onClick={() => setSubView('alerts')}
              className={`min-h-[44px] sm:min-h-[36px] px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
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
              className={`min-h-[44px] sm:min-h-[36px] px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
                subView === 'logins'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Telemetry Login ({loginEvents.length})
            </button>
          </div>

          <div className="relative flex-1 sm:max-w-xs">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari akun, perumahan, atau detail..."
              className="w-full min-h-[44px] sm:min-h-[38px] pl-9 pr-3 py-2 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
            />
          </div>
        </div>

        {subView === 'alerts' ? (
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
            </select>
          </div>
        ) : (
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
      {subView === 'alerts' ? (
        filteredAlerts.length === 0 ? (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center space-y-2">
            <ShieldCheck className="w-8 h-8 text-emerald-600 dark:text-emerald-400 mx-auto" />
            <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Tidak ada alert keamanan pada filter ini
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Sistem terus memantau log aktivitas pengurus, aksi Super Admin, dan sesi login secara real-time.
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
                      </div>
                      <h3 className="text-sm sm:text-base font-semibold text-slate-900 dark:text-slate-100 break-words">
                        {alert.title}
                      </h3>
                    </div>
                    <span className="inline-flex items-center gap-1 text-[11px] font-mono text-slate-500 dark:text-slate-400 shrink-0">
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
                      {(alert.severity === 'kritis' || alert.severity === 'tinggi') && (
                        <button
                          type="button"
                          onClick={() => {
                            const hasValidPerumahan =
                              Boolean(alert.perumahan_id) &&
                              alert.perumahan_id !== 'global_admin' &&
                              alert.perumahan_id !== 'unregistered';
                            const hasValidUid =
                              Boolean(alert.actor_uid) &&
                              alert.actor_uid !== 'system' &&
                              alert.actor_uid !== 'unknown';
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
        )
      ) : (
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
                {filteredLogins.map((ev) => (
                  <div key={ev.id} className="p-4 space-y-2 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-900 dark:text-slate-100 break-all">
                          {ev.identifier_label}
                        </p>
                        <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                          {ev.role} · {ev.perumahan_id}
                        </p>
                      </div>
                      <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 shrink-0">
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
                      {ev.outcome === 'recovered' && (
                        <span className="px-2 py-0.5 rounded-md bg-sky-100 dark:bg-sky-950/70 text-sky-800 dark:text-sky-200 font-semibold">
                          Auto-Recover
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 break-all">
                      {ev.device_id} · {ev.user_agent_summary}
                    </p>
                  </div>
                ))}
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
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {filteredLogins.map((ev) => (
                      <tr key={ev.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                        <td className="px-4 py-3 font-mono whitespace-nowrap text-slate-600 dark:text-slate-300">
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
                            {!ev.is_new_device &&
                              ev.failed_attempts_before === 0 &&
                              ev.outcome === 'success' && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 font-medium">
                                  <UserCheck className="w-3 h-3" /> Normal
                                </span>
                              )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
