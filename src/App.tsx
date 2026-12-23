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
import {
  DashboardShell,
  type DashboardNavGroup,
  type DashboardNavItem,
  type DashboardNotificationCategory,
  type DashboardNotificationCenterConfig,
  type DashboardNotificationItem,
} from './components/DashboardShell';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LandingPage } from './components/LandingPage';
import { OfflineIndicator } from './components/OfflineIndicator';
import { SosFloatingButton } from './components/SosFloatingButton';
import { TabBeranda } from './components/TabBeranda';
import { lazyWithRetry } from './utils/chunkRecovery';
import { formatDateTimeId, formatRupiah, NAMA_BULAN_ID } from './utils/imageCompressor';

const FormLaporanBug = lazyWithRetry(() =>
  import('./components/FormLaporanBug').then((m) => ({ default: m.FormLaporanBug }))
);
const LegalPages = lazyWithRetry(() =>
  import('./components/LegalPages').then((m) => ({ default: m.LegalPages }))
);
const PresentationPage = lazyWithRetry(() =>
  import('./components/PresentationPage').then((m) => ({ default: m.PresentationPage }))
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
import { ThemeProvider } from './contexts/ThemeContext';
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
    const resetTenantState = () => {
      setPerumahanTargetedBanners([]);
      setUserTargetedBanners([]);
      setPengumumanList([]);
      setLaporanList([]);
      setWargaList([]);
      setPiiMap({});
      setInviteList([]);
      setKasList([]);
      setSuratList([]);
      setOnceOffBills([]);
      setIuranList([]);
      setTagihanList([]);
      setAdminLogs([]);
      setSosAlerts([]);
    };

    if (!user || !perumahanId || !role || role === 'super_admin' || perumahanId === 'global_admin') {
      resetTenantState();
      return;
    }

    resetTenantState();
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
      // Strictly scoped by perumahan_id (and owner no_kk or uid_warga for role === 'warga')
      if (isWarga) {
        if (userDirNoKk) {
          unsubs.push(
            onSnapshot(
              query(
                collection(db, 'tagihan_iuran'),
                where('perumahan_id', '==', perumahanId),
                where('no_kk', '==', userDirNoKk),
                limit(100)
              ),
              (snap) => {
                const docs = snap.docs
                  .map((d) => ({ id: d.id, ...(d.data() as Omit<TagihanIuran, 'id'>) }))
                  .filter((t) => {
                    if (t.perumahan_id !== perumahanId) return false;
                    const tNoKk = (t.no_kk || t.no_rumah || '').trim();
                    return (
                      t.warga_id === user.uid ||
                      t.uid_warga === user.uid ||
                      tNoKk === userDirNoKk ||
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
        } else if (currentWarga) {
          unsubs.push(
            onSnapshot(
              query(
                collection(db, 'tagihan_iuran'),
                where('perumahan_id', '==', perumahanId),
                where('uid_warga', '==', user.uid),
                limit(100)
              ),
              (snap) => {
                const docs = snap.docs
                  .map((d) => ({ id: d.id, ...(d.data() as Omit<TagihanIuran, 'id'>) }))
                  .filter(
                    (t) =>
                      t.perumahan_id === perumahanId &&
                      (t.warga_id === user.uid || t.uid_warga === user.uid)
                  )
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
        } else {
          setTagihanList([]);
        }
      } else {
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
                .filter((t) => t.perumahan_id === perumahanId)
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
      }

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

      const suratQuery = isPimpinan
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

  // Live real-time notification counts & items strictly isolated to this perumahanId and role
  const dashboardNotifications = useMemo<{
    center?: DashboardNotificationCenterConfig;
    activeSosCount: number;
    pendingIuranCount: number;
    pendingSuratCount: number;
    newLaporanCount: number;
  }>(() => {
    if (!role || !perumahanId || role === 'super_admin' || perumahanId === 'global_admin') {
      return {
        center: undefined,
        activeSosCount: 0,
        pendingIuranCount: 0,
        pendingSuratCount: 0,
        newLaporanCount: 0,
      };
    }

    const isSecurity = role === 'security' || role === 'satpam';
    const isPengurus =
      role === 'ketua_rt' ||
      role === 'sekretaris' ||
      role === 'bendahara' ||
      role === 'pengurus';

    if (!isPengurus && !isSecurity) {
      return {
        center: undefined,
        activeSosCount: 0,
        pendingIuranCount: 0,
        pendingSuratCount: 0,
        newLaporanCount: 0,
      };
    }

    const items: DashboardNotificationItem[] = [];

    // 1. Tombol Darurat SOS Aktif (Pengurus & Security)
    const activeSos = sosAlerts.filter((s) => s.status === 'aktif');
    for (const s of activeSos) {
      const ts = s.created_at?.toMillis?.() ?? 0;
      items.push({
        id: `sos_${s.id}`,
        category: 'darurat',
        urgent: true,
        title: `Sinyal Darurat: ${s.jenis_darurat}`,
        description: `${s.pengirim_nama} (Rumah ${s.no_rumah})${s.catatan ? ` — ${s.catatan}` : ''}`,
        meta: `Rumah ${s.no_rumah}`,
        timeLabel: s.created_at ? formatDateTimeId(s.created_at) : 'Baru saja',
        timestampMs: ts,
        actionLabel: 'Tangani Sekarang',
        onClick: () => {
          setActiveTab('beranda');
          window.scrollTo({ top: 0, behavior: 'smooth' });
        },
      });
    }

    // 2. Bukti Bayar Iuran Menunggu Verifikasi (Pengurus ONLY — grouped per batch_id)
    let pendingIuranCount = 0;
    if (isPengurus) {
      const pendingPayments = iuranList.filter(
        (p) =>
          p.status === 'menunggu_verifikasi' &&
          (!p.perumahan_id || p.perumahan_id === perumahanId)
      );
      const grouped = new Map<string, PembayaranIuran[]>();
      for (const p of pendingPayments) {
        const key =
          p.batch_id ||
          (p.bukti_url ? `proof_${p.uid_warga || p.no_rumah}_${p.bukti_url.slice(-32)}` : p.id);
        const arr = grouped.get(key) || [];
        arr.push(p);
        grouped.set(key, arr);
      }

      pendingIuranCount = grouped.size;
      grouped.forEach((group, key) => {
        const sorted = [...group].sort((a, b) =>
          a.periode_tahun !== b.periode_tahun
            ? a.periode_tahun - b.periode_tahun
            : a.periode_bulan - b.periode_bulan
        );
        const first = sorted[0];
        const totalNominal = sorted.reduce(
          (sum, item) => sum + Number(item.total_nominal ?? item.nominal ?? 0),
          0
        );
        const periodLabel =
          sorted.length === 1
            ? `${NAMA_BULAN_ID[(first.periode_bulan || 1) - 1] || ''} ${first.periode_tahun}`
            : `${sorted.length} bulan (${sorted
                .map((x) => `${(NAMA_BULAN_ID[(x.periode_bulan || 1) - 1] || '').slice(0, 3)} ${x.periode_tahun}`)
                .join(', ')})`;
        const ts = first.created_at?.toMillis?.() ?? first.updated_at?.toMillis?.() ?? 0;

        items.push({
          id: `iuran_${key}`,
          category: 'iuran',
          title: `Bukti Bayar Iuran — ${first.nama_warga}`,
          description: `Menunggu verifikasi pembayaran ${
            first.tipe === 'sekali_bayar' ? 'tagihan sekali bayar' : `iuran rutin ${periodLabel}`
          }.`,
          meta: `Rumah ${first.no_rumah} · ${formatRupiah(totalNominal)}`,
          timeLabel: first.created_at ? formatDateTimeId(first.created_at) : undefined,
          timestampMs: ts,
          actionLabel: 'Verifikasi',
          onClick: () => setActiveTab('iuran'),
        });
      });
    }

    // 3. Pengajuan Surat Warga Menunggu Persetujuan (Pengurus ONLY)
    let pendingSuratCount = 0;
    if (isPengurus) {
      const pendingSurat = suratList.filter((s) => s.status === 'menunggu');
      pendingSuratCount = pendingSurat.length;
      for (const s of pendingSurat) {
        const ts = s.created_at?.toMillis?.() ?? 0;
        items.push({
          id: `surat_${s.id}`,
          category: 'surat',
          title: `Pengajuan ${s.jenis_surat}`,
          description: `${s.pemohon_nama}${s.no_rumah ? ` (Rumah ${s.no_rumah})` : ''} — Keperluan: ${s.keperluan}`,
          meta: s.no_rumah ? `Rumah ${s.no_rumah}` : s.pemohon_nama,
          timeLabel: s.created_at ? formatDateTimeId(s.created_at) : undefined,
          timestampMs: ts,
          actionLabel: 'Proses Surat',
          onClick: () => setActiveTab('surat'),
        });
      }
    }

    // 4. Laporan & Pengaduan Warga Baru (Pengurus & Security)
    const newLaporan = laporanList.filter((l) => l.status === 'baru');
    for (const l of newLaporan) {
      const ts = l.created_at?.toMillis?.() ?? 0;
      items.push({
        id: `laporan_${l.id}`,
        category: 'laporan',
        title: `[${l.kategori}] ${l.judul}`,
        description: `${l.pelapor_nama}${l.no_rumah ? ` (Rumah ${l.no_rumah})` : ''} — ${l.deskripsi}`,
        meta: l.no_rumah ? `Rumah ${l.no_rumah}` : l.pelapor_nama,
        timeLabel: l.created_at ? formatDateTimeId(l.created_at) : undefined,
        timestampMs: ts,
        actionLabel: 'Tanggapi',
        onClick: () => {
          setActiveTab('beranda');
          window.setTimeout(() => {
            document
              .getElementById('daftar-laporan-warga')
              ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }, 120);
        },
      });
    }

    // Sort: Urgent SOS first, then newest timestamp first
    items.sort((a, b) => {
      if (Boolean(a.urgent) !== Boolean(b.urgent)) return a.urgent ? -1 : 1;
      return b.timestampMs - a.timestampMs;
    });

    const allowedCategories: DashboardNotificationCategory[] = isPengurus
      ? ['darurat', 'iuran', 'surat', 'laporan']
      : ['darurat', 'laporan'];

    return {
      center: {
        items,
        allowedCategories,
        emptyMessage: isPengurus
          ? 'Tidak ada sinyal darurat, bukti iuran, pengajuan surat, atau laporan baru.'
          : 'Tidak ada sinyal darurat SOS atau laporan keamanan baru.',
      },
      activeSosCount: activeSos.length,
      pendingIuranCount,
      pendingSuratCount,
      newLaporanCount: newLaporan.length,
    };
  }, [role, perumahanId, sosAlerts, iuranList, suratList, laporanList]);

  const navGroups = useMemo<DashboardNavGroup[]>(() => {
    if (!role) return [];
    const isSecurity = role === 'security' || role === 'satpam';
    const isPengurus =
      role === 'ketua_rt' ||
      role === 'sekretaris' ||
      role === 'bendahara' ||
      role === 'pengurus';

    const berandaBadgeCount =
      isPengurus || isSecurity
        ? dashboardNotifications.activeSosCount + dashboardNotifications.newLaporanCount
        : 0;
    const berandaBadgeTone: 'amber' | 'rose' =
      dashboardNotifications.activeSosCount > 0 ? 'rose' : 'amber';

    const primaryItems: DashboardNavItem[] = [
      {
        id: 'beranda',
        label: 'Beranda & Lapor',
        icon: Home,
        badgeCount: berandaBadgeCount > 0 ? berandaBadgeCount : undefined,
        badgeTone: berandaBadgeCount > 0 ? berandaBadgeTone : undefined,
      },
    ];
    if (isPengurus || isSecurity) {
      primaryItems.push({
        id: 'warga',
        label: isSecurity ? 'Direktori Rumah' : 'Data Warga',
        icon: Users,
      });
    }
    if (!isSecurity) {
      primaryItems.push(
        {
          id: 'iuran',
          label: 'Iuran',
          icon: Receipt,
          badgeCount:
            isPengurus && dashboardNotifications.pendingIuranCount > 0
              ? dashboardNotifications.pendingIuranCount
              : undefined,
          badgeTone:
            isPengurus && dashboardNotifications.pendingIuranCount > 0 ? 'amber' : undefined,
        },
        { id: 'kas', label: 'Keuangan Kas', icon: Wallet }
      );
    }

    const serviceItems: DashboardNavItem[] = [];
    if (isPengurus) {
      serviceItems.push({ id: 'cms', label: 'Info & Pengumuman', icon: Newspaper });
    }
    if (!isSecurity) {
      serviceItems.push({
        id: 'surat',
        label: 'Surat-Menyurat',
        icon: FileText,
        badgeCount:
          isPengurus && dashboardNotifications.pendingSuratCount > 0
            ? dashboardNotifications.pendingSuratCount
            : undefined,
        badgeTone:
          isPengurus && dashboardNotifications.pendingSuratCount > 0 ? 'amber' : undefined,
      });
    }
    serviceItems.push({ id: 'cctv', label: 'CCTV', icon: Camera });

    const adminItems: DashboardNavItem[] = [];
    if (isPengurus) {
      adminItems.push(
        { id: 'pengaturan', label: 'Pengaturan', icon: Settings },
        { id: 'log_aktivitas', label: 'Log Aktivitas Admin', icon: History }
      );
      if (!isPlayStoreCompanion) {
        adminItems.push({ id: 'langganan', label: 'Langganan', icon: CreditCard });
      }
    }

    const supportItems: DashboardNavItem[] = [
      { id: 'faq', label: 'Bantuan FAQ', icon: HelpCircle },
      { id: 'hapus_akun', label: 'Hapus Akun', icon: UserX },
    ];

    const groups: DashboardNavGroup[] = [
      { id: 'utama', items: primaryItems },
      { id: 'layanan', title: 'Layanan & Lingkungan', items: serviceItems },
    ];
    if (adminItems.length > 0) {
      groups.push({ id: 'pengelolaan', title: 'Pengelolaan', items: adminItems });
    }
    groups.push({ id: 'bantuan', title: 'Bantuan & Akun', items: supportItems });
    return groups;
  }, [role, isPlayStoreCompanion, dashboardNotifications]);

  // Enforce activeTab strictly matches the user's current role navigation permissions
  useEffect(() => {
    if (navGroups.length === 0) return;
    const allowedTabIds = new Set(navGroups.flatMap((g) => g.items.map((item) => item.id)));
    if (!allowedTabIds.has(activeTab)) {
      setActiveTab('beranda');
    }
  }, [navGroups, activeTab]);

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

  if (currentPath === '/presentasi') {
    return (
      <Suspense fallback={renderLazyFallback}>
        <PresentationPage onNavigate={navigateTo} />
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

  const workspaceMeta = `${perumahan.rt_rw}${currentWarga?.no_rumah ? ` · Rumah ${currentWarga.no_rumah}` : ''}`;

  const topNotices = (
    <>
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
        <div className="bg-amber-50 dark:bg-amber-950/60 border-b border-amber-200 dark:border-amber-800 px-4 sm:px-6 py-2.5 text-xs text-amber-950 dark:text-amber-100 no-print">
          Peringatan: Tidak dapat terhubung ke Cloud Firestore. Periksa koneksi internet atau konfigurasi Firebase Anda.
        </div>
      )}

      {autoRecoveredBanner && (
        <div className="bg-emerald-50 dark:bg-emerald-950/60 border-b border-emerald-200 dark:border-emerald-800 px-4 sm:px-6 py-2.5 flex items-center justify-between gap-3 text-xs sm:text-sm text-emerald-950 dark:text-emerald-100 no-print">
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
    </>
  );

  return (
    <>
      <DashboardShell
        workspaceName={perumahan.nama_perumahan}
        workspaceMeta={workspaceMeta}
        userName={currentWarga?.nama || user.email || 'Pengguna'}
        userRoleLabel={roleDisplayName}
        userSubLabel={currentWarga?.no_rumah ? `Rumah ${currentWarga.no_rumah}` : perumahan.rt_rw}
        navGroups={navGroups}
        activeTabId={activeTab}
        onSelectTab={(id) => setActiveTab(id as TenantTabId)}
        onSignOut={() => void signOutUser()}
        onOpenBugReport={() => setShowBugModal(true)}
        onOpenChangePin={canChangePin ? () => setShowChangePinModal(true) : undefined}
        notificationCenter={dashboardNotifications.center}
        topNotices={topNotices}
        pageSubtitle={`${perumahan.nama_perumahan} · ${workspaceMeta}`}
      >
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
              userEmail={user.email || undefined}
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
      </DashboardShell>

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
    </>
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
