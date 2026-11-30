import { useEffect, useState, type FormEvent } from 'react';
import { collection, limit, onSnapshot, orderBy, query } from 'firebase/firestore';
import {
  Building2,
  Calculator,
  Check,
  ChevronDown,
  FileCheck2,
  KeyRound,
  Mail,
  MessageCircle,
  Phone,
  ShieldAlert,
  Wallet,
  X,
} from 'lucide-react';
import { PUBLIC_LANDING_FAQS, buildWhatsAppUrl } from '../data/faqSeedData';
import { db } from '../firebase';
import { useFirebase } from '../contexts/FirebaseContext';
import {
  registerNewPerumahan,
  registerOrSignInWithEmailPassword,
  registerOrSignInWithPhonePin,
  syntheticEmailToPhone,
} from '../services/authService';
import { calculateSubscriptionFee } from '../services/billingService';
import type { FaqPanduan } from '../types/guyub';
import { formatRupiah } from '../utils/imageCompressor';

interface LandingPageProps {
  initialMode?: 'login' | 'register' | null;
  onNavigate?: (path: string) => void;
}

export function LandingPage({ initialMode = null, onNavigate }: LandingPageProps) {
  const {
    user,
    unregisteredUser,
    billingConfig,
    authError,
    clearAuthError,
    signInGoogle,
    signInPhonePin,
    signOutUser,
    refreshProfile,
  } = useFirebase();

  const [simKk, setSimKk] = useState(120);
  const [publicFaqs, setPublicFaqs] = useState<FaqPanduan[]>(PUBLIC_LANDING_FAQS);
  const [openFaqId, setOpenFaqId] = useState<string | null>(
    PUBLIC_LANDING_FAQS[0]?.id || 'faq_warga_01'
  );

  const [modal, setModal] = useState<'login' | 'register' | null>(initialMode);
  const [loginTab, setLoginTab] = useState<'phone' | 'google'>('phone');
  const [phoneInput, setPhoneInput] = useState('');
  const [pinInput, setPinInput] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Step 1 Registration Auth options (Google | Email & Password | Nomor HP & PIN/Password)
  const [regAuthTab, setRegAuthTab] = useState<'google' | 'email' | 'phone'>('google');
  const [regEmailMode, setRegEmailMode] = useState<'register' | 'login'>('register');
  const [regPhoneMode, setRegPhoneMode] = useState<'register' | 'login'>('register');
  const [regEmailInput, setRegEmailInput] = useState('');
  const [regEmailPasswordInput, setRegEmailPasswordInput] = useState('');
  const [regPhoneInput, setRegPhoneInput] = useState('');
  const [regPhonePinInput, setRegPhonePinInput] = useState('');

  // Registration form for new Perumahan (30-day trial)
  const [namaPerumahan, setNamaPerumahan] = useState('');
  const [rtRw, setRtRw] = useState('RT 01 / RW 01');
  const [kelurahan, setKelurahan] = useState('');
  const [kecamatan, setKecamatan] = useState('');
  const [kota, setKota] = useState('');
  const [namaKetua, setNamaKetua] = useState('');
  const [noRumah, setNoRumah] = useState('A1 / 01');
  const [noHpKetua, setNoHpKetua] = useState('');

  useEffect(() => {
    if (user) {
      setNamaKetua((prev) => prev || user.displayName || '');
      const phoneFromEmail = syntheticEmailToPhone(user.email || '');
      if (phoneFromEmail) {
        setNoHpKetua((prev) => prev || phoneFromEmail);
      }
    }
  }, [user]);

  useEffect(() => {
    const q = query(collection(db, 'faq_panduan'), orderBy('urutan', 'asc'), limit(50));
    const unsub = onSnapshot(
      q,
      (snap) => {
        if (!snap.empty) {
          const items = snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<FaqPanduan, 'id'>) }))
            .filter((item) => item.target_role !== 'admin_guyub');
          if (items.length > 0) {
            setPublicFaqs(items.slice(0, 12));
          }
        }
      },
      () => {
        // Use fallback FAQs if collection empty or restricted
      }
    );
    return () => unsub();
  }, []);

  const waAdminUrl = buildWhatsAppUrl(
    billingConfig.whatsapp_admin_pusat,
    'Halo Admin Pusat Homyx, saya ingin bertanya mengenai pendaftaran atau penggunaan aplikasi Homyx.'
  );

  const simMonthly = calculateSubscriptionFee(simKk, 'bulanan', billingConfig);
  const simYearly = calculateSubscriptionFee(simKk, 'tahunan', billingConfig);

  const handleGoogleLogin = async () => {
    setFormError(null);
    clearAuthError();
    setIsSubmitting(true);
    try {
      await signInGoogle();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Gagal masuk dengan Google.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handlePhoneLogin = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    clearAuthError();
    setIsSubmitting(true);
    try {
      await signInPhonePin(phoneInput, pinInput);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Gagal masuk dengan Nomor HP / Email & PIN.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRegEmailAuth = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    clearAuthError();
    setIsSubmitting(true);
    try {
      await registerOrSignInWithEmailPassword(regEmailInput, regEmailPasswordInput, regEmailMode);
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Gagal autentikasi dengan Email & Password.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRegPhoneAuth = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    clearAuthError();
    setIsSubmitting(true);
    try {
      const { normalizedPhone } = await registerOrSignInWithPhonePin(
        regPhoneInput,
        regPhonePinInput,
        regPhoneMode
      );
      setNoHpKetua((prev) => prev || normalizedPhone);
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Gagal autentikasi dengan Nomor HP & PIN/Password.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRegisterPerumahan = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) {
      setFormError(
        'Silakan lakukan autentikasi terlebih dahulu (Google, Email, atau Nomor HP) sebelum mendaftarkan lingkungan.'
      );
      return;
    }
    setFormError(null);
    setIsSubmitting(true);
    try {
      const phoneFromEmail = syntheticEmailToPhone(user.email || '');
      const effectivePhone = noHpKetua.trim() || phoneFromEmail || '';
      await registerNewPerumahan(user, {
        nama_perumahan: namaPerumahan,
        rt_rw: rtRw,
        kelurahan,
        kecamatan,
        kota,
        nama_ketua: namaKetua || user.displayName || 'Ketua RT',
        no_rumah: noRumah,
        no_hp: effectivePhone,
        trial_days: billingConfig.durasi_trial_hari || 30,
      });
      await refreshProfile();
      setModal(null);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Gagal mendaftarkan perumahan.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Top Bar: 3-zone contract */}
      <header className="sticky top-0 z-20 bg-white border-b border-slate-200 px-4 sm:px-8 h-16 flex items-center justify-between gap-8">
        <a href="#top" className="text-xl font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
          Homyx
        </a>

        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
          <a href="#fitur" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
            Fitur Utama
          </a>
          <a href="#harga" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
            Harga & Simulasi
          </a>
          <a href="#faq" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
            Bantuan & FAQ
          </a>
        </nav>

        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => {
              setFormError(null);
              setModal('login');
            }}
            className="px-4 py-2 text-sm font-medium text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Masuk ke Portal Warga
          </button>
        </div>
      </header>

      {/* Unregistered signed-in prompt */}
      {user && unregisteredUser && (
        <div className="bg-amber-50 border-b border-amber-200 px-4 sm:px-8 py-3">
          <div className="max-w-6xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <p className="text-sm text-amber-900">
              Akun <span className="font-semibold">{user.email}</span> belum terdaftar di perumahan mana pun. Jika Anda Ketua RT/Pengurus baru, daftarkan lingkungan Anda atau hubungi pengurus setempat.
            </p>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setModal('register')}
                className="px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 cursor-pointer"
              >
                Daftarkan Lingkungan Baru
              </button>
              <button
                type="button"
                onClick={() => void signOutUser()}
                className="px-3.5 py-2 text-xs font-medium text-amber-900 bg-white border border-amber-300 rounded-lg hover:bg-amber-100 cursor-pointer"
              >
                Keluar Akun
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Hero Section */}
      <section id="top" className="bg-white border-b border-slate-200">
        <div className="max-w-6xl mx-auto px-4 sm:px-8 py-14 sm:py-20 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
          <div className="lg:col-span-7 space-y-6">
            <p className="text-sm font-medium text-emerald-700">
              Platform Manajemen Warga & RT/RW Multi-Perumahan
            </p>
            <h1 className="text-3xl sm:text-5xl font-bold tracking-tight text-slate-900 leading-tight text-balance">
              Administrasi warga, kas transparan, dan keamanan lingkungan dalam satu portal sederhana.
            </h1>
            <p className="text-base sm:text-lg text-slate-600 leading-relaxed max-w-2xl">
              Dirancang khusus agar mudah dipakai warga maupun pengurus RT/RW. Kelola iuran bulanan, laporan kas real-time, surat pengantar PDF berstempel, CCTV lingkungan, dan tombol darurat SOS.
            </p>
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => {
                  setFormError(null);
                  setModal('register');
                }}
                className="px-6 py-3.5 text-sm font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 transition-colors cursor-pointer text-center"
              >
                Coba Gratis {billingConfig.durasi_trial_hari} Hari (Daftar Lingkungan Baru)
              </button>
              <button
                type="button"
                onClick={() => {
                  setFormError(null);
                  setModal('login');
                }}
                className="px-6 py-3.5 text-sm font-semibold text-slate-900 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer text-center"
              >
                Masuk ke Portal Warga
              </button>
            </div>
            <div className="pt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
              <span>Isolasi Data per Perumahan</span>
              <span aria-hidden="true">·</span>
              <span>Tanpa Kode Undangan Rumit</span>
              <span aria-hidden="true">·</span>
              <span>Audit Kas & Soft-Delete Anti-Hilang</span>
            </div>
          </div>

          <div className="lg:col-span-5 bg-slate-50 border border-slate-200 rounded-xl p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-slate-200 pb-4">
              <div>
                <p className="text-xs text-slate-500">Ringkasan Biaya Terbuka</p>
                <p className="text-lg font-semibold text-slate-900">Hitung Estimasi Iuran Perumahaan</p>
              </div>
              <Calculator className="w-5 h-5 text-emerald-700" />
            </div>
            <div>
              <div className="flex items-center justify-between text-sm mb-2">
                <label htmlFor="hero-kk" className="font-medium text-slate-700">
                  Jumlah Rumah / KK Aktif
                </label>
                <span className="font-mono tabular-nums font-semibold text-slate-900">
                  {simKk} KK
                </span>
              </div>
              <input
                id="hero-kk"
                type="range"
                min={10}
                max={1000}
                step={5}
                value={simKk}
                onChange={(e) => setSimKk(Number(e.target.value))}
                className="w-full accent-emerald-700 cursor-pointer"
              />
            </div>
            <div className="grid grid-cols-2 gap-4 pt-2">
              <div className="bg-white border border-slate-200 rounded-lg p-4">
                <p className="text-xs text-slate-500">Paket Bulanan</p>
                <p className="mt-1 text-lg font-bold font-mono tabular-nums text-slate-900">
                  {formatRupiah(simMonthly.totalTagihan)}
                </p>
                <p className="mt-0.5 text-xs text-slate-500 font-mono tabular-nums">
                  {formatRupiah(billingConfig.harga_per_kk_bulanan)} / KK / bln
                </p>
              </div>
              <div className="bg-white border border-emerald-300 rounded-lg p-4">
                <p className="text-xs text-emerald-700 font-medium">Paket Tahunan (Hemat)</p>
                <p className="mt-1 text-lg font-bold font-mono tabular-nums text-slate-900">
                  {formatRupiah(simYearly.totalTagihan)}
                </p>
                <p className="mt-0.5 text-xs text-slate-500 font-mono tabular-nums">
                  {formatRupiah(billingConfig.harga_per_kk_tahunan)} / KK / thn
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Core Features */}
      <section id="fitur" className="max-w-6xl mx-auto w-full px-4 sm:px-8 py-14 space-y-8">
        <div className="max-w-2xl">
          <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
            Fitur lengkap yang siap dipakai seluruh peran di perumahan
          </h2>
          <p className="mt-2 text-base text-slate-600">
            Dari warga, satpam gerbang, bendahara, sekretaris, hingga ketua RT memiliki akses yang tepat sesuai tanggung jawab masing-masing.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-emerald-700">01. Keuangan & Kas</span>
              <Wallet className="w-5 h-5 text-slate-400" />
            </div>
            <h3 className="text-lg font-semibold text-slate-900">
              Transparansi Iuran & Kas Real-Time
            </h3>
            <p className="text-sm text-slate-600 leading-relaxed">
              Warga bayar iuran cukup lewat 1 tombol besar. Pengurus punya matriks 12 bulan, kasir bayar tunai langsung di tabel, pembatalan transaksi ber-alasan (void), dan proteksi audit 24 jam.
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-emerald-700">02. Keamanan Gerbang</span>
              <ShieldAlert className="w-5 h-5 text-slate-400" />
            </div>
            <h3 className="text-lg font-semibold text-slate-900">
              Tombol Darurat (SOS) & Pantauan CCTV
            </h3>
            <p className="text-sm text-slate-600 leading-relaxed">
              Sinyal SOS darurat langsung memicu banner merah real-time untuk satpam dan pengurus dengan jeda anti-spam 10 menit per rumah. CCTV mendukung live stream hemat kuota.
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-emerald-700">03. Administrasi RT/RW</span>
              <FileCheck2 className="w-5 h-5 text-slate-400" />
            </div>
            <h3 className="text-lg font-semibold text-slate-900">
              Surat Pengantar Digital PDF Berstempel
            </h3>
            <p className="text-sm text-slate-600 leading-relaxed">
              Warga mengajukan surat dari rumah, Ketua RT/Sekretaris menyetujui dengan penomoran otomatis anti-bentrok, dan surat siap cetak PDF A4 lengkap dengan kop & stempel RT.
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-emerald-700">04. Tata Kelola Warga</span>
              <Building2 className="w-5 h-5 text-slate-400" />
            </div>
            <h3 className="text-lg font-semibold text-slate-900">
              Info &amp; Pengumuman, Surat-Menyurat &amp; Serah Terima Jabatan
            </h3>
            <p className="text-sm text-slate-600 leading-relaxed">
              Dilengkapi import warga via Excel &amp; CSV anti-dobel, template surat otomatis, pemisahan penghuni lama vs baru, soft-delete anti-hilang, serta ekspor backup data warga kapan saja.
            </p>
          </div>
        </div>
      </section>

      {/* Pricing & Interactive Simulator */}
      <section id="harga" className="bg-white border-y border-slate-200 py-14">
        <div className="max-w-6xl mx-auto px-4 sm:px-8 space-y-8">
          <div className="max-w-2xl">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
              Harga adil berbasis jumlah KK aktif
            </h2>
            <p className="mt-2 text-base text-slate-600">
              Lingkungan kecil maupun komplek besar membayar sesuai jumlah rumah aktif. Tidak ada biaya tersembunyi.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="border border-slate-200 rounded-xl p-6 flex flex-col justify-between bg-slate-50">
              <div>
                <p className="text-sm font-semibold text-slate-900">Paket Uji Coba (Trial)</p>
                <p className="mt-2 text-3xl font-bold font-mono tabular-nums text-slate-900">
                  Gratis
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Berlaku penuh {billingConfig.durasi_trial_hari} hari pertama
                </p>
                <ul className="mt-5 space-y-2.5 text-sm text-slate-700">
                  <li className="flex items-start gap-2">
                    <Check className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                    <span>Seluruh Fitur Aktif</span>
                  </li>
                </ul>
              </div>
              <button
                type="button"
                onClick={() => setModal('register')}
                className="mt-6 w-full py-2.5 px-4 text-sm font-semibold text-slate-900 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                Mulai Uji Coba Gratis
              </button>
            </div>

            <div className="border border-slate-200 rounded-xl p-6 flex flex-col justify-between bg-white">
              <div>
                <p className="text-sm font-semibold text-slate-900">Paket Bulanan</p>
                <p className="mt-2 text-3xl font-bold font-mono tabular-nums text-slate-900">
                  {formatRupiah(billingConfig.harga_per_kk_bulanan)}
                </p>
                <p className="mt-1 text-xs text-slate-500">per KK aktif / bulan</p>
                <ul className="mt-5 space-y-2.5 text-sm text-slate-700">
                  <li className="flex items-start gap-2">
                    <Check className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                    <span>Tagihan fleksibel sesuai KK aktif perumahan</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Check className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                    <span>Perpanjangan 30 hari otomatis setelah verifikasi</span>
                  </li>
                </ul>
              </div>
              <div className="mt-6 pt-4 border-t border-slate-100 text-xs text-slate-600 flex items-center justify-between">
                <span>Estimasi {simKk} KK:</span>
                <span className="font-mono tabular-nums font-semibold text-slate-900">
                  {formatRupiah(simMonthly.totalTagihan)}/bln
                </span>
              </div>
            </div>

            <div className="border-2 border-emerald-700 rounded-xl p-6 flex flex-col justify-between bg-white">
              <div>
                <p className="text-sm font-semibold text-emerald-700">Paket Tahunan</p>
                <p className="mt-2 text-3xl font-bold font-mono tabular-nums text-slate-900">
                  {formatRupiah(billingConfig.harga_per_kk_tahunan)}
                </p>
                <p className="mt-1 text-xs text-slate-500">per KK aktif / tahun (hemat 2 bulan)</p>
                <ul className="mt-5 space-y-2.5 text-sm text-slate-700">
                  <li className="flex items-start gap-2">
                    <Check className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                    <span>Perpanjangan langsung 365 hari penuh</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Check className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                    <span>Prioritas dukungan migrasi data CSV warga</span>
                  </li>
                </ul>
              </div>
              <div className="mt-6 pt-4 border-t border-slate-100 text-xs text-slate-600 flex items-center justify-between">
                <span>Estimasi {simKk} KK:</span>
                <span className="font-mono tabular-nums font-semibold text-emerald-700">
                  {formatRupiah(simYearly.totalTagihan)}/thn
                </span>
              </div>
            </div>
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-xl p-6 flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div className="space-y-1">
              <h3 className="text-base font-semibold text-slate-900">
                Simulasi Biaya Lingkungan Anda
              </h3>
              <p className="text-sm text-slate-600">
                Masukkan jumlah KK aktif di RT/RW Anda untuk melihat total biaya berlangganan.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-4">
              <label className="flex items-center gap-2 text-sm text-slate-700">
                <span>Jumlah KK:</span>
                <input
                  type="number"
                  min={1}
                  max={5000}
                  value={simKk}
                  onChange={(e) => setSimKk(Math.max(1, Number(e.target.value) || 1))}
                  className="w-24 px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg"
                />
              </label>
              <div className="text-sm">
                <span className="text-slate-500">Bulanan: </span>
                <span className="font-mono tabular-nums font-semibold text-slate-900">
                  {formatRupiah(simMonthly.totalTagihan)}
                </span>
                <span className="mx-2 text-slate-300">|</span>
                <span className="text-slate-500">Tahunan: </span>
                <span className="font-mono tabular-nums font-semibold text-emerald-700">
                  {formatRupiah(simYearly.totalTagihan)}
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Public FAQ */}
      <section id="faq" className="max-w-4xl mx-auto w-full px-4 sm:px-8 py-14 space-y-6">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900">
            Pertanyaan yang Sering Diajukan
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Panduan cepat penggunaan Homyx untuk warga dan pengurus RT/RW.
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-200">
          {publicFaqs.map((faq) => {
            const isOpen = openFaqId === faq.id;
            const roleLabel =
              faq.target_role === 'satpam'
                ? 'Satpam'
                : faq.target_role === 'pengurus'
                ? 'Pengurus'
                : 'Warga';
            return (
              <div key={faq.id}>
                <button
                  type="button"
                  onClick={() => setOpenFaqId(isOpen ? null : faq.id)}
                  className="w-full px-6 py-4 flex items-center justify-between gap-4 text-left cursor-pointer hover:bg-slate-50"
                >
                  <div>
                    <p className="text-xs text-slate-500">
                      {roleLabel} · {faq.kategori}
                    </p>
                    <p className="text-sm sm:text-base font-semibold text-slate-900 mt-0.5">
                      {faq.pertanyaan}
                    </p>
                  </div>
                  <ChevronDown
                    className={`w-5 h-5 text-slate-400 shrink-0 transition-transform ${
                      isOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>
                {isOpen && (
                  <div className="px-6 pb-5 text-sm text-slate-600 leading-relaxed">
                    {faq.jawaban}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Masih Butuh Bantuan? WhatsApp Card */}
        <div className="bg-white border border-emerald-200 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h3 className="text-base font-semibold text-slate-900">Masih Butuh Bantuan?</h3>
            <p className="text-sm text-slate-600">
              Tim Customer Support Homyx siap membantu pendaftaran lingkungan baru, migrasi data Excel/CSV, maupun kendala login.
            </p>
          </div>
          {waAdminUrl ? (
            <a
              href={waAdminUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors shrink-0"
            >
              <MessageCircle className="w-4 h-4" />
              <span>Hubungi WhatsApp Admin Pusat</span>
            </a>
          ) : (
            <span className="text-xs text-slate-500">
              Nomor WhatsApp Admin Pusat belum diatur di konsol Super Admin.
            </span>
          )}
        </div>
      </section>

      {/* Quiet Footer */}
      <footer className="mt-auto bg-white border-t border-slate-200 px-4 sm:px-8 py-8">
        <div className="max-w-6xl mx-auto flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-sm text-slate-600">
          <div>
            <span className="font-semibold text-slate-900">Homyx</span>
            <span aria-hidden="true" className="mx-2">·</span>
            <span>Manajemen Warga & Perumahan Multi-Tenant</span>
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
            <a
              href="/privacy-policy"
              onClick={(e) => {
                e.preventDefault();
                if (onNavigate) {
                  onNavigate('/privacy-policy');
                } else {
                  window.history.pushState({}, '', '/privacy-policy');
                  window.dispatchEvent(new PopStateEvent('popstate'));
                }
              }}
              className="font-medium text-slate-600 hover:text-emerald-700 hover:underline whitespace-nowrap"
            >
              Kebijakan Privasi
            </a>
            <span aria-hidden="true" className="text-slate-300">·</span>
            <a
              href="/terms-of-service"
              onClick={(e) => {
                e.preventDefault();
                if (onNavigate) {
                  onNavigate('/terms-of-service');
                } else {
                  window.history.pushState({}, '', '/terms-of-service');
                  window.dispatchEvent(new PopStateEvent('popstate'));
                }
              }}
              className="font-medium text-slate-600 hover:text-emerald-700 hover:underline whitespace-nowrap"
            >
              Syarat &amp; Ketentuan
            </a>
            <span aria-hidden="true" className="text-slate-300">·</span>
            <span>Kontak Admin Homyx: {(billingConfig.email_admin_pusat || '').trim() || 'halo@homyx.id'}</span>
            <span aria-hidden="true">·</span>
            <span>© {new Date().getFullYear()} Homyx</span>
          </div>
        </div>
      </footer>

      {/* Login Modal */}
      {modal === 'login' && (
        <div
          className="fixed inset-0 z-40 bg-slate-900/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h2 className="text-lg font-semibold text-slate-900">Masuk ke Portal Warga</h2>
              <button
                type="button"
                onClick={() => setModal(null)}
                className="p-2 text-slate-400 hover:text-slate-900 rounded-lg cursor-pointer"
                aria-label="Tutup"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => {
                  setLoginTab('phone');
                  setFormError(null);
                }}
                className={`py-2 text-sm font-medium rounded-md transition-colors cursor-pointer ${
                  loginTab === 'phone' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                Nomor HP / Email & PIN
              </button>
              <button
                type="button"
                onClick={() => {
                  setLoginTab('google');
                  setFormError(null);
                }}
                className={`py-2 text-sm font-medium rounded-md transition-colors cursor-pointer ${
                  loginTab === 'google' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                Akun Google
              </button>
            </div>

            {(formError || authError) && (
              <div className="p-3 text-sm text-red-800 bg-red-50 border border-red-200 rounded-lg">
                {formError || authError}
              </div>
            )}

            {loginTab === 'google' ? (
              <div className="space-y-4">
                <p className="text-sm text-slate-600 leading-relaxed">
                  Gunakan akun Google (<span className="font-mono">@gmail.com</span>) yang sudah didaftarkan pengurus RT/RW, atau masuk sebagai Admin Homyx / Pendaftar Lingkungan Baru.
                </p>
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => void handleGoogleLogin()}
                  className="w-full py-3 px-4 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 transition-colors cursor-pointer"
                >
                  {isSubmitting ? 'Memproses...' : 'Masuk dengan Google'}
                </button>
              </div>
            ) : (
              <form onSubmit={handlePhoneLogin} className="space-y-4">
                <p className="text-xs text-slate-500">
                  Khusus warga yang Nomor HP atau Email-nya (Yahoo, Outlook, iCloud, email kantor, dll.) sudah didaftarkan pengurus RT/RW. PIN awal standar dari pengurus (misal: <span className="font-mono">123456</span>).
                </p>
                <div>
                  <label htmlFor="login-hp" className="block text-sm font-medium text-slate-700 mb-1">
                    Nomor HP atau Email
                  </label>
                  <div className="relative">
                    <Phone className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      id="login-hp"
                      type="text"
                      required
                      value={phoneInput}
                      onChange={(e) => setPhoneInput(e.target.value)}
                      placeholder="0812xxxx atau budi@yahoo.com"
                      className="w-full pl-9 pr-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                    />
                  </div>
                </div>
                <div>
                  <label htmlFor="login-pin" className="block text-sm font-medium text-slate-700 mb-1">
                    PIN (6 digit)
                  </label>
                  <div className="relative">
                    <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      id="login-pin"
                      type="password"
                      required
                      minLength={6}
                      value={pinInput}
                      onChange={(e) => setPinInput(e.target.value)}
                      placeholder="••••••"
                      className="w-full pl-9 pr-3 py-2.5 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="w-full py-3 px-4 text-sm font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-50 transition-colors cursor-pointer"
                >
                  {isSubmitting ? 'Memverifikasi...' : 'Masuk dengan No. HP / Email & PIN'}
                </button>
              </form>
            )}

            {waAdminUrl && (
              <div className="pt-3 border-t border-slate-200 flex items-center justify-between gap-2 text-xs">
                <span className="text-slate-500">Butuh bantuan login atau pendaftaran?</span>
                <a
                  href={waAdminUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-semibold text-emerald-700 hover:text-emerald-800 hover:underline shrink-0"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  <span>WhatsApp Admin Pusat</span>
                </a>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Register New Perumahan Modal */}
      {modal === 'register' && (
        <div
          className="fixed inset-0 z-40 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg bg-white border border-slate-200 rounded-xl p-6 space-y-5 my-8">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">
                  Daftar Lingkungan Baru (Gratis {billingConfig.durasi_trial_hari} Hari)
                </h2>
                <p className="text-xs text-slate-500">
                  Anda akan terdaftar sebagai Ketua RT pengelola utama lingkungan.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModal(null)}
                className="p-2 text-slate-400 hover:text-slate-900 rounded-lg cursor-pointer"
                aria-label="Tutup"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {(formError || authError) && (
              <div className="p-3 text-sm text-red-800 bg-red-50 border border-red-200 rounded-lg">
                {formError || authError}
              </div>
            )}

            {!user ? (
              <div className="space-y-4 py-1">
                <div className="space-y-1">
                  <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700">
                    Langkah 1 dari 2 · Autentikasi Akun Pengurus
                  </p>
                  <p className="text-sm text-slate-600">
                    Pilih salah satu dari 3 metode di bawah untuk menghubungkan akun Ketua RT / Pengurus sebelum mengisi data lingkungan.
                  </p>
                </div>

                {/* 3 Metode Pendaftaran Tab Selector */}
                <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-lg">
                  <button
                    type="button"
                    onClick={() => {
                      setRegAuthTab('google');
                      setFormError(null);
                      clearAuthError();
                    }}
                    className={`py-2 px-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                      regAuthTab === 'google'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    1. Akun Google
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setRegAuthTab('email');
                      setFormError(null);
                      clearAuthError();
                    }}
                    className={`py-2 px-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                      regAuthTab === 'email'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    2. Email & Password
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setRegAuthTab('phone');
                      setFormError(null);
                      clearAuthError();
                    }}
                    className={`py-2 px-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                      regAuthTab === 'phone'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    3. No. HP & PIN
                  </button>
                </div>

                {/* Tab 1: Akun Google */}
                {regAuthTab === 'google' && (
                  <div className="space-y-3 pt-1">
                    <p className="text-xs text-slate-500">
                      Hubungkan akun Google (<span className="font-mono">@gmail.com</span>) dalam 1 klik untuk langsung lanjut ke pengisian data perumahan.
                    </p>
                    <button
                      type="button"
                      disabled={isSubmitting}
                      onClick={() => void handleGoogleLogin()}
                      className="w-full py-3 px-4 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                    >
                      {isSubmitting ? 'Menghubungkan...' : 'Hubungkan Akun Google'}
                    </button>
                  </div>
                )}

                {/* Tab 2: Email & Password (Semua Provider Email) */}
                {regAuthTab === 'email' && (
                  <form onSubmit={handleRegEmailAuth} className="space-y-3 pt-1">
                    <p className="text-xs text-slate-500">
                      Gunakan alamat email apa saja (Gmail, Yahoo, Outlook, iCloud, atau email kantor) dengan password minimal 6 karakter.
                    </p>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Alamat Email
                      </label>
                      <div className="relative">
                        <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="email"
                          required
                          value={regEmailInput}
                          onChange={(e) => setRegEmailInput(e.target.value)}
                          placeholder="ketuart@yahoo.com atau pengurus@outlook.com"
                          className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Password (minimal 6 karakter)
                      </label>
                      <div className="relative">
                        <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="password"
                          required
                          minLength={6}
                          value={regEmailPasswordInput}
                          onChange={(e) => setRegEmailPasswordInput(e.target.value)}
                          placeholder="Minimal 6 karakter"
                          className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg"
                        />
                      </div>
                    </div>
                    <button
                      type="submit"
                      disabled={isSubmitting}
                      className="w-full py-3 px-4 text-sm font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
                    >
                      {isSubmitting
                        ? 'Memproses...'
                        : regEmailMode === 'register'
                        ? 'Daftar Email & Lanjut ke Langkah 2'
                        : 'Masuk Email & Lanjut ke Langkah 2'}
                    </button>
                    <div className="text-center pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setRegEmailMode((prev) => (prev === 'register' ? 'login' : 'register'));
                          setFormError(null);
                        }}
                        className="text-xs font-medium text-emerald-700 hover:underline cursor-pointer"
                      >
                        {regEmailMode === 'register'
                          ? 'Sudah punya akun? Masuk'
                          : 'Belum punya akun? Daftar baru'}
                      </button>
                    </div>
                  </form>
                )}

                {/* Tab 3: Nomor HP & PIN/Password (Gratis Tanpa Biaya SMS) */}
                {regAuthTab === 'phone' && (
                  <form onSubmit={handleRegPhoneAuth} className="space-y-3 pt-1">
                    <p className="text-xs text-slate-500">
                      Daftar menggunakan Nomor WhatsApp/HP aktif & PIN/Password (gratis tanpa biaya SMS). Nomor HP Anda akan disimpan otomatis ke profil pengurus.
                    </p>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Nomor WhatsApp / HP
                      </label>
                      <div className="relative">
                        <Phone className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="tel"
                          required
                          value={regPhoneInput}
                          onChange={(e) => setRegPhoneInput(e.target.value)}
                          placeholder="0812xxxxxxxx"
                          className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Password / PIN (minimal 6 karakter)
                      </label>
                      <div className="relative">
                        <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="password"
                          required
                          minLength={6}
                          value={regPhonePinInput}
                          onChange={(e) => setRegPhonePinInput(e.target.value)}
                          placeholder="Minimal 6 digit/karakter"
                          className="w-full pl-9 pr-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                        />
                      </div>
                    </div>
                    <button
                      type="submit"
                      disabled={isSubmitting}
                      className="w-full py-3 px-4 text-sm font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
                    >
                      {isSubmitting
                        ? 'Memproses...'
                        : regPhoneMode === 'register'
                        ? 'Daftar Nomor HP & Lanjut ke Langkah 2'
                        : 'Masuk Nomor HP & Lanjut ke Langkah 2'}
                    </button>
                    <div className="text-center pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setRegPhoneMode((prev) => (prev === 'register' ? 'login' : 'register'));
                          setFormError(null);
                        }}
                        className="text-xs font-medium text-emerald-700 hover:underline cursor-pointer"
                      >
                        {regPhoneMode === 'register'
                          ? 'Nomor HP sudah terdaftar? Masuk'
                          : 'Belum terdaftar? Buat akun dengan Nomor HP'}
                      </button>
                    </div>
                  </form>
                )}
              </div>
            ) : (
              <form onSubmit={handleRegisterPerumahan} className="space-y-4">
                <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg flex items-center justify-between gap-2 text-xs text-emerald-950">
                  <div>
                    <span className="font-semibold text-emerald-800">Langkah 2 dari 2 · </span>
                    <span>
                      Terautentikasi sebagai:{' '}
                      <span className="font-semibold">
                        {syntheticEmailToPhone(user.email || '')
                          ? `No. HP ${syntheticEmailToPhone(user.email || '')}`
                          : user.email}
                      </span>
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void signOutUser()}
                    className="text-xs font-semibold text-emerald-800 hover:underline shrink-0 cursor-pointer"
                  >
                    Ganti Akun
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Nama Perumahan / Cluster
                    </label>
                    <input
                      type="text"
                      required
                      value={namaPerumahan}
                      onChange={(e) => setNamaPerumahan(e.target.value)}
                      placeholder="Griya Harmoni Asri"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      RT / RW
                    </label>
                    <input
                      type="text"
                      required
                      value={rtRw}
                      onChange={(e) => setRtRw(e.target.value)}
                      placeholder="RT 04 / RW 12"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Kelurahan</label>
                    <input
                      type="text"
                      required
                      value={kelurahan}
                      onChange={(e) => setKelurahan(e.target.value)}
                      placeholder="Sukamaju"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Kecamatan</label>
                    <input
                      type="text"
                      required
                      value={kecamatan}
                      onChange={(e) => setKecamatan(e.target.value)}
                      placeholder="Cilodong"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Kota / Kab.</label>
                    <input
                      type="text"
                      required
                      value={kota}
                      onChange={(e) => setKota(e.target.value)}
                      placeholder="Depok"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Nama Ketua RT
                    </label>
                    <input
                      type="text"
                      required
                      value={namaKetua}
                      onChange={(e) => setNamaKetua(e.target.value)}
                      placeholder="Budi Santoso"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Blok / No. Rumah
                    </label>
                    <input
                      type="text"
                      required
                      value={noRumah}
                      onChange={(e) => setNoRumah(e.target.value)}
                      placeholder="B2 / 05"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      No. HP Pengurus
                    </label>
                    <input
                      type="tel"
                      required
                      value={noHpKetua}
                      onChange={(e) => setNoHpKetua(e.target.value)}
                      placeholder="0812xxxx"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>

                <div className="pt-2 flex items-center justify-end gap-3">
                  <button
                    type="button"
                    onClick={() => setModal(null)}
                    className="px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-100 rounded-lg cursor-pointer"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="px-5 py-2.5 text-sm font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
                  >
                    {isSubmitting ? 'Menyiapkan Lingkungan...' : 'Aktifkan Uji Coba Gratis'}
                  </button>
                </div>
              </form>
            )}

            <div className="pt-4 border-t border-slate-200 text-center text-xs text-slate-500 leading-relaxed">
              Dengan mendaftar, Anda menyetujui{' '}
              <a
                href="/terms-of-service"
                onClick={(e) => {
                  e.preventDefault();
                  setModal(null);
                  if (onNavigate) {
                    onNavigate('/terms-of-service');
                  } else {
                    window.history.pushState({}, '', '/terms-of-service');
                    window.dispatchEvent(new PopStateEvent('popstate'));
                  }
                }}
                className="font-semibold text-emerald-700 hover:text-emerald-800 hover:underline"
              >
                Syarat &amp; Ketentuan
              </a>{' '}
              serta{' '}
              <a
                href="/privacy-policy"
                onClick={(e) => {
                  e.preventDefault();
                  setModal(null);
                  if (onNavigate) {
                    onNavigate('/privacy-policy');
                  } else {
                    window.history.pushState({}, '', '/privacy-policy');
                    window.dispatchEvent(new PopStateEvent('popstate'));
                  }
                }}
                className="font-semibold text-emerald-700 hover:text-emerald-800 hover:underline"
              >
                Kebijakan Privasi
              </a>{' '}
              Homyx.
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
