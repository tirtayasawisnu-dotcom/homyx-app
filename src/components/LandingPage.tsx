import { useEffect, useState, type FormEvent } from 'react';
import { collection, limit, onSnapshot, orderBy, query } from 'firebase/firestore';
import {
  ArrowUpRight,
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
  ShieldCheck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { BUILTIN_FAQS, PUBLIC_LANDING_FAQS, buildWhatsAppUrl } from '../data/faqSeedData';
import { db } from '../firebase';
import { useFirebase } from '../contexts/FirebaseContext';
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
import { TanyaHomyxWidget } from './TanyaHomyxWidget';

interface LandingPageProps {
  initialMode?: 'login' | 'register' | null;
  onNavigate?: (path: string) => void;
}

const INPUT_CLASS =
  'w-full min-h-[44px] px-3.5 py-2.5 text-sm bg-white border border-slate-300 text-slate-900 placeholder:text-slate-400 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-700/20 focus:border-emerald-700 transition-colors';

const ICON_INPUT_CLASS =
  'w-full min-h-[44px] pl-10 pr-3.5 py-2.5 text-sm bg-white border border-slate-300 text-slate-900 placeholder:text-slate-400 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-700/20 focus:border-emerald-700 transition-colors';

export function LandingPage({ initialMode = null, onNavigate }: LandingPageProps) {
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
  const [publicFaqs, setPublicFaqs] = useState<FaqPanduan[]>(() => [
    ...PUBLIC_LANDING_FAQS,
    ...BUILTIN_FAQS.filter(
      (f) => f.target_role === 'satpam' && !PUBLIC_LANDING_FAQS.some((p) => p.id === f.id)
    ),
  ]);
  const [openFaqGroup, setOpenFaqGroup] = useState<'pengurus' | 'warga' | 'satpam' | null>(null);
  const [openFaqId, setOpenFaqId] = useState<string | null>(null);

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
            setPublicFaqs(items);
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
    'Halo Admin Pusat Homyx Warga, saya ingin bertanya mengenai pendaftaran atau penggunaan aplikasi Homyx Warga.'
  );

  const contactEmail = (billingConfig.email_admin_pusat || '').trim() || 'halo@homyx.id';

  const simMonthly = calculateSubscriptionFee(simKk, 'bulanan', billingConfig);
  const simYearly = calculateSubscriptionFee(simKk, 'tahunan', billingConfig);

  const navigatePath = (path: string) => {
    if (onNavigate) {
      onNavigate(path);
    } else {
      window.history.pushState({}, '', path);
      window.dispatchEvent(new PopStateEvent('popstate'));
    }
  };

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
    <div className="min-h-screen overflow-x-clip bg-slate-50 text-slate-900 flex flex-col [color-scheme:light]">
      {/* Executive Deep Emerald Sticky Translucent Navbar */}
      <header className="sticky top-0 z-30 bg-[#071A15]/92 backdrop-blur-md border-b border-[#E5C98B]/15 px-3 sm:px-8 h-14 sm:h-16 flex items-center justify-between gap-2 sm:gap-8">
        <a
          href="#top"
          className="inline-flex items-center min-h-[44px] sm:min-h-[36px] whitespace-nowrap shrink-0"
        >
          <HomyxLogo
            variant="dark"
            size={24}
            wordmarkClassName="text-base sm:text-xl font-bold tracking-tight text-white"
          />
        </a>

        <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-emerald-100/80">
          <a
            href="#fitur"
            className="hover:text-[#E5C98B] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
          >
            Fitur Utama
          </a>
          {!isPlayStoreCompanion && (
            <a
              href="#harga"
              className="hover:text-[#E5C98B] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Harga &amp; Simulasi
            </a>
          )}
          <a
            href="#faq"
            className="hover:text-[#E5C98B] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
          >
            Bantuan &amp; FAQ
          </a>
        </nav>

        <div className="flex items-center gap-1.5 sm:gap-2.5 min-w-0 shrink-0">
          {!isPlayStoreCompanion && (
            <PWAInstallButton
              variant="header"
              className="bg-[#E5C98B]/12 hover:bg-[#E5C98B]/22 text-[#E5C98B] border-[#E5C98B]/45 shadow-xs"
            />
          )}
          <button
            type="button"
            onClick={() => {
              setFormError(null);
              setModal('login');
            }}
            className="min-h-[44px] sm:min-h-[40px] px-3 sm:px-4 py-2 text-xs sm:text-sm font-semibold text-[#071A15] bg-[#E5C98B] hover:bg-[#efd8a4] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer shadow-xs"
          >
            <span className="min-[375px]:hidden">Masuk</span>
            <span className="hidden min-[375px]:inline sm:hidden">Portal Warga</span>
            <span className="hidden sm:inline">Masuk ke Portal Warga</span>
          </button>
        </div>
      </header>

      {/* Account block / session revocation notice */}
      {accountRestrictionNotice && (
        <div className="bg-rose-50 border-b border-rose-200 px-4 sm:px-8 py-3">
          <div className="max-w-6xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0">
              <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <p className="text-xs sm:text-sm text-rose-900 min-w-0 break-words">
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
                className="min-h-[44px] sm:min-h-[36px] px-3 py-2 text-xs font-medium text-rose-800 bg-white border border-rose-300 rounded-lg hover:bg-rose-100 cursor-pointer"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Unregistered signed-in prompt */}
      {user && unregisteredUser && (
        <div className="bg-amber-50 border-b border-amber-200 px-4 sm:px-8 py-3">
          <div className="max-w-6xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <p className="text-xs sm:text-sm text-amber-900 min-w-0 break-words">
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
                className="min-h-[44px] sm:min-h-[38px] px-3.5 py-2 text-xs font-medium text-amber-900 bg-white border border-amber-300 rounded-lg hover:bg-amber-100 cursor-pointer"
              >
                Keluar Akun
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Executive Deep Emerald Hero Section */}
      <section
        id="top"
        className="relative overflow-hidden bg-gradient-to-br from-[#071A15] via-[#09221B] to-[#0C2B22] text-white border-b border-[#E5C98B]/20"
      >
        {/* Subtle Champagne-Emerald Ambient Light */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-28 right-0 w-[34rem] h-[34rem] rounded-full bg-[#E5C98B]/8 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-32 -left-24 w-[28rem] h-[28rem] rounded-full bg-emerald-500/10 blur-3xl"
        />

        <div className="relative max-w-6xl mx-auto px-4 sm:px-8 py-10 sm:py-16 lg:py-20 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-stretch">
          <div className="lg:col-span-7 flex flex-col justify-center space-y-5 sm:space-y-6 min-w-0">
            <p className="text-xs sm:text-sm font-semibold text-[#E5C98B] tracking-wide">
              Portal Manajemen Warga &amp; Lingkungan RT/RW
            </p>
            <h1 className="text-[1.75rem] min-[375px]:text-3xl sm:text-5xl font-bold tracking-tight text-white leading-[1.13] text-balance max-w-2xl">
              Kelola iuran warga, buku kas, dan administrasi RT/RW lebih tertib dalam satu portal.
            </h1>
            <p className="text-sm sm:text-lg text-emerald-100/80 leading-relaxed max-w-2xl">
              Dirancang hangat dan mudah dipakai oleh pengurus maupun warga. Pantau tagihan iuran per No. KK, laporan kas terbuka, surat pengantar PDF berstempel, CCTV lingkungan, hingga tombol darurat SOS langsung dari HP.
            </p>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-1">
              <button
                type="button"
                onClick={() => {
                  setFormError(null);
                  setModal('register');
                }}
                className="w-full sm:w-auto min-h-[48px] px-5 sm:px-6 py-3.5 text-sm font-semibold text-[#071A15] bg-[#E5C98B] hover:bg-[#efd8a4] rounded-xl transition-colors cursor-pointer text-center leading-snug shadow-sm"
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
                className="w-full sm:w-auto min-h-[48px] px-5 sm:px-6 py-3.5 text-sm font-semibold text-white bg-white/10 hover:bg-white/15 border border-white/20 rounded-xl transition-colors cursor-pointer text-center"
              >
                Masuk ke Portal Warga
              </button>
            </div>

            {/* 3 Concise Trust Badges */}
            <div className="pt-2 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs font-medium text-emerald-100/85">
              <span className="inline-flex items-center gap-1.5">
                <Check className="w-3.5 h-3.5 text-[#E5C98B] shrink-0" />
                <span>Data Khusus per Perumahan</span>
              </span>
              <span aria-hidden="true" className="hidden sm:inline text-[#E5C98B]/40">
                ·
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Check className="w-3.5 h-3.5 text-[#E5C98B] shrink-0" />
                <span>Dokumen Warga Terjaga Aman</span>
              </span>
              <span aria-hidden="true" className="hidden sm:inline text-[#E5C98B]/40">
                ·
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Check className="w-3.5 h-3.5 text-[#E5C98B] shrink-0" />
                <span>
                  {isPlayStoreCompanion
                    ? 'Akses Aman Berbasis Peran'
                    : 'Aktivasi Cepat & Otomatis'}
                </span>
              </span>
            </div>
          </div>

          {isPlayStoreCompanion ? (
            <div className="lg:col-span-5 bg-[#0D2E25]/85 backdrop-blur-md border border-[#E5C98B]/25 text-white rounded-2xl p-5 sm:p-7 flex flex-col justify-between space-y-5 min-w-0 shadow-xl">
              <div className="flex items-start justify-between gap-3 border-b border-[#E5C98B]/15 pb-4">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#E5C98B]">
                    Portal Resmi Warga &amp; Pengurus
                  </p>
                  <p className="text-lg font-bold tracking-tight text-white mt-0.5">
                    Akses Cepat Dalam Satu Aplikasi
                  </p>
                </div>
                <div className="w-10 h-10 rounded-xl bg-[#E5C98B]/15 border border-[#E5C98B]/30 flex items-center justify-center shrink-0">
                  <Building2 className="w-4 h-4 text-[#E5C98B]" />
                </div>
              </div>
              <ul className="space-y-3 text-sm text-emerald-50/90">
                <li className="flex items-start gap-2.5">
                  <Check className="w-4 h-4 text-[#E5C98B] shrink-0 mt-0.5" />
                  <span>Cek tagihan &amp; riwayat iuran lingkungan per No. KK secara transparan.</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <Check className="w-4 h-4 text-[#E5C98B] shrink-0 mt-0.5" />
                  <span>Ajukan surat pengantar RT/RW format PDF langsung dari ponsel.</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <Check className="w-4 h-4 text-[#E5C98B] shrink-0 mt-0.5" />
                  <span>Pantau CCTV gerbang, pengumuman lingkungan, dan tombol darurat SOS.</span>
                </li>
              </ul>
              <p className="text-xs text-emerald-100/75 pt-3 border-t border-[#E5C98B]/15 leading-relaxed">
                Masuk menggunakan Nomor HP / Email &amp; PIN atau Akun Google yang telah didaftarkan pengurus RT/RW Anda.
              </p>
            </div>
          ) : (
            <div className="lg:col-span-5 bg-[#0D2E25]/85 backdrop-blur-md border border-[#E5C98B]/25 text-white rounded-2xl p-5 sm:p-7 flex flex-col justify-between space-y-5 sm:space-y-6 min-w-0 shadow-xl">
              <div className="flex items-start justify-between gap-3 border-b border-[#E5C98B]/15 pb-4">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#E5C98B]">
                    Ringkasan Biaya Terbuka
                  </p>
                  <p className="text-lg sm:text-xl font-bold tracking-tight text-white mt-0.5">
                    Hitung Estimasi Iuran Perumahan
                  </p>
                </div>
                <div className="w-10 h-10 rounded-xl bg-[#E5C98B]/15 border border-[#E5C98B]/30 flex items-center justify-center shrink-0">
                  <Calculator className="w-4 h-4 text-[#E5C98B]" />
                </div>
              </div>

              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2 text-sm">
                  <label htmlFor="hero-kk" className="font-medium text-emerald-100/90">
                    Jumlah Rumah / KK Aktif
                  </label>
                  <span className="font-mono tabular-nums font-bold text-[#E5C98B] text-lg shrink-0">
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
                  className="w-full min-h-[44px] sm:min-h-[36px] accent-[#E5C98B] cursor-pointer"
                />
                <div className="flex justify-between text-[11px] font-mono tabular-nums text-emerald-100/60">
                  <span>10 KK</span>
                  <span>500 KK</span>
                  <span>1.000 KK</span>
                </div>
              </div>

              <div className="grid grid-cols-1 min-[420px]:grid-cols-2 gap-3.5">
                <div className="bg-[#071A15]/75 border border-white/15 rounded-xl p-4 min-w-0">
                  <p className="text-xs font-medium text-emerald-100/80">Paket Bulanan</p>
                  <p className="mt-1.5 text-lg sm:text-xl font-bold font-mono tabular-nums text-white break-words">
                    {formatRupiah(simMonthly.totalTagihan)}
                  </p>
                  <p className="mt-1 text-xs text-emerald-100/70 font-mono tabular-nums">
                    {formatRupiah(billingConfig.harga_per_kk_bulanan)} / KK / bln
                  </p>
                </div>
                <div className="bg-[#E5C98B]/12 border-2 border-[#E5C98B] rounded-xl p-4 min-w-0">
                  <p className="text-xs font-semibold text-[#E5C98B]">
                    Paket Tahunan · Hemat 2 Bln
                  </p>
                  <p className="mt-1.5 text-lg sm:text-xl font-bold font-mono tabular-nums text-white break-words">
                    {formatRupiah(simYearly.totalTagihan)}
                  </p>
                  <p className="mt-1 text-xs text-[#E5C98B]/90 font-mono tabular-nums">
                    {formatRupiah(billingConfig.harga_per_kk_tahunan)} / KK / thn
                  </p>
                </div>
              </div>

              <p className="text-[11px] text-emerald-100/70 pt-2 border-t border-[#E5C98B]/15">
                Dihitung per No. KK unik aktif (bukan per akun individu). Aktivasi otomatis melalui Virtual Account Bank.
              </p>
            </div>
          )}
        </div>
      </section>

      {/* Architectural Showcase & Cara Kerja */}
      <section className="max-w-6xl mx-auto w-full px-4 sm:px-8 pt-12 sm:pt-16 pb-6">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          <div className="lg:col-span-7 relative rounded-2xl overflow-hidden border border-slate-200 bg-[#071A15] min-h-[260px] sm:min-h-[320px]">
            {!clusterImgFailed ? (
              <img
                src={clusterHeroImg}
                alt="Ilustrasi lingkungan cluster perumahan modern yang dikelola secara digital dengan Homyx Warga"
                referrerPolicy="no-referrer"
                onError={() => setClusterImgFailed(true)}
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full bg-gradient-to-br from-[#071A15] via-[#0C2B22] to-slate-900 flex flex-col items-center justify-center p-6 sm:p-8 text-center">
                <Building2 className="w-10 h-10 text-[#E5C98B] mb-3" />
                <p className="text-sm font-semibold text-white">Portal Digital Perumahan &amp; RT/RW</p>
              </div>
            )}
            <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#071A15]/92 via-[#071A15]/55 to-transparent p-5 sm:p-7 text-white">
              <p className="text-xs font-semibold text-[#E5C98B]">
                Ruang data khusus untuk setiap RT, RW, dan Cluster Perumahan
              </p>
              <p className="text-base sm:text-lg font-semibold mt-1 text-balance leading-snug">
                Satu portal terpadu bagi pengurus, petugas keamanan gerbang, dan seluruh keluarga penghuni.
              </p>
            </div>
          </div>

          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-5 sm:p-7 flex flex-col justify-between divide-y divide-slate-100 min-w-0">
            <div className="pb-5">
              <p className="text-xs font-semibold text-emerald-700">
                01. Ruang Data Terpisah per Lingkungan
              </p>
              <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
                Setiap perumahan dan RT/RW memiliki ruang data tersendiri yang terkunci rapat, sehingga data warga tidak pernah tercampur antar lingkungan.
              </p>
            </div>
            <div className="py-5">
              <p className="text-xs font-semibold text-emerald-700">
                02. Tagihan per No. KK Tanpa Ganda
              </p>
              <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
                Suami, istri, dan anggota keluarga dapat masuk dengan akun masing-masing, sementara iuran bulanan tetap diterbitkan 1 kali per rumah.
              </p>
            </div>
            <div className="pt-5">
              <p className="text-xs font-semibold text-emerald-700">
                03. Siap Pakai dalam Hitungan Menit
              </p>
              <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
                Cukup impor data warga dari Excel/CSV atau input manual, lalu warga langsung bisa masuk memakai Nomor HP, Email, atau Akun Google.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Core Features (Asymmetric Bento Grid) */}
      <section id="fitur" className="max-w-6xl mx-auto w-full px-4 sm:px-8 py-12 sm:py-16 space-y-8">
        <div className="max-w-2xl space-y-2">
          <p className="text-xs font-semibold text-emerald-700">
            Fitur Utama
          </p>
          <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 text-balance">
            Semua kebutuhan operasional pengurus, satpam, dan warga dalam satu tempat
          </h2>
          <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
            Setiap peran mendapatkan tampilan dan kewenangan yang pas sesuai tugas harian di lingkungan.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5 sm:gap-6">
          <div className="md:col-span-2 bg-white border border-slate-200 rounded-2xl p-5 sm:p-7 flex flex-col justify-between space-y-5 min-w-0">
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-emerald-700">
                  01. Keuangan &amp; Kas
                </span>
                <Wallet className="w-5 h-5 text-emerald-700 shrink-0" />
              </div>
              <h3 className="text-xl font-bold tracking-tight text-slate-900">
                Transparansi Iuran &amp; Buku Kas Real-Time
              </h3>
              <p className="text-sm text-slate-600 leading-relaxed max-w-xl">
                Warga membayar iuran langsung ke rekening atau QRIS kas RT/RW setempat dan cukup mengunggah bukti transfer. Pengurus dilengkapi matriks iuran 12 bulan per pos, pencatatan bayar tunai, pembatalan ber-alasan (void), serta penguncian transaksi 24 jam.
              </p>
            </div>
            <div className="pt-4 border-t border-slate-100 flex flex-wrap gap-x-4 gap-y-2 text-xs font-medium text-slate-500">
              <span>Matriks Tahunan &amp; Ekspor Excel</span>
              <span aria-hidden="true" className="text-slate-300">·</span>
              <span>QRIS &amp; Rekening Kas RT/RW</span>
              <span aria-hidden="true" className="text-slate-300">·</span>
              <span>Laporan Kas Masuk/Keluar Terbuka</span>
            </div>
          </div>

          <div className="md:col-span-1 bg-gradient-to-br from-[#071A15] to-[#0C2B22] border border-[#E5C98B]/25 text-white rounded-2xl p-5 sm:p-7 flex flex-col justify-between space-y-5 min-w-0">
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#E5C98B]">
                  02. Keamanan Gerbang
                </span>
                <ShieldAlert className="w-5 h-5 text-[#E5C98B] shrink-0" />
              </div>
              <h3 className="text-xl font-bold tracking-tight text-white">
                Tombol Darurat (SOS) &amp; Pantauan CCTV
              </h3>
              <p className="text-sm text-emerald-100/80 leading-relaxed">
                Sinyal SOS langsung memunculkan peringatan real-time ke pengurus dan pos satpam lengkap dengan blok rumah pelapor, dilengkapi jeda anti-spam 10 menit dan akses pantauan kamera CCTV lingkungan.
              </p>
            </div>
            <div className="pt-4 border-t border-[#E5C98B]/15 text-xs text-emerald-100/70">
              Pos Keamanan melihat direktori rumah tanpa akses data NIK/KK maupun keuangan.
            </div>
          </div>

          <div className="md:col-span-1 bg-white border border-slate-200 rounded-2xl p-5 sm:p-7 flex flex-col justify-between space-y-4 min-w-0">
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-emerald-700">
                  03. Administrasi RT/RW
                </span>
                <FileCheck2 className="w-5 h-5 text-emerald-700 shrink-0" />
              </div>
              <h3 className="text-lg font-bold tracking-tight text-slate-900">
                Surat Pengantar PDF Berstempel &amp; Lampiran Privat
              </h3>
              <p className="text-sm text-slate-600 leading-relaxed">
                Warga mengajukan surat dari rumah dengan lampiran KTP/KK di penyimpanan privat yang aman dan hanya dapat dibuka lewat tautan aman khusus akun berwenang. Ketua RT/Sekretaris menyetujui dengan penomoran otomatis dan langsung siap cetak PDF A4.
              </p>
            </div>
          </div>

          <div className="md:col-span-2 bg-white border border-slate-200 rounded-2xl p-5 sm:p-7 flex flex-col justify-between space-y-5 min-w-0">
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-emerald-700">
                  04. Tata Kelola Warga
                </span>
                <Building2 className="w-5 h-5 text-emerald-700 shrink-0" />
              </div>
              <h3 className="text-xl font-bold tracking-tight text-slate-900">
                Pengumuman, Direktori Warga, Mutasi &amp; Serah Terima Jabatan
              </h3>
              <p className="text-sm text-slate-600 leading-relaxed max-w-xl">
                Dilengkapi impor warga via Excel &amp; CSV anti-dobel, filter per blok rumah, pengaturan urutan variabel surat, pemisahan penghuni lama vs baru, arsip pemulihan anti-hilang, serta log aktivitas pengurus.
              </p>
            </div>
            <div className="pt-4 border-t border-slate-100 flex flex-wrap gap-x-4 gap-y-2 text-xs font-medium text-slate-500">
              <span>Impor &amp; Ekspor Excel/CSV</span>
              <span aria-hidden="true" className="text-slate-300">·</span>
              <span>Arsip Alumni &amp; Pemulihan 1-Klik</span>
              <span aria-hidden="true" className="text-slate-300">·</span>
              <span>Notifikasi Pengurus Real-Time</span>
            </div>
          </div>
        </div>
      </section>

      {/* Pricing & Interactive Simulator (hidden in Android Play Store companion mode) */}
      {!isPlayStoreCompanion && (
        <section
          id="harga"
          className="bg-white border-y border-slate-200 py-14 sm:py-20"
        >
          <div className="max-w-6xl mx-auto px-4 sm:px-8 space-y-8">
            <div className="max-w-2xl space-y-2">
              <p className="text-xs font-semibold text-emerald-700">
                Harga &amp; Simulasi
              </p>
              <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 text-balance">
                Biaya adil dan transparan sesuai jumlah KK aktif
              </h2>
              <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
                RT kecil maupun klaster besar membayar proporsional sesuai jumlah rumah aktif. Perpanjangan otomatis melalui pembayaran Virtual Account Bank resmi.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-5 sm:gap-6">
              <div className="border border-slate-200 rounded-2xl p-5 sm:p-6 flex flex-col justify-between bg-slate-50 min-w-0">
                <div>
                  <p className="text-sm font-semibold text-slate-900">
                    Paket Uji Coba (Trial)
                  </p>
                  <p className="mt-2 text-3xl font-bold font-mono tabular-nums text-slate-900">
                    Gratis
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Berlaku penuh {billingConfig.durasi_trial_hari} hari pertama
                  </p>
                  <ul className="mt-5 space-y-2.5 text-sm text-slate-700">
                    <li className="flex items-start gap-2">
                      <Check className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                      <span>Seluruh fitur operasional aktif penuh</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <Check className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                      <span>Tanpa kewajiban kartu kredit di awal</span>
                    </li>
                  </ul>
                </div>
                <button
                  type="button"
                  onClick={() => setModal('register')}
                  className="mt-6 w-full min-h-[44px] py-2.5 px-4 text-sm font-semibold text-slate-900 bg-white border border-slate-300 rounded-xl hover:bg-slate-100 transition-colors cursor-pointer"
                >
                  Mulai Uji Coba Gratis
                </button>
              </div>

              <div className="border border-slate-200 rounded-2xl p-5 sm:p-6 flex flex-col justify-between bg-white min-w-0">
                <div>
                  <p className="text-sm font-semibold text-slate-900">
                    Paket Bulanan
                  </p>
                  <p className="mt-2 text-3xl font-bold font-mono tabular-nums text-slate-900 break-words">
                    {formatRupiah(billingConfig.harga_per_kk_bulanan)}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    per KK aktif / bulan
                  </p>
                  <ul className="mt-5 space-y-2.5 text-sm text-slate-700">
                    <li className="flex items-start gap-2">
                      <Check className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                      <span>Tagihan fleksibel mengikuti KK aktif</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <Check className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                      <span>Perpanjangan 30 hari otomatis via Virtual Account Bank</span>
                    </li>
                  </ul>
                </div>
                <div className="mt-6 pt-4 border-t border-slate-100 text-xs text-slate-600 flex items-center justify-between gap-2">
                  <span>Estimasi {simKk} KK:</span>
                  <span className="font-mono tabular-nums font-semibold text-slate-900">
                    {formatRupiah(simMonthly.totalTagihan)}/bln
                  </span>
                </div>
              </div>

              <div className="bg-gradient-to-br from-[#071A15] to-[#0C2B22] border-2 border-[#E5C98B]/75 text-white rounded-2xl p-5 sm:p-6 flex flex-col justify-between min-w-0 shadow-md">
                <div>
                  <p className="text-sm font-semibold text-[#E5C98B]">
                    Paket Tahunan · Pilihan Hemat
                  </p>
                  <p className="mt-2 text-3xl font-bold font-mono tabular-nums text-white break-words">
                    {formatRupiah(billingConfig.harga_per_kk_tahunan)}
                  </p>
                  <p className="mt-1 text-xs text-emerald-100/75">
                    per KK aktif / tahun (hemat 2 bulan)
                  </p>
                  <ul className="mt-5 space-y-2.5 text-sm text-emerald-50/90">
                    <li className="flex items-start gap-2">
                      <Check className="w-4 h-4 text-[#E5C98B] shrink-0 mt-0.5" />
                      <span>Perpanjangan langsung 365 hari penuh</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <Check className="w-4 h-4 text-[#E5C98B] shrink-0 mt-0.5" />
                      <span>Aktivasi instan otomatis via Virtual Account Bank</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <Check className="w-4 h-4 text-[#E5C98B] shrink-0 mt-0.5" />
                      <span>Prioritas dukungan migrasi data Excel/CSV</span>
                    </li>
                  </ul>
                </div>
                <div className="mt-6 pt-4 border-t border-[#E5C98B]/20 text-xs text-emerald-100/80 flex items-center justify-between gap-2">
                  <span>Estimasi {simKk} KK:</span>
                  <span className="font-mono tabular-nums font-bold text-[#E5C98B] text-sm">
                    {formatRupiah(simYearly.totalTagihan)}/thn
                  </span>
                </div>
              </div>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-2xl p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4 sm:gap-6">
              <div className="space-y-1 min-w-0">
                <h3 className="text-base font-semibold text-slate-900">
                  Simulasi Biaya Lingkungan Anda
                </h3>
                <p className="text-sm text-slate-600">
                  Masukkan jumlah KK aktif di RT/RW Anda untuk melihat perkiraan biaya langganan (biaya admin VA Rp 4.500/transaksi ditampilkan terpisah saat checkout).
                </p>
              </div>
              <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-3 sm:gap-4 shrink-0">
                <label className="flex items-center gap-2 text-sm text-slate-700">
                  <span>Jumlah KK:</span>
                  <input
                    type="number"
                    min={1}
                    max={5000}
                    value={simKk}
                    onChange={(e) => setSimKk(Math.max(1, Number(e.target.value) || 1))}
                    className="w-24 min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 text-slate-900 rounded-xl"
                  />
                </label>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                  <div>
                    <span className="text-slate-500">Bulanan: </span>
                    <span className="font-mono tabular-nums font-semibold text-slate-900">
                      {formatRupiah(simMonthly.totalTagihan)}
                    </span>
                  </div>
                  <span className="hidden sm:inline text-slate-300">|</span>
                  <div>
                    <span className="text-slate-500">Tahunan: </span>
                    <span className="font-mono tabular-nums font-semibold text-emerald-700">
                      {formatRupiah(simYearly.totalTagihan)}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Public FAQ — 2-Level Role Accordion (Collapsed by Default) */}
      <section id="faq" className="max-w-4xl mx-auto w-full px-4 sm:px-8 py-14 sm:py-20 space-y-6">
        <div className="space-y-1.5">
          <p className="text-xs font-semibold text-emerald-700">
            Bantuan &amp; FAQ
          </p>
          <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
            Pertanyaan yang Sering Diajukan
          </h2>
          <p className="text-sm sm:text-base text-slate-600">
            Pilih kategori peran di bawah untuk membuka panduan singkat penggunaan Homyx Warga.
          </p>
        </div>

        <div className="space-y-3">
          {(
            [
              {
                role: 'pengurus' as const,
                title: 'Panduan Pengurus RT/RW',
                subtitle: 'Pendaftaran lingkungan, impor warga, iuran per KK, buku kas & surat',
                icon: Building2,
                items: publicFaqs.filter((f) => f.target_role === 'pengurus'),
              },
              {
                role: 'warga' as const,
                title: 'Panduan Warga',
                subtitle: 'Login portal, bayar iuran, surat pengantar, pengumuman & darurat SOS',
                icon: Users,
                items: publicFaqs.filter((f) => f.target_role === 'warga'),
              },
              {
                role: 'satpam' as const,
                title: 'Panduan Satpam / Keamanan',
                subtitle: 'Direktori rumah, penanganan sinyal SOS, CCTV & tindak lanjut laporan',
                icon: ShieldCheck,
                items: publicFaqs.filter((f) => f.target_role === 'satpam'),
              },
            ] as const
          )
            .filter((group) => group.items.length > 0)
            .map((group) => {
              const isGroupOpen = openFaqGroup === group.role;
              const GroupIcon = group.icon;

              return (
                <div
                  key={group.role}
                  className={`rounded-2xl border overflow-hidden transition-colors ${
                    isGroupOpen
                      ? 'bg-white border-emerald-300 shadow-sm'
                      : 'bg-white border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <button
                    type="button"
                    aria-expanded={isGroupOpen}
                    onClick={() => {
                      if (isGroupOpen) {
                        setOpenFaqGroup(null);
                        setOpenFaqId(null);
                      } else {
                        setOpenFaqGroup(group.role);
                        setOpenFaqId(null);
                      }
                    }}
                    className={`w-full px-4 sm:px-6 py-4 sm:py-5 flex items-center justify-between gap-3 sm:gap-4 text-left cursor-pointer transition-colors ${
                      isGroupOpen
                        ? 'bg-gradient-to-r from-[#071A15] to-[#0C2B22] text-white'
                        : 'hover:bg-slate-50 text-slate-900'
                    }`}
                  >
                    <div className="flex items-center gap-3 sm:gap-4 min-w-0">
                      <div
                        className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border transition-colors ${
                          isGroupOpen
                            ? 'bg-[#E5C98B]/15 border-[#E5C98B]/40 text-[#E5C98B]'
                            : 'bg-emerald-50 border-emerald-200 text-emerald-700'
                        }`}
                      >
                        <GroupIcon className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <h3
                          className={`text-sm sm:text-base font-bold leading-snug ${
                            isGroupOpen ? 'text-white' : 'text-slate-900'
                          }`}
                        >
                          {group.title}
                        </h3>
                        <p
                          className={`text-xs mt-0.5 line-clamp-1 ${
                            isGroupOpen ? 'text-emerald-100/80' : 'text-slate-500'
                          }`}
                        >
                          {group.subtitle}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
                      <span
                        className={`px-2.5 py-1 rounded-lg text-[11px] sm:text-xs font-mono font-semibold whitespace-nowrap border ${
                          isGroupOpen
                            ? 'bg-[#E5C98B]/15 text-[#E5C98B] border-[#E5C98B]/35'
                            : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                        }`}
                      >
                        {group.items.length} pertanyaan
                      </span>
                      <ChevronDown
                        className={`w-5 h-5 shrink-0 transition-transform duration-200 ${
                          isGroupOpen ? 'rotate-180 text-[#E5C98B]' : 'text-slate-400'
                        }`}
                      />
                    </div>
                  </button>

                  {isGroupOpen && (
                    <div className="divide-y divide-slate-200 border-t border-emerald-900/10 bg-white">
                      {group.items.map((faq) => {
                        const isOpen = openFaqId === faq.id;
                        return (
                          <div key={faq.id}>
                            <button
                              type="button"
                              aria-expanded={isOpen}
                              onClick={() => setOpenFaqId(isOpen ? null : faq.id)}
                              className="w-full px-4 sm:px-6 py-4 flex items-center justify-between gap-3 sm:gap-4 text-left cursor-pointer hover:bg-slate-50 transition-colors"
                            >
                              <div className="min-w-0">
                                <p className="text-xs font-medium text-emerald-700">
                                  {faq.kategori}
                                </p>
                                <p className="text-sm sm:text-[15px] font-semibold text-slate-900 mt-0.5 break-words">
                                  {faq.pertanyaan}
                                </p>
                              </div>
                              <ChevronDown
                                className={`w-4 h-4 text-slate-400 shrink-0 transition-transform duration-200 ${
                                  isOpen ? 'rotate-180 text-emerald-700' : ''
                                }`}
                              />
                            </button>
                            {isOpen && (
                              <div className="px-4 sm:px-6 pb-5 text-sm text-slate-600 leading-relaxed break-words">
                                {faq.jawaban}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
        </div>

        {/* Masih Butuh Bantuan? Executive Card */}
        <div className="bg-gradient-to-r from-[#071A15] to-[#0C2B22] border border-[#E5C98B]/25 text-white rounded-2xl p-5 sm:p-7 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1.5 min-w-0">
            <h3 className="text-base sm:text-lg font-semibold text-white">
              Masih Butuh Bantuan?
            </h3>
            <p className="text-sm text-emerald-100/80 leading-relaxed">
              Tim pendampingan Homyx Warga siap membantu pendaftaran lingkungan baru, migrasi data Excel/CSV, hingga kendala login warga.
            </p>
          </div>
          {waAdminUrl ? (
            <a
              href={waAdminUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-[#071A15] bg-[#E5C98B] hover:bg-[#efd8a4] rounded-xl transition-colors text-center shrink-0"
            >
              <MessageCircle className="w-4 h-4 shrink-0" />
              <span>Hubungi WhatsApp Admin Pusat</span>
            </a>
          ) : (
            <a
              href={`mailto:${contactEmail}`}
              className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-[#071A15] bg-[#E5C98B] hover:bg-[#efd8a4] rounded-xl transition-colors text-center shrink-0"
            >
              <Mail className="w-4 h-4 shrink-0" />
              <span>Hubungi {contactEmail}</span>
            </a>
          )}
        </div>
      </section>

      {/* Official Executive Deep Emerald Footer */}
      <footer className="mt-auto bg-[#071A15] text-emerald-100/80 border-t border-[#E5C98B]/15 px-4 sm:px-8 py-9 sm:py-10">
        <div className="max-w-6xl mx-auto space-y-6">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-5 pb-6 border-b border-white/10">
            <div className="space-y-1.5 min-w-0">
              <HomyxLogo
                variant="dark"
                size={24}
                wordmarkClassName="text-lg font-bold tracking-tight text-white"
              />
              <p className="text-xs sm:text-sm text-emerald-100/70 max-w-md">
                Portal manajemen warga, keuangan kas transparan, persuratan digital, dan keamanan lingkungan untuk RT/RW serta perumahan di Indonesia.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs sm:text-sm">
              <a
                href="/privacy-policy"
                onClick={(e) => {
                  e.preventDefault();
                  navigatePath('/privacy-policy');
                }}
                className="inline-flex items-center min-h-[44px] sm:min-h-[36px] py-1 font-medium text-emerald-100/85 hover:text-[#E5C98B] hover:underline whitespace-nowrap"
              >
                Kebijakan Privasi
              </a>
              <span aria-hidden="true" className="text-white/20">·</span>
              <a
                href="/terms-of-service"
                onClick={(e) => {
                  e.preventDefault();
                  navigatePath('/terms-of-service');
                }}
                className="inline-flex items-center min-h-[44px] sm:min-h-[36px] py-1 font-medium text-emerald-100/85 hover:text-[#E5C98B] hover:underline whitespace-nowrap"
              >
                Syarat &amp; Ketentuan
              </a>
              <span aria-hidden="true" className="text-white/20">·</span>
              <a
                href="/hapus-akun"
                onClick={(e) => {
                  e.preventDefault();
                  navigatePath('/hapus-akun');
                }}
                className="inline-flex items-center min-h-[44px] sm:min-h-[36px] py-1 font-medium text-emerald-100/85 hover:text-rose-300 hover:underline whitespace-nowrap"
              >
                Hapus Akun
              </a>
              <span aria-hidden="true" className="text-white/20">·</span>
              <a
                href="/presentasi"
                onClick={(e) => {
                  e.preventDefault();
                  navigatePath('/presentasi');
                }}
                className="inline-flex items-center min-h-[44px] sm:min-h-[36px] py-1 font-medium text-emerald-100/85 hover:text-[#E5C98B] hover:underline whitespace-nowrap"
              >
                Materi Presentasi
              </a>
              <span aria-hidden="true" className="text-white/20">·</span>
              <a
                href="https://business.homyx.id"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 min-h-[44px] sm:min-h-[36px] py-1 font-semibold text-[#E5C98B] hover:underline whitespace-nowrap"
              >
                <span>Homyx Business</span>
                <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
              </a>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-emerald-100/65">
            <p>© {new Date().getFullYear()} PT Homyx Digital Indonesia. Seluruh hak cipta dilindungi.</p>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <a
                href={`mailto:${contactEmail}`}
                className="font-mono text-emerald-100/85 hover:text-[#E5C98B] hover:underline break-all"
              >
                {contactEmail}
              </a>
              <span aria-hidden="true" className="text-white/20">·</span>
              <a
                href="https://business.homyx.id"
                target="_blank"
                rel="noopener noreferrer"
                className="font-mono text-emerald-100/80 hover:text-[#E5C98B] hover:underline"
              >
                business.homyx.id
              </a>
            </div>
          </div>
        </div>
      </footer>

      {/* Login Modal */}
      {modal === 'login' && (
        <div
          className="fixed inset-0 z-40 bg-[#04110D]/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md my-auto max-h-[92dvh] overflow-y-auto bg-white border border-slate-200 rounded-2xl shadow-2xl overflow-hidden">
            {/* Executive Deep Emerald Modal Header */}
            <div className="bg-gradient-to-r from-[#071A15] to-[#0C2B22] px-5 sm:px-6 py-4 border-b border-[#E5C98B]/20 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <HomyxLogo variant="dark" size={26} showWordmark={false} />
                <div className="min-w-0">
                  <h2 className="text-base sm:text-lg font-bold text-white truncate">
                    Masuk ke Portal Warga
                  </h2>
                  <p className="text-xs text-[#E5C98B]/90 truncate">
                    Akses akun Warga, Pengurus RT/RW, atau Satpam
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setModal(null);
                  setShowForgotPin(false);
                  setForgotError(null);
                  setForgotSuccess(null);
                }}
                className="p-2 min-w-[44px] min-h-[44px] inline-flex items-center justify-center text-emerald-100/80 hover:text-white hover:bg-white/10 rounded-xl cursor-pointer shrink-0 transition-colors"
                aria-label="Tutup"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 sm:p-6 space-y-4 sm:space-y-5">
              <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 rounded-xl">
                <button
                  type="button"
                  onClick={() => {
                    setLoginTab('phone');
                    setFormError(null);
                  }}
                  className={`min-h-[44px] px-2.5 py-2 text-xs sm:text-sm font-semibold rounded-lg transition-colors cursor-pointer ${
                    loginTab === 'phone'
                      ? 'bg-white text-[#071A15] shadow-xs border border-slate-200/80'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  No. HP / Email &amp; PIN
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
                  className={`min-h-[44px] px-2.5 py-2 text-xs sm:text-sm font-semibold rounded-lg transition-colors cursor-pointer ${
                    loginTab === 'google'
                      ? 'bg-white text-[#071A15] shadow-xs border border-slate-200/80'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Akun Google
                </button>
              </div>

              {(formError || authError) && (
                <div className="p-3 text-sm text-red-800 bg-red-50 border border-red-200 rounded-xl break-words">
                  {formError || authError}
                </div>
              )}

              {loginTab === 'google' ? (
                <div className="space-y-4">
                  <p className="text-sm text-slate-600 leading-relaxed">
                    Gunakan akun Google (<span className="font-mono">@gmail.com</span>) yang sudah didaftarkan pengurus RT/RW, atau masuk sebagai Admin Homyx Warga / Pendaftar Lingkungan Baru.
                  </p>
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => void handleGoogleLogin()}
                    className="w-full min-h-[46px] py-3 px-4 text-sm font-semibold text-white bg-[#09221B] hover:bg-[#0C2B22] rounded-xl disabled:opacity-50 transition-colors cursor-pointer"
                  >
                    {isSubmitting ? 'Memproses...' : 'Masuk dengan Google'}
                  </button>
                </div>
              ) : showForgotPin ? (
                <div className="space-y-4">
                  <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 space-y-1">
                    <p className="font-semibold">Lupa PIN untuk akun Nomor HP?</p>
                    <p className="leading-relaxed">
                      Minta Pengurus RT/RW Anda menekan tombol <span className="font-semibold">Reset PIN</span> di menu <span className="font-semibold">Data Warga</span> agar Anda langsung mendapat PIN baru (riwayat iuran &amp; data rumah tetap aman).
                    </p>
                  </div>

                  <form onSubmit={handleForgotEmailReset} className="space-y-3 pt-1">
                    <p className="text-xs text-slate-600 leading-relaxed">
                      Jika Anda login menggunakan <span className="font-semibold">Email asli</span> (Yahoo, Outlook, iCloud, email kantor, dll.), masukkan email Anda untuk menerima tautan reset PIN/Kata Sandi:
                    </p>
                    {forgotError && (
                      <div className="p-2.5 text-xs text-red-800 bg-red-50 border border-red-200 rounded-xl break-words">
                        {forgotError}
                      </div>
                    )}
                    {forgotSuccess && (
                      <div className="p-2.5 text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl break-words">
                        {forgotSuccess}
                      </div>
                    )}
                    <div>
                      <label htmlFor="forgot-email" className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Alamat Email Terdaftar
                      </label>
                      <div className="relative">
                        <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                        <input
                          id="forgot-email"
                          type="email"
                          required
                          value={forgotEmailInput}
                          onChange={(e) => setForgotEmailInput(e.target.value)}
                          placeholder="contoh: budi@yahoo.com"
                          className={ICON_INPUT_CLASS}
                        />
                      </div>
                    </div>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <button
                        type="submit"
                        disabled={isSendingReset}
                        className="flex-1 min-h-[44px] py-2.5 px-4 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-xl disabled:opacity-50 transition-colors cursor-pointer"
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
                        className="min-h-[44px] py-2.5 px-4 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl cursor-pointer"
                      >
                        Kembali
                      </button>
                    </div>
                  </form>
                </div>
              ) : (
                <form onSubmit={handlePhoneLogin} className="space-y-4">
                  <p className="text-xs text-slate-500 leading-relaxed">
                    Khusus warga yang Nomor HP atau Email-nya (Yahoo, Outlook, iCloud, email kantor, dll.) sudah didaftarkan pengurus RT/RW. PIN awal standar dari pengurus (misal: <span className="font-mono font-semibold text-slate-700">123456</span>).
                  </p>
                  <div>
                    <label htmlFor="login-hp" className="block text-xs sm:text-sm font-semibold text-slate-700 mb-1.5">
                      Nomor HP atau Email
                    </label>
                    <div className="relative">
                      <Phone className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        id="login-hp"
                        type="text"
                        required
                        value={phoneInput}
                        onChange={(e) => setPhoneInput(e.target.value)}
                        placeholder="0812xxxx atau budi@yahoo.com"
                        className={ICON_INPUT_CLASS}
                      />
                    </div>
                  </div>
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <label htmlFor="login-pin" className="block text-xs sm:text-sm font-semibold text-slate-700">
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
                        className="text-xs font-semibold text-emerald-700 hover:underline cursor-pointer"
                      >
                        Lupa PIN?
                      </button>
                    </div>
                    <div className="relative">
                      <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        id="login-pin"
                        type="password"
                        required
                        minLength={6}
                        value={pinInput}
                        onChange={(e) => setPinInput(e.target.value)}
                        placeholder="••••••"
                        className={`${ICON_INPUT_CLASS} font-mono`}
                      />
                    </div>
                  </div>
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="w-full min-h-[46px] py-3 px-4 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-xl disabled:opacity-50 transition-colors cursor-pointer"
                  >
                    {isSubmitting ? 'Memverifikasi...' : 'Masuk dengan No. HP / Email & PIN'}
                  </button>
                </form>
              )}

              {!isPlayStoreCompanion && <PWAInstallButton variant="login" />}

              {waAdminUrl && (
                <div className="pt-3 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                  <span className="text-slate-500">Butuh bantuan login atau pendaftaran?</span>
                  <a
                    href={waAdminUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-[36px] font-semibold text-emerald-700 hover:underline shrink-0"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    <span>WhatsApp Admin Pusat</span>
                  </a>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Register New Perumahan Modal */}
      {modal === 'register' && (
        <div
          className="fixed inset-0 z-40 bg-[#04110D]/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg my-auto max-h-[92dvh] overflow-y-auto bg-white border border-slate-200 rounded-2xl shadow-2xl overflow-hidden">
            {/* Executive Deep Emerald Modal Header */}
            <div className="bg-gradient-to-r from-[#071A15] to-[#0C2B22] px-5 sm:px-6 py-4 border-b border-[#E5C98B]/20 flex items-start sm:items-center justify-between gap-3">
              <div className="flex items-start sm:items-center gap-3 min-w-0">
                <HomyxLogo variant="dark" size={28} showWordmark={false} />
                <div className="min-w-0">
                  <h2 className="text-base sm:text-lg font-bold text-white leading-snug">
                    {isPlayStoreCompanion
                      ? 'Daftar Lingkungan Baru'
                      : `Daftar Lingkungan Baru (Gratis ${billingConfig.durasi_trial_hari} Hari)`}
                  </h2>
                  <p className="text-xs text-[#E5C98B]/90 mt-0.5">
                    Anda akan terdaftar sebagai Ketua RT pengelola utama lingkungan.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setModal(null)}
                className="p-2 min-w-[44px] min-h-[44px] inline-flex items-center justify-center text-emerald-100/80 hover:text-white hover:bg-white/10 rounded-xl cursor-pointer shrink-0 transition-colors"
                aria-label="Tutup"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 sm:p-6 space-y-4 sm:space-y-5">
              {(formError || authError) && (
                <div className="p-3 text-sm text-red-800 bg-red-50 border border-red-200 rounded-xl break-words">
                  {formError || authError}
                </div>
              )}

              {!user ? (
                <div className="space-y-4">
                  <div className="space-y-1">
                    <p className="text-xs font-semibold text-emerald-700 flex items-center gap-1.5">
                      <ShieldCheck className="w-4 h-4 shrink-0" />
                      <span>Langkah 1 dari 2 · Autentikasi Akun Pengurus</span>
                    </p>
                    <p className="text-sm text-slate-600 leading-relaxed">
                      Pilih salah satu metode di bawah untuk menghubungkan akun Ketua RT / Pengurus sebelum mengisi data lingkungan.
                    </p>
                  </div>

                  {/* 3 Metode Pendaftaran Tab Selector */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5 p-1 bg-slate-100 rounded-xl">
                    <button
                      type="button"
                      onClick={() => {
                        setRegAuthTab('google');
                        setFormError(null);
                        clearAuthError();
                      }}
                      className={`min-h-[44px] sm:min-h-[40px] py-2 px-2.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                        regAuthTab === 'google'
                          ? 'bg-white text-[#071A15] shadow-xs border border-slate-200/80'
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
                      className={`min-h-[44px] sm:min-h-[40px] py-2 px-2.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                        regAuthTab === 'email'
                          ? 'bg-white text-[#071A15] shadow-xs border border-slate-200/80'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      2. Email &amp; Password
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setRegAuthTab('phone');
                        setFormError(null);
                        clearAuthError();
                      }}
                      className={`min-h-[44px] sm:min-h-[40px] py-2 px-2.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                        regAuthTab === 'phone'
                          ? 'bg-white text-[#071A15] shadow-xs border border-slate-200/80'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      3. No. HP &amp; PIN
                    </button>
                  </div>

                  {/* Tab 1: Akun Google */}
                  {regAuthTab === 'google' && (
                    <div className="space-y-3 pt-1">
                      <p className="text-xs text-slate-500 leading-relaxed">
                        Hubungkan akun Google (<span className="font-mono">@gmail.com</span>) dalam 1 klik untuk langsung lanjut ke pengisian data perumahan.
                      </p>
                      <button
                        type="button"
                        disabled={isSubmitting}
                        onClick={() => void handleGoogleLogin()}
                        className="w-full min-h-[46px] py-3 px-4 text-sm font-semibold text-white bg-[#09221B] hover:bg-[#0C2B22] rounded-xl disabled:opacity-50 cursor-pointer transition-colors"
                      >
                        {isSubmitting ? 'Menghubungkan...' : 'Hubungkan Akun Google'}
                      </button>
                    </div>
                  )}

                  {/* Tab 2: Email & Password (Semua Provider Email) */}
                  {regAuthTab === 'email' && (
                    <form onSubmit={handleRegEmailAuth} className="space-y-3.5 pt-1">
                      <p className="text-xs text-slate-500 leading-relaxed">
                        Gunakan alamat email apa saja (Gmail, Yahoo, Outlook, iCloud, atau email kantor) dengan password minimal 6 karakter.
                      </p>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                          Alamat Email
                        </label>
                        <div className="relative">
                          <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                          <input
                            type="email"
                            required
                            value={regEmailInput}
                            onChange={(e) => setRegEmailInput(e.target.value)}
                            placeholder="ketuart@yahoo.com atau pengurus@outlook.com"
                            className={ICON_INPUT_CLASS}
                          />
                        </div>
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                          Password (minimal 6 karakter)
                        </label>
                        <div className="relative">
                          <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                          <input
                            type="password"
                            required
                            minLength={6}
                            value={regEmailPasswordInput}
                            onChange={(e) => setRegEmailPasswordInput(e.target.value)}
                            placeholder="Minimal 6 karakter"
                            className={ICON_INPUT_CLASS}
                          />
                        </div>
                      </div>
                      <button
                        type="submit"
                        disabled={isSubmitting}
                        className="w-full min-h-[46px] py-3 px-4 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-xl disabled:opacity-50 cursor-pointer transition-colors"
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
                          className="min-h-[44px] sm:min-h-[36px] px-2 text-xs font-semibold text-emerald-700 hover:underline cursor-pointer"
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
                    <form onSubmit={handleRegPhoneAuth} className="space-y-3.5 pt-1">
                      <p className="text-xs text-slate-500 leading-relaxed">
                        Daftar menggunakan Nomor WhatsApp/HP aktif &amp; PIN/Password (gratis tanpa biaya SMS). Nomor HP Anda akan disimpan otomatis ke profil pengurus.
                      </p>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                          Nomor WhatsApp / HP
                        </label>
                        <div className="relative">
                          <Phone className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                          <input
                            type="tel"
                            required
                            value={regPhoneInput}
                            onChange={(e) => setRegPhoneInput(e.target.value)}
                            placeholder="0812xxxxxxxx"
                            className={ICON_INPUT_CLASS}
                          />
                        </div>
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                          Password / PIN (minimal 6 karakter)
                        </label>
                        <div className="relative">
                          <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                          <input
                            type="password"
                            required
                            minLength={6}
                            value={regPhonePinInput}
                            onChange={(e) => setRegPhonePinInput(e.target.value)}
                            placeholder="Minimal 6 digit/karakter"
                            className={`${ICON_INPUT_CLASS} font-mono`}
                          />
                        </div>
                      </div>
                      <button
                        type="submit"
                        disabled={isSubmitting}
                        className="w-full min-h-[46px] py-3 px-4 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-xl disabled:opacity-50 cursor-pointer transition-colors"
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
                          className="min-h-[44px] sm:min-h-[36px] px-2 text-xs font-semibold text-emerald-700 hover:underline cursor-pointer"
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
                  <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-emerald-950">
                    <div className="min-w-0 break-words">
                      <span className="font-semibold text-emerald-800">Langkah 2 dari 2 · </span>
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
                      className="self-start sm:self-auto min-h-[44px] sm:min-h-[36px] px-2 text-xs font-semibold text-emerald-800 hover:underline shrink-0 cursor-pointer"
                    >
                      Ganti Akun
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="min-w-0">
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Nama Perumahan / Cluster
                      </label>
                      <input
                        type="text"
                        required
                        value={namaPerumahan}
                        onChange={(e) => setNamaPerumahan(e.target.value)}
                        placeholder="Griya Harmoni Asri"
                        className={INPUT_CLASS}
                      />
                    </div>
                    <div className="min-w-0">
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        RT / RW
                      </label>
                      <input
                        type="text"
                        required
                        value={rtRw}
                        onChange={(e) => setRtRw(e.target.value)}
                        placeholder="RT 04 / RW 12"
                        className={INPUT_CLASS}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="min-w-0">
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Kelurahan
                      </label>
                      <input
                        type="text"
                        required
                        value={kelurahan}
                        onChange={(e) => setKelurahan(e.target.value)}
                        placeholder="Sukamaju"
                        className={INPUT_CLASS}
                      />
                    </div>
                    <div className="min-w-0">
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Kecamatan
                      </label>
                      <input
                        type="text"
                        required
                        value={kecamatan}
                        onChange={(e) => setKecamatan(e.target.value)}
                        placeholder="Cilodong"
                        className={INPUT_CLASS}
                      />
                    </div>
                    <div className="min-w-0">
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Kota / Kab.
                      </label>
                      <input
                        type="text"
                        required
                        value={kota}
                        onChange={(e) => setKota(e.target.value)}
                        placeholder="Depok"
                        className={INPUT_CLASS}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="min-w-0">
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Nama Ketua RT
                      </label>
                      <input
                        type="text"
                        required
                        value={namaKetua}
                        onChange={(e) => setNamaKetua(e.target.value)}
                        placeholder="Budi Santoso"
                        className={INPUT_CLASS}
                      />
                    </div>
                    <div className="min-w-0">
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Blok / No. Rumah
                      </label>
                      <input
                        type="text"
                        required
                        value={noRumah}
                        onChange={(e) => setNoRumah(e.target.value)}
                        placeholder="B2 / 05"
                        className={INPUT_CLASS}
                      />
                    </div>
                    <div className="min-w-0">
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        No. HP Pengurus
                      </label>
                      <input
                        type="tel"
                        required
                        value={noHpKetua}
                        onChange={(e) => setNoHpKetua(e.target.value)}
                        placeholder="0812xxxx"
                        className={INPUT_CLASS}
                      />
                    </div>
                  </div>

                  <div className="pt-2 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2 sm:gap-3">
                    <button
                      type="button"
                      onClick={() => setModal(null)}
                      className="w-full sm:w-auto min-h-[44px] px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-100 rounded-xl cursor-pointer"
                    >
                      Batal
                    </button>
                    <button
                      type="submit"
                      disabled={isSubmitting}
                      className="w-full sm:w-auto min-h-[46px] px-5 py-2.5 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-xl disabled:opacity-50 cursor-pointer transition-colors"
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

              <div className="pt-4 border-t border-slate-200 text-center text-xs text-slate-500 leading-relaxed">
                Dengan mendaftar, Anda menyetujui{' '}
                <a
                  href="/terms-of-service"
                  onClick={(e) => {
                    e.preventDefault();
                    setModal(null);
                    navigatePath('/terms-of-service');
                  }}
                  className="font-semibold text-emerald-700 hover:underline"
                >
                  Syarat &amp; Ketentuan
                </a>{' '}
                serta{' '}
                <a
                  href="/privacy-policy"
                  onClick={(e) => {
                    e.preventDefault();
                    setModal(null);
                    navigatePath('/privacy-policy');
                  }}
                  className="font-semibold text-emerald-700 hover:underline"
                >
                  Kebijakan Privasi
                </a>{' '}
                Homyx Warga.
              </div>
            </div>
          </div>
        </div>
      )}
      {/* Interactive Client-Side Tanya Homyx Widget (Landing Page Only) */}
      <TanyaHomyxWidget isPlayStoreCompanion={isPlayStoreCompanion} />
    </div>
  );
}
