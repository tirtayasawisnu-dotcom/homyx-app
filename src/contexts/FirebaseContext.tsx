import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { doc, getDoc, onSnapshot } from 'firebase/firestore';
import { auth, db, testConnection } from '../firebase';
import { handleFirestoreError, OperationType } from '../lib/firestoreErrors';
import {
  loginWithGoogle,
  loginWithPhoneAndPin,
  logoutAccount,
  syncWargaProfile,
} from '../services/authService';
import { DEFAULT_BILLING_CONFIG } from '../services/billingService';
import { recordAuthenticatedLoginEvent } from '../services/securityAlertService';
import type {
  Perumahan,
  PlatformBillingConfig,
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
  clearAuthError: () => void;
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

  const runProfileSync = useCallback(async (firebaseUser: User) => {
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
      setAuthError(err instanceof Error ? err.message : 'Gagal menyinkronkan profil.');
    } finally {
      setIsSyncingProfile(false);
    }
  }, []);

  // Load public platform_config/billing
  useEffect(() => {
    void testConnection().then((res) => {
      if (res.offline) setIsOffline(true);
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

    return () => unsubBilling();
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

      void runProfileSync(nextUser);
    });

    return () => unsub();
  }, [runProfileSync]);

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
    try {
      await loginWithGoogle();
    } catch (error) {
      setAuthError(error instanceof Error ? error.message : 'Login Google gagal.');
      throw error;
    }
  }, []);

  const signInPhonePin = useCallback(async (phone: string, pin: string) => {
    setAuthError(null);
    try {
      await loginWithPhoneAndPin(phone, pin);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Login No. HP & PIN gagal.';
      setAuthError(msg);
      throw new Error(msg);
    }
  }, []);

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
      clearAuthError: () => setAuthError(null),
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
