import type { User } from 'firebase/auth';
import {
  addDoc,
  collection,
  getCountFromServer,
  serverTimestamp,
} from 'firebase/firestore';
import { db } from '../firebase';
import { handleFirestoreError, OperationType } from '../lib/firestoreErrors';
import type {
  FirestoreCapacityMetrics,
  InfraTelemetryResponse,
  Perumahan,
} from '../types/guyub';

export async function fetchEdgeInfraTelemetry(
  user: User
): Promise<InfraTelemetryResponse> {
  const token = await user.getIdToken();
  const res = await fetch('/api/infra-telemetry', {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
    },
  });

  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    return {
      endpointAvailable: false,
      endpointMessage:
        'Endpoint /api/infra-telemetry tidak mengembalikan JSON (normal saat pratinjau Vite lokal tanpa Cloudflare Pages Functions). Setelah dipush ke GitHub & Cloudflare Pages, endpoint ini aktif otomatis.',
    };
  }

  const data = (await res.json()) as {
    error?: string;
    fetchedAt?: string;
    cloudinary?: InfraTelemetryResponse['cloudinary'];
    cloudflare?: InfraTelemetryResponse['cloudflare'];
  };

  if (!res.ok) {
    throw new Error(data.error || `Gagal mengambil telemetry cloud (${res.status}).`);
  }

  return {
    endpointAvailable: true,
    fetchedAt: data.fetchedAt,
    cloudinary: data.cloudinary,
    cloudflare: data.cloudflare,
  };
}

async function safeCollectionCount(colRef: ReturnType<typeof collection>): Promise<number> {
  try {
    const snap = await getCountFromServer(colRef);
    return snap.data().count;
  } catch {
    return 0;
  }
}

export async function fetchFirestoreCapacityMetrics(
  perumahanList: Perumahan[]
): Promise<FirestoreCapacityMetrics> {
  const [
    tenantsCount,
    invitedWargaCount,
    tagihanCount,
    adminLogsCount,
    loginEventsCount,
    securityAlertsCount,
    bugReportsCount,
    deletionRequestsCount,
  ] = await Promise.all([
    safeCollectionCount(collection(db, 'perumahan')),
    safeCollectionCount(collection(db, 'invited_warga')),
    safeCollectionCount(collection(db, 'tagihan_iuran')),
    safeCollectionCount(collection(db, 'log_aktivitas_admin')),
    safeCollectionCount(collection(db, 'security_login_events')),
    safeCollectionCount(collection(db, 'security_alerts')),
    safeCollectionCount(collection(db, 'laporan_bug')),
    safeCollectionCount(collection(db, 'permohonan_hapus_akun')),
  ]);

  const perumahanResults = await Promise.all(
    perumahanList.map(async (p) => {
      const [usersCount, pembayaranCount] = await Promise.all([
        safeCollectionCount(collection(db, 'perumahan', p.id, 'users')),
        safeCollectionCount(collection(db, 'perumahan', p.id, 'pembayaran_iuran')),
      ]);
      return {
        perumahanId: p.id,
        namaPerumahan: p.nama_perumahan,
        usersCount,
        pembayaranCount,
      };
    })
  );

  const totalResidentDirCount = perumahanResults.reduce((acc, item) => acc + item.usersCount, 0);
  const pembayaranCount = perumahanResults.reduce((acc, item) => acc + item.pembayaranCount, 0);

  const totalEstimatedDocs =
    tenantsCount +
    totalResidentDirCount +
    invitedWargaCount +
    tagihanCount +
    pembayaranCount +
    adminLogsCount +
    loginEventsCount +
    securityAlertsCount +
    bugReportsCount +
    deletionRequestsCount;

  return {
    fetchedAt: new Date().toISOString(),
    tenantsCount,
    totalResidentDirCount,
    invitedWargaCount,
    tagihanCount,
    pembayaranCount,
    adminLogsCount,
    loginEventsCount,
    securityAlertsCount,
    bugReportsCount,
    deletionRequestsCount,
    totalEstimatedDocs,
    tenantBreakdown: perumahanResults.sort((a, b) => b.usersCount - a.usersCount),
  };
}

export async function saveUsageTelemetrySnapshot(params: {
  capturedBy: string;
  infra?: InfraTelemetryResponse | null;
  firestore: FirestoreCapacityMetrics;
}): Promise<void> {
  const { capturedBy, infra, firestore } = params;
  const payload: Record<string, unknown> = {
    captured_by: (capturedBy || 'Super Admin').trim().slice(0, 160),
    firestore_tenants_count: Math.max(0, Math.round(firestore.tenantsCount)),
    firestore_users_count: Math.max(0, Math.round(firestore.totalResidentDirCount)),
    firestore_logs_count: Math.max(0, Math.round(firestore.adminLogsCount)),
    created_at: serverTimestamp(),
  };

  const cdn = infra?.cloudinary;
  if (cdn?.configured && !cdn.error) {
    if (cdn.plan) payload.cloudinary_plan = cdn.plan.slice(0, 64);
    if (typeof cdn.storageBytes === 'number' && cdn.storageBytes >= 0) {
      payload.cloudinary_storage_bytes = cdn.storageBytes;
    }
    if (typeof cdn.bandwidthBytes === 'number' && cdn.bandwidthBytes >= 0) {
      payload.cloudinary_bandwidth_bytes = cdn.bandwidthBytes;
    }
    if (typeof cdn.creditsUsedPercent === 'number' && cdn.creditsUsedPercent >= 0) {
      payload.cloudinary_credits_pct = cdn.creditsUsedPercent;
    }
  }

  const cf = infra?.cloudflare;
  if (cf?.configured && !cf.error) {
    if (typeof cf.requestsTotal === 'number' && cf.requestsTotal >= 0) {
      payload.cloudflare_requests_24h = cf.requestsTotal;
    }
    if (typeof cf.threatsTotal === 'number' && cf.threatsTotal >= 0) {
      payload.cloudflare_threats_24h = cf.threatsTotal;
    }
    if (typeof cf.bytesTotal === 'number' && cf.bytesTotal >= 0) {
      payload.cloudflare_bandwidth_bytes = cf.bytesTotal;
    }
  }

  try {
    await addDoc(collection(db, 'usage_telemetry_snapshots'), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, 'usage_telemetry_snapshots');
  }
}
