import { useEffect, useState, type FormEvent } from 'react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  AlertTriangle,
  Bug,
  Building2,
  Check,
  Copy,
  CreditCard,
  Eye,
  HelpCircle,
  History,
  Loader2,
  Megaphone,
  MessageCircle,
  Newspaper,
  Plus,
  Receipt,
  RefreshCw,
  Save,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Trash2,
  Users,
  UserX,
  X,
} from 'lucide-react';
import { BUILTIN_FAQS, normalizeWaPhone628 } from '../data/faqSeedData';
import { db } from '../firebase';
import { useFirebase } from '../contexts/FirebaseContext';
import { handleFirestoreError, OperationType } from '../lib/firestoreErrors';
import {
  createPlatformAnnouncement,
  updatePlatformBillingConfig,
} from '../services/billingService';
import { registerPerumahanBySuperAdmin } from '../services/authService';
import {
  purgeResidentAccountBySuperAdmin,
  updateAccountDeletionStatus,
} from '../services/accountDeletionService';
import {
  SANDBOX_PERUMAHAN_ID,
  SANDBOX_WARGA_INVITE_ID,
  SANDBOX_WARGA_PHONE_DISPLAY,
  SANDBOX_WARGA_PIN,
  seedOrResetPlayStoreSandbox,
} from '../services/sandboxDemoService';
import { DashboardShell, type DashboardNavGroup } from './DashboardShell';
import type {
  FaqPanduan,
  InvitedWarga,
  LaporanBug,
  LogAktivitasAdmin,
  PembayaranLangganan,
  PermohonanHapusAkun,
  Perumahan,
  PlatformAnnouncement,
  PlatformBillingConfig,
  SecurityAccountControl,
  SecurityAlert,
  SecurityLoginEvent,
  StatusPermohonanHapusAkun,
  TargetedBanner,
  UsageTelemetrySnapshot,
  WargaDirectoryUser,
} from '../types/guyub';
import { uploadToCloudinary } from '../utils/cloudinaryUploader';
import {
  formatDateId,
  formatDateTimeId,
  formatRupiah,
} from '../utils/imageCompressor';
import {
  buildUnifiedUsersForPerumahan,
  SuperAdminPerumahanDetailModal,
} from './SuperAdminPerumahanDetailModal';
import { evaluateSecurityAlerts } from '../services/securityAlertService';
import { TabKelolaCms } from './TabKelolaCms';
import { TabLogAktivitas } from './TabLogAktivitas';
import { TabSuperAdminCmsIuran } from './TabSuperAdminCmsIuran';
import { TabSuperAdminPrivasiPdp } from './TabSuperAdminPrivasiPdp';
import {
  TabSuperAdminSecurityAlerts,
  type EscalatedIncidentPayload,
} from './TabSuperAdminSecurityAlerts';

export function SuperAdminPanel() {
  const { user, billingConfig, signOutUser } = useFirebase();
  const [activeTab, setActiveTab] = useState<
    | 'cms'
    | 'cms_iuran'
    | 'tenants'
    | 'riwayat_langganan'
    | 'tarif'
    | 'broadcast'
    | 'security_alerts'
    | 'privasi_pdp'
    | 'faq'
    | 'bug'
    | 'hapus_akun'
    | 'log_aktivitas'
  >('cms_iuran');
  const [perumahanList, setPerumahanList] = useState<Perumahan[]>([]);
  const [dirUsersByPerumahan, setDirUsersByPerumahan] = useState<
    Record<string, WargaDirectoryUser[]>
  >({});
  const [invitedList, setInvitedList] = useState<InvitedWarga[]>([]);
  const [selectedPerumahanId, setSelectedPerumahanId] = useState<string | null>(null);
  const [trxList, setTrxList] = useState<PembayaranLangganan[]>([]);
  const [announcements, setAnnouncements] = useState<PlatformAnnouncement[]>([]);
  const [targetedBanners, setTargetedBanners] = useState<TargetedBanner[]>([]);
  const [faqs, setFaqs] = useState<FaqPanduan[]>([]);
  const [bugList, setBugList] = useState<LaporanBug[]>([]);
  const [deletionRequests, setDeletionRequests] = useState<PermohonanHapusAkun[]>([]);
  const [deletionNotes, setDeletionNotes] = useState<Record<string, string>>({});
  const [purgeReqTarget, setPurgeReqTarget] = useState<PermohonanHapusAkun | null>(null);
  const [purgeConfirmText, setPurgeConfirmText] = useState('');
  const [purgeDeleteLogToo, setPurgeDeleteLogToo] = useState(false);
  const [isPurgingReq, setIsPurgingReq] = useState(false);
  const [purgeReqError, setPurgeReqError] = useState<string | null>(null);
  const [adminLogs, setAdminLogs] = useState<LogAktivitasAdmin[]>([]);
  const [loginEvents, setLoginEvents] = useState<SecurityLoginEvent[]>([]);
  const [storedSecurityAlerts, setStoredSecurityAlerts] = useState<SecurityAlert[]>([]);
  const [accountControls, setAccountControls] = useState<SecurityAccountControl[]>([]);
  const [usageSnapshots, setUsageSnapshots] = useState<UsageTelemetrySnapshot[]>([]);
  const [escalatedIncident, setEscalatedIncident] = useState<EscalatedIncidentPayload | null>(null);
  const [bugNotes, setBugNotes] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [copiedAppAccess, setCopiedAppAccess] = useState(false);

  const handleOpenPurgeRequestModal = (req: PermohonanHapusAkun) => {
    setPurgeReqTarget(req);
    setPurgeConfirmText('');
    setPurgeDeleteLogToo(false);
    setPurgeReqError(null);
  };

  const handleConfirmPurgeRequest = async (e: FormEvent) => {
    e.preventDefault();
    if (!purgeReqTarget || isPurgingReq) return;
    if (purgeConfirmText.trim().toUpperCase() !== 'HAPUS TOTAL') {
      setPurgeReqError('Ketik kata konfirmasi "HAPUS TOTAL" dengan tepat untuk melanjutkan.');
      return;
    }
    setIsPurgingReq(true);
    setPurgeReqError(null);
    setFeedback(null);
    try {
      const result = await purgeResidentAccountBySuperAdmin({
        perumahanId: purgeReqTarget.perumahan_id,
        namaPerumahan: purgeReqTarget.nama_perumahan,
        targetUid: purgeReqTarget.pemohon_uid,
        targetNama: purgeReqTarget.pemohon_nama,
        targetNoRumah: purgeReqTarget.no_rumah,
        targetEmail: purgeReqTarget.pemohon_email,
        targetNoHp: purgeReqTarget.pemohon_no_hp,
        targetRole: purgeReqTarget.role,
        requestId: purgeReqTarget.id,
        deleteRequestLog: purgeDeleteLogToo,
        catatanAdmin: deletionNotes[purgeReqTarget.id] ?? purgeReqTarget.catatan_admin,
        adminActor: {
          uid: user?.uid || 'super_admin',
          nama: user?.displayName || user?.email || 'Super Admin',
          email: user?.email || undefined,
          role: 'super_admin',
        },
      });
      setFeedback(
        `Akun dan seluruh data "${purgeReqTarget.pemohon_nama}" berhasil dihapus total dari perumahan & sistem (${result.deletedDocsCount} dokumen dibersihkan${
          purgeDeleteLogToo ? ', termasuk tiket permohonan' : ', status permohonan ditandai Selesai'
        }).`
      );
      setPurgeReqTarget(null);
    } catch (err) {
      setPurgeReqError(
        err instanceof Error ? err.message : 'Gagal menghapus total akun & data warga.'
      );
    } finally {
      setIsPurgingReq(false);
    }
  };

  // Billing Config form
  const [cfg, setCfg] = useState<PlatformBillingConfig>(billingConfig);
  useEffect(() => {
    setCfg(billingConfig);
  }, [billingConfig]);

  // Broadcast form
  const [bcJudul, setBcJudul] = useState('');
  const [bcIsi, setBcIsi] = useState('');
  const [bcTipe, setBcTipe] = useState<PlatformAnnouncement['tipe']>('pembaruan_fitur');

  // FAQ form & filter
  const [faqRole, setFaqRole] = useState<FaqPanduan['target_role']>('warga');
  const [faqKat, setFaqKat] = useState('Umum');
  const [faqTanya, setFaqTanya] = useState('');
  const [faqJawab, setFaqJawab] = useState('');
  const [faqFilterRole, setFaqFilterRole] = useState<'all' | FaqPanduan['target_role']>('all');

  // New Perumahan Modal (Super Admin assisted onboarding)
  const [showNewPerumahanModal, setShowNewPerumahanModal] = useState(false);
  const [newPerumError, setNewPerumError] = useState<string | null>(null);
  const [newPerumNama, setNewPerumNama] = useState('');
  const [newPerumRtRw, setNewPerumRtRw] = useState('');
  const [newPerumKel, setNewPerumKel] = useState('');
  const [newPerumKec, setNewPerumKec] = useState('');
  const [newPerumKota, setNewPerumKota] = useState('');
  const [newKetuaNama, setNewKetuaNama] = useState('');
  const [newKetuaRumah, setNewKetuaRumah] = useState('');
  const [newKetuaNoKk, setNewKetuaNoKk] = useState('');
  const [newKetuaHp, setNewKetuaHp] = useState('');
  const [newKetuaEmail, setNewKetuaEmail] = useState('');
  const [newKetuaPin, setNewKetuaPin] = useState('123456');
  const [newPerumPaket, setNewPerumPaket] = useState<'trial' | 'bulanan' | 'tahunan'>('trial');
  const [newPerumDurasi, setNewPerumDurasi] = useState<number>(billingConfig.durasi_trial_hari || 30);

  useEffect(() => {
    const u1 = onSnapshot(query(collection(db, 'perumahan'), limit(50)), (snap) => {
      setPerumahanList(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Perumahan, 'id'>) })));
    });
    const u2 = onSnapshot(
      query(collection(db, 'pembayaran_langganan'), orderBy('created_at', 'desc'), limit(50)),
      (snap) => {
        setTrxList(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PembayaranLangganan, 'id'>) }))
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'pembayaran_langganan')
    );
    const u3 = onSnapshot(
      query(collection(db, 'platform_announcements'), orderBy('created_at', 'desc'), limit(30)),
      (snap) => {
        setAnnouncements(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PlatformAnnouncement, 'id'>) }))
        );
      }
    );
    const u4 = onSnapshot(
      query(collection(db, 'faq_panduan'), orderBy('urutan', 'asc'), limit(100)),
      (snap) => {
        setFaqs(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<FaqPanduan, 'id'>) })));
      }
    );
    const u5 = onSnapshot(
      query(collection(db, 'laporan_bug'), orderBy('created_at', 'desc'), limit(100)),
      (snap) => {
        setBugList(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<LaporanBug, 'id'>) })));
      }
    );
    const u6 = onSnapshot(
      query(collection(db, 'log_aktivitas_admin'), orderBy('created_at', 'desc'), limit(100)),
      (snap) => {
        setAdminLogs(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<LogAktivitasAdmin, 'id'>) }))
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'log_aktivitas_admin')
    );
    const u7 = onSnapshot(
      collection(db, 'invited_warga'),
      (snap) => {
        setInvitedList(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<InvitedWarga, 'id'>) }))
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'invited_warga')
    );
    const u8 = onSnapshot(
      query(collection(db, 'permohonan_hapus_akun'), orderBy('created_at', 'desc'), limit(100)),
      (snap) => {
        setDeletionRequests(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PermohonanHapusAkun, 'id'>) }))
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'permohonan_hapus_akun')
    );
    const u9 = onSnapshot(
      query(collection(db, 'security_login_events'), orderBy('created_at', 'desc'), limit(120)),
      (snap) => {
        setLoginEvents(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SecurityLoginEvent, 'id'>) }))
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'security_login_events')
    );
    const u10 = onSnapshot(
      query(collection(db, 'security_alerts'), orderBy('updated_at', 'desc'), limit(150)),
      (snap) => {
        setStoredSecurityAlerts(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SecurityAlert, 'id'>) }))
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'security_alerts')
    );
    const u11 = onSnapshot(
      query(collection(db, 'targeted_banners'), orderBy('created_at', 'desc'), limit(50)),
      (snap) => {
        setTargetedBanners(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<TargetedBanner, 'id'>) }))
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'targeted_banners')
    );
    const u12 = onSnapshot(
      collection(db, 'security_account_controls'),
      (snap) => {
        setAccountControls(
          snap.docs.map((d) => {
            const data = d.data() as SecurityAccountControl;
            return {
              ...data,
              uid: data.uid || d.id,
            };
          })
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'security_account_controls')
    );
    const u13 = onSnapshot(
      query(collection(db, 'usage_telemetry_snapshots'), orderBy('created_at', 'desc'), limit(30)),
      (snap) => {
        setUsageSnapshots(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<UsageTelemetrySnapshot, 'id'>),
          }))
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'usage_telemetry_snapshots')
    );
    return () => {
      u1();
      u2();
      u3();
      u4();
      u5();
      u6();
      u7();
      u8();
      u9();
      u10();
      u11();
      u12();
      u13();
    };
  }, []);

  // Subscribe to perumahan/{id}/users for each housing complex to display real-time active Pengurus & Warga counts
  useEffect(() => {
    if (perumahanList.length === 0) return;
    const unsubs = perumahanList.map((p) =>
      onSnapshot(
        collection(db, 'perumahan', p.id, 'users'),
        (snap) => {
          const users = snap.docs.map((d) => d.data() as WargaDirectoryUser);
          setDirUsersByPerumahan((prev) => ({ ...prev, [p.id]: users }));
        },
        (err) => handleFirestoreError(err, OperationType.LIST, `perumahan/${p.id}/users`)
      )
    );
    return () => {
      unsubs.forEach((unsub) => unsub());
    };
  }, [perumahanList]);

  const handleSaveTarif = async (e: FormEvent) => {
    e.preventDefault();
    setIsBusy(true);
    setFeedback(null);
    try {
      const normalizedWa = normalizeWaPhone628(cfg.whatsapp_admin_pusat);
      const normalizedEmail = (cfg.email_admin_pusat || '').trim() || 'halo@homyx.id';
      await updatePlatformBillingConfig({
        ...cfg,
        harga_per_kk_bulanan: Number(cfg.harga_per_kk_bulanan),
        harga_per_kk_tahunan: Number(cfg.harga_per_kk_tahunan),
        durasi_trial_hari: Number(cfg.durasi_trial_hari),
        whatsapp_admin_pusat: normalizedWa,
        email_admin_pusat: normalizedEmail,
      });
      setCfg((prev) => ({
        ...prev,
        whatsapp_admin_pusat: normalizedWa,
        email_admin_pusat: normalizedEmail,
      }));
      setFeedback('Tarif, QRIS Perumahan & Kontak Admin Pusat berhasil diperbarui.');
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Gagal menyimpan konfigurasi tarif.');
    } finally {
      setIsBusy(false);
    }
  };

  const handleSaveWaAdminSupport = async (e: FormEvent) => {
    e.preventDefault();
    setIsBusy(true);
    setFeedback(null);
    try {
      const normalizedWa = normalizeWaPhone628(cfg.whatsapp_admin_pusat);
      const normalizedEmail = (cfg.email_admin_pusat || '').trim() || 'halo@homyx.id';
      const nextCfg: PlatformBillingConfig = {
        ...cfg,
        harga_per_kk_bulanan: Number(cfg.harga_per_kk_bulanan),
        harga_per_kk_tahunan: Number(cfg.harga_per_kk_tahunan),
        durasi_trial_hari: Number(cfg.durasi_trial_hari),
        whatsapp_admin_pusat: normalizedWa,
        email_admin_pusat: normalizedEmail,
      };
      await updatePlatformBillingConfig(nextCfg);
      setCfg(nextCfg);
      setFeedback(
        `Kontak Admin Pusat berhasil disimpan (Email: ${normalizedEmail}${
          normalizedWa ? ` · WA: ${normalizedWa}` : ''
        }).`
      );
    } catch (err) {
      setFeedback(
        err instanceof Error ? err.message : 'Gagal menyimpan Kontak Admin Pusat.'
      );
    } finally {
      setIsBusy(false);
    }
  };

  const handleUploadSaasQris = async (file: File) => {
    setIsBusy(true);
    setFeedback(null);
    try {
      const secureUrl = await uploadToCloudinary(file, 'guyubyuk/qris');
      const nextCfg: PlatformBillingConfig = {
        ...cfg,
        harga_per_kk_bulanan: Number(cfg.harga_per_kk_bulanan),
        harga_per_kk_tahunan: Number(cfg.harga_per_kk_tahunan),
        durasi_trial_hari: Number(cfg.durasi_trial_hari),
        qris_image_url: secureUrl,
      };
      setCfg(nextCfg);
      await updatePlatformBillingConfig(nextCfg);
      setFeedback('Foto QRIS Langganan Perumahan berhasil diunggah ke Cloudflare R2 & disimpan ke Firestore.');
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Gagal unggah QRIS Perumahan ke Cloudflare R2.');
    } finally {
      setIsBusy(false);
    }
  };

  const handleSendBroadcast = async (e: FormEvent) => {
    e.preventDefault();
    setIsBusy(true);
    setFeedback(null);
    try {
      await createPlatformAnnouncement({
        judul: bcJudul,
        isi: bcIsi,
        tipe: bcTipe,
        dibuat_oleh: user?.displayName || user?.email || 'Super Admin',
      });
      setBcJudul('');
      setBcIsi('');
      setFeedback('Broadcast pengumuman platform diterbitkan.');
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Gagal mengirim broadcast.');
    } finally {
      setIsBusy(false);
    }
  };

  const handleAddFaq = async (e: FormEvent) => {
    e.preventDefault();
    setIsBusy(true);
    try {
      await addDoc(collection(db, 'faq_panduan'), {
        target_role: faqRole,
        kategori: faqKat.trim(),
        pertanyaan: faqTanya.trim(),
        jawaban: faqJawab.trim(),
        urutan: faqs.length + 1,
      });
      setFaqTanya('');
      setFaqJawab('');
      setFeedback('FAQ baru ditambahkan.');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'faq_panduan');
    } finally {
      setIsBusy(false);
    }
  };

  const handleSyncLatestFaqs = async () => {
    setIsBusy(true);
    setFeedback(null);
    try {
      const batch = writeBatch(db);
      for (const item of BUILTIN_FAQS) {
        batch.set(doc(db, 'faq_panduan', item.id), {
          target_role: item.target_role,
          kategori: item.kategori,
          pertanyaan: item.pertanyaan,
          jawaban: item.jawaban,
          urutan: item.urutan,
        });
      }
      // Clean up legacy initial seed IDs if present
      const legacyIds = new Set(['w1', 'w2', 'p1', 'p2', 'a1']);
      for (const existing of faqs) {
        if (legacyIds.has(existing.id)) {
          batch.delete(doc(db, 'faq_panduan', existing.id));
        }
      }
      await batch.commit();
      setFeedback(
        `Berhasil menyinkronkan ${BUILTIN_FAQS.length} panduan FAQ terbaru (Warga, Satpam, Pengurus, Admin Homyx) ke Firestore.`
      );
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Gagal menyinkronkan FAQ terbaru.');
    } finally {
      setIsBusy(false);
    }
  };

  const resetNewPerumahanForm = () => {
    setNewPerumError(null);
    setNewPerumNama('');
    setNewPerumRtRw('');
    setNewPerumKel('');
    setNewPerumKec('');
    setNewPerumKota('');
    setNewKetuaNama('');
    setNewKetuaRumah('');
    setNewKetuaNoKk('');
    setNewKetuaHp('');
    setNewKetuaEmail('');
    setNewKetuaPin('123456');
    setNewPerumPaket('trial');
    setNewPerumDurasi(billingConfig.durasi_trial_hari || 30);
  };

  const handleCreateNewPerumahan = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setNewPerumError(null);
    setFeedback(null);
    setIsBusy(true);
    try {
      const res = await registerPerumahanBySuperAdmin(user, {
        nama_perumahan: newPerumNama,
        rt_rw: newPerumRtRw,
        kelurahan: newPerumKel,
        kecamatan: newPerumKec,
        kota: newPerumKota,
        nama_ketua: newKetuaNama,
        no_rumah: newKetuaRumah,
        no_kk: newKetuaNoKk,
        no_hp: newKetuaHp,
        email: newKetuaEmail,
        pin_awal: newKetuaPin,
        paket_langganan: newPerumPaket,
        durasi_hari: newPerumDurasi,
      });
      setShowNewPerumahanModal(false);
      resetNewPerumahanForm();
      setFeedback(
        `Perumahan baru "${newPerumNama.trim()}" (${res.perumahan_id}) berhasil dibuat! Ketua RT (${newKetuaNama.trim()}) dapat langsung login menggunakan ${res.login_hint}${
          newKetuaPin.trim() ? ` dengan PIN awal ${newKetuaPin.trim()}` : ''
        } atau Akun Google.`
      );
    } catch (err) {
      setNewPerumError(
        err instanceof Error ? err.message : 'Gagal mendaftarkan perumahan baru.'
      );
    } finally {
      setIsBusy(false);
    }
  };

  const activeSecurityAlerts = evaluateSecurityAlerts({
    adminLogs,
    loginEvents,
    deletionRequests,
    storedAlerts: storedSecurityAlerts,
    perumahanList,
  }).filter((a) => a.status === 'baru' || a.status === 'ditinjau');
  const activeSecurityAlertCount = activeSecurityAlerts.length;
  const criticalOrHighAlertCount = activeSecurityAlerts.filter(
    (a) => a.severity === 'kritis' || a.severity === 'tinggi'
  ).length;

  const newBugCount = bugList.filter((b) => b.status === 'baru').length;
  const pendingDeletionCount = deletionRequests.filter((r) => r.status === 'menunggu').length;

  const superAdminNavGroups: DashboardNavGroup[] = [
    {
      id: 'utama',
      items: [
        { id: 'cms_iuran', label: 'CMS Iuran', icon: Receipt },
        {
          id: 'tenants',
          label: 'Daftar Perumahan',
          icon: Building2,
          badgeCount: perumahanList.length,
          badgeTone: 'neutral',
        },
        { id: 'cms', label: 'Konten Global (CMS)', icon: Newspaper },
        {
          id: 'riwayat_langganan',
          label: 'Riwayat Langganan',
          icon: CreditCard,
        },
      ],
    },
    {
      id: 'platform',
      title: 'Platform & Konten',
      items: [
        { id: 'tarif', label: 'Tarif & QRIS Perumahan', icon: SlidersHorizontal },
        { id: 'broadcast', label: 'Broadcast Pengumuman', icon: Megaphone },
        { id: 'faq', label: 'Kelola FAQ', icon: HelpCircle },
      ],
    },
    {
      id: 'keamanan',
      title: 'Keamanan & Audit',
      items: [
        {
          id: 'security_alerts',
          label: 'Alert Keamanan',
          icon: ShieldAlert,
          badgeCount: activeSecurityAlertCount,
          badgeTone: criticalOrHighAlertCount > 0 ? 'rose' : 'amber',
        },
        { id: 'privasi_pdp', label: 'Privasi & Insiden UU PDP', icon: ShieldCheck },
        {
          id: 'bug',
          label: 'Laporan Bug',
          icon: Bug,
          badgeCount: newBugCount,
          badgeTone: 'amber',
        },
        {
          id: 'hapus_akun',
          label: 'Hapus Akun',
          icon: UserX,
          badgeCount: pendingDeletionCount,
          badgeTone: 'rose',
        },
        {
          id: 'log_aktivitas',
          label: 'Log Aktivitas Admin',
          icon: History,
          badgeCount: adminLogs.length,
          badgeTone: 'neutral',
        },
      ],
    },
  ];

  return (
    <>
      <DashboardShell
        workspaceName="Konsol Super Admin"
        workspaceMeta={`${perumahanList.length} perumahan terdaftar`}
        userName={user?.displayName || user?.email || 'Super Admin'}
        userRoleLabel="Super Admin"
        userSubLabel={user?.email || undefined}
        navGroups={superAdminNavGroups}
        activeTabId={activeTab}
        onSelectTab={(id) => setActiveTab(id as typeof activeTab)}
        onSignOut={() => void signOutUser()}
        alertAction={
          activeSecurityAlertCount > 0
            ? {
                count: activeSecurityAlertCount,
                tone: criticalOrHighAlertCount > 0 ? 'rose' : 'amber',
                label: 'Buka Pusat Alert Keamanan',
                onClick: () => setActiveTab('security_alerts'),
              }
            : undefined
        }
        pageSubtitle="Homyx Pusat · Pengelolaan multi-perumahan & kepatuhan"
      >
        <div className="space-y-6">
        {feedback && (
          <div className="p-3 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 rounded-xl text-sm text-emerald-900 dark:text-emerald-200">
            {feedback}
          </div>
        )}

        {activeTab === 'cms_iuran' && user && (
          <TabSuperAdminCmsIuran
            perumahanList={perumahanList}
            dirUsersByPerumahan={dirUsersByPerumahan}
            invitedList={invitedList}
            adminUid={user.uid}
            adminEmail={user.email || undefined}
          />
        )}

        {activeTab === 'cms' && user && (
          <TabKelolaCms
            userUid={user.uid}
            userEmail={user.email || undefined}
            authorName={user.displayName || user.email || 'Super Admin'}
            role="super_admin"
            perumahanId="ALL"
            perumahanList={perumahanList}
          />
        )}

        {activeTab === 'log_aktivitas' && (
          <TabLogAktivitas
            perumahanId="global_admin"
            namaPerumahan="Seluruh Platform Homyx (Super Admin & Pengurus)"
            role="super_admin"
            logs={adminLogs}
          />
        )}

        {activeTab === 'tenants' && (() => {
          const sandboxPerum = perumahanList.find((p) => p.id === SANDBOX_PERUMAHAN_ID);
          const sandboxWargaInvite = invitedList.find(
            (i) => i.id === SANDBOX_WARGA_INVITE_ID && i.is_deleted !== true
          );
          const appAccessTemplate = `Demo Account (Resident / Warga):\nPhone Number: ${SANDBOX_WARGA_PHONE_DISPLAY}\n6-Digit PIN: ${SANDBOX_WARGA_PIN}\n\nSteps to sign in:\n1. Tap "Masuk ke Portal Warga"\n2. Select the "Nomor HP / Email & PIN" tab\n3. Enter Phone Number: ${SANDBOX_WARGA_PHONE_DISPLAY}\n4. Enter PIN: ${SANDBOX_WARGA_PIN}\n5. Tap "Masuk dengan No. HP / Email & PIN"`;

          return (
          <div className="space-y-4">
            {/* Play Store App Access Sandbox Generator Card */}
            <div className="bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/80 rounded-xl p-4 sm:p-5 space-y-4 min-w-0">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Smartphone className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
                    <h3 className="text-sm sm:text-base font-semibold text-slate-900 dark:text-slate-100 break-words">
                      Generator Sandbox Demo Play Store (App Access)
                    </h3>
                    {sandboxPerum && sandboxWargaInvite ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-100 dark:bg-emerald-900/70 text-emerald-800 dark:text-emerald-200 border border-emerald-200 dark:border-emerald-700">
                        Siap Digunakan
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-100 dark:bg-amber-900/70 text-amber-800 dark:text-amber-200 border border-amber-200 dark:border-amber-700">
                        Belum Dibuat / Perlu Reset
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed max-w-2xl break-words">
                    Membuat 1 perumahan sandbox terisolasi (<span className="font-mono break-all">{SANDBOX_PERUMAHAN_ID}</span>) beserta akun Warga demo, pengumuman, kas, dan tagihan iuran contoh untuk reviewer Google Play. Tidak menyentuh data perumahan warga asli.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0 w-full sm:w-auto">
                  <button
                    type="button"
                    disabled={isBusy || !user}
                    onClick={async () => {
                      if (!user) return;
                      setIsBusy(true);
                      setFeedback(null);
                      try {
                        const res = await seedOrResetPlayStoreSandbox(user);
                        setFeedback(
                          `Sandbox Demo Play Store siap! Login Warga Demo: ${res.wargaPhone} · PIN: ${res.wargaPin}${
                            res.wasResidentRecreated ? ' (akun warga demo dibuat/dipulihkan)' : ''
                          }.`
                        );
                      } catch (err) {
                        setFeedback(
                          err instanceof Error ? err.message : 'Gagal membuat Sandbox Demo Play Store.'
                        );
                      } finally {
                        setIsBusy(false);
                      }
                    }}
                    className="w-full sm:w-auto min-h-[44px] sm:min-h-[38px] inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg cursor-pointer"
                  >
                    {isBusy ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <RefreshCw className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {sandboxPerum ? 'Reset / Perbarui Sandbox Demo' : 'Buat Sandbox Demo Play Store'}
                    </span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 bg-white dark:bg-slate-900 border border-emerald-200/80 dark:border-emerald-800/60 rounded-lg p-3.5">
                <div className="lg:col-span-5 space-y-1 text-xs min-w-0">
                  <p className="font-semibold text-slate-800 dark:text-slate-200">
                    Kredensial Reviewer (Tab Nomor HP / Email &amp; PIN):
                  </p>
                  <p className="text-slate-600 dark:text-slate-300 break-words">
                    No. HP: <span className="font-mono font-bold text-slate-900 dark:text-white">{SANDBOX_WARGA_PHONE_DISPLAY}</span>
                    <span className="mx-2 text-slate-300 dark:text-slate-700">·</span>
                    PIN: <span className="font-mono font-bold text-slate-900 dark:text-white">{SANDBOX_WARGA_PIN}</span>
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Status Sandbox:{' '}
                    {sandboxPerum
                      ? `Aktif s.d. ${formatDateId(sandboxPerum.masa_aktif_hingga)}`
                      : 'Klik tombol Buat Sandbox Demo terlebih dahulu'}
                  </p>
                </div>
                <div className="lg:col-span-7 flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-2 lg:pt-0 lg:border-l border-t lg:border-t-0 border-slate-200 dark:border-slate-800 lg:pl-3 min-w-0">
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                    Salin teks panduan untuk ditempel di <strong>Google Play Console → App content → App access</strong>.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard.writeText(appAccessTemplate).then(() => {
                        setCopiedAppAccess(true);
                        setTimeout(() => setCopiedAppAccess(false), 2500);
                      });
                    }}
                    className="w-full sm:w-auto min-h-[44px] sm:min-h-[36px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg shrink-0 cursor-pointer"
                  >
                    {copiedAppAccess ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                        <span>Tersalin!</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Salin Panduan App Access</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-4 sm:px-5 py-4">
              <div className="min-w-0">
                <h2 className="text-sm sm:text-base font-semibold text-slate-900 dark:text-slate-100">
                  Daftar Perumahan Terdaftar ({perumahanList.length})
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Kelola status aktif, detail pengguna, atau bantu daftarkan perumahan baru beserta akun Ketua RT.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  resetNewPerumahanForm();
                  setShowNewPerumahanModal(true);
                }}
                className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs sm:text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg text-center shrink-0 cursor-pointer"
              >
                <Plus className="w-4 h-4 shrink-0" />
                <span>Daftarkan Perumahan Baru</span>
              </button>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              {/* Mobile Card View */}
              <div className="md:hidden divide-y divide-slate-200 dark:divide-slate-800">
                {perumahanList.map((p) => {
                  const dirUsers = dirUsersByPerumahan[p.id] || [];
                  const unified = buildUnifiedUsersForPerumahan(p.id, dirUsers, {}, invitedList);
                  const activePengurusCount = unified.filter(
                    (u) =>
                      u.isActive &&
                      [
                        'ketua_rt',
                        'sekretaris',
                        'bendahara',
                        'pengurus',
                        'security',
                        'satpam',
                      ].includes(u.role)
                  ).length;
                  const activeWargaCount = unified.filter(
                    (u) => u.isActive && u.role === 'warga'
                  ).length;
                  const activeKkCount = new Set(
                    unified
                      .filter((u) => u.isActive && u.role !== 'security' && u.role !== 'satpam')
                      .map((u) => {
                        const rawKk = (u.no_kk || '').trim();
                        if (rawKk && rawKk !== '-') return rawKk;
                        const rawRumah = (u.no_rumah || '').trim();
                        if (rawRumah && rawRumah !== '-') return rawRumah;
                        return u.uid || u.inviteId || u.key;
                      })
                  ).size;

                  return (
                    <div key={p.id} className="p-4 space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-semibold text-sm text-slate-900 dark:text-slate-100 break-words">
                            {p.nama_perumahan}
                          </p>
                          <p className="text-xs font-mono text-slate-500 dark:text-slate-400 break-all">
                            {p.id} · {p.rt_rw}
                            {p.kota ? ` · ${p.kota}` : ''}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            void updateDoc(doc(db, 'perumahan', p.id), {
                              status_aktif: !p.status_aktif,
                              updated_at: serverTimestamp(),
                            })
                          }
                          className={`min-h-[36px] px-2.5 py-1 text-xs font-semibold rounded-lg cursor-pointer shrink-0 ${
                            p.status_aktif
                              ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                              : 'bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-800'
                          }`}
                        >
                          {p.status_aktif ? 'Aktif' : 'Nonaktif'}
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800">
                          <ShieldCheck className="w-3.5 h-3.5" />
                          <span>{activePengurusCount} Pengurus</span>
                        </span>
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                          <Users className="w-3.5 h-3.5" />
                          <span>{activeKkCount} KK Aktif</span>
                        </span>
                        <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                          {activeWargaCount} Warga
                        </span>
                      </div>

                      <div className="grid grid-cols-2 gap-2 text-xs bg-slate-50 dark:bg-slate-800/50 rounded-lg p-2.5">
                        <div>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">Iuran Bulanan</p>
                          <p className="font-mono font-bold text-slate-900 dark:text-slate-100">
                            {formatRupiah(p.total_iuran_rutin || 0)}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            Tempo tgl {p.tanggal_jatuh_tempo || 10}
                          </p>
                        </div>
                        <div>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">Paket Langganan</p>
                          <p className="uppercase font-semibold text-slate-800 dark:text-slate-200">
                            {p.paket_langganan}
                          </p>
                          <p className="font-mono text-slate-500 dark:text-slate-400">
                            s/d {formatDateId(p.masa_aktif_hingga)}
                          </p>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => setSelectedPerumahanId(p.id)}
                        className="w-full min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-slate-900 dark:bg-emerald-700 hover:bg-slate-800 dark:hover:bg-emerald-600 rounded-lg cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>Detail Perumahan &amp; Pengguna</span>
                      </button>
                    </div>
                  );
                })}
              </div>

              {/* Desktop Table View */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-xs text-slate-500 dark:text-slate-400">
                    <th className="py-3 px-4 font-semibold">ID & Nama Perumahan</th>
                    <th className="py-3 px-4 font-semibold">Pengurus Aktif</th>
                    <th className="py-3 px-4 font-semibold">Warga & KK Aktif</th>
                    <th className="py-3 px-4 font-semibold">Iuran Bulanan</th>
                    <th className="py-3 px-4 font-semibold">Paket & Masa Aktif</th>
                    <th className="py-3 px-4 font-semibold text-right">Status & Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {perumahanList.map((p) => {
                    const dirUsers = dirUsersByPerumahan[p.id] || [];
                    const unified = buildUnifiedUsersForPerumahan(p.id, dirUsers, {}, invitedList);
                    const activePengurusCount = unified.filter(
                      (u) =>
                        u.isActive &&
                        [
                          'ketua_rt',
                          'sekretaris',
                          'bendahara',
                          'pengurus',
                          'security',
                          'satpam',
                        ].includes(u.role)
                    ).length;
                    const activeWargaCount = unified.filter(
                      (u) => u.isActive && u.role === 'warga'
                    ).length;
                    const activeKkCount = new Set(
                      unified
                        .filter((u) => u.isActive && u.role !== 'security' && u.role !== 'satpam')
                        .map((u) => {
                          const rawKk = (u.no_kk || '').trim();
                          if (rawKk && rawKk !== '-') return rawKk;
                          const rawRumah = (u.no_rumah || '').trim();
                          if (rawRumah && rawRumah !== '-') return rawRumah;
                          return u.uid || u.inviteId || u.key;
                        })
                    ).size;

                    return (
                      <tr key={p.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/50">
                        <td className="py-3.5 px-4">
                          <p className="font-semibold text-slate-900 dark:text-slate-100">{p.nama_perumahan}</p>
                          <p className="text-xs font-mono text-slate-500 dark:text-slate-400">
                            {p.id} · {p.rt_rw}
                            {p.kota ? ` · ${p.kota}` : ''}
                          </p>
                        </td>
                        <td className="py-3.5 px-4">
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800">
                            <ShieldCheck className="w-3.5 h-3.5" />
                            <span>{activePengurusCount} Pengurus</span>
                          </span>
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                              <Users className="w-3.5 h-3.5" />
                              <span>{activeKkCount} KK Aktif</span>
                            </span>
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                              {activeWargaCount} Warga
                            </span>
                          </div>
                        </td>
                        <td className="py-3.5 px-4">
                          <p className="font-mono font-bold text-slate-900 dark:text-slate-100 text-xs sm:text-sm">
                            {formatRupiah(p.total_iuran_rutin || 0)}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            Jatuh tempo tgl {p.tanggal_jatuh_tempo || 10}
                          </p>
                        </td>
                        <td className="py-3.5 px-4">
                          <p className="uppercase font-semibold text-xs text-slate-800 dark:text-slate-200">
                            {p.paket_langganan}
                          </p>
                          <p className="font-mono text-xs text-slate-500 dark:text-slate-400">
                            s/d {formatDateId(p.masa_aktif_hingga)}
                          </p>
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          <div className="inline-flex flex-wrap items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                void updateDoc(doc(db, 'perumahan', p.id), {
                                  status_aktif: !p.status_aktif,
                                  updated_at: serverTimestamp(),
                                })
                              }
                              className={`px-2.5 py-1.5 text-xs font-semibold rounded-lg cursor-pointer ${
                                p.status_aktif
                                  ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                                  : 'bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-800'
                              }`}
                            >
                              {p.status_aktif ? 'Aktif' : 'Nonaktif'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setSelectedPerumahanId(p.id)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 dark:bg-emerald-700 hover:bg-slate-800 dark:hover:bg-emerald-600 rounded-lg cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>Detail Perumahan & Pengguna</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                </table>
              </div>
            </div>
          </div>
          );
        })()}

        {activeTab === 'riwayat_langganan' && (
          <div className="space-y-4">
            <div className="p-4 bg-emerald-50/70 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-xl flex items-start gap-3">
              <ShieldCheck className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
              <div className="text-xs sm:text-sm text-emerald-950 dark:text-emerald-100 space-y-0.5">
                <p className="font-semibold">
                  Riwayat Pembayaran Langganan Otomatis (Mode Baca / Read-Only)
                </p>
                <p className="text-emerald-800/90 dark:text-emerald-200/80">
                  Seluruh transaksi Virtual Account DOKU diverifikasi dan diperpanjang otomatis oleh webhook server tanpa perlu persetujuan manual.
                </p>
              </div>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-200 dark:divide-slate-800">
              {trxList.length === 0 ? (
                <p className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
                  Belum ada riwayat pembayaran langganan.
                </p>
              ) : (
                trxList.map((t) => {
                  const normalizedStatus = String(t.status || '').trim().toLowerCase();
                  const isLunas =
                    normalizedStatus === 'lunas' ||
                    normalizedStatus === 'paid' ||
                    normalizedStatus === 'success';
                  const isExpired =
                    normalizedStatus === 'kedaluwarsa' ||
                    normalizedStatus === 'expired' ||
                    normalizedStatus === 'ditolak' ||
                    normalizedStatus === 'gagal' ||
                    normalizedStatus === 'failed' ||
                    normalizedStatus === 'dibatalkan';
                  const statusLabel = isLunas
                    ? 'LUNAS'
                    : isExpired
                    ? 'KEDALUWARSA'
                    : 'MENUNGGU PEMBAYARAN';
                  const statusBadgeClass = isLunas
                    ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                    : isExpired
                    ? 'bg-rose-100 dark:bg-rose-950/70 text-rose-800 dark:text-rose-300 border-rose-200 dark:border-rose-800'
                    : 'bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800';
                  const invoiceNo = (t.invoice_number || t.invoiceNumber || '').trim();
                  const paketLabel =
                    t.paket_dipilih === 'tahunan' ? 'Paket Tahunan' : 'Paket Bulanan';
                  const nominal =
                    typeof t.total_bayar === 'number' && t.total_bayar > 0
                      ? t.total_bayar
                      : t.total_tagihan || 0;

                  return (
                    <div
                      key={t.id}
                      className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4"
                    >
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 break-words">
                            {t.nama_perumahan || t.perumahan_id}
                          </p>
                          <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
                            ·
                          </span>
                          <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
                            {paketLabel}
                          </span>
                          <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
                            ·
                          </span>
                          <span className="text-sm font-mono font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                            {formatRupiah(nominal)}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                          <span>
                            Jumlah KK:{' '}
                            <strong className="font-semibold text-slate-800 dark:text-slate-200">
                              {t.jumlah_kk_aktif} KK
                            </strong>
                          </span>
                          {invoiceNo && (
                            <>
                              <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
                                ·
                              </span>
                              <span>
                                Invoice:{' '}
                                <span className="font-mono text-slate-700 dark:text-slate-200 break-all">
                                  {invoiceNo}
                                </span>
                              </span>
                            </>
                          )}
                          <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
                            ·
                          </span>
                          <span>{formatDateTimeId(t.paid_at || t.created_at)}</span>
                        </div>
                      </div>

                      <div className="flex items-center shrink-0">
                        <span
                          className={`inline-flex items-center px-2.5 py-1 rounded-lg border text-[11px] font-bold tracking-wide whitespace-nowrap ${statusBadgeClass}`}
                        >
                          {statusLabel}
                        </span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}

        {activeTab === 'tarif' && (
          <form onSubmit={handleSaveTarif} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Tarif / KK / Bulan (Rp)</label>
                <input type="number" required value={cfg.harga_per_kk_bulanan} onChange={(e) => setCfg({ ...cfg, harga_per_kk_bulanan: Number(e.target.value) })} className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Tarif / KK / Tahun (Rp)</label>
                <input type="number" required value={cfg.harga_per_kk_tahunan} onChange={(e) => setCfg({ ...cfg, harga_per_kk_tahunan: Number(e.target.value) })} className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Durasi Trial (Hari)</label>
                <input type="number" required value={cfg.durasi_trial_hari} onChange={(e) => setCfg({ ...cfg, durasi_trial_hari: Number(e.target.value) })} className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Nama Bank</label>
                <input type="text" value={cfg.bank_nama || ''} onChange={(e) => setCfg({ ...cfg, bank_nama: e.target.value })} className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">No. Rekening</label>
                <input type="text" value={cfg.bank_norek || ''} onChange={(e) => setCfg({ ...cfg, bank_norek: e.target.value })} className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Atas Nama</label>
                <input type="text" value={cfg.bank_atas_nama || ''} onChange={(e) => setCfg({ ...cfg, bank_atas_nama: e.target.value })} className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Payment Link Bulanan</label>
                <input type="url" value={cfg.payment_link_bulanan_url || ''} onChange={(e) => setCfg({ ...cfg, payment_link_bulanan_url: e.target.value })} className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Payment Link Tahunan</label>
                <input type="url" value={cfg.payment_link_tahunan_url || ''} onChange={(e) => setCfg({ ...cfg, payment_link_tahunan_url: e.target.value })} className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Nomor WhatsApp Admin Pusat (Customer Support)
                </label>
                <input
                  type="tel"
                  value={cfg.whatsapp_admin_pusat || ''}
                  onChange={(e) => setCfg({ ...cfg, whatsapp_admin_pusat: e.target.value })}
                  placeholder="62812xxxxxxxx"
                  className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 rounded-lg"
                />
                <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                  Format 628xxx (dipakai di tombol Kontak WhatsApp halaman Bantuan &amp; FAQ).
                </p>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Email Kontak Admin Pusat
                </label>
                <input
                  type="email"
                  value={cfg.email_admin_pusat ?? 'halo@homyx.id'}
                  onChange={(e) => setCfg({ ...cfg, email_admin_pusat: e.target.value })}
                  placeholder="halo@homyx.id"
                  className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 rounded-lg"
                />
                <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                  Ditampilkan pada footer halaman depan serta halaman Kebijakan Privasi &amp; Syarat Ketentuan.
                </p>
              </div>
              <div className="space-y-2 sm:col-span-3">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Upload QRIS Perumahan (Cloudflare R2)
                </label>
                {cfg.qris_image_url && (
                  <img
                    src={cfg.qris_image_url}
                    alt="Preview QRIS Perumahan"
                    referrerPolicy="no-referrer"
                    className="h-32 max-w-full rounded-lg border border-slate-200 p-1 bg-white object-contain"
                  />
                )}
                {isBusy && (
                  <div className="flex items-center gap-1.5 text-xs text-blue-700 dark:text-blue-400">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Mengunggah QRIS ke Cloudflare R2...</span>
                  </div>
                )}
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleUploadSaasQris(f);
                  }}
                  className="w-full max-w-full min-h-[44px] text-xs text-slate-600 dark:text-slate-300 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-slate-100 dark:file:bg-slate-800 file:text-slate-900 dark:file:text-slate-100"
                />
              </div>
            </div>
            <div className="flex justify-end">
              <button type="submit" disabled={isBusy} className="w-full sm:w-auto min-h-[44px] sm:min-h-[40px] px-4 py-2 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer">
                Simpan Konfigurasi Tarif &amp; QRIS
              </button>
            </div>
          </form>
        )}

        {activeTab === 'broadcast' && (
          <div className="space-y-6">
            <form onSubmit={handleSendBroadcast} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 space-y-4">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">Kirim Broadcast Pengumuman Platform</h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <select value={bcTipe} onChange={(e) => setBcTipe(e.target.value as PlatformAnnouncement['tipe'])} className="min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100">
                  <option value="pembaruan_fitur">Pembaruan Fitur (Semua Warga & Pengurus)</option>
                  <option value="peringatan">Peringatan Sistem (Semua Warga & Pengurus)</option>
                  <option value="info_harga">Info Perubahan Tarif (Khusus Pengurus)</option>
                </select>
                <input type="text" required value={bcJudul} onChange={(e) => setBcJudul(e.target.value)} placeholder="Judul pengumuman" className="sm:col-span-2 min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 rounded-lg" />
              </div>
              <textarea rows={3} required value={bcIsi} onChange={(e) => setBcIsi(e.target.value)} placeholder="Isi pesan broadcast..." className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 rounded-lg" />
              <div className="flex justify-end">
                <button type="submit" disabled={isBusy} className="w-full sm:w-auto min-h-[44px] sm:min-h-[40px] px-4 py-2 text-sm font-semibold text-white bg-slate-900 dark:bg-emerald-700 hover:bg-slate-800 dark:hover:bg-emerald-600 rounded-lg cursor-pointer">
                  Kirim Broadcast
                </button>
              </div>
            </form>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-200 dark:divide-slate-800">
              {announcements.map((a) => (
                <div key={a.id} className="p-4 flex items-start justify-between gap-3 text-sm">
                  <div className="min-w-0">
                    <p className="text-xs text-slate-500 dark:text-slate-400 uppercase font-mono">{a.tipe}</p>
                    <p className="font-semibold text-slate-900 dark:text-slate-100 break-words">{a.judul}</p>
                    <p className="text-slate-600 dark:text-slate-300 break-words">{a.isi}</p>
                  </div>
                  <button
                    type="button"
                    aria-label="Hapus broadcast"
                    onClick={() => void deleteDoc(doc(db, 'platform_announcements', a.id))}
                    className="min-w-[44px] min-h-[44px] sm:min-w-[36px] sm:min-h-[36px] inline-flex items-center justify-center p-2 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/60 rounded-lg cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {activeTab === 'security_alerts' && user && (
          <TabSuperAdminSecurityAlerts
            perumahanList={perumahanList}
            adminLogs={adminLogs}
            loginEvents={loginEvents}
            deletionRequests={deletionRequests}
            storedAlerts={storedSecurityAlerts}
            accountControls={accountControls}
            usageSnapshots={usageSnapshots}
            currentUser={user}
            adminUid={user.uid}
            adminEmail={user.email || 'Super Admin'}
            onFeedback={(msg) => setFeedback(msg)}
            onEscalateToPdp={(payload) => {
              setEscalatedIncident(payload);
              setActiveTab('privasi_pdp');
              setFeedback('Detail alert dieskalasi ke formulir Insiden UU PDP. Lengkapi & tekan Terapkan Template.');
            }}
          />
        )}

        {activeTab === 'privasi_pdp' && user && (
          <TabSuperAdminPrivasiPdp
            perumahanList={perumahanList}
            dirUsersByPerumahan={dirUsersByPerumahan}
            invitedList={invitedList}
            announcements={announcements}
            targetedBanners={targetedBanners}
            adminLogs={adminLogs}
            adminUid={user.uid}
            adminEmail={(cfg.email_admin_pusat || '').trim() || 'halo@homyx.id'}
            adminName={user.displayName || user.email || 'Super Admin'}
            escalatedIncident={escalatedIncident}
            onFeedback={(msg) => setFeedback(msg)}
          />
        )}

        {activeTab === 'faq' && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <form
                onSubmit={handleSaveWaAdminSupport}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 space-y-3"
              >
                <div className="flex items-center gap-2">
                  <MessageCircle className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Kontak Admin Pusat (WhatsApp &amp; Email Support)
                  </h3>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Nomor WhatsApp resmi (format <span className="font-mono">628xxx</span>) &amp; Email Kontak Admin Homyx untuk tombol bantuan di Bantuan &amp; FAQ, footer halaman depan, serta halaman legal.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Nomor WhatsApp Admin Pusat
                    </label>
                    <input
                      type="tel"
                      value={cfg.whatsapp_admin_pusat || ''}
                      onChange={(e) => setCfg({ ...cfg, whatsapp_admin_pusat: e.target.value })}
                      placeholder="62812xxxxxxxx"
                      className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Email Kontak Admin
                    </label>
                    <input
                      type="email"
                      value={cfg.email_admin_pusat ?? 'halo@homyx.id'}
                      onChange={(e) => setCfg({ ...cfg, email_admin_pusat: e.target.value })}
                      placeholder="halo@homyx.id"
                      className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 rounded-lg"
                    />
                  </div>
                </div>
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={isBusy}
                    className="w-full sm:w-auto min-h-[44px] sm:min-h-[38px] inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer shrink-0 disabled:opacity-50"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>Simpan Kontak Admin</span>
                  </button>
                </div>
              </form>

              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 flex flex-col justify-between gap-3">
                <div className="space-y-1">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Sinkronisasi Panduan FAQ Terbaru ({BUILTIN_FAQS.length} Item)
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                    Memperbarui seluruh item FAQ bawaan (Warga, Satpam, Pengurus RT/RW, dan Admin Homyx) di Firestore agar sesuai 100% dengan fitur aplikasi terkini tanpa menghapus FAQ tambahan Anda.
                  </p>
                </div>
                <div className="flex items-center justify-end">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleSyncLatestFaqs()}
                    className="w-full sm:w-auto min-h-[44px] sm:min-h-[38px] inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 dark:bg-emerald-700 hover:bg-slate-800 dark:hover:bg-emerald-600 rounded-lg cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isBusy ? 'animate-spin' : ''}`} />
                    <span>Sinkronkan / Muat Ulang FAQ Terbaru</span>
                  </button>
                </div>
              </div>
            </div>

            <form onSubmit={handleAddFaq} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 space-y-4">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">Tambah Item FAQ</h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <select value={faqRole} onChange={(e) => setFaqRole(e.target.value as FaqPanduan['target_role'])} className="min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100">
                  <option value="warga">Warga</option>
                  <option value="satpam">Satpam / Keamanan</option>
                  <option value="pengurus">Pengurus</option>
                  <option value="admin_guyub">Admin Homyx</option>
                </select>
                <input type="text" required value={faqKat} onChange={(e) => setFaqKat(e.target.value)} placeholder="Kategori" className="min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 rounded-lg" />
                <input type="text" required value={faqTanya} onChange={(e) => setFaqTanya(e.target.value)} placeholder="Pertanyaan" className="min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 rounded-lg" />
              </div>
              <textarea rows={2} required value={faqJawab} onChange={(e) => setFaqJawab(e.target.value)} placeholder="Jawaban lengkap..." className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 rounded-lg" />
              <div className="flex justify-end">
                <button type="submit" disabled={isBusy} className="w-full sm:w-auto min-h-[44px] sm:min-h-[40px] inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer">
                  <Plus className="w-4 h-4" />
                  <span>Simpan FAQ</span>
                </button>
              </div>
            </form>

            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    ['all', `Semua (${faqs.length})`],
                    ['warga', `Warga (${faqs.filter((f) => f.target_role === 'warga').length})`],
                    ['satpam', `Satpam (${faqs.filter((f) => f.target_role === 'satpam').length})`],
                    ['pengurus', `Pengurus (${faqs.filter((f) => f.target_role === 'pengurus').length})`],
                    ['admin_guyub', `Admin Homyx (${faqs.filter((f) => f.target_role === 'admin_guyub').length})`],
                  ] as const
                ).map(([roleKey, label]) => (
                  <button
                    key={roleKey}
                    type="button"
                    onClick={() => setFaqFilterRole(roleKey)}
                    className={`min-h-[40px] sm:min-h-[34px] px-3 py-1.5 text-xs font-semibold rounded-lg border cursor-pointer ${
                      faqFilterRole === roleKey
                        ? 'bg-slate-900 dark:bg-emerald-700 text-white border-slate-900 dark:border-emerald-700'
                        : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-200 dark:divide-slate-800">
                {faqs.filter((f) => faqFilterRole === 'all' || f.target_role === faqFilterRole).length === 0 ? (
                  <p className="p-6 text-center text-sm text-slate-500 dark:text-slate-400">
                    Belum ada item FAQ tersimpan untuk filter ini. Klik &quot;Sinkronkan / Muat Ulang FAQ Terbaru&quot; di atas untuk mengisi panduan bawaan terbaru.
                  </p>
                ) : (
                  faqs
                    .filter((f) => faqFilterRole === 'all' || f.target_role === faqFilterRole)
                    .map((f) => (
                      <div key={f.id} className="p-4 flex items-start justify-between gap-3 text-sm">
                        <div className="min-w-0">
                          <p className="text-xs text-slate-500 dark:text-slate-400 uppercase font-medium">
                            {f.target_role} · {f.kategori}
                          </p>
                          <p className="font-semibold text-slate-900 dark:text-slate-100 break-words">{f.pertanyaan}</p>
                          <p className="text-slate-600 dark:text-slate-300 mt-0.5 leading-relaxed break-words">{f.jawaban}</p>
                        </div>
                        <button
                          type="button"
                          aria-label="Hapus FAQ"
                          onClick={() => void deleteDoc(doc(db, 'faq_panduan', f.id))}
                          className="min-w-[44px] min-h-[44px] sm:min-w-[36px] sm:min-h-[36px] inline-flex items-center justify-center p-2 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/60 rounded-lg cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))
                )}
              </div>
            </div>
          </div>
        )}

        {activeTab === 'bug' && (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-200 dark:divide-slate-800">
            {bugList.length === 0 ? (
              <p className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
                Belum ada laporan bug dari warga atau pengurus.
              </p>
            ) : (
              bugList.map((b) => (
                <div key={b.id} className="p-4 sm:p-5 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <p className="text-xs text-slate-500 dark:text-slate-400 break-words">
                        <span className="font-semibold text-slate-700 dark:text-slate-300">{b.kategori}</span>
                        <span className="mx-1.5">·</span>
                        <span>{b.halaman_fitur}</span>
                        <span className="mx-1.5">·</span>
                        <span>{b.nama_perumahan || b.perumahan_id}</span>
                        <span className="mx-1.5">·</span>
                        <span className="font-mono">{formatDateTimeId(b.created_at)}</span>
                      </p>
                      <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100 break-words">{b.judul}</h4>
                      <p className="text-xs text-slate-600 dark:text-slate-400 break-words">
                        Pelapor: <span className="font-medium text-slate-800 dark:text-slate-200">{b.pelapor_nama}</span>
                        {b.no_rumah ? ` (${b.no_rumah})` : ''}
                        {b.pelapor_email ? <span className="break-all"> · {b.pelapor_email}</span> : ''}
                      </p>
                      <p className="text-sm text-slate-700 dark:text-slate-300 whitespace-pre-wrap break-words pt-1">{b.deskripsi}</p>
                      {b.screenshot_url && (
                        <a
                          href={b.screenshot_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-block pt-2 max-w-full"
                        >
                          <img
                            src={b.screenshot_url}
                            alt="Screenshot Bug"
                            className="max-h-40 max-w-full rounded-lg border border-slate-200 dark:border-slate-700 object-contain"
                          />
                        </a>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <select
                        value={b.status}
                        onChange={(e) => {
                          const nextStatus = e.target.value as LaporanBug['status'];
                          const catatan = bugNotes[b.id] ?? b.catatan_admin ?? '';
                          void updateDoc(doc(db, 'laporan_bug', b.id), {
                            status: nextStatus,
                            catatan_admin: catatan,
                            updated_at: serverTimestamp(),
                          });
                        }}
                        className="min-h-[44px] sm:min-h-[36px] px-3 py-1.5 text-xs font-semibold border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                      >
                        <option value="baru">Baru</option>
                        <option value="ditinjau">Ditinjau</option>
                        <option value="selesai">Selesai</option>
                      </select>
                      <button
                        type="button"
                        onClick={() => void deleteDoc(doc(db, 'laporan_bug', b.id))}
                        className="min-w-[44px] min-h-[44px] sm:min-w-[36px] sm:min-h-[36px] inline-flex items-center justify-center p-2 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/60 rounded-lg cursor-pointer"
                        title="Hapus laporan bug"
                        aria-label="Hapus laporan bug"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      value={bugNotes[b.id] ?? b.catatan_admin ?? ''}
                      onChange={(e) => setBugNotes((prev) => ({ ...prev, [b.id]: e.target.value }))}
                      placeholder="Catatan tindak lanjut admin untuk pelapor..."
                      className="flex-1 min-w-0 min-h-[44px] sm:min-h-[38px] px-3 py-2 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 rounded-lg"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        void updateDoc(doc(db, 'laporan_bug', b.id), {
                          status: b.status,
                          catatan_admin: (bugNotes[b.id] ?? b.catatan_admin ?? '').trim(),
                          updated_at: serverTimestamp(),
                        });
                        setFeedback(`Catatan laporan "${b.judul}" disimpan.`);
                      }}
                      className="min-h-[44px] sm:min-h-[38px] px-4 py-2 text-xs font-semibold text-white bg-slate-900 dark:bg-emerald-700 rounded-lg hover:bg-slate-800 dark:hover:bg-emerald-600 cursor-pointer shrink-0"
                    >
                      Simpan Catatan
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {activeTab === 'hapus_akun' && (
          <div className="space-y-4">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-4 sm:px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-sm sm:text-base font-semibold text-slate-900 dark:text-slate-100">
                  Permohonan Penghapusan Akun &amp; Data (Google Play Compliance)
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Pantau dan tindak lanjuti pengajuan hapus akun / data dari seluruh perumahan serta log penghapusan mandiri.
                </p>
              </div>
              <span className="self-start sm:self-auto text-xs font-semibold px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 shrink-0">
                Total: {deletionRequests.length} · Menunggu: {deletionRequests.filter((r) => r.status === 'menunggu').length}
              </span>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-200 dark:divide-slate-800">
              {deletionRequests.length === 0 ? (
                <p className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
                  Belum ada permohonan penghapusan akun atau data.
                </p>
              ) : (
                deletionRequests.map((req) => (
                  <div key={req.id} className="p-4 sm:p-5 space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                          <span className="font-semibold px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200">
                            {req.jenis_permintaan === 'hapus_akun_permanen'
                              ? 'Hapus Akun Permanen'
                              : 'Hapus Data Pribadi'}
                          </span>
                          <span className="font-semibold px-2 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                            {req.tipe_proses === 'mandiri_instan' ? 'Mandiri Instan' : 'Via Admin / Pengurus'}
                          </span>
                          <span className="break-words">{req.nama_perumahan || req.perumahan_id}</span>
                          <span>·</span>
                          <span className="font-mono">{formatDateTimeId(req.created_at)}</span>
                        </div>
                        <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100 break-words">
                          {req.pemohon_nama} ({req.role})
                          {req.no_rumah ? ` · Rumah ${req.no_rumah}` : ''}
                        </h4>
                        <p className="text-xs text-slate-600 dark:text-slate-400 break-all">
                          UID: <span className="font-mono">{req.pemohon_uid}</span>
                          {req.pemohon_email ? ` · Email: ${req.pemohon_email}` : ''}
                          {req.pemohon_no_hp ? ` · HP: ${req.pemohon_no_hp}` : ''}
                        </p>
                        {req.alasan && (
                          <p className="text-sm text-slate-700 dark:text-slate-300 pt-1 break-words">
                            Alasan: {req.alasan}
                          </p>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {req.role !== 'super_admin' && req.pemohon_uid !== user?.uid && (
                          <button
                            type="button"
                            onClick={() => handleOpenPurgeRequestModal(req)}
                            className={`min-h-[44px] sm:min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border cursor-pointer ${
                              req.status === 'selesai'
                                ? 'text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/50 hover:bg-red-100 dark:hover:bg-red-900/60 border-red-200 dark:border-red-800'
                                : 'text-white bg-red-600 hover:bg-red-700 border-red-700 shadow-2xs'
                            }`}
                            title="Hapus permanen akun dan seluruh data warga ini dari perumahan & sistem"
                          >
                            <UserX className="w-3.5 h-3.5 shrink-0" />
                            <span>
                              {req.status === 'selesai'
                                ? 'Bersihkan Sisa Data'
                                : 'Hapus Total Akun & Data'}
                            </span>
                          </button>
                        )}
                        <select
                          value={req.status}
                          onChange={(e) => {
                            const nextStatus = e.target.value as StatusPermohonanHapusAkun;
                            if (
                              nextStatus !== 'diproses' &&
                              nextStatus !== 'selesai' &&
                              nextStatus !== 'ditolak'
                            ) {
                              return;
                            }
                            const catatan = deletionNotes[req.id] ?? req.catatan_admin ?? '';
                            void updateAccountDeletionStatus(
                              req.id,
                              nextStatus,
                              catatan,
                              user?.email || 'Super Admin'
                            ).then(() => {
                              setFeedback(`Status permohonan ${req.pemohon_nama} diubah ke "${nextStatus}".`);
                            });
                          }}
                          className="min-h-[44px] sm:min-h-[36px] px-3 py-1.5 text-xs font-semibold border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                        >
                          <option value="menunggu" disabled>Menunggu</option>
                          <option value="diproses">Diproses</option>
                          <option value="selesai">Selesai</option>
                          <option value="ditolak">Ditolak</option>
                          <option value="dibatalkan" disabled>Dibatalkan</option>
                        </select>
                        <button
                          type="button"
                          onClick={() => void deleteDoc(doc(db, 'permohonan_hapus_akun', req.id))}
                          className="min-w-[44px] min-h-[44px] sm:min-w-[36px] sm:min-h-[36px] inline-flex items-center justify-center p-2 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/60 rounded-lg cursor-pointer"
                          title="Hapus log permohonan saja"
                          aria-label="Hapus log permohonan saja"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="text"
                        value={deletionNotes[req.id] ?? req.catatan_admin ?? ''}
                        onChange={(e) =>
                          setDeletionNotes((prev) => ({ ...prev, [req.id]: e.target.value }))
                        }
                        placeholder="Catatan tindak lanjut admin / penghapusan akun..."
                        className="flex-1 min-w-0 min-h-[44px] sm:min-h-[38px] px-3 py-2 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 rounded-lg"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const catatan = (deletionNotes[req.id] ?? req.catatan_admin ?? '').trim();
                          const targetStatus: Exclude<
                            StatusPermohonanHapusAkun,
                            'menunggu' | 'dibatalkan'
                          > =
                            req.status === 'selesai' || req.status === 'ditolak'
                              ? req.status
                              : 'diproses';
                          void updateAccountDeletionStatus(
                            req.id,
                            targetStatus,
                            catatan,
                            user?.email || 'Super Admin'
                          ).then(() => {
                            setFeedback(`Catatan permohonan ${req.pemohon_nama} disimpan.`);
                          });
                        }}
                        className="min-h-[44px] sm:min-h-[38px] px-4 py-2 text-xs font-semibold text-white bg-slate-900 dark:bg-emerald-700 rounded-lg hover:bg-slate-800 dark:hover:bg-emerald-600 cursor-pointer shrink-0"
                      >
                        Simpan Catatan
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
        </div>
      </DashboardShell>

      {selectedPerumahanId &&
        (() => {
          const selectedPerumahan = perumahanList.find((p) => p.id === selectedPerumahanId);
          if (!selectedPerumahan) return null;
          return (
            <SuperAdminPerumahanDetailModal
              perumahan={selectedPerumahan}
              dirUsers={dirUsersByPerumahan[selectedPerumahan.id] || []}
              invitedList={invitedList}
              accountControls={accountControls}
              adminUid={user?.uid || 'super_admin'}
              adminEmail={user?.email || undefined}
              onClose={() => setSelectedPerumahanId(null)}
            />
          );
        })()}

      {showNewPerumahanModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 dark:bg-black/75 flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-2xl max-h-[92dvh] overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 space-y-5 my-auto shadow-2xl">
            <div className="flex items-start sm:items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
              <div className="min-w-0">
                <h2 className="text-base sm:text-lg font-semibold text-slate-900 dark:text-slate-100">
                  Daftarkan Perumahan Baru (Bantuan Super Admin)
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Membuat lingkungan baru sekaligus mengundang akun Ketua RT agar warga/pengurus bisa langsung login.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowNewPerumahanModal(false)}
                className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center p-2 text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 rounded-lg cursor-pointer shrink-0"
                aria-label="Tutup"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {newPerumError && (
              <div className="p-3 text-sm text-red-800 dark:text-red-300 bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 rounded-lg">
                {newPerumError}
              </div>
            )}

            <form onSubmit={handleCreateNewPerumahan} className="space-y-4">
              <div className="space-y-3">
                <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                  1. Data Lingkungan / Perumahan
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Nama Perumahan / Cluster *
                    </label>
                    <input
                      type="text"
                      required
                      value={newPerumNama}
                      onChange={(e) => setNewPerumNama(e.target.value)}
                      placeholder="Griya Harmoni Asri"
                      className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      RT / RW *
                    </label>
                    <input
                      type="text"
                      required
                      value={newPerumRtRw}
                      onChange={(e) => setNewPerumRtRw(e.target.value)}
                      placeholder="RT 04 / RW 12"
                      className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 rounded-lg"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Kelurahan
                    </label>
                    <input
                      type="text"
                      value={newPerumKel}
                      onChange={(e) => setNewPerumKel(e.target.value)}
                      placeholder="Sukamaju"
                      className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Kecamatan
                    </label>
                    <input
                      type="text"
                      value={newPerumKec}
                      onChange={(e) => setNewPerumKec(e.target.value)}
                      placeholder="Cilodong"
                      className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Kota / Kabupaten
                    </label>
                    <input
                      type="text"
                      value={newPerumKota}
                      onChange={(e) => setNewPerumKota(e.target.value)}
                      placeholder="Depok"
                      className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 rounded-lg"
                    />
                  </div>
                </div>
              </div>

              <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                  2. Akun Awal Ketua RT / Pengurus Utama
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Nama Ketua RT *
                    </label>
                    <input
                      type="text"
                      required
                      value={newKetuaNama}
                      onChange={(e) => setNewKetuaNama(e.target.value)}
                      placeholder="Budi Santoso"
                      className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Blok / No. Rumah *
                    </label>
                    <input
                      type="text"
                      required
                      value={newKetuaRumah}
                      onChange={(e) => setNewKetuaRumah(e.target.value)}
                      placeholder="B2 / 05"
                      className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      No. KK (Opsional)
                    </label>
                    <input
                      type="text"
                      value={newKetuaNoKk}
                      onChange={(e) => setNewKetuaNoKk(e.target.value)}
                      placeholder="3276xxxxxxxxxxxx"
                      className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 rounded-lg"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      No. HP / WhatsApp
                    </label>
                    <input
                      type="tel"
                      value={newKetuaHp}
                      onChange={(e) => setNewKetuaHp(e.target.value)}
                      placeholder="0812xxxxxxxx"
                      className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Email (Google / Non-Google)
                    </label>
                    <input
                      type="email"
                      value={newKetuaEmail}
                      onChange={(e) => setNewKetuaEmail(e.target.value)}
                      placeholder="ketua@gmail.com"
                      className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      PIN Awal (Min. 6 Karakter)
                    </label>
                    <input
                      type="text"
                      required
                      minLength={6}
                      value={newKetuaPin}
                      onChange={(e) => setNewKetuaPin(e.target.value)}
                      placeholder="123456"
                      className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 rounded-lg"
                    />
                  </div>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Isi No. HP dan/atau Email. Calon Ketua RT dapat langsung login menggunakan No. HP / Email + PIN Awal di atas, atau klik Masuk dengan Akun Google jika emailnya Gmail.
                </p>
              </div>

              <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                  3. Paket &amp; Masa Aktif Awal
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Paket Awal
                    </label>
                    <select
                      value={newPerumPaket}
                      onChange={(e) => {
                        const val = e.target.value as 'trial' | 'bulanan' | 'tahunan';
                        setNewPerumPaket(val);
                        setNewPerumDurasi(
                          val === 'tahunan'
                            ? 365
                            : val === 'bulanan'
                            ? 30
                            : billingConfig.durasi_trial_hari || 30
                        );
                      }}
                      className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                    >
                      <option value="trial">Uji Coba Gratis (Trial)</option>
                      <option value="bulanan">Paket Bulanan (Aktif Langsung)</option>
                      <option value="tahunan">Paket Tahunan (Aktif Langsung)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Durasi Masa Aktif (Hari)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={1095}
                      required
                      value={newPerumDurasi}
                      onChange={(e) => setNewPerumDurasi(Math.max(1, Number(e.target.value) || 30))}
                      className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg"
                    />
                  </div>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2.5 sm:gap-3">
                <button
                  type="button"
                  onClick={() => setShowNewPerumahanModal(false)}
                  className="w-full sm:w-auto min-h-[44px] px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isBusy}
                  className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-1.5 px-5 py-2 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg disabled:opacity-50 cursor-pointer"
                >
                  {isBusy ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Menyimpan...</span>
                    </>
                  ) : (
                    <>
                      <Plus className="w-4 h-4" />
                      <span>Buat Perumahan &amp; Akun Ketua RT</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {purgeReqTarget && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 dark:bg-black/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg max-h-[92dvh] overflow-y-auto bg-white dark:bg-slate-900 border border-red-200 dark:border-red-900 rounded-2xl shadow-2xl my-auto">
            <div className="px-4 sm:px-5 py-3.5 bg-red-600 text-white flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <AlertTriangle className="w-5 h-5 shrink-0" />
                <h3 className="text-sm sm:text-base font-bold truncate">
                  Konfirmasi Hapus Total Akun &amp; Data Warga
                </h3>
              </div>
              <button
                type="button"
                disabled={isPurgingReq}
                onClick={() => setPurgeReqTarget(null)}
                className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center p-1 text-red-100 hover:text-white rounded-lg cursor-pointer shrink-0"
                aria-label="Tutup"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmPurgeRequest} className="p-4 sm:p-5 space-y-4">
              {purgeReqError && (
                <div className="p-3 bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 rounded-xl text-xs text-red-800 dark:text-red-200 break-words">
                  {purgeReqError}
                </div>
              )}

              <div className="p-3 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-700 dark:text-slate-300 space-y-1 break-words">
                <p>
                  Target Akun:{' '}
                  <strong className="text-slate-900 dark:text-slate-100">
                    {purgeReqTarget.pemohon_nama}
                  </strong>{' '}
                  ({purgeReqTarget.role})
                  {purgeReqTarget.no_rumah ? ` · Blok ${purgeReqTarget.no_rumah}` : ''}
                </p>
                <p>
                  Perumahan:{' '}
                  <strong>{purgeReqTarget.nama_perumahan || purgeReqTarget.perumahan_id}</strong>
                </p>
                <p className="font-mono text-[11px] break-all">
                  UID: {purgeReqTarget.pemohon_uid}
                  {purgeReqTarget.pemohon_email ? ` · ${purgeReqTarget.pemohon_email}` : ''}
                  {purgeReqTarget.pemohon_no_hp ? ` · ${purgeReqTarget.pemohon_no_hp}` : ''}
                </p>
              </div>

              <div className="p-3 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800/80 rounded-xl text-xs text-red-950 dark:text-red-200 space-y-1.5 leading-relaxed">
                <p className="font-semibold">
                  Tindakan ini TIDAK DAPAT DIBATALKAN dan akan menghapus permanen:
                </p>
                <ul className="list-disc pl-4 space-y-1">
                  <li>
                    Profil warga, data PII (NIK, No. KK, No. HP, Email), entri undangan, kontrol keamanan, dan pemetaan akses login dari perumahan &amp; sistem.
                  </li>
                  <li>
                    Seluruh data kiriman akun ini: pengajuan surat, laporan/aduan, sinyal SOS, bukti pembayaran iuran, tagihan iuran milik akun/KK tunggal ini, laporan bug, dan riwayat event login.
                  </li>
                  <li>
                    Akun otomatis kehilangan akses ke portal Homyx. (Untuk menghapus jejak email/HP di tingkat Firebase Authentication Console jika diperlukan, dapat dilakukan di Firebase Console &rarr; Authentication).
                  </li>
                </ul>
              </div>

              <label className="flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={purgeDeleteLogToo}
                  disabled={isPurgingReq}
                  onChange={(e) => setPurgeDeleteLogToo(e.target.checked)}
                  className="mt-0.5 w-4 h-4 accent-red-600 rounded shrink-0"
                />
                <span>
                  Hapus juga log tiket permohonan penghapusan ini setelah proses selesai (kosongkan jika ingin status permohonan tetap tercatat sebagai <strong>Selesai</strong>).
                </span>
              </label>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Ketik <span className="font-mono text-red-600 dark:text-red-400">HAPUS TOTAL</span> untuk konfirmasi *
                </label>
                <input
                  type="text"
                  required
                  disabled={isPurgingReq}
                  value={purgeConfirmText}
                  onChange={(e) => setPurgeConfirmText(e.target.value)}
                  placeholder="HAPUS TOTAL"
                  className="w-full min-h-[44px] px-3 py-2 text-xs sm:text-sm font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-xl"
                />
              </div>

              <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  disabled={isPurgingReq}
                  onClick={() => setPurgeReqTarget(null)}
                  className="w-full sm:w-auto min-h-[44px] px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-xl cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isPurgingReq || purgeConfirmText.trim().toUpperCase() !== 'HAPUS TOTAL'}
                  className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 disabled:opacity-50 rounded-xl cursor-pointer"
                >
                  {isPurgingReq ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Trash2 className="w-4 h-4" />
                  )}
                  <span>{isPurgingReq ? 'Menghapus Total...' : 'Ya, Hapus Total Akun & Data'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
