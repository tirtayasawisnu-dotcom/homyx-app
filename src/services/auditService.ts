import {
  addDoc,
  collection,
  doc,
  serverTimestamp,
  type WriteBatch,
} from 'firebase/firestore';
import { db } from '../firebase';
import type { AuditCategory, UserRole } from '../types/guyub';

export interface AdminAuditActor {
  uid: string;
  nama: string;
  email?: string;
  role: UserRole;
}

export interface AdminAuditPayload {
  kategori: AuditCategory;
  jenis_aktivitas: string;
  detail: string;
  target_info?: string;
}

const ADMIN_ROLES: UserRole[] = [
  'super_admin',
  'ketua_rt',
  'sekretaris',
  'bendahara',
  'pengurus',
];

function buildAuditDocData(
  perumahanId: string,
  actor: AdminAuditActor,
  payload: AdminAuditPayload
): Record<string, unknown> {
  const data: Record<string, unknown> = {
    perumahan_id: perumahanId || 'global_admin',
    actor_uid: actor.uid,
    actor_nama: (actor.nama || 'Pengurus').trim().slice(0, 120),
    actor_role: actor.role,
    kategori: payload.kategori,
    jenis_aktivitas: payload.jenis_aktivitas.trim().slice(0, 120),
    detail: payload.detail.trim().slice(0, 1000),
    created_at: serverTimestamp(),
  };
  if (actor.email && actor.email.trim()) {
    data.actor_email = actor.email.trim().slice(0, 254);
  }
  if (payload.target_info && payload.target_info.trim()) {
    data.target_info = payload.target_info.trim().slice(0, 200);
  }
  return data;
}

export function appendAuditLogToBatch(
  batch: WriteBatch,
  perumahanId: string,
  actor: AdminAuditActor | undefined,
  payload: AdminAuditPayload
): void {
  if (!actor || !actor.uid || !ADMIN_ROLES.includes(actor.role)) return;
  const safePerumahanId = perumahanId || 'global_admin';
  if (safePerumahanId !== 'global_admin') {
    const ref = doc(collection(db, 'perumahan', safePerumahanId, 'log_aktivitas_admin'));
    batch.set(ref, buildAuditDocData(safePerumahanId, actor, payload));
  }
  const globalRef = doc(collection(db, 'log_aktivitas_admin'));
  batch.set(globalRef, buildAuditDocData(safePerumahanId, actor, payload));
}

export async function recordAdminActivity(
  perumahanId: string,
  actor: AdminAuditActor | undefined,
  payload: AdminAuditPayload
): Promise<void> {
  if (!actor || !actor.uid || !ADMIN_ROLES.includes(actor.role)) return;
  const safePerumahanId = perumahanId || 'global_admin';
  const docData = buildAuditDocData(safePerumahanId, actor, payload);
  try {
    if (safePerumahanId !== 'global_admin') {
      await addDoc(
        collection(db, 'perumahan', safePerumahanId, 'log_aktivitas_admin'),
        docData
      );
    }
    await addDoc(collection(db, 'log_aktivitas_admin'), docData);
  } catch (err) {
    console.warn('Gagal mencatat log aktivitas admin:', err);
  }
}

