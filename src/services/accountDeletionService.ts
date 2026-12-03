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
  type DocumentReference,
} from 'firebase/firestore';
import { db, googleProvider } from '../firebase';
import { handleFirestoreError, OperationType } from '../lib/firestoreErrors';
import { recordAdminActivity, type AdminAuditActor } from './auditService';
import type {
  JenisPermohonanHapusAkun,
  PermohonanHapusAkun,
  StatusPermohonanHapusAkun,
  TagihanIuran,
  UserMapping,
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

export interface PurgeResidentAccountInput {
  perumahanId: string;
  namaPerumahan?: string;
  targetUid?: string;
  targetInviteId?: string;
  targetNama: string;
  targetNoRumah?: string;
  targetNoKk?: string;
  targetEmail?: string;
  targetNoHp?: string;
  targetRole?: UserRole;
  requestId?: string;
  deleteRequestLog?: boolean;
  catatanAdmin?: string;
  adminActor: AdminAuditActor;
}

export interface PurgeResidentAccountResult {
  deletedDocsCount: number;
  deletedCollections: string[];
  deletedAuthMapping: boolean;
}

function normalizePhoneDigitsForMatch(value?: string): string {
  const digits = (value || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('62')) return `0${digits.slice(2)}`;
  if (digits.startsWith('8')) return `0${digits}`;
  return digits;
}

async function deleteDocStrict(ref: DocumentReference, path: string): Promise<void> {
  try {
    await deleteDoc(ref);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
    throw err;
  }
}

/**
 * Super Admin total resident/user purge across a housing complex and platform collections:
 * - Removes `users_pii`, `users`, `user_mappings`, matching `invited_warga`, and `security_account_controls`.
 * - Removes personal submissions: `pengajuan_surat`, `laporan`, `sinyal_darurat`, `pembayaran_iuran`, `laporan_bug`,
 *   `security_login_events`, `security_alerts`, `targeted_banners`, and `tagihan_iuran` owned by this user
 *   (or matching No. KK only if no other active resident in the same complex shares that No. KK).
 * - Marks matching `permohonan_hapus_akun` requests as `selesai` (or deletes the log if explicitly requested).
 * - Writes a non-PII admin audit record to `log_aktivitas_admin`.
 */
export async function purgeResidentAccountBySuperAdmin(
  input: PurgeResidentAccountInput
): Promise<PurgeResidentAccountResult> {
  const {
    perumahanId,
    namaPerumahan,
    targetUid,
    targetInviteId,
    targetNama,
    targetNoRumah,
    targetNoKk,
    targetEmail,
    targetNoHp,
    targetRole,
    requestId,
    deleteRequestLog = false,
    catatanAdmin,
    adminActor,
  } = input;

  if (!perumahanId || perumahanId === 'global_admin') {
    throw new Error('ID perumahan tidak valid untuk penghapusan akun.');
  }

  const cleanUid = (targetUid || '').trim();
  const cleanInviteId = (targetInviteId || '').trim();
  if (!cleanUid && !cleanInviteId) {
    throw new Error('Identitas akun (UID atau ID undangan) tidak ditemukan.');
  }

  const cleanEmail = (targetEmail || '').trim().toLowerCase();
  if (
    targetRole === 'super_admin' ||
    (cleanUid && cleanUid === adminActor.uid) ||
    cleanEmail === 'tirtayasawisnu@gmail.com'
  ) {
    throw new Error('Akun Super Admin tidak dapat dihapus.');
  }

  let deletedDocsCount = 0;
  const touchedCollections = new Set<string>();
  let deletedAuthMapping = false;

  // Read existing directory & PII docs first to gather all identifiers before removing them
  let existingUserData: WargaDirectoryUser | null = null;
  let existingPiiData: WargaPrivatePii | null = null;

  if (cleanUid) {
    try {
      const userSnap = await getDoc(doc(db, 'perumahan', perumahanId, 'users', cleanUid));
      if (userSnap.exists()) {
        existingUserData = userSnap.data() as WargaDirectoryUser;
      }
    } catch {
      // Ignore read errors if doc is missing
    }
    try {
      const piiSnap = await getDoc(doc(db, 'perumahan', perumahanId, 'users_pii', cleanUid));
      if (piiSnap.exists()) {
        existingPiiData = piiSnap.data() as WargaPrivatePii;
      }
    } catch {
      // Ignore read errors if doc is missing
    }
  }

  const resolvedEmail = (existingPiiData?.email || targetEmail || '').trim().toLowerCase();
  const resolvedNoHp = normalizePhoneDigitsForMatch(existingPiiData?.no_hp || targetNoHp);
  const resolvedNoKk = (existingUserData?.no_kk || existingPiiData?.no_kk || targetNoKk || '').trim();

  // Check whether any OTHER active resident in this complex shares the same No. KK
  let otherActiveSameKkCount = 0;
  if (resolvedNoKk && resolvedNoKk !== '-') {
    try {
      const sameKkSnap = await getDocs(
        query(
          collection(db, 'perumahan', perumahanId, 'users'),
          where('no_kk', '==', resolvedNoKk)
        )
      );
      otherActiveSameKkCount = sameKkSnap.docs.filter((d) => {
        if (cleanUid && d.id === cleanUid) return false;
        const data = d.data() as WargaDirectoryUser;
        return !data.is_deleted && data.status_hunian !== 'alumni';
      }).length;
    } catch {
      otherActiveSameKkCount = 1; // Conservative fallback: preserve shared KK bills if check fails
    }
  }

  // 1. Delete `invited_warga` entries belonging to this resident in this housing complex
  const deletedInviteIds = new Set<string>();
  if (cleanInviteId) {
    const invRef = doc(db, 'invited_warga', cleanInviteId);
    const invSnap = await getDoc(invRef);
    if (invSnap.exists()) {
      const invData = invSnap.data() as { perumahan_id?: string; role?: UserRole };
      if (invData.perumahan_id === perumahanId && invData.role !== 'super_admin') {
        await deleteDocStrict(invRef, `invited_warga/${cleanInviteId}`);
        deletedInviteIds.add(cleanInviteId);
        deletedDocsCount++;
        touchedCollections.add('invited_warga');
      }
    }
  }

  try {
    const invListSnap = await getDocs(
      query(collection(db, 'invited_warga'), where('perumahan_id', '==', perumahanId))
    );
    for (const invDoc of invListSnap.docs) {
      if (deletedInviteIds.has(invDoc.id)) continue;
      const d = invDoc.data() as {
        activated_uid?: string;
        email?: string;
        no_hp?: string;
        role?: UserRole;
      };
      if (d.role === 'super_admin') continue;
      const matchUid = Boolean(cleanUid && d.activated_uid === cleanUid);
      const matchEmail = Boolean(
        resolvedEmail &&
          d.email &&
          d.email.trim().toLowerCase() === resolvedEmail &&
          (!d.activated_uid || d.activated_uid === cleanUid)
      );
      const matchHp = Boolean(
        resolvedNoHp &&
          d.no_hp &&
          normalizePhoneDigitsForMatch(d.no_hp) === resolvedNoHp &&
          (!d.activated_uid || d.activated_uid === cleanUid)
      );
      if (matchUid || matchEmail || matchHp) {
        await deleteDocStrict(doc(db, 'invited_warga', invDoc.id), `invited_warga/${invDoc.id}`);
        deletedInviteIds.add(invDoc.id);
        deletedDocsCount++;
        touchedCollections.add('invited_warga');
      }
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, 'invited_warga');
  }

  // 2. Delete tenant-scoped personal submissions & dues records
  if (cleanUid) {
    // 2a. pembayaran_iuran (uid_warga == uid)
    const paySnap = await getDocs(
      query(
        collection(db, 'perumahan', perumahanId, 'pembayaran_iuran'),
        where('uid_warga', '==', cleanUid)
      )
    );
    for (const d of paySnap.docs) {
      await deleteDocStrict(
        doc(db, 'perumahan', perumahanId, 'pembayaran_iuran', d.id),
        `perumahan/${perumahanId}/pembayaran_iuran/${d.id}`
      );
      deletedDocsCount++;
      touchedCollections.add('pembayaran_iuran');
    }

    // 2b. pengajuan_surat (pemohon_uid == uid)
    const suratSnap = await getDocs(
      query(
        collection(db, 'perumahan', perumahanId, 'pengajuan_surat'),
        where('pemohon_uid', '==', cleanUid)
      )
    );
    for (const d of suratSnap.docs) {
      await deleteDocStrict(
        doc(db, 'perumahan', perumahanId, 'pengajuan_surat', d.id),
        `perumahan/${perumahanId}/pengajuan_surat/${d.id}`
      );
      deletedDocsCount++;
      touchedCollections.add('pengajuan_surat');
    }

    // 2c. laporan (pelapor_uid == uid)
    const laporanSnap = await getDocs(
      query(
        collection(db, 'perumahan', perumahanId, 'laporan'),
        where('pelapor_uid', '==', cleanUid)
      )
    );
    for (const d of laporanSnap.docs) {
      await deleteDocStrict(
        doc(db, 'perumahan', perumahanId, 'laporan', d.id),
        `perumahan/${perumahanId}/laporan/${d.id}`
      );
      deletedDocsCount++;
      touchedCollections.add('laporan');
    }

    // 2d. sinyal_darurat (pengirim_uid == uid)
    const sosSnap = await getDocs(
      query(
        collection(db, 'perumahan', perumahanId, 'sinyal_darurat'),
        where('pengirim_uid', '==', cleanUid)
      )
    );
    for (const d of sosSnap.docs) {
      await deleteDocStrict(
        doc(db, 'perumahan', perumahanId, 'sinyal_darurat', d.id),
        `perumahan/${perumahanId}/sinyal_darurat/${d.id}`
      );
      deletedDocsCount++;
      touchedCollections.add('sinyal_darurat');
    }
  }

  // 2e. tagihan_iuran (scoped to perumahanId, owned by this uid/inviteId or unshared No. KK)
  const tagihanSnap = await getDocs(
    query(collection(db, 'tagihan_iuran'), where('perumahan_id', '==', perumahanId))
  );
  for (const d of tagihanSnap.docs) {
    const t = d.data() as TagihanIuran;
    const ownedByUid = Boolean(cleanUid && (t.warga_id === cleanUid || t.uid_warga === cleanUid));
    const ownedByInvite = Boolean(
      cleanInviteId && (t.warga_id === cleanInviteId || t.uid_warga === cleanInviteId)
    );
    const ownedBySoleKk = Boolean(
      otherActiveSameKkCount === 0 &&
        resolvedNoKk &&
        resolvedNoKk !== '-' &&
        (t.no_kk === resolvedNoKk || t.warga_id === resolvedNoKk)
    );
    if (ownedByUid || ownedByInvite || ownedBySoleKk) {
      await deleteDocStrict(doc(db, 'tagihan_iuran', d.id), `tagihan_iuran/${d.id}`);
      deletedDocsCount++;
      touchedCollections.add('tagihan_iuran');
    }
  }

  // 3. Delete global personal records (bug reports, login events, alerts, targeted banners, security control)
  if (cleanUid) {
    const bugSnap = await getDocs(
      query(collection(db, 'laporan_bug'), where('pelapor_uid', '==', cleanUid))
    );
    for (const d of bugSnap.docs) {
      await deleteDocStrict(doc(db, 'laporan_bug', d.id), `laporan_bug/${d.id}`);
      deletedDocsCount++;
      touchedCollections.add('laporan_bug');
    }

    const loginEvtSnap = await getDocs(
      query(collection(db, 'security_login_events'), where('uid', '==', cleanUid))
    );
    for (const d of loginEvtSnap.docs) {
      await deleteDocStrict(
        doc(db, 'security_login_events', d.id),
        `security_login_events/${d.id}`
      );
      deletedDocsCount++;
      touchedCollections.add('security_login_events');
    }

    const alertSnap = await getDocs(
      query(collection(db, 'security_alerts'), where('actor_uid', '==', cleanUid))
    );
    for (const d of alertSnap.docs) {
      const aData = d.data() as { perumahan_id?: string };
      if (!aData.perumahan_id || aData.perumahan_id === perumahanId) {
        await deleteDocStrict(doc(db, 'security_alerts', d.id), `security_alerts/${d.id}`);
        deletedDocsCount++;
        touchedCollections.add('security_alerts');
      }
    }

    const bannerSnap = await getDocs(
      query(collection(db, 'targeted_banners'), where('target_uid', '==', cleanUid))
    );
    for (const d of bannerSnap.docs) {
      await deleteDocStrict(doc(db, 'targeted_banners', d.id), `targeted_banners/${d.id}`);
      deletedDocsCount++;
      touchedCollections.add('targeted_banners');
    }

    const ctrlRef = doc(db, 'security_account_controls', cleanUid);
    const ctrlSnap = await getDoc(ctrlRef);
    if (ctrlSnap.exists()) {
      await deleteDocStrict(ctrlRef, `security_account_controls/${cleanUid}`);
      deletedDocsCount++;
      touchedCollections.add('security_account_controls');
    }

    // 4. Delete core identity documents (`users_pii`, `users`, `user_mappings`)
    const piiRef = doc(db, 'perumahan', perumahanId, 'users_pii', cleanUid);
    const piiCheck = await getDoc(piiRef);
    if (piiCheck.exists()) {
      await deleteDocStrict(piiRef, `perumahan/${perumahanId}/users_pii/${cleanUid}`);
      deletedDocsCount++;
      touchedCollections.add('users_pii');
    }

    const userRef = doc(db, 'perumahan', perumahanId, 'users', cleanUid);
    const userCheck = await getDoc(userRef);
    if (userCheck.exists()) {
      await deleteDocStrict(userRef, `perumahan/${perumahanId}/users/${cleanUid}`);
      deletedDocsCount++;
      touchedCollections.add('users');
    }

    const mapRef = doc(db, 'user_mappings', cleanUid);
    const mapCheck = await getDoc(mapRef);
    if (mapCheck.exists()) {
      const mapData = mapCheck.data() as Partial<UserMapping>;
      if (
        mapData.role !== 'super_admin' &&
        (!mapData.perumahan_id || mapData.perumahan_id === perumahanId)
      ) {
        await deleteDocStrict(mapRef, `user_mappings/${cleanUid}`);
        deletedDocsCount++;
        deletedAuthMapping = true;
        touchedCollections.add('user_mappings');
      }
    }
  }

  // 5. Update or delete `permohonan_hapus_akun` records
  const processedReqIds = new Set<string>();
  const completionNote = (
    catatanAdmin?.trim() ||
    'Seluruh akun dan data pribadi warga telah dihapus permanen dari perumahan & sistem oleh Super Admin.'
  ).slice(0, 500);
  const processorName = (adminActor.email || adminActor.nama || 'Super Admin').slice(0, 120);

  if (requestId) {
    const reqRef = doc(db, 'permohonan_hapus_akun', requestId);
    const reqSnap = await getDoc(reqRef);
    if (reqSnap.exists()) {
      if (deleteRequestLog) {
        await deleteDocStrict(reqRef, `permohonan_hapus_akun/${requestId}`);
      } else {
        try {
          await updateDoc(reqRef, {
            status: 'selesai',
            catatan_admin: completionNote,
            diproses_oleh: processorName,
            updated_at: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `permohonan_hapus_akun/${requestId}`);
          throw err;
        }
      }
      processedReqIds.add(requestId);
    }
  }

  if (cleanUid) {
    const reqListSnap = await getDocs(
      query(collection(db, 'permohonan_hapus_akun'), where('pemohon_uid', '==', cleanUid))
    );
    for (const d of reqListSnap.docs) {
      if (processedReqIds.has(d.id)) continue;
      const r = d.data() as PermohonanHapusAkun;
      if (r.perumahan_id !== perumahanId) continue;
      if (deleteRequestLog) {
        await deleteDocStrict(
          doc(db, 'permohonan_hapus_akun', d.id),
          `permohonan_hapus_akun/${d.id}`
        );
      } else if (r.status === 'menunggu' || r.status === 'diproses') {
        try {
          await updateDoc(doc(db, 'permohonan_hapus_akun', d.id), {
            status: 'selesai',
            catatan_admin: completionNote,
            diproses_oleh: processorName,
            updated_at: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `permohonan_hapus_akun/${d.id}`);
        }
      }
    }
  }

  // 6. Write immutable audit log (without storing raw NIK / No. KK PII)
  await recordAdminActivity(perumahanId, adminActor, {
    kategori: 'Data Warga',
    jenis_aktivitas: 'Hapus Total Akun & Data Warga',
    detail: `Super Admin menghapus permanen akun & seluruh data warga "${targetNama}"${
      targetNoRumah && targetNoRumah !== '-' ? ` (Rumah ${targetNoRumah})` : ''
    } di ${namaPerumahan || perumahanId}. Total dokumen dihapus: ${deletedDocsCount} (${
      Array.from(touchedCollections).join(', ') || 'tidak ada dokumen tersisa'
    }).`,
    target_info: `${targetNama}${targetNoRumah && targetNoRumah !== '-' ? ` (${targetNoRumah})` : ''}`,
  });

  return {
    deletedDocsCount,
    deletedCollections: Array.from(touchedCollections),
    deletedAuthMapping,
  };
}

