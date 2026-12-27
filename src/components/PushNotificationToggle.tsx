import { useCallback, useEffect, useState } from 'react';
import { Bell, BellOff, BellRing, Info, Loader2, Share } from 'lucide-react';
import {
  getPushSubscriptionStatus,
  isPushConfigured,
  subscribeHomyxPush,
  unsubscribeHomyxPush,
  type PushSubscriptionStatus,
} from '../utils/webPush';

interface PushNotificationToggleProps {
  perumahanId: string;
  role: string;
  nama?: string;
  variant?: 'card' | 'compact';
}

export function PushNotificationToggle({
  perumahanId,
  role,
  nama,
  variant = 'card',
}: PushNotificationToggleProps) {
  const [status, setStatus] = useState<PushSubscriptionStatus | 'loading'>('loading');
  const [isBusy, setIsBusy] = useState(false);

  const isWarga = role === 'warga';

  const refreshStatus = useCallback(async () => {
    const next = await getPushSubscriptionStatus();
    setStatus(next);
  }, []);

  useEffect(() => {
    void refreshStatus();
  }, [refreshStatus]);

  const handleToggle = async () => {
    if (isBusy || status === 'loading' || status === 'unsupported' || status === 'ios_need_pwa') {
      return;
    }
    setIsBusy(true);
    try {
      if (status === 'subscribed') {
        await unsubscribeHomyxPush({ perumahanId, role });
      } else {
        await subscribeHomyxPush({ perumahanId, role, nama });
      }
      await refreshStatus();
    } finally {
      setIsBusy(false);
    }
  };

  const configured = isPushConfigured();

  if (variant === 'compact') {
    return (
      <div className="px-2.5 py-2 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700/80 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            {status === 'subscribed' ? (
              <BellRing className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            ) : (
              <Bell className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
            )}
            <div className="min-w-0">
              <p className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">
                Notifikasi HP (Real-time)
              </p>
              <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                {status === 'loading'
                  ? 'Memeriksa status perangkat...'
                  : status === 'subscribed'
                  ? 'Aktif di perangkat ini'
                  : status === 'ios_need_pwa'
                  ? 'Pasang ke Layar Utama dulu (iPhone)'
                  : status === 'denied'
                  ? 'Izin diblokir di browser'
                  : status === 'unsupported'
                  ? 'Browser belum mendukung'
                  : 'Belum diaktifkan'}
              </p>
            </div>
          </div>

          {(status === 'subscribed' || status === 'unsubscribed') && (
            <button
              type="button"
              disabled={isBusy || !configured}
              onClick={() => void handleToggle()}
              className={`px-2.5 py-1.5 min-h-[32px] text-[11px] font-semibold rounded-lg transition-colors shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                status === 'subscribed'
                  ? 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-300 dark:hover:bg-slate-600'
                  : 'bg-emerald-700 hover:bg-emerald-800 text-white'
              }`}
            >
              {isBusy ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : status === 'subscribed' ? (
                'Matikan'
              ) : (
                'Aktifkan'
              )}
            </button>
          )}
        </div>

        {status === 'ios_need_pwa' && (
          <div className="flex items-start gap-1.5 text-[11px] leading-snug text-amber-900 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800/80 rounded-lg p-2">
            <Share className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-700 dark:text-amber-400" />
            <span>
              Khusus iPhone/iPad: ketuk tombol <strong>Bagikan (Share)</strong> di Safari lalu pilih{' '}
              <strong>Tambah ke Layar Utama</strong>, kemudian buka aplikasi dari layar utama untuk
              mengaktifkan notifikasi HP.
            </span>
          </div>
        )}

        {status === 'denied' && (
          <p className="text-[10px] leading-snug text-rose-700 dark:text-rose-300">
            Izin notifikasi diblokir. Aktifkan kembali melalui pengaturan situs browser Anda.
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 space-y-3">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <div
            className={`w-10 h-10 rounded-xl inline-flex items-center justify-center shrink-0 ${
              status === 'subscribed'
                ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-400'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
            }`}
          >
            {status === 'subscribed' ? (
              <BellRing className="w-5 h-5" />
            ) : status === 'denied' || status === 'unsupported' ? (
              <BellOff className="w-5 h-5" />
            ) : (
              <Bell className="w-5 h-5" />
            )}
          </div>
          <div className="min-w-0 space-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Notifikasi HP (Real-time)
              </h3>
              {status === 'subscribed' && (
                <span className="px-2 py-0.5 text-[10px] font-semibold rounded bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                  Aktif
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              {isWarga
                ? 'Terima pemberitahuan langsung di HP saat ada pengumuman lingkungan, iuran dikonfirmasi lunas, atau surat pengantar Anda sudah siap.'
                : 'Terima pemberitahuan langsung di HP saat warga mengunggah bukti iuran, mengajukan surat, mengirim laporan, atau menekan tombol darurat SOS.'}
            </p>
          </div>
        </div>

        {(status === 'subscribed' || status === 'unsubscribed' || status === 'loading') && (
          <button
            type="button"
            disabled={isBusy || status === 'loading' || !configured}
            onClick={() => void handleToggle()}
            className={`w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] sm:min-h-[40px] text-xs font-semibold rounded-lg transition-colors shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
              status === 'subscribed'
                ? 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700'
                : 'bg-emerald-700 hover:bg-emerald-800 text-white'
            }`}
          >
            {isBusy || status === 'loading' ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Memproses...</span>
              </>
            ) : status === 'subscribed' ? (
              <>
                <BellOff className="w-4 h-4" />
                <span>Nonaktifkan Notifikasi</span>
              </>
            ) : (
              <>
                <BellRing className="w-4 h-4" />
                <span>Aktifkan Notifikasi HP</span>
              </>
            )}
          </button>
        )}
      </div>

      {status === 'ios_need_pwa' && (
        <div className="flex items-start gap-2.5 p-3 rounded-lg bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-xs text-amber-950 dark:text-amber-100 leading-relaxed">
          <Share className="w-4 h-4 shrink-0 mt-0.5 text-amber-700 dark:text-amber-400" />
          <div>
            <p className="font-semibold">Tips untuk Pengguna iPhone / iPad</p>
            <p className="mt-0.5 text-amber-900/90 dark:text-amber-200/90">
              Ketuk ikon <strong>Bagikan (Share)</strong> di bagian bawah browser Safari, pilih{' '}
              <strong>Tambah ke Layar Utama (Add to Home Screen)</strong>, lalu buka Homyx Warga
              dari ikon di layar utama untuk mengaktifkan notifikasi HP.
            </p>
          </div>
        </div>
      )}

      {status === 'denied' && (
        <div className="flex items-start gap-2 p-3 rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-xs text-rose-800 dark:text-rose-200">
          <Info className="w-4 h-4 shrink-0 mt-0.5" />
          <span>
            Izin notifikasi saat ini diblokir oleh browser Anda. Silakan izinkan notifikasi untuk
            situs ini melalui menu Pengaturan Browser lalu muat ulang halaman.
          </span>
        </div>
      )}

      {status === 'unsupported' && (
        <div className="flex items-start gap-2 p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300">
          <Info className="w-4 h-4 shrink-0 mt-0.5" />
          <span>
            Browser atau perangkat yang Anda gunakan saat ini belum mendukung fitur Notifikasi Web
            Push. Anda tetap dapat memantau pembaruan melalui ikon Lonceng Notifikasi di bagian
            atas aplikasi.
          </span>
        </div>
      )}
    </div>
  );
}
