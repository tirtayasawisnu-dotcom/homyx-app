import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { AlertTriangle, CheckCircle2, ShieldAlert, Siren, X } from 'lucide-react';
import { triggerSosAlert, updateSosStatus } from '../services/perumahanService';
import type { SinyalDarurat, UserRole, WargaDirectoryUser } from '../types/guyub';
import { formatDateTimeId } from '../utils/imageCompressor';

const COOLDOWN_MS = 10 * 60 * 1000; // 10 minutes anti-spam per house

interface SosFloatingButtonProps {
  perumahanId: string;
  userUid: string;
  role: UserRole;
  currentWarga: WargaDirectoryUser | null;
  alerts: SinyalDarurat[];
}

export function SosFloatingButton({
  perumahanId,
  userUid,
  role,
  currentWarga,
  alerts,
}: SosFloatingButtonProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [jenisDarurat, setJenisDarurat] = useState('Keamanan / Pencurian');
  const [catatan, setCatatan] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 5000);
    return () => window.clearInterval(id);
  }, []);

  const houseNumber = currentWarga?.no_rumah || 'Gerbang';
  const canHandleSos =
    role === 'ketua_rt' ||
    role === 'sekretaris' ||
    role === 'bendahara' ||
    role === 'pengurus' ||
    role === 'security' ||
    role === 'satpam';

  const activeAlerts = useMemo(
    () => alerts.filter((a) => a.status !== 'selesai'),
    [alerts]
  );

  const lastHouseAlertMs = useMemo(() => {
    const ownHouseAlerts = alerts.filter((a) => a.no_rumah === houseNumber && a.created_at);
    if (ownHouseAlerts.length === 0) return 0;
    return Math.max(...ownHouseAlerts.map((a) => a.created_at!.toMillis()));
  }, [alerts, houseNumber]);

  const remainingCooldownMs = Math.max(0, lastHouseAlertMs + COOLDOWN_MS - nowMs);
  const cooldownMinutes = Math.ceil(remainingCooldownMs / 60000);

  const handleSendSos = async (e: FormEvent) => {
    e.preventDefault();
    if (remainingCooldownMs > 0) return;
    setErrorMsg(null);
    setIsSending(true);
    try {
      await triggerSosAlert(perumahanId, {
        pengirim_uid: userUid,
        pengirim_nama: currentWarga?.nama || 'Warga',
        no_rumah: houseNumber,
        jenis_darurat: jenisDarurat,
        catatan,
      });
      setCatatan('');
      setIsOpen(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengirim sinyal darurat.');
    } finally {
      setIsSending(false);
    }
  };

  const handleUpdateStatus = async (alertId: string, nextStatus: 'ditangani' | 'selesai') => {
    try {
      await updateSosStatus(perumahanId, alertId, nextStatus, currentWarga?.nama || 'Petugas');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memperbarui status SOS.');
    }
  };

  return (
    <>
      {/* Real-time Red Emergency Banner */}
      {activeAlerts.length > 0 && (
        <div className="bg-red-700 text-white px-3 sm:px-6 py-3 border-b border-red-800 no-print">
          <div className="max-w-7xl mx-auto space-y-2">
            {activeAlerts.slice(0, 3).map((al) => (
              <div
                key={al.id}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs sm:text-sm"
              >
                <div className="flex items-start sm:items-center gap-2.5 min-w-0">
                  <Siren className="w-5 h-5 shrink-0 mt-0.5 sm:mt-0" />
                  <div className="min-w-0 break-words">
                    <span className="font-bold">SINYAL DARURAT SOS: {al.jenis_darurat}</span>
                    <span aria-hidden="true" className="mx-2">·</span>
                    <span>
                      Rumah <span className="font-semibold">{al.no_rumah}</span> ({al.pengirim_nama})
                    </span>
                    {al.catatan && (
                      <span className="text-red-100"> — {al.catatan}</span>
                    )}
                    <span className="ml-2 text-xs text-red-200 font-mono">
                      {formatDateTimeId(al.created_at)}
                    </span>
                    {al.status === 'ditangani' && al.ditangani_oleh && (
                      <span className="ml-2 text-xs font-semibold text-amber-200">
                        [Ditangani: {al.ditangani_oleh}]
                      </span>
                    )}
                  </div>
                </div>

                {canHandleSos && (
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {al.status === 'aktif' && (
                      <button
                        type="button"
                        onClick={() => void handleUpdateStatus(al.id, 'ditangani')}
                        className="min-h-[44px] sm:min-h-[36px] px-3 py-1.5 text-xs font-semibold bg-amber-400 text-slate-950 rounded-lg hover:bg-amber-300 cursor-pointer"
                      >
                        Tangani Sekarang
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleUpdateStatus(al.id, 'selesai')}
                      className="min-h-[44px] sm:min-h-[36px] inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold bg-white text-red-800 rounded-lg hover:bg-red-50 cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Selesai</span>
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Floating Bottom-Right SOS Button */}
      <button
        type="button"
        onClick={() => {
          setErrorMsg(null);
          setIsOpen(true);
        }}
        className="fixed bottom-4 right-3 sm:bottom-5 sm:right-5 z-30 inline-flex items-center gap-2 min-h-[44px] px-3.5 py-2.5 sm:px-4 sm:py-3 rounded-full bg-red-600 text-white font-bold text-xs sm:text-sm shadow-lg hover:bg-red-700 active:scale-95 transition-transform cursor-pointer no-print"
        aria-label="Tombol Darurat SOS"
      >
        <ShieldAlert className="w-4 h-4 sm:w-5 sm:h-5 shrink-0" />
        <span>DARURAT SOS</span>
      </button>

      {/* SOS Confirmation Modal */}
      {isOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 dark:bg-black/75 flex items-center justify-center p-3 sm:p-4 overflow-y-auto no-print"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md my-auto max-h-[92dvh] overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-2 text-red-700 dark:text-red-400 min-w-0">
                <AlertTriangle className="w-5 h-5 shrink-0" />
                <h2 className="text-sm sm:text-base font-bold truncate">Kirim Sinyal Darurat (SOS)</h2>
              </div>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="p-2 min-w-[44px] min-h-[44px] inline-flex items-center justify-center text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white rounded-lg cursor-pointer shrink-0"
                aria-label="Tutup"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {remainingCooldownMs > 0 ? (
              <div className="p-4 bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800/80 rounded-lg text-sm text-amber-950 dark:text-amber-100 space-y-1">
                <p className="font-semibold">Jeda Anti-Spam Aktif</p>
                <p>
                  Rumah <span className="font-semibold">{houseNumber}</span> baru saja mengirim sinyal darurat. Anda dapat mengirim lagi dalam{' '}
                  <span className="font-mono font-bold">{cooldownMinutes} menit</span>.
                </p>
              </div>
            ) : (
              <form onSubmit={handleSendSos} className="space-y-4">
                <p className="text-sm text-slate-600 dark:text-slate-300">
                  Sinyal akan langsung tampil sebagai banner merah di layar seluruh warga, satpam gerbang, dan pengurus RT untuk rumah <span className="font-semibold text-slate-900 dark:text-slate-100">{houseNumber}</span>.
                </p>

                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-200 mb-1.5">
                    Jenis Keadaan Darurat
                  </label>
                  <select
                    value={jenisDarurat}
                    onChange={(e) => setJenisDarurat(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2.5 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  >
                    <option value="Keamanan / Pencurian">Keamanan / Pencurian</option>
                    <option value="Kebakaran">Kebakaran</option>
                    <option value="Medis / Ambulans">Medis / Butuh Ambulans</option>
                    <option value="Bencana / Pohon Tumbang">Bencana / Pohon Tumbang</option>
                  </select>
                </div>

                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-200 mb-1.5">
                    Catatan Singkat (Opsional)
                  </label>
                  <input
                    type="text"
                    maxLength={250}
                    value={catatan}
                    onChange={(e) => setCatatan(e.target.value)}
                    placeholder="Contoh: Ada orang mencurigakan di pagar depan"
                    className="w-full min-h-[44px] px-3 py-2.5 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500"
                  />
                </div>

                {errorMsg && (
                  <p className="text-sm text-red-700 dark:text-red-400">{errorMsg}</p>
                )}

                <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2 sm:gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setIsOpen(false)}
                    className="w-full sm:w-auto min-h-[44px] px-4 py-2.5 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={isSending}
                    className="w-full sm:w-auto min-h-[44px] px-5 py-2.5 text-sm font-bold text-white bg-red-600 rounded-lg hover:bg-red-700 disabled:opacity-50 cursor-pointer"
                  >
                    {isSending ? 'Mengirim SOS...' : 'Kirim Sinyal Darurat'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </>
  );
}
