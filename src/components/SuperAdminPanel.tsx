import { useEffect, useState, type FormEvent } from 'react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
} from 'firebase/firestore';
import { Check, Eye, ExternalLink, Loader2, LogOut, Plus, ShieldCheck, Trash2, Users, X } from 'lucide-react';
import { db } from '../firebase';
import { useFirebase } from '../contexts/FirebaseContext';
import { handleFirestoreError, OperationType } from '../lib/firestoreErrors';
import {
  createPlatformAnnouncement,
  updatePlatformBillingConfig,
  verifyPembayaranLangganan,
} from '../services/billingService';
import type {
  FaqPanduan,
  InvitedWarga,
  LaporanBug,
  LogAktivitasAdmin,
  PembayaranLangganan,
  Perumahan,
  PlatformAnnouncement,
  PlatformBillingConfig,
  WargaDirectoryUser,
} from '../types/guyub';
import { uploadToCloudinary } from '../utils/cloudinaryUploader';
import {
  formatDateId,
  formatDateTimeId,
  formatRupiah,
} from '../utils/imageCompressor';
import {
  buildUnifiedUsersForPerumahan,
  SuperAdminPerumahanDetailModal,
} from './SuperAdminPerumahanDetailModal';
import { TabKelolaCms } from './TabKelolaCms';
import { TabLogAktivitas } from './TabLogAktivitas';

export function SuperAdminPanel() {
  const { user, billingConfig, signOutUser } = useFirebase();
  const [activeTab, setActiveTab] = useState<
    'cms' | 'tenants' | 'verifikasi' | 'tarif' | 'broadcast' | 'faq' | 'bug' | 'log_aktivitas'
  >('cms');
  const [perumahanList, setPerumahanList] = useState<Perumahan[]>([]);
  const [dirUsersByPerumahan, setDirUsersByPerumahan] = useState<
    Record<string, WargaDirectoryUser[]>
  >({});
  const [invitedList, setInvitedList] = useState<InvitedWarga[]>([]);
  const [selectedPerumahanId, setSelectedPerumahanId] = useState<string | null>(null);
  const [trxList, setTrxList] = useState<PembayaranLangganan[]>([]);
  const [announcements, setAnnouncements] = useState<PlatformAnnouncement[]>([]);
  const [faqs, setFaqs] = useState<FaqPanduan[]>([]);
  const [bugList, setBugList] = useState<LaporanBug[]>([]);
  const [adminLogs, setAdminLogs] = useState<LogAktivitasAdmin[]>([]);
  const [bugNotes, setBugNotes] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  // Billing Config form
  const [cfg, setCfg] = useState<PlatformBillingConfig>(billingConfig);
  useEffect(() => {
    setCfg(billingConfig);
  }, [billingConfig]);

  // Broadcast form
  const [bcJudul, setBcJudul] = useState('');
  const [bcIsi, setBcIsi] = useState('');
  const [bcTipe, setBcTipe] = useState<PlatformAnnouncement['tipe']>('pembaruan_fitur');

  // FAQ form
  const [faqRole, setFaqRole] = useState<FaqPanduan['target_role']>('warga');
  const [faqKat, setFaqKat] = useState('Umum');
  const [faqTanya, setFaqTanya] = useState('');
  const [faqJawab, setFaqJawab] = useState('');

  useEffect(() => {
    const u1 = onSnapshot(query(collection(db, 'perumahan'), limit(50)), (snap) => {
      setPerumahanList(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Perumahan, 'id'>) })));
    });
    const u2 = onSnapshot(
      query(collection(db, 'pembayaran_langganan'), orderBy('created_at', 'desc'), limit(50)),
      (snap) => {
        setTrxList(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PembayaranLangganan, 'id'>) }))
        );
      }
    );
    const u3 = onSnapshot(
      query(collection(db, 'platform_announcements'), orderBy('created_at', 'desc'), limit(30)),
      (snap) => {
        setAnnouncements(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PlatformAnnouncement, 'id'>) }))
        );
      }
    );
    const u4 = onSnapshot(
      query(collection(db, 'faq_panduan'), orderBy('urutan', 'asc'), limit(50)),
      (snap) => {
        setFaqs(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<FaqPanduan, 'id'>) })));
      }
    );
    const u5 = onSnapshot(
      query(collection(db, 'laporan_bug'), orderBy('created_at', 'desc'), limit(100)),
      (snap) => {
        setBugList(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<LaporanBug, 'id'>) })));
      }
    );
    const u6 = onSnapshot(
      query(collection(db, 'log_aktivitas_admin'), orderBy('created_at', 'desc'), limit(100)),
      (snap) => {
        setAdminLogs(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<LogAktivitasAdmin, 'id'>) }))
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'log_aktivitas_admin')
    );
    const u7 = onSnapshot(
      collection(db, 'invited_warga'),
      (snap) => {
        setInvitedList(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<InvitedWarga, 'id'>) }))
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'invited_warga')
    );
    return () => {
      u1();
      u2();
      u3();
      u4();
      u5();
      u6();
      u7();
    };
  }, []);

  // Subscribe to perumahan/{id}/users for each housing complex to display real-time active Pengurus & Warga counts
  useEffect(() => {
    if (perumahanList.length === 0) return;
    const unsubs = perumahanList.map((p) =>
      onSnapshot(
        collection(db, 'perumahan', p.id, 'users'),
        (snap) => {
          const users = snap.docs.map((d) => d.data() as WargaDirectoryUser);
          setDirUsersByPerumahan((prev) => ({ ...prev, [p.id]: users }));
        },
        (err) => handleFirestoreError(err, OperationType.LIST, `perumahan/${p.id}/users`)
      )
    );
    return () => {
      unsubs.forEach((unsub) => unsub());
    };
  }, [perumahanList]);

  const handleVerifyTrx = async (trx: PembayaranLangganan, decision: 'lunas' | 'ditolak') => {
    setIsBusy(true);
    setFeedback(null);
    try {
      await verifyPembayaranLangganan(trx, decision, user?.email || 'Super Admin');
      setFeedback(
        decision === 'lunas'
          ? `Pembayaran ${trx.nama_perumahan} disetujui & masa aktif diperpanjang otomatis via runTransaction.`
          : `Pembayaran ${trx.nama_perumahan} ditolak.`
      );
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Gagal memverifikasi pembayaran.');
    } finally {
      setIsBusy(false);
    }
  };

  const handleSaveTarif = async (e: FormEvent) => {
    e.preventDefault();
    setIsBusy(true);
    setFeedback(null);
    try {
      await updatePlatformBillingConfig({
        ...cfg,
        harga_per_kk_bulanan: Number(cfg.harga_per_kk_bulanan),
        harga_per_kk_tahunan: Number(cfg.harga_per_kk_tahunan),
        durasi_trial_hari: Number(cfg.durasi_trial_hari),
      });
      setFeedback('Tarif & metode pembayaran SaaS berhasil diperbarui.');
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Gagal menyimpan konfigurasi tarif.');
    } finally {
      setIsBusy(false);
    }
  };

  const handleUploadSaasQris = async (file: File) => {
    setIsBusy(true);
    setFeedback(null);
    try {
      const secureUrl = await uploadToCloudinary(file, 'guyubyuk/qris');
      const nextCfg: PlatformBillingConfig = {
        ...cfg,
        harga_per_kk_bulanan: Number(cfg.harga_per_kk_bulanan),
        harga_per_kk_tahunan: Number(cfg.harga_per_kk_tahunan),
        durasi_trial_hari: Number(cfg.durasi_trial_hari),
        qris_image_url: secureUrl,
      };
      setCfg(nextCfg);
      await updatePlatformBillingConfig(nextCfg);
      setFeedback('Foto QRIS Langganan SaaS berhasil diunggah ke Cloudinary & disimpan ke Firestore.');
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Gagal unggah QRIS SaaS ke Cloudinary.');
    } finally {
      setIsBusy(false);
    }
  };

  const handleSendBroadcast = async (e: FormEvent) => {
    e.preventDefault();
    setIsBusy(true);
    setFeedback(null);
    try {
      await createPlatformAnnouncement({
        judul: bcJudul,
        isi: bcIsi,
        tipe: bcTipe,
        dibuat_oleh: user?.displayName || user?.email || 'Super Admin',
      });
      setBcJudul('');
      setBcIsi('');
      setFeedback('Broadcast pengumuman platform diterbitkan.');
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Gagal mengirim broadcast.');
    } finally {
      setIsBusy(false);
    }
  };

  const handleAddFaq = async (e: FormEvent) => {
    e.preventDefault();
    setIsBusy(true);
    try {
      await addDoc(collection(db, 'faq_panduan'), {
        target_role: faqRole,
        kategori: faqKat.trim(),
        pertanyaan: faqTanya.trim(),
        jawaban: faqJawab.trim(),
        urutan: faqs.length + 1,
      });
      setFaqTanya('');
      setFaqJawab('');
      setFeedback('FAQ baru ditambahkan.');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'faq_panduan');
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="bg-slate-900 text-white px-4 sm:px-8 h-16 flex items-center justify-between gap-6">
        <div className="flex items-center gap-3">
          <span className="text-lg font-bold tracking-tight">GuyubYuk</span>
          <span className="text-slate-400">·</span>
          <span className="text-sm text-emerald-300 font-medium">Konsol Super Admin</span>
        </div>
        <div className="flex items-center gap-3 text-xs">
          <span className="hidden sm:inline text-slate-300">{user?.email}</span>
          <button
            type="button"
            onClick={() => void signOutUser()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-800 hover:bg-slate-700 rounded-lg cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Keluar</span>
          </button>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 sm:px-8 py-6 space-y-6">
        <div className="flex flex-wrap gap-1.5 p-1 bg-slate-200/70 rounded-lg">
          {(
            [
              ['cms', 'Konten Global (CMS)'],
              ['tenants', `Daftar Perumahan (${perumahanList.length})`],
              ['verifikasi', `Verifikasi Langganan (${trxList.filter((t) => t.status === 'menunggu_verifikasi').length})`],
              ['tarif', 'Tarif & QRIS SaaS'],
              ['broadcast', 'Broadcast Pengumuman'],
              ['faq', 'Kelola FAQ'],
              ['bug', `Laporan Bug (${bugList.filter((b) => b.status === 'baru').length})`],
              ['log_aktivitas', `Log Aktivitas Admin (${adminLogs.length})`],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTab(id)}
              className={`px-3.5 py-2 text-xs font-semibold rounded-md cursor-pointer ${
                activeTab === id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {feedback && (
          <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-sm text-emerald-900">
            {feedback}
          </div>
        )}

        {activeTab === 'cms' && user && (
          <TabKelolaCms
            userUid={user.uid}
            userEmail={user.email || undefined}
            authorName={user.displayName || user.email || 'Super Admin'}
            role="super_admin"
            perumahanId="ALL"
            perumahanList={perumahanList}
          />
        )}

        {activeTab === 'log_aktivitas' && (
          <TabLogAktivitas
            perumahanId="global_admin"
            namaPerumahan="Seluruh Platform GuyubYuk (Super Admin & Pengurus)"
            role="super_admin"
            logs={adminLogs}
          />
        )}

        {activeTab === 'tenants' && (
          <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs text-slate-500">
                  <th className="py-3 px-4 font-semibold">ID & Nama Perumahan</th>
                  <th className="py-3 px-4 font-semibold">Pengurus Aktif</th>
                  <th className="py-3 px-4 font-semibold">Warga Aktif</th>
                  <th className="py-3 px-4 font-semibold">Iuran Bulanan</th>
                  <th className="py-3 px-4 font-semibold">Paket & Masa Aktif</th>
                  <th className="py-3 px-4 font-semibold text-right">Status & Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {perumahanList.map((p) => {
                  const dirUsers = dirUsersByPerumahan[p.id] || [];
                  const unified = buildUnifiedUsersForPerumahan(p.id, dirUsers, {}, invitedList);
                  const activePengurusCount = unified.filter(
                    (u) =>
                      u.isActive &&
                      [
                        'ketua_rt',
                        'sekretaris',
                        'bendahara',
                        'pengurus',
                        'security',
                        'satpam',
                      ].includes(u.role)
                  ).length;
                  const activeWargaCount = unified.filter(
                    (u) => u.isActive && u.role === 'warga'
                  ).length;

                  return (
                    <tr key={p.id} className="hover:bg-slate-50/70">
                      <td className="py-3.5 px-4">
                        <p className="font-semibold text-slate-900">{p.nama_perumahan}</p>
                        <p className="text-xs font-mono text-slate-500">
                          {p.id} · {p.rt_rw}
                          {p.kota ? ` · ${p.kota}` : ''}
                        </p>
                      </td>
                      <td className="py-3.5 px-4">
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold bg-blue-50 text-blue-700 border border-blue-200">
                          <ShieldCheck className="w-3.5 h-3.5" />
                          <span>{activePengurusCount} Pengurus</span>
                        </span>
                      </td>
                      <td className="py-3.5 px-4">
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold bg-amber-50 text-amber-800 border border-amber-200">
                          <Users className="w-3.5 h-3.5" />
                          <span>{activeWargaCount} Warga</span>
                        </span>
                      </td>
                      <td className="py-3.5 px-4">
                        <p className="font-mono font-bold text-slate-900 text-xs sm:text-sm">
                          {formatRupiah(p.total_iuran_rutin || 0)}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          Jatuh tempo tgl {p.tanggal_jatuh_tempo || 10}
                        </p>
                      </td>
                      <td className="py-3.5 px-4">
                        <p className="uppercase font-semibold text-xs text-slate-800">
                          {p.paket_langganan}
                        </p>
                        <p className="font-mono text-xs text-slate-500">
                          s/d {formatDateId(p.masa_aktif_hingga)}
                        </p>
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <div className="inline-flex flex-wrap items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              void updateDoc(doc(db, 'perumahan', p.id), {
                                status_aktif: !p.status_aktif,
                                updated_at: serverTimestamp(),
                              })
                            }
                            className={`px-2.5 py-1.5 text-xs font-semibold rounded-lg cursor-pointer ${
                              p.status_aktif
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                : 'bg-red-50 text-red-700 border border-red-200'
                            }`}
                          >
                            {p.status_aktif ? 'Aktif' : 'Nonaktif'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setSelectedPerumahanId(p.id)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>Detail Perumahan & Pengguna</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {activeTab === 'verifikasi' && (
          <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-200">
            {trxList.length === 0 ? (
              <p className="p-8 text-center text-sm text-slate-500">Belum ada pembayaran langganan.</p>
            ) : (
              trxList.map((t) => (
                <div key={t.id} className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <p className="text-sm font-semibold text-slate-900">
                      {t.nama_perumahan} · Paket {t.paket_dipilih} ·{' '}
                      <span className="font-mono">{formatRupiah(t.total_tagihan)}</span>
                    </p>
                    <p className="text-xs text-slate-500">
                      {t.jumlah_kk_aktif} KK × {formatRupiah(t.tarif_per_kk)} · Oleh {t.dibayar_oleh_nama} ·{' '}
                      {formatDateTimeId(t.created_at)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {t.bukti_url && (
                      <a
                        href={t.bukti_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
                      >
                        <span>Bukti</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                    {t.status === 'menunggu_verifikasi' ? (
                      <>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleVerifyTrx(t, 'lunas')}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 rounded-lg cursor-pointer"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>Setujui & Perpanjang</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleVerifyTrx(t, 'ditolak')}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-red-700 border border-red-200 rounded-lg cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                          <span>Tolak</span>
                        </button>
                      </>
                    ) : (
                      <span className="text-xs font-semibold uppercase text-slate-600">{t.status}</span>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {activeTab === 'tarif' && (
          <form onSubmit={handleSaveTarif} className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Tarif / KK / Bulan (Rp)</label>
                <input type="number" required value={cfg.harga_per_kk_bulanan} onChange={(e) => setCfg({ ...cfg, harga_per_kk_bulanan: Number(e.target.value) })} className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Tarif / KK / Tahun (Rp)</label>
                <input type="number" required value={cfg.harga_per_kk_tahunan} onChange={(e) => setCfg({ ...cfg, harga_per_kk_tahunan: Number(e.target.value) })} className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Durasi Trial (Hari)</label>
                <input type="number" required value={cfg.durasi_trial_hari} onChange={(e) => setCfg({ ...cfg, durasi_trial_hari: Number(e.target.value) })} className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Nama Bank</label>
                <input type="text" value={cfg.bank_nama || ''} onChange={(e) => setCfg({ ...cfg, bank_nama: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">No. Rekening</label>
                <input type="text" value={cfg.bank_norek || ''} onChange={(e) => setCfg({ ...cfg, bank_norek: e.target.value })} className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Atas Nama</label>
                <input type="text" value={cfg.bank_atas_nama || ''} onChange={(e) => setCfg({ ...cfg, bank_atas_nama: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Payment Link Bulanan</label>
                <input type="url" value={cfg.payment_link_bulanan_url || ''} onChange={(e) => setCfg({ ...cfg, payment_link_bulanan_url: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Payment Link Tahunan</label>
                <input type="url" value={cfg.payment_link_tahunan_url || ''} onChange={(e) => setCfg({ ...cfg, payment_link_tahunan_url: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
              </div>
              <div className="space-y-2">
                <label className="block text-xs font-medium text-slate-700">
                  Upload QRIS SaaS (Cloudinary · guyubyuk/qris)
                </label>
                {cfg.qris_image_url && (
                  <img
                    src={cfg.qris_image_url}
                    alt="Preview QRIS SaaS"
                    referrerPolicy="no-referrer"
                    className="h-32 rounded-lg border border-slate-200 p-1 bg-white object-contain"
                  />
                )}
                {isBusy && (
                  <div className="flex items-center gap-1.5 text-xs text-blue-700">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Mengunggah QRIS ke Cloudinary...</span>
                  </div>
                )}
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleUploadSaasQris(f);
                  }}
                  className="text-xs"
                />
              </div>
            </div>
            <div className="flex justify-end">
              <button type="submit" disabled={isBusy} className="px-4 py-2 text-sm font-semibold text-white bg-emerald-700 rounded-lg cursor-pointer">
                Simpan Konfigurasi Tarif & QRIS
              </button>
            </div>
          </form>
        )}

        {activeTab === 'broadcast' && (
          <div className="space-y-6">
            <form onSubmit={handleSendBroadcast} className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <h3 className="text-base font-semibold text-slate-900">Kirim Broadcast Pengumuman Platform</h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <select value={bcTipe} onChange={(e) => setBcTipe(e.target.value as PlatformAnnouncement['tipe'])} className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white">
                  <option value="pembaruan_fitur">Pembaruan Fitur (Semua Warga & Pengurus)</option>
                  <option value="peringatan">Peringatan Sistem (Semua Warga & Pengurus)</option>
                  <option value="info_harga">Info Perubahan Tarif (Khusus Pengurus)</option>
                </select>
                <input type="text" required value={bcJudul} onChange={(e) => setBcJudul(e.target.value)} placeholder="Judul pengumuman" className="sm:col-span-2 px-3 py-2 text-sm border border-slate-300 rounded-lg" />
              </div>
              <textarea rows={3} required value={bcIsi} onChange={(e) => setBcIsi(e.target.value)} placeholder="Isi pesan broadcast..." className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
              <div className="flex justify-end">
                <button type="submit" disabled={isBusy} className="px-4 py-2 text-sm font-semibold text-white bg-slate-900 rounded-lg cursor-pointer">
                  Kirim Broadcast
                </button>
              </div>
            </form>

            <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-200">
              {announcements.map((a) => (
                <div key={a.id} className="p-4 flex items-center justify-between gap-4 text-sm">
                  <div>
                    <p className="text-xs text-slate-500 uppercase font-mono">{a.tipe}</p>
                    <p className="font-semibold text-slate-900">{a.judul}</p>
                    <p className="text-slate-600">{a.isi}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void deleteDoc(doc(db, 'platform_announcements', a.id))}
                    className="p-2 text-red-600 hover:bg-red-50 rounded-lg cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {activeTab === 'faq' && (
          <div className="space-y-6">
            <form onSubmit={handleAddFaq} className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <h3 className="text-base font-semibold text-slate-900">Tambah Item FAQ</h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <select value={faqRole} onChange={(e) => setFaqRole(e.target.value as FaqPanduan['target_role'])} className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white">
                  <option value="warga">Warga</option>
                  <option value="pengurus">Pengurus</option>
                  <option value="admin_guyub">Admin Guyub</option>
                </select>
                <input type="text" required value={faqKat} onChange={(e) => setFaqKat(e.target.value)} placeholder="Kategori" className="px-3 py-2 text-sm border border-slate-300 rounded-lg" />
                <input type="text" required value={faqTanya} onChange={(e) => setFaqTanya(e.target.value)} placeholder="Pertanyaan" className="px-3 py-2 text-sm border border-slate-300 rounded-lg" />
              </div>
              <textarea rows={2} required value={faqJawab} onChange={(e) => setFaqJawab(e.target.value)} placeholder="Jawaban lengkap..." className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
              <div className="flex justify-end">
                <button type="submit" disabled={isBusy} className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-emerald-700 rounded-lg cursor-pointer">
                  <Plus className="w-4 h-4" />
                  <span>Simpan FAQ</span>
                </button>
              </div>
            </form>

            <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-200">
              {faqs.map((f) => (
                <div key={f.id} className="p-4 flex items-center justify-between gap-4 text-sm">
                  <div>
                    <p className="text-xs text-slate-500">{f.target_role} · {f.kategori}</p>
                    <p className="font-semibold text-slate-900">{f.pertanyaan}</p>
                    <p className="text-slate-600">{f.jawaban}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void deleteDoc(doc(db, 'faq_panduan', f.id))}
                    className="p-2 text-red-600 hover:bg-red-50 rounded-lg cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {activeTab === 'bug' && (
          <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-200">
            {bugList.length === 0 ? (
              <p className="p-8 text-center text-sm text-slate-500">
                Belum ada laporan bug dari warga atau pengurus.
              </p>
            ) : (
              bugList.map((b) => (
                <div key={b.id} className="p-5 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="space-y-1">
                      <p className="text-xs text-slate-500">
                        <span className="font-semibold text-slate-700">{b.kategori}</span>
                        <span className="mx-1.5">·</span>
                        <span>{b.halaman_fitur}</span>
                        <span className="mx-1.5">·</span>
                        <span>{b.nama_perumahan || b.perumahan_id}</span>
                        <span className="mx-1.5">·</span>
                        <span className="font-mono">{formatDateTimeId(b.created_at)}</span>
                      </p>
                      <h4 className="text-sm font-semibold text-slate-900">{b.judul}</h4>
                      <p className="text-xs text-slate-600">
                        Pelapor: <span className="font-medium">{b.pelapor_nama}</span>
                        {b.no_rumah ? ` (${b.no_rumah})` : ''}
                        {b.pelapor_email ? ` · ${b.pelapor_email}` : ''}
                      </p>
                      <p className="text-sm text-slate-700 whitespace-pre-wrap pt-1">{b.deskripsi}</p>
                      {b.screenshot_url && (
                        <a
                          href={b.screenshot_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-block pt-2"
                        >
                          <img
                            src={b.screenshot_url}
                            alt="Screenshot Bug"
                            className="max-h-40 rounded-lg border border-slate-200"
                          />
                        </a>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <select
                        value={b.status}
                        onChange={(e) => {
                          const nextStatus = e.target.value as LaporanBug['status'];
                          const catatan = bugNotes[b.id] ?? b.catatan_admin ?? '';
                          void updateDoc(doc(db, 'laporan_bug', b.id), {
                            status: nextStatus,
                            catatan_admin: catatan,
                            updated_at: serverTimestamp(),
                          });
                        }}
                        className="px-2.5 py-1.5 text-xs font-semibold border border-slate-300 rounded-lg bg-white"
                      >
                        <option value="baru">Baru</option>
                        <option value="ditinjau">Ditinjau</option>
                        <option value="selesai">Selesai</option>
                      </select>
                      <button
                        type="button"
                        onClick={() => void deleteDoc(doc(db, 'laporan_bug', b.id))}
                        className="p-1.5 text-red-600 hover:bg-red-50 rounded-lg cursor-pointer"
                        title="Hapus laporan bug"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      value={bugNotes[b.id] ?? b.catatan_admin ?? ''}
                      onChange={(e) => setBugNotes((prev) => ({ ...prev, [b.id]: e.target.value }))}
                      placeholder="Catatan tindak lanjut admin untuk pelapor..."
                      className="flex-1 px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        void updateDoc(doc(db, 'laporan_bug', b.id), {
                          status: b.status,
                          catatan_admin: (bugNotes[b.id] ?? b.catatan_admin ?? '').trim(),
                          updated_at: serverTimestamp(),
                        });
                        setFeedback(`Catatan laporan "${b.judul}" disimpan.`);
                      }}
                      className="px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer"
                    >
                      Simpan Catatan
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </main>

      {selectedPerumahanId &&
        (() => {
          const selectedPerumahan = perumahanList.find((p) => p.id === selectedPerumahanId);
          if (!selectedPerumahan) return null;
          return (
            <SuperAdminPerumahanDetailModal
              perumahan={selectedPerumahan}
              dirUsers={dirUsersByPerumahan[selectedPerumahan.id] || []}
              invitedList={invitedList}
              adminUid={user?.uid || 'super_admin'}
              adminEmail={user?.email || undefined}
              onClose={() => setSelectedPerumahanId(null)}
            />
          );
        })()}
    </div>
  );
}
