import {
  EmailAuthProvider,
  deleteUser,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  type User,
} from 'firebase/auth';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db, googleProvider } from '../firebase';
import { handleFirestoreError, OperationType } from '../lib/firestoreErrors';
import type {
  JenisPermohonanHapusAkun,
  StatusPermohonanHapusAkun,
  UserRole,
  WargaDirectoryUser,
  WargaPrivatePii,
} from '../types/guyub';

export interface SubmitDeletionRequestInput {
  user: User;
  perumahanId: string;
  namaPerumahan?: string;
  role: UserRole;
  currentWarga?: WargaDirectoryUser | null;
  currentPii?: WargaPrivatePii | null;
  jenisPermintaan: JenisPermohonanHapusAkun;
  alasan?: string;
}

export async function submitAccountDeletionRequest(
  input: SubmitDeletionRequestInput
): Promise<string> {
  const {
    user,
    perumahanId,
    namaPerumahan,
    role,
    currentWarga,
    currentPii,
    jenisPermintaan,
    alasan,
  } = input;

  const cleanNama = (currentWarga?.nama || user.displayName || user.email || 'Pengguna Homyx')
    .trim()
    .slice(0, 120);
  const cleanEmail = (currentPii?.email || user.email || '').trim().slice(0, 254);
  const cleanNoHp = (currentPii?.no_hp || '').trim().slice(0, 32);
  const cleanPerumahan = (namaPerumahan || '').trim().slice(0, 160);
  const cleanNoRumah = (currentWarga?.no_rumah || '').trim().slice(0, 40);
  const cleanAlasan = (alasan || '').trim().slice(0, 500);

  const payload: Record<string, unknown> = {
    pemohon_uid: user.uid,
    pemohon_nama: cleanNama || 'Pengguna Homyx',
    perumahan_id: perumahanId,
    role,
    jenis_permintaan: jenisPermintaan,
    tipe_proses: 'pengajuan_admin',
    status: 'menunggu',
    created_at: serverTimestamp(),
    updated_at: serverTimestamp(),
  };

  if (cleanEmail) payload.pemohon_email = cleanEmail;
  if (cleanNoHp) payload.pemohon_no_hp = cleanNoHp;
  if (cleanPerumahan) payload.nama_perumahan = cleanPerumahan;
  if (cleanNoRumah) payload.no_rumah = cleanNoRumah;
  if (cleanAlasan) payload.alasan = cleanAlasan;

  try {
    const docRef = await addDoc(collection(db, 'permohonan_hapus_akun'), payload);
    return docRef.id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, 'permohonan_hapus_akun');
    throw err;
  }
}

export async function cancelAccountDeletionRequest(reqId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'permohonan_hapus_akun', reqId), {
      status: 'dibatalkan',
      updated_at: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `permohonan_hapus_akun/${reqId}`);
  }
}

export async function updateAccountDeletionStatus(
  reqId: string,
  status: Exclude<StatusPermohonanHapusAkun, 'menunggu' | 'dibatalkan'>,
  catatanAdmin: string,
  diprosesOleh: string
): Promise<void> {
  try {
    await updateDoc(doc(db, 'permohonan_hapus_akun', reqId), {
      status,
      catatan_admin: catatanAdmin.trim().slice(0, 500),
      diproses_oleh: diprosesOleh.trim().slice(0, 120) || 'Admin',
      updated_at: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `permohonan_hapus_akun/${reqId}`);
  }
}

export function isUserGoogleProvider(user: User | null): boolean {
  if (!user) return false;
  return user.providerData.some((p) => p.providerId === 'google.com');
}

export function needsRecentLoginReauth(user: User | null): boolean {
  if (!user) return true;
  const lastSignInMs = user.metadata?.lastSignInTime
    ? new Date(user.metadata.lastSignInTime).getTime()
    : 0;
  if (!lastSignInMs) return true;
  return Date.now() - lastSignInMs > 4 * 60 * 1000;
}

export interface ExecuteSelfDeletionInput {
  user: User;
  perumahanId: string;
  namaPerumahan?: string;
  role: UserRole;
  currentWarga?: WargaDirectoryUser | null;
  currentPii?: WargaPrivatePii | null;
  alasan?: string;
  reauthPassword?: string;
}

/**
 * Performs self-service permanent account deletion for Google Play compliance:
 * 1. Verifies role safety (prevents Super Admin or sole active Ketua RT from orphaning tenant).
 * 2. Re-authenticates Firebase Auth session if needed BEFORE mutating Firestore.
 * 3. Writes completed audit entry in `permohonan_hapus_akun` (`mandiri_instan`).
 * 4. Deletes personal profile documents (`users_pii`, `invited_warga`, `users`, `user_mappings`).
 * 5. Permanently deletes Firebase Auth user (`deleteUser`).
 * Financial ledger & dues audit records remain preserved/anonymized for RT/RW accountability.
 */
export async function executeSelfAccountDeletion(
  input: ExecuteSelfDeletionInput
): Promise<void> {
  const {
    user,
    perumahanId,
    namaPerumahan,
    role,
    currentWarga,
    currentPii,
    alasan,
    reauthPassword,
  } = input;

  if (role === 'super_admin') {
    throw new Error('Akun Super Admin pusat tidak dapat dihapus melalui menu mandiri.');
  }

  // Guard: prevent leaving a housing complex without any active Ketua RT
  if (role === 'ketua_rt') {
    const ketuaSnap = await getDocs(
      query(
        collection(db, 'perumahan', perumahanId, 'users'),
        where('role', '==', 'ketua_rt'),
        where('is_deleted', '==', false)
      )
    );
    const otherActiveKetua = ketuaSnap.docs.filter((d) => d.id !== user.uid);
    if (otherActiveKetua.length === 0) {
      throw new Error(
        'Anda adalah satu-satunya Ketua RT aktif di lingkungan ini. Lakukan Serah Terima Jabatan ke pengurus lain di tab Data Warga terlebih dahulu, atau gunakan formulir "Ajukan Permohonan Penghapusan" ke Admin Pusat.'
      );
    }
  }

  // Step 2: Re-authenticate BEFORE deleting Firestore documents so we never leave half-deleted state
  const isGoogle = isUserGoogleProvider(user);
  const mustReauth = needsRecentLoginReauth(user);

  if (isGoogle) {
    if (mustReauth) {
      try {
        await reauthenticateWithPopup(user, googleProvider);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : '';
        if (msg.includes('popup-closed')) {
          throw new Error('Verifikasi ulang Google dibatalkan. Penghapusan akun tidak dilanjutkan.');
        }
        throw new Error(
          'Gagal verifikasi ulang akun Google. Pastikan pop-up diizinkan lalu coba lagi.'
        );
      }
    }
  } else if (user.email) {
    const cleanPass = (reauthPassword || '').trim();
    if (mustReauth && !cleanPass) {
      throw new Error(
        'Demi keamanan, masukkan PIN / Password Anda saat ini untuk mengonfirmasi penghapusan permanen.'
      );
    }
    if (cleanPass) {
      try {
        const cred = EmailAuthProvider.credential(user.email, cleanPass);
        await reauthenticateWithCredential(user, cred);
      } catch {
        throw new Error('PIN / Password konfirmasi tidak sesuai. Penghapusan akun dibatalkan.');
      }
    }
  }

  // Step 3: Record completed self-deletion entry for compliance audit
  const cleanNama = (currentWarga?.nama || user.displayName || user.email || 'Pengguna Homyx')
    .trim()
    .slice(0, 120);
  const cleanEmail = (currentPii?.email || user.email || '').trim().slice(0, 254);
  const cleanNoHp = (currentPii?.no_hp || '').trim().slice(0, 32);
  const cleanPerumahan = (namaPerumahan || '').trim().slice(0, 160);
  const cleanNoRumah = (currentWarga?.no_rumah || '').trim().slice(0, 40);
  const cleanAlasan = (alasan || '').trim().slice(0, 500);

  const logPayload: Record<string, unknown> = {
    pemohon_uid: user.uid,
    pemohon_nama: cleanNama || 'Pengguna Homyx',
    perumahan_id: perumahanId,
    role,
    jenis_permintaan: 'hapus_akun_permanen',
    tipe_proses: 'mandiri_instan',
    status: 'selesai',
    diproses_oleh: 'Penghapusan Mandiri (In-App)',
    catatan_admin:
      'Akun login dan profil pribadi dihapus permanen oleh pengguna melalui fitur Hapus Akun di dalam aplikasi.',
    created_at: serverTimestamp(),
    updated_at: serverTimestamp(),
  };

  if (cleanEmail) logPayload.pemohon_email = cleanEmail;
  if (cleanNoHp) logPayload.pemohon_no_hp = cleanNoHp;
  if (cleanPerumahan) logPayload.nama_perumahan = cleanPerumahan;
  if (cleanNoRumah) logPayload.no_rumah = cleanNoRumah;
  if (cleanAlasan) logPayload.alasan = cleanAlasan;

  try {
    await addDoc(collection(db, 'permohonan_hapus_akun'), logPayload);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, 'permohonan_hapus_akun');
  }

  // Step 4: Delete personal profile documents cleanly while preserving community financial ledgers
  try {
    const piiRef = doc(db, 'perumahan', perumahanId, 'users_pii', user.uid);
    const piiSnap = await getDoc(piiRef);
    if (piiSnap.exists()) {
      await deleteDoc(piiRef);
    }
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.DELETE,
      `perumahan/${perumahanId}/users_pii/${user.uid}`
    );
  }

  try {
    const invSnap = await getDocs(
      query(
        collection(db, 'invited_warga'),
        where('perumahan_id', '==', perumahanId),
        where('activated_uid', '==', user.uid)
      )
    );
    for (const invDoc of invSnap.docs) {
      await deleteDoc(doc(db, 'invited_warga', invDoc.id));
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, 'invited_warga');
  }

  try {
    const userRef = doc(db, 'perumahan', perumahanId, 'users', user.uid);
    const userSnap = await getDoc(userRef);
    if (userSnap.exists()) {
      await deleteDoc(userRef);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `perumahan/${perumahanId}/users/${user.uid}`);
  }

  try {
    const mapRef = doc(db, 'user_mappings', user.uid);
    const mapSnap = await getDoc(mapRef);
    if (mapSnap.exists()) {
      await deleteDoc(mapRef);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `user_mappings/${user.uid}`);
  }

  // Step 5: Permanently delete Firebase Auth credentials
  try {
    await deleteUser(user);
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code || '';
    if (code === 'auth/requires-recent-login') {
      throw new Error(
        'Profil aplikasi telah dihapus, tetapi penghapusan kredensial Auth membutuhkan login ulang terbaru. Silakan login kembali lalu ulangi jika diperlukan.'
      );
    }
    throw err;
  }
}
