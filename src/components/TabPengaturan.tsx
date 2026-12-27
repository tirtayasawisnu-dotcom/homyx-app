import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  Edit3,
  FileText,
  Loader2,
  Lock,
  Paperclip,
  Plus,
  Power,
  Send,
  Sparkles,
  Trash2,
  Upload,
  UserX,
  X,
} from 'lucide-react';
import { db } from '../firebase';
import { handleFirestoreError, OperationType } from '../lib/firestoreErrors';
import {
  recordAdminActivity,
  type AdminAuditActor,
  type AdminAuditPayload,
} from '../services/auditService';
import {
  downloadFullBackup,
  formatPeriodeBulan,
  generateTagihanSusulanPosRutin,
  removeOnceOffBill,
} from '../services/perumahanService';
import { sanitizeSafeHttpUrl } from '../utils/urlSafety';
import type {
  CustomSuratVariable,
  IuranSekaliBayar,
  NomorPentingItem,
  Perumahan,
  PosIuranItem,
  TemplateSurat,
  UserRole,
} from '../types/guyub';
import { uploadToCloudinary } from '../utils/cloudinaryUploader';
import { formatRupiah } from '../utils/imageCompressor';
import {
  buildAllSuratVariables,
  buildDefaultRedaksiSurat,
  DEFAULT_REDAKSI_SURAT,
  extractTextFromSuratFile,
  getOrderedStandardSuratVariables,
  SURAT_TEMPLATE_VARIABLES,
  toCustomSuratToken,
} from '../utils/suratTemplateUtils';
import { PushNotificationToggle } from './PushNotificationToggle';

interface TabPengaturanProps {
  perumahan: Perumahan;
  userUid: string;
  userEmail?: string;
  actorNama?: string;
  role: UserRole;
  onceOffBills: IuranSekaliBayar[];
  onGoToCctv: () => void;
  onGoToHapusAkun?: () => void;
}

export function TabPengaturan({
  perumahan,
  userUid,
  userEmail,
  actorNama,
  role,
  onceOffBills,
  onGoToCctv,
  onGoToHapusAkun,
}: TabPengaturanProps) {
  const isPimpinan = role === 'ketua_rt' || role === 'sekretaris' || role === 'pengurus';
  const isPengurus = isPimpinan || role === 'bendahara';
  const auditActor: AdminAuditActor | undefined = isPengurus
    ? { uid: userUid, nama: actorNama || 'Pengurus', email: userEmail, role }
    : undefined;
  const [subTab, setSubTab] = useState<'perumahan' | 'pembayaran' | 'iuran' | 'surat' | 'kontak_cctv'>('perumahan');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  // 1. Perumahan Info
  const [namaPerumahan, setNamaPerumahan] = useState(perumahan.nama_perumahan);
  const [rtRw, setRtRw] = useState(perumahan.rt_rw);
  const [kelurahan, setKelurahan] = useState(perumahan.kelurahan || '');
  const [kecamatan, setKecamatan] = useState(perumahan.kecamatan || '');
  const [kota, setKota] = useState(perumahan.kota || '');
  const [alamatSekretariat, setAlamatSekretariat] = useState(perumahan.alamat_sekretariat || '');
  const [kontakPengurus, setKontakPengurus] = useState(perumahan.kontak_pengurus || '');

  // 2. Payment Settings (Locked to Ketua RT / Sekretaris!)
  const [metodeAktif, setMetodeAktif] = useState(perumahan.pengaturan_pembayaran?.metode_aktif || 'transfer_bank');
  const [qrisUrl, setQrisUrl] = useState(perumahan.pengaturan_pembayaran?.qris_image_url || '');
  const [qrisMerchant, setQrisMerchant] = useState(perumahan.pengaturan_pembayaran?.qris_nama_merchant || '');
  const [bankNama, setBankNama] = useState(perumahan.pengaturan_pembayaran?.bank_nama || '');
  const [bankNorek, setBankNorek] = useState(perumahan.pengaturan_pembayaran?.bank_norek || '');
  const [bankAtasNama, setBankAtasNama] = useState(perumahan.pengaturan_pembayaran?.bank_atas_nama || '');
  const [payLinkUrl, setPayLinkUrl] = useState(perumahan.pengaturan_pembayaran?.payment_link_url || '');

  // 3. Pos Iuran & Sekali Bayar
  const [posList, setPosList] = useState<PosIuranItem[]>(perumahan.pos_iuran_rutin || []);
  const [jatuhTempo, setJatuhTempo] = useState(perumahan.tanggal_jatuh_tempo || 10);
  const [newPosNama, setNewPosNama] = useState('');
  const [newPosNominal, setNewPosNominal] = useState('');
  const [newlyAddedPosIds, setNewlyAddedPosIds] = useState<string[]>([]);
  const [showNewPosNotice, setShowNewPosNotice] = useState(false);
  const [issuingSusulanPosId, setIssuingSusulanPosId] = useState<string | null>(null);
  const [issuedSusulanSummary, setIssuedSusulanSummary] = useState<Record<string, string>>({});
  const [onceJudul, setOnceJudul] = useState('');
  const [onceNominal, setOnceNominal] = useState('');
  const [onceKet, setOnceKet] = useState('');

  // 4. Surat-Menyurat & Template Surat Perumahan
  const [kop1, setKop1] = useState(perumahan.pengaturan_surat?.kop_baris_1 || '');
  const [kop2, setKop2] = useState(perumahan.pengaturan_surat?.kop_baris_2 || '');
  const [kop3, setKop3] = useState(perumahan.pengaturan_surat?.kop_baris_3 || '');
  const [fmtNomor, setFmtNomor] = useState(perumahan.pengaturan_surat?.format_nomor_surat || '{NO}/SRT-RT/{BLN}/{THN}');
  const [namaTtd, setNamaTtd] = useState(perumahan.pengaturan_surat?.nama_penandatangan || '');
  const [jabatanTtd, setJabatanTtd] = useState(perumahan.pengaturan_surat?.jabatan_penandatangan || '');
  const [stempelUrl, setStempelUrl] = useState(perumahan.pengaturan_surat?.stempel_ttd_url || '');
  const [tampilkanTtdRw, setTampilkanTtdRw] = useState<boolean>(
    perumahan.pengaturan_surat?.tampilkan_ttd_rw !== false
  );
  const [labelMengetahuiRw, setLabelMengetahuiRw] = useState(
    perumahan.pengaturan_surat?.label_mengetahui_rw || 'Mengetahui,'
  );
  const [jabatanTtdRw, setJabatanTtdRw] = useState(
    perumahan.pengaturan_surat?.jabatan_penandatangan_rw || 'Ketua RW'
  );
  const [namaTtdRw, setNamaTtdRw] = useState(
    perumahan.pengaturan_surat?.nama_penandatangan_rw || ''
  );
  const [stempelRwUrl, setStempelRwUrl] = useState(
    perumahan.pengaturan_surat?.stempel_ttd_rw_url || ''
  );
  const [customVars, setCustomVars] = useState<CustomSuratVariable[]>(
    perumahan.pengaturan_surat?.variabel_custom || []
  );
  const [disabledStandardVars, setDisabledStandardVars] = useState<string[]>(
    perumahan.pengaturan_surat?.variabel_standar_nonaktif || []
  );
  const [standardVarOrder, setStandardVarOrder] = useState<string[]>(
    perumahan.pengaturan_surat?.variabel_standar_urutan || []
  );
  const [newVarLabel, setNewVarLabel] = useState('');

  useEffect(() => {
    setCustomVars(perumahan.pengaturan_surat?.variabel_custom || []);
  }, [perumahan.id, perumahan.pengaturan_surat?.variabel_custom]);

  useEffect(() => {
    setDisabledStandardVars(perumahan.pengaturan_surat?.variabel_standar_nonaktif || []);
  }, [perumahan.id, perumahan.pengaturan_surat?.variabel_standar_nonaktif]);

  useEffect(() => {
    setStandardVarOrder(perumahan.pengaturan_surat?.variabel_standar_urutan || []);
  }, [perumahan.id, perumahan.pengaturan_surat?.variabel_standar_urutan]);

  const orderedStandardVars = getOrderedStandardSuratVariables(standardVarOrder);

  // Template Surat Perumahan State (koleksi Firestore: template_surat)
  const [templates, setTemplates] = useState<TemplateSurat[]>([]);
  const [showTemplateModal, setShowTemplateModal] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState<TemplateSurat | null>(null);
  const [tplNamaJenis, setTplNamaJenis] = useState('');
  const [tplFormatNomor, setTplFormatNomor] = useState('');
  const [tplSyaratLampiran, setTplSyaratLampiran] = useState('');
  const [tplRedaksi, setTplRedaksi] = useState(DEFAULT_REDAKSI_SURAT);
  const [tplFileName, setTplFileName] = useState('');
  const [tplAktif, setTplAktif] = useState(true);
  const [isExtractingDoc, setIsExtractingDoc] = useState(false);
  const [extractInfo, setExtractInfo] = useState<string | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);

  const redaksiTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const docFileInputRef = useRef<HTMLInputElement | null>(null);

  // 5. Nomor Penting
  const [nomorList, setNomorList] = useState<NomorPentingItem[]>(perumahan.nomor_penting || []);
  const [npNama, setNpNama] = useState('');
  const [npNomor, setNpNomor] = useState('');
  const [npKategori, setNpKategori] = useState<NomorPentingItem['kategori']>('Pengurus');
  const [npIsWa, setNpIsWa] = useState(true);

  // Real-time listener for template_surat isolated by perumahan_id
  useEffect(() => {
    const q = query(
      collection(db, 'template_surat'),
      where('perumahan_id', '==', perumahan.id)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<TemplateSurat, 'id'>) }))
          .sort((a, b) => {
            const ta = a.created_at?.toMillis?.() || 0;
            const tb = b.created_at?.toMillis?.() || 0;
            return tb - ta;
          });
        setTemplates(list);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'template_surat');
      }
    );
    return () => unsub();
  }, [perumahan.id]);

  const savePerumahanPatch = async (
    patch: Record<string, unknown>,
    msg: string,
    auditMeta?: AdminAuditPayload
  ) => {
    setIsSaving(true);
    setFeedback(null);
    try {
      await updateDoc(doc(db, 'perumahan', perumahan.id), {
        ...patch,
        updated_at: serverTimestamp(),
      });
      if (auditMeta) {
        await recordAdminActivity(perumahan.id, auditActor, auditMeta);
      }
      setFeedback(msg);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `perumahan/${perumahan.id}`);
    } finally {
      setIsSaving(false);
    }
  };

  const handleUploadQris = async (file: File) => {
    if (!isPimpinan) return;
    setIsSaving(true);
    setFeedback(null);
    try {
      const secureUrl = await uploadToCloudinary(file, 'guyubyuk/qris');
      setQrisUrl(secureUrl);
      await updateDoc(doc(db, 'perumahan', perumahan.id), {
        pengaturan_pembayaran: {
          metode_aktif: metodeAktif,
          qris_image_url: secureUrl,
          qris_nama_merchant: qrisMerchant,
          bank_nama: bankNama,
          bank_norek: bankNorek,
          bank_atas_nama: bankAtasNama,
          payment_link_url: payLinkUrl,
          payment_link_label: payLinkUrl.trim() ? 'Bayar via Payment Link' : '',
        },
        updated_at: serverTimestamp(),
      });
      setFeedback('Foto QRIS Perumahan berhasil diunggah & disimpan.');
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Gagal mengunggah foto QRIS.');
    } finally {
      setIsSaving(false);
    }
  };

  const buildPengaturanSuratPayload = (
    overrides?: Partial<Perumahan['pengaturan_surat']>
  ): Perumahan['pengaturan_surat'] => ({
    ...perumahan.pengaturan_surat,
    kop_baris_1: kop1,
    kop_baris_2: kop2,
    kop_baris_3: kop3,
    format_nomor_surat: fmtNomor,
    nama_penandatangan: namaTtd,
    jabatan_penandatangan: jabatanTtd,
    stempel_ttd_url: stempelUrl,
    tampilkan_ttd_rw: tampilkanTtdRw,
    label_mengetahui_rw: labelMengetahuiRw.trim() || 'Mengetahui,',
    jabatan_penandatangan_rw: jabatanTtdRw.trim() || 'Ketua RW',
    nama_penandatangan_rw: namaTtdRw.trim(),
    stempel_ttd_rw_url: stempelRwUrl,
    variabel_custom: customVars,
    variabel_standar_nonaktif: disabledStandardVars,
    variabel_standar_urutan: standardVarOrder,
    ...overrides,
  });

  const handleUploadStempel = async (file: File) => {
    if (!isPimpinan) return;
    setIsSaving(true);
    setFeedback(null);
    try {
      const secureUrl = await uploadToCloudinary(file, 'guyubyuk/surat');
      setStempelUrl(secureUrl);
      await updateDoc(doc(db, 'perumahan', perumahan.id), {
        pengaturan_surat: buildPengaturanSuratPayload({
          stempel_ttd_url: secureUrl,
        }),
        updated_at: serverTimestamp(),
      });
      setFeedback('Gambar stempel/TTD berhasil diunggah & disimpan.');
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Gagal unggah stempel.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleUploadStempelRw = async (file: File) => {
    if (!isPimpinan) return;
    setIsSaving(true);
    setFeedback(null);
    try {
      const secureUrl = await uploadToCloudinary(file, 'guyubyuk/surat');
      setStempelRwUrl(secureUrl);
      await updateDoc(doc(db, 'perumahan', perumahan.id), {
        pengaturan_surat: buildPengaturanSuratPayload({
          stempel_ttd_rw_url: secureUrl,
        }),
        updated_at: serverTimestamp(),
      });
      setFeedback('Gambar stempel/TTD Ketua RW berhasil diunggah & disimpan.');
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Gagal unggah stempel/TTD Ketua RW.');
    } finally {
      setIsSaving(false);
    }
  };

  const openAddTemplateModal = () => {
    setEditingTemplate(null);
    setTplNamaJenis('');
    setTplFormatNomor('');
    setTplSyaratLampiran('Foto KTP & KK');
    setTplRedaksi(buildDefaultRedaksiSurat(disabledStandardVars, standardVarOrder));
    setTplFileName('');
    setTplAktif(true);
    setExtractInfo(null);
    setShowTemplateModal(true);
  };

  const openEditTemplateModal = (tpl: TemplateSurat) => {
    setEditingTemplate(tpl);
    setTplNamaJenis(tpl.nama_jenis_surat);
    setTplFormatNomor(tpl.format_nomor_khusus || '');
    setTplSyaratLampiran(tpl.syarat_lampiran_wajib || '');
    setTplRedaksi(tpl.redaksi_isi_surat);
    setTplFileName(tpl.nama_file_asli || '');
    setTplAktif(tpl.aktif);
    setExtractInfo(null);
    setShowTemplateModal(true);
  };

  const handleDocxOrPdfUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsExtractingDoc(true);
    setExtractInfo(null);
    try {
      const { extractedText, usedFallbackFromScan } = await extractTextFromSuratFile(file);
      setTplRedaksi(extractedText);
      setTplFileName(file.name);
      if (!tplNamaJenis.trim()) {
        const cleanTitle = file.name.replace(/\.(docx|pdf)$/i, '').replace(/[_-]+/g, ' ').trim();
        if (cleanTitle) setTplNamaJenis(cleanTitle);
      }
      setExtractInfo(
        usedFallbackFromScan
          ? `File "${file.name}" terbaca sebagai dokumen tanpa layer teks (scan), sehingga dimuat draf redaksi baku. Silakan sesuaikan isi & variabelnya.`
          : `Teks dari "${file.name}" berhasil diekstrak otomatis ke editor Redaksi Isi Surat. Silakan ganti bagian nama/NIK warga dengan variabel otomatis di bawah.`
      );
    } catch (err) {
      setExtractInfo(
        err instanceof Error ? err.message : 'Gagal mengekstrak teks dari file surat.'
      );
    } finally {
      setIsExtractingDoc(false);
      if (docFileInputRef.current) {
        docFileInputRef.current.value = '';
      }
    }
  };

  const handleInsertVariableBadge = (token: string) => {
    const textarea = redaksiTextareaRef.current;
    if (!textarea) {
      setTplRedaksi((prev) => `${prev}${prev.endsWith(' ') || !prev ? '' : ' '}${token}`);
      return;
    }
    const start = textarea.selectionStart ?? tplRedaksi.length;
    const end = textarea.selectionEnd ?? tplRedaksi.length;
    const updated = `${tplRedaksi.slice(0, start)}${token}${tplRedaksi.slice(end)}`;
    setTplRedaksi(updated);
    window.requestAnimationFrame(() => {
      textarea.focus();
      const nextCursor = start + token.length;
      textarea.setSelectionRange(nextCursor, nextCursor);
    });
  };

  const handleSaveTemplateSurat = async (e: FormEvent) => {
    e.preventDefault();
    if (!isPimpinan) return;
    if (!tplNamaJenis.trim() || !tplRedaksi.trim()) return;
    setIsSaving(true);
    setFeedback(null);

    try {
      const cleanNama = tplNamaJenis.trim().slice(0, 160);
      const cleanRedaksi = tplRedaksi.trim().slice(0, 8000);
      const cleanFormat = tplFormatNomor.trim().slice(0, 120);
      const cleanSyarat = tplSyaratLampiran.trim().slice(0, 300);
      const cleanFileName = tplFileName.trim().slice(0, 200);

      if (editingTemplate) {
        await updateDoc(doc(db, 'template_surat', editingTemplate.id), {
          perumahan_id: perumahan.id,
          nama_jenis_surat: cleanNama,
          format_nomor_khusus: cleanFormat,
          syarat_lampiran_wajib: cleanSyarat,
          redaksi_isi_surat: cleanRedaksi,
          nama_file_asli: cleanFileName,
          aktif: tplAktif,
          created_by_uid: editingTemplate.created_by_uid || userUid,
          created_by_nama: editingTemplate.created_by_nama || actorNama || 'Pengurus',
          created_at: editingTemplate.created_at,
          updated_at: serverTimestamp(),
        });

        await recordAdminActivity(perumahan.id, auditActor, {
          kategori: 'Surat & Pengumuman',
          jenis_aktivitas: 'Edit Template Surat Perumahan',
          detail: `Memperbarui template surat "${cleanNama}" (${tplAktif ? 'Aktif' : 'Nonaktif'})`,
          target_info: cleanNama,
        });
        setFeedback(`Template surat "${cleanNama}" berhasil diperbarui.`);
      } else {
        await addDoc(collection(db, 'template_surat'), {
          perumahan_id: perumahan.id,
          nama_jenis_surat: cleanNama,
          format_nomor_khusus: cleanFormat,
          syarat_lampiran_wajib: cleanSyarat,
          redaksi_isi_surat: cleanRedaksi,
          nama_file_asli: cleanFileName,
          aktif: tplAktif,
          created_by_uid: userUid,
          created_by_nama: actorNama || 'Pengurus',
          created_at: serverTimestamp(),
          updated_at: serverTimestamp(),
        });

        await recordAdminActivity(perumahan.id, auditActor, {
          kategori: 'Surat & Pengumuman',
          jenis_aktivitas: 'Tambah Template Surat Perumahan',
          detail: `Menambahkan template surat baku "${cleanNama}" ke koleksi template_surat (perumahan_id: ${perumahan.id})`,
          target_info: cleanNama,
        });
        setFeedback(`Template surat "${cleanNama}" berhasil ditambahkan & langsung aktif di menu Surat-Menyurat.`);
      }

      setShowTemplateModal(false);
      setEditingTemplate(null);
    } catch (err) {
      handleFirestoreError(
        err,
        editingTemplate ? OperationType.UPDATE : OperationType.CREATE,
        'template_surat'
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleTemplateAktif = async (tpl: TemplateSurat) => {
    if (!isPimpinan) return;
    setIsSaving(true);
    setFeedback(null);
    try {
      const nextStatus = !tpl.aktif;
      await updateDoc(doc(db, 'template_surat', tpl.id), {
        perumahan_id: tpl.perumahan_id,
        nama_jenis_surat: tpl.nama_jenis_surat,
        format_nomor_khusus: tpl.format_nomor_khusus || '',
        syarat_lampiran_wajib: tpl.syarat_lampiran_wajib || '',
        redaksi_isi_surat: tpl.redaksi_isi_surat,
        nama_file_asli: tpl.nama_file_asli || '',
        aktif: nextStatus,
        created_by_uid: tpl.created_by_uid || userUid,
        created_by_nama: tpl.created_by_nama || actorNama || 'Pengurus',
        created_at: tpl.created_at,
        updated_at: serverTimestamp(),
      });
      await recordAdminActivity(perumahan.id, auditActor, {
        kategori: 'Surat & Pengumuman',
        jenis_aktivitas: nextStatus ? 'Aktifkan Template Surat' : 'Nonaktifkan Template Surat',
        detail: `Mengubah status template surat "${tpl.nama_jenis_surat}" menjadi ${
          nextStatus ? 'Aktif' : 'Nonaktif'
        }`,
        target_info: tpl.nama_jenis_surat,
      });
      setFeedback(
        `Template "${tpl.nama_jenis_surat}" kini berstatus ${nextStatus ? 'Aktif' : 'Nonaktif'}.`
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `template_surat/${tpl.id}`);
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteTemplate = async (tpl: TemplateSurat) => {
    if (!isPimpinan) return;
    setIsSaving(true);
    setFeedback(null);
    try {
      await deleteDoc(doc(db, 'template_surat', tpl.id));
      await recordAdminActivity(perumahan.id, auditActor, {
        kategori: 'Surat & Pengumuman',
        jenis_aktivitas: 'Hapus Template Surat Perumahan',
        detail: `Menghapus template surat "${tpl.nama_jenis_surat}" dari koleksi template_surat`,
        target_info: tpl.nama_jenis_surat,
      });
      setDeleteConfirmId(null);
      setFeedback(`Template surat "${tpl.nama_jenis_surat}" berhasil dihapus.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `template_surat/${tpl.id}`);
    } finally {
      setIsSaving(false);
    }
  };

  const previewCustomToken = toCustomSuratToken(newVarLabel);

  const handleAddCustomVariable = async () => {
    if (!isPimpinan) return;
    const cleanLabel = newVarLabel.trim().slice(0, 80);
    const token = toCustomSuratToken(cleanLabel);
    if (!cleanLabel || !token) {
      setFeedback('Masukkan nama label variabel (gunakan huruf/angka, misal: Tinggal Sejak).');
      return;
    }

    const existsInStandard = SURAT_TEMPLATE_VARIABLES.some(
      (v) => v.token.toUpperCase() === token.toUpperCase()
    );
    const existsInCustom = customVars.some(
      (v) => v.token.toUpperCase() === token.toUpperCase()
    );
    if (existsInStandard || existsInCustom) {
      setFeedback(`Variabel ${token} sudah terdaftar pada template surat perumahan ini.`);
      return;
    }

    const newItem: CustomSuratVariable = {
      id: `var_${Date.now().toString(36)}`,
      label: cleanLabel,
      token,
    };
    const nextVars = [...customVars, newItem];
    setCustomVars(nextVars);
    setNewVarLabel('');

    await savePerumahanPatch(
      {
        pengaturan_surat: buildPengaturanSuratPayload({
          variabel_custom: nextVars,
        }),
      },
      `Variabel surat custom ${token} (${cleanLabel}) berhasil ditambahkan untuk perumahan ${perumahan.nama_perumahan}.`,
      {
        kategori: 'Surat & Pengumuman',
        jenis_aktivitas: 'Tambah Variabel Custom Surat',
        detail: `Menambahkan variabel custom ${token} (${cleanLabel}) pada pengaturan surat perumahan_id: ${perumahan.id}`,
        target_info: token,
      }
    );
  };

  const handleRemoveCustomVariable = async (target: CustomSuratVariable) => {
    if (!isPimpinan) return;
    const nextVars = customVars.filter((v) => v.id !== target.id);
    setCustomVars(nextVars);

    await savePerumahanPatch(
      {
        pengaturan_surat: buildPengaturanSuratPayload({
          variabel_custom: nextVars,
        }),
      },
      `Variabel surat custom ${target.token} (${target.label}) berhasil dihapus.`,
      {
        kategori: 'Surat & Pengumuman',
        jenis_aktivitas: 'Hapus Variabel Custom Surat',
        detail: `Menghapus variabel custom ${target.token} (${target.label}) pada pengaturan surat perumahan_id: ${perumahan.id}`,
        target_info: target.token,
      }
    );
  };

  const handleToggleStandardVariable = async (token: string, label: string) => {
    if (!isPimpinan) return;
    const upper = token.toUpperCase();
    const isCurrentlyDisabled = disabledStandardVars.some((t) => t.toUpperCase() === upper);
    const nextDisabled = isCurrentlyDisabled
      ? disabledStandardVars.filter((t) => t.toUpperCase() !== upper)
      : [...disabledStandardVars, upper];
    setDisabledStandardVars(nextDisabled);

    await savePerumahanPatch(
      {
        pengaturan_surat: buildPengaturanSuratPayload({
          variabel_standar_nonaktif: nextDisabled,
        }),
      },
      isCurrentlyDisabled
        ? `Variabel standar ${token} (${label}) diaktifkan kembali.`
        : `Variabel standar ${token} (${label}) dinonaktifkan dari template & form surat.`,
      {
        kategori: 'Surat & Pengumuman',
        jenis_aktivitas: isCurrentlyDisabled
          ? 'Aktifkan Variabel Standar Surat'
          : 'Nonaktifkan Variabel Standar Surat',
        detail: `${isCurrentlyDisabled ? 'Mengaktifkan' : 'Menonaktifkan'} variabel standar ${token} (${label}) pada pengaturan surat perumahan_id: ${perumahan.id}`,
        target_info: token,
      }
    );
  };

  const handleEnableAllStandardVariables = async () => {
    if (!isPimpinan || disabledStandardVars.length === 0) return;
    setDisabledStandardVars([]);

    await savePerumahanPatch(
      {
        pengaturan_surat: buildPengaturanSuratPayload({
          variabel_standar_nonaktif: [],
        }),
      },
      'Seluruh 12 variabel standar kelurahan berhasil diaktifkan kembali.',
      {
        kategori: 'Surat & Pengumuman',
        jenis_aktivitas: 'Aktifkan Semua Variabel Standar Surat',
        detail: `Mengaktifkan kembali seluruh variabel standar surat pada perumahan_id: ${perumahan.id}`,
        target_info: 'ALL_STANDARD',
      }
    );
  };

  const handleMoveStandardVariable = async (index: number, direction: -1 | 1) => {
    if (!isPimpinan) return;
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= orderedStandardVars.length) return;
    const nextTokens = orderedStandardVars.map((v) => v.token);
    const [moved] = nextTokens.splice(index, 1);
    nextTokens.splice(targetIdx, 0, moved);
    setStandardVarOrder(nextTokens);

    await savePerumahanPatch(
      {
        pengaturan_surat: buildPengaturanSuratPayload({
          variabel_standar_urutan: nextTokens,
        }),
      },
      `Urutan variabel ${moved} dipindahkan ke posisi #${targetIdx + 1}.`,
      {
        kategori: 'Surat & Pengumuman',
        jenis_aktivitas: 'Ubah Urutan Variabel Standar Surat',
        detail: `Memindahkan urutan variabel ${moved} ke posisi #${targetIdx + 1} pada perumahan_id: ${perumahan.id}`,
        target_info: moved,
      }
    );
  };

  const handleResetStandardVariableOrder = async () => {
    if (!isPimpinan || standardVarOrder.length === 0) return;
    setStandardVarOrder([]);

    await savePerumahanPatch(
      {
        pengaturan_surat: buildPengaturanSuratPayload({
          variabel_standar_urutan: [],
        }),
      },
      'Urutan variabel standar dikembalikan ke urutan bawaan.',
      {
        kategori: 'Surat & Pengumuman',
        jenis_aktivitas: 'Reset Urutan Variabel Standar Surat',
        detail: `Mengembalikan urutan variabel standar surat ke bawaan pada perumahan_id: ${perumahan.id}`,
        target_info: 'RESET_ORDER',
      }
    );
  };

  const currentNow = new Date();
  const currentMonthNum = currentNow.getMonth() + 1;
  const currentYearNum = currentNow.getFullYear();
  const currentPeriodeStr = formatPeriodeBulan(currentYearNum, currentMonthNum);
  const nextMonthDate = new Date(currentYearNum, currentNow.getMonth() + 1, 1);
  const nextPeriodeStr = formatPeriodeBulan(
    nextMonthDate.getFullYear(),
    nextMonthDate.getMonth() + 1
  );

  const handleAddNewPosRutin = async () => {
    if (!newPosNama.trim() || !newPosNominal) return;
    const cleanNama = newPosNama.trim();
    const cleanNominal = Number(newPosNominal);
    if (!Number.isFinite(cleanNominal) || cleanNominal <= 0) return;

    const newPosItem: PosIuranItem = {
      id: `pos_${Date.now().toString(36)}`,
      nama: cleanNama,
      nominal: cleanNominal,
      created_periode: currentPeriodeStr,
      berlaku_mulai: nextPeriodeStr,
    };

    const nextPosList = [...posList, newPosItem];
    setPosList(nextPosList);
    setNewlyAddedPosIds((prev) => (prev.includes(newPosItem.id) ? prev : [...prev, newPosItem.id]));
    setShowNewPosNotice(true);
    setNewPosNama('');
    setNewPosNominal('');

    const total = nextPosList.reduce((sum, item) => sum + Number(item.nominal || 0), 0);
    await savePerumahanPatch(
      {
        pos_iuran_rutin: nextPosList,
        total_iuran_rutin: total,
        tanggal_jatuh_tempo: Number(jatuhTempo),
      },
      `Pos iuran rutin "${cleanNama}" (${formatRupiah(cleanNominal)}) berhasil ditambahkan. Pos iuran rutin baru otomatis berlaku pada tagihan massal bulan berikutnya. Tagihan bulan berjalan yang sudah terbit tidak akan berubah.`,
      {
        kategori: 'Tagihan & Iuran',
        jenis_aktivitas: 'Tambah Pos Iuran Rutin Baru',
        detail: `Menambahkan pos iuran rutin baru "${cleanNama}" (${formatRupiah(cleanNominal)}/bulan). Berlaku otomatis mulai periode ${nextPeriodeStr} tanpa mengubah tagihan bulan berjalan yang sudah terbit.`,
        target_info: `${cleanNama} (${formatRupiah(cleanNominal)})`,
      }
    );
  };

  const handleTerbitkanTagihanSusulan = async (pos: PosIuranItem) => {
    setIssuingSusulanPosId(pos.id);
    setFeedback(null);
    try {
      const result = await generateTagihanSusulanPosRutin(
        perumahan.id,
        {
          pos_id: pos.id,
          nama_pos: pos.nama,
          nominal: pos.nominal,
          bulan: currentMonthNum,
          tahun: currentYearNum,
          created_by_uid: userUid,
          created_by_nama: actorNama || 'Pengurus',
        },
        auditActor
      );
      const summaryText = result.message;

      setIssuedSusulanSummary((prev) => ({
        ...prev,
        [pos.id]: summaryText,
      }));
      setFeedback(summaryText);
    } catch (err) {
      setFeedback(
        err instanceof Error
          ? err.message
          : `Gagal menerbitkan tagihan susulan untuk pos "${pos.nama}".`
      );
    } finally {
      setIssuingSusulanPosId(null);
    }
  };

  const handleSavePosIuran = async (e: FormEvent) => {
    e.preventDefault();
    const total = posList.reduce((sum, item) => sum + Number(item.nominal || 0), 0);
    await savePerumahanPatch(
      {
        pos_iuran_rutin: posList,
        total_iuran_rutin: total,
        tanggal_jatuh_tempo: Number(jatuhTempo),
      },
      `Pos iuran rutin disimpan. Total iuran rutin: ${formatRupiah(total)}. Perubahan tarif otomatis berlaku untuk generate tagihan bulan berikutnya (tagihan yang sudah terbit tidak berubah).`,
      {
        kategori: 'Tagihan & Iuran',
        jenis_aktivitas: 'Input / Ubah Pos & Tarif Iuran',
        detail: `Mengatur ${posList.length} pos iuran rutin dengan total ${formatRupiah(total)}/bulan (jatuh tempo tgl ${jatuhTempo})`,
        target_info: formatRupiah(total),
      }
    );
  };

  const handleCreateOnceOff = async (e: FormEvent) => {
    e.preventDefault();
    if (!onceJudul.trim() || !onceNominal) return;
    setIsSaving(true);
    try {
      const judulVal = onceJudul.trim();
      const nominalVal = Number(onceNominal);
      await addDoc(collection(db, 'perumahan', perumahan.id, 'iuran_sekali_bayar'), {
        perumahan_id: perumahan.id,
        judul: judulVal,
        nominal: nominalVal,
        keterangan: onceKet.trim(),
        aktif: true,
        created_by: userUid,
        created_at: serverTimestamp(),
      });
      await recordAdminActivity(perumahan.id, auditActor, {
        kategori: 'Tagihan & Iuran',
        jenis_aktivitas: 'Input Tagihan Sekali Bayar',
        detail: `Membuat tagihan sekali bayar "${judulVal}" senilai ${formatRupiah(nominalVal)}`,
        target_info: judulVal,
      });
      setOnceJudul('');
      setOnceNominal('');
      setOnceKet('');
      setFeedback('Tagihan sekali bayar berhasil ditambahkan.');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `perumahan/${perumahan.id}/iuran_sekali_bayar`);
    } finally {
      setIsSaving(false);
    }
  };

  const handleBackup = async () => {
    setIsSaving(true);
    setFeedback(null);
    try {
      await downloadFullBackup(perumahan, auditActor);
      setFeedback('Backup lengkap (.JSON & .CSV) berhasil diunduh ke perangkat Anda.');
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Gagal mengunduh backup.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">Pengaturan Lingkungan</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Konfigurasi khusus untuk <span className="font-semibold">{perumahan.nama_perumahan}</span>.
          </p>
        </div>
        {isPimpinan && (
          <button
            type="button"
            disabled={isSaving}
            onClick={() => void handleBackup()}
            className="w-full md:w-auto inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] sm:min-h-[42px] text-xs font-semibold text-white bg-slate-900 dark:bg-emerald-600 rounded-lg hover:bg-slate-800 dark:hover:bg-emerald-700 text-center sm:whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-4 h-4 shrink-0" />
            <span>Download Backup Data Lingkungan (.JSON & CSV)</span>
          </button>
        )}
      </div>

      <PushNotificationToggle
        perumahanId={perumahan.id}
        role={role}
        nama={actorNama}
        variant="card"
      />

      {/* 5 Sub-Tabs */}
      <div className="grid grid-cols-1 min-[400px]:grid-cols-2 sm:flex sm:flex-wrap gap-1.5 p-1.5 sm:p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg">
        {(
          [
            ['perumahan', '1. Info Perumahan'],
            ['pembayaran', '2. Pembayaran Warga'],
            ['iuran', '3. Pos Iuran & Sekali Bayar'],
            ['surat', '4. Surat & Stempel'],
            ['kontak_cctv', '5. Kontak Penting & CCTV'],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => {
              setSubTab(key);
              setFeedback(null);
            }}
            className={`min-h-[44px] sm:min-h-[36px] px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer transition-colors text-left sm:text-center ${
              subTab === key
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {feedback && (
        <div className="p-3 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 rounded-lg text-sm text-emerald-900 dark:text-emerald-200">
          {feedback}
        </div>
      )}

      {/* Sub-Tab 1: Perumahan */}
      {subTab === 'perumahan' && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void savePerumahanPatch(
              {
                nama_perumahan: namaPerumahan,
                rt_rw: rtRw,
                kelurahan,
                kecamatan,
                kota,
                alamat_sekretariat: alamatSekretariat,
                kontak_pengurus: kontakPengurus,
              },
              'Informasi perumahan berhasil diperbarui.',
              {
                kategori: 'Pengaturan & Backup',
                jenis_aktivitas: 'Ubah Info Perumahan',
                detail: `Memperbarui profil lingkungan ${namaPerumahan} (${rtRw})`,
                target_info: namaPerumahan,
              }
            );
          }}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 space-y-4"
        >
          {!isPimpinan && (
            <p className="text-xs text-amber-800 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 rounded-lg p-3">
              Hanya Ketua RT / Sekretaris yang dapat mengubah identitas perumahan.
            </p>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Nama Perumahan</label>
              <input type="text" disabled={!isPimpinan} value={namaPerumahan} onChange={(e) => setNamaPerumahan(e.target.value)} className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:bg-slate-50 dark:disabled:bg-slate-800/60 dark:disabled:text-slate-400" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">RT / RW</label>
              <input type="text" disabled={!isPimpinan} value={rtRw} onChange={(e) => setRtRw(e.target.value)} className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:bg-slate-50 dark:disabled:bg-slate-800/60 dark:disabled:text-slate-400" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Kelurahan</label>
              <input type="text" disabled={!isPimpinan} value={kelurahan} onChange={(e) => setKelurahan(e.target.value)} className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:bg-slate-50 dark:disabled:bg-slate-800/60 dark:disabled:text-slate-400" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Kecamatan</label>
              <input type="text" disabled={!isPimpinan} value={kecamatan} onChange={(e) => setKecamatan(e.target.value)} className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:bg-slate-50 dark:disabled:bg-slate-800/60 dark:disabled:text-slate-400" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Kota / Kabupaten</label>
              <input type="text" disabled={!isPimpinan} value={kota} onChange={(e) => setKota(e.target.value)} className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:bg-slate-50 dark:disabled:bg-slate-800/60 dark:disabled:text-slate-400" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Kontak Sekretariat</label>
              <input type="text" disabled={!isPimpinan} value={kontakPengurus} onChange={(e) => setKontakPengurus(e.target.value)} className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:bg-slate-50 dark:disabled:bg-slate-800/60 dark:disabled:text-slate-400" />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Alamat Sekretariat</label>
            <input type="text" disabled={!isPimpinan} value={alamatSekretariat} onChange={(e) => setAlamatSekretariat(e.target.value)} className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:bg-slate-50 dark:disabled:bg-slate-800/60 dark:disabled:text-slate-400" />
          </div>
          {isPimpinan && (
            <div className="flex justify-end">
              <button type="submit" disabled={isSaving} className="w-full sm:w-auto min-h-[44px] sm:min-h-[40px] px-4 py-2 text-sm font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 cursor-pointer">
                Simpan Info Perumahan
              </button>
            </div>
          )}

          {onGoToHapusAkun && (
            <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Privasi &amp; Penghapusan Akun / Data
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Kelola permohonan hapus akun warga atau ajukan penghapusan akun pribadi Anda.
                </p>
              </div>
              <button
                type="button"
                onClick={onGoToHapusAkun}
                className="w-full sm:w-auto min-h-[44px] sm:min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/60 hover:bg-rose-100 dark:hover:bg-rose-900/60 border border-rose-200 dark:border-rose-800 rounded-lg shrink-0 cursor-pointer"
              >
                <UserX className="w-3.5 h-3.5" />
                <span>Buka Menu Hapus Akun</span>
              </button>
            </div>
          )}
        </form>
      )}

      {/* Sub-Tab 2: Pembayaran Warga (LOCKED to Ketua RT / Sekretaris) */}
      {subTab === 'pembayaran' && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!isPimpinan) return;
            const trimmedPayLink = payLinkUrl.trim();
            const safePayLink = trimmedPayLink ? sanitizeSafeHttpUrl(trimmedPayLink) : '';
            if (trimmedPayLink && !safePayLink) {
              setFeedback('URL Payment Link tidak valid. Gunakan tautan yang diawali http:// atau https://.');
              return;
            }
            void savePerumahanPatch(
              {
                pengaturan_pembayaran: {
                  metode_aktif: metodeAktif,
                  qris_image_url: qrisUrl,
                  qris_nama_merchant: qrisMerchant,
                  bank_nama: bankNama,
                  bank_norek: bankNorek,
                  bank_atas_nama: bankAtasNama,
                  payment_link_url: safePayLink || '',
                  payment_link_label: safePayLink ? 'Bayar via Payment Link' : '',
                },
              },
              'Pengaturan QRIS & rekening tujuan warga berhasil disimpan.',
              {
                kategori: 'Pengaturan & Backup',
                jenis_aktivitas: 'Ubah Pengaturan Pembayaran',
                detail: `Memperbarui kanal pembayaran warga (metode: ${metodeAktif}, bank: ${bankNama || '-'})`,
                target_info: metodeAktif,
              }
            );
          }}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 space-y-4"
        >
          {!isPimpinan && (
            <div className="flex items-center gap-2 p-3 bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 rounded-lg text-xs text-amber-900 dark:text-amber-200">
              <Lock className="w-4 h-4 shrink-0" />
              <span>
                Keamanan Keuangan: Hanya <strong>Ketua RT</strong> dan <strong>Sekretaris</strong> yang berwenang mengubah QRIS Statis, Nomor Rekening Tujuan, atau Payment Link warga.
              </span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Metode Aktif</label>
              <select disabled={!isPimpinan} value={metodeAktif} onChange={(e) => setMetodeAktif(e.target.value as typeof metodeAktif)} className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:bg-slate-50 dark:disabled:bg-slate-800/60 dark:disabled:text-slate-400">
                <option value="keduanya">QRIS + Rekening / Link</option>
                <option value="qris_statis">QRIS Statis Saja</option>
                <option value="transfer_bank">Transfer Bank Saja</option>
                <option value="payment_link">Payment Link Saja</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Nama Merchant QRIS</label>
              <input type="text" disabled={!isPimpinan} value={qrisMerchant} onChange={(e) => setQrisMerchant(e.target.value)} className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:bg-slate-50 dark:disabled:bg-slate-800/60 dark:disabled:text-slate-400" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Nama Bank</label>
              <input type="text" disabled={!isPimpinan} value={bankNama} onChange={(e) => setBankNama(e.target.value)} placeholder="BCA / Mandiri / BSI" className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 disabled:bg-slate-50 dark:disabled:bg-slate-800/60 dark:disabled:text-slate-400" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Nomor Rekening</label>
              <input type="text" disabled={!isPimpinan} value={bankNorek} onChange={(e) => setBankNorek(e.target.value)} className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm font-mono border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:bg-slate-50 dark:disabled:bg-slate-800/60 dark:disabled:text-slate-400" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Atas Nama Rekening</label>
              <input type="text" disabled={!isPimpinan} value={bankAtasNama} onChange={(e) => setBankAtasNama(e.target.value)} className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:bg-slate-50 dark:disabled:bg-slate-800/60 dark:disabled:text-slate-400" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Payment Link URL (Opsional)</label>
              <input type="url" disabled={!isPimpinan} value={payLinkUrl} onChange={(e) => setPayLinkUrl(e.target.value)} placeholder="https://..." className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 disabled:bg-slate-50 dark:disabled:bg-slate-800/60 dark:disabled:text-slate-400" />
            </div>
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Gambar QRIS Statis Perumahan
            </label>
            {qrisUrl && (
              <div className="flex items-center gap-3">
                <img
                  src={qrisUrl}
                  alt="Preview QRIS"
                  referrerPolicy="no-referrer"
                  className="h-40 max-w-full rounded-lg border border-slate-200 dark:border-slate-700 p-1 bg-white object-contain"
                />
              </div>
            )}
            {isSaving && (
              <div className="flex items-center gap-2 text-xs text-blue-700 dark:text-blue-400">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Mengunggah & menyimpan...</span>
              </div>
            )}
            {isPimpinan && (
              <input
                type="file"
                accept="image/*"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleUploadQris(f);
                }}
                className="block w-full max-w-full min-h-[44px] text-xs sm:text-sm text-slate-600 dark:text-slate-300"
              />
            )}
          </div>

          {isPimpinan && (
            <div className="flex justify-end">
              <button type="submit" disabled={isSaving} className="w-full sm:w-auto min-h-[44px] sm:min-h-[40px] px-4 py-2 text-sm font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 cursor-pointer">
                Simpan Pengaturan Pembayaran
              </button>
            </div>
          )}
        </form>
      )}

      {/* Sub-Tab 3: Pos Iuran & Sekali Bayar */}
      {subTab === 'iuran' && (
        <div className="space-y-6">
          <form onSubmit={handleSavePosIuran} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">Pos Iuran Bulanan Rutin</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Snapshot rincian pos terkunci otomatis saat tagihan diterbitkan agar status lunas & laporan matriks tetap akurat.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-700 dark:text-slate-300 shrink-0">
                <span>Jatuh Tempo Tgl:</span>
                <input
                  type="number"
                  min={1}
                  max={28}
                  value={jatuhTempo}
                  onChange={(e) => setJatuhTempo(Number(e.target.value))}
                  className="w-16 min-h-[40px] px-2 py-1 border border-slate-300 dark:border-slate-700 rounded-md font-mono bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>

            {/* Notifikasi Konfirmasi Saat Pengurus Menambah Pos Rutin Baru */}
            {(showNewPosNotice ||
              posList.some(
                (p) =>
                  newlyAddedPosIds.includes(p.id) ||
                  p.created_periode === currentPeriodeStr ||
                  p.berlaku_mulai === nextPeriodeStr
              )) && (
              <div className="p-3.5 bg-amber-50 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-800 rounded-xl flex items-start gap-3">
                <AlertCircle className="w-5 h-5 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
                <div className="space-y-1 text-xs text-amber-950 dark:text-amber-200">
                  <p className="font-semibold">
                    Pos iuran rutin baru otomatis berlaku pada tagihan massal bulan berikutnya. Tagihan bulan berjalan yang sudah terbit tidak akan berubah.
                  </p>
                  <p className="text-amber-800 dark:text-amber-300">
                    Apabila Anda ingin menagih pos rutin baru tersebut di bulan berjalan ({currentPeriodeStr}) sebagai tagihan terpisah tanpa merusak status lunas warga, klik tombol{' '}
                    <strong>&ldquo;Terbitkan Tagihan Susulan Bulan Ini&rdquo;</strong> di sebelah pos baru terkait.
                  </p>
                </div>
              </div>
            )}

            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {posList.map((pos) => {
                const isNewThisMonth =
                  newlyAddedPosIds.includes(pos.id) ||
                  pos.created_periode === currentPeriodeStr ||
                  pos.berlaku_mulai === nextPeriodeStr;
                const isIssuingThis = issuingSusulanPosId === pos.id;
                const summaryMsg = issuedSusulanSummary[pos.id];

                return (
                  <div key={pos.id} className="py-3 flex flex-col gap-2">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-sm">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium text-slate-900 dark:text-slate-100">{pos.nama}</span>
                        {isNewThisMonth && (
                          <span className="inline-flex items-center px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-800 rounded-md">
                            Pos Baru · Berlaku Massal {pos.berlaku_mulai || nextPeriodeStr}
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto">
                        <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                          {formatRupiah(pos.nominal)}
                        </span>
                        <button
                          type="button"
                          disabled={isIssuingThis || isSaving}
                          onClick={() => void handleTerbitkanTagihanSusulan(pos)}
                          title={`Terbitkan tagihan susulan terpisah bulan ini (${currentPeriodeStr}) dengan ID anti-dobel ${perumahan.id}_{no_kk}_${currentPeriodeStr}_${pos.id}`}
                          className={`flex-1 sm:flex-none min-h-[44px] sm:min-h-[38px] inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-lg border transition cursor-pointer disabled:opacity-50 ${
                            isNewThisMonth
                              ? 'bg-amber-600 text-white border-amber-700 hover:bg-amber-700 shadow-xs'
                              : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700'
                          }`}
                        >
                          {isIssuingThis ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                          ) : (
                            <Send className="w-3.5 h-3.5 shrink-0" />
                          )}
                          <span>Terbitkan Tagihan Susulan Bulan Ini</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setPosList((prev) => prev.filter((p) => p.id !== pos.id))}
                          className="min-w-[44px] min-h-[44px] sm:min-w-[36px] sm:min-h-[36px] inline-flex items-center justify-center p-1.5 text-red-600 dark:text-red-400 hover:text-red-800 dark:hover:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/60 rounded-md cursor-pointer shrink-0"
                          title="Hapus Pos Iuran"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                    {summaryMsg && (
                      <div className="text-[11px] text-emerald-800 dark:text-emerald-200 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 rounded-lg px-2.5 py-1.5 flex items-center gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        <span className="break-words">{summaryMsg}</span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="flex flex-col sm:flex-row gap-2 pt-2">
              <input
                type="text"
                value={newPosNama}
                onChange={(e) => setNewPosNama(e.target.value)}
                placeholder="Nama pos baru (misal: Sampah / Kebersihan)"
                className="flex-1 min-w-0 sm:min-w-[160px] min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500"
              />
              <input
                type="number"
                value={newPosNominal}
                onChange={(e) => setNewPosNominal(e.target.value)}
                placeholder="Nominal (Rp)"
                className="w-full sm:w-36 min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm font-mono border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500"
              />
              <button
                type="button"
                disabled={isSaving}
                onClick={() => void handleAddNewPosRutin()}
                className="w-full sm:w-auto px-3.5 py-2.5 min-h-[44px] sm:min-h-[40px] text-xs font-semibold bg-slate-900 dark:bg-slate-700 text-white hover:bg-slate-800 dark:hover:bg-slate-600 rounded-lg cursor-pointer disabled:opacity-50"
              >
                + Tambah Pos
              </button>
            </div>

            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Catatan: Pos iuran rutin baru otomatis berlaku pada tagihan massal bulan berikutnya. Tagihan bulan berjalan yang sudah terbit tidak akan berubah.
            </p>

            {/* Upload QRIS Perumahan langsung dari tab Setting Iuran */}
            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Foto QRIS Iuran Perumahan
              </label>
              {qrisUrl && (
                <img
                  src={qrisUrl}
                  alt="QRIS Iuran Perumahan"
                  referrerPolicy="no-referrer"
                  className="h-32 max-w-full rounded-lg border border-slate-200 dark:border-slate-700 p-1 bg-white object-contain"
                />
              )}
              {isPimpinan ? (
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleUploadQris(f);
                  }}
                  className="block w-full max-w-full min-h-[44px] text-xs text-slate-600 dark:text-slate-300"
                />
              ) : (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Hanya Ketua RT / Sekretaris yang dapat mengubah foto QRIS perumahan.
                </p>
              )}
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Total Rutin:{' '}
                <span className="font-mono text-emerald-700 dark:text-emerald-400">
                  {formatRupiah(posList.reduce((s, p) => s + p.nominal, 0))}
                </span>
              </p>
              <button type="submit" disabled={isSaving} className="w-full sm:w-auto min-h-[44px] sm:min-h-[42px] px-4 py-2 text-sm font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 cursor-pointer">
                Simpan Pos Iuran
              </button>
            </div>
          </form>

          <form onSubmit={handleCreateOnceOff} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 space-y-4">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">Tagihan Sekali Bayar (Insidental / THR / Renovasi)</h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input type="text" required value={onceJudul} onChange={(e) => setOnceJudul(e.target.value)} placeholder="Judul tagihan (misal: THR Satpam)" className="min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500" />
              <input type="number" required min={1000} value={onceNominal} onChange={(e) => setOnceNominal(e.target.value)} placeholder="Nominal (Rp)" className="min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm font-mono border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500" />
              <input type="text" value={onceKet} onChange={(e) => setOnceKet(e.target.value)} placeholder="Keterangan singkat" className="min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500" />
            </div>
            <div className="flex justify-end">
              <button type="submit" disabled={isSaving} className="w-full sm:w-auto min-h-[44px] sm:min-h-[42px] inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-slate-900 dark:bg-emerald-600 hover:bg-slate-800 dark:hover:bg-emerald-700 rounded-lg cursor-pointer">
                <Plus className="w-4 h-4" />
                <span>Buat Tagihan Sekali Bayar</span>
              </button>
            </div>

            {onceOffBills.length > 0 && (
              <div className="divide-y divide-slate-200 dark:divide-slate-800 pt-3 border-t border-slate-200 dark:border-slate-800">
                {onceOffBills.map((b) => (
                  <div key={b.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-sm">
                    <div className="min-w-0">
                      <p className="font-medium text-slate-900 dark:text-slate-100 break-words">{b.judul}</p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 break-words">{b.keterangan || '-'}</p>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">{formatRupiah(b.nominal)}</span>
                      <button
                        type="button"
                        onClick={() => void removeOnceOffBill(perumahan.id, b.id, auditActor, b.judul)}
                        className="min-w-[44px] min-h-[44px] sm:min-w-[36px] sm:min-h-[36px] inline-flex items-center justify-center text-red-600 dark:text-red-400 hover:text-red-800 dark:hover:text-red-300 cursor-pointer"
                        aria-label={`Hapus tagihan ${b.judul}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </form>
        </div>
      )}

      {/* Sub-Tab 4: Surat & Stempel + Template Surat Perumahan */}
      {subTab === 'surat' && (
        <div className="space-y-6">
          {/* Kop Surat & Stempel Form */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!isPimpinan) return;
              void savePerumahanPatch(
                {
                  pengaturan_surat: buildPengaturanSuratPayload(),
                },
                'Pengaturan Kop & Stempel Surat berhasil disimpan.',
                {
                  kategori: 'Pengaturan & Backup',
                  jenis_aktivitas: 'Ubah Pengaturan Surat',
                  detail: `Memperbarui kop surat, format nomor (${fmtNomor}), penandatangan (${namaTtd}), dan kolom TTD RW (${tampilkanTtdRw ? 'Aktif' : 'Nonaktif'})`,
                  target_info: fmtNomor,
                }
              );
            }}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 space-y-4 min-w-0"
          >
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Kop Surat Resmi, Penomoran & Stempel Lingkungan
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Kop surat dan stempel ini akan otomatis digabungkan dengan redaksi template surat baku saat dicetak PDF A4.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Kop Surat Baris 1</label>
                <input type="text" disabled={!isPimpinan} value={kop1} onChange={(e) => setKop1(e.target.value)} className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:bg-slate-50 dark:disabled:bg-slate-800/60" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Kop Surat Baris 2</label>
                <input type="text" disabled={!isPimpinan} value={kop2} onChange={(e) => setKop2(e.target.value)} className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:bg-slate-50 dark:disabled:bg-slate-800/60" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Kop Surat Baris 3 (Alamat)</label>
                <input type="text" disabled={!isPimpinan} value={kop3} onChange={(e) => setKop3(e.target.value)} className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:bg-slate-50 dark:disabled:bg-slate-800/60" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Format Nomor Default ({'{NO}'}, {'{BLN}'}, {'{THN}'})</label>
                <input type="text" disabled={!isPimpinan} value={fmtNomor} onChange={(e) => setFmtNomor(e.target.value)} className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm font-mono border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:bg-slate-50 dark:disabled:bg-slate-800/60" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Nama Penandatangan</label>
                <input type="text" disabled={!isPimpinan} value={namaTtd} onChange={(e) => setNamaTtd(e.target.value)} className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:bg-slate-50 dark:disabled:bg-slate-800/60" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Jabatan Penandatangan</label>
                <input type="text" disabled={!isPimpinan} value={jabatanTtd} onChange={(e) => setJabatanTtd(e.target.value)} className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:bg-slate-50 dark:disabled:bg-slate-800/60" />
              </div>
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Gambar Stempel & TTD Digital</label>
              {stempelUrl && (
                <img src={stempelUrl} alt="Stempel Surat" referrerPolicy="no-referrer" className="h-24 max-w-full object-contain rounded-lg border border-slate-200 dark:border-slate-700 p-1 bg-white" />
              )}
              {isPimpinan && (
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleUploadStempel(f);
                  }}
                  className="block w-full max-w-full min-h-[44px] sm:min-h-[40px] text-xs sm:text-sm text-slate-600 dark:text-slate-300 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-slate-100 dark:file:bg-slate-800 file:text-slate-900 dark:file:text-slate-100"
                />
              )}
            </div>

            {/* Penandatangan Kedua (Mengetahui — Ketua RW) */}
            <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Penandatangan Kedua (Mengetahui — Ketua RW)
                  </h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Menampilkan blok tanda tangan Ketua RW di sisi kiri sejajar dengan Ketua RT saat mencetak surat A4.
                  </p>
                </div>
                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-800 dark:text-slate-200 cursor-pointer select-none shrink-0">
                  <input
                    type="checkbox"
                    disabled={!isPimpinan}
                    checked={tampilkanTtdRw}
                    onChange={(e) => setTampilkanTtdRw(e.target.checked)}
                    className="w-4 h-4 accent-emerald-700 rounded cursor-pointer disabled:cursor-not-allowed"
                  />
                  <span>Tampilkan kolom TTD Ketua RW di surat</span>
                </label>
              </div>

              {tampilkanTtdRw && (
                <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700/80 space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        Label Mengetahui
                      </label>
                      <input
                        type="text"
                        disabled={!isPimpinan}
                        value={labelMengetahuiRw}
                        onChange={(e) => setLabelMengetahuiRw(e.target.value)}
                        placeholder="Mengetahui,"
                        className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:bg-slate-50 dark:disabled:bg-slate-800/60"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        Jabatan
                      </label>
                      <input
                        type="text"
                        disabled={!isPimpinan}
                        value={jabatanTtdRw}
                        onChange={(e) => setJabatanTtdRw(e.target.value)}
                        placeholder="Ketua RW"
                        className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:bg-slate-50 dark:disabled:bg-slate-800/60"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        Nama Ketua RW (Opsional)
                      </label>
                      <input
                        type="text"
                        disabled={!isPimpinan}
                        value={namaTtdRw}
                        onChange={(e) => setNamaTtdRw(e.target.value)}
                        placeholder="Kosongkan untuk garis TTD basah"
                        className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:bg-slate-50 dark:disabled:bg-slate-800/60"
                      />
                    </div>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 -mt-2">
                    Jika Nama Ketua RW dikosongkan, surat akan menampilkan garis titik-titik{' '}
                    <span className="font-mono">( ........................................ )</span>{' '}
                    untuk diisi/ditandatangani basah oleh Ketua RW.
                  </p>

                  <div className="space-y-2">
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Stempel/TTD Ketua RW (Opsional)
                    </label>
                    {stempelRwUrl && (
                      <div className="flex flex-wrap items-center gap-3">
                        <img
                          src={stempelRwUrl}
                          alt="Stempel & TTD Ketua RW"
                          referrerPolicy="no-referrer"
                          className="h-20 max-w-full object-contain rounded-lg border border-slate-200 dark:border-slate-700 p-1 bg-white"
                        />
                        {isPimpinan && (
                          <button
                            type="button"
                            disabled={isSaving}
                            onClick={() => {
                              setStempelRwUrl('');
                              void savePerumahanPatch(
                                {
                                  pengaturan_surat: buildPengaturanSuratPayload({
                                    stempel_ttd_rw_url: '',
                                  }),
                                },
                                'Gambar stempel/TTD Ketua RW dihapus (kembali ke ruang TTD basah).'
                              );
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-700 dark:text-red-400 bg-red-50 dark:bg-red-950/50 hover:bg-red-100 dark:hover:bg-red-900/60 border border-red-200 dark:border-red-800 rounded-lg cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Hapus Gambar</span>
                          </button>
                        )}
                      </div>
                    )}
                    {isPimpinan && (
                      <input
                        type="file"
                        accept="image/*"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) void handleUploadStempelRw(f);
                        }}
                        className="block w-full max-w-full min-h-[44px] sm:min-h-[40px] text-xs sm:text-sm text-slate-600 dark:text-slate-300 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-slate-100 dark:file:bg-slate-800 file:text-slate-900 dark:file:text-slate-100"
                      />
                    )}
                  </div>
                </div>
              )}
            </div>

            {isPimpinan && (
              <div className="flex justify-end">
                <button type="submit" disabled={isSaving} className="w-full sm:w-auto min-h-[44px] sm:min-h-[40px] px-4 py-2 text-sm font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 cursor-pointer">
                  Simpan Pengaturan Surat
                </button>
              </div>
            )}
          </form>

          {/* Panel: Variabel Surat Tambahan (Custom) per perumahan_id */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 space-y-4 min-w-0">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
              <div className="min-w-0">
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Variabel Surat Tambahan (Custom)
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 break-words">
                  Tersimpan di Firestore khusus untuk perumahan{' '}
                  <span className="font-mono font-semibold text-slate-700 dark:text-slate-200 break-all">{perumahan.id}</span>.
                  Cukup ketik nama label, sistem otomatis membuat kode kapital{' '}
                  <span className="font-mono">{'{NAMA_VARIABEL}'}</span> dan menyinkronkannya ke
                  Editor Template serta Form Pengajuan Surat.
                </p>
              </div>
              <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 shrink-0">
                {SURAT_TEMPLATE_VARIABLES.length - disabledStandardVars.length}/{SURAT_TEMPLATE_VARIABLES.length} standar aktif · {customVars.length} custom
              </span>
            </div>

            {/* Pengaturan Variabel Standar Bawaan (Bisa Pilih & Atur Urutan) */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    Variabel Standar Kelurahan (Pilih &amp; Atur Urutan)
                  </p>
                  {isPimpinan && (
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      Gunakan panah kiri/kanan untuk mengatur urutan baris cetak surat &amp; form, atau klik nama variabel untuk menonaktifkan/mengaktifkan kembali.
                    </p>
                  )}
                </div>
                {isPimpinan && (disabledStandardVars.length > 0 || standardVarOrder.length > 0) && (
                  <div className="flex flex-wrap items-center gap-3 shrink-0">
                    {standardVarOrder.length > 0 && (
                      <button
                        type="button"
                        disabled={isSaving}
                        onClick={() => void handleResetStandardVariableOrder()}
                        className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:underline cursor-pointer disabled:opacity-50"
                      >
                        Reset Urutan
                      </button>
                    )}
                    {disabledStandardVars.length > 0 && (
                      <button
                        type="button"
                        disabled={isSaving}
                        onClick={() => void handleEnableAllStandardVariables()}
                        className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer disabled:opacity-50"
                      >
                        Aktifkan Semua ({disabledStandardVars.length} nonaktif)
                      </button>
                    )}
                  </div>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {orderedStandardVars.map((sv, idx) => {
                  const isDisabled = disabledStandardVars.some(
                    (t) => t.toUpperCase() === sv.token.toUpperCase()
                  );
                  if (!isPimpinan) {
                    return (
                      <span
                        key={sv.token}
                        className={`inline-flex flex-wrap items-center gap-1 max-w-full px-2 py-1 text-[11px] font-mono border rounded-md ${
                          isDisabled
                            ? 'bg-slate-50/50 dark:bg-slate-900 text-slate-400 dark:text-slate-500 border-dashed border-slate-200 dark:border-slate-700 line-through opacity-70'
                            : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                        }`}
                        title={`${sv.label}${isDisabled ? ' (Nonaktif)' : ` (contoh: ${sv.example})`}`}
                      >
                        <span className="font-sans text-[10px] text-slate-400 dark:text-slate-500">{idx + 1}.</span>
                        <span className={`font-semibold break-all ${isDisabled ? 'text-slate-400 dark:text-slate-500' : 'text-emerald-800 dark:text-emerald-400'}`}>
                          {sv.token}
                        </span>
                        <span className="font-sans text-slate-500 dark:text-slate-400">· {sv.label}</span>
                      </span>
                    );
                  }
                  return (
                    <div
                      key={sv.token}
                      className={`inline-flex items-center max-w-full min-h-[34px] text-[11px] font-mono border rounded-md transition-colors ${
                        isDisabled
                          ? 'bg-slate-50/60 dark:bg-slate-900/60 text-slate-400 dark:text-slate-500 border-dashed border-slate-300 dark:border-slate-700'
                          : 'bg-emerald-50/70 dark:bg-emerald-950/50 text-slate-700 dark:text-slate-200 border-emerald-200 dark:border-emerald-800'
                      }`}
                    >
                      <button
                        type="button"
                        disabled={isSaving || idx === 0}
                        onClick={() => void handleMoveStandardVariable(idx, -1)}
                        title="Geser lebih awal"
                        aria-label={`Geser ${sv.label} ke kiri`}
                        className="h-full px-1.5 py-1 text-slate-400 hover:text-slate-800 dark:hover:text-slate-100 disabled:opacity-25 cursor-pointer disabled:cursor-not-allowed border-r border-slate-200/70 dark:border-slate-700/70"
                      >
                        <ChevronLeft className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        disabled={isSaving}
                        onClick={() => void handleToggleStandardVariable(sv.token, sv.label)}
                        title={
                          isDisabled
                            ? `Klik untuk mengaktifkan kembali ${sv.token} (${sv.label})`
                            : `Klik untuk menonaktifkan ${sv.token} (${sv.label})`
                        }
                        aria-pressed={!isDisabled}
                        className="inline-flex flex-wrap items-center gap-1 px-2 py-1 cursor-pointer disabled:opacity-50 hover:bg-black/[0.03] dark:hover:bg-white/[0.04]"
                      >
                        <span className="font-sans text-[10px] font-semibold text-slate-400 dark:text-slate-500">
                          {idx + 1}.
                        </span>
                        <span
                          className={`font-semibold break-all ${
                            isDisabled
                              ? 'line-through text-slate-400 dark:text-slate-500'
                              : 'text-emerald-800 dark:text-emerald-400'
                          }`}
                        >
                          {sv.token}
                        </span>
                        <span className={`font-sans ${isDisabled ? 'line-through text-slate-400 dark:text-slate-500' : 'text-slate-600 dark:text-slate-300'}`}>
                          · {sv.label}
                        </span>
                        {isDisabled ? (
                          <Plus className="w-3 h-3 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        ) : (
                          <X className="w-3 h-3 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 shrink-0" />
                        )}
                      </button>
                      <button
                        type="button"
                        disabled={isSaving || idx === orderedStandardVars.length - 1}
                        onClick={() => void handleMoveStandardVariable(idx, 1)}
                        title="Geser lebih akhir"
                        aria-label={`Geser ${sv.label} ke kanan`}
                        className="h-full px-1.5 py-1 text-slate-400 hover:text-slate-800 dark:hover:text-slate-100 disabled:opacity-25 cursor-pointer disabled:cursor-not-allowed border-l border-slate-200/70 dark:border-slate-700/70"
                      >
                        <ChevronRight className="w-3 h-3" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Daftar Variabel Custom Milik Perumahan Ini */}
            <div className="space-y-2 pt-1">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Variabel Custom Lingkungan ({customVars.length})
              </p>
              {customVars.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400 italic bg-slate-50 dark:bg-slate-800/50 border border-dashed border-slate-200 dark:border-slate-700 rounded-lg p-3">
                  Belum ada variabel custom tambahan. Tambahkan di bawah bila surat lingkungan membutuhkan kolom khusus (misal: Tinggal Sejak, Tujuan Kelurahan, Status Rumah).
                </p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {customVars.map((cv) => (
                    <div
                      key={cv.id}
                      className="inline-flex flex-wrap items-center gap-1.5 max-w-full px-2.5 py-1.5 bg-sky-50 dark:bg-sky-950/60 border border-sky-200 dark:border-sky-800 rounded-lg text-xs"
                    >
                      <span className="font-mono font-semibold text-sky-900 dark:text-sky-300 break-all">{cv.token}</span>
                      <span className="text-slate-600 dark:text-slate-300 break-words">{cv.label}</span>
                      {isPimpinan && (
                        <button
                          type="button"
                          disabled={isSaving}
                          onClick={() => void handleRemoveCustomVariable(cv)}
                          title={`Hapus variabel ${cv.token}`}
                          aria-label={`Hapus variabel ${cv.token}`}
                          className="min-w-[36px] min-h-[36px] inline-flex items-center justify-center p-1 text-slate-400 hover:text-red-600 dark:hover:text-red-400 cursor-pointer transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Form + Tambah Variabel Custom */}
            {isPimpinan ? (
              <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-end gap-3">
                <div className="flex-1 min-w-0">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Nama Label Variabel Baru
                  </label>
                  <input
                    type="text"
                    maxLength={80}
                    value={newVarLabel}
                    onChange={(e) => setNewVarLabel(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void handleAddCustomVariable();
                      }
                    }}
                    placeholder="Contoh: Tinggal Sejak atau Tujuan Kelurahan"
                    className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500"
                  />
                </div>
                <div className="sm:w-56 min-w-0">
                  <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">
                    Kode Variabel Otomatis
                  </label>
                  <div className="min-h-[44px] sm:min-h-[40px] flex items-center px-3 py-2 text-sm font-mono font-semibold text-sky-900 dark:text-sky-300 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg truncate">
                    {previewCustomToken || '{KODE_VARIABEL}'}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={isSaving || !previewCustomToken}
                  onClick={() => void handleAddCustomVariable()}
                  className="w-full sm:w-auto min-h-[44px] sm:min-h-[40px] inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 dark:bg-emerald-600 hover:bg-slate-800 dark:hover:bg-emerald-700 rounded-lg disabled:opacity-50 cursor-pointer shrink-0"
                >
                  <Plus className="w-4 h-4" />
                  <span>+ Tambah Variabel</span>
                </button>
              </div>
            ) : (
              <p className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5 pt-1">
                <Lock className="w-3.5 h-3.5 text-slate-400" />
                <span>Hanya Ketua RT / Sekretaris yang dapat menambah atau menghapus variabel custom surat.</span>
              </p>
            )}
          </div>

          {/* Section: Template surat perumahan (Koleksi Firestore: template_surat) */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 space-y-5 min-w-0">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <FileText className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0" />
                  <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                    Template surat perumahan
                  </h3>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 break-words">
                  Jadikan contoh surat baku lingkungan (<span className="font-mono font-semibold text-slate-700 dark:text-slate-200 break-all">{perumahan.id}</span>) sebagai template otomatis. Template yang berstatus <strong>Aktif</strong> langsung muncul di dropdown <em>Jenis Surat</em> pada menu Surat-Menyurat.
                </p>
              </div>

              {isPimpinan && (
                <button
                  type="button"
                  onClick={openAddTemplateModal}
                  className="w-full sm:w-auto min-h-[44px] sm:min-h-[40px] inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 shrink-0 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>+ Tambah template surat</span>
                </button>
              )}
            </div>

            {templates.length === 0 ? (
              <div className="p-6 sm:p-8 text-center border border-dashed border-slate-300 dark:border-slate-700 rounded-xl bg-slate-50 dark:bg-slate-800/50 space-y-2">
                <FileText className="w-8 h-8 text-slate-400 mx-auto" />
                <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
                  Belum ada template surat baku untuk perumahan ini.
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                  Klik tombol <strong>+ Tambah template surat</strong> untuk mengunggah contoh surat Word (.docx) / PDF lingkungan Anda atau mengetik redaksi surat dengan variabel otomatis.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {templates.map((tpl) => (
                  <div
                    key={tpl.id}
                    className={`border rounded-xl p-4 flex flex-col justify-between gap-4 min-w-0 transition-colors ${
                      tpl.aktif
                        ? 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-emerald-300 dark:hover:border-emerald-700'
                        : 'bg-slate-50/80 dark:bg-slate-800/50 border-slate-200 dark:border-slate-700 opacity-80'
                    }`}
                  >
                    <div className="space-y-2.5 min-w-0">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100 break-words">
                            {tpl.nama_jenis_surat}
                          </h4>
                          <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-0.5 break-all">
                            Format Nomor:{' '}
                            <span className="font-semibold text-slate-700 dark:text-slate-200">
                              {tpl.format_nomor_khusus || fmtNomor || '{NO}/SRT-RT/{BLN}/{THN}'}
                            </span>
                          </p>
                        </div>
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[11px] font-semibold shrink-0 ${
                            tpl.aktif
                              ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                              : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          {tpl.aktif ? 'Aktif' : 'Nonaktif'}
                        </span>
                      </div>

                      {tpl.syarat_lampiran_wajib && (
                        <div className="inline-flex items-center gap-1.5 max-w-full px-2.5 py-1 bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 rounded-md text-[11px] text-amber-900 dark:text-amber-300 break-words">
                          <Paperclip className="w-3 h-3 text-amber-700 dark:text-amber-400 shrink-0" />
                          <span>
                            Syarat Lampiran Wajib: <strong>{tpl.syarat_lampiran_wajib}</strong>
                          </span>
                        </div>
                      )}

                      {tpl.nama_file_asli && (
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 break-words">
                          Sumber File Baku: <span className="font-mono text-slate-700 dark:text-slate-200 break-all">{tpl.nama_file_asli}</span>
                        </p>
                      )}

                      <div className="p-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 rounded-lg text-xs text-slate-700 dark:text-slate-300 font-mono whitespace-pre-line line-clamp-4 break-words">
                        {tpl.redaksi_isi_surat}
                      </div>
                    </div>

                    {isPimpinan && (
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditTemplateModal(tpl)}
                            className="min-h-[44px] sm:min-h-[36px] inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>Edit</span>
                          </button>
                          <button
                            type="button"
                            disabled={isSaving}
                            onClick={() => void handleToggleTemplateAktif(tpl)}
                            className={`min-h-[44px] sm:min-h-[36px] inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-lg cursor-pointer ${
                              tpl.aktif
                                ? 'text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/60 hover:bg-amber-100 dark:hover:bg-amber-950 border border-amber-200 dark:border-amber-800'
                                : 'text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 dark:hover:bg-emerald-950 border border-emerald-200 dark:border-emerald-800'
                            }`}
                          >
                            <Power className="w-3.5 h-3.5" />
                            <span>{tpl.aktif ? 'Nonaktifkan' : 'Aktifkan'}</span>
                          </button>
                        </div>

                        {deleteConfirmId === tpl.id ? (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={isSaving}
                              onClick={() => void handleDeleteTemplate(tpl)}
                              className="min-h-[44px] sm:min-h-[36px] px-3 py-1.5 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-lg cursor-pointer"
                            >
                              Ya, Hapus
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteConfirmId(null)}
                              className="min-h-[44px] sm:min-h-[36px] px-3 py-1.5 text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                            >
                              Batal
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setDeleteConfirmId(tpl.id)}
                            className="min-h-[44px] sm:min-h-[36px] inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/60 rounded-lg cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Hapus</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Modal '+ Tambah template surat' / 'Edit template surat' */}
      {showTemplateModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 dark:bg-black/75 flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleSaveTemplateSurat}
            className="w-full max-w-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 space-y-4 my-auto max-h-[92dvh] overflow-y-auto"
          >
            <div className="flex items-start justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
              <div className="min-w-0">
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 break-words">
                  {editingTemplate ? 'Edit Template Surat Perumahan' : '+ Tambah Template Surat Perumahan'}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 break-words">
                  Tersimpan terisolasi di koleksi <span className="font-mono font-semibold">template_surat</span> untuk <span className="font-mono font-semibold">{perumahan.id}</span>.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowTemplateModal(false)}
                aria-label="Tutup modal template surat"
                className="min-w-[44px] min-h-[44px] sm:min-w-[38px] sm:min-h-[38px] inline-flex items-center justify-center p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-lg cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Nama Jenis Surat *
                </label>
                <input
                  type="text"
                  required
                  maxLength={160}
                  value={tplNamaJenis}
                  onChange={(e) => setTplNamaJenis(e.target.value)}
                  placeholder="Misal: Surat Pengantar KTP/KK"
                  className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Format Nomor Khusus (Opsional)
                </label>
                <input
                  type="text"
                  maxLength={120}
                  value={tplFormatNomor}
                  onChange={(e) => setTplFormatNomor(e.target.value)}
                  placeholder={`Default: ${fmtNomor || '{NO}/SRT-RT/{BLN}/{THN}'}`}
                  className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm font-mono border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Syarat Lampiran Wajib
                </label>
                <input
                  type="text"
                  maxLength={300}
                  value={tplSyaratLampiran}
                  onChange={(e) => setTplSyaratLampiran(e.target.value)}
                  placeholder="Misal: Foto KTP & KK"
                  className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500"
                />
              </div>

              <div className="flex items-end pb-1">
                <label className="inline-flex items-center gap-2.5 min-h-[44px] text-xs font-semibold text-slate-800 dark:text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={tplAktif}
                    onChange={(e) => setTplAktif(e.target.checked)}
                    className="w-4 h-4 accent-emerald-700 shrink-0"
                  />
                  <span>Aktifkan template ini di dropdown Surat-Menyurat</span>
                </label>
              </div>
            </div>

            {/* Area Unggah Contoh Surat Baku (.docx atau .pdf) */}
            <div className="p-4 bg-slate-50 dark:bg-slate-800/60 border border-dashed border-slate-300 dark:border-slate-700 rounded-xl space-y-2.5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="min-w-0">
                  <label className="block text-xs font-semibold text-slate-800 dark:text-slate-200">
                    Unggah Contoh Surat Baku (.docx atau .pdf) — Ekstrak Teks Otomatis
                  </label>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Menggunakan <strong>mammoth</strong> untuk mengekstrak teks otomatis dari file Word (<span className="font-mono">.docx</span>) atau pembaca teks PDF (<span className="font-mono">.pdf</span>) ke kotak editor di bawah.
                  </p>
                </div>

                <div className="w-full sm:w-auto shrink-0">
                  <input
                    ref={docFileInputRef}
                    type="file"
                    id="upload-surat-baku-input"
                    accept=".docx,.pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/pdf"
                    onChange={(e) => void handleDocxOrPdfUpload(e)}
                    className="hidden"
                  />
                  <label
                    htmlFor="upload-surat-baku-input"
                    className="w-full sm:w-auto min-h-[44px] sm:min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 dark:bg-emerald-600 hover:bg-slate-800 dark:hover:bg-emerald-700 rounded-lg cursor-pointer text-center"
                  >
                    {isExtractingDoc ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Upload className="w-3.5 h-3.5" />
                    )}
                    <span>{isExtractingDoc ? 'Mengekstrak Teks...' : 'Pilih File .docx / .pdf'}</span>
                  </label>
                </div>
              </div>

              {tplFileName && (
                <p className="text-xs text-emerald-800 dark:text-emerald-300 font-medium flex items-center gap-1.5 break-all">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    File sumber: <strong className="font-mono">{tplFileName}</strong>
                  </span>
                </p>
              )}

              {extractInfo && (
                <div className="p-2.5 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 rounded-lg text-xs text-emerald-900 dark:text-emerald-200 break-words">
                  {extractInfo}
                </div>
              )}
            </div>

            {/* Tombol Sisipkan Variabel Cepat & Editor Redaksi Isi Surat */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="block text-xs font-semibold text-slate-800 dark:text-slate-200">
                  Sisipkan Variabel Otomatis (Klik badge untuk memasukkan ke Redaksi Isi Surat):
                </label>
                <button
                  type="button"
                  onClick={() => setTplRedaksi(buildDefaultRedaksiSurat(disabledStandardVars, standardVarOrder))}
                  className="min-h-[36px] inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                >
                  <Sparkles className="w-3 h-3" />
                  <span>Reset ke Contoh Redaksi Baku</span>
                </button>
              </div>

              <div className="flex flex-wrap gap-1.5 p-2.5 bg-slate-100 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg">
                {buildAllSuratVariables(customVars, disabledStandardVars, standardVarOrder).map((v) => (
                  <button
                    key={v.token}
                    type="button"
                    onClick={() => handleInsertVariableBadge(v.token)}
                    title={`Sisipkan ${v.label} (contoh: ${v.example})`}
                    className={`min-h-[36px] max-w-full inline-flex flex-wrap items-center gap-1 px-2.5 py-1 text-xs font-mono font-semibold bg-white dark:bg-slate-900 rounded-md shadow-2xs cursor-pointer transition-colors border break-all ${
                      v.isCustom
                        ? 'text-sky-900 dark:text-sky-300 hover:bg-sky-50 dark:hover:bg-sky-950 border-sky-300 dark:border-sky-800'
                        : 'text-emerald-900 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950 border-emerald-300 dark:border-emerald-800'
                    }`}
                  >
                    <span>{v.token}</span>
                    <span className="text-[10px] font-sans font-normal text-slate-500 dark:text-slate-400">
                      ({v.label})
                    </span>
                  </button>
                ))}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Redaksi Isi Surat *
                </label>
                <textarea
                  ref={redaksiTextareaRef}
                  required
                  rows={11}
                  maxLength={8000}
                  value={tplRedaksi}
                  onChange={(e) => setTplRedaksi(e.target.value)}
                  placeholder="Ketik atau unggah file .docx/.pdf untuk mengisi redaksi surat..."
                  className="w-full p-3 text-xs font-mono leading-relaxed border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500"
                />
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                  Saat surat dicetak PDF A4 di menu Surat-Menyurat, seluruh variabel di atas akan otomatis diganti dengan biodata warga pemohon serta digabungkan dengan Kop Surat & Stempel perumahan.
                </p>
              </div>
            </div>

            <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setShowTemplateModal(false)}
                className="w-full sm:w-auto px-4 py-2 min-h-[44px] text-sm text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={isSaving || !tplNamaJenis.trim() || !tplRedaksi.trim()}
                className="w-full sm:w-auto px-4 py-2 min-h-[44px] text-sm font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
              >
                {isSaving
                  ? 'Menyimpan...'
                  : editingTemplate
                  ? 'Simpan Perubahan Template'
                  : 'Simpan Template Surat'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Sub-Tab 5: Kontak Penting & CCTV */}
      {subTab === 'kontak_cctv' && (
        <div className="space-y-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 space-y-4 min-w-0">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">Daftar Nomor Penting Lingkungan</h3>
            {!isPimpinan && (
              <div className="flex items-center gap-2 p-3 bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 rounded-lg text-xs text-amber-900 dark:text-amber-200">
                <Lock className="w-4 h-4 shrink-0" />
                <span>
                  Hanya <strong>Ketua RT</strong> dan <strong>Sekretaris</strong> yang berwenang mengubah daftar nomor penting dan kamera CCTV lingkungan.
                </span>
              </div>
            )}
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {nomorList.map((np) => (
                <div key={np.id} className="py-2.5 flex items-center justify-between gap-2 text-sm">
                  <div className="min-w-0 flex flex-wrap items-center gap-x-2 gap-y-0.5 break-words">
                    <span className="font-medium text-slate-900 dark:text-slate-100">{np.nama}</span>
                    <span className="text-slate-300 dark:text-slate-600">·</span>
                    <span className="font-mono text-slate-600 dark:text-slate-300 break-all">{np.nomor}</span>
                    <span className="text-slate-300 dark:text-slate-600">·</span>
                    <span className="text-xs text-slate-500 dark:text-slate-400">{np.kategori}</span>
                  </div>
                  {isPimpinan && (
                    <button
                      type="button"
                      onClick={() => setNomorList((prev) => prev.filter((item) => item.id !== np.id))}
                      className="min-w-[44px] min-h-[44px] sm:min-w-[36px] sm:min-h-[36px] inline-flex items-center justify-center text-red-600 dark:text-red-400 hover:text-red-800 dark:hover:text-red-300 cursor-pointer shrink-0"
                      aria-label={`Hapus ${np.nama}`}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              ))}
            </div>

            {isPimpinan && (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 pt-2">
                  <input type="text" value={npNama} onChange={(e) => setNpNama(e.target.value)} placeholder="Nama (misal: Pos Satpam)" className="min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500" />
                  <input type="text" value={npNomor} onChange={(e) => setNpNomor(e.target.value)} placeholder="Nomor Telepon / WA" className="min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm font-mono border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500" />
                  <select value={npKategori} onChange={(e) => setNpKategori(e.target.value as NomorPentingItem['kategori'])} className="min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100">
                    <option value="Pengurus">Pengurus</option>
                    <option value="Keamanan">Keamanan</option>
                    <option value="Darurat">Darurat</option>
                    <option value="Kesehatan">Kesehatan</option>
                    <option value="Utilitas">Utilitas</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => {
                      if (!npNama.trim() || !npNomor.trim()) return;
                      setNomorList((prev) => [
                        ...prev,
                        { id: `np_${Date.now().toString(36)}`, nama: npNama.trim(), nomor: npNomor.trim(), kategori: npKategori, isWa: npIsWa },
                      ]);
                      setNpNama('');
                      setNpNomor('');
                    }}
                    className="px-3 py-2 min-h-[44px] sm:min-h-[40px] text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg cursor-pointer"
                  >
                    + Tambah Nomor
                  </button>
                </div>
                <label className="inline-flex items-center gap-2.5 min-h-[40px] text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
                  <input type="checkbox" checked={npIsWa} onChange={(e) => setNpIsWa(e.target.checked)} className="w-4 h-4 shrink-0" />
                  <span>Aktifkan tombol WhatsApp untuk nomor baru</span>
                </label>
              </>
            )}

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
              <button type="button" onClick={onGoToCctv} className="min-h-[44px] sm:min-h-[36px] inline-flex items-center text-left text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer">
                {isPimpinan ? 'Kelola Kamera CCTV di Tab CCTV →' : 'Lihat Pantauan CCTV di Tab CCTV →'}
              </button>
              {isPimpinan && (
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() =>
                    void savePerumahanPatch(
                      { nomor_penting: nomorList },
                      'Daftar nomor penting berhasil disimpan.',
                      {
                        kategori: 'Pengaturan & Backup',
                        jenis_aktivitas: 'Ubah Daftar Kontak Penting',
                        detail: `Menyimpan ${nomorList.length} kontak penting lingkungan`,
                        target_info: `${nomorList.length} kontak`,
                      }
                    )
                  }
                  className="w-full sm:w-auto min-h-[44px] px-4 py-2 text-sm font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 cursor-pointer"
                >
                  Simpan Nomor Penting
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
