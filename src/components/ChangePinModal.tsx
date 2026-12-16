import { useState, type FormEvent } from 'react';
import { CheckCircle2, Eye, EyeOff, KeyRound, X } from 'lucide-react';
import { changeOwnPin } from '../services/authService';

interface ChangePinModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function ChangePinModal({ isOpen, onClose }: ChangePinModalProps) {
  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [showPins, setShowPins] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleClose = () => {
    setCurrentPin('');
    setNewPin('');
    setConfirmPin('');
    setShowPins(false);
    setErrorMsg(null);
    setSuccessMsg(null);
    onClose();
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (newPin.trim().length < 6) {
      setErrorMsg('PIN baru minimal 6 karakter (disarankan 6 digit angka).');
      return;
    }
    if (newPin.trim() !== confirmPin.trim()) {
      setErrorMsg('Konfirmasi PIN baru tidak cocok.');
      return;
    }

    setIsSubmitting(true);
    try {
      await changeOwnPin(currentPin, newPin);
      setSuccessMsg('PIN berhasil diperbarui! Gunakan PIN baru Anda pada login berikutnya.');
      setCurrentPin('');
      setNewPin('');
      setConfirmPin('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memperbarui PIN.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 dark:bg-black/75 flex items-center justify-center p-3 sm:p-4 overflow-y-auto no-print"
      role="dialog"
      aria-modal="true"
      aria-labelledby="change-pin-modal-title"
    >
      <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 space-y-4 my-auto max-h-[92dvh] overflow-y-auto shadow-2xl">
        <div className="flex items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
          <div className="flex items-center gap-2 min-w-0">
            <KeyRound className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0" />
            <h3
              id="change-pin-modal-title"
              className="text-sm sm:text-base font-semibold text-slate-900 dark:text-slate-100 truncate"
            >
              Ganti PIN Akun
            </h3>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="p-2 min-w-[44px] min-h-[44px] inline-flex items-center justify-center text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white rounded-lg cursor-pointer shrink-0"
            aria-label="Tutup"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
          Perbarui PIN login Anda secara berkala agar akun tetap aman. Masukkan PIN lama Anda terlebih dahulu untuk verifikasi.
        </p>

        {errorMsg && (
          <div className="p-3 text-xs sm:text-sm text-red-800 dark:text-red-300 bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 rounded-lg break-words">
            {errorMsg}
          </div>
        )}

        {successMsg && (
          <div className="p-3 text-xs sm:text-sm text-emerald-800 dark:text-emerald-200 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 rounded-lg flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 mt-0.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span className="break-words">{successMsg}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label
              htmlFor="current-pin-input"
              className="block text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-300 mb-1"
            >
              PIN Lama
            </label>
            <input
              id="current-pin-input"
              type={showPins ? 'text' : 'password'}
              required
              minLength={6}
              maxLength={32}
              autoComplete="current-password"
              value={currentPin}
              onChange={(e) => setCurrentPin(e.target.value)}
              placeholder="Masukkan PIN saat ini"
              className="w-full min-h-[44px] px-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
            />
          </div>

          <div>
            <label
              htmlFor="new-pin-input"
              className="block text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-300 mb-1"
            >
              PIN Baru (min. 6 digit)
            </label>
            <input
              id="new-pin-input"
              type={showPins ? 'text' : 'password'}
              required
              minLength={6}
              maxLength={32}
              autoComplete="new-password"
              value={newPin}
              onChange={(e) => setNewPin(e.target.value)}
              placeholder="Contoh: 482910"
              className="w-full min-h-[44px] px-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
            />
          </div>

          <div>
            <label
              htmlFor="confirm-pin-input"
              className="block text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-300 mb-1"
            >
              Ulangi PIN Baru
            </label>
            <input
              id="confirm-pin-input"
              type={showPins ? 'text' : 'password'}
              required
              minLength={6}
              maxLength={32}
              autoComplete="new-password"
              value={confirmPin}
              onChange={(e) => setConfirmPin(e.target.value)}
              placeholder="Ketik ulang PIN baru"
              className="w-full min-h-[44px] px-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
            />
          </div>

          <button
            type="button"
            onClick={() => setShowPins((v) => !v)}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 cursor-pointer"
          >
            {showPins ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            <span>{showPins ? 'Sembunyikan PIN' : 'Tampilkan PIN'}</span>
          </button>

          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={handleClose}
              className="w-full sm:w-auto min-h-[44px] px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
            >
              Tutup
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full sm:w-auto min-h-[44px] px-4 py-2 text-sm font-semibold text-white bg-emerald-700 dark:bg-emerald-600 hover:bg-emerald-800 dark:hover:bg-emerald-500 disabled:opacity-50 rounded-lg cursor-pointer"
            >
              {isSubmitting ? 'Menyimpan...' : 'Simpan PIN Baru'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
