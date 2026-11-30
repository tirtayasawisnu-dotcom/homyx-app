/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { collection, limit, onSnapshot, orderBy, query, where } from 'firebase/firestore';
import {
  Bug,
  Camera,
  CreditCard,
  FileText,
  HelpCircle,
  History,
  Home,
  LogOut,
  Newspaper,
  Receipt,
  Settings,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { Banners } from './components/Banners';
import { ErrorBoundary } from './components/ErrorBoundary';
import { FormLaporanBug } from './components/FormLaporanBug';
import { LandingPage } from './components/LandingPage';
import { LegalPages } from './components/LegalPages';
import { SosFloatingButton } from './components/SosFloatingButton';
import { SuperAdminPanel } from './components/SuperAdminPanel';
import { TabBeranda } from './components/TabBeranda';
import { TabCctv } from './components/TabCctv';
import { TabFaq } from './components/TabFaq';
import { TabIuran } from './components/TabIuran';
import { TabKas } from './components/TabKas';
import { TabKelolaCms } from './components/TabKelolaCms';
import { TabLangganan } from './components/TabLangganan';
import { TabLogAktivitas } from './components/TabLogAktivitas';
import { TabPengaturan } from './components/TabPengaturan';
import { TabSurat } from './components/TabSurat';
import { TabWarga } from './components/TabWarga';
import { FirebaseProvider, useFirebase } from './contexts/FirebaseContext';
import { db } from './firebase';
import { handleFirestoreError, OperationType } from './lib/firestoreErrors';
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
  | 'faq';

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
    currentWarga,
    currentPii,
    billingConfig,
    signOutUser,
  } = useFirebase();

  const [currentPath, setCurrentPath] = useState<string>(() =>
    normalizeRoutePath(window.location.pathname)
  );
  const [activeTab, setActiveTab] = useState<TenantTabId>('beranda');
  const [showBugModal, setShowBugModal] = useState(false);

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
  const currentUserNoKk = (currentPii?.no_kk || currentWarga?.no_kk || currentWarga?.no_rumah || '').trim();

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

    // 1. Platform announcements (active only)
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

    // 4. Warga Directory (Non-PII) - Strictly filtered by perumahan_id (and no_kk for role === 'warga')
    if (isWarga) {
      if (currentUserNoKk) {
        unsubs.push(
          onSnapshot(
            query(
              collection(db, 'perumahan', perumahanId, 'users'),
              where('perumahan_id', '==', perumahanId),
              where('no_kk', '==', currentUserNoKk),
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

      // Pembayaran Iuran: Strictly filter by perumahan_id (and no_kk for role === 'warga')
      if (isWarga) {
        if (currentUserNoKk) {
          unsubs.push(
            onSnapshot(
              query(
                collection(db, 'perumahan', perumahanId, 'pembayaran_iuran'),
                where('perumahan_id', '==', perumahanId),
                where('no_kk', '==', currentUserNoKk),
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
                    return item.perumahan_id === perumahanId && itemNoKk === currentUserNoKk;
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

      let tenantLogDocs: LogAktivitasAdmin[] = [];
      let globalCmsLogDocs: LogAktivitasAdmin[] = [];
      const mergeAuditLogs = () => {
        const merged = [...tenantLogDocs, ...globalCmsLogDocs].sort((a, b) => {
          const ta = a.created_at?.toMillis() ?? 0;
          const tb = b.created_at?.toMillis() ?? 0;
          return tb - ta;
        });
        // Deduplicate by actor_uid + jenis_aktivitas + target_info + timestamp second
        const seen = new Set<string>();
        const unique: LogAktivitasAdmin[] = [];
        for (const item of merged) {
          const sec = item.created_at ? Math.floor(item.created_at.toMillis() / 2000) : 0;
          const key = `${item.actor_uid}|${item.jenis_aktivitas}|${item.target_info || ''}|${sec}`;
          if (!seen.has(key)) {
            seen.add(key);
            unique.push(item);
          }
        }
        setAdminLogs(unique);
      };

      unsubs.push(
        onSnapshot(
          query(
            collection(db, 'perumahan', perumahanId, 'log_aktivitas_admin'),
            orderBy('created_at', 'desc'),
            limit(100)
          ),
          (snap) => {
            tenantLogDocs = snap.docs.map((d) => ({
              id: d.id,
              ...(d.data() as Omit<LogAktivitasAdmin, 'id'>),
            }));
            mergeAuditLogs();
          },
          (err) =>
            handleFirestoreError(err, OperationType.LIST, `perumahan/${perumahanId}/log_aktivitas_admin`)
        )
      );

      unsubs.push(
        onSnapshot(
          query(
            collection(db, 'log_aktivitas_admin'),
            orderBy('created_at', 'desc'),
            limit(100)
          ),
          (snap) => {
            globalCmsLogDocs = snap.docs
              .map((d) => ({
                id: `global_${d.id}`,
                ...(d.data() as Omit<LogAktivitasAdmin, 'id'>),
              }))
              .filter(
                (item) =>
                  item.perumahan_id === perumahanId ||
                  item.perumahan_id === 'global_admin' ||
                  item.kategori === 'Kelola Konten (CMS)'
              );
            mergeAuditLogs();
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'log_aktivitas_admin')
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
  }, [user, perumahanId, role, currentUserNoKk, currentWarga]);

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
        { id: 'log_aktivitas', label: 'Log Aktivitas Admin', icon: History },
        { id: 'langganan', label: 'Langganan', icon: CreditCard }
      );
    }

    items.push({ id: 'faq', label: 'Bantuan FAQ', icon: HelpCircle });
    return items;
  }, [role]);

  if (currentPath === '/privacy-policy') {
    return (
      <LegalPages
        page="privacy"
        billingConfig={billingConfig}
        onNavigate={navigateTo}
      />
    );
  }

  if (currentPath === '/terms-of-service') {
    return (
      <LegalPages
        page="terms"
        billingConfig={billingConfig}
        onNavigate={navigateTo}
      />
    );
  }

  if (!isAuthReady || isSyncingProfile) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="w-full max-w-md space-y-4">
          <div className="h-8 w-40 bg-slate-200 rounded-lg animate-pulse mx-auto" />
          <div className="h-32 bg-white border border-slate-200 rounded-xl animate-pulse" />
        </div>
      </div>
    );
  }

  if (!user || !mapping || unregisteredUser) {
    return <LandingPage onNavigate={navigateTo} />;
  }

  if (mapping.role === 'super_admin') {
    return <SuperAdminPanel />;
  }

  if (!perumahan) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="text-sm text-slate-600">Memuat data lingkungan perumahan...</div>
      </div>
    );
  }

  const importantPengumuman = pengumumanList.filter((p) => p.penting);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col pb-20">
      {/* Top Bar */}
      <header className="sticky top-0 z-20 bg-white border-b border-slate-200 px-4 sm:px-6 h-16 flex items-center justify-between gap-6 no-print">
        <span className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
          Homyx
        </span>

        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          <button
            type="button"
            onClick={() => setShowBugModal(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Bug className="w-3.5 h-3.5" />
            <span>Lapor Bug</span>
          </button>
          <button
            type="button"
            onClick={() => void signOutUser()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Keluar</span>
          </button>
        </div>
      </header>

      {/* 3 Separate Role-Aware Banners */}
      <Banners
        perumahan={perumahan}
        role={mapping.role}
        currentWarga={currentWarga}
        importantPengumuman={importantPengumuman}
        platformAnnouncements={platformAnnouncements}
        onGoToLangganan={() => setActiveTab('langganan')}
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
        <div className="bg-amber-50 border-b border-amber-200 px-4 sm:px-6 py-2.5 text-xs text-amber-900 no-print">
          Peringatan: Tidak dapat terhubung ke Cloud Firestore. Periksa koneksi internet atau konfigurasi Firebase Anda.
        </div>
      )}

      {autoRecoveredBanner && (
        <div className="bg-emerald-50 border-b border-emerald-200 px-4 sm:px-6 py-2.5 flex items-center justify-between gap-4 text-xs sm:text-sm text-emerald-950 no-print">
          <span>
            Profil Anda yang sempat terhapus telah dipulihkan otomatis beserta seluruh riwayat iuran, laporan, dan surat Anda.
          </span>
          <button type="button" onClick={dismissAutoRecovered} className="p-1 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Navigation Tabs (Mobile-first horizontal scroll + clean desktop bar) */}
      <nav
        aria-label="Navigasi Portal"
        className="bg-white border-b border-slate-200 px-4 sm:px-6 overflow-x-auto no-print"
      >
        <div className="max-w-7xl mx-auto flex items-center gap-1 py-2">
          {navTabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs sm:text-sm font-medium rounded-lg whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  active
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6">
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
      </main>

      {/* Bug Report Modal */}
      {showBugModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto no-print"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-xl bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4 my-8 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div className="flex items-center gap-2">
                <Bug className="w-5 h-5 text-rose-600" />
                <h3 className="text-base font-semibold text-slate-900">
                  Laporkan Bug / Masalah UI & Data
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowBugModal(false)}
                className="p-1.5 text-slate-400 hover:text-slate-900 rounded-lg cursor-pointer"
                aria-label="Tutup"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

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
          </div>
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <FirebaseProvider>
        <TenantPortal />
      </FirebaseProvider>
    </ErrorBoundary>
  );
}
