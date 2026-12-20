import { useState } from 'react';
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

  // Strict Google Play compliance: never display PWA install prompts inside Play Store / Android TWA / WebView / installed PWA
  if (isInstalled || isPlayStoreBlocked) {
    return null;
  }

  const guideModal = showGuide && (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 dark:bg-black/75 p-3 sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-sm my-auto max-h-[90dvh] overflow-y-auto rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-5 shadow-xl space-y-3">
        <div className="flex items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-2.5">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            {showGuide === 'ios'
              ? 'Pasang Homyx di iPhone / iPad'
              : 'Pasang Aplikasi Homyx dari Browser'}
          </h3>
          <button
            type="button"
            onClick={() => setShowGuide(null)}
            className="p-2 min-w-[44px] min-h-[44px] inline-flex items-center justify-center text-slate-400 hover:text-slate-900 dark:hover:text-white rounded-lg cursor-pointer shrink-0"
            aria-label="Tutup"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        {showGuide === 'ios' ? (
          <ol className="text-xs text-slate-600 dark:text-slate-300 space-y-2 list-decimal list-inside leading-relaxed">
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
          <ol className="text-xs text-slate-600 dark:text-slate-300 space-y-2 list-decimal list-inside leading-relaxed">
            <li>
              Di <strong>Chrome Android</strong>, ketuk ikon menu <strong>⋮</strong> di pojok kanan
              atas, lalu pilih <strong>Tambahkan ke layar utama / Instal aplikasi</strong>.
            </li>
            <li>
              Di <strong>Chrome / Edge Komputer</strong>, klik ikon <strong>Instal</strong> di ujung
              kanan kolom alamat browser.
            </li>
            <li>
              Setelah terpasang, ikon Homyx akan muncul di layar utama seperti aplikasi biasa.
            </li>
          </ol>
        )}
        <button
          type="button"
          onClick={() => setShowGuide(null)}
          className="w-full min-h-[44px] py-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-xs font-semibold text-white cursor-pointer"
        >
          Mengerti
        </button>
      </div>
    </div>
  );

  if (variant === 'login') {
    return (
      <>
        <div
          className={`pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2 ${className}`}
        >
          <button
            type="button"
            onClick={() => {
              if (isInstallable) {
                void install();
              } else if (isIOS) {
                setShowGuide('ios');
              } else {
                setShowGuide('browser');
              }
            }}
            className="w-full min-h-[44px] px-3.5 py-2.5 inline-flex items-center justify-center gap-2 text-xs sm:text-sm font-semibold text-emerald-800 dark:text-emerald-200 bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 border border-emerald-200 dark:border-emerald-800/80 rounded-lg transition-colors cursor-pointer"
          >
            {isIOS ? (
              <Smartphone className="w-4 h-4 shrink-0" />
            ) : (
              <Download className="w-4 h-4 shrink-0" />
            )}
            <span>{isIOS ? 'Pasang Aplikasi di iPhone / iPad' : 'Pasang Aplikasi di Perangkat (PWA)'}</span>
          </button>
          <p className="text-[11px] text-center text-slate-500 dark:text-slate-400">
            Akses Homyx lebih cepat langsung dari layar utama tanpa perlu membuka browser.
          </p>
        </div>
        {guideModal}
      </>
    );
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        aria-label="Pasang Aplikasi"
        title="Pasang Aplikasi"
        className={
          variant === 'sidebar'
            ? `w-full min-h-[42px] inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold text-emerald-800 dark:text-emerald-200 bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 border border-emerald-200 dark:border-emerald-800/80 rounded-lg transition-colors cursor-pointer ${className}`
            : `inline-flex items-center justify-center gap-1.5 min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-[40px] px-2.5 sm:px-3 py-2 text-xs font-semibold text-emerald-800 dark:text-emerald-200 bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 border border-emerald-200 dark:border-emerald-800 rounded-lg whitespace-nowrap shrink-0 transition-colors cursor-pointer ${className}`
        }
      >
        <Download className="w-4 h-4 sm:w-3.5 sm:h-3.5 shrink-0" />
        <span className={variant === 'header' ? 'hidden sm:inline' : ''}>Pasang Aplikasi</span>
        {variant === 'header' && <span className="hidden min-[360px]:inline sm:hidden">Pasang</span>}
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowGuide('ios')}
          aria-label="Pasang di iPhone"
          title="Pasang di iPhone"
          className={
            variant === 'sidebar'
              ? `w-full min-h-[42px] inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 rounded-lg transition-colors cursor-pointer ${className}`
              : `inline-flex items-center justify-center gap-1.5 min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-[40px] px-2.5 sm:px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 rounded-lg whitespace-nowrap shrink-0 transition-colors cursor-pointer ${className}`
          }
        >
          <Smartphone className="w-4 h-4 sm:w-3.5 sm:h-3.5 shrink-0" />
          <span className={variant === 'header' ? 'hidden sm:inline' : ''}>Pasang di iPhone</span>
          {variant === 'header' && <span className="hidden min-[360px]:inline sm:hidden">Pasang</span>}
        </button>
        {guideModal}
      </>
    );
  }

  return null;
}

