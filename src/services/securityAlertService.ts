import type { User } from 'firebase/auth';
import {
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { auth, db } from '../firebase';
import { handleFirestoreError, OperationType } from '../lib/firestoreErrors';
import { recordAdminActivity } from './auditService';
import type {
  LogAktivitasAdmin,
  PermohonanHapusAkun,
  Perumahan,
  SecurityAlert,
  SecurityAlertCategory,
  SecurityAlertSeverity,
  SecurityAlertSource,
  SecurityAlertStatus,
  SecurityLoginEvent,
  SecurityLoginMethod,
  SecurityLoginOutcome,
  UserRole,
} from '../types/guyub';

const DEVICE_ID_KEY = 'homyx_device_id';
const KNOWN_UIDS_KEY = 'homyx_known_uids';
const PENDING_METHOD_KEY = 'homyx_pending_login_method';
const FAIL_BUFFER_KEY = 'homyx_login_fail_log';
const SESSION_LOGGED_PREFIX = 'homyx_login_logged_';

interface LocalFailEntry {
  ts: number;
  method: SecurityLoginMethod;
  code: string;
}

export interface ComputedSecurityAlert {
  id: string;
  ref_key: string;
  source: SecurityAlertSource;
  category: SecurityAlertCategory;
  severity: SecurityAlertSeverity;
  title: string;
  description: string;
  perumahan_id: string;
  perumahan_nama?: string;
  actor_uid: string;
  actor_label: string;
  status: SecurityAlertStatus;
  catatan_admin?: string;
  reviewed_by?: string;
  timestampMs: number;
  createdAt: Timestamp | null;
  isPersisted: boolean;
}

function safeIdToken(raw: string, maxLen = 96): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').replace(/_+/g, '_');
  return (cleaned || 'item').slice(0, maxLen);
}

export function getOrCreateDeviceId(): string {
  try {
    const existing = localStorage.getItem(DEVICE_ID_KEY);
    if (existing && /^[a-zA-Z0-9_-]{8,64}$/.test(existing)) {
      return existing;
    }
    const rand =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID().replace(/-/g, '').slice(0, 20)
        : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
    const nextId = `dev_${rand}`.slice(0, 48);
    localStorage.setItem(DEVICE_ID_KEY, nextId);
    return nextId;
  } catch {
    return 'dev_ephemeral';
  }
}

export function getUserAgentSummary(): string {
  try {
    const ua = navigator.userAgent || 'Unknown Browser';
    let os = 'Desktop';
    if (/Android/i.test(ua)) os = 'Android';
    else if (/iPhone|iPad|iPod/i.test(ua)) os = 'iOS';
    else if (/Windows/i.test(ua)) os = 'Windows';
    else if (/Mac OS X/i.test(ua)) os = 'macOS';
    else if (/Linux/i.test(ua)) os = 'Linux';

    let browser = 'Browser';
    if (/Edg\//i.test(ua)) browser = 'Edge';
    else if (/Chrome\//i.test(ua) && !/Chromium/i.test(ua)) browser = 'Chrome';
    else if (/Safari\//i.test(ua) && !/Chrome/i.test(ua)) browser = 'Safari';
    else if (/Firefox\//i.test(ua)) browser = 'Firefox';

    return `${os} · ${browser} (${ua.slice(0, 120)})`.slice(0, 200);
  } catch {
    return 'Browser tidak diketahui';
  }
}

export function markAuthMethodPending(method: SecurityLoginMethod, uidToReset?: string): void {
  try {
    sessionStorage.setItem(PENDING_METHOD_KEY, method);
    if (uidToReset) {
      sessionStorage.removeItem(`${SESSION_LOGGED_PREFIX}${uidToReset}`);
    } else {
      // Clear any previous session login markers so explicit sign-ins always log fresh telemetry
      for (let i = sessionStorage.length - 1; i >= 0; i--) {
        const key = sessionStorage.key(i);
        if (key && key.startsWith(SESSION_LOGGED_PREFIX)) {
          sessionStorage.removeItem(key);
        }
      }
    }
  } catch {
    // Ignore storage quota / private mode restrictions
  }
}

export function consumePendingAuthMethod(): SecurityLoginMethod {
  try {
    const val = sessionStorage.getItem(PENDING_METHOD_KEY);
    sessionStorage.removeItem(PENDING_METHOD_KEY);
    if (val === 'google' || val === 'email_password' || val === 'phone_pin') {
      return val;
    }
  } catch {
    // ignore
  }
  return 'session_sync';
}

export function recordClientLoginFailure(method: SecurityLoginMethod, errorCode = 'auth_error'): void {
  try {
    const now = Date.now();
    const raw = localStorage.getItem(FAIL_BUFFER_KEY);
    const parsed: LocalFailEntry[] = raw ? JSON.parse(raw) : [];
    const recent = Array.isArray(parsed)
      ? parsed.filter((item) => item && typeof item.ts === 'number' && now - item.ts <= 15 * 60 * 1000)
      : [];
    recent.push({
      ts: now,
      method,
      code: String(errorCode || 'auth_error').slice(0, 48),
    });
    localStorage.setItem(FAIL_BUFFER_KEY, JSON.stringify(recent.slice(-20)));
  } catch {
    // ignore
  }
}

export function consumePendingLoginFailures(): {
  count: number;
  hasRateLimit: boolean;
} {
  try {
    const now = Date.now();
    const raw = localStorage.getItem(FAIL_BUFFER_KEY);
    localStorage.removeItem(FAIL_BUFFER_KEY);
    if (!raw) return { count: 0, hasRateLimit: false };
    const parsed: LocalFailEntry[] = JSON.parse(raw);
    if (!Array.isArray(parsed)) return { count: 0, hasRateLimit: false };
    const recent = parsed.filter((item) => typeof item?.ts === 'number' && now - item.ts <= 15 * 60 * 1000);
    return {
      count: Math.min(recent.length, 100),
      hasRateLimit: recent.some((item) => item.code.includes('too-many-requests')),
    };
  } catch {
    return { count: 0, hasRateLimit: false };
  }
}

function checkAndRememberDeviceForUid(uid: string): boolean {
  try {
    const raw = localStorage.getItem(KNOWN_UIDS_KEY);
    const list: string[] = raw ? JSON.parse(raw) : [];
    const safeList = Array.isArray(list) ? list : [];
    const isNew = !safeList.includes(uid);
    if (isNew) {
      localStorage.setItem(KNOWN_UIDS_KEY, JSON.stringify([...safeList.slice(-19), uid]));
    }
    return isNew;
  } catch {
    return false;
  }
}

export interface RecordLoginEventParams {
  user: User;
  perumahanId: string;
  role: UserRole | 'unregistered';
  outcome: SecurityLoginOutcome;
  method?: SecurityLoginMethod;
}

/**
 * Records an authenticated login telemetry event once per browser session
 * (and on every explicit login action) without blocking sign-in UX.
 */
export async function recordAuthenticatedLoginEvent({
  user,
  perumahanId,
  role,
  outcome,
  method,
}: RecordLoginEventParams): Promise<void> {
  if (!user || !user.uid) return;
  const sessionKey = `${SESSION_LOGGED_PREFIX}${user.uid}`;
  let alreadyLoggedThisSession = false;
  try {
    alreadyLoggedThisSession = sessionStorage.getItem(sessionKey) === '1';
  } catch {
    alreadyLoggedThisSession = false;
  }

  const resolvedMethod = method || consumePendingAuthMethod();
  // Skip redundant telemetry on pure page refresh if already logged in this session
  if (alreadyLoggedThisSession && resolvedMethod === 'session_sync') {
    return;
  }

  const { count: failedBefore, hasRateLimit } = consumePendingLoginFailures();
  const deviceId = getOrCreateDeviceId();
  const isNewDevice = checkAndRememberDeviceForUid(user.uid);
  const safePerumahanId = safeIdToken(perumahanId || 'unregistered', 128);
  const safeUid = safeIdToken(user.uid, 128);
  const identifierLabel = (user.email || user.displayName || user.uid).trim().slice(0, 254);
  const eventId = `evt_${safeUid.slice(0, 24)}_${Date.now().toString(36)}_${Math.random()
    .toString(36)
    .slice(2, 6)}`;

  try {
    await setDoc(doc(db, 'security_login_events', eventId), {
      uid: safeUid,
      identifier_label: identifierLabel,
      perumahan_id: safePerumahanId,
      role,
      method: resolvedMethod,
      outcome,
      device_id: deviceId.slice(0, 64),
      user_agent_summary: getUserAgentSummary(),
      failed_attempts_before: failedBefore,
      is_new_device: isNewDevice,
      created_at: serverTimestamp(),
    });

    try {
      sessionStorage.setItem(sessionKey, '1');
    } catch {
      // ignore
    }

    // Auto-raise persistent Security Alert for high-signal login anomalies
    const isAdminOrPrivileged =
      role === 'super_admin' ||
      role === 'ketua_rt' ||
      role === 'sekretaris' ||
      role === 'bendahara' ||
      role === 'pengurus';

    let alertPayload: {
      category: SecurityAlertCategory;
      severity: SecurityAlertSeverity;
      title: string;
      description: string;
    } | null = null;

    if (failedBefore >= 2 || hasRateLimit) {
      alertPayload = {
        category: 'Percobaan Gagal Berulang',
        severity: failedBefore >= 4 || role === 'super_admin' || hasRateLimit ? 'kritis' : 'tinggi',
        title: `Login setelah ${failedBefore}x percobaan gagal (${role.toUpperCase()})`,
        description: `Akun ${identifierLabel} berhasil masuk lewat ${resolvedMethod} setelah mengalami ${failedBefore} percobaan gagal dalam 15 menit terakhir${hasRateLimit ? ' (termasuk rate-limit auth/too-many-requests)' : ''}. Perangkat: ${deviceId}.`,
      };
    } else if (outcome === 'unregistered') {
      alertPayload = {
        category: 'Akses Akun Tak Terdaftar',
        severity: 'sedang',
        title: 'Akun tidak terdaftar mencoba mengakses portal',
        description: `Akun ${identifierLabel} melakukan autentikasi (${resolvedMethod}) namun belum terdaftar di whitelist atau perumahan mana pun. Perangkat: ${deviceId}.`,
      };
    } else if (outcome === 'recovered') {
      alertPayload = {
        category: 'Login Tidak Wajar',
        severity: 'sedang',
        title: 'Pemulihan otomatis akun soft-delete saat login',
        description: `Akun ${identifierLabel} (${role}) sebelumnya berstatus terhapus/arsip dan dipulihkan otomatis ketika login kembali dari perangkat ${deviceId}.`,
      };
    } else if (isNewDevice && isAdminOrPrivileged && resolvedMethod !== 'session_sync') {
      alertPayload = {
        category: 'Login Tidak Wajar',
        severity: role === 'super_admin' ? 'tinggi' : 'sedang',
        title: `Login ${role === 'super_admin' ? 'Super Admin' : 'Pengurus'} dari perangkat/browser baru`,
        description: `Akun ${identifierLabel} (${role}) login menggunakan ${resolvedMethod} dari browser/perangkat baru (${deviceId} · ${getUserAgentSummary()}).`,
      };
    }

    if (alertPayload) {
      const alertId = `lg_${safeIdToken(eventId, 120)}`;
      await setDoc(doc(db, 'security_alerts', alertId), {
        ref_key: `login_${eventId}`,
        source: 'login_guard',
        category: alertPayload.category,
        severity: alertPayload.severity,
        title: alertPayload.title.slice(0, 180),
        description: alertPayload.description.slice(0, 1200),
        perumahan_id: safePerumahanId,
        actor_uid: safeUid,
        actor_label: identifierLabel.slice(0, 180),
        status: 'baru',
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      });
    }
  } catch (err) {
    // Telemetry should never interrupt legitimate login; log permission issues clearly in console
    console.warn('Security telemetry write skipped:', err);
  }
}

export function timestampToMs(ts: Timestamp | null | undefined): number {
  if (!ts) return 0;
  try {
    if (typeof ts.toMillis === 'function') return ts.toMillis();
  } catch {
    // ignore
  }
  return 0;
}

function getWibHour(ms: number): number {
  if (!ms) return 12;
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      hour: 'numeric',
      hour12: false,
      timeZone: 'Asia/Jakarta',
    }).format(new Date(ms));
    const h = Number(parts);
    return Number.isFinite(h) ? h : new Date(ms).getHours();
  } catch {
    return new Date(ms).getHours();
  }
}

export function evaluateSecurityAlerts(params: {
  adminLogs: LogAktivitasAdmin[];
  loginEvents: SecurityLoginEvent[];
  deletionRequests: PermohonanHapusAkun[];
  storedAlerts: SecurityAlert[];
  perumahanList: Perumahan[];
}): ComputedSecurityAlert[] {
  const { adminLogs, loginEvents, deletionRequests, storedAlerts, perumahanList } = params;

  const perumNameMap = new Map<string, string>();
  perumahanList.forEach((p) => {
    perumNameMap.set(p.id, `${p.nama_perumahan} (${p.rt_rw})`);
  });
  perumNameMap.set('global_admin', 'Platform Homyx (Global)');
  perumNameMap.set('unregistered', 'Belum Terdaftar di Perumahan');

  const storedByRef = new Map<string, SecurityAlert>();
  storedAlerts.forEach((a) => {
    storedByRef.set(a.ref_key, a);
  });

  const computedMap = new Map<string, ComputedSecurityAlert>();

  const pushCandidate = (candidate: Omit<ComputedSecurityAlert, 'id' | 'status' | 'catatan_admin' | 'reviewed_by' | 'isPersisted' | 'perumahan_nama'>) => {
    const persisted = storedByRef.get(candidate.ref_key);
    computedMap.set(candidate.ref_key, {
      ...candidate,
      id: persisted ? persisted.id : `sa_${safeIdToken(candidate.ref_key, 110)}`,
      perumahan_nama: perumNameMap.get(candidate.perumahan_id) || candidate.perumahan_id,
      status: persisted ? persisted.status : 'baru',
      catatan_admin: persisted?.catatan_admin,
      reviewed_by: persisted?.reviewed_by,
      createdAt: persisted?.created_at || candidate.createdAt,
      isPersisted: Boolean(persisted),
    });
  };

  // 1. Include all persisted alerts first (including login_guard & manual alerts)
  storedAlerts.forEach((sa) => {
    computedMap.set(sa.ref_key, {
      id: sa.id,
      ref_key: sa.ref_key,
      source: sa.source,
      category: sa.category,
      severity: sa.severity,
      title: sa.title,
      description: sa.description,
      perumahan_id: sa.perumahan_id,
      perumahan_nama: perumNameMap.get(sa.perumahan_id) || sa.perumahan_id,
      actor_uid: sa.actor_uid,
      actor_label: sa.actor_label,
      status: sa.status,
      catatan_admin: sa.catatan_admin,
      reviewed_by: sa.reviewed_by,
      timestampMs: timestampToMs(sa.updated_at || sa.created_at),
      createdAt: sa.created_at,
      isPersisted: true,
    });
  });

  // 2. Analyze adminLogs for sensitive actions, Super Admin actions, and off-hour actions
  const actorTimestamps = new Map<string, Array<{ ms: number; log: LogAktivitasAdmin }>>();

  adminLogs.forEach((log) => {
    const ms = timestampToMs(log.created_at);
    const list = actorTimestamps.get(log.actor_uid) || [];
    list.push({ ms, log });
    actorTimestamps.set(log.actor_uid, list);

    const text = `${log.jenis_aktivitas} ${log.detail} ${log.target_info || ''}`.toLowerCase();
    const actorLabel = log.actor_email
      ? `${log.actor_nama} (${log.actor_email})`
      : log.actor_nama;

    if (log.actor_role === 'super_admin') {
      const isHighSuper =
        /tarif|harga|verifikasi|hapus|permanen|sandbox|insiden|koreksi|pdp|rekening/.test(text);
      pushCandidate({
        ref_key: `log_${log.id}`,
        source: 'activity_audit',
        category: 'Aksi Super Admin',
        severity: isHighSuper ? 'tinggi' : 'sedang',
        title: `Super Admin: ${log.jenis_aktivitas}`,
        description: `${log.detail}${log.target_info ? ` (Target: ${log.target_info})` : ''}`.slice(0, 1200),
        perumahan_id: log.perumahan_id || 'global_admin',
        actor_uid: log.actor_uid,
        actor_label: actorLabel.slice(0, 180),
        timestampMs: ms,
        createdAt: log.created_at,
      });
      return;
    }

    const isPaymentOrSettingSensitive =
      log.kategori === 'Pengaturan & Backup' ||
      /rekening|qris|payment|bank|backup|export|ekspor|unduh/.test(text);
    const isResidentDeletionOrRole =
      /hapus permanen|permanen|arsip|role|peran|pengurus|impor|massal|koreksi/.test(text);
    const isVoidAction = /batal|void/.test(text);

    const hourWib = getWibHour(ms);
    const isOffHours = ms > 0 && hourWib >= 0 && hourWib < 5;

    if (isPaymentOrSettingSensitive || isResidentDeletionOrRole || isVoidAction || isOffHours) {
      let severity: SecurityAlertSeverity = 'sedang';
      if (
        /rekening|qris|hapus permanen|role|peran|ketua_rt|bendahara/.test(text)
      ) {
        severity = 'tinggi';
      }
      if (/rekening|qris/.test(text) && isOffHours) {
        severity = 'kritis';
      }

      pushCandidate({
        ref_key: `log_${log.id}`,
        source: 'activity_audit',
        category: isOffHours && !isPaymentOrSettingSensitive && !isResidentDeletionOrRole
          ? 'Lonjakan Aktivitas'
          : 'Aktivitas Sensitif Pengurus',
        severity,
        title: `${isOffHours ? '[Jam 00–05 WIB] ' : ''}${log.jenis_aktivitas}`,
        description: `${actorLabel} (${log.actor_role}) — ${log.detail}${log.target_info ? ` [Target: ${log.target_info}]` : ''}`.slice(0, 1200),
        perumahan_id: log.perumahan_id || 'global_admin',
        actor_uid: log.actor_uid,
        actor_label: actorLabel.slice(0, 180),
        timestampMs: ms,
        createdAt: log.created_at,
      });
    }
  });

  // 3. Detect activity burst (>= 6 admin actions by same actor within 15 minutes)
  actorTimestamps.forEach((entries, actorUid) => {
    const valid = entries.filter((e) => e.ms > 0).sort((a, b) => b.ms - a.ms);
    if (valid.length < 6) return;
    for (let i = 0; i <= valid.length - 6; i++) {
      const newest = valid[i];
      const sixth = valid[i + 5];
      if (newest.ms - sixth.ms <= 15 * 60 * 1000) {
        const bucket = Math.floor(newest.ms / (15 * 60 * 1000));
        const sample = newest.log;
        pushCandidate({
          ref_key: `burst_${safeIdToken(actorUid, 40)}_${bucket}`,
          source: 'activity_audit',
          category: 'Lonjakan Aktivitas',
          severity: 'tinggi',
          title: `Lonjakan aktivitas pengurus (${valid.length >= 10 ? '10+' : '6+'} aksi / 15 mnt)`,
          description: `${sample.actor_nama} (${sample.actor_role}) melakukan banyak perubahan berturut-turut dalam waktu singkat, termasuk "${sample.jenis_aktivitas}". Periksa log aktivitas untuk memastikan bukan manipulasi massal.`,
          perumahan_id: sample.perumahan_id || 'global_admin',
          actor_uid: actorUid,
          actor_label: (sample.actor_email || sample.actor_nama).slice(0, 180),
          timestampMs: newest.ms,
          createdAt: sample.created_at,
        });
        break;
      }
    }
  });

  // 4. Analyze security_login_events for multi-device switches & unregistered probes
  const devicesByUid = new Map<string, Set<string>>();
  const unregisteredCountByDevice = new Map<string, number>();

  loginEvents.forEach((ev) => {
    const set = devicesByUid.get(ev.uid) || new Set<string>();
    set.add(ev.device_id);
    devicesByUid.set(ev.uid, set);

    if (ev.outcome === 'unregistered') {
      unregisteredCountByDevice.set(
        ev.device_id,
        (unregisteredCountByDevice.get(ev.device_id) || 0) + 1
      );
    }
  });

  loginEvents.forEach((ev) => {
    const ms = timestampToMs(ev.created_at);
    const deviceCount = devicesByUid.get(ev.uid)?.size || 1;
    const isPrivileged = ['super_admin', 'ketua_rt', 'sekretaris', 'bendahara', 'pengurus'].includes(ev.role);

    if (deviceCount > 1 && isPrivileged && ev.is_new_device) {
      const refKey = `login_${ev.id}`;
      if (!computedMap.has(refKey)) {
        pushCandidate({
          ref_key: refKey,
          source: 'login_guard',
          category: 'Login Tidak Wajar',
          severity: ev.role === 'super_admin' ? 'tinggi' : 'sedang',
          title: `Login multi-perangkat (${deviceCount} device) — ${ev.role}`,
          description: `Akun ${ev.identifier_label} terdeteksi masuk dari ${deviceCount} perangkat berbeda (${ev.device_id} · ${ev.user_agent_summary}).`,
          perumahan_id: ev.perumahan_id || 'global_admin',
          actor_uid: ev.uid,
          actor_label: ev.identifier_label.slice(0, 180),
          timestampMs: ms,
          createdAt: ev.created_at,
        });
      }
    }

    const unregHits = unregisteredCountByDevice.get(ev.device_id) || 0;
    if (ev.outcome === 'unregistered' && unregHits >= 2) {
      const refKey = `unreg_probe_${safeIdToken(ev.device_id, 40)}`;
      if (!computedMap.has(refKey)) {
        pushCandidate({
          ref_key: refKey,
          source: 'login_guard',
          category: 'Akses Akun Tak Terdaftar',
          severity: unregHits >= 4 ? 'tinggi' : 'sedang',
          title: `Percobaan berulang akun tidak terdaftar (${unregHits}x)`,
          description: `Perangkat ${ev.device_id} (${ev.user_agent_summary}) tercatat mencoba masuk ${unregHits} kali dengan akun yang belum terdaftar, terakhir menggunakan ${ev.identifier_label}.`,
          perumahan_id: 'unregistered',
          actor_uid: ev.uid,
          actor_label: ev.identifier_label.slice(0, 180),
          timestampMs: ms,
          createdAt: ev.created_at,
        });
      }
    }
  });

  // 5. Monitor pending UU PDP deletion requests
  deletionRequests.forEach((req) => {
    if (req.status !== 'menunggu') return;
    const ms = timestampToMs(req.created_at);
    const ageHours = ms > 0 ? Math.floor((Date.now() - ms) / (3600 * 1000)) : 0;
    pushCandidate({
      ref_key: `del_${req.id}`,
      source: 'deletion_monitor',
      category: 'Permohonan Hapus Akun / PDP',
      severity: ageHours >= 48 ? 'kritis' : 'sedang',
      title: `Permohonan Hapus Akun Menunggu (${ageHours} jam) — ${req.pemohon_nama}`,
      description: `Permintaan ${req.jenis_permintaan === 'hapus_akun_permanen' ? 'hapus akun permanen' : 'hapus data pribadi'} dari ${req.pemohon_nama} (${req.nama_perumahan || req.perumahan_id}). Batas SLA UU PDP maksimal 3 x 24 jam.`,
      perumahan_id: req.perumahan_id || 'global_admin',
      actor_uid: req.pemohon_uid,
      actor_label: (req.pemohon_email || req.pemohon_nama).slice(0, 180),
      timestampMs: ms,
      createdAt: req.created_at,
    });
  });

  const severityRank: Record<SecurityAlertSeverity, number> = {
    kritis: 4,
    tinggi: 3,
    sedang: 2,
    rendah: 1,
  };

  return Array.from(computedMap.values()).sort((a, b) => {
    const aActive = a.status === 'baru' || a.status === 'ditinjau' ? 1 : 0;
    const bActive = b.status === 'baru' || b.status === 'ditinjau' ? 1 : 0;
    if (aActive !== bActive) return bActive - aActive;
    if (b.timestampMs !== a.timestampMs) return b.timestampMs - a.timestampMs;
    return severityRank[b.severity] - severityRank[a.severity];
  });
}

export async function saveSecurityAlertStatus(
  alert: ComputedSecurityAlert,
  nextStatus: SecurityAlertStatus,
  reviewedBy: string,
  note?: string
): Promise<void> {
  const docId = `sa_${safeIdToken(alert.ref_key, 110)}`;
  const ref = doc(db, 'security_alerts', docId);
  const path = `security_alerts/${docId}`;
  const cleanNote = (note ?? alert.catatan_admin ?? '').trim().slice(0, 1000);
  const cleanReviewer = (reviewedBy || 'Super Admin').trim().slice(0, 160);

  try {
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      await updateDoc(ref, {
        status: nextStatus,
        catatan_admin: cleanNote,
        reviewed_by: cleanReviewer,
        updated_at: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ref_key: alert.ref_key.slice(0, 160),
        source: alert.source,
        category: alert.category,
        severity: alert.severity,
        title: alert.title.slice(0, 180),
        description: alert.description.slice(0, 1200),
        perumahan_id: safeIdToken(alert.perumahan_id || 'global_admin', 128),
        actor_uid: safeIdToken(alert.actor_uid || 'system', 128),
        actor_label: alert.actor_label.slice(0, 180),
        status: nextStatus,
        catatan_admin: cleanNote,
        reviewed_by: cleanReviewer,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function bulkMarkAlertsReviewed(
  alerts: ComputedSecurityAlert[],
  reviewedBy: string
): Promise<number> {
  const targets = alerts.filter((a) => a.status === 'baru').slice(0, 40);
  if (targets.length === 0) return 0;

  const cleanReviewer = (reviewedBy || 'Super Admin').trim().slice(0, 160);
  const batch = writeBatch(db);
  for (const alert of targets) {
    const docId = `sa_${safeIdToken(alert.ref_key, 110)}`;
    const ref = doc(db, 'security_alerts', docId);
    if (alert.isPersisted) {
      batch.update(ref, {
        status: 'ditinjau',
        reviewed_by: cleanReviewer,
        updated_at: serverTimestamp(),
      });
    } else {
      batch.set(ref, {
        ref_key: alert.ref_key.slice(0, 160),
        source: alert.source,
        category: alert.category,
        severity: alert.severity,
        title: alert.title.slice(0, 180),
        description: alert.description.slice(0, 1200),
        perumahan_id: safeIdToken(alert.perumahan_id || 'global_admin', 128),
        actor_uid: safeIdToken(alert.actor_uid || 'system', 128),
        actor_label: alert.actor_label.slice(0, 180),
        status: 'ditinjau',
        catatan_admin: 'Ditandai ditinjau secara massal oleh Super Admin.',
        reviewed_by: cleanReviewer,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      });
    }
  }
  try {
    await batch.commit();
    return targets.length;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'security_alerts/batch_review');
  }
}

const QUOTA_THROTTLE_PREFIX = 'homyx_quota_alert_';

export async function reportQuotaIncident(params: {
  operationType: string;
  path: string | null;
  message: string;
  perumahanId?: string;
  actorUid?: string | null;
  actorLabel?: string | null;
}): Promise<void> {
  const uid = params.actorUid || auth.currentUser?.uid;
  if (!uid) return;

  const cleanPath = (params.path || 'firestore').slice(0, 80);
  const throttleKey = `${QUOTA_THROTTLE_PREFIX}${safeIdToken(cleanPath, 40)}`;
  const now = Date.now();
  try {
    const prev = Number(localStorage.getItem(throttleKey) || '0');
    if (prev && now - prev < 30 * 60 * 1000) {
      return;
    }
    localStorage.setItem(throttleKey, String(now));
  } catch {
    // ignore storage limits
  }

  const safeUid = safeIdToken(uid, 128);
  const safePerumahan = safeIdToken(params.perumahanId || 'global_admin', 128);
  const label = (params.actorLabel || auth.currentUser?.email || uid).trim().slice(0, 180);
  const bucket = Math.floor(now / (30 * 60 * 1000));
  const alertId = `qm_${safeIdToken(cleanPath, 40)}_${bucket}`;

  try {
    await setDoc(doc(db, 'security_alerts', alertId), {
      ref_key: `quota_${cleanPath}_${bucket}`.slice(0, 160),
      source: 'quota_monitor',
      category: 'Kuota & Infrastruktur',
      severity: 'kritis',
      title: `Kuota Firestore Terlampaui (${params.operationType})`,
      description: `Terdeteksi error quota/resource-exhausted pada path "${cleanPath}": ${params.message.slice(0, 700)}`,
      perumahan_id: safePerumahan,
      actor_uid: safeUid,
      actor_label: label,
      status: 'baru',
      created_at: serverTimestamp(),
      updated_at: serverTimestamp(),
    });
  } catch (err) {
    console.warn('Gagal mencatat alert kuota Firestore:', err);
  }
}

export async function setAccountRestriction(params: {
  targetUid: string;
  targetLabel: string;
  perumahanId: string;
  mode: 'revoke_session' | 'block' | 'unblock';
  reason: string;
  adminUid: string;
  adminEmail: string;
}): Promise<void> {
  const cleanUid = params.targetUid.trim();
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(cleanUid)) {
    throw new Error('UID akun target tidak valid untuk kontrol sesi/blokir.');
  }
  const cleanReason = params.reason.trim().slice(0, 500);
  if (cleanReason.length < 3) {
    throw new Error('Alasan tindakan wajib diisi minimal 3 karakter.');
  }

  const cleanPerumId = safeIdToken(params.perumahanId || 'global_admin', 128);
  const cleanTargetLabel = (params.targetLabel || cleanUid).trim().slice(0, 200);
  const cleanAdmin = (params.adminEmail || params.adminUid || 'Super Admin').trim().slice(0, 160);
  const ref = doc(db, 'security_account_controls', cleanUid);
  const nowEpochSec = Math.floor(Date.now() / 1000) + 1;

  try {
    const existingSnap = await getDoc(ref);
    const existingData = existingSnap.exists()
      ? (existingSnap.data() as {
          is_blocked?: boolean;
          revoked_after_epoch_sec?: number;
        })
      : null;

    let isBlocked = false;
    let revokedAfter = existingData?.revoked_after_epoch_sec ?? 0;

    if (params.mode === 'block') {
      isBlocked = true;
      revokedAfter = Math.max(revokedAfter, nowEpochSec);
    } else if (params.mode === 'revoke_session') {
      isBlocked = Boolean(existingData?.is_blocked);
      revokedAfter = nowEpochSec;
    } else {
      // unblock
      isBlocked = false;
      revokedAfter = existingData?.revoked_after_epoch_sec ?? 0;
    }

    if (existingSnap.exists()) {
      await updateDoc(ref, {
        perumahan_id: cleanPerumId,
        target_label: cleanTargetLabel,
        is_blocked: isBlocked,
        revoked_after_epoch_sec: revokedAfter,
        reason: cleanReason,
        action_by: cleanAdmin,
        updated_at: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        uid: cleanUid,
        perumahan_id: cleanPerumId,
        target_label: cleanTargetLabel,
        is_blocked: isBlocked,
        revoked_after_epoch_sec: revokedAfter,
        reason: cleanReason,
        action_by: cleanAdmin,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      });
    }

    const actionTitle =
      params.mode === 'block'
        ? 'Blokir Akun Pengguna (Security Control)'
        : params.mode === 'revoke_session'
        ? 'Cabut Sesi Login Akun (Force Re-Auth)'
        : 'Aktifkan Kembali Akun Terblokir';

    await recordAdminActivity(
      cleanPerumId,
      {
        uid: params.adminUid,
        nama: cleanAdmin,
        email: params.adminEmail,
        role: 'super_admin',
      },
      {
        kategori: 'Data Warga',
        jenis_aktivitas: actionTitle,
        detail: `${actionTitle} untuk ${cleanTargetLabel} (UID: ${cleanUid}). Alasan: ${cleanReason}`,
        target_info: `${cleanTargetLabel} (${cleanUid})`,
      }
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `security_account_controls/${cleanUid}`);
  }
}

