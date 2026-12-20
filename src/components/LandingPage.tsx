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
import { ThemeToggleButton, useTheme } from '../contexts/ThemeContext';
import {
  registerNewPerumahan,
  registerOrSignInWithEmailPassword,
  registerOrSignInWithPhonePin,
  requestEmailPinReset,
  syntheticEmailToPhone,
} from '../services/authService';
import { calculateSubscriptionFee } from '../services/billingService';
import type { FaqPanduan } from '../types/guyub';
import { formatRupiah } from '../utils/imageCompressor';
import clusterHeroImg from '../assets/images/hero_modern_cluster_1796055543957.jpg';
import { isAndroidPlayStoreCompanionMode } from '../utils/playStoreMode';
import { HomyxLogo } from './HomyxLogo';
import { PWAInstallButton } from './PWAInstallButton';

interface LandingPageProps {
  initialMode?: 'login' | 'register' | null;
  onNavigate?: (path: string) => void;
}

export function LandingPage({ initialMode = null, onNavigate }: LandingPageProps) {
  const { isDark } = useTheme();
  const isPlayStoreCompanion = isAndroidPlayStoreCompanionMode();
  const {
    user,
    unregisteredUser,
    billingConfig,
    authError,
    accountRestrictionNotice,
    clearAuthError,
    clearAccountRestrictionNotice,
    signInGoogle,
    signInPhonePin,
    signOutUser,
    refreshProfile,
  } = useFirebase();

  const [simKk, setSimKk] = useState(120);
  const [clusterImgFailed, setClusterImgFailed] = useState(false);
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
  const [showForgotPin, setShowForgotPin] = useState(false);
  const [forgotEmailInput, setForgotEmailInput] = useState('');
  const [forgotSuccess, setForgotSuccess] = useState<string | null>(null);
  const [forgotError, setForgotError] = useState<string | null>(null);
  const [isSendingReset, setIsSendingReset] = useState(false);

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

  const handleForgotEmailReset = async (e: FormEvent) => {
    e.preventDefault();
    setForgotError(null);
    setForgotSuccess(null);
    setIsSendingReset(true);
    try {
      await requestEmailPinReset(forgotEmailInput);
      setForgotSuccess(
        'Jika email tersebut terdaftar dengan PIN/Kata Sandi, tautan reset telah dikirim ke kotak masuk (periksa juga folder Spam).'
      );
    } catch (err) {
      setForgotError(err instanceof Error ? err.message : 'Gagal mengirim tautan reset ke email.');
    } finally {
      setIsSendingReset(false);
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
    <div className="min-h-screen overflow-x-clip bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col">
      {/* Top Bar: 3-zone contract */}
      <header className="sticky top-0 z-20 bg-white/95 dark:bg-slate-900/95 backdrop-blur-sm border-b border-slate-200 dark:border-slate-800 px-3 sm:px-8 h-14 sm:h-16 flex items-center justify-between gap-2 sm:gap-6">
        <a href="#top" className="inline-flex items-center min-h-[44px] sm:min-h-[36px] whitespace-nowrap shrink-0">
          <HomyxLogo
            variant={isDark ? 'dark' : 'light'}
            size={22}
            wordmarkClassName="text-base sm:text-xl font-bold tracking-tight text-slate-900 dark:text-white"
          />
        </a>

        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600 dark:text-slate-300">
          <a
            href="#fitur"
            className="hover:text-slate-900 dark:hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
          >
            Fitur Utama
          </a>
          {!isPlayStoreCompanion && (
            <a
              href="#harga"
              className="hover:text-slate-900 dark:hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Harga & Simulasi
            </a>
          )}
          <a
            href="#faq"
            className="hover:text-slate-900 dark:hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
          >
            Bantuan & FAQ
          </a>
        </nav>

        <div className="flex items-center gap-1.5 sm:gap-2.5 min-w-0 shrink-0">
          {!isPlayStoreCompanion && <PWAInstallButton variant="header" />}
          <ThemeToggleButton variant="compact" />
          <button
            type="button"
            onClick={() => {
              setFormError(null);
              setModal('login');
            }}
            className="min-h-[44px] sm:min-h-[40px] px-3 sm:px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <span className="min-[375px]:hidden">Masuk</span>
            <span className="hidden min-[375px]:inline sm:hidden">Portal Warga</span>
            <span className="hidden sm:inline">Masuk ke Portal Warga</span>
          </button>
        </div>
      </header>

      {/* Account block / session revocation notice */}
      {accountRestrictionNotice && (
        <div className="bg-rose-50 dark:bg-rose-950/70 border-b border-rose-200 dark:border-rose-800 px-4 sm:px-8 py-3">
          <div className="max-w-6xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0">
              <ShieldAlert className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
              <p className="text-xs sm:text-sm text-rose-900 dark:text-rose-200 min-w-0 break-words">
                {accountRestrictionNotice}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  clearAccountRestrictionNotice();
                  setFormError(null);
                  setModal('login');
                }}
                className="min-h-[44px] sm:min-h-[36px] px-3.5 py-2 text-xs font-semibold text-white bg-rose-700 hover:bg-rose-800 rounded-lg cursor-pointer"
              >
                Login Ulang
              </button>
              <button
                type="button"
                onClick={clearAccountRestrictionNotice}
                className="min-h-[44px] sm:min-h-[36px] px-3 py-2 text-xs font-medium text-rose-800 dark:text-rose-200 bg-white dark:bg-slate-900 border border-rose-300 dark:border-rose-700 rounded-lg hover:bg-rose-100 dark:hover:bg-rose-900/50 cursor-pointer"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Unregistered signed-in prompt */}
      {user && unregisteredUser && (
        <div className="bg-amber-50 dark:bg-amber-950/60 border-b border-amber-200 dark:border-amber-800 px-4 sm:px-8 py-3">
          <div className="max-w-6xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <p className="text-xs sm:text-sm text-amber-900 dark:text-amber-200 min-w-0 break-words">
              Akun <span className="font-semibold break-all">{user.email}</span> belum terdaftar di perumahan mana pun. Jika Anda Ketua RT/Pengurus baru, daftarkan lingkungan Anda atau hubungi pengurus setempat.
            </p>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setModal('register')}
                className="min-h-[44px] sm:min-h-[38px] px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 cursor-pointer"
              >
                Daftarkan Lingkungan Baru
              </button>
              <button
                type="button"
                onClick={() => void signOutUser()}
                className="min-h-[44px] sm:min-h-[38px] px-3.5 py-2 text-xs font-medium text-amber-900 dark:text-amber-200 bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 rounded-lg hover:bg-amber-100 dark:hover:bg-amber-900/50 cursor-pointer"
              >
                Keluar Akun
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Hero Section */}
      <section id="top" className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-6xl mx-auto px-4 sm:px-8 py-8 sm:py-16 lg:py-20 grid grid-cols-1 lg:grid-cols-12 gap-8 sm:gap-10 items-stretch">
          <div className="lg:col-span-7 flex flex-col justify-center space-y-5 sm:space-y-6 min-w-0">
            <p className="text-xs sm:text-sm font-semibold text-emerald-700 dark:text-emerald-400 tracking-tight">
              Platform Manajemen Warga & RT/RW Multi-Perumahan
            </p>
            <h1 className="text-[1.6rem] min-[375px]:text-3xl sm:text-5xl font-bold tracking-tight text-slate-900 dark:text-slate-100 leading-[1.15] text-balance max-w-2xl">
              Administrasi warga, kas transparan, dan keamanan lingkungan dalam satu portal sederhana.
            </h1>
            <p className="text-sm sm:text-lg text-slate-600 dark:text-slate-300 leading-relaxed max-w-2xl">
              Dirancang khusus agar mudah dipakai warga maupun pengurus RT/RW. Kelola iuran bulanan, laporan kas real-time, surat pengantar PDF berstempel, CCTV lingkungan, dan tombol darurat SOS.
            </p>
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-1">
              <button
                type="button"
                onClick={() => {
                  setFormError(null);
                  setModal('register');
                }}
                className="w-full sm:w-auto min-h-[48px] px-4 sm:px-6 py-3.5 text-sm font-semibold text-white bg-emerald-700 rounded-xl hover:bg-emerald-800 transition-colors cursor-pointer text-center leading-snug"
              >
                {isPlayStoreCompanion
                  ? 'Daftarkan Lingkungan Baru'
                  : `Coba Gratis ${billingConfig.durasi_trial_hari} Hari (Daftar Lingkungan Baru)`}
              </button>
              <button
                type="button"
                onClick={() => {
                  setFormError(null);
                  setModal('login');
                }}
                className="w-full sm:w-auto min-h-[48px] px-4 sm:px-6 py-3.5 text-sm font-semibold text-slate-900 dark:text-slate-100 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors cursor-pointer text-center"
              >
                Masuk ke Portal Warga
              </button>
            </div>
            <div className="pt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-medium text-slate-500 dark:text-slate-400">
              <span>Isolasi Data per Perumahan</span>
              <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
              <span>Tanpa Kode Undangan Rumit</span>
              <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
              <span>Audit Kas &amp; Soft-Delete Anti-Hilang</span>
            </div>
          </div>

          {isPlayStoreCompanion ? (
            <div className="lg:col-span-5 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-2xl p-4 sm:p-7 flex flex-col justify-between space-y-5 min-w-0">
              <div className="flex items-start justify-between gap-3 border-b border-slate-200 dark:border-slate-700 pb-4">
                <div className="min-w-0">
                  <p className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
                    Portal Resmi Warga &amp; Pengurus
                  </p>
                  <p className="text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 mt-0.5">
                    Akses Cepat Dalam Satu Aplikasi
                  </p>
                </div>
                <div className="w-9 h-9 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200/70 dark:border-emerald-800 flex items-center justify-center shrink-0">
                  <Building2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                </div>
              </div>
              <ul className="space-y-3 text-sm text-slate-700 dark:text-slate-300">
                <li className="flex items-start gap-2.5">
                  <Check className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
                  <span>Cek tagihan &amp; riwayat iuran lingkungan per No. KK secara transparan.</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <Check className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
                  <span>Ajukan surat pengantar RT/RW format PDF langsung dari ponsel.</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <Check className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
                  <span>Pantau CCTV gerbang, pengumuman lingkungan, dan tombol darurat SOS.</span>
                </li>
              </ul>
              <p className="text-xs text-slate-500 dark:text-slate-400 pt-2 border-t border-slate-200 dark:border-slate-700">
                Masuk menggunakan Nomor HP / Email &amp; PIN atau Akun Google yang telah didaftarkan pengurus RT/RW Anda.
              </p>
            </div>
          ) : (
            <div className="lg:col-span-5 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-2xl p-4 sm:p-7 flex flex-col justify-between space-y-5 sm:space-y-6 min-w-0">
              <div className="flex items-start justify-between gap-3 border-b border-slate-200 dark:border-slate-700 pb-4">
                <div className="min-w-0">
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Ringkasan Biaya Terbuka</p>
                  <p className="text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 mt-0.5">
                    Hitung Estimasi Iuran Perumahan
                  </p>
                </div>
                <div className="w-9 h-9 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200/70 dark:border-emerald-800 flex items-center justify-center shrink-0">
                  <Calculator className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                </div>
              </div>

              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2 text-sm">
                  <label htmlFor="hero-kk" className="font-medium text-slate-700 dark:text-slate-300">
                    Jumlah Rumah / KK Aktif
                  </label>
                  <span className="font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100 text-base shrink-0">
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
                  className="w-full min-h-[44px] sm:min-h-[36px] accent-emerald-700 dark:accent-emerald-500 cursor-pointer"
                />
                <div className="flex justify-between text-[11px] font-mono tabular-nums text-slate-400 dark:text-slate-500">
                  <span>10 KK</span>
                  <span>500 KK</span>
                  <span>1.000 KK</span>
                </div>
              </div>

              <div className="grid grid-cols-1 min-[420px]:grid-cols-2 gap-3.5">
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl p-4 min-w-0">
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Paket Bulanan</p>
                  <p className="mt-1.5 text-lg sm:text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 break-words">
                    {formatRupiah(simMonthly.totalTagihan)}
                  </p>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                    {formatRupiah(billingConfig.harga_per_kk_bulanan)} / KK / bln
                  </p>
                </div>
                <div className="bg-white dark:bg-slate-900 border-2 border-emerald-700 dark:border-emerald-500 rounded-xl p-4 min-w-0">
                  <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">Paket Tahunan</p>
                  <p className="mt-1.5 text-lg sm:text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 break-words">
                    {formatRupiah(simYearly.totalTagihan)}
                  </p>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                    {formatRupiah(billingConfig.harga_per_kk_tahunan)} / KK / thn
                  </p>
                </div>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Architectural Showcase & Operational Foundations */}
      <section className="max-w-6xl mx-auto w-full px-4 sm:px-8 pt-10 sm:pt-12 pb-4">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-6 items-stretch">
          <div className="lg:col-span-7 relative rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-900 min-h-[240px] sm:min-h-[300px]">
            {!clusterImgFailed ? (
              <img
                src={clusterHeroImg}
                alt="Ilustrasi lingkungan cluster perumahan modern yang dikelola secara digital dengan Homyx"
                referrerPolicy="no-referrer"
                onError={() => setClusterImgFailed(true)}
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full bg-gradient-to-br from-emerald-900 via-slate-900 to-slate-800 flex flex-col items-center justify-center p-6 sm:p-8 text-center">
                <Building2 className="w-10 h-10 text-emerald-300 mb-3" />
                <p className="text-sm font-semibold text-white">Portal Digital Perumahan &amp; RT/RW</p>
              </div>
            )}
            <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950/85 via-slate-950/45 to-transparent p-4 sm:p-6 text-white">
              <p className="text-xs font-medium text-emerald-300">
                Terisolasi untuk setiap RT, RW, dan Cluster Perumahan
              </p>
              <p className="text-base sm:text-lg font-semibold mt-1 text-balance">
                Satu portal terpadu bagi pengurus, petugas keamanan gerbang, dan seluruh keluarga penghuni.
              </p>
            </div>
          </div>

          <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-7 flex flex-col justify-between divide-y divide-slate-100 dark:divide-slate-800 min-w-0">
            <div className="pb-4">
              <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">01. Isolasi Ketat Multi-Tenant</p>
              <p className="text-sm text-slate-700 dark:text-slate-300 mt-1 leading-relaxed">
                Setiap lingkungan memiliki ruang data terpisah sesuai UU PDP No. 27 Tahun 2022, sehingga data warga tidak pernah tercampur antar perumahan.
              </p>
            </div>
            <div className="py-4">
              <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">02. Tagihan per No. KK Tanpa Ganda</p>
              <p className="text-sm text-slate-700 dark:text-slate-300 mt-1 leading-relaxed">
                Suami, istri, dan anggota keluarga dapat login dengan akun masing-masing, sementara iuran tetap diterbitkan 1 kali per rumah.
              </p>
            </div>
            <div className="pt-4">
              <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">03. Siap Pakai Tanpa Instalasi</p>
              <p className="text-sm text-slate-700 dark:text-slate-300 mt-1 leading-relaxed">
                Cukup import data warga via Excel/CSV atau input manual, lalu warga bisa langsung masuk memakai Nomor HP atau Akun Google.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Core Features (Asymmetric Bento Grid) */}
      <section id="fitur" className="max-w-6xl mx-auto w-full px-4 sm:px-8 py-10 sm:py-14 space-y-8">
        <div className="max-w-2xl">
          <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">Kapabilitas Utama</p>
          <h2 className="mt-1.5 text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-100 text-balance">
            Fitur lengkap yang siap dipakai seluruh peran di perumahan
          </h2>
          <p className="mt-2 text-base text-slate-600 dark:text-slate-300">
            Dari warga, satpam gerbang, bendahara, sekretaris, hingga ketua RT memiliki akses yang tepat sesuai tanggung jawab masing-masing.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          <div className="md:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-7 flex flex-col justify-between space-y-5 min-w-0">
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">01. Keuangan &amp; Kas</span>
                <Wallet className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0" />
              </div>
              <h3 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
                Transparansi Iuran &amp; Kas Real-Time
              </h3>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed max-w-xl">
                Warga bayar iuran cukup lewat 1 tombol besar. Pengurus punya matriks iuran 12 bulan per pos, kasir bayar tunai langsung di tabel, pembatalan transaksi ber-alasan (void), serta proteksi audit penguncian 24 jam.
              </p>
            </div>
            <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex flex-wrap gap-x-5 gap-y-2 text-xs font-medium text-slate-600 dark:text-slate-400">
              <span>Matriks Tahunan &amp; Ekspor Excel</span>
              <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
              <span>QRIS Statis &amp; Bukti Transfer</span>
              <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
              <span>Buku Kas Masuk/Keluar Terbuka</span>
            </div>
          </div>

          <div className="md:col-span-1 bg-slate-900 dark:bg-slate-900 border border-slate-800 text-white rounded-2xl p-4 sm:p-7 flex flex-col justify-between space-y-5 min-w-0">
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-emerald-300">02. Keamanan Gerbang</span>
                <ShieldAlert className="w-5 h-5 text-emerald-300 shrink-0" />
              </div>
              <h3 className="text-xl font-bold tracking-tight text-white">
                Tombol Darurat (SOS) &amp; Pantauan CCTV
              </h3>
              <p className="text-sm text-slate-300 leading-relaxed">
                Sinyal SOS darurat langsung memicu banner peringatan real-time untuk satpam dan pengurus dengan jeda anti-spam 10 menit per rumah. Kamera CCTV mendukung live stream hemat kuota.
              </p>
            </div>
            <div className="pt-4 border-t border-slate-800 text-xs text-slate-400">
              Pos Keamanan melihat direktori rumah tanpa data NIK/KK sensitif.
            </div>
          </div>

          <div className="md:col-span-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-7 flex flex-col justify-between space-y-4 min-w-0">
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">03. Administrasi RT/RW</span>
                <FileCheck2 className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0" />
              </div>
              <h3 className="text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100">
                Surat Pengantar Digital PDF Berstempel
              </h3>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                Warga mengajukan surat dari rumah, Ketua RT/Sekretaris menyetujui dengan penomoran otomatis anti-bentrok, dan surat siap cetak PDF A4 lengkap dengan kop &amp; stempel RT.
              </p>
            </div>
          </div>

          <div className="md:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-7 flex flex-col justify-between space-y-5 min-w-0">
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">04. Tata Kelola Warga</span>
                <Building2 className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0" />
              </div>
              <h3 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
                Info &amp; Pengumuman, Data Warga, Mutasi &amp; Serah Terima Jabatan
              </h3>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed max-w-xl">
                Dilengkapi import warga via Excel &amp; CSV anti-dobel, filter per blok rumah, template surat otomatis, pemisahan penghuni lama vs baru, soft-delete anti-hilang, serta ekspor daftar warga kapan saja.
              </p>
            </div>
            <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex flex-wrap gap-x-5 gap-y-2 text-xs font-medium text-slate-600 dark:text-slate-400">
              <span>Import &amp; Ekspor Excel/CSV</span>
              <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
              <span>Arsip Alumni &amp; Pemulihan 1-Klik</span>
              <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
              <span>Log Aktivitas Admin</span>
            </div>
          </div>
        </div>
      </section>

      {/* Pricing & Interactive Simulator (hidden in Android Play Store companion mode) */}
      {!isPlayStoreCompanion && (
      <section id="harga" className="bg-white dark:bg-slate-900 border-y border-slate-200 dark:border-slate-800 py-10 sm:py-14">
        <div className="max-w-6xl mx-auto px-4 sm:px-8 space-y-8">
          <div className="max-w-2xl">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
              Harga adil berbasis jumlah KK aktif
            </h2>
            <p className="mt-2 text-base text-slate-600 dark:text-slate-300">
              Lingkungan kecil maupun komplek besar membayar sesuai jumlah rumah aktif. Tidak ada biaya tersembunyi.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5 sm:gap-6">
            <div className="border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-6 flex flex-col justify-between bg-slate-50 dark:bg-slate-800/60 min-w-0">
              <div>
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">Paket Uji Coba (Trial)</p>
                <p className="mt-2 text-3xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  Gratis
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Berlaku penuh {billingConfig.durasi_trial_hari} hari pertama
                </p>
                <ul className="mt-5 space-y-2.5 text-sm text-slate-700 dark:text-slate-300">
                  <li className="flex items-start gap-2">
                    <Check className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
                    <span>Seluruh Fitur Aktif</span>
                  </li>
                </ul>
              </div>
              <button
                type="button"
                onClick={() => setModal('register')}
                className="mt-6 w-full min-h-[44px] py-2.5 px-4 text-sm font-semibold text-slate-900 dark:text-slate-100 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                Mulai Uji Coba Gratis
              </button>
            </div>

            <div className="border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-6 flex flex-col justify-between bg-white dark:bg-slate-950/60 min-w-0">
              <div>
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">Paket Bulanan</p>
                <p className="mt-2 text-3xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 break-words">
                  {formatRupiah(billingConfig.harga_per_kk_bulanan)}
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">per KK aktif / bulan</p>
                <ul className="mt-5 space-y-2.5 text-sm text-slate-700 dark:text-slate-300">
                  <li className="flex items-start gap-2">
                    <Check className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
                    <span>Tagihan fleksibel sesuai KK aktif perumahan</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Check className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
                    <span>Perpanjangan 30 hari otomatis setelah verifikasi</span>
                  </li>
                </ul>
              </div>
              <div className="mt-6 pt-4 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400 flex items-center justify-between gap-2">
                <span>Estimasi {simKk} KK:</span>
                <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                  {formatRupiah(simMonthly.totalTagihan)}/bln
                </span>
              </div>
            </div>

            <div className="border-2 border-emerald-700 dark:border-emerald-500 rounded-2xl p-4 sm:p-6 flex flex-col justify-between bg-white dark:bg-slate-950/60 min-w-0">
              <div>
                <p className="text-sm font-semibold text-emerald-700 dark:text-emerald-400">Paket Tahunan</p>
                <p className="mt-2 text-3xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 break-words">
                  {formatRupiah(billingConfig.harga_per_kk_tahunan)}
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">per KK aktif / tahun (hemat 2 bulan)</p>
                <ul className="mt-5 space-y-2.5 text-sm text-slate-700 dark:text-slate-300">
                  <li className="flex items-start gap-2">
                    <Check className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
                    <span>Perpanjangan langsung 365 hari penuh</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Check className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
                    <span>Prioritas dukungan migrasi data CSV warga</span>
                  </li>
                </ul>
              </div>
              <div className="mt-6 pt-4 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400 flex items-center justify-between gap-2">
                <span>Estimasi {simKk} KK:</span>
                <span className="font-mono tabular-nums font-semibold text-emerald-700 dark:text-emerald-400">
                  {formatRupiah(simYearly.totalTagihan)}/thn
                </span>
              </div>
            </div>
          </div>

          <div className="bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-2xl p-4 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4 sm:gap-6">
            <div className="space-y-1 min-w-0">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Simulasi Biaya Lingkungan Anda
              </h3>
              <p className="text-sm text-slate-600 dark:text-slate-300">
                Masukkan jumlah KK aktif di RT/RW Anda untuk melihat total biaya berlangganan.
              </p>
            </div>
            <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-3 sm:gap-4">
              <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300">
                <span>Jumlah KK:</span>
                <input
                  type="number"
                  min={1}
                  max={5000}
                  value={simKk}
                  onChange={(e) => setSimKk(Math.max(1, Number(e.target.value) || 1))}
                  className="w-24 min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm font-mono tabular-nums bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg"
                />
              </label>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                <div>
                  <span className="text-slate-500 dark:text-slate-400">Bulanan: </span>
                  <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                    {formatRupiah(simMonthly.totalTagihan)}
                  </span>
                </div>
                <span className="hidden sm:inline text-slate-300 dark:text-slate-600">|</span>
                <div>
                  <span className="text-slate-500 dark:text-slate-400">Tahunan: </span>
                  <span className="font-mono tabular-nums font-semibold text-emerald-700 dark:text-emerald-400">
                    {formatRupiah(simYearly.totalTagihan)}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>
      )}

      {/* Public FAQ */}
      <section id="faq" className="max-w-4xl mx-auto w-full px-4 sm:px-8 py-10 sm:py-14 space-y-6">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Pertanyaan yang Sering Diajukan
          </h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Panduan cepat penggunaan Homyx untuk warga dan pengurus RT/RW.
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl divide-y divide-slate-200 dark:divide-slate-800">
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
                  className="w-full px-4 sm:px-6 py-4 flex items-center justify-between gap-3 sm:gap-4 text-left cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/60"
                >
                  <div className="min-w-0">
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {roleLabel} · {faq.kategori}
                    </p>
                    <p className="text-sm sm:text-base font-semibold text-slate-900 dark:text-slate-100 mt-0.5 break-words">
                      {faq.pertanyaan}
                    </p>
                  </div>
                  <ChevronDown
                    className={`w-5 h-5 text-slate-400 dark:text-slate-500 shrink-0 transition-transform ${
                      isOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>
                {isOpen && (
                  <div className="px-4 sm:px-6 pb-4 sm:pb-5 text-sm text-slate-600 dark:text-slate-300 leading-relaxed break-words">
                    {faq.jawaban}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Masih Butuh Bantuan? WhatsApp Card */}
        <div className="bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800/70 rounded-2xl p-4 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">Masih Butuh Bantuan?</h3>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Tim Customer Support Homyx siap membantu pendaftaran lingkungan baru, migrasi data Excel/CSV, maupun kendala login.
            </p>
          </div>
          {waAdminUrl ? (
            <a
              href={waAdminUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 px-4 sm:px-5 py-3 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-xl transition-colors text-center shrink-0"
            >
              <MessageCircle className="w-4 h-4 shrink-0" />
              <span>Hubungi WhatsApp Admin Pusat</span>
            </a>
          ) : (
            <span className="text-xs text-slate-500 dark:text-slate-400">
              Nomor WhatsApp Admin Pusat belum diatur di konsol Super Admin.
            </span>
          )}
        </div>
      </section>

      {/* Quiet Footer */}
      <footer className="mt-auto bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 px-4 sm:px-8 py-7 sm:py-8">
        <div className="max-w-6xl mx-auto flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-sm text-slate-600 dark:text-slate-400">
          <div className="flex items-center flex-wrap gap-x-2 gap-y-1 min-w-0">
            <HomyxLogo variant={isDark ? 'dark' : 'light'} size={22} wordmarkClassName="font-semibold text-slate-900 dark:text-slate-100" />
            <span aria-hidden="true">·</span>
            <span>Manajemen Warga & Perumahan Multi-Tenant</span>
            <span aria-hidden="true">·</span>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              PSE Privat Komdigi No. <span className="font-mono">120800032157600010001</span>
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400 min-w-0">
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
              className="inline-flex items-center min-h-[44px] sm:min-h-[36px] py-1 font-medium text-slate-600 dark:text-slate-300 hover:text-emerald-700 dark:hover:text-emerald-400 hover:underline whitespace-nowrap"
            >
              Kebijakan Privasi
            </a>
            <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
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
              className="inline-flex items-center min-h-[44px] sm:min-h-[36px] py-1 font-medium text-slate-600 dark:text-slate-300 hover:text-emerald-700 dark:hover:text-emerald-400 hover:underline whitespace-nowrap"
            >
              Syarat &amp; Ketentuan
            </a>
            <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
            <a
              href="/hapus-akun"
              onClick={(e) => {
                e.preventDefault();
                if (onNavigate) {
                  onNavigate('/hapus-akun');
                } else {
                  window.history.pushState({}, '', '/hapus-akun');
                  window.dispatchEvent(new PopStateEvent('popstate'));
                }
              }}
              className="inline-flex items-center min-h-[44px] sm:min-h-[36px] py-1 font-medium text-slate-600 dark:text-slate-300 hover:text-rose-700 dark:hover:text-rose-400 hover:underline whitespace-nowrap"
            >
              Hapus Akun
            </a>
            <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
            <a
              href="/presentasi"
              onClick={(e) => {
                e.preventDefault();
                if (onNavigate) {
                  onNavigate('/presentasi');
                } else {
                  window.history.pushState({}, '', '/presentasi');
                  window.dispatchEvent(new PopStateEvent('popstate'));
                }
              }}
              className="inline-flex items-center min-h-[44px] sm:min-h-[36px] py-1 font-medium text-emerald-700 dark:text-emerald-400 hover:underline whitespace-nowrap"
            >
              Materi Presentasi (PDF)
            </a>
            <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
            <span className="break-all">Kontak Admin Homyx: {(billingConfig.email_admin_pusat || '').trim() || 'halo@homyx.id'}</span>
            <span aria-hidden="true">·</span>
            <span>© {new Date().getFullYear()} Homyx</span>
          </div>
        </div>
      </footer>

      {/* Login Modal */}
      {modal === 'login' && (
        <div
          className="fixed inset-0 z-40 bg-slate-900/50 dark:bg-black/75 flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md my-auto max-h-[92dvh] overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 space-y-4 sm:space-y-5 shadow-2xl">
            <div className="flex items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <HomyxLogo variant={isDark ? 'dark' : 'light'} size={24} showWordmark={false} />
                <h2 className="text-base sm:text-lg font-semibold text-slate-900 dark:text-slate-100 truncate">Masuk ke Portal Warga</h2>
              </div>
              <button
                type="button"
                onClick={() => {
                  setModal(null);
                  setShowForgotPin(false);
                  setForgotError(null);
                  setForgotSuccess(null);
                }}
                className="p-2 min-w-[44px] min-h-[44px] inline-flex items-center justify-center text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 rounded-lg cursor-pointer shrink-0"
                aria-label="Tutup"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
              <button
                type="button"
                onClick={() => {
                  setLoginTab('phone');
                  setFormError(null);
                }}
                className={`min-h-[44px] px-2 py-2 text-xs sm:text-sm font-medium rounded-md transition-colors cursor-pointer ${
                  loginTab === 'phone' ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs' : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                No. HP / Email & PIN
              </button>
              <button
                type="button"
                onClick={() => {
                  setLoginTab('google');
                  setFormError(null);
                  setShowForgotPin(false);
                  setForgotError(null);
                  setForgotSuccess(null);
                }}
                className={`min-h-[44px] px-2 py-2 text-xs sm:text-sm font-medium rounded-md transition-colors cursor-pointer ${
                  loginTab === 'google' ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs' : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Akun Google
              </button>
            </div>

            {(formError || authError) && (
              <div className="p-3 text-sm text-red-800 dark:text-red-300 bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 rounded-lg break-words">
                {formError || authError}
              </div>
            )}

            {loginTab === 'google' ? (
              <div className="space-y-4">
                <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                  Gunakan akun Google (<span className="font-mono">@gmail.com</span>) yang sudah didaftarkan pengurus RT/RW, atau masuk sebagai Admin Homyx / Pendaftar Lingkungan Baru.
                </p>
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => void handleGoogleLogin()}
                  className="w-full min-h-[44px] py-3 px-4 text-sm font-semibold text-white bg-slate-900 dark:bg-emerald-700 rounded-lg hover:bg-slate-800 dark:hover:bg-emerald-600 disabled:opacity-50 transition-colors cursor-pointer"
                >
                  {isSubmitting ? 'Memproses...' : 'Masuk dengan Google'}
                </button>
              </div>
            ) : showForgotPin ? (
              <div className="space-y-4">
                <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-xs text-amber-950 dark:text-amber-200 space-y-1">
                  <p className="font-semibold">Lupa PIN untuk akun Nomor HP?</p>
                  <p className="leading-relaxed">
                    Minta Pengurus RT/RW Anda menekan tombol <span className="font-semibold">Reset PIN</span> di menu <span className="font-semibold">Data Warga</span> agar Anda langsung mendapat PIN baru (riwayat iuran & data rumah tetap aman).
                  </p>
                </div>

                <form onSubmit={handleForgotEmailReset} className="space-y-3 pt-1">
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    Jika Anda login menggunakan <span className="font-semibold">Email asli</span> (Yahoo, Outlook, iCloud, email kantor, dll.), masukkan email Anda untuk menerima tautan reset PIN/Kata Sandi:
                  </p>
                  {forgotError && (
                    <div className="p-2.5 text-xs text-red-800 dark:text-red-300 bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 rounded-lg break-words">
                      {forgotError}
                    </div>
                  )}
                  {forgotSuccess && (
                    <div className="p-2.5 text-xs text-emerald-800 dark:text-emerald-200 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 rounded-lg break-words">
                      {forgotSuccess}
                    </div>
                  )}
                  <div>
                    <label htmlFor="forgot-email" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Alamat Email Terdaftar
                    </label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        id="forgot-email"
                        type="email"
                        required
                        value={forgotEmailInput}
                        onChange={(e) => setForgotEmailInput(e.target.value)}
                        placeholder="contoh: budi@yahoo.com"
                        className="w-full min-h-[44px] pl-9 pr-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                      />
                    </div>
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <button
                      type="submit"
                      disabled={isSendingReset}
                      className="flex-1 min-h-[44px] py-2.5 px-4 text-sm font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-50 transition-colors cursor-pointer"
                    >
                      {isSendingReset ? 'Mengirim...' : 'Kirim Tautan Reset'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowForgotPin(false);
                        setForgotError(null);
                        setForgotSuccess(null);
                      }}
                      className="min-h-[44px] py-2.5 px-4 text-sm font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg cursor-pointer"
                    >
                      Kembali
                    </button>
                  </div>
                </form>
              </div>
            ) : (
              <form onSubmit={handlePhoneLogin} className="space-y-4">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Khusus warga yang Nomor HP atau Email-nya (Yahoo, Outlook, iCloud, email kantor, dll.) sudah didaftarkan pengurus RT/RW. PIN awal standar dari pengurus (misal: <span className="font-mono">123456</span>).
                </p>
                <div>
                  <label htmlFor="login-hp" className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Nomor HP atau Email
                  </label>
                  <div className="relative">
                    <Phone className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      id="login-hp"
                      type="text"
                      required
                      value={phoneInput}
                      onChange={(e) => setPhoneInput(e.target.value)}
                      placeholder="0812xxxx atau budi@yahoo.com"
                      className="w-full min-h-[44px] pl-9 pr-3 py-2.5 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                    />
                  </div>
                </div>
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label htmlFor="login-pin" className="block text-sm font-medium text-slate-700 dark:text-slate-300">
                      PIN (6 digit)
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setFormError(null);
                        clearAuthError();
                        setForgotError(null);
                        setForgotSuccess(null);
                        if (phoneInput.includes('@')) {
                          setForgotEmailInput(phoneInput.trim());
                        }
                        setShowForgotPin(true);
                      }}
                      className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                    >
                      Lupa PIN?
                    </button>
                  </div>
                  <div className="relative">
                    <KeyRound className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      id="login-pin"
                      type="password"
                      required
                      minLength={6}
                      value={pinInput}
                      onChange={(e) => setPinInput(e.target.value)}
                      placeholder="••••••"
                      className="w-full min-h-[44px] pl-9 pr-3 py-2.5 text-sm font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="w-full min-h-[44px] py-3 px-4 text-sm font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-50 transition-colors cursor-pointer"
                >
                  {isSubmitting ? 'Memverifikasi...' : 'Masuk dengan No. HP / Email & PIN'}
                </button>
              </form>
            )}

            {!isPlayStoreCompanion && <PWAInstallButton variant="login" />}

            {waAdminUrl && (
              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                <span className="text-slate-500 dark:text-slate-400">Butuh bantuan login atau pendaftaran?</span>
                <a
                  href={waAdminUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 min-h-[44px] sm:min-h-[36px] font-semibold text-emerald-700 dark:text-emerald-400 hover:text-emerald-800 dark:hover:text-emerald-300 hover:underline shrink-0"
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
          className="fixed inset-0 z-40 bg-slate-900/50 dark:bg-black/75 flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 space-y-4 sm:space-y-5 my-auto max-h-[92dvh] overflow-y-auto shadow-2xl">
            <div className="flex items-start sm:items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
              <div className="flex items-start sm:items-center gap-2.5 sm:gap-3 min-w-0">
                <HomyxLogo variant={isDark ? 'dark' : 'light'} size={28} showWordmark={false} />
                <div className="min-w-0">
                  <h2 className="text-base sm:text-lg font-semibold text-slate-900 dark:text-slate-100 leading-snug">
                    {isPlayStoreCompanion
                      ? 'Daftar Lingkungan Baru'
                      : `Daftar Lingkungan Baru (Gratis ${billingConfig.durasi_trial_hari} Hari)`}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Anda akan terdaftar sebagai Ketua RT pengelola utama lingkungan.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setModal(null)}
                className="p-2 min-w-[44px] min-h-[44px] inline-flex items-center justify-center text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 rounded-lg cursor-pointer shrink-0"
                aria-label="Tutup"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {(formError || authError) && (
              <div className="p-3 text-sm text-red-800 dark:text-red-300 bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 rounded-lg break-words">
                {formError || authError}
              </div>
            )}

            {!user ? (
              <div className="space-y-4 py-1">
                <div className="space-y-1">
                  <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                    Langkah 1 dari 2 · Autentikasi Akun Pengurus
                  </p>
                  <p className="text-sm text-slate-600 dark:text-slate-300">
                    Pilih salah satu dari 3 metode di bawah untuk menghubungkan akun Ketua RT / Pengurus sebelum mengisi data lingkungan.
                  </p>
                </div>

                {/* 3 Metode Pendaftaran Tab Selector */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
                  <button
                    type="button"
                    onClick={() => {
                      setRegAuthTab('google');
                      setFormError(null);
                      clearAuthError();
                    }}
                    className={`min-h-[44px] sm:min-h-[38px] py-2 px-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                      regAuthTab === 'google'
                        ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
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
                    className={`min-h-[44px] sm:min-h-[38px] py-2 px-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                      regAuthTab === 'email'
                        ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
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
                    className={`min-h-[44px] sm:min-h-[38px] py-2 px-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                      regAuthTab === 'phone'
                        ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    3. No. HP & PIN
                  </button>
                </div>

                {/* Tab 1: Akun Google */}
                {regAuthTab === 'google' && (
                  <div className="space-y-3 pt-1">
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Hubungkan akun Google (<span className="font-mono">@gmail.com</span>) dalam 1 klik untuk langsung lanjut ke pengisian data perumahan.
                    </p>
                    <button
                      type="button"
                      disabled={isSubmitting}
                      onClick={() => void handleGoogleLogin()}
                      className="w-full min-h-[44px] py-3 px-4 text-sm font-semibold text-white bg-slate-900 dark:bg-emerald-700 rounded-lg hover:bg-slate-800 dark:hover:bg-emerald-600 disabled:opacity-50 cursor-pointer"
                    >
                      {isSubmitting ? 'Menghubungkan...' : 'Hubungkan Akun Google'}
                    </button>
                  </div>
                )}

                {/* Tab 2: Email & Password (Semua Provider Email) */}
                {regAuthTab === 'email' && (
                  <form onSubmit={handleRegEmailAuth} className="space-y-3 pt-1">
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Gunakan alamat email apa saja (Gmail, Yahoo, Outlook, iCloud, atau email kantor) dengan password minimal 6 karakter.
                    </p>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        Alamat Email
                      </label>
                      <div className="relative">
                        <Mail className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="email"
                          required
                          value={regEmailInput}
                          onChange={(e) => setRegEmailInput(e.target.value)}
                          placeholder="ketuart@yahoo.com atau pengurus@outlook.com"
                          className="w-full min-h-[44px] pl-9 pr-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 rounded-lg"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        Password (minimal 6 karakter)
                      </label>
                      <div className="relative">
                        <KeyRound className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="password"
                          required
                          minLength={6}
                          value={regEmailPasswordInput}
                          onChange={(e) => setRegEmailPasswordInput(e.target.value)}
                          placeholder="Minimal 6 karakter"
                          className="w-full min-h-[44px] pl-9 pr-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 rounded-lg"
                        />
                      </div>
                    </div>
                    <button
                      type="submit"
                      disabled={isSubmitting}
                      className="w-full min-h-[44px] py-3 px-4 text-sm font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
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
                        className="min-h-[44px] sm:min-h-[36px] px-2 text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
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
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Daftar menggunakan Nomor WhatsApp/HP aktif & PIN/Password (gratis tanpa biaya SMS). Nomor HP Anda akan disimpan otomatis ke profil pengurus.
                    </p>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        Nomor WhatsApp / HP
                      </label>
                      <div className="relative">
                        <Phone className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="tel"
                          required
                          value={regPhoneInput}
                          onChange={(e) => setRegPhoneInput(e.target.value)}
                          placeholder="0812xxxxxxxx"
                          className="w-full min-h-[44px] pl-9 pr-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 rounded-lg"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        Password / PIN (minimal 6 karakter)
                      </label>
                      <div className="relative">
                        <KeyRound className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="password"
                          required
                          minLength={6}
                          value={regPhonePinInput}
                          onChange={(e) => setRegPhonePinInput(e.target.value)}
                          placeholder="Minimal 6 digit/karakter"
                          className="w-full min-h-[44px] pl-9 pr-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 rounded-lg"
                        />
                      </div>
                    </div>
                    <button
                      type="submit"
                      disabled={isSubmitting}
                      className="w-full min-h-[44px] py-3 px-4 text-sm font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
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
                        className="min-h-[44px] sm:min-h-[36px] px-2 text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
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
                <div className="p-3 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-emerald-950 dark:text-emerald-200">
                  <div className="min-w-0 break-words">
                    <span className="font-semibold text-emerald-800 dark:text-emerald-300">Langkah 2 dari 2 · </span>
                    <span>
                      Terautentikasi sebagai:{' '}
                      <span className="font-semibold break-all">
                        {syntheticEmailToPhone(user.email || '')
                          ? `No. HP ${syntheticEmailToPhone(user.email || '')}`
                          : user.email}
                      </span>
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void signOutUser()}
                    className="self-start sm:self-auto min-h-[44px] sm:min-h-[36px] px-2 text-xs font-semibold text-emerald-800 dark:text-emerald-300 hover:underline shrink-0 cursor-pointer"
                  >
                    Ganti Akun
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="min-w-0">
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Nama Perumahan / Cluster
                    </label>
                    <input
                      type="text"
                      required
                      value={namaPerumahan}
                      onChange={(e) => setNamaPerumahan(e.target.value)}
                      placeholder="Griya Harmoni Asri"
                      className="w-full min-h-[44px] px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 rounded-lg"
                    />
                  </div>
                  <div className="min-w-0">
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      RT / RW
                    </label>
                    <input
                      type="text"
                      required
                      value={rtRw}
                      onChange={(e) => setRtRw(e.target.value)}
                      placeholder="RT 04 / RW 12"
                      className="w-full min-h-[44px] px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 rounded-lg"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="min-w-0">
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Kelurahan</label>
                    <input
                      type="text"
                      required
                      value={kelurahan}
                      onChange={(e) => setKelurahan(e.target.value)}
                      placeholder="Sukamaju"
                      className="w-full min-h-[44px] px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 rounded-lg"
                    />
                  </div>
                  <div className="min-w-0">
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Kecamatan</label>
                    <input
                      type="text"
                      required
                      value={kecamatan}
                      onChange={(e) => setKecamatan(e.target.value)}
                      placeholder="Cilodong"
                      className="w-full min-h-[44px] px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 rounded-lg"
                    />
                  </div>
                  <div className="min-w-0">
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Kota / Kab.</label>
                    <input
                      type="text"
                      required
                      value={kota}
                      onChange={(e) => setKota(e.target.value)}
                      placeholder="Depok"
                      className="w-full min-h-[44px] px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 rounded-lg"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="min-w-0">
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Nama Ketua RT
                    </label>
                    <input
                      type="text"
                      required
                      value={namaKetua}
                      onChange={(e) => setNamaKetua(e.target.value)}
                      placeholder="Budi Santoso"
                      className="w-full min-h-[44px] px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 rounded-lg"
                    />
                  </div>
                  <div className="min-w-0">
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Blok / No. Rumah
                    </label>
                    <input
                      type="text"
                      required
                      value={noRumah}
                      onChange={(e) => setNoRumah(e.target.value)}
                      placeholder="B2 / 05"
                      className="w-full min-h-[44px] px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 rounded-lg"
                    />
                  </div>
                  <div className="min-w-0">
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      No. HP Pengurus
                    </label>
                    <input
                      type="tel"
                      required
                      value={noHpKetua}
                      onChange={(e) => setNoHpKetua(e.target.value)}
                      placeholder="0812xxxx"
                      className="w-full min-h-[44px] px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 rounded-lg"
                    />
                  </div>
                </div>

                <div className="pt-2 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2 sm:gap-3">
                  <button
                    type="button"
                    onClick={() => setModal(null)}
                    className="w-full sm:w-auto min-h-[44px] px-4 py-2.5 text-sm font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="w-full sm:w-auto min-h-[44px] px-5 py-2.5 text-sm font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
                  >
                    {isSubmitting
                      ? 'Menyiapkan Lingkungan...'
                      : isPlayStoreCompanion
                      ? 'Daftarkan Lingkungan Sekarang'
                      : 'Aktifkan Uji Coba Gratis'}
                  </button>
                </div>
              </form>
            )}

            <div className="pt-4 border-t border-slate-200 dark:border-slate-800 text-center text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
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
                className="font-semibold text-emerald-700 dark:text-emerald-400 hover:text-emerald-800 dark:hover:text-emerald-300 hover:underline"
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
                className="font-semibold text-emerald-700 dark:text-emerald-400 hover:text-emerald-800 dark:hover:text-emerald-300 hover:underline"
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
