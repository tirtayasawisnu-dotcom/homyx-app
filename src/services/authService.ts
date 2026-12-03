import {
  createUserWithEmailAndPassword,
  deleteUser,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, googleProvider } from '../firebase';
import { handleFirestoreError, OperationType } from '../lib/firestoreErrors';
import type { InvitedWarga, UserMapping, UserRole } from '../types/guyub';
import {
  markAuthMethodPending,
  recordClientLoginFailure,
} from './securityAlertService';

export const SUPER_ADMIN_EMAIL = 'tirtayasawisnu@gmail.com';

export function normalizePhoneDigits(rawPhone: string): string {
  const digits = rawPhone.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('0')) return `62${digits.slice(1)}`;
  if (digits.startsWith('8')) return `62${digits}`;
  return digits;
}

export function phoneToSyntheticEmail(rawPhone: string): string {
  const digits = normalizePhoneDigits(rawPhone);
  return `${digits}@warga.app`;
}

export function phoneToRegistrationEmail(rawPhone: string): string {
  const digits = normalizePhoneDigits(rawPhone);
  return `${digits}@phone.guyubyuk.id`;
}

export function syntheticEmailToPhone(email: string): string | null {
  const lower = email.toLowerCase().trim();
  if (lower.endsWith('@warga.app')) {
    return lower.replace('@warga.app', '');
  }
  if (lower.endsWith('@phone.guyubyuk.id')) {
    return lower.replace('@phone.guyubyuk.id', '');
  }
  return null;
}

export function toInviteDocId(identifier: string): string {
  const trimmed = identifier.trim().toLowerCase();
  if (
    trimmed.includes('@') &&
    !trimmed.endsWith('@warga.app') &&
    !trimmed.endsWith('@phone.guyubyuk.id')
  ) {
    return `em_${trimmed.replace(/[^a-z0-9]/g, '_')}`;
  }
  const phoneSource = trimmed.endsWith('@warga.app')
    ? trimmed.replace('@warga.app', '')
    : trimmed.endsWith('@phone.guyubyuk.id')
    ? trimmed.replace('@phone.guyubyuk.id', '')
    : trimmed;
  const digits = normalizePhoneDigits(phoneSource);
  return `hp_${digits}`;
}

export interface SyncProfileResult {
  status: 'ready' | 'unregistered';
  mapping?: UserMapping;
  autoRecovered?: boolean;
}

let deferProfileSyncDepth = 0;

export function isProfileSyncDeferred(): boolean {
  return deferProfileSyncDepth > 0;
}

export function beginDeferredProfileSync(): void {
  deferProfileSyncDepth += 1;
}

export function endDeferredProfileSync(): void {
  deferProfileSyncDepth = Math.max(0, deferProfileSyncDepth - 1);
}

export async function loginWithGoogle(): Promise<User> {
  markAuthMethodPending('google');
  try {
    const cred = await signInWithPopup(auth, googleProvider);
    return cred.user;
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code || 'popup_error';
    if (code !== 'auth/popup-closed-by-user' && code !== 'auth/cancelled-popup-request') {
      recordClientLoginFailure('google', code);
    }
    throw err;
  }
}

/**
 * Registers or signs in a user using standard Email & Password (any email provider: Gmail, Yahoo, Outlook, etc.)
 * for registering a new Perumahan or accessing an existing account.
 */
export async function registerOrSignInWithEmailPassword(
  rawEmail: string,
  rawPassword: string,
  mode: 'register' | 'login'
): Promise<User> {
  const email = rawEmail.trim().toLowerCase();
  const password = rawPassword.trim();

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('Masukkan alamat email yang valid (contoh: budi@yahoo.com).');
  }
  if (password.length < 6) {
    throw new Error('Password minimal 6 karakter.');
  }

  markAuthMethodPending('email_password');

  if (mode === 'login') {
    try {
      const cred = await signInWithEmailAndPassword(auth, email, password);
      return cred.user;
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      recordClientLoginFailure('email_password', code || 'login_failed');
      if (
        code === 'auth/user-not-found' ||
        code === 'auth/invalid-credential' ||
        code === 'auth/wrong-password'
      ) {
        throw new Error('Email atau password tidak sesuai. Jika belum punya akun, pilih mode Daftar Akun Baru.');
      }
      throw new Error(err instanceof Error ? err.message : 'Gagal masuk dengan Email & Password.');
    }
  }

  try {
    const cred = await createUserWithEmailAndPassword(auth, email, password);
    return cred.user;
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code || '';
    if (code === 'auth/email-already-in-use') {
      // Automatically try signing in if user already registered this email with the same password
      try {
        const cred = await signInWithEmailAndPassword(auth, email, password);
        return cred.user;
      } catch {
        recordClientLoginFailure('email_password', code);
        throw new Error(
          'Email ini sudah terdaftar. Klik "Sudah punya akun? Masuk" dan masukkan password yang benar.'
        );
      }
    }
    recordClientLoginFailure('email_password', code || 'register_failed');
    throw new Error(err instanceof Error ? err.message : 'Gagal mendaftarkan Email & Password.');
  }
}

/**
 * Registers or signs in a user using Phone/WhatsApp number & PIN/Password (Free without SMS cost).
 * Behind the scenes, formats the phone number to `62812xxx@phone.guyubyuk.id` for Firebase Auth.
 */
export async function registerOrSignInWithPhonePin(
  rawPhone: string,
  rawPinOrPassword: string,
  mode: 'register' | 'login' = 'register'
): Promise<{ user: User; normalizedPhone: string }> {
  const normalizedPhone = normalizePhoneDigits(rawPhone.trim());
  const password = rawPinOrPassword.trim();

  if (normalizedPhone.length < 9) {
    throw new Error('Nomor WhatsApp / HP tidak valid. Gunakan format 0812xxxx atau 62812xxxx.');
  }
  if (password.length < 6) {
    throw new Error('Password / PIN minimal 6 karakter.');
  }

  markAuthMethodPending('phone_pin');

  const syntheticPhoneEmail = phoneToRegistrationEmail(normalizedPhone);
  const legacyWargaEmail = phoneToSyntheticEmail(normalizedPhone);

  if (mode === 'login') {
    try {
      const cred = await signInWithEmailAndPassword(auth, syntheticPhoneEmail, password);
      return { user: cred.user, normalizedPhone };
    } catch {
      try {
        const cred = await signInWithEmailAndPassword(auth, legacyWargaEmail, password);
        return { user: cred.user, normalizedPhone };
      } catch (innerErr: unknown) {
        recordClientLoginFailure('phone_pin', (innerErr as { code?: string })?.code || 'wrong_pin');
        throw new Error('Nomor HP atau Password/PIN tidak sesuai.');
      }
    }
  }

  try {
    const cred = await createUserWithEmailAndPassword(auth, syntheticPhoneEmail, password);
    return { user: cred.user, normalizedPhone };
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code || '';
    if (code === 'auth/email-already-in-use') {
      try {
        const cred = await signInWithEmailAndPassword(auth, syntheticPhoneEmail, password);
        return { user: cred.user, normalizedPhone };
      } catch {
        recordClientLoginFailure('phone_pin', code);
        throw new Error(
          'Nomor HP ini sudah terdaftar. Pastikan Password/PIN yang Anda masukkan sesuai.'
        );
      }
    }
    recordClientLoginFailure('phone_pin', code || 'register_failed');
    throw new Error(err instanceof Error ? err.message : 'Gagal mendaftarkan Nomor HP & PIN.');
  }
}

export async function loginWithPhoneAndPin(rawIdentifier: string, pin: string): Promise<User> {
  const cleanedInput = rawIdentifier.trim().toLowerCase();
  const cleanedPin = pin.trim();

  if (!cleanedInput) {
    throw new Error('Silakan masukkan Nomor HP atau Email Anda.');
  }
  if (cleanedPin.length < 6) {
    throw new Error('PIN minimal 6 karakter.');
  }

  const isEmailInput = cleanedInput.includes('@');
  let authEmail = '';
  let inviteId = '';
  let normalizedPhone = '';

  if (isEmailInput) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanedInput)) {
      throw new Error('Format alamat email tidak valid.');
    }
    authEmail = cleanedInput;
    inviteId = toInviteDocId(cleanedInput);
  } else {
    normalizedPhone = normalizePhoneDigits(cleanedInput);
    if (normalizedPhone.length < 9) {
      throw new Error('Nomor HP tidak valid. Gunakan format 08xxx atau 628xxx.');
    }
    authEmail = `${normalizedPhone}@warga.app`;
    inviteId = toInviteDocId(normalizedPhone);
  }

  markAuthMethodPending(isEmailInput ? 'email_password' : 'phone_pin');

  beginDeferredProfileSync();
  try {
    try {
      const cred = await signInWithEmailAndPassword(auth, authEmail, cleanedPin);
      return cred.user;
    } catch (err: unknown) {
      // If phone input failed on @warga.app, also check @phone.guyubyuk.id (for Ketua RT registered via Phone tab)
      if (!isEmailInput && normalizedPhone) {
        try {
          const altCred = await signInWithEmailAndPassword(
            auth,
            phoneToRegistrationEmail(normalizedPhone),
            cleanedPin
          );
          return altCred.user;
        } catch {
          // continue to whitelist check below
        }
      }
      const code = (err as { code?: string })?.code || '';
      if (
        code !== 'auth/user-not-found' &&
        code !== 'auth/invalid-credential' &&
        code !== 'auth/wrong-password'
      ) {
        recordClientLoginFailure(isEmailInput ? 'email_password' : 'phone_pin', code);
        if (code === 'auth/invalid-email') {
          throw new Error('Format Nomor HP atau Email tidak valid.');
        }
        if (code === 'auth/too-many-requests') {
          throw new Error('Terlalu banyak percobaan login. Silakan tunggu beberapa saat lalu coba lagi.');
        }
        throw err;
      }

      // Attempt first-time whitelist activation via createUserWithEmailAndPassword
      let newCredUser: User | null = null;
      try {
        const cred = await createUserWithEmailAndPassword(auth, authEmail, cleanedPin);
        newCredUser = cred.user;
      } catch (createErr: unknown) {
        const createCode = (createErr as { code?: string })?.code || '';
        recordClientLoginFailure(isEmailInput ? 'email_password' : 'phone_pin', createCode);
        if (createCode === 'auth/email-already-in-use') {
          throw new Error(
            isEmailInput
              ? 'PIN salah atau email ini sudah pernah diaktivasi dengan PIN berbeda.'
              : 'PIN salah atau nomor HP ini sudah pernah diaktivasi dengan PIN berbeda.'
          );
        }
        if (createCode === 'auth/invalid-email') {
          throw new Error('Format Nomor HP atau Email tidak valid.');
        }
        throw createErr;
      }

      // Verify whitelist entry now that user has an auth token
      try {
        let inviteSnap = await getDoc(doc(db, 'invited_warga', inviteId));
        let inviteData: InvitedWarga | null = inviteSnap.exists()
          ? (inviteSnap.data() as InvitedWarga)
          : null;

        // Fallback search if admin registered both phone & email under a single pending invite doc
        if (!inviteData) {
          const fallbackQuery = isEmailInput
            ? query(
                collection(db, 'invited_warga'),
                where('email', '==', authEmail),
                where('status', '==', 'pending'),
                limit(1)
              )
            : query(
                collection(db, 'invited_warga'),
                where('no_hp', '==', normalizedPhone),
                where('status', '==', 'pending'),
                limit(1)
              );
          const fallbackSnap = await getDocs(fallbackQuery);
          if (!fallbackSnap.empty) {
            inviteSnap = fallbackSnap.docs[0];
            inviteData = inviteSnap.data() as InvitedWarga;
          }
        }

        if (!inviteData || inviteData.is_deleted === true) {
          recordClientLoginFailure(isEmailInput ? 'email_password' : 'phone_pin', 'not_invited');
          await deleteUser(newCredUser);
          throw new Error(
            isEmailInput
              ? 'Email belum didaftarkan oleh pengurus RT/RW. Hubungi pengurus untuk didaftarkan.'
              : 'Nomor HP belum didaftarkan oleh pengurus RT/RW. Hubungi pengurus untuk didaftarkan.'
          );
        }

        const expectedPin = (inviteData.pin_awal || '123456').trim();
        if (expectedPin !== cleanedPin) {
          recordClientLoginFailure(isEmailInput ? 'email_password' : 'phone_pin', 'wrong_initial_pin');
          await deleteUser(newCredUser);
          throw new Error('PIN awal tidak sesuai. Silakan cek kembali atau hubungi pengurus RT/RW.');
        }
        return newCredUser;
      } catch (verifyErr) {
        if (auth.currentUser) {
          try {
            await signOut(auth);
          } catch {
            // ignore
          }
        }
        throw verifyErr;
      }
    }
  } finally {
    endDeferredProfileSync();
  }
}

export async function logoutAccount(): Promise<void> {
  await signOut(auth);
}

/**
 * Syncs user profile with Auto-Recovery for soft-deleted accounts
 * and whitelist activation on first login.
 */
export async function syncWargaProfile(user: User): Promise<SyncProfileResult> {
  const email = (user.email || '').toLowerCase().trim();
  const mappingRef = doc(db, 'user_mappings', user.uid);

  // 1. Bootstrapped Super Admin check
  if (email === SUPER_ADMIN_EMAIL) {
    const adminMapping: UserMapping = {
      perumahan_id: 'global_admin',
      role: 'super_admin',
      updated_at: null,
    };
    try {
      const snap = await getDoc(mappingRef);
      if (!snap.exists() || snap.data()?.role !== 'super_admin') {
        await setDoc(mappingRef, {
          perumahan_id: 'global_admin',
          role: 'super_admin',
          updated_at: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `user_mappings/${user.uid}`);
    }
    return { status: 'ready', mapping: adminMapping };
  }

  // 2. Check existing user_mappings/{uid}
  let existingMappingSnap;
  try {
    existingMappingSnap = await getDoc(mappingRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `user_mappings/${user.uid}`);
  }

  if (existingMappingSnap.exists()) {
    const mapping = existingMappingSnap.data() as UserMapping;
    if (mapping.role === 'super_admin') {
      return { status: 'ready', mapping };
    }

    // Check perumahan/{id}/users/{uid} for Soft-Delete Auto-Recovery and no_kk sync
    const userDocPath = `perumahan/${mapping.perumahan_id}/users/${user.uid}`;
    const userDocRef = doc(db, 'perumahan', mapping.perumahan_id, 'users', user.uid);
    const userPiiRef = doc(db, 'perumahan', mapping.perumahan_id, 'users_pii', user.uid);
    let recovered = false;

    try {
      const [userSnap, piiSnap] = await Promise.all([
        getDoc(userDocRef),
        getDoc(userPiiRef).catch(() => null),
      ]);
      const piiNoKk = (piiSnap?.exists() ? piiSnap.data()?.no_kk : '') || '';
      const userData = userSnap.exists() ? userSnap.data() : null;
      const rawDirKk = userData?.no_kk && userData.no_kk !== '-' ? String(userData.no_kk).trim() : '';
      const rawPiiKk = piiNoKk && piiNoKk !== '-' ? String(piiNoKk).trim() : '';
      const effectiveNoKk = rawDirKk || rawPiiKk || userData?.no_rumah || '';

      if (userSnap.exists() && userData?.is_deleted === true) {
        const batch = writeBatch(db);
        batch.update(userDocRef, {
          is_deleted: false,
          deleted_at: null,
          deleted_by: null,
          perumahan_id: mapping.perumahan_id,
          no_kk: effectiveNoKk,
          updated_at: serverTimestamp(),
        });

        // Also restore invited_warga entry if matching (direct ID or activated_uid fallback)
        const phoneFromEmail = syntheticEmailToPhone(email);
        const inviteKey = toInviteDocId(phoneFromEmail || email);
        let inviteRef = doc(db, 'invited_warga', inviteKey);
        let inviteSnap = await getDoc(inviteRef);
        if (!inviteSnap.exists()) {
          const recoverySnap = await getDocs(
            query(
              collection(db, 'invited_warga'),
              where('perumahan_id', '==', mapping.perumahan_id),
              where('activated_uid', '==', user.uid),
              limit(1)
            )
          ).catch(() => null);
          if (recoverySnap && !recoverySnap.empty) {
            inviteSnap = recoverySnap.docs[0];
            inviteRef = doc(db, 'invited_warga', inviteSnap.id);
          }
        }
        if (inviteSnap.exists() && inviteSnap.data()?.is_deleted === true) {
          batch.update(inviteRef, {
            is_deleted: false,
            deleted_at: null,
            deleted_by: null,
            status: 'active',
            activated_uid: user.uid,
            updated_at: serverTimestamp(),
          });
        }
        await batch.commit();
        recovered = true;
      } else if (
        userSnap.exists() &&
        (!userData?.perumahan_id || (!rawDirKk && effectiveNoKk))
      ) {
        await setDoc(
          userDocRef,
          {
            perumahan_id: mapping.perumahan_id,
            ...(effectiveNoKk ? { no_kk: effectiveNoKk } : {}),
            updated_at: serverTimestamp(),
          },
          { merge: true }
        );
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, userDocPath);
    }

    return { status: 'ready', mapping, autoRecovered: recovered };
  }

  // 3. First-time activation or Auto-Recovery via invited_warga lookup
  const phoneFromEmail = syntheticEmailToPhone(email);
  const candidateKeys: string[] = [];
  if (phoneFromEmail) {
    candidateKeys.push(toInviteDocId(phoneFromEmail));
  } else if (email) {
    candidateKeys.push(toInviteDocId(email));
  }

  let matchedInviteRef: ReturnType<typeof doc> | null = null;
  let matchedInviteData: InvitedWarga | null = null;

  for (const key of candidateKeys) {
    const inviteRef = doc(db, 'invited_warga', key);
    let inviteSnap;
    try {
      inviteSnap = await getDoc(inviteRef);
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, `invited_warga/${key}`);
    }

    if (inviteSnap.exists()) {
      matchedInviteRef = inviteRef;
      matchedInviteData = inviteSnap.data() as InvitedWarga;
      break;
    }
  }

  // Fallback query if admin entered both phone & email on a single pending invite doc (or existing activated_uid)
  if (!matchedInviteData && (phoneFromEmail || email)) {
    try {
      const fallbackQ = phoneFromEmail
        ? query(
            collection(db, 'invited_warga'),
            where('no_hp', '==', phoneFromEmail),
            where('status', '==', 'pending'),
            limit(1)
          )
        : query(
            collection(db, 'invited_warga'),
            where('email', '==', email),
            where('status', '==', 'pending'),
            limit(1)
          );
      const fallbackSnap = await getDocs(fallbackQ);
      if (!fallbackSnap.empty) {
        matchedInviteRef = doc(db, 'invited_warga', fallbackSnap.docs[0].id);
        matchedInviteData = fallbackSnap.docs[0].data() as InvitedWarga;
      } else {
        const uidSnap = await getDocs(
          query(collection(db, 'invited_warga'), where('activated_uid', '==', user.uid), limit(1))
        );
        if (!uidSnap.empty) {
          matchedInviteRef = doc(db, 'invited_warga', uidSnap.docs[0].id);
          matchedInviteData = uidSnap.docs[0].data() as InvitedWarga;
        }
      }
    } catch {
      // ignore fallback query error
    }
  }

  if (matchedInviteRef && matchedInviteData) {
    const invite = matchedInviteData;
    const inviteRef = matchedInviteRef;
    const role: UserRole = invite.role || 'warga';

    if (role === 'super_admin') {
      try {
        await setDoc(mappingRef, {
          perumahan_id: 'global_admin',
          role: 'super_admin',
          updated_at: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, `user_mappings/${user.uid}`);
      }
      return {
        status: 'ready',
        mapping: { perumahan_id: 'global_admin', role: 'super_admin', updated_at: null },
      };
    }

    const perumahanId = invite.perumahan_id;
    const effectiveNoKk = (invite.no_kk || invite.no_rumah || '-').trim();
    const batch = writeBatch(db);

    batch.update(inviteRef, {
      status: 'active',
      activated_uid: user.uid,
      is_deleted: false,
      ...(invite.is_deleted === true || invite.deleted_at != null || invite.deleted_by != null
        ? { deleted_at: null, deleted_by: null }
        : {}),
      updated_at: serverTimestamp(),
    });

    batch.set(mappingRef, {
      perumahan_id: perumahanId,
      role,
      updated_at: serverTimestamp(),
    });

    const userDirRef = doc(db, 'perumahan', perumahanId, 'users', user.uid);
    batch.set(
      userDirRef,
      {
        uid: user.uid,
        perumahan_id: perumahanId,
        nama: invite.nama || user.displayName || 'Warga',
        no_rumah: invite.no_rumah || '-',
        no_kk: effectiveNoKk,
        role,
        status_hunian: invite.status_hunian || 'aktif',
        is_deleted: false,
        bulan_masuk: invite.bulan_masuk || new Date().toISOString().slice(0, 7),
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      },
      { merge: true }
    );

    const userPiiRef = doc(db, 'perumahan', perumahanId, 'users_pii', user.uid);
    batch.set(
      userPiiRef,
      {
        uid: user.uid,
        nik: invite.nik || '',
        no_kk: effectiveNoKk,
        no_hp: invite.no_hp || phoneFromEmail || '',
        email: invite.email || (phoneFromEmail ? '' : email),
        updated_at: serverTimestamp(),
      },
      { merge: true }
    );

    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `perumahan/${perumahanId}/users/${user.uid}`);
    }

    return {
      status: 'ready',
      mapping: { perumahan_id: perumahanId, role, updated_at: null },
      autoRecovered: invite.is_deleted === true,
    };
  }

  return { status: 'unregistered' };
}

export interface NewPerumahanPayload {
  nama_perumahan: string;
  rt_rw: string;
  kelurahan: string;
  kecamatan: string;
  kota: string;
  nama_ketua: string;
  no_rumah: string;
  no_hp: string;
  trial_days?: number;
}

export async function registerNewPerumahan(
  user: User,
  payload: NewPerumahanPayload
): Promise<UserMapping> {
  const slug = payload.nama_perumahan
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32);
  const perumahanId = `${slug || 'perumahan'}_${Date.now().toString(36)}`;
  const trialDays = payload.trial_days ?? 30;
  const expiry = new Date(Date.now() + trialDays * 24 * 60 * 60 * 1000);

  const batch = writeBatch(db);

  const perumahanRef = doc(db, 'perumahan', perumahanId);
  batch.set(perumahanRef, {
    nama_perumahan: payload.nama_perumahan.trim(),
    rt_rw: payload.rt_rw.trim(),
    kelurahan: payload.kelurahan.trim(),
    kecamatan: payload.kecamatan.trim(),
    kota: payload.kota.trim(),
    alamat_sekretariat: '',
    kontak_pengurus: payload.no_hp.trim(),
    paket_langganan: 'trial',
    masa_aktif_hingga: Timestamp.fromDate(expiry),
    status_aktif: true,
    pos_iuran_rutin: [],
    total_iuran_rutin: 0,
    tanggal_jatuh_tempo: 10,
    pengaturan_pembayaran: {
      metode_aktif: 'transfer_bank',
      qris_image_url: '',
      qris_nama_merchant: '',
      payment_link_url: '',
      payment_link_label: '',
      bank_nama: '',
      bank_norek: '',
      bank_atas_nama: '',
    },
    pengaturan_surat: {
      kop_baris_1: `RUKUN TETANGGA / RUKUN WARGA ${payload.rt_rw.trim().toUpperCase()}`,
      kop_baris_2: payload.nama_perumahan.trim().toUpperCase(),
      kop_baris_3: `${payload.kelurahan.trim()}, ${payload.kecamatan.trim()}, ${payload.kota.trim()}`,
      format_nomor_surat: '{NO}/SRT-RT/{BLN}/{THN}',
      nama_penandatangan: payload.nama_ketua.trim(),
      jabatan_penandatangan: `Ketua ${payload.rt_rw.trim()}`,
      stempel_ttd_url: '',
      jenis_surat_tersedia: [
        'Surat Pengantar KTP / KK',
        'Surat Keterangan Domisili',
        'Surat Keterangan Usaha',
        'Surat Pengantar Nikah / Pindah',
      ],
      variabel_custom: [],
    },
    counter_nomor_surat: 0,
    nomor_penting: [
      { id: 'np_112', nama: 'Darurat Nasional (112)', nomor: '112', kategori: 'Darurat', isWa: false },
      { id: 'np_110', nama: 'Polisi / Kamtibmas', nomor: '110', kategori: 'Keamanan', isWa: false },
      { id: 'np_113', nama: 'Pemadam Kebakaran', nomor: '113', kategori: 'Darurat', isWa: false },
      { id: 'np_119', nama: 'Ambulans / Medis', nomor: '119', kategori: 'Kesehatan', isWa: false },
    ],
    daftar_cctv: [],
    created_at: serverTimestamp(),
    updated_at: serverTimestamp(),
  });

  batch.set(doc(db, 'user_mappings', user.uid), {
    perumahan_id: perumahanId,
    role: 'ketua_rt',
    updated_at: serverTimestamp(),
  });

  const initialHouse = payload.no_rumah.trim() || 'Sekretariat';

  batch.set(doc(db, 'perumahan', perumahanId, 'users', user.uid), {
    uid: user.uid,
    perumahan_id: perumahanId,
    nama: payload.nama_ketua.trim(),
    no_rumah: initialHouse,
    no_kk: initialHouse,
    role: 'ketua_rt',
    status_hunian: 'aktif',
    is_deleted: false,
    bulan_masuk: new Date().toISOString().slice(0, 7),
    created_at: serverTimestamp(),
    updated_at: serverTimestamp(),
  });

  const rawAuthEmail = (user.email || '').toLowerCase().trim();
  const phoneFromAuth = syntheticEmailToPhone(rawAuthEmail);
  const rawInputPhone = payload.no_hp.trim() || phoneFromAuth || '';
  const normalizedPhone = normalizePhoneDigits(rawInputPhone) || rawInputPhone;
  const displayEmail = phoneFromAuth ? '' : rawAuthEmail;

  batch.set(doc(db, 'perumahan', perumahanId, 'users_pii', user.uid), {
    uid: user.uid,
    nik: '',
    no_kk: initialHouse,
    no_hp: normalizedPhone,
    email: displayEmail,
    updated_at: serverTimestamp(),
  });

  const inviteIdentifier = phoneFromAuth || rawAuthEmail || normalizedPhone;
  if (inviteIdentifier) {
    const inviteId = toInviteDocId(inviteIdentifier);
    batch.set(doc(db, 'invited_warga', inviteId), {
      perumahan_id: perumahanId,
      nama: payload.nama_ketua.trim(),
      no_rumah: initialHouse,
      no_kk: initialHouse,
      no_hp: normalizedPhone,
      email: displayEmail,
      role: 'ketua_rt',
      status: 'active',
      status_hunian: 'aktif',
      is_deleted: false,
      activated_uid: user.uid,
      bulan_masuk: new Date().toISOString().slice(0, 7),
      created_at: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `perumahan/${perumahanId}`);
  }

  return { perumahan_id: perumahanId, role: 'ketua_rt', updated_at: null };
}

export interface SuperAdminNewPerumahanPayload {
  nama_perumahan: string;
  rt_rw: string;
  kelurahan: string;
  kecamatan: string;
  kota: string;
  nama_ketua: string;
  no_rumah: string;
  no_kk?: string;
  no_hp?: string;
  email?: string;
  pin_awal?: string;
  paket_langganan: 'trial' | 'bulanan' | 'tahunan';
  durasi_hari: number;
}

/**
 * Registers a brand-new Perumahan from the Super Admin Console without signing out Super Admin,
 * and pre-registers the initial Ketua RT account in invited_warga so the resident/manager can
 * immediately sign in via Google, Email + PIN, or Phone + PIN.
 */
export async function registerPerumahanBySuperAdmin(
  adminUser: User,
  payload: SuperAdminNewPerumahanPayload
): Promise<{ perumahan_id: string; invite_id: string; login_hint: string }> {
  const rawPhone = (payload.no_hp || '').trim();
  const normalizedPhone = rawPhone ? normalizePhoneDigits(rawPhone) : '';
  const cleanEmail = (payload.email || '').trim().toLowerCase();
  const pinAwal = (payload.pin_awal || '123456').trim();

  if (!payload.nama_perumahan.trim() || !payload.rt_rw.trim() || !payload.nama_ketua.trim()) {
    throw new Error('Nama Perumahan, RT/RW, dan Nama Ketua RT wajib diisi.');
  }
  if (rawPhone && normalizedPhone.length < 9) {
    throw new Error('Format No. HP tidak valid. Gunakan format 08xxx atau 628xxx.');
  }
  if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw new Error('Format alamat email tidak valid.');
  }
  if (!normalizedPhone && !cleanEmail) {
    throw new Error('Isi minimal salah satu: Nomor HP atau Email calon Ketua RT untuk login.');
  }
  if (pinAwal.length < 6) {
    throw new Error('PIN awal minimal 6 karakter.');
  }

  // Prevent overwriting an active account in another housing complex
  if (normalizedPhone) {
    const phoneInviteId = toInviteDocId(normalizedPhone);
    const phoneSnap = await getDoc(doc(db, 'invited_warga', phoneInviteId));
    if (phoneSnap.exists() && phoneSnap.data()?.is_deleted !== true) {
      throw new Error(
        `Nomor HP ${normalizedPhone} sudah terdaftar di perumahan (${phoneSnap.data()?.perumahan_id}).`
      );
    }
    const phoneQ = await getDocs(
      query(collection(db, 'invited_warga'), where('no_hp', '==', normalizedPhone), limit(1))
    );
    if (!phoneQ.empty && phoneQ.docs[0].data()?.is_deleted !== true) {
      throw new Error(
        `Nomor HP ${normalizedPhone} sudah terdaftar di perumahan (${phoneQ.docs[0].data()?.perumahan_id}).`
      );
    }
  }

  if (cleanEmail) {
    const emailInviteId = toInviteDocId(cleanEmail);
    const emailSnap = await getDoc(doc(db, 'invited_warga', emailInviteId));
    if (emailSnap.exists() && emailSnap.data()?.is_deleted !== true) {
      throw new Error(
        `Email ${cleanEmail} sudah terdaftar di perumahan (${emailSnap.data()?.perumahan_id}).`
      );
    }
    const emailQ = await getDocs(
      query(collection(db, 'invited_warga'), where('email', '==', cleanEmail), limit(1))
    );
    if (!emailQ.empty && emailQ.docs[0].data()?.is_deleted !== true) {
      throw new Error(
        `Email ${cleanEmail} sudah terdaftar di perumahan (${emailQ.docs[0].data()?.perumahan_id}).`
      );
    }
  }

  const slug = payload.nama_perumahan
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32);
  const perumahanId = `${slug || 'perumahan'}_${Date.now().toString(36)}`;
  const activeDays = Math.max(1, Number(payload.durasi_hari) || 30);
  const expiry = new Date(Date.now() + activeDays * 24 * 60 * 60 * 1000);
  const initialHouse = (payload.no_rumah.trim() || 'Sekretariat').slice(0, 40);
  const effectiveNoKk = ((payload.no_kk || '').trim() || initialHouse).slice(0, 32);
  const cleanKetuaNama = payload.nama_ketua.trim().slice(0, 120);
  const cleanPinAwal = pinAwal.slice(0, 32);
  const inviteId = toInviteDocId(normalizedPhone || cleanEmail);
  const bulanMasuk = new Date().toISOString().slice(0, 7);

  const batch = writeBatch(db);

  batch.set(doc(db, 'perumahan', perumahanId), {
    nama_perumahan: payload.nama_perumahan.trim(),
    rt_rw: payload.rt_rw.trim(),
    kelurahan: payload.kelurahan.trim(),
    kecamatan: payload.kecamatan.trim(),
    kota: payload.kota.trim(),
    alamat_sekretariat: '',
    kontak_pengurus: normalizedPhone || cleanEmail,
    paket_langganan: payload.paket_langganan,
    masa_aktif_hingga: Timestamp.fromDate(expiry),
    status_aktif: true,
    pos_iuran_rutin: [],
    total_iuran_rutin: 0,
    tanggal_jatuh_tempo: 10,
    pengaturan_pembayaran: {
      metode_aktif: 'transfer_bank',
      qris_image_url: '',
      qris_nama_merchant: '',
      payment_link_url: '',
      payment_link_label: '',
      bank_nama: '',
      bank_norek: '',
      bank_atas_nama: '',
    },
    pengaturan_surat: {
      kop_baris_1: `RUKUN TETANGGA / RUKUN WARGA ${payload.rt_rw.trim().toUpperCase()}`,
      kop_baris_2: payload.nama_perumahan.trim().toUpperCase(),
      kop_baris_3: [payload.kelurahan.trim(), payload.kecamatan.trim(), payload.kota.trim()]
        .filter(Boolean)
        .join(', '),
      format_nomor_surat: '{NO}/SRT-RT/{BLN}/{THN}',
      nama_penandatangan: cleanKetuaNama,
      jabatan_penandatangan: `Ketua ${payload.rt_rw.trim()}`,
      stempel_ttd_url: '',
      jenis_surat_tersedia: [
        'Surat Pengantar KTP / KK',
        'Surat Keterangan Domisili',
        'Surat Keterangan Usaha',
        'Surat Pengantar Nikah / Pindah',
      ],
      variabel_custom: [],
    },
    counter_nomor_surat: 0,
    nomor_penting: [
      { id: 'np_112', nama: 'Darurat Nasional (112)', nomor: '112', kategori: 'Darurat', isWa: false },
      { id: 'np_110', nama: 'Polisi / Kamtibmas', nomor: '110', kategori: 'Keamanan', isWa: false },
      { id: 'np_113', nama: 'Pemadam Kebakaran', nomor: '113', kategori: 'Darurat', isWa: false },
      { id: 'np_119', nama: 'Ambulans / Medis', nomor: '119', kategori: 'Kesehatan', isWa: false },
    ],
    daftar_cctv: [],
    created_at: serverTimestamp(),
    updated_at: serverTimestamp(),
  });

  batch.set(doc(db, 'invited_warga', inviteId), {
    perumahan_id: perumahanId,
    nama: cleanKetuaNama,
    no_rumah: initialHouse,
    no_kk: effectiveNoKk,
    no_hp: normalizedPhone,
    email: cleanEmail,
    pin_awal: cleanPinAwal,
    role: 'ketua_rt',
    status: 'pending',
    status_hunian: 'aktif',
    is_deleted: false,
    bulan_masuk: bulanMasuk,
    created_at: serverTimestamp(),
    updated_at: serverTimestamp(),
  });

  batch.set(doc(collection(db, 'log_aktivitas_admin')), {
    perumahan_id: perumahanId,
    actor_uid: adminUser.uid,
    actor_nama: adminUser.displayName || adminUser.email || 'Super Admin',
    actor_email: adminUser.email || '',
    actor_role: 'super_admin',
    kategori: 'Pengaturan & Backup',
    jenis_aktivitas: 'Super Admin Daftarkan Perumahan Baru',
    detail: `Super Admin mendaftarkan perumahan "${payload.nama_perumahan.trim()}" (${perumahanId}) dengan Ketua RT ${payload.nama_ketua.trim()} (${normalizedPhone || cleanEmail}).`,
    target_info: payload.nama_perumahan.trim(),
    created_at: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `perumahan/${perumahanId}`);
  }

  return {
    perumahan_id: perumahanId,
    invite_id: inviteId,
    login_hint: normalizedPhone || cleanEmail,
  };
}
