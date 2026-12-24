import { AlertCircle, AlertTriangle, Building2, CreditCard, Megaphone } from 'lucide-react';
import type {
  Pengumuman,
  Perumahan,
  PlatformAnnouncement,
  TargetedBanner,
  UserRole,
  WargaDirectoryUser,
} from '../types/guyub';
import { formatDateId } from '../utils/imageCompressor';

interface BannersProps {
  perumahan: Perumahan;
  role: UserRole;
  currentUserUid?: string;
  currentWarga: WargaDirectoryUser | null;
  importantPengumuman: Pengumuman[];
  platformAnnouncements: PlatformAnnouncement[];
  targetedBanners?: TargetedBanner[];
  onGoToLangganan: () => void;
  hideBilling?: boolean;
}

const ROLE_LABELS: Record<UserRole, string> = {
  super_admin: 'Super Admin Homyx Warga',
  ketua_rt: 'Ketua RT',
  sekretaris: 'Sekretaris',
  bendahara: 'Bendahara',
  pengurus: 'Pengurus',
  security: 'Satpam / Keamanan',
  satpam: 'Satpam / Keamanan',
  warga: 'Warga',
};

export function Banners({
  perumahan,
  role,
  currentUserUid,
  currentWarga,
  importantPengumuman,
  platformAnnouncements,
  targetedBanners = [],
  onGoToLangganan,
  hideBilling = false,
}: BannersProps) {
  const isPengurus =
    role === 'ketua_rt' ||
    role === 'sekretaris' ||
    role === 'bendahara' ||
    role === 'pengurus';

  // Strictly scoped targeted banners (only for this specific user UID or this specific perumahan ID)
  const scopedTargetedWarnings = targetedBanners.filter((b) => {
    if (!b.aktif || b.tipe !== 'peringatan') return false;
    if (b.scope === 'user') return Boolean(currentUserUid && b.target_uid === currentUserUid);
    if (b.scope === 'perumahan') return b.perumahan_id === perumahan.id;
    return false;
  });
  const scopedTargetedUpdates = targetedBanners.filter((b) => {
    if (!b.aktif || b.tipe === 'peringatan') return false;
    if (b.scope === 'user') return Boolean(currentUserUid && b.target_uid === currentUserUid);
    if (b.scope === 'perumahan') return b.perumahan_id === perumahan.id;
    return false;
  });

  // Non-billing global announcements visible to ALL roles in the housing complex
  const warningPlatform = platformAnnouncements.filter(
    (a) => a.aktif && a.tipe === 'peringatan'
  );
  const nonBillingPlatform = platformAnnouncements.filter(
    (a) => a.aktif && a.tipe !== 'info_harga' && a.tipe !== 'peringatan'
  );
  // Billing / price-change announcements visible ONLY to Pengurus
  const billingPlatform = platformAnnouncements.filter(
    (a) => a.aktif && a.tipe === 'info_harga'
  );

  const expiryMs = perumahan.masa_aktif_hingga ? perumahan.masa_aktif_hingga.toMillis() : 0;
  const daysLeft = expiryMs ? Math.ceil((expiryMs - Date.now()) / (1000 * 60 * 60 * 24)) : 0;
  const isExpired = expiryMs > 0 && daysLeft <= 0;
  const isExpiringSoon = daysLeft > 0 && daysLeft <= 7;

  return (
    <div className="space-y-2 max-w-full no-print">
      {/* Banner 1: Perumahan Lock Banner */}
      <div className="bg-slate-900 dark:bg-slate-900/90 dark:border-b dark:border-slate-800 text-white px-3 sm:px-6 py-2.5">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 text-xs sm:text-sm">
          <div className="flex items-center gap-2 min-w-0 max-w-full">
            <Building2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span className="font-semibold truncate">{perumahan.nama_perumahan}</span>
            <span aria-hidden="true" className="text-slate-400 shrink-0">·</span>
            <span className="text-slate-300 shrink-0">{perumahan.rt_rw}</span>
            <span aria-hidden="true" className="hidden sm:inline text-slate-400">·</span>
            <span className="hidden sm:inline font-mono text-xs text-slate-400">
              ID: {perumahan.id}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-200 min-w-0 max-w-full">
            <span className="truncate max-w-[160px] sm:max-w-none">{currentWarga?.nama || 'Pengguna'}</span>
            {currentWarga?.no_rumah && (
              <>
                <span aria-hidden="true" className="text-slate-500">·</span>
                <span className="shrink-0">Rumah {currentWarga.no_rumah}</span>
              </>
            )}
            <span aria-hidden="true" className="text-slate-500">·</span>
            <span className="font-semibold text-emerald-300 shrink-0">{ROLE_LABELS[role]}</span>
          </div>
        </div>
      </div>

      {/* Warning / Security & Privacy Notice Banner (Targeted first, then Global) */}
      {(scopedTargetedWarnings.length > 0 || warningPlatform.length > 0) && (
        <div className="bg-amber-50 dark:bg-amber-950/60 border-b border-amber-200 dark:border-amber-800/80 px-3 sm:px-6 py-2.5">
          <div className="max-w-7xl mx-auto space-y-1.5">
            {scopedTargetedWarnings.slice(0, 3).map((tb) => (
              <div
                key={tb.id}
                className="flex items-start gap-2.5 text-xs sm:text-sm text-amber-950 dark:text-amber-100 min-w-0"
              >
                <AlertTriangle className="w-4 h-4 text-rose-700 dark:text-rose-400 shrink-0 mt-0.5" />
                <p className="leading-snug min-w-0 break-words">
                  <span className="font-semibold">
                    {tb.scope === 'user'
                      ? 'Pemberitahuan Khusus Akun Anda'
                      : `Pemberitahuan Khusus ${perumahan.nama_perumahan}`}{' '}
                    — {tb.judul}:
                  </span>{' '}
                  <span>{tb.isi}</span>
                </p>
              </div>
            ))}
            {warningPlatform.slice(0, 2).map((pa) => (
              <div
                key={pa.id}
                className="flex items-start gap-2.5 text-xs sm:text-sm text-amber-950 dark:text-amber-100 min-w-0"
              >
                <AlertTriangle className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
                <p className="leading-snug min-w-0 break-words">
                  <span className="font-semibold">Peringatan Sistem Homyx Warga — {pa.judul}:</span>{' '}
                  <span>{pa.isi}</span>
                </p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Banner 2: Non-Billing Information Banner (All Warga, Security, Pengurus) */}
      {(importantPengumuman.length > 0 || scopedTargetedUpdates.length > 0 || nonBillingPlatform.length > 0) && (
        <div className="bg-sky-50 dark:bg-sky-950/60 border-b border-sky-200 dark:border-sky-800/80 px-3 sm:px-6 py-2.5">
          <div className="max-w-7xl mx-auto space-y-1.5">
            {importantPengumuman.slice(0, 2).map((info) => (
              <div key={info.id} className="flex items-start gap-2.5 text-xs sm:text-sm text-sky-950 dark:text-sky-100 min-w-0">
                <Megaphone className="w-4 h-4 text-sky-700 dark:text-sky-400 shrink-0 mt-0.5" />
                <p className="leading-snug min-w-0 break-words">
                  <span className="font-semibold">Pengumuman Penting — {info.judul}:</span>{' '}
                  <span>{info.isi}</span>
                </p>
              </div>
            ))}
            {scopedTargetedUpdates.slice(0, 2).map((tb) => (
              <div key={tb.id} className="flex items-start gap-2.5 text-xs sm:text-sm text-sky-950 dark:text-sky-100 min-w-0">
                <AlertCircle className="w-4 h-4 text-sky-700 dark:text-sky-400 shrink-0 mt-0.5" />
                <p className="leading-snug min-w-0 break-words">
                  <span className="font-semibold">
                    {tb.scope === 'user'
                      ? 'Info Khusus Akun Anda'
                      : `Info Khusus ${perumahan.nama_perumahan}`}{' '}
                    — {tb.judul}:
                  </span>{' '}
                  <span>{tb.isi}</span>
                </p>
              </div>
            ))}
            {nonBillingPlatform.slice(0, 2).map((pa) => (
              <div key={pa.id} className="flex items-start gap-2.5 text-xs sm:text-sm text-sky-950 dark:text-sky-100 min-w-0">
                <AlertCircle className="w-4 h-4 text-sky-700 dark:text-sky-400 shrink-0 mt-0.5" />
                <p className="leading-snug min-w-0 break-words">
                  <span className="font-semibold">Info Homyx Warga — {pa.judul}:</span>{' '}
                  <span>{pa.isi}</span>
                </p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Banner 3: Billing Perumahan & Active Period Banner (STRICTLY Pengurus Only; hidden in Play Store Companion mode) */}
      {isPengurus && !hideBilling && (
        <div
          className={`border-b px-3 sm:px-6 py-2.5 ${
            isExpired
              ? 'bg-red-50 dark:bg-red-950/60 border-red-200 dark:border-red-800/80 text-red-950 dark:text-red-100'
              : isExpiringSoon
              ? 'bg-amber-50 dark:bg-amber-950/60 border-amber-200 dark:border-amber-800/80 text-amber-950 dark:text-amber-100'
              : 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800/80 text-emerald-950 dark:text-emerald-100'
          }`}
        >
          <div className="max-w-7xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs sm:text-sm">
            <div className="flex items-start sm:items-center gap-2.5 min-w-0">
              <CreditCard className="w-4 h-4 shrink-0 mt-0.5 sm:mt-0" />
              <div className="min-w-0 break-words">
                <span>
                  Status Paket:{' '}
                  <span className="font-semibold uppercase">{perumahan.paket_langganan}</span>
                  <span aria-hidden="true" className="mx-2">·</span>
                  {isExpired ? (
                    <span className="font-semibold text-red-700 dark:text-red-300">
                      Masa aktif berakhir ({formatDateId(perumahan.masa_aktif_hingga)})
                    </span>
                  ) : (
                    <span>
                      Sisa masa aktif:{' '}
                      <span className="font-mono tabular-nums font-semibold">
                        {daysLeft} hari
                      </span>{' '}
                      (s.d. {formatDateId(perumahan.masa_aktif_hingga)})
                    </span>
                  )}
                </span>
                {billingPlatform.length > 0 && (
                  <p className="mt-0.5 text-xs opacity-90 break-words">
                    Pembaruan Tarif Admin Homyx Warga: <span className="font-semibold">{billingPlatform[0].judul}</span> — {billingPlatform[0].isi}
                  </p>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={onGoToLangganan}
              className="w-full sm:w-auto min-h-[44px] sm:min-h-[38px] px-3.5 py-2 text-xs font-semibold bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-current/25 rounded-lg hover:bg-white/80 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer text-center"
            >
              Kelola Langganan
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
