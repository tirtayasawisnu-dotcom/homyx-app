import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { doc, onSnapshot } from 'firebase/firestore';
import { auth, db, testConnection } from '../firebase';
import {
  handleFirestoreError,
  OperationType,
  setQuotaErrorListener,
} from '../lib/firestoreErrors';
import {
  isProfileSyncDeferred,
  loginWithGoogle,
  loginWithPhoneAndPin,
  logoutAccount,
  syncWargaProfile,
} from '../services/authService';
import { DEFAULT_BILLING_CONFIG } from '../services/billingService';
import {
  recordAuthenticatedLoginEvent,
  reportQuotaIncident,
} from '../services/securityAlertService';
import type {
  Perumahan,
  PlatformBillingConfig,
  SecurityAccountControl,
  UserMapping,
  WargaDirectoryUser,
  WargaPrivatePii,
} from '../types/guyub';

interface FirebaseContextValue {
  user: User | null;
  isAuthReady: boolean;
  isSyncingProfile: boolean;
  isOffline: boolean;
  unregisteredUser: boolean;
  autoRecoveredBanner: boolean;
  dismissAutoRecovered: () => void;
  mapping: UserMapping | null;
  perumahan: Perumahan | null;
  perumahanNotFound: boolean;
  currentWarga: WargaDirectoryUser | null;
  currentPii: WargaPrivatePii | null;
  billingConfig: PlatformBillingConfig;
  authError: string | null;
  accountRestrictionNotice: string | null;
  clearAuthError: () => void;
  clearAccountRestrictionNotice: () => void;
  signInGoogle: () => Promise<void>;
  signInPhonePin: (phone: string, pin: string) => Promise<void>;
  signOutUser: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const FirebaseContext = createContext<FirebaseContextValue | null>(null);

export function FirebaseProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [isAuthReady, setIsAuthReady] = useState(false);
  const [isSyncingProfile, setIsSyncingProfile] = useState(false);
  const [isOffline, setIsOffline] = useState(false);
  const [unregisteredUser, setUnregisteredUser] = useState(false);
  const [autoRecoveredBanner, setAutoRecoveredBanner] = useState(false);
  const [mapping, setMapping] = useState<UserMapping | null>(null);
  const [perumahan, setPerumahan] = useState<Perumahan | null>(null);
  const [perumahanNotFound, setPerumahanNotFound] = useState(false);
  const [currentWarga, setCurrentWarga] = useState<WargaDirectoryUser | null>(null);
  const [currentPii, setCurrentPii] = useState<WargaPrivatePii | null>(null);
  const [billingConfig, setBillingConfig] = useState<PlatformBillingConfig>(DEFAULT_BILLING_CONFIG);
  const [authError, setAuthError] = useState<string | null>(null);
  const [accountRestrictionNotice, setAccountRestrictionNotice] = useState<string | null>(null);
  const perumahanIdRef = useRef<string | undefined>(undefined);
  perumahanIdRef.current = mapping?.perumahan_id;
  const inFlightSyncRef = useRef<{ uid: string; promise: Promise<void> } | null>(null);

  const runProfileSync = useCallback(async (firebaseUser: User) => {
    if (inFlightSyncRef.current?.uid === firebaseUser.uid) {
      return inFlightSyncRef.current.promise;
    }

    const syncTask = (async () => {
      setIsSyncingProfile(true);
      setAuthError(null);
      try {
        const res = await syncWargaProfile(firebaseUser);
        if (res.status === 'ready' && res.mapping) {
          setMapping(res.mapping);
          setUnregisteredUser(false);
          if (res.autoRecovered) {
            setAutoRecoveredBanner(true);
          }
          void recordAuthenticatedLoginEvent({
            user: firebaseUser,
            perumahanId: res.mapping.perumahan_id,
            role: res.mapping.role,
            outcome: res.autoRecovered ? 'recovered' : 'success',
          });
        } else {
          setMapping(null);
          setPerumahan(null);
          setCurrentWarga(null);
          setCurrentPii(null);
          setUnregisteredUser(true);
          void recordAuthenticatedLoginEvent({
            user: firebaseUser,
            perumahanId: 'unregistered',
            role: 'unregistered',
            outcome: 'unregistered',
          });
        }
      } catch (err) {
        const rawMsg = err instanceof Error ? err.message : 'Gagal menyinkronkan profil.';
        if (rawMsg.startsWith('{')) {
          try {
            const parsed = JSON.parse(rawMsg) as { error?: string };
            const lower = (parsed.error || '').toLowerCase();
            if (lower.includes('permission')) {
              setAuthError(
                'Gagal mengaktifkan profil akun di database (izin akses ditolak). Silakan coba keluar lalu masuk kembali.'
              );
            } else {
              setAuthError(parsed.error || 'Gagal menyinkronkan profil akun.');
            }
          } catch {
            setAuthError('Gagal menyinkronkan profil akun.');
          }
        } else {
          setAuthError(rawMsg);
        }
      } finally {
        if (inFlightSyncRef.current?.uid === firebaseUser.uid) {
          inFlightSyncRef.current = null;
        }
        setIsSyncingProfile(false);
      }
    })();

    inFlightSyncRef.current = { uid: firebaseUser.uid, promise: syncTask };
    return syncTask;
  }, []);

  // Load public platform_config/billing + register quota exceeded monitor
  useEffect(() => {
    void testConnection().then((res) => {
      if (res.offline) setIsOffline(true);
    });

    setQuotaErrorListener((info) => {
      void reportQuotaIncident({
        operationType: info.operationType,
        path: info.path,
        message: info.message,
        perumahanId: perumahanIdRef.current || 'global_admin',
        actorUid: info.userId,
        actorLabel: info.email,
      });
    });

    const unsubBilling = onSnapshot(
      doc(db, 'platform_config', 'billing'),
      (snap) => {
        if (snap.exists()) {
          setBillingConfig({
            ...DEFAULT_BILLING_CONFIG,
            ...(snap.data() as Partial<PlatformBillingConfig>),
          });
        }
      },
      () => {
        // Keep defaults if not yet seeded
      }
    );

    return () => {
      unsubBilling();
      setQuotaErrorListener(null);
    };
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setIsAuthReady(true);

      if (!nextUser) {
        setMapping(null);
        setPerumahan(null);
        setPerumahanNotFound(false);
        setCurrentWarga(null);
        setCurrentPii(null);
        setUnregisteredUser(false);
        setIsSyncingProfile(false);
        return;
      }

      if (isProfileSyncDeferred()) {
        return;
      }

      void runProfileSync(nextUser);
    });

    return () => unsub();
  }, [runProfileSync]);

  // Real-time enforcement of Super Admin Account Block & Session Revocation
  useEffect(() => {
    if (!user) return;
    const isBootstrapAdmin =
      user.email?.toLowerCase() === 'tirtayasawisnu@gmail.com' && user.emailVerified;
    if (isBootstrapAdmin) return;

    let cancelled = false;
    const unsubControl = onSnapshot(
      doc(db, 'security_account_controls', user.uid),
      async (snap) => {
        if (!snap.exists() || cancelled) return;
        const data = snap.data() as SecurityAccountControl;

        if (data.is_blocked) {
          setAccountRestrictionNotice(
            `Akun Anda sedang dinonaktifkan sementara oleh Admin Pusat. Alasan: ${data.reason}`
          );
          await logoutAccount();
          return;
        }

        if (data.revoked_after_epoch_sec > 0) {
          try {
            const tokenRes = await user.getIdTokenResult();
            const authTimeMs = tokenRes.authTime ? Date.parse(tokenRes.authTime) : 0;
            const authTimeSec = Number.isFinite(authTimeMs) ? Math.floor(authTimeMs / 1000) : 0;
            if (authTimeSec > 0 && authTimeSec < data.revoked_after_epoch_sec && !cancelled) {
              setAccountRestrictionNotice(
                `Sesi login Anda telah dicabut oleh Admin Pusat (${data.reason}). Silakan login kembali untuk melanjutkan.`
              );
              await logoutAccount();
            }
          } catch {
            // Fallback force sign out if token metadata cannot be inspected
            if (!cancelled) {
              setAccountRestrictionNotice(
                `Sesi login Anda telah dicabut oleh Admin Pusat (${data.reason}). Silakan login kembali.`
              );
              await logoutAccount();
            }
          }
        }
      },
      () => {
        // Ignore if user signed out during teardown
      }
    );

    return () => {
      cancelled = true;
      unsubControl();
    };
  }, [user]);

  // Real-time onSnapshot on parent perumahan/{perumahanId} and current user doc (Quota-friendly!)
  useEffect(() => {
    if (!user || !mapping || mapping.role === 'super_admin' || mapping.perumahan_id === 'global_admin') {
      setPerumahan(null);
      setPerumahanNotFound(false);
      setCurrentWarga(null);
      setCurrentPii(null);
      return;
    }

    setPerumahanNotFound(false);
    const pId = mapping.perumahan_id;
    const unsubPerumahan = onSnapshot(
      doc(db, 'perumahan', pId),
      (snap) => {
        if (snap.exists()) {
          setPerumahanNotFound(false);
          setPerumahan({ id: snap.id, ...(snap.data() as Omit<Perumahan, 'id'>) });
        } else {
          setPerumahan(null);
          setPerumahanNotFound(true);
        }
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, `perumahan/${pId}`);
      }
    );

    const unsubUser = onSnapshot(
      doc(db, 'perumahan', pId, 'users', user.uid),
      (snap) => {
        if (snap.exists()) {
          const w = snap.data() as WargaDirectoryUser;
          setCurrentWarga(w);
          setMapping((prev) => (prev && prev.role !== w.role ? { ...prev, role: w.role } : prev));
        }
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, `perumahan/${pId}/users/${user.uid}`);
      }
    );

    const unsubPii = onSnapshot(
      doc(db, 'perumahan', pId, 'users_pii', user.uid),
      (snap) => {
        if (snap.exists()) {
          setCurrentPii(snap.data() as WargaPrivatePii);
        }
      },
      () => {
        // Ignore if not yet created
      }
    );

    return () => {
      unsubPerumahan();
      unsubUser();
      unsubPii();
    };
  }, [user, mapping?.perumahan_id, mapping?.role]);

  const signInGoogle = useCallback(async () => {
    setAuthError(null);
    setAccountRestrictionNotice(null);
    try {
      await loginWithGoogle();
    } catch (error) {
      setAuthError(error instanceof Error ? error.message : 'Login Google gagal.');
      throw error;
    }
  }, []);

  const signInPhonePin = useCallback(async (phone: string, pin: string) => {
    setAuthError(null);
    setAccountRestrictionNotice(null);
    try {
      const signedInUser = await loginWithPhoneAndPin(phone, pin);
      await runProfileSync(signedInUser);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Login No. HP & PIN gagal.';
      setAuthError(msg);
      throw new Error(msg);
    }
  }, [runProfileSync]);

  const signOutUser = useCallback(async () => {
    setAuthError(null);
    await logoutAccount();
  }, []);

  const refreshProfile = useCallback(async () => {
    if (auth.currentUser) {
      await runProfileSync(auth.currentUser);
    }
  }, [runProfileSync]);

  const value = useMemo<FirebaseContextValue>(
    () => ({
      user,
      isAuthReady,
      isSyncingProfile,
      isOffline,
      unregisteredUser,
      autoRecoveredBanner,
      dismissAutoRecovered: () => setAutoRecoveredBanner(false),
      mapping,
      perumahan,
      perumahanNotFound,
      currentWarga,
      currentPii,
      billingConfig,
      authError,
      accountRestrictionNotice,
      clearAuthError: () => setAuthError(null),
      clearAccountRestrictionNotice: () => setAccountRestrictionNotice(null),
      signInGoogle,
      signInPhonePin,
      signOutUser,
      refreshProfile,
    }),
    [
      user,
      isAuthReady,
      isSyncingProfile,
      isOffline,
      unregisteredUser,
      autoRecoveredBanner,
      mapping,
      perumahan,
      perumahanNotFound,
      currentWarga,
      currentPii,
      billingConfig,
      authError,
      accountRestrictionNotice,
      signInGoogle,
      signInPhonePin,
      signOutUser,
      refreshProfile,
    ]
  );

  return <FirebaseContext.Provider value={value}>{children}</FirebaseContext.Provider>;
}

export function useFirebase(): FirebaseContextValue {
  const ctx = useContext(FirebaseContext);
  if (!ctx) throw new Error('useFirebase must be used inside FirebaseProvider.');
  return ctx;
}
