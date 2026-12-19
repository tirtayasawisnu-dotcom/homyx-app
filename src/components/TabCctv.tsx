import { useMemo, useState, type FormEvent } from 'react';
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { Camera, ExternalLink, Lock, Plus, Power, Trash2, Video } from 'lucide-react';
import { db } from '../firebase';
import { handleFirestoreError, OperationType } from '../lib/firestoreErrors';
import { recordAdminActivity, type AdminAuditActor } from '../services/auditService';
import type { CctvItem, Perumahan, UserRole } from '../types/guyub';
import { sanitizeSafeHttpUrl } from '../utils/urlSafety';

interface TabCctvProps {
  perumahan: Perumahan;
  role: UserRole;
  userUid?: string;
  userEmail?: string;
  actorNama?: string;
}

function getYoutubeEmbedUrl(url: string): string | null {
  try {
    const parsed = new URL(url);
    if (parsed.hostname.includes('youtube.com')) {
      const v = parsed.searchParams.get('v');
      if (v) return `https://www.youtube.com/embed/${v}`;
      if (parsed.pathname.includes('/embed/')) return url;
      if (parsed.pathname.includes('/live/')) {
        const id = parsed.pathname.split('/live/')[1]?.split('/')[0];
        if (id) return `https://www.youtube.com/embed/${id}`;
      }
    }
    if (parsed.hostname === 'youtu.be') {
      const id = parsed.pathname.slice(1);
      if (id) return `https://www.youtube.com/embed/${id}`;
    }
  } catch {
    return null;
  }
  return null;
}

export function TabCctv({ perumahan, role, userUid, userEmail, actorNama }: TabCctvProps) {
  const isPimpinan = role === 'ketua_rt' || role === 'sekretaris' || role === 'pengurus';
  const isPengurus = isPimpinan || role === 'bendahara';
  const isSecurity = role === 'security' || role === 'satpam';
  const canViewPrivate = isPengurus || isSecurity;
  const auditActor: AdminAuditActor | undefined =
    isPimpinan && userUid
      ? { uid: userUid, nama: actorNama || 'Pengurus', email: userEmail, role }
      : undefined;

  const [showForm, setShowForm] = useState(false);
  const [namaTitik, setNamaTitik] = useState('');
  const [lokasi, setLokasi] = useState('');
  const [streamUrl, setStreamUrl] = useState('');
  const [tipeStream, setTipeStream] = useState<CctvItem['tipe_stream']>('youtube');
  const [khususPengurus, setKhususPengurus] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const visibleCameras = useMemo(() => {
    const all = perumahan.daftar_cctv || [];
    if (isPimpinan) return all;
    if (canViewPrivate) return all.filter((c) => c.aktif);
    // Warga: strictly active & public only
    return all.filter((c) => c.aktif && !c.khusus_pengurus);
  }, [perumahan.daftar_cctv, isPimpinan, canViewPrivate]);

  const saveCameraList = async (nextList: CctvItem[], auditDetail?: string) => {
    try {
      await updateDoc(doc(db, 'perumahan', perumahan.id), {
        daftar_cctv: nextList,
        updated_at: serverTimestamp(),
      });
      if (auditDetail) {
        await recordAdminActivity(perumahan.id, auditActor, {
          kategori: 'Pengaturan & Backup',
          jenis_aktivitas: 'Kelola Kamera CCTV',
          detail: auditDetail,
          target_info: `${nextList.length} kamera`,
        });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `perumahan/${perumahan.id}`);
    }
  };

  const handleAddCamera = async (e: FormEvent) => {
    e.preventDefault();
    if (!isPimpinan) return;
    setFormError(null);
    const safeUrl = sanitizeSafeHttpUrl(streamUrl);
    if (!safeUrl) {
      setFormError('URL kamera harus menggunakan tautan http:// atau https:// yang valid.');
      return;
    }
    setIsSaving(true);
    try {
      const next: CctvItem = {
        id: `cctv_${Date.now().toString(36)}`,
        nama_titik: namaTitik.trim(),
        lokasi: lokasi.trim(),
        stream_url: safeUrl,
        tipe_stream: tipeStream,
        aktif: true,
        khusus_pengurus: khususPengurus,
      };
      await saveCameraList(
        [...(perumahan.daftar_cctv || []), next],
        `Menambahkan kamera CCTV "${next.nama_titik}" (${next.lokasi})`
      );
      setNamaTitik('');
      setLokasi('');
      setStreamUrl('');
      setKhususPengurus(false);
      setShowForm(false);
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleActive = async (camId: string) => {
    if (!isPimpinan) return;
    const cam = (perumahan.daftar_cctv || []).find((c) => c.id === camId);
    const next = (perumahan.daftar_cctv || []).map((c) =>
      c.id === camId ? { ...c, aktif: !c.aktif } : c
    );
    await saveCameraList(
      next,
      cam
        ? `${cam.aktif ? 'Menonaktifkan' : 'Mengaktifkan'} kamera CCTV "${cam.nama_titik}"`
        : undefined
    );
  };

  const handleDeleteCamera = async (camId: string) => {
    if (!isPimpinan) return;
    const cam = (perumahan.daftar_cctv || []).find((c) => c.id === camId);
    const next = (perumahan.daftar_cctv || []).filter((c) => c.id !== camId);
    await saveCameraList(
      next,
      cam ? `Menghapus kamera CCTV "${cam.nama_titik}"` : undefined
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">Pantauan CCTV Lingkungan</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Live stream langsung dari URL kamera (YouTube Live, HLS .m3u8, WebRTC/Embed) tanpa membebani kuota penyimpanan.
          </p>
        </div>

        {isPimpinan && (
          <button
            type="button"
            onClick={() => {
              setFormError(null);
              setShowForm((v) => !v);
            }}
            className="w-full sm:w-auto min-h-[44px] sm:min-h-[40px] inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-slate-900 dark:bg-emerald-600 rounded-lg hover:bg-slate-800 dark:hover:bg-emerald-500 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Tambah Kamera CCTV</span>
          </button>
        )}
      </div>

      {isPimpinan && showForm && (
        <form
          onSubmit={handleAddCamera}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 space-y-4 min-w-0"
        >
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Tambah Titik Kamera Baru</h3>
          {formError && (
            <div className="p-3 bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 rounded-lg text-xs text-red-800 dark:text-red-200">
              {formError}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <input
              type="text"
              required
              value={namaTitik}
              onChange={(e) => setNamaTitik(e.target.value)}
              placeholder="Nama titik (misal: Gerbang Utama)"
              className="w-full min-w-0 min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500"
            />
            <input
              type="text"
              required
              value={lokasi}
              onChange={(e) => setLokasi(e.target.value)}
              placeholder="Lokasi (misal: Pos Satpam Depan)"
              className="w-full min-w-0 min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500"
            />
            <select
              value={tipeStream}
              onChange={(e) => setTipeStream(e.target.value as CctvItem['tipe_stream'])}
              className="w-full min-w-0 min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            >
              <option value="youtube">YouTube Live URL</option>
              <option value="hls">HLS (.m3u8) / Video Stream</option>
              <option value="embed">Embed / WebRTC URL</option>
              <option value="direct">Direct IP Cam DDNS URL</option>
            </select>
            <input
              type="url"
              required
              value={streamUrl}
              onChange={(e) => setStreamUrl(e.target.value)}
              placeholder="https://..."
              className="w-full min-w-0 min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500"
            />
          </div>

          <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-3">
            <label className="inline-flex items-center gap-2.5 min-h-[44px] sm:min-h-0 text-sm text-slate-700 dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={khususPengurus}
                onChange={(e) => setKhususPengurus(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 dark:border-slate-700 accent-emerald-600 shrink-0"
              />
              <span>Khusus Pengurus & Satpam (sembunyikan dari warga biasa)</span>
            </label>
            <div className="flex flex-col-reverse sm:flex-row gap-2 w-full sm:w-auto">
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="w-full sm:w-auto min-h-[44px] sm:min-h-[40px] px-4 py-2 text-sm text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={isSaving}
                className="w-full sm:w-auto min-h-[44px] sm:min-h-[40px] px-4 py-2 text-sm font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 cursor-pointer"
              >
                {isSaving ? 'Menyimpan...' : 'Simpan Kamera'}
              </button>
            </div>
          </div>
        </form>
      )}

      {visibleCameras.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 sm:p-10 text-center space-y-2">
          <Camera className="w-8 h-8 text-slate-400 mx-auto" />
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">Belum ada kamera CCTV aktif</h3>
          <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            {isPimpinan
              ? 'Tambahkan tautan live stream kamera CCTV lingkungan Anda di atas.'
              : 'Pengurus belum mengaktifkan kamera CCTV publik untuk lingkungan ini.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {visibleCameras.map((cam) => {
            const safeStreamUrl = sanitizeSafeHttpUrl(cam.stream_url);
            const ytEmbed =
              safeStreamUrl && cam.tipe_stream === 'youtube'
                ? getYoutubeEmbedUrl(safeStreamUrl)
                : null;
            return (
              <article
                key={cam.id}
                className={`bg-white dark:bg-slate-900 border rounded-xl overflow-hidden min-w-0 ${
                  cam.aktif ? 'border-slate-200 dark:border-slate-800' : 'border-slate-200 dark:border-slate-800 opacity-75'
                }`}
              >
                <div className="aspect-video bg-slate-950 flex items-center justify-center relative">
                  {!cam.aktif ? (
                    <div className="text-center text-slate-400 p-4">
                      <Video className="w-8 h-8 mx-auto mb-2 opacity-60" />
                      <p className="text-xs">Kamera sedang dinonaktifkan pengurus</p>
                    </div>
                  ) : !safeStreamUrl ? (
                    <div className="text-center text-slate-400 p-4">
                      <Video className="w-8 h-8 mx-auto mb-2 opacity-60" />
                      <p className="text-xs">Tautan stream kamera tidak valid</p>
                    </div>
                  ) : ytEmbed ? (
                    <iframe
                      src={ytEmbed}
                      title={cam.nama_titik}
                      className="w-full h-full"
                      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                      allowFullScreen
                    />
                  ) : cam.tipe_stream === 'embed' ? (
                    <iframe
                      src={safeStreamUrl}
                      title={cam.nama_titik}
                      className="w-full h-full"
                      allowFullScreen
                    />
                  ) : cam.tipe_stream === 'hls' ? (
                    <video
                      src={safeStreamUrl}
                      controls
                      playsInline
                      className="w-full h-full object-contain bg-black"
                    />
                  ) : (
                    <div className="text-center text-slate-200 p-6 space-y-3">
                      <Camera className="w-8 h-8 mx-auto text-emerald-400" />
                      <p className="text-xs text-slate-300">
                        Stream IP Cam / DDNS langsung
                      </p>
                      <a
                        href={safeStreamUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-[38px] px-3.5 py-2 text-xs font-semibold bg-emerald-700 text-white rounded-lg hover:bg-emerald-800"
                      >
                        <span>Buka Stream Langsung</span>
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    </div>
                  )}
                </div>

                <div className="p-4 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                      <span className="break-words">{cam.lokasi}</span>
                      <span aria-hidden="true">·</span>
                      <span className="uppercase font-mono">{cam.tipe_stream}</span>
                      {canViewPrivate && cam.khusus_pengurus && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400 font-medium">
                            <Lock className="w-3 h-3" />
                            <span>Privat Keamanan</span>
                          </span>
                        </>
                      )}
                    </div>
                    <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 mt-0.5 break-words">
                      {cam.nama_titik}
                    </h3>
                  </div>

                  {/* Read-only for warga, security & bendahara; CRUD strictly for Pimpinan */}
                  {isPimpinan && (
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handleToggleActive(cam.id)}
                        title={cam.aktif ? 'Nonaktifkan' : 'Aktifkan'}
                        aria-label={cam.aktif ? 'Nonaktifkan kamera' : 'Aktifkan kamera'}
                        className={`min-w-[44px] min-h-[44px] sm:min-w-[40px] sm:min-h-[40px] inline-flex items-center justify-center p-2 rounded-lg cursor-pointer ${
                          cam.aktif
                            ? 'text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/60'
                            : 'text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700'
                        }`}
                      >
                        <Power className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteCamera(cam.id)}
                        title="Hapus kamera"
                        aria-label="Hapus kamera"
                        className="min-w-[44px] min-h-[44px] sm:min-w-[40px] sm:min-h-[40px] inline-flex items-center justify-center p-2 text-slate-400 hover:text-red-700 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50 rounded-lg cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
