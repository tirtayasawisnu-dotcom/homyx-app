import {
  createUserWithEmailAndPassword,
  deleteUser,
  EmailAuthProvider,
  reauthenticateWithCredential,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updatePassword,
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

export function phoneToSyntheticEmail(rawPhone: string, version = 1): string {
  const digits = normalizePhoneDigits(rawPhone);
  const safeVersion = Math.max(1, Math.floor(Number(version) || 1));
  return safeVersion > 1 ? `${digits}_r${safeVersion}@warga.app` : `${digits}@warga.app`;
}

export function phoneToRegistrationEmail(rawPhone: string): string {
  const digits = normalizePhoneDigits(rawPhone);
  return `${digits}@phone.guyubyuk.id`;
}

export function syntheticEmailToPhone(email: string): string | null {
  const lower = email.toLowerCase().trim();
  if (lower.endsWith('@warga.app')) {
    return lower.replace('@warga.app', '').replace(/_r\d+$/, '');
  }
  if (lower.endsWith('@phone.guyubyuk.id')) {
    return lower.replace('@phone.guyubyuk.id', '').replace(/_r\d+$/, '');
  }
  return null;
}

export function syntheticEmailToVersion(email: string): number {
  const lower = email.toLowerCase().trim();
  const match = lower.match(/_r(\d+)@(warga\.app|phone\.guyubyuk\.id)$/);
  if (!match) return 1;
  const parsed = Number.parseInt(match[1], 10);
  return Number.isFinite(parsed) && parsed >= 1 ? parsed : 1;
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
    ? trimmed.replace('@warga.app', '').replace(/_r\d+$/, '')
    : trimmed.endsWith('@phone.guyubyuk.id')
    ? trimmed.replace('@phone.guyubyuk.id', '').replace(/_r\d+$/, '')
    : trimmed;
  const digits = normalizePhoneDigits(phoneSource);
  return `hp_${digits}`;
}

/**
 * Computes a 64-char lowercase SHA-256 hex digest of a normalized phone number
 * for zero-PII lookup in phone_auth_version/{hash}.
 */
function sha256FallbackHex(input: string): string {
  const K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ];
  const bytes = new TextEncoder().encode(input);
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;
  const W = new Uint32Array(64);

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      W[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 = ((W[i - 15] >>> 7) | (W[i - 15] << 25)) ^ ((W[i - 15] >>> 18) | (W[i - 15] << 14)) ^ (W[i - 15] >>> 3);
      const s1 = ((W[i - 2] >>> 17) | (W[i - 2] << 15)) ^ ((W[i - 2] >>> 19) | (W[i - 2] << 13)) ^ (W[i - 2] >>> 10);
      W[i] = (W[i - 16] + s0 + W[i - 7] + s1) >>> 0;
    }
    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let i = 0; i < 64; i += 1) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[i] + W[i]) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + temp1) >>> 0;
      d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
  }
  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((v) => v.toString(16).padStart(8, '0'))
    .join('');
}

export async function hashPhoneForVersionLookup(rawPhone: string): Promise<string> {
  const digits = normalizePhoneDigits(rawPhone);
  if (!digits) return '';
  if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.subtle) {
    try {
      const encoded = new TextEncoder().encode(digits);
      const digest = await globalThis.crypto.subtle.digest('SHA-256', encoded);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    } catch {
      // fall through to JS fallback
    }
  }
  return sha256FallbackHex(digits);
}

export async function getActivePhoneAuthVersion(normalizedPhone: string): Promise<number> {
  try {
    const phoneHash = await hashPhoneForVersionLookup(normalizedPhone);
    if (!phoneHash) return 1;
    const snap = await getDoc(doc(db, 'phone_auth_version', phoneHash));
    if (!snap.exists()) return 1;
    const rawVersion = Number(snap.data()?.version || 1);
    return Number.isFinite(rawVersion) && rawVersion >= 1 ? Math.min(1000, Math.floor(rawVersion)) : 1;
  } catch {
    return 1;
  }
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

  let activePhoneVersion = 1;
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
    activePhoneVersion = await getActivePhoneAuthVersion(normalizedPhone);
    authEmail = phoneToSyntheticEmail(normalizedPhone, activePhoneVersion);
    inviteId = toInviteDocId(normalizedPhone);
  }

  markAuthMethodPending(isEmailInput ? 'email_password' : 'phone_pin');

  beginDeferredProfileSync();
  try {
    try {
      const cred = await signInWithEmailAndPassword(auth, authEmail, cleanedPin);
      return cred.user;
    } catch (err: unknown) {
      // If phone input failed on @warga.app (version 1 only), also check @phone.guyubyuk.id (for Ketua RT registered via Phone tab)
      if (!isEmailInput && normalizedPhone && activePhoneVersion === 1) {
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

        if (!isEmailInput) {
          const requiredVersion = Math.max(1, Number(inviteData.pin_version || 1));
          if (requiredVersion !== activePhoneVersion) {
            recordClientLoginFailure('phone_pin', 'stale_pin_version');
            await deleteUser(newCredUser);
            throw new Error(
              'PIN Anda telah direset oleh pengurus. Silakan muat ulang halaman dan masukkan PIN baru dari pengurus.'
            );
          }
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

/**
 * Sends a Firebase password/PIN reset link to a real email account (Yahoo, Outlook, office email, etc.).
 * Synthetic phone-auth emails are rejected with clear guidance to ask Pengurus RT/RW.
 */
export async function requestEmailPinReset(rawEmail: string): Promise<void> {
  const cleanedEmail = rawEmail.trim().toLowerCase();
  if (!cleanedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanedEmail)) {
    throw new Error('Masukkan alamat email yang valid (contoh: nama@yahoo.com).');
  }
  if (cleanedEmail.endsWith('@warga.app') || cleanedEmail.endsWith('@phone.guyubyuk.id')) {
    throw new Error(
      'Reset lewat email hanya untuk akun email asli. Untuk Nomor HP, minta Pengurus RT/RW menekan tombol Reset PIN di menu Data Warga.'
    );
  }
  try {
    await sendPasswordResetEmail(auth, cleanedEmail);
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code || '';
    if (code === 'auth/user-not-found') {
      // Anti-enumeration: treat as success so callers cannot probe registered emails
      return;
    }
    if (code === 'auth/invalid-email') {
      throw new Error('Format alamat email tidak valid.');
    }
    if (code === 'auth/too-many-requests') {
      throw new Error('Terlalu banyak permintaan reset. Silakan tunggu beberapa menit lalu coba lagi.');
    }
    throw new Error('Gagal mengirim tautan reset PIN ke email. Periksa koneksi internet Anda.');
  }
}

const SANDBOX_DEMO_SYNTHETIC_EMAIL = '6281200001122@warga.app';

export function canUserChangePin(user: User | null): boolean {
  if (!user || !user.email) return false;
  if (user.email.toLowerCase() === SANDBOX_DEMO_SYNTHETIC_EMAIL) return false;
  return user.providerData.some((p) => p.providerId === 'password');
}

/**
 * Allows signed-in Phone+PIN or Email+PIN users to change their own PIN securely
 * after re-authenticating with their current PIN.
 */
export async function changeOwnPin(currentPin: string, newPin: string): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.email) {
    throw new Error('Sesi login tidak ditemukan. Silakan masuk ulang terlebih dahulu.');
  }
  if (user.email.toLowerCase() === SANDBOX_DEMO_SYNTHETIC_EMAIL) {
    throw new Error('PIN akun demo tidak dapat diubah.');
  }
  if (!user.providerData.some((p) => p.providerId === 'password')) {
    throw new Error('Akun Google tidak menggunakan PIN Homyx. Kelola kata sandi melalui akun Google Anda.');
  }

  const cleanCurrent = currentPin.trim();
  const cleanNew = newPin.trim();
  if (cleanCurrent.length < 6) {
    throw new Error('Masukkan PIN lama Anda (minimal 6 karakter).');
  }
  if (cleanNew.length < 6 || cleanNew.length > 32) {
    throw new Error('PIN baru harus 6 hingga 32 karakter (disarankan 6 digit angka).');
  }
  if (cleanNew === cleanCurrent) {
    throw new Error('PIN baru harus berbeda dari PIN lama Anda.');
  }

  try {
    const credential = EmailAuthProvider.credential(user.email, cleanCurrent);
    await reauthenticateWithCredential(user, credential);
    await updatePassword(user, cleanNew);
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code || '';
    if (code === 'auth/wrong-password' || code === 'auth/invalid-credential') {
      throw new Error('PIN lama yang Anda masukkan salah. Periksa kembali lalu coba lagi.');
    }
    if (code === 'auth/weak-password') {
      throw new Error('PIN baru terlalu lemah. Gunakan minimal 6 karakter.');
    }
    if (code === 'auth/too-many-requests') {
      throw new Error('Terlalu banyak percobaan. Silakan tunggu beberapa menit lalu coba lagi.');
    }
    if (code === 'auth/requires-recent-login') {
      throw new Error('Sesi login terlalu lama. Silakan keluar lalu masuk kembali sebelum mengganti PIN.');
    }
    throw new Error(err instanceof Error ? err.message : 'Gagal mengganti PIN. Silakan coba lagi.');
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
    if (phoneFromEmail) {
      const authVersion = syntheticEmailToVersion(email);
      const requiredVersion = Math.max(1, Number(invite.pin_version || 1));
      if (authVersion !== requiredVersion) {
        return { status: 'unregistered' };
      }
    }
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
      invite_id: inviteRef.id,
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
