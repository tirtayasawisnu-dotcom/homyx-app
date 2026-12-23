import { useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'header' | 'sidebar' | 'login';
  className?: string;
}

export function PWAInstallButton({
  variant = 'header',
  className = '',
}: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isPlayStoreBlocked, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState<'ios' | 'browser' | null>(null);

  // Automatically hide when already running as installed PWA or inside Play Store / TWA / Android WebView
  if (isInstalled || isPlayStoreBlocked) {
    return null;
  }

  const isDashboardSidebar = variant === 'sidebar';

  const handleInstallClick = () => {
    if (isInstallable) {
      void install();
    } else if (isIOS) {
      setShowGuide('ios');
    } else {
      setShowGuide('browser');
    }
  };

  const guideModalContent = showGuide ? (
    <div
      className={`fixed inset-0 z-[70] flex items-center justify-center p-3 sm:p-4 overflow-y-auto ${
        isDashboardSidebar
          ? 'bg-slate-900/60 dark:bg-black/75'
          : 'bg-[#04110D]/70 backdrop-blur-xs [color-scheme:light]'
      }`}
      role="dialog"
      aria-modal="true"
      aria-label="Panduan Pemasangan Aplikasi Homyx"
    >
      <div
        className={`w-full max-w-sm my-auto max-h-[90dvh] overflow-y-auto rounded-2xl border p-4 sm:p-5 shadow-2xl space-y-3.5 ${
          isDashboardSidebar
            ? 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
            : 'bg-white border-slate-200'
        }`}
      >
        <div
          className={`flex items-center justify-between gap-2 border-b pb-2.5 ${
            isDashboardSidebar ? 'border-slate-200 dark:border-slate-800' : 'border-slate-200'
          }`}
        >
          <h3
            className={`text-sm font-bold ${
              isDashboardSidebar ? 'text-slate-900 dark:text-slate-100' : 'text-slate-900'
            }`}
          >
            {showGuide === 'ios'
              ? 'Pasang Homyx di iPhone / iPad'
              : 'Pasang Aplikasi Homyx di Perangkat'}
          </h3>
          <button
            type="button"
            onClick={() => setShowGuide(null)}
            className={`p-2 min-w-[44px] min-h-[44px] inline-flex items-center justify-center text-slate-400 rounded-xl cursor-pointer shrink-0 ${
              isDashboardSidebar ? 'hover:text-slate-900 dark:hover:text-white' : 'hover:text-slate-900'
            }`}
            aria-label="Tutup"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {showGuide === 'ios' ? (
          <ol
            className={`text-xs space-y-2.5 list-decimal list-inside leading-relaxed ${
              isDashboardSidebar ? 'text-slate-600 dark:text-slate-300' : 'text-slate-600'
            }`}
          >
            <li>
              Pastikan tautan terbuka di browser <strong>Safari</strong> (jika dari WhatsApp, ketuk ikon
              kompas / <strong>Buka di Safari</strong>).
            </li>
            <li>
              Ketuk tombol <strong>Bagikan (Share)</strong> di bilah bawah atau atas browser Safari.
            </li>
            <li>
              Gulir ke bawah dan pilih{' '}
              <strong>Tambahkan ke Layar Utama (Add to Home Screen)</strong>.
            </li>
            <li>
              Ketuk <strong>Tambah (Add)</strong> untuk memasang ikon Homyx di layar utama Anda.
            </li>
          </ol>
        ) : (
          <ol
            className={`text-xs space-y-2.5 list-decimal list-inside leading-relaxed ${
              isDashboardSidebar ? 'text-slate-600 dark:text-slate-300' : 'text-slate-600'
            }`}
          >
            <li>
              Jika membuka dari <strong>WhatsApp</strong>, ketuk ikon menu <strong>⋮</strong> lalu pilih{' '}
              <strong>Buka di Chrome</strong> terlebih dahulu.
            </li>
            <li>
              Di <strong>Chrome Android</strong>, ketuk ikon menu <strong>⋮</strong> di pojok kanan
              atas, lalu pilih <strong>Tambahkan ke layar utama / Instal aplikasi</strong>.
            </li>
            <li>
              Di <strong>Chrome / Edge Komputer</strong>, klik ikon <strong>Instal</strong> di ujung
              kanan kolom alamat browser.
            </li>
            <li>
              Setelah terpasang, ikon Homyx akan muncul di layar utama HP seperti aplikasi biasa.
            </li>
          </ol>
        )}

        <button
          type="button"
          onClick={() => setShowGuide(null)}
          className="w-full min-h-[44px] py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-xs font-semibold text-white cursor-pointer transition-colors"
        >
          Mengerti
        </button>
      </div>
    </div>
  ) : null;

  const guideModal =
    guideModalContent && typeof document !== 'undefined'
      ? createPortal(guideModalContent, document.body)
      : guideModalContent;

  if (variant === 'login') {
    return (
      <>
        <div className={`pt-3.5 border-t border-slate-200 space-y-2 ${className}`}>
          <button
            type="button"
            onClick={handleInstallClick}
            className="w-full min-h-[46px] px-3.5 py-2.5 inline-flex items-center justify-center gap-2 text-xs sm:text-sm font-semibold text-[#071A15] bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 rounded-xl transition-colors cursor-pointer"
          >
            {isIOS ? (
              <Smartphone className="w-4 h-4 text-emerald-700 shrink-0" />
            ) : (
              <Download className="w-4 h-4 text-emerald-700 shrink-0" />
            )}
            <span>
              {isIOS
                ? 'Pasang Aplikasi di iPhone / iPad'
                : 'Install Aplikasi ke Layar Utama (PWA)'}
            </span>
          </button>
          <p className="text-[11px] text-center text-slate-500 leading-relaxed">
            Pasang sekali dari browser agar akses portal warga lebih cepat langsung dari layar utama HP.
          </p>
        </div>
        {guideModal}
      </>
    );
  }

  if (variant === 'sidebar') {
    return (
      <>
        <button
          type="button"
          onClick={handleInstallClick}
          aria-label={isIOS ? 'Pasang Homyx di iPhone' : 'Install Aplikasi Homyx'}
          title={isIOS ? 'Pasang di iPhone / Safari' : 'Install Aplikasi ke Perangkat (PWA)'}
          className={`w-full min-h-[42px] inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold text-emerald-800 dark:text-emerald-200 bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 border border-emerald-200 dark:border-emerald-800/80 rounded-xl transition-colors cursor-pointer ${className}`}
        >
          {isIOS ? (
            <Smartphone className="w-4 h-4 shrink-0" />
          ) : (
            <Download className="w-4 h-4 shrink-0" />
          )}
          <span>{isIOS ? 'Pasang di iPhone' : 'Install Aplikasi (PWA)'}</span>
        </button>
        {guideModal}
      </>
    );
  }

  // Default: variant === 'header' (always visible for browser visitors until installed)
  return (
    <>
      <button
        type="button"
        onClick={handleInstallClick}
        aria-label={isIOS ? 'Pasang Homyx di iPhone' : 'Install Aplikasi Homyx'}
        title={isIOS ? 'Pasang Aplikasi di iPhone / Safari' : 'Install Aplikasi ke Layar Utama (PWA)'}
        className={`inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-[40px] px-2.5 sm:px-3.5 py-2 text-xs font-semibold text-[#E5C98B] bg-[#E5C98B]/12 hover:bg-[#E5C98B]/22 border border-[#E5C98B]/45 rounded-lg whitespace-nowrap shrink-0 transition-colors cursor-pointer ${className}`}
      >
        {isIOS ? (
          <Smartphone className="w-4 h-4 sm:w-3.5 sm:h-3.5 shrink-0" />
        ) : (
          <Download className="w-4 h-4 sm:w-3.5 sm:h-3.5 shrink-0" />
        )}
        <span className="hidden sm:inline">
          {isIOS ? 'Pasang di iPhone' : 'Install Aplikasi'}
        </span>
        <span className="sm:hidden">Install</span>
      </button>
      {guideModal}
    </>
  );
}
