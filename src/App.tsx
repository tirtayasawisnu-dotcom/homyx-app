/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { collection, limit, onSnapshot, orderBy, query, where } from 'firebase/firestore';
import {
  Bug,
  Camera,
  CreditCard,
  FileText,
  HelpCircle,
  History,
  Home,
  KeyRound,
  LogOut,
  Newspaper,
  Receipt,
  Settings,
  Users,
  UserX,
  Wallet,
  X,
} from 'lucide-react';
import { Banners } from './components/Banners';
import { ChangePinModal } from './components/ChangePinModal';
import { ErrorBoundary } from './components/ErrorBoundary';
import { HomyxLogo } from './components/HomyxLogo';
import { LandingPage } from './components/LandingPage';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PWAInstallButton } from './components/PWAInstallButton';
import { SosFloatingButton } from './components/SosFloatingButton';
import { TabBeranda } from './components/TabBeranda';
import { lazyWithRetry } from './utils/chunkRecovery';

const FormLaporanBug = lazyWithRetry(() =>
  import('./components/FormLaporanBug').then((m) => ({ default: m.FormLaporanBug }))
);
const LegalPages = lazyWithRetry(() =>
  import('./components/LegalPages').then((m) => ({ default: m.LegalPages }))
);
const SuperAdminPanel = lazyWithRetry(() =>
  import('./components/SuperAdminPanel').then((m) => ({ default: m.SuperAdminPanel }))
);
const TabCctv = lazyWithRetry(() =>
  import('./components/TabCctv').then((m) => ({ default: m.TabCctv }))
);
const TabFaq = lazyWithRetry(() =>
  import('./components/TabFaq').then((m) => ({ default: m.TabFaq }))
);
const TabHapusAkun = lazyWithRetry(() =>
  import('./components/TabHapusAkun').then((m) => ({ default: m.TabHapusAkun }))
);
const TabIuran = lazyWithRetry(() =>
  import('./components/TabIuran').then((m) => ({ default: m.TabIuran }))
);
const TabKas = lazyWithRetry(() =>
  import('./components/TabKas').then((m) => ({ default: m.TabKas }))
);
const TabKelolaCms = lazyWithRetry(() =>
  import('./components/TabKelolaCms').then((m) => ({ default: m.TabKelolaCms }))
);
const TabLangganan = lazyWithRetry(() =>
  import('./components/TabLangganan').then((m) => ({ default: m.TabLangganan }))
);
const TabLogAktivitas = lazyWithRetry(() =>
  import('./components/TabLogAktivitas').then((m) => ({ default: m.TabLogAktivitas }))
);
const TabPengaturan = lazyWithRetry(() =>
  import('./components/TabPengaturan').then((m) => ({ default: m.TabPengaturan }))
);
const TabSurat = lazyWithRetry(() =>
  import('./components/TabSurat').then((m) => ({ default: m.TabSurat }))
);
const TabWarga = lazyWithRetry(() =>
  import('./components/TabWarga').then((m) => ({ default: m.TabWarga }))
);
import { FirebaseProvider, useFirebase } from './contexts/FirebaseContext';
import { ThemeProvider, ThemeToggleButton } from './contexts/ThemeContext';
import { db } from './firebase';
import { handleFirestoreError, OperationType } from './lib/firestoreErrors';
import { canUserChangePin } from './services/authService';
import { isAndroidPlayStoreCompanionMode } from './utils/playStoreMode';
import { applyRouteSeo } from './utils/seoManager';
import type {
  InvitedWarga,
  IuranSekaliBayar,
  LaporanWarga,
  LogAktivitasAdmin,
  PembayaranIuran,
  PengajuanSurat,
  Pengumuman,
  PlatformAnnouncement,
  SinyalDarurat,
  TagihanIuran,
  TargetedBanner,
  TransaksiKas,
  WargaDirectoryUser,
  WargaPrivatePii,
} from './types/guyub';

type TenantTabId =
  | 'beranda'
  | 'cctv'
  | 'iuran'
  | 'kas'
  | 'surat'
  | 'warga'
  | 'cms'
  | 'pengaturan'
  | 'log_aktivitas'
  | 'langganan'
  | 'faq'
  | 'hapus_akun';

function normalizeRoutePath(pathname: string): string {
  const trimmed = pathname.replace(/\/+$/, '');
  return trimmed || '/';
}

function TenantPortal() {
  const {
    user,
    isAuthReady,
    isSyncingProfile,
    isOffline,
    unregisteredUser,
    autoRecoveredBanner,
    dismissAutoRecovered,
    mapping,
    perumahan,
    perumahanNotFound,
    currentWarga,
    currentPii,
    billingConfig,
    signOutUser,
    refreshProfile,
  } = useFirebase();

  const [currentPath, setCurrentPath] = useState<string>(() =>
    normalizeRoutePath(window.location.pathname)
  );
  const [activeTab, setActiveTab] = useState<TenantTabId>('beranda');
  const [showBugModal, setShowBugModal] = useState(false);
  const [showChangePinModal, setShowChangePinModal] = useState(false);
  const canChangePin = useMemo(() => canUserChangePin(user), [user]);
  const [loadingStuck, setLoadingStuck] = useState(false);
  const isPlayStoreCompanion = useMemo(() => isAndroidPlayStoreCompanionMode(), []);

  const isWaitingStartup =
    !isAuthReady ||
    isSyncingProfile ||
    Boolean(user && mapping && !unregisteredUser && mapping.role !== 'super_admin' && !perumahan && !perumahanNotFound);

  useEffect(() => {
    if (!isWaitingStartup) {
      setLoadingStuck(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setLoadingStuck(true);
    }, 10000);
    return () => window.clearTimeout(timer);
  }, [isWaitingStartup]);

  useEffect(() => {
    const handlePopState = () => {
      setCurrentPath(normalizeRoutePath(window.location.pathname));
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const navigateTo = useCallback((path: string) => {
    const normalized = normalizeRoutePath(path);
    if (normalizeRoutePath(window.location.pathname) !== normalized) {
      window.history.pushState({}, '', normalized);
    }
    setCurrentPath(normalized);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  useEffect(() => {
    const isAuthenticatedPortal = Boolean(user && mapping && !unregisteredUser);
    applyRouteSeo({
      pathname: currentPath,
      isAuthenticatedPortal,
      billingConfig,
    });
  }, [currentPath, user, mapping, unregisteredUser, billingConfig]);
  const [platformAnnouncements, setPlatformAnnouncements] = useState<PlatformAnnouncement[]>([]);
  const [perumahanTargetedBanners, setPerumahanTargetedBanners] = useState<TargetedBanner[]>([]);
  const [userTargetedBanners, setUserTargetedBanners] = useState<TargetedBanner[]>([]);
  const [pengumumanList, setPengumumanList] = useState<Pengumuman[]>([]);
  const [laporanList, setLaporanList] = useState<LaporanWarga[]>([]);
  const [onceOffBills, setOnceOffBills] = useState<IuranSekaliBayar[]>([]);
  const [iuranList, setIuranList] = useState<PembayaranIuran[]>([]);
  const [tagihanList, setTagihanList] = useState<TagihanIuran[]>([]);
  const [kasList, setKasList] = useState<TransaksiKas[]>([]);
  const [suratList, setSuratList] = useState<PengajuanSurat[]>([]);
  const [wargaList, setWargaList] = useState<WargaDirectoryUser[]>([]);
  const [piiMap, setPiiMap] = useState<Record<string, WargaPrivatePii>>({});
  const [inviteList, setInviteList] = useState<InvitedWarga[]>([]);
  const [adminLogs, setAdminLogs] = useState<LogAktivitasAdmin[]>([]);
  const [sosAlerts, setSosAlerts] = useState<SinyalDarurat[]>([]);

  const role = mapping?.role;
  const perumahanId = mapping?.perumahan_id;
  const userDirNoKk =
    currentWarga?.no_kk && currentWarga.no_kk !== '-' ? currentWarga.no_kk.trim() : '';
  const currentUserNoKk = (
    userDirNoKk ||
    (currentPii?.no_kk && currentPii.no_kk !== '-' ? currentPii.no_kk.trim() : '') ||
    currentWarga?.no_rumah ||
    ''
  ).trim();

  // Subscribe to per-tenant collections strictly scoped to user's role & limit(50)
  useEffect(() => {
    if (!user || !perumahanId || !role || role === 'super_admin' || perumahanId === 'global_admin') {
      setOnceOffBills([]);
      setIuranList([]);
      setTagihanList([]);
      return;
    }

    setOnceOffBills([]);
    setIuranList([]);
    setTagihanList([]);
    const unsubs: Array<() => void> = [];
    const isSecurity = role === 'security' || role === 'satpam';
    const isPimpinan = role === 'ketua_rt' || role === 'sekretaris' || role === 'pengurus';
    const isPengurus = isPimpinan || role === 'bendahara';
    const isWarga = role === 'warga';

    // 1. Platform announcements (global active only)
    unsubs.push(
      onSnapshot(
        query(collection(db, 'platform_announcements'), where('aktif', '==', true), limit(20)),
        (snap) => {
          setPlatformAnnouncements(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PlatformAnnouncement, 'id'>) }))
          );
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'platform_announcements')
      )
    );

    // 1b. Scoped banners strictly for THIS perumahan only
    unsubs.push(
      onSnapshot(
        query(
          collection(db, 'targeted_banners'),
          where('aktif', '==', true),
          where('scope', '==', 'perumahan'),
          where('perumahan_id', '==', perumahanId),
          limit(10)
        ),
        (snap) => {
          setPerumahanTargetedBanners(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<TargetedBanner, 'id'>) }))
          );
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'targeted_banners')
      )
    );

    // 1c. Scoped banners strictly for THIS user UID only
    unsubs.push(
      onSnapshot(
        query(
          collection(db, 'targeted_banners'),
          where('aktif', '==', true),
          where('scope', '==', 'user'),
          where('target_uid', '==', user.uid),
          limit(10)
        ),
        (snap) => {
          setUserTargetedBanners(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<TargetedBanner, 'id'>) }))
          );
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'targeted_banners')
      )
    );

    // 2. Pengumuman lingkungan
    unsubs.push(
      onSnapshot(
        query(collection(db, 'perumahan', perumahanId, 'pengumuman'), orderBy('created_at', 'desc'), limit(50)),
        (snap) => {
          setPengumumanList(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Pengumuman, 'id'>) }))
          );
        },
        (err) => handleFirestoreError(err, OperationType.LIST, `perumahan/${perumahanId}/pengumuman`)
      )
    );

    // 3. Laporan warga
    unsubs.push(
      onSnapshot(
        query(collection(db, 'perumahan', perumahanId, 'laporan'), orderBy('created_at', 'desc'), limit(50)),
        (snap) => {
          setLaporanList(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<LaporanWarga, 'id'>) }))
          );
        },
        (err) => handleFirestoreError(err, OperationType.LIST, `perumahan/${perumahanId}/laporan`)
      )
    );

    // 4. Warga Directory (Non-PII) - Strictly filtered by perumahan_id (and directory no_kk for role === 'warga')
    if (isWarga) {
      if (userDirNoKk) {
        unsubs.push(
          onSnapshot(
            query(
              collection(db, 'perumahan', perumahanId, 'users'),
              where('perumahan_id', '==', perumahanId),
              where('no_kk', '==', userDirNoKk),
              limit(20)
            ),
            (snap) => {
              const docs = snap.docs
                .map((d) => d.data() as WargaDirectoryUser)
                .filter((u) => u.perumahan_id === perumahanId);
              if (docs.length > 0) {
                setWargaList(docs);
              } else if (currentWarga) {
                setWargaList([currentWarga]);
              }
            },
            (err) => handleFirestoreError(err, OperationType.LIST, `perumahan/${perumahanId}/users`)
          )
        );
      } else if (currentWarga) {
        setWargaList([currentWarga]);
      }
    } else {
      unsubs.push(
        onSnapshot(
          query(
            collection(db, 'perumahan', perumahanId, 'users'),
            where('perumahan_id', '==', perumahanId),
            limit(200)
          ),
          (snap) => {
            setWargaList(
              snap.docs
                .map((d) => d.data() as WargaDirectoryUser)
                .filter((u) => u.perumahan_id === perumahanId)
            );
          },
          (err) => handleFirestoreError(err, OperationType.LIST, `perumahan/${perumahanId}/users`)
        )
      );
    }

    // 5. SOS Alerts
    unsubs.push(
      onSnapshot(
        query(collection(db, 'perumahan', perumahanId, 'sinyal_darurat'), orderBy('created_at', 'desc'), limit(20)),
        (snap) => {
          setSosAlerts(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SinyalDarurat, 'id'>) }))
          );
        },
        (err) => handleFirestoreError(err, OperationType.LIST, `perumahan/${perumahanId}/sinyal_darurat`)
      )
    );

    // 6. Financial & Letter collections (Strictly skipped for security role!)
    if (!isSecurity) {
      unsubs.push(
        onSnapshot(
          query(
            collection(db, 'perumahan', perumahanId, 'iuran_sekali_bayar'),
            where('perumahan_id', '==', perumahanId),
            limit(50)
          ),
          (snap) => {
            setOnceOffBills(
              snap.docs
                .map((d) => ({ id: d.id, ...(d.data() as Omit<IuranSekaliBayar, 'id'>) }))
                .filter((item) => item.perumahan_id === perumahanId)
            );
          },
          (err) => handleFirestoreError(err, OperationType.LIST, `perumahan/${perumahanId}/iuran_sekali_bayar`)
        )
      );

      // Tagihan Iuran (Deterministic ID collection: ${perumahan_id}_${warga_id}_${periode_bulan})
      // Strictly filtered by where('perumahan_id', '==', perumahanId)
      unsubs.push(
        onSnapshot(
          query(
            collection(db, 'tagihan_iuran'),
            where('perumahan_id', '==', perumahanId),
            limit(1000)
          ),
          (snap) => {
            const docs = snap.docs
              .map((d) => ({ id: d.id, ...(d.data() as Omit<TagihanIuran, 'id'>) }))
              .filter((t) => {
                if (t.perumahan_id !== perumahanId) return false;
                if (!isWarga) return true;
                const tNoKk = (t.no_kk || t.no_rumah || '').trim();
                return (
                  t.warga_id === user.uid ||
                  t.uid_warga === user.uid ||
                  Boolean(currentUserNoKk && tNoKk === currentUserNoKk)
                );
              })
              .sort((a, b) => {
                const ta = a.created_at?.toMillis() ?? 0;
                const tb = b.created_at?.toMillis() ?? 0;
                return tb - ta;
              });
            setTagihanList(docs);
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'tagihan_iuran')
        )
      );

      // Pembayaran Iuran: Strictly filter by perumahan_id (and owner no_kk or uid_warga for role === 'warga')
      if (isWarga) {
        if (userDirNoKk) {
          unsubs.push(
            onSnapshot(
              query(
                collection(db, 'perumahan', perumahanId, 'pembayaran_iuran'),
                where('perumahan_id', '==', perumahanId),
                where('no_kk', '==', userDirNoKk),
                limit(50)
              ),
              (snap) => {
                const scoped = snap.docs
                  .map((d) => ({
                    id: d.id,
                    ...(d.data() as Omit<PembayaranIuran, 'id'>),
                  }))
                  .filter((item) => {
                    const itemNoKk = (item.no_kk || item.no_rumah || '').trim();
                    return (
                      item.perumahan_id === perumahanId &&
                      (itemNoKk === userDirNoKk || item.uid_warga === user.uid)
                    );
                  })
                  .sort((a, b) => {
                    const ta = a.created_at?.toMillis() ?? 0;
                    const tb = b.created_at?.toMillis() ?? 0;
                    return tb - ta;
                  });
                setIuranList(scoped);
              },
              (err) =>
                handleFirestoreError(err, OperationType.LIST, `perumahan/${perumahanId}/pembayaran_iuran`)
            )
          );
        } else if (currentWarga) {
          unsubs.push(
            onSnapshot(
              query(
                collection(db, 'perumahan', perumahanId, 'pembayaran_iuran'),
                where('perumahan_id', '==', perumahanId),
                where('uid_warga', '==', user.uid),
                limit(50)
              ),
              (snap) => {
                const scoped = snap.docs
                  .map((d) => ({
                    id: d.id,
                    ...(d.data() as Omit<PembayaranIuran, 'id'>),
                  }))
                  .filter(
                    (item) => item.perumahan_id === perumahanId && item.uid_warga === user.uid
                  )
                  .sort((a, b) => {
                    const ta = a.created_at?.toMillis() ?? 0;
                    const tb = b.created_at?.toMillis() ?? 0;
                    return tb - ta;
                  });
                setIuranList(scoped);
              },
              (err) =>
                handleFirestoreError(err, OperationType.LIST, `perumahan/${perumahanId}/pembayaran_iuran`)
            )
          );
        } else {
          setIuranList([]);
        }
      } else {
        unsubs.push(
          onSnapshot(
            query(
              collection(db, 'perumahan', perumahanId, 'pembayaran_iuran'),
              where('perumahan_id', '==', perumahanId),
              limit(1000)
            ),
            (snap) => {
              const scoped = snap.docs
                .map((d) => ({ id: d.id, ...(d.data() as Omit<PembayaranIuran, 'id'>) }))
                .filter((item) => item.perumahan_id === perumahanId)
                .sort((a, b) => {
                  const ta = a.created_at?.toMillis() ?? 0;
                  const tb = b.created_at?.toMillis() ?? 0;
                  return tb - ta;
                });
              setIuranList(scoped);
            },
            (err) =>
              handleFirestoreError(err, OperationType.LIST, `perumahan/${perumahanId}/pembayaran_iuran`)
          )
        );
      }

      unsubs.push(
        onSnapshot(
          query(collection(db, 'perumahan', perumahanId, 'transaksi_kas'), orderBy('created_at', 'desc'), limit(50)),
          (snap) => {
            setKasList(
              snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<TransaksiKas, 'id'>) }))
            );
          },
          (err) => handleFirestoreError(err, OperationType.LIST, `perumahan/${perumahanId}/transaksi_kas`)
        )
      );

      const suratQuery = isPengurus
        ? query(collection(db, 'perumahan', perumahanId, 'pengajuan_surat'), orderBy('created_at', 'desc'), limit(50))
        : query(
            collection(db, 'perumahan', perumahanId, 'pengajuan_surat'),
            where('pemohon_uid', '==', user.uid),
            limit(50)
          );

      unsubs.push(
        onSnapshot(
          suratQuery,
          (snap) => {
            setSuratList(
              snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PengajuanSurat, 'id'>) }))
            );
          },
          (err) => handleFirestoreError(err, OperationType.LIST, `perumahan/${perumahanId}/pengajuan_surat`)
        )
      );
    }

    // 7. Whitelist invites & Admin Activity Audit Trail (Pengurus only)
    if (isPengurus) {
      unsubs.push(
        onSnapshot(
          query(collection(db, 'invited_warga'), where('perumahan_id', '==', perumahanId), limit(200)),
          (snap) => {
            setInviteList(
              snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<InvitedWarga, 'id'>) }))
            );
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'invited_warga')
        )
      );

      // Strictly load audit logs scoped ONLY to this perumahan's pengurus (never global_admin or other perumahan)
      unsubs.push(
        onSnapshot(
          query(
            collection(db, 'perumahan', perumahanId, 'log_aktivitas_admin'),
            orderBy('created_at', 'desc'),
            limit(100)
          ),
          (snap) => {
            const scopedLogs = snap.docs
              .map((d) => ({
                id: d.id,
                ...(d.data() as Omit<LogAktivitasAdmin, 'id'>),
              }))
              .filter(
                (item) =>
                  (!item.perumahan_id || item.perumahan_id === perumahanId) &&
                  item.actor_role !== 'super_admin'
              );
            setAdminLogs(scopedLogs);
          },
          (err) =>
            handleFirestoreError(err, OperationType.LIST, `perumahan/${perumahanId}/log_aktivitas_admin`)
        )
      );
    } else {
      setAdminLogs([]);
    }

    // 8. Isolated PII (Ketua RT & Sekretaris ONLY)
    if (isPimpinan) {
      unsubs.push(
        onSnapshot(
          query(collection(db, 'perumahan', perumahanId, 'users_pii'), limit(200)),
          (snap) => {
            const next: Record<string, WargaPrivatePii> = {};
            snap.forEach((d) => {
              next[d.id] = d.data() as WargaPrivatePii;
            });
            setPiiMap(next);
          },
          (err) => handleFirestoreError(err, OperationType.LIST, `perumahan/${perumahanId}/users_pii`)
        )
      );
    }

    return () => {
      for (const u of unsubs) u();
    };
  }, [user, perumahanId, role, userDirNoKk, currentWarga]);

  const navTabs = useMemo(() => {
    if (!role) return [];
    const isSecurity = role === 'security' || role === 'satpam';
    const isPengurus =
      role === 'ketua_rt' ||
      role === 'sekretaris' ||
      role === 'bendahara' ||
      role === 'pengurus';

    const items: Array<{ id: TenantTabId; label: string; icon: typeof Home }> = [
      { id: 'beranda', label: 'Beranda & Lapor', icon: Home },
    ];

    if (isPengurus || isSecurity) {
      items.push({
        id: 'warga',
        label: isSecurity ? 'Direktori Rumah' : 'Data Warga',
        icon: Users,
      });
    }

    if (!isSecurity) {
      items.push(
        { id: 'iuran', label: 'Iuran', icon: Receipt },
        { id: 'kas', label: 'Keuangan Kas', icon: Wallet }
      );
    }

    if (isPengurus) {
      items.push({ id: 'cms', label: 'Info & Pengumuman', icon: Newspaper });
    }

    if (!isSecurity) {
      items.push({ id: 'surat', label: 'Surat-Menyurat', icon: FileText });
    }

    items.push({ id: 'cctv', label: 'CCTV', icon: Camera });

    if (isPengurus) {
      items.push(
        { id: 'pengaturan', label: 'Pengaturan', icon: Settings },
        { id: 'log_aktivitas', label: 'Log Aktivitas Admin', icon: History }
      );
      if (!isPlayStoreCompanion) {
        items.push({ id: 'langganan', label: 'Langganan', icon: CreditCard });
      }
    }

    items.push({ id: 'faq', label: 'Bantuan FAQ', icon: HelpCircle });
    items.push({ id: 'hapus_akun', label: 'Hapus Akun', icon: UserX });
    return items;
  }, [role, isPlayStoreCompanion]);

  const renderLazyFallback = (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-6">
      <div className="text-sm text-slate-600 dark:text-slate-300">Memuat halaman...</div>
    </div>
  );

  if (currentPath === '/privacy-policy') {
    return (
      <Suspense fallback={renderLazyFallback}>
        <LegalPages
          page="privacy"
          billingConfig={billingConfig}
          onNavigate={navigateTo}
        />
      </Suspense>
    );
  }

  if (currentPath === '/terms-of-service') {
    return (
      <Suspense fallback={renderLazyFallback}>
        <LegalPages
          page="terms"
          billingConfig={billingConfig}
          onNavigate={navigateTo}
        />
      </Suspense>
    );
  }

  if (currentPath === '/hapus-akun' || currentPath === '/delete-account') {
    return (
      <Suspense fallback={renderLazyFallback}>
        <LegalPages
          page="delete-account"
          billingConfig={billingConfig}
          onNavigate={navigateTo}
          onOpenInAppDelete={() => {
            setActiveTab('hapus_akun');
            navigateTo('/');
          }}
        />
      </Suspense>
    );
  }

  if (!isAuthReady || isSyncingProfile) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-4 sm:p-6">
        <div className="w-full max-w-md space-y-4">
          <div className="h-8 w-40 bg-slate-200 dark:bg-slate-800 rounded-lg animate-pulse mx-auto" />
          <div className="h-32 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl animate-pulse" />
          {loadingStuck && (
            <div className="p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl text-center space-y-3">
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                Koneksi membutuhkan waktu lebih lama dari biasanya. Silakan muat ulang halaman atau coba sinkronisasi ulang.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => window.location.reload()}
                  className="min-h-[44px] sm:min-h-[38px] px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer"
                >
                  Muat Ulang
                </button>
                {user && (
                  <>
                    <button
                      type="button"
                      onClick={() => void refreshProfile()}
                      className="min-h-[44px] sm:min-h-[38px] px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg cursor-pointer"
                    >
                      Coba Lagi
                    </button>
                    <button
                      type="button"
                      onClick={() => void signOutUser()}
                      className="min-h-[44px] sm:min-h-[38px] px-3.5 py-2 text-xs font-semibold text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 rounded-lg cursor-pointer"
                    >
                      Keluar Akun
                    </button>
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  if (!user || !mapping || unregisteredUser) {
    return <LandingPage onNavigate={navigateTo} />;
  }

  if (mapping.role === 'super_admin') {
    return (
      <Suspense fallback={renderLazyFallback}>
        <SuperAdminPanel />
      </Suspense>
    );
  }

  if (!perumahan) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-4 sm:p-6">
        <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 text-center space-y-3">
          <div className="text-sm font-medium text-slate-700 dark:text-slate-200">
            {perumahanNotFound
              ? 'Data perumahan untuk akun Anda tidak ditemukan atau sudah tidak aktif.'
              : 'Memuat data lingkungan perumahan...'}
          </div>
          {(perumahanNotFound || loadingStuck) && (
            <>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                {perumahanNotFound
                  ? 'Hubungi pengurus RT/RW untuk memastikan akun Anda terdaftar pada perumahan yang aktif, atau keluar untuk masuk dengan akun lain.'
                  : 'Koneksi database tampak lambat di jaringan Anda. Anda dapat memuat ulang halaman atau keluar akun lalu login kembali.'}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => window.location.reload()}
                  className="min-h-[44px] sm:min-h-[38px] px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer"
                >
                  Muat Ulang
                </button>
                <button
                  type="button"
                  onClick={() => void signOutUser()}
                  className="min-h-[44px] sm:min-h-[38px] px-3.5 py-2 text-xs font-semibold text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 rounded-lg cursor-pointer"
                >
                  Keluar Akun
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    );
  }

  const importantPengumuman = pengumumanList.filter((p) => p.penting);

  const activeTabItem = navTabs.find((t) => t.id === activeTab) || navTabs[0];
  const roleDisplayName =
    mapping.role === 'ketua_rt'
      ? 'Ketua RT'
      : mapping.role === 'sekretaris'
      ? 'Sekretaris'
      : mapping.role === 'bendahara'
      ? 'Bendahara'
      : mapping.role === 'pengurus'
      ? 'Pengurus'
      : mapping.role === 'satpam' || mapping.role === 'security'
      ? 'Petugas Keamanan'
      : 'Warga';

  return (
    <div className="min-h-screen overflow-x-clip bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex">
      {/* Desktop Sidebar Navigation (256px) */}
      <aside className="hidden lg:flex lg:w-64 lg:shrink-0 lg:flex-col lg:sticky lg:top-0 lg:h-screen bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 no-print">
        <div className="h-16 px-5 border-b border-slate-200 dark:border-slate-800 flex items-center">
          <HomyxLogo size={26} wordmarkClassName="text-lg font-bold tracking-tight text-slate-900 dark:text-white" />
        </div>

        <div className="mx-3 mt-4 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700/80 space-y-1">
          <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate" title={perumahan.nama_perumahan}>
            {perumahan.nama_perumahan}
          </p>
          <p className="text-[11px] text-slate-600 dark:text-slate-300 truncate">
            {perumahan.rt_rw}
            {currentWarga?.no_rumah ? ` · Rumah ${currentWarga.no_rumah}` : ''}
          </p>
          <p className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400 pt-0.5 truncate">
            {currentWarga?.nama || user.email || 'Pengguna'} · {roleDisplayName}
          </p>
        </div>

        <nav
          aria-label="Navigasi Portal Desktop"
          className="flex-1 px-3 py-3 space-y-1 overflow-y-auto"
        >
          {navTabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`w-full flex items-center gap-2.5 px-3 py-2.5 text-sm font-medium rounded-xl transition-colors cursor-pointer text-left ${
                  active
                    ? 'bg-emerald-700 dark:bg-emerald-600 text-white shadow-xs'
                    : 'text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{tab.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-slate-200 dark:border-slate-800 space-y-1.5">
          <PWAInstallButton variant="sidebar" />
          <ThemeToggleButton variant="sidebar" />
          {canChangePin && (
            <button
              type="button"
              onClick={() => setShowChangePinModal(true)}
              className="w-full min-h-[38px] inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 border border-emerald-200 dark:border-emerald-800/80 rounded-lg transition-colors cursor-pointer"
            >
              <KeyRound className="w-3.5 h-3.5" />
              <span>Ganti PIN</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowBugModal(true)}
            className="w-full min-h-[38px] inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/50 hover:bg-rose-100 dark:hover:bg-rose-900/60 border border-rose-200 dark:border-rose-800/80 rounded-lg transition-colors cursor-pointer"
          >
            <Bug className="w-3.5 h-3.5" />
            <span>Lapor Bug</span>
          </button>
          <button
            type="button"
            onClick={() => void signOutUser()}
            className="w-full min-h-[38px] inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Keluar</span>
          </button>
        </div>
      </aside>

      {/* Main Workspace Area */}
      <div className="flex-1 min-w-0 flex flex-col pb-24 lg:pb-8">
        {/* Top Bar: Mobile Brand + Desktop Contextual Breadcrumb */}
        <header className="sticky top-0 z-20 bg-white/95 dark:bg-slate-900/95 backdrop-blur-sm border-b border-slate-200 dark:border-slate-800 px-2 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-1.5 sm:gap-4 no-print">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0 shrink-0">
            <div className="lg:hidden">
              <HomyxLogo
                size={22}
                wordmarkClassName="text-base sm:text-lg font-bold tracking-tight text-slate-900 dark:text-white"
              />
            </div>
            <div className="hidden lg:flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-500 dark:text-slate-400 truncate max-w-[220px]">{perumahan.nama_perumahan}</span>
              <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">/</span>
              <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                {activeTabItem?.label || 'Beranda'}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-3 min-w-0 shrink-0">
            <span className="hidden lg:inline text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
              {currentWarga?.nama || user.email} · {roleDisplayName}
            </span>
            <PWAInstallButton variant="header" className="lg:hidden" />
            <ThemeToggleButton variant="compact" className="lg:hidden" />
            {canChangePin && (
              <button
                type="button"
                onClick={() => setShowChangePinModal(true)}
                title="Ganti PIN Akun"
                aria-label="Ganti PIN"
                className="lg:hidden inline-flex items-center justify-center gap-1 min-w-[44px] min-h-[44px] sm:min-w-[40px] sm:min-h-[40px] px-2.5 sm:px-3 py-2 text-xs font-semibold text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 border border-emerald-200 dark:border-emerald-800/80 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
              >
                <KeyRound className="w-4 h-4 sm:w-3.5 sm:h-3.5 shrink-0" />
                <span className="hidden sm:inline">Ganti PIN</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowBugModal(true)}
              title="Lapor Bug / Masalah"
              aria-label="Lapor Bug"
              className="lg:hidden inline-flex items-center justify-center gap-1 min-w-[44px] min-h-[44px] sm:min-w-[40px] sm:min-h-[40px] px-2.5 sm:px-3 py-2 text-xs font-semibold text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/50 hover:bg-rose-100 dark:hover:bg-rose-900/60 border border-rose-200 dark:border-rose-800/80 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Bug className="w-4 h-4 sm:w-3.5 sm:h-3.5 shrink-0" />
              <span className="hidden sm:inline">Lapor Bug</span>
              <span className="hidden min-[430px]:inline sm:hidden">Bug</span>
            </button>
            <button
              type="button"
              onClick={() => void signOutUser()}
              aria-label="Keluar"
              title="Keluar Akun"
              className="lg:hidden inline-flex items-center justify-center gap-1 min-w-[44px] min-h-[44px] sm:min-w-[40px] sm:min-h-[40px] px-2.5 sm:px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogOut className="w-4 h-4 sm:w-3.5 sm:h-3.5 shrink-0" />
              <span className="hidden min-[430px]:inline">Keluar</span>
            </button>
          </div>
        </header>

        {/* 3 Separate Role-Aware Banners */}
        <Banners
          perumahan={perumahan}
          role={mapping.role}
          currentUserUid={user.uid}
          currentWarga={currentWarga}
          importantPengumuman={importantPengumuman}
          platformAnnouncements={platformAnnouncements}
          targetedBanners={[...userTargetedBanners, ...perumahanTargetedBanners]}
          onGoToLangganan={() => setActiveTab('langganan')}
          hideBilling={isPlayStoreCompanion}
        />

        {/* Real-time SOS Emergency Banner & Floating Button */}
        <SosFloatingButton
          perumahanId={perumahan.id}
          userUid={user.uid}
          role={mapping.role}
          currentWarga={currentWarga}
          alerts={sosAlerts}
        />

        {isOffline && (
          <div className="bg-amber-50 dark:bg-amber-950/60 border-b border-amber-200 dark:border-amber-800 px-3 sm:px-6 py-2.5 text-xs text-amber-950 dark:text-amber-100 no-print">
            Peringatan: Tidak dapat terhubung ke Cloud Firestore. Periksa koneksi internet atau konfigurasi Firebase Anda.
          </div>
        )}

        {autoRecoveredBanner && (
          <div className="bg-emerald-50 dark:bg-emerald-950/60 border-b border-emerald-200 dark:border-emerald-800 px-3 sm:px-6 py-2.5 flex items-center justify-between gap-3 text-xs sm:text-sm text-emerald-950 dark:text-emerald-100 no-print">
            <span className="min-w-0 break-words">
              Profil Anda yang sempat terhapus telah dipulihkan otomatis beserta seluruh riwayat iuran, laporan, dan surat Anda.
            </span>
            <button
              type="button"
              onClick={dismissAutoRecovered}
              aria-label="Tutup pemberitahuan"
              className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg hover:bg-emerald-100 dark:hover:bg-emerald-900/50 shrink-0 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Mobile/Tablet Navigation Tabs */}
        <nav
          aria-label="Navigasi Portal Mobile"
          className="lg:hidden bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-3 overflow-x-auto no-print"
        >
          <div className="flex items-center gap-1.5 py-2">
            {navTabs.map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex items-center gap-1.5 min-h-[44px] px-3.5 py-2 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    active
                      ? 'bg-emerald-700 dark:bg-emerald-600 text-white'
                      : 'text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        </nav>

        {/* Main Content */}
        <main className="flex-1 max-w-7xl w-full mx-auto px-3 sm:px-6 py-4 sm:py-6 min-w-0">
        {activeTab === 'beranda' && (
          <TabBeranda
            perumahan={perumahan}
            userUid={user.uid}
            userEmail={user.email || undefined}
            role={mapping.role}
            currentWarga={currentWarga}
            currentPii={currentPii}
            pengumumanList={pengumumanList}
            laporanList={laporanList}
            onceOffBills={onceOffBills}
            iuranList={iuranList}
            tagihanList={tagihanList}
          />
        )}

        <Suspense
          fallback={
            <div className="py-12 text-center text-sm text-slate-500 dark:text-slate-400">
              Memuat menu...
            </div>
          }
        >

        {activeTab === 'cctv' && (
          <TabCctv
            perumahan={perumahan}
            role={mapping.role}
            userUid={user.uid}
            userEmail={user.email || undefined}
            actorNama={currentWarga?.nama}
          />
        )}

        {activeTab === 'iuran' &&
          mapping.role !== 'security' &&
          mapping.role !== 'satpam' && (
          <TabIuran
            perumahan={perumahan}
            userUid={user.uid}
            userEmail={user.email || undefined}
            role={mapping.role}
            currentWarga={currentWarga}
            currentPii={currentPii}
            piiMap={piiMap}
            wargaList={wargaList}
            inviteList={inviteList}
            iuranList={iuranList}
            tagihanList={tagihanList}
            onceOffBills={onceOffBills}
          />
        )}

        {activeTab === 'kas' &&
          mapping.role !== 'security' &&
          mapping.role !== 'satpam' && (
          <TabKas
            perumahanId={perumahan.id}
            userUid={user.uid}
            userEmail={user.email || undefined}
            role={mapping.role}
            currentWarga={currentWarga}
            kasList={kasList}
          />
        )}

        {activeTab === 'surat' &&
          mapping.role !== 'security' &&
          mapping.role !== 'satpam' && (
          <TabSurat
            perumahan={perumahan}
            userUid={user.uid}
            userEmail={user.email || undefined}
            role={mapping.role}
            currentWarga={currentWarga}
            currentPii={currentPii}
            piiMap={piiMap}
            wargaList={wargaList}
            suratList={suratList}
          />
        )}

        {activeTab === 'warga' &&
          (mapping.role === 'ketua_rt' ||
            mapping.role === 'sekretaris' ||
            mapping.role === 'bendahara' ||
            mapping.role === 'pengurus' ||
            mapping.role === 'security' ||
            mapping.role === 'satpam') && (
            <TabWarga
              perumahanId={perumahan.id}
              userUid={user.uid}
              userEmail={user.email || undefined}
              actorNama={currentWarga?.nama}
              role={mapping.role}
              wargaList={wargaList}
              piiMap={piiMap}
              inviteList={inviteList}
            />
          )}

        {activeTab === 'cms' &&
          (mapping.role === 'ketua_rt' ||
            mapping.role === 'sekretaris' ||
            mapping.role === 'bendahara' ||
            mapping.role === 'pengurus') && (
            <TabKelolaCms
              userUid={user.uid}
              userEmail={user.email || undefined}
              authorName={currentWarga?.nama || user.displayName || 'Pengurus'}
              role={mapping.role}
              perumahanId={perumahan.id}
              namaPerumahan={perumahan.nama_perumahan}
            />
          )}

        {activeTab === 'pengaturan' &&
          (mapping.role === 'ketua_rt' ||
            mapping.role === 'sekretaris' ||
            mapping.role === 'bendahara' ||
            mapping.role === 'pengurus') && (
            <TabPengaturan
              perumahan={perumahan}
              userUid={user.uid}
              userEmail={user.email || undefined}
              actorNama={currentWarga?.nama}
              role={mapping.role}
              onceOffBills={onceOffBills}
              onGoToCctv={() => setActiveTab('cctv')}
              onGoToHapusAkun={() => setActiveTab('hapus_akun')}
            />
          )}

        {activeTab === 'log_aktivitas' &&
          (mapping.role === 'ketua_rt' ||
            mapping.role === 'sekretaris' ||
            mapping.role === 'bendahara' ||
            mapping.role === 'pengurus') && (
            <TabLogAktivitas
              perumahanId={perumahan.id}
              namaPerumahan={perumahan.nama_perumahan}
              role={mapping.role}
              logs={adminLogs}
            />
          )}

        {activeTab === 'langganan' &&
          !isPlayStoreCompanion &&
          (mapping.role === 'ketua_rt' ||
            mapping.role === 'sekretaris' ||
            mapping.role === 'bendahara' ||
            mapping.role === 'pengurus') && (
            <TabLangganan
              perumahan={perumahan}
              billingConfig={billingConfig}
              wargaList={wargaList}
              inviteList={inviteList}
              piiMap={piiMap}
              currentWarga={currentWarga}
            />
          )}

        {activeTab === 'faq' && (
          <TabFaq
            defaultRole={
              mapping.role === 'warga'
                ? 'warga'
                : mapping.role === 'security' || mapping.role === 'satpam'
                ? 'satpam'
                : 'pengurus'
            }
            userUid={user.uid}
            userEmail={user.email || undefined}
            pelaporNama={currentWarga?.nama || user.displayName || 'Warga'}
            perumahanId={perumahan.id}
            namaPerumahan={perumahan.nama_perumahan}
            noRumah={currentWarga?.no_rumah}
            role={mapping.role}
            perumahan={perumahan}
            billingConfig={billingConfig}
            wargaList={wargaList}
            onNavigate={navigateTo}
          />
        )}

        {activeTab === 'hapus_akun' && (
          <TabHapusAkun
            perumahan={perumahan}
            role={mapping.role}
            currentWarga={currentWarga}
            currentPii={currentPii}
            onNavigate={navigateTo}
          />
        )}
        </Suspense>
      </main>
      </div>

      {/* Bug Report Modal */}
      {showBugModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 dark:bg-black/75 flex items-center justify-center p-3 sm:p-4 overflow-y-auto no-print"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 space-y-4 my-auto max-h-[92dvh] overflow-y-auto">
            <div className="flex items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-2 min-w-0">
                <Bug className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0" />
                <h3 className="text-sm sm:text-base font-semibold text-slate-900 dark:text-slate-100 truncate">
                  Laporkan Bug / Masalah UI & Data
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowBugModal(false)}
                className="p-2 min-w-[44px] min-h-[44px] inline-flex items-center justify-center text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white rounded-lg cursor-pointer shrink-0"
                aria-label="Tutup"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <Suspense
              fallback={
                <div className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">
                  Memuat formulir...
                </div>
              }
            >
              <FormLaporanBug
                compact
                userUid={user.uid}
                userEmail={user.email || undefined}
                pelaporNama={currentWarga?.nama || user.displayName || 'Warga'}
                perumahanId={perumahan.id}
                namaPerumahan={perumahan.nama_perumahan}
                noRumah={currentWarga?.no_rumah}
                role={mapping.role}
              />
            </Suspense>
          </div>
        </div>
      )}
      <ChangePinModal
        isOpen={showChangePinModal}
        onClose={() => setShowChangePinModal(false)}
      />
      <OfflineIndicator />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider>
        <FirebaseProvider>
          <TenantPortal />
        </FirebaseProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}
