import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  addDoc,
  collection,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  Check,
  ExternalLink,
  Eye,
  FileCheck2,
  FileText,
  Loader2,
  Paperclip,
  Printer,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { db } from '../firebase';
import { handleFirestoreError, OperationType } from '../lib/firestoreErrors';
import { type AdminAuditActor } from '../services/auditService';
import { approveSuratWithNumber } from '../services/perumahanService';
import type {
  PengajuanSurat,
  Perumahan,
  TemplateSurat,
  UserRole,
  WargaDirectoryUser,
  WargaPrivatePii,
} from '../types/guyub';
import {
  getOptimizedCloudinaryUrl,
  isPdfDocumentUrl,
  uploadToCloudinary,
} from '../utils/cloudinaryUploader';
import { getSignedR2Url, isR2PrivateSuratUrl } from '../utils/r2Uploader';
import { formatDateId } from '../utils/imageCompressor';
import { sendHomyxPush } from '../utils/webPush';
import {
  getOrderedStandardSuratVariables,
  mergeTemplateRedaksi,
  toCustomSuratKey,
} from '../utils/suratTemplateUtils';
import { sanitizeSafeHttpUrl } from '../utils/urlSafety';

interface TabSuratProps {
  perumahan: Perumahan;
  userUid: string;
  userEmail?: string;
  role: UserRole;
  currentWarga: WargaDirectoryUser | null;
  currentPii?: WargaPrivatePii | null;
  piiMap?: Record<string, WargaPrivatePii>;
  wargaList?: WargaDirectoryUser[];
  suratList: PengajuanSurat[];
}

const ALLOWED_SURAT_MIMES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
];

function SignedSuratImage({
  src,
  alt,
  className,
}: {
  src: string;
  alt: string;
  className: string;
}) {
  const isPrivateR2 = isR2PrivateSuratUrl(src);
  const [resolvedSrc, setResolvedSrc] = useState<string>(
    isPrivateR2 ? '' : getOptimizedCloudinaryUrl(src)
  );
  const [isLoading, setIsLoading] = useState<boolean>(isPrivateR2);
  const [hasError, setHasError] = useState<boolean>(false);

  useEffect(() => {
    let active = true;
    if (!isR2PrivateSuratUrl(src)) {
      setResolvedSrc(getOptimizedCloudinaryUrl(src));
      setIsLoading(false);
      setHasError(false);
      return;
    }

    setIsLoading(true);
    setHasError(false);
    getSignedR2Url(src)
      .then((signed) => {
        if (!active) return;
        setResolvedSrc(signed);
        setIsLoading(false);
      })
      .catch(() => {
        if (!active) return;
        setHasError(true);
        setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [src]);

  if (isLoading) {
    return (
      <div
        className={`${className} flex items-center justify-center bg-slate-100 dark:bg-slate-800`}
        aria-label="Memuat pratinjau dokumen aman"
      >
        <Loader2 className="w-4 h-4 animate-spin text-slate-400" />
      </div>
    );
  }

  if (hasError || !resolvedSrc) {
    return (
      <div
        className={`${className} flex items-center justify-center bg-slate-100 dark:bg-slate-800 text-[10px] text-slate-500 px-2 text-center`}
      >
        Pratinjau tidak tersedia
      </div>
    );
  }

  return (
    <img
      src={resolvedSrc}
      alt={alt}
      referrerPolicy="no-referrer"
      className={className}
    />
  );
}

export function TabSurat({
  perumahan,
  userUid,
  userEmail,
  role,
  currentWarga,
  currentPii,
  piiMap = {},
  wargaList = [],
  suratList,
}: TabSuratProps) {
  const isPimpinan = role === 'ketua_rt' || role === 'sekretaris' || role === 'pengurus';
  const isPengurus = isPimpinan || role === 'bendahara';
  const auditActor: AdminAuditActor | undefined = isPengurus
    ? { uid: userUid, nama: currentWarga?.nama || 'Pengurus', email: userEmail, role }
    : undefined;

  // Real-time subscription to template_surat isolated by perumahan.id
  const [templates, setTemplates] = useState<TemplateSurat[]>([]);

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

  const activeTemplates = useMemo(
    () => templates.filter((t) => t.aktif),
    [templates]
  );

  // Merge active templates from template_surat with default fallback options
  const jenisOptions = useMemo(() => {
    const activeNames = activeTemplates.map((t) => t.nama_jenis_surat);
    const fallback = perumahan.pengaturan_surat?.jenis_surat_tersedia || [
      'Surat Pengantar KTP / KK',
      'Surat Keterangan Domisili',
    ];
    const combined = [...activeNames];
    for (const item of fallback) {
      if (!combined.some((c) => c.toLowerCase() === item.toLowerCase())) {
        combined.push(item);
      }
    }
    return combined.length > 0 ? combined : ['Surat Pengantar KTP / KK'];
  }, [activeTemplates, perumahan.pengaturan_surat?.jenis_surat_tersedia]);

  const [jenisSurat, setJenisSurat] = useState(jenisOptions[0] || 'Surat Pengantar KTP / KK');

  // Keep selected jenisSurat synchronized when activeTemplates load
  useEffect(() => {
    if (jenisOptions.length > 0 && !jenisOptions.includes(jenisSurat)) {
      setJenisSurat(jenisOptions[0]);
    }
  }, [jenisOptions, jenisSurat]);

  const selectedTemplate = useMemo(
    () =>
      activeTemplates.find(
        (t) => t.nama_jenis_surat.toLowerCase() === jenisSurat.toLowerCase()
      ) || null,
    [activeTemplates, jenisSurat]
  );

  const customSuratVars = useMemo(
    () => perumahan.pengaturan_surat?.variabel_custom || [],
    [perumahan.pengaturan_surat?.variabel_custom]
  );
  const disabledStandardSet = useMemo(
    () =>
      new Set(
        (perumahan.pengaturan_surat?.variabel_standar_nonaktif || []).map((t) =>
          String(t || '').trim().toUpperCase()
        )
      ),
    [perumahan.pengaturan_surat?.variabel_standar_nonaktif]
  );
  const isStandardVarActive = (token: string) =>
    !disabledStandardSet.has(token.toUpperCase());
  const orderedStandardVars = useMemo(
    () =>
      getOrderedStandardSuratVariables(
        perumahan.pengaturan_surat?.variabel_standar_urutan
      ),
    [perumahan.pengaturan_surat?.variabel_standar_urutan]
  );
  const hasAnyActiveBiodataField =
    isStandardVarActive('{NIK}') ||
    isStandardVarActive('{NO_KK}') ||
    isStandardVarActive('{TTL}') ||
    isStandardVarActive('{JENIS_KELAMIN}') ||
    isStandardVarActive('{STATUS_PERKAWINAN}') ||
    isStandardVarActive('{KEWARGANEGARAAN}') ||
    isStandardVarActive('{AGAMA}') ||
    isStandardVarActive('{PEKERJAAN}');

  const lastOwnSurat = useMemo(
    () => suratList.find((s) => s.pemohon_uid === userUid) || null,
    [suratList, userUid]
  );

  // Biodata fields for template variable substitution ({NIK}, {NO_KK}, {TTL}, {JENIS_KELAMIN}, {STATUS_PERKAWINAN}, {KEWARGANEGARAAN}, {AGAMA}, {PEKERJAAN}, + custom)
  const [nikInput, setNikInput] = useState(currentPii?.nik || '');
  const [noKkInput, setNoKkInput] = useState(currentPii?.no_kk || currentWarga?.no_kk || '');
  const [ttlInput, setTtlInput] = useState(currentPii?.ttl || '');
  const [jenisKelaminInput, setJenisKelaminInput] = useState(currentPii?.jenis_kelamin || '');
  const [statusPerkawinanInput, setStatusPerkawinanInput] = useState(
    currentPii?.status_perkawinan || ''
  );
  const [kewarganegaraanInput, setKewarganegaraanInput] = useState(
    currentPii?.kewarganegaraan || 'WNI'
  );
  const [agamaInput, setAgamaInput] = useState(currentPii?.agama || 'Islam');
  const [pekerjaanInput, setPekerjaanInput] = useState(
    currentPii?.pekerjaan || 'Wiraswasta / Karyawan'
  );
  const [customVarValues, setCustomVarValues] = useState<Record<string, string>>(
    currentPii?.variabel_custom || {}
  );
  const [keperluan, setKeperluan] = useState('');
  const [keteranganLampiran, setKeteranganLampiran] = useState('');
  const [fileLampiran, setFileLampiran] = useState<File | null>(null);
  const [localPreviewUrl, setLocalPreviewUrl] = useState<string | null>(null);
  const [uploadedLampiranUrl, setUploadedLampiranUrl] = useState<string>('');
  const [isUploadingFile, setIsUploadingFile] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [previewSurat, setPreviewSurat] = useState<PengajuanSurat | null>(null);
  const [selectedLampiran, setSelectedLampiran] = useState<PengajuanSurat | null>(null);
  const [isUploadingModalDoc, setIsUploadingModalDoc] = useState(false);
  const [openingDocId, setOpeningDocId] = useState<string | null>(null);
  const [modalSignedUrl, setModalSignedUrl] = useState<string | null>(null);
  const [isSigningModalUrl, setIsSigningModalUrl] = useState(false);
  const [modalSignError, setModalSignError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const touchedBiodataRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    let active = true;
    const rawUrl = selectedLampiran?.lampiran_url;
    if (!rawUrl) {
      setModalSignedUrl(null);
      setIsSigningModalUrl(false);
      setModalSignError(null);
      return;
    }

    if (!isR2PrivateSuratUrl(rawUrl)) {
      setModalSignedUrl(sanitizeSafeHttpUrl(rawUrl));
      setIsSigningModalUrl(false);
      setModalSignError(null);
      return;
    }

    setModalSignedUrl(null);
    setIsSigningModalUrl(true);
    setModalSignError(null);
    getSignedR2Url(rawUrl)
      .then((signed) => {
        if (!active) return;
        setModalSignedUrl(signed);
        setIsSigningModalUrl(false);
      })
      .catch((err) => {
        if (!active) return;
        setModalSignError(
          err instanceof Error
            ? err.message
            : 'Gagal memuat tautan sementara dokumen.'
        );
        setIsSigningModalUrl(false);
      });

    return () => {
      active = false;
    };
  }, [selectedLampiran?.lampiran_url]);

  const handleOpenSecureLampiran = async (rawUrl: string, docKey: string) => {
    setOpeningDocId(docKey);
    setFeedback(null);
    try {
      const targetUrl = isR2PrivateSuratUrl(rawUrl)
        ? await getSignedR2Url(rawUrl)
        : sanitizeSafeHttpUrl(rawUrl);
      if (!targetUrl) {
        throw new Error('Tautan lampiran tidak valid.');
      }
      const link = document.createElement('a');
      link.href = targetUrl;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      document.body.appendChild(link);
      link.click();
      link.remove();
    } catch (err) {
      setFeedback(
        err instanceof Error
          ? err.message
          : 'Gagal membuka dokumen lampiran.'
      );
    } finally {
      setOpeningDocId(null);
    }
  };

  useEffect(() => {
    touchedBiodataRef.current.clear();
  }, [perumahan.id, userUid]);

  useEffect(() => {
    const touched = touchedBiodataRef.current;
    const fallbackNik = currentPii?.nik || lastOwnSurat?.nik || '';
    const fallbackNoKk = currentPii?.no_kk || currentWarga?.no_kk || lastOwnSurat?.no_kk || '';
    const fallbackTtl = currentPii?.ttl || lastOwnSurat?.ttl || '';
    const fallbackGender = currentPii?.jenis_kelamin || lastOwnSurat?.jenis_kelamin || '';
    const fallbackMarital =
      currentPii?.status_perkawinan || lastOwnSurat?.status_perkawinan || '';
    const fallbackCitizen =
      currentPii?.kewarganegaraan || lastOwnSurat?.kewarganegaraan || 'WNI';
    const fallbackAgama = currentPii?.agama || lastOwnSurat?.agama || '';
    const fallbackPekerjaan = currentPii?.pekerjaan || lastOwnSurat?.pekerjaan || '';

    if (fallbackNik && !touched.has('nik')) setNikInput(fallbackNik);
    if (fallbackNoKk && !touched.has('no_kk')) setNoKkInput(fallbackNoKk);
    if (fallbackTtl && !touched.has('ttl')) setTtlInput(fallbackTtl);
    if (fallbackGender && !touched.has('jenis_kelamin')) setJenisKelaminInput(fallbackGender);
    if (fallbackMarital && !touched.has('status_perkawinan')) {
      setStatusPerkawinanInput(fallbackMarital);
    }
    if (fallbackCitizen && !touched.has('kewarganegaraan')) {
      setKewarganegaraanInput(fallbackCitizen);
    }
    if (fallbackAgama && !touched.has('agama')) setAgamaInput(fallbackAgama);
    if (fallbackPekerjaan && !touched.has('pekerjaan')) setPekerjaanInput(fallbackPekerjaan);

    const savedCustom = currentPii?.variabel_custom || lastOwnSurat?.variabel_custom;
    if (savedCustom && Object.keys(savedCustom).length > 0) {
      setCustomVarValues((prev) => {
        const merged = { ...prev };
        let changed = false;
        for (const [k, v] of Object.entries(savedCustom)) {
          const cleanKey = toCustomSuratKey(k);
          if (cleanKey && !touched.has(`custom_${cleanKey}`) && v && merged[cleanKey] !== v) {
            merged[cleanKey] = v;
            changed = true;
          }
        }
        return changed ? merged : prev;
      });
    }
  }, [perumahan.id, userUid, currentPii, currentWarga, lastOwnSurat]);

  useEffect(() => {
    if (!fileLampiran) {
      setLocalPreviewUrl(null);
      return;
    }
    const objUrl = URL.createObjectURL(fileLampiran);
    setLocalPreviewUrl(objUrl);
    return () => URL.revokeObjectURL(objUrl);
  }, [fileLampiran]);

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const selected = e.target.files?.[0];
    if (!selected) return;

    const isPdf =
      selected.type === 'application/pdf' || selected.name.toLowerCase().endsWith('.pdf');
    const isAllowedImage = ALLOWED_SURAT_MIMES.includes(selected.type);

    if (!isPdf && !isAllowedImage) {
      setFeedback('Format file harus berupa Gambar (JPEG, PNG, WEBP) atau Dokumen PDF.');
      return;
    }

    if (isPdf && selected.size > 5 * 1024 * 1024) {
      setFeedback('Ukuran dokumen PDF maksimal 5 MB.');
      return;
    }

    if (!isPdf && selected.size > 15 * 1024 * 1024) {
      setFeedback('Ukuran file gambar maksimal 15 MB sebelum kompresi.');
      return;
    }

    setFileLampiran(selected);
    setFeedback(null);
    setIsUploadingFile(true);
    setUploadProgress(
      isPdf
        ? 'Mengunggah dokumen PDF...'
        : 'Mengompresi & mengunggah gambar lampiran...'
    );

    try {
      const secureUrl = await uploadToCloudinary(selected, 'guyubyuk/surat');
      setUploadedLampiranUrl(secureUrl);
      if (!keteranganLampiran.trim()) {
        setKeteranganLampiran(
          selectedTemplate?.syarat_lampiran_wajib
            ? `${selectedTemplate.syarat_lampiran_wajib} (${selected.name})`
            : selected.name
        );
      }
      setUploadProgress('Lampiran berhasil diunggah & siap dikirim.');
    } catch (err) {
      setFeedback(
        err instanceof Error ? err.message : 'Gagal mengunggah lampiran surat.'
      );
      setUploadProgress(null);
    } finally {
      setIsUploadingFile(false);
    }
  };

  const handleClearAttachment = () => {
    setFileLampiran(null);
    setUploadedLampiranUrl('');
    setUploadProgress(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleRequestSurat = async (e: FormEvent) => {
    e.preventDefault();
    if (!keperluan.trim() || isUploadingFile) return;
    setIsSubmitting(true);
    setFeedback(null);

    try {
      let lampiranUrl = uploadedLampiranUrl;
      if (!lampiranUrl && fileLampiran) {
        const isPdf =
          fileLampiran.type === 'application/pdf' ||
          fileLampiran.name.toLowerCase().endsWith('.pdf');
        setUploadProgress(
          isPdf
            ? 'Mengunggah dokumen PDF...'
            : 'Mengompresi & mengunggah gambar lampiran...'
        );
        lampiranUrl = await uploadToCloudinary(fileLampiran, 'guyubyuk/surat');
      }

      const payload: Record<string, unknown> = {
        pemohon_uid: userUid,
        pemohon_nama: currentWarga?.nama || (isPengurus ? 'Pengurus' : 'Warga'),
        no_rumah: currentWarga?.no_rumah || '-',
        jenis_surat: jenisSurat.slice(0, 160),
        keperluan: keperluan.trim().slice(0, 500),
        status: 'menunggu',
        created_at: serverTimestamp(),
      };

      if (selectedTemplate) {
        payload.template_id = selectedTemplate.id;
      }
      if (isStandardVarActive('{NIK}') && nikInput.trim()) {
        payload.nik = nikInput.trim().slice(0, 32);
      }
      if (isStandardVarActive('{NO_KK}') && noKkInput.trim()) {
        payload.no_kk = noKkInput.trim().slice(0, 32);
      }
      if (isStandardVarActive('{TTL}') && ttlInput.trim()) {
        payload.ttl = ttlInput.trim().slice(0, 120);
      }
      if (isStandardVarActive('{JENIS_KELAMIN}') && jenisKelaminInput.trim()) {
        payload.jenis_kelamin = jenisKelaminInput.trim().slice(0, 32);
      }
      if (isStandardVarActive('{STATUS_PERKAWINAN}') && statusPerkawinanInput.trim()) {
        payload.status_perkawinan = statusPerkawinanInput.trim().slice(0, 40);
      }
      if (isStandardVarActive('{KEWARGANEGARAAN}') && kewarganegaraanInput.trim()) {
        payload.kewarganegaraan = kewarganegaraanInput.trim().slice(0, 64);
      }
      if (isStandardVarActive('{AGAMA}') && agamaInput.trim()) {
        payload.agama = agamaInput.trim().slice(0, 64);
      }
      if (isStandardVarActive('{PEKERJAAN}') && pekerjaanInput.trim()) {
        payload.pekerjaan = pekerjaanInput.trim().slice(0, 120);
      }

      const sanitizedCustomMap: Record<string, string> = {};
      for (const cv of customSuratVars.slice(0, 30)) {
        const key = toCustomSuratKey(cv.token || cv.label);
        if (!key) continue;
        const val = (customVarValues[key] || '').trim().slice(0, 300);
        if (val) {
          sanitizedCustomMap[key] = val;
        }
      }
      if (Object.keys(sanitizedCustomMap).length > 0) {
        payload.variabel_custom = sanitizedCustomMap;
      }

      if (lampiranUrl) {
        payload.lampiran_url = lampiranUrl;
      }
      if (keteranganLampiran.trim()) {
        payload.keterangan_lampiran = keteranganLampiran.trim().slice(0, 200);
      } else if (fileLampiran) {
        payload.keterangan_lampiran = fileLampiran.name.slice(0, 200);
      }

      await addDoc(collection(db, 'perumahan', perumahan.id, 'pengajuan_surat'), payload);

      void sendHomyxPush({
        perumahanId: perumahan.id,
        target: 'pengurus',
        title: 'Pengajuan Surat Baru',
        body: `${currentWarga?.nama || 'Warga'}${
          currentWarga?.no_rumah ? ` (Rumah ${currentWarga.no_rumah})` : ''
        } mengajukan ${String(payload.jenis_surat || 'Surat Pengantar')}.`,
        tag: `homyx-surat-baru-${Date.now()}`,
        url: '/?tab=surat',
      });

      // Persist applicant biodata & custom values to users_pii so subsequent letters auto-fill
      if (userUid) {
        const piiPatch: Record<string, unknown> = {
          uid: userUid,
          updated_at: serverTimestamp(),
        };
        if (nikInput.trim()) piiPatch.nik = nikInput.trim().slice(0, 32);
        if (noKkInput.trim()) piiPatch.no_kk = noKkInput.trim().slice(0, 40);
        if (ttlInput.trim()) piiPatch.ttl = ttlInput.trim().slice(0, 120);
        if (jenisKelaminInput.trim()) piiPatch.jenis_kelamin = jenisKelaminInput.trim().slice(0, 32);
        if (statusPerkawinanInput.trim()) {
          piiPatch.status_perkawinan = statusPerkawinanInput.trim().slice(0, 40);
        }
        if (kewarganegaraanInput.trim()) {
          piiPatch.kewarganegaraan = kewarganegaraanInput.trim().slice(0, 64);
        }
        if (agamaInput.trim()) piiPatch.agama = agamaInput.trim().slice(0, 64);
        if (pekerjaanInput.trim()) piiPatch.pekerjaan = pekerjaanInput.trim().slice(0, 120);
        if (Object.keys(sanitizedCustomMap).length > 0) {
          piiPatch.variabel_custom = {
            ...(currentPii?.variabel_custom || {}),
            ...sanitizedCustomMap,
          };
        }
        await setDoc(doc(db, 'perumahan', perumahan.id, 'users_pii', userUid), piiPatch, {
          merge: true,
        }).catch(() => undefined);
      }

      setKeperluan('');
      setKeteranganLampiran('');
      handleClearAttachment();
      setFeedback(
        'Pengajuan surat dan lampiran dokumen berhasil dikirim. Menunggu persetujuan Ketua RT / Sekretaris.'
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `perumahan/${perumahan.id}/pengajuan_surat`);
    } finally {
      setIsSubmitting(false);
      setUploadProgress(null);
    }
  };

  const handlePengurusUploadLampiranOnModal = async (
    surat: PengajuanSurat,
    file: File
  ) => {
    if (!isPimpinan) return;
    const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    const isAllowedImage = ALLOWED_SURAT_MIMES.includes(file.type);
    if (!isPdf && !isAllowedImage) {
      setFeedback('Format file harus berupa Gambar (JPEG, PNG, WEBP) atau Dokumen PDF.');
      return;
    }

    setIsUploadingModalDoc(true);
    setFeedback(null);
    try {
      const secureUrl = await uploadToCloudinary(file, 'guyubyuk/surat');
      if (surat.status === 'menunggu') {
        await updateDoc(doc(db, 'perumahan', perumahan.id, 'pengajuan_surat', surat.id), {
          lampiran_url: secureUrl,
          keterangan_lampiran: file.name.slice(0, 200),
          status: 'menunggu',
        });
      }
      setSelectedLampiran((prev) =>
        prev && prev.id === surat.id
          ? { ...prev, lampiran_url: secureUrl, keterangan_lampiran: file.name }
          : prev
      );
      setFeedback('Lampiran surat berhasil diunggah & diperbarui.');
    } catch (err) {
      setFeedback(
        err instanceof Error ? err.message : 'Gagal mengunggah lampiran surat.'
      );
    } finally {
      setIsUploadingModalDoc(false);
    }
  };

  const findMatchingTemplate = (surat: PengajuanSurat): TemplateSurat | null => {
    if (surat.template_id) {
      const byId = templates.find((t) => t.id === surat.template_id);
      if (byId) return byId;
    }
    return (
      templates.find(
        (t) => t.nama_jenis_surat.toLowerCase() === surat.jenis_surat.toLowerCase()
      ) || null
    );
  };

  const handleDecision = async (surat: PengajuanSurat, decision: 'disetujui' | 'ditolak') => {
    setFeedback(null);
    try {
      const matchedTpl = findMatchingTemplate(surat);
      const no = await approveSuratWithNumber(
        perumahan.id,
        surat,
        decision,
        currentWarga?.nama || 'Ketua RT',
        '',
        auditActor,
        matchedTpl?.format_nomor_khusus
      );
      setFeedback(
        decision === 'disetujui'
          ? `Surat disetujui dengan nomor resmi: ${no}`
          : 'Pengajuan surat ditolak.'
      );
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Gagal memproses surat.');
    }
  };

  const visibleSurat = isPimpinan
    ? suratList
    : suratList.filter((s) => s.pemohon_uid === userUid);

  const isCurrentFilePdf =
    Boolean(
      fileLampiran &&
        (fileLampiran.type === 'application/pdf' ||
          fileLampiran.name.toLowerCase().endsWith('.pdf'))
    ) || isPdfDocumentUrl(uploadedLampiranUrl, keteranganLampiran);

  const activePreviewUrl = uploadedLampiranUrl || localPreviewUrl;

  // Compute merged template text for previewSurat
  const previewRenderedBody = useMemo(() => {
    if (!previewSurat) return null;
    const matchedTpl = findMatchingTemplate(previewSurat);
    if (!matchedTpl) return null;

    const applicantPii =
      piiMap[previewSurat.pemohon_uid] ||
      (previewSurat.pemohon_uid === userUid ? currentPii : undefined);
    const applicantDir = wargaList.find((w) => w.uid === previewSurat.pemohon_uid);

    const resolvedNik = previewSurat.nik || applicantPii?.nik || '-';
    const resolvedNoKk =
      previewSurat.no_kk || applicantPii?.no_kk || applicantDir?.no_kk || '-';
    const resolvedBlok = previewSurat.no_rumah || applicantDir?.no_rumah || '-';
    const resolvedTtl = previewSurat.ttl || applicantPii?.ttl || '-';
    const resolvedGender = previewSurat.jenis_kelamin || applicantPii?.jenis_kelamin || '-';
    const resolvedMarital =
      previewSurat.status_perkawinan || applicantPii?.status_perkawinan || '-';
    const resolvedCitizen =
      previewSurat.kewarganegaraan || applicantPii?.kewarganegaraan || 'WNI';
    const resolvedAgama = previewSurat.agama || applicantPii?.agama || '-';
    const resolvedPekerjaan = previewSurat.pekerjaan || applicantPii?.pekerjaan || '-';
    const resolvedTanggal = formatDateId(previewSurat.approved_at || new Date());
    const mergedCustomValues = {
      ...(applicantPii?.variabel_custom || {}),
      ...(previewSurat.variabel_custom || {}),
    };

    return mergeTemplateRedaksi(matchedTpl.redaksi_isi_surat, {
      nama_warga: previewSurat.pemohon_nama,
      nik: resolvedNik,
      no_kk: resolvedNoKk,
      blok_rumah: resolvedBlok,
      ttl: resolvedTtl,
      jenis_kelamin: resolvedGender,
      status_perkawinan: resolvedMarital,
      kewarganegaraan: resolvedCitizen,
      agama: resolvedAgama,
      pekerjaan: resolvedPekerjaan,
      keperluan: previewSurat.keperluan,
      tanggal_surat: resolvedTanggal,
      custom_values: mergedCustomValues,
      custom_definitions: customSuratVars,
    });
  }, [previewSurat, templates, piiMap, currentPii, userUid, wargaList, customSuratVars]);

  return (
    <div className="space-y-6">
      <div className="no-print">
        <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">Surat-Menyurat & Cetak PDF A4</h2>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
          Terintegrasi langsung dengan <strong>Template surat perumahan</strong> ({activeTemplates.length} template baku aktif), penomoran otomatis, dan lampiran dokumen digital.
        </p>
      </div>

      {feedback && (
        <div className="p-3 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 rounded-lg text-sm text-emerald-900 dark:text-emerald-200 no-print">
          {feedback}
        </div>
      )}

      {/* Request / Create Letter Form (Pengurus & Warga) */}
      <form
        onSubmit={handleRequestSurat}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 space-y-4 no-print"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            {isPengurus ? 'Buat / Ajukan Surat & Dokumen Lingkungan' : 'Ajukan Surat Pengantar Baru'}
          </h3>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Pemohon: {currentWarga?.nama || (isPengurus ? 'Pengurus' : 'Warga')} (Rumah{' '}
            {currentWarga?.no_rumah || '-'})
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div className="min-w-0">
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Jenis Surat (Sinkron Template Aktif)
            </label>
            <select
              value={jenisSurat}
              onChange={(e) => setJenisSurat(e.target.value)}
              className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            >
              {jenisOptions.map((j) => (
                <option key={j} value={j}>
                  {j}
                </option>
              ))}
            </select>
            {selectedTemplate && (
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 rounded text-[11px] font-medium">
                  <FileCheck2 className="w-3 h-3 text-emerald-700 dark:text-emerald-400" />
                  <span>Template Baku Perumahan Aktif</span>
                </span>
                {selectedTemplate.syarat_lampiran_wajib && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-amber-50 dark:bg-amber-950/60 text-amber-900 dark:text-amber-300 border border-amber-200 dark:border-amber-800 rounded text-[11px] font-medium">
                    <Paperclip className="w-3 h-3 text-amber-700 dark:text-amber-400" />
                    <span>Syarat Wajib: {selectedTemplate.syarat_lampiran_wajib}</span>
                  </span>
                )}
              </div>
            )}
          </div>

          <div className="md:col-span-2 min-w-0">
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Keperluan Surat ({'{KEPERLUAN}'}) *
            </label>
            <input
              type="text"
              required
              maxLength={500}
              value={keperluan}
              onChange={(e) => setKeperluan(e.target.value)}
              placeholder="Contoh: Pembuatan KTP Baru di Kantor Kelurahan / Pengurusan Bank"
              className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500"
            />
          </div>
        </div>

        {/* Biodata Warga Fields for Automatic Variable Merging */}
        {(hasAnyActiveBiodataField || customSuratVars.length > 0) && (
        <div className="p-3.5 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-1">
            <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
              Biodata Pemohon untuk Pengisian Variabel Template Surat Otomatis
            </p>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              Menampilkan variabel aktif sesuai pengaturan lingkungan
              {customSuratVars.length > 0
                ? ` (+ ${customSuratVars.length} variabel custom)`
                : ''}
            </span>
          </div>
          {hasAnyActiveBiodataField && (
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-2.5">
            {orderedStandardVars.map((sv) => {
              const token = sv.token.toUpperCase();
              if (!isStandardVarActive(token)) return null;
              switch (token) {
                case '{NIK}':
                  return (
                    <div key={token}>
                      <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-0.5">
                        NIK ({'{NIK}'})
                      </label>
                      <input
                        type="text"
                        maxLength={32}
                        value={nikInput}
                        onChange={(e) => {
                          touchedBiodataRef.current.add('nik');
                          setNikInput(e.target.value);
                        }}
                        placeholder="16 Digit NIK"
                        className="w-full min-h-[44px] sm:min-h-[38px] px-2.5 py-2 sm:py-1.5 text-xs font-mono border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500"
                      />
                    </div>
                  );
                case '{NO_KK}':
                  return (
                    <div key={token}>
                      <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-0.5">
                        No. KK ({'{NO_KK}'})
                      </label>
                      <input
                        type="text"
                        maxLength={32}
                        value={noKkInput}
                        onChange={(e) => {
                          touchedBiodataRef.current.add('no_kk');
                          setNoKkInput(e.target.value);
                        }}
                        placeholder="16 Digit No. KK"
                        className="w-full min-h-[44px] sm:min-h-[38px] px-2.5 py-2 sm:py-1.5 text-xs font-mono border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500"
                      />
                    </div>
                  );
                case '{TTL}':
                  return (
                    <div key={token}>
                      <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-0.5">
                        Tempat, Tgl Lahir ({'{TTL}'})
                      </label>
                      <input
                        type="text"
                        maxLength={120}
                        value={ttlInput}
                        onChange={(e) => {
                          touchedBiodataRef.current.add('ttl');
                          setTtlInput(e.target.value);
                        }}
                        placeholder="Jakarta, 17 Agustus 1985"
                        className="w-full min-h-[44px] sm:min-h-[38px] px-2.5 py-2 sm:py-1.5 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500"
                      />
                    </div>
                  );
                case '{JENIS_KELAMIN}':
                  return (
                    <div key={token}>
                      <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-0.5">
                        Jenis Kelamin ({'{JENIS_KELAMIN}'})
                      </label>
                      <select
                        value={jenisKelaminInput}
                        onChange={(e) => {
                          touchedBiodataRef.current.add('jenis_kelamin');
                          setJenisKelaminInput(e.target.value);
                        }}
                        className="w-full min-h-[44px] sm:min-h-[38px] px-2.5 py-2 sm:py-1.5 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                      >
                        <option value="">-- Pilih Jenis Kelamin --</option>
                        <option value="Laki-laki">Laki-laki</option>
                        <option value="Perempuan">Perempuan</option>
                      </select>
                    </div>
                  );
                case '{STATUS_PERKAWINAN}':
                  return (
                    <div key={token}>
                      <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-0.5">
                        Status Perkawinan ({'{STATUS_PERKAWINAN}'})
                      </label>
                      <select
                        value={statusPerkawinanInput}
                        onChange={(e) => {
                          touchedBiodataRef.current.add('status_perkawinan');
                          setStatusPerkawinanInput(e.target.value);
                        }}
                        className="w-full min-h-[44px] sm:min-h-[38px] px-2.5 py-2 sm:py-1.5 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                      >
                        <option value="">-- Pilih Status --</option>
                        <option value="Belum Kawin">Belum Kawin</option>
                        <option value="Kawin">Kawin</option>
                        <option value="Cerai">Cerai</option>
                      </select>
                    </div>
                  );
                case '{KEWARGANEGARAAN}':
                  return (
                    <div key={token}>
                      <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-0.5">
                        Kewarganegaraan ({'{KEWARGANEGARAAN}'})
                      </label>
                      <input
                        type="text"
                        maxLength={64}
                        value={kewarganegaraanInput}
                        onChange={(e) => {
                          touchedBiodataRef.current.add('kewarganegaraan');
                          setKewarganegaraanInput(e.target.value);
                        }}
                        placeholder="WNI"
                        className="w-full min-h-[44px] sm:min-h-[38px] px-2.5 py-2 sm:py-1.5 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500"
                      />
                    </div>
                  );
                case '{AGAMA}':
                  return (
                    <div key={token}>
                      <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-0.5">
                        Agama ({'{AGAMA}'})
                      </label>
                      <input
                        type="text"
                        maxLength={64}
                        value={agamaInput}
                        onChange={(e) => {
                          touchedBiodataRef.current.add('agama');
                          setAgamaInput(e.target.value);
                        }}
                        placeholder="Islam / Kristen / ..."
                        className="w-full min-h-[44px] sm:min-h-[38px] px-2.5 py-2 sm:py-1.5 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500"
                      />
                    </div>
                  );
                case '{PEKERJAAN}':
                  return (
                    <div key={token}>
                      <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-0.5">
                        Pekerjaan ({'{PEKERJAAN}'})
                      </label>
                      <input
                        type="text"
                        maxLength={120}
                        value={pekerjaanInput}
                        onChange={(e) => {
                          touchedBiodataRef.current.add('pekerjaan');
                          setPekerjaanInput(e.target.value);
                        }}
                        placeholder="Karyawan Swasta / Wiraswasta"
                        className="w-full min-h-[44px] sm:min-h-[38px] px-2.5 py-2 sm:py-1.5 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500"
                      />
                    </div>
                  );
                default:
                  return null;
              }
            })}
          </div>
          )}

          {customSuratVars.length > 0 && (
            <div className={hasAnyActiveBiodataField ? 'pt-2.5 border-t border-slate-200/80 dark:border-slate-700 space-y-2' : 'space-y-2'}>
              <p className="text-[11px] font-semibold text-sky-900 dark:text-sky-300">
                Variabel Custom Lingkungan ({perumahan.nama_perumahan})
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-2.5">
                {customSuratVars.map((cv) => {
                  const key = toCustomSuratKey(cv.token || cv.label);
                  if (!key) return null;
                  return (
                    <div key={cv.id}>
                      <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-0.5 truncate">
                        {cv.label}{' '}
                        <span className="font-mono text-sky-800 dark:text-sky-400">({cv.token})</span>
                      </label>
                      <input
                        type="text"
                        maxLength={300}
                        value={customVarValues[key] || ''}
                        onChange={(e) => {
                          touchedBiodataRef.current.add(`custom_${key}`);
                          setCustomVarValues((prev) => ({
                            ...prev,
                            [key]: e.target.value,
                          }));
                        }}
                        placeholder={`Isi ${cv.label}...`}
                        className="w-full min-h-[44px] sm:min-h-[38px] px-2.5 py-2 sm:py-1.5 text-xs border border-sky-200 dark:border-sky-800 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500"
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
        )}

        {/* Supporting Document Upload via Cloudinary (guyubyuk/surat) */}
        <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
            <label className="text-xs font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
              <Paperclip className="w-3.5 h-3.5 text-slate-600 dark:text-slate-400" />
              <span>
                Lampiran Surat / Dokumen Lingkungan{' '}
                {selectedTemplate?.syarat_lampiran_wajib
                  ? `(Wajib: ${selectedTemplate.syarat_lampiran_wajib})`
                  : '(Foto KTP/KK atau Dokumen PDF)'}
              </span>
            </label>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              Format: JPEG, PNG, WEBP (kompres otomatis) atau PDF
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 items-center">
            <div>
              {!fileLampiran && !uploadedLampiranUrl ? (
                <div>
                  <input
                    ref={fileInputRef}
                    type="file"
                    id="lampiran-surat-input"
                    accept="image/jpeg, image/png, image/webp, application/pdf"
                    onChange={(e) => void handleFileChange(e)}
                    className="sr-only"
                  />
                  <label
                    htmlFor="lampiran-surat-input"
                    className="min-h-[44px] flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-slate-800/70 border border-dashed border-slate-300 dark:border-slate-600 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer transition-colors text-center"
                  >
                    <Upload className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
                    <span>Pilih Foto (JPEG/PNG/WEBP) atau Dokumen PDF</span>
                  </label>
                </div>
              ) : (
                <div className="flex items-center justify-between p-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-xs">
                  <div className="flex items-center gap-2 truncate pr-2 min-w-0">
                    <Paperclip className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span className="font-medium text-slate-800 dark:text-slate-100 truncate">
                      {fileLampiran?.name || keteranganLampiran || 'Lampiran Surat'}
                    </span>
                    {fileLampiran && (
                      <span className="text-[10px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        ({Math.round(fileLampiran.size / 1024)} KB)
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={handleClearAttachment}
                    disabled={isUploadingFile}
                    className="min-w-[44px] min-h-[44px] sm:min-w-[36px] sm:min-h-[36px] inline-flex items-center justify-center p-1 text-slate-400 hover:text-red-600 dark:hover:text-red-400 rounded transition-colors cursor-pointer shrink-0"
                    title="Hapus file"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>

            <div>
              <input
                type="text"
                maxLength={200}
                value={keteranganLampiran}
                onChange={(e) => setKeteranganLampiran(e.target.value)}
                placeholder={
                  selectedTemplate?.syarat_lampiran_wajib
                    ? `Lampiran: ${selectedTemplate.syarat_lampiran_wajib}`
                    : 'Keterangan lampiran (misal: Foto KTP Asli / Surat Pengantar PDF)'
                }
                className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500"
              />
            </div>
          </div>

          {isUploadingFile && (
            <div className="p-2.5 bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 rounded-lg text-xs text-blue-800 dark:text-blue-200 flex items-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin text-blue-600 dark:text-blue-400 shrink-0" />
              <span>{uploadProgress || 'Mengunggah lampiran...'}</span>
            </div>
          )}

          {/* Pratinjau Gambar atau Tombol Lihat / Unduh Surat PDF */}
          {activePreviewUrl && !isUploadingFile && (
            <div className="p-3 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  {isCurrentFilePdf ? 'Lampiran Dokumen PDF Siap Dikirim' : 'Pratinjau Gambar Lampiran'}
                </span>
                {uploadedLampiranUrl && (
                  <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                    ✓ Lampiran tersimpan
                  </span>
                )}
              </div>

              {isCurrentFilePdf ? (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-1">
                  <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 min-w-0">
                    <FileText className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0" />
                    <span className="truncate min-w-0">
                      {fileLampiran?.name || keteranganLampiran || 'Dokumen Surat.pdf'}
                    </span>
                  </div>
                  {localPreviewUrl ? (
                    <a
                      href={localPreviewUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-3 py-2 min-h-[44px] sm:min-h-[38px] text-xs font-semibold text-white bg-slate-900 dark:bg-emerald-600 hover:bg-slate-800 dark:hover:bg-emerald-700 rounded-lg shrink-0"
                    >
                      <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                      <span>Lihat / Unduh Surat PDF</span>
                    </a>
                  ) : (
                    <button
                      type="button"
                      disabled={openingDocId === 'form_preview'}
                      onClick={() => void handleOpenSecureLampiran(activePreviewUrl, 'form_preview')}
                      className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-3 py-2 min-h-[44px] sm:min-h-[38px] text-xs font-semibold text-white bg-slate-900 dark:bg-emerald-600 hover:bg-slate-800 dark:hover:bg-emerald-700 rounded-lg shrink-0 cursor-pointer disabled:opacity-60"
                    >
                      {openingDocId === 'form_preview' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                      ) : (
                        <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                      )}
                      <span>Lihat / Unduh Surat PDF</span>
                    </button>
                  )}
                </div>
              ) : localPreviewUrl ? (
                <img
                  src={localPreviewUrl}
                  alt="Pratinjau Lampiran Surat"
                  referrerPolicy="no-referrer"
                  className="max-h-48 max-w-full rounded-lg border border-slate-200 dark:border-slate-700 object-contain bg-white p-1"
                />
              ) : (
                <SignedSuratImage
                  src={activePreviewUrl}
                  alt="Pratinjau Lampiran Surat"
                  className="max-h-48 max-w-full rounded-lg border border-slate-200 dark:border-slate-700 object-contain bg-white p-1"
                />
              )}
            </div>
          )}
        </div>

        <div className="flex justify-end pt-2">
          <button
            type="submit"
            disabled={isSubmitting || isUploadingFile || !keperluan.trim()}
            className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-slate-900 dark:bg-emerald-600 rounded-lg hover:bg-slate-800 dark:hover:bg-emerald-700 disabled:opacity-50 cursor-pointer transition-colors"
          >
            {isSubmitting || isUploadingFile ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <FileText className="w-4 h-4" />
            )}
            <span>{isSubmitting ? 'Mengirim...' : 'Ajukan Surat'}</span>
          </button>
        </div>
      </form>

      {/* Letters List */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-200 dark:divide-slate-800 no-print">
        {visibleSurat.length === 0 ? (
          <p className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">Belum ada pengajuan surat.</p>
        ) : (
          visibleSurat.map((s) => {
            const isPdfAttachment = isPdfDocumentUrl(s.lampiran_url, s.keterangan_lampiran);
            const matchedTpl = findMatchingTemplate(s);
            return (
              <div
                key={s.id}
                className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="space-y-2 min-w-0">
                  <div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-1.5">
                      <span className="font-medium text-slate-800 dark:text-slate-200">{s.pemohon_nama}</span>
                      <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                        ·
                      </span>
                      <span>Rumah {s.no_rumah || '-'}</span>
                      <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                        ·
                      </span>
                      <span
                        className={`font-semibold ${
                          s.status === 'disetujui'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : s.status === 'ditolak'
                            ? 'text-red-700 dark:text-red-400'
                            : 'text-amber-700 dark:text-amber-400'
                        }`}
                      >
                        {s.status === 'disetujui'
                          ? `Disetujui (${s.nomor_surat})`
                          : s.status === 'ditolak'
                          ? 'Ditolak'
                          : 'Menunggu Persetujuan'}
                      </span>
                      {matchedTpl && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 rounded text-[10px] font-semibold">
                          Template Baku
                        </span>
                      )}
                    </p>
                    <h4 className="text-base font-semibold text-slate-900 dark:text-slate-100 mt-0.5 break-words">
                      {s.jenis_surat}
                    </h4>
                    <p className="text-sm text-slate-600 dark:text-slate-300 mt-0.5 break-words">Keperluan: {s.keperluan}</p>
                  </div>

                  {/* Pratinjau Gambar jika foto, atau tombol 'Lihat / Unduh Surat PDF' jika PDF */}
                  {s.lampiran_url && (
                    <div className="pt-1 flex flex-wrap items-center gap-3">
                      {isPdfAttachment ? (
                        <button
                          type="button"
                          disabled={openingDocId === s.id}
                          onClick={() => void handleOpenSecureLampiran(s.lampiran_url!, s.id)}
                          className="min-h-[44px] sm:min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 dark:hover:bg-slate-600 rounded-lg transition-colors cursor-pointer disabled:opacity-60"
                        >
                          {openingDocId === s.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <FileText className="w-3.5 h-3.5" />
                          )}
                          <span>Lihat / Unduh Surat PDF</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setSelectedLampiran(s)}
                          className="group relative inline-block cursor-pointer"
                          title="Klik untuk memperbesar lampiran foto"
                        >
                          <SignedSuratImage
                            src={s.lampiran_url}
                            alt={s.keterangan_lampiran || 'Lampiran Surat'}
                            className="h-20 w-28 object-cover rounded-lg border border-slate-200 dark:border-slate-700 bg-white group-hover:opacity-90"
                          />
                        </button>
                      )}
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 rounded-md max-w-full break-words">
                        <Paperclip className="w-3 h-3 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        <span>{s.keterangan_lampiran || 'Dokumen Pendukung Terlampir'}</span>
                      </span>
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0 w-full sm:w-auto">
                  {s.lampiran_url && (
                    <button
                      type="button"
                      onClick={() => setSelectedLampiran(s)}
                      className="min-h-[44px] sm:min-h-[36px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 rounded-lg cursor-pointer transition-colors"
                    >
                      <Eye className="w-3.5 h-3.5 text-slate-600 dark:text-slate-300" />
                      <span>Detail Lampiran</span>
                    </button>
                  )}

                  {!s.lampiran_url && isPimpinan && s.status === 'menunggu' && (
                    <button
                      type="button"
                      onClick={() => setSelectedLampiran(s)}
                      className="min-h-[44px] sm:min-h-[36px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 rounded-lg cursor-pointer transition-colors"
                    >
                      <Upload className="w-3.5 h-3.5 text-slate-600 dark:text-slate-300" />
                      <span>Unggah Lampiran</span>
                    </button>
                  )}

                  {s.status === 'menunggu' && isPimpinan && (
                    <>
                      <button
                        type="button"
                        onClick={() => void handleDecision(s, 'disetujui')}
                        className="min-h-[44px] sm:min-h-[36px] inline-flex items-center justify-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 cursor-pointer transition-colors"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>Setujui & Beri Nomor</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDecision(s, 'ditolak')}
                        className="min-h-[44px] sm:min-h-[36px] inline-flex items-center justify-center gap-1 px-3 py-1.5 text-xs font-semibold text-red-700 dark:text-red-400 border border-red-200 dark:border-red-800 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/60 cursor-pointer transition-colors"
                      >
                        <X className="w-3.5 h-3.5" />
                        <span>Tolak</span>
                      </button>
                    </>
                  )}

                  {s.status === 'disetujui' && (
                    <button
                      type="button"
                      onClick={() => setPreviewSurat(s)}
                      className="w-full sm:w-auto min-h-[44px] sm:min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 dark:bg-emerald-600 rounded-lg hover:bg-slate-800 dark:hover:bg-emerald-700 cursor-pointer transition-colors"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      <span>Cetak PDF A4</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Supporting Document Verification & Upload Modal */}
      {selectedLampiran && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 dark:bg-black/75 overflow-y-auto p-3 sm:p-4 flex justify-center items-center">
          <div className="w-full max-w-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-xl overflow-hidden flex flex-col max-h-[92dvh] my-auto">
            <div className="p-4 sm:p-5 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-2 bg-slate-50 dark:bg-slate-800/70">
              <div className="min-w-0">
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <Paperclip className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span className="break-words">Lampiran Surat / Dokumen Lingkungan</span>
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 break-words">
                  Pemohon: {selectedLampiran.pemohon_nama} (Rumah {selectedLampiran.no_rumah || '-'}
                  ) · {selectedLampiran.jenis_surat}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedLampiran(null)}
                className="min-w-[44px] min-h-[44px] sm:min-w-[38px] sm:min-h-[38px] inline-flex items-center justify-center p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-lg cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 sm:p-5 overflow-y-auto space-y-4">
              <div className="p-3 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-lg text-xs space-y-1">
                <p className="break-words">
                  <strong className="text-slate-700 dark:text-slate-300">Keterangan Dokumen:</strong>{' '}
                  <span className="text-slate-900 dark:text-slate-100">
                    {selectedLampiran.keterangan_lampiran ||
                      'Foto KTP / KK / Dokumen Surat Lingkungan'}
                  </span>
                </p>
                <p className="break-words">
                  <strong className="text-slate-700 dark:text-slate-300">Keperluan:</strong>{' '}
                  <span className="text-slate-900 dark:text-slate-100">{selectedLampiran.keperluan}</span>
                </p>
              </div>

              {/* Pengurus upload/replace attachment option while status === 'menunggu' */}
              {isPimpinan && selectedLampiran.status === 'menunggu' && (
                <div className="p-3 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-slate-700 dark:text-slate-200">
                    Unggah / Perbarui Lampiran Surat (Pengurus):
                  </span>
                  <div className="flex items-center gap-2 min-w-0 w-full sm:w-auto">
                    {isUploadingModalDoc && (
                      <Loader2 className="w-4 h-4 animate-spin text-blue-600 dark:text-blue-400 shrink-0" />
                    )}
                    <input
                      type="file"
                      accept="image/jpeg, image/png, image/webp, application/pdf"
                      disabled={isUploadingModalDoc}
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void handlePengurusUploadLampiranOnModal(selectedLampiran, f);
                      }}
                      className="block w-full max-w-full text-xs text-slate-600 dark:text-slate-300"
                    />
                  </div>
                </div>
              )}

              {/* Viewer: Image Preview or 'Lihat / Unduh Surat PDF' */}
              <div className="border border-slate-200 dark:border-slate-700 rounded-lg p-3 bg-slate-100 dark:bg-slate-950 flex flex-col items-center justify-center min-h-[220px]">
                {!selectedLampiran.lampiran_url ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">Belum ada file lampiran pada surat ini.</p>
                ) : isSigningModalUrl ? (
                  <div className="flex flex-col items-center gap-2 text-xs text-slate-600 dark:text-slate-300 py-8">
                    <Loader2 className="w-6 h-6 animate-spin text-emerald-600 dark:text-emerald-400" />
                    <span>Menyiapkan tautan akses aman dokumen (berlaku 15 menit)...</span>
                  </div>
                ) : modalSignError ? (
                  <div className="text-center space-y-2 py-6 px-4">
                    <p className="text-xs text-red-700 dark:text-red-400 font-medium">{modalSignError}</p>
                    <button
                      type="button"
                      onClick={() => {
                        const raw = selectedLampiran.lampiran_url;
                        if (!raw) return;
                        setIsSigningModalUrl(true);
                        setModalSignError(null);
                        getSignedR2Url(raw)
                          .then((signed) => {
                            setModalSignedUrl(signed);
                            setIsSigningModalUrl(false);
                          })
                          .catch((err) => {
                            setModalSignError(
                              err instanceof Error ? err.message : 'Gagal memuat dokumen.'
                            );
                            setIsSigningModalUrl(false);
                          });
                      }}
                      className="px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 dark:bg-emerald-600 rounded-lg hover:bg-slate-800 dark:hover:bg-emerald-700 cursor-pointer"
                    >
                      Coba Muat Ulang
                    </button>
                  </div>
                ) : isPdfDocumentUrl(
                  selectedLampiran.lampiran_url,
                  selectedLampiran.keterangan_lampiran
                ) ? (
                  <div className="w-full space-y-3 p-3 sm:p-4 text-center">
                    <FileText className="w-16 h-16 text-rose-600 dark:text-rose-400 mx-auto" />
                    <div>
                      <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">Dokumen PDF Terlampir</p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        Klik tombol di bawah untuk membuka atau mengunduh dokumen surat PDF.
                      </p>
                    </div>
                    {modalSignedUrl && (
                      <a
                        href={modalSignedUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] sm:min-h-[40px] text-xs font-semibold text-white bg-slate-900 dark:bg-emerald-600 rounded-lg hover:bg-slate-800 dark:hover:bg-emerald-700 transition-colors shadow-sm"
                      >
                        <ExternalLink className="w-4 h-4" />
                        <span>Lihat / Unduh Surat PDF</span>
                      </a>
                    )}
                  </div>
                ) : modalSignedUrl ? (
                  <div className="space-y-3 w-full text-center">
                    <img
                      src={getOptimizedCloudinaryUrl(modalSignedUrl)}
                      alt="Dokumen Pendukung Surat"
                      referrerPolicy="no-referrer"
                      className="max-h-[50vh] max-w-full mx-auto rounded-lg shadow-sm border border-slate-200 dark:border-slate-700 object-contain bg-white p-1"
                    />
                    <div>
                      <a
                        href={modalSignedUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-3 py-2 min-h-[44px] sm:min-h-[38px] text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>Buka Gambar Ukuran Penuh</span>
                      </a>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-slate-500 dark:text-slate-400">Tautan dokumen tidak tersedia.</p>
                )}
              </div>
            </div>

            <div className="p-4 sm:p-5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/70 flex flex-wrap items-center justify-between gap-2">
              <div className="w-full sm:w-auto">
                {selectedLampiran.status === 'menunggu' && isPimpinan && (
                  <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        void handleDecision(selectedLampiran, 'disetujui');
                        setSelectedLampiran(null);
                      }}
                      className="w-full sm:w-auto inline-flex items-center justify-center gap-1 px-3 py-2 min-h-[44px] sm:min-h-[38px] text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 cursor-pointer transition-colors"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>Verifikasi & Setujui</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        void handleDecision(selectedLampiran, 'ditolak');
                        setSelectedLampiran(null);
                      }}
                      className="w-full sm:w-auto inline-flex items-center justify-center gap-1 px-3 py-2 min-h-[44px] sm:min-h-[38px] text-xs font-semibold text-red-700 dark:text-red-400 border border-red-200 dark:border-red-800 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/60 cursor-pointer transition-colors"
                    >
                      <X className="w-3.5 h-3.5" />
                      <span>Tolak</span>
                    </button>
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => setSelectedLampiran(null)}
                className="w-full sm:w-auto px-4 py-2 min-h-[44px] sm:min-h-[38px] text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer transition-colors"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}

      {/* A4 Stamped Print Preview Modal (Combines Kop Surat & Stempel + Redaksi Template Baku + Biodata Warga) */}
      {previewSurat && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 dark:bg-black/75 overflow-y-auto p-3 sm:p-4 flex justify-center items-start">
          <div className="w-full max-w-3xl bg-white rounded-xl p-4 sm:p-10 space-y-6 print-only-sheet my-auto">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 pb-4 no-print">
              <div className="min-w-0">
                <h3 className="text-sm font-semibold text-slate-900">
                  Pratinjau Cetak Surat A4 (Kop Surat + Template Baku + Stempel)
                </h3>
                <p className="text-xs text-slate-500">
                  {previewRenderedBody
                    ? 'Menggunakan redaksi template surat baku perumahan & biodata warga.'
                    : 'Menggunakan format surat standar perumahan.'}
                </p>
              </div>
              <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2 shrink-0 w-full sm:w-auto">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2 min-h-[44px] sm:min-h-[40px] text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 cursor-pointer"
                >
                  <Printer className="w-4 h-4" />
                  <span>Cetak / Simpan PDF</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewSurat(null)}
                  className="w-full sm:w-auto px-3 py-2 min-h-[44px] sm:min-h-[40px] text-xs text-slate-700 hover:bg-slate-100 rounded-lg cursor-pointer"
                >
                  Tutup
                </button>
              </div>
            </div>

            {/* Official A4 Letter Layout */}
            <div className="text-slate-900 space-y-6 font-serif">
              {/* Kop Surat Perumahan */}
              <div className="text-center border-b-4 border-double border-slate-900 pb-4">
                <p className="text-sm font-bold tracking-wide">
                  {perumahan.pengaturan_surat?.kop_baris_1}
                </p>
                <p className="text-lg font-bold tracking-wide">
                  {perumahan.pengaturan_surat?.kop_baris_2}
                </p>
                <p className="text-xs text-slate-700">
                  {perumahan.pengaturan_surat?.kop_baris_3}
                </p>
              </div>

              {/* Judul & Nomor Surat */}
              <div className="text-center space-y-1">
                <h4 className="text-base font-bold underline uppercase">
                  {previewSurat.jenis_surat}
                </h4>
                <p className="text-sm font-mono">Nomor: {previewSurat.nomor_surat}</p>
              </div>

              {/* Isi Surat: Template Baku Perumahan (jika ada) atau Format Standar */}
              {previewRenderedBody ? (
                <div className="text-sm leading-relaxed whitespace-pre-line">
                  {previewRenderedBody}
                </div>
              ) : (
                <div className="text-sm leading-relaxed space-y-4">
                  <p>
                    Yang bertanda tangan di bawah ini{' '}
                    {perumahan.pengaturan_surat?.jabatan_penandatangan} {perumahan.nama_perumahan} (
                    {perumahan.rt_rw}), menerangkan dengan sebenarnya bahwa:
                  </p>
                  <div className="overflow-x-auto print:overflow-visible">
                    <table className="w-full text-xs sm:text-sm print:text-sm">
                      <tbody>
                        {orderedStandardVars.map((sv) => {
                          const token = sv.token.toUpperCase();
                          if (!isStandardVarActive(token)) return null;
                          const tdLabelClass = 'py-1 w-28 sm:w-44 print:w-44 align-top pr-2';
                          switch (token) {
                            case '{NAMA_WARGA}':
                              return (
                                <tr key={token}>
                                  <td className={tdLabelClass}>Nama Lengkap</td>
                                  <td className="py-1 break-words">
                                    : <strong>{previewSurat.pemohon_nama}</strong>
                                  </td>
                                </tr>
                              );
                            case '{NIK}':
                              return previewSurat.nik ? (
                                <tr key={token}>
                                  <td className={tdLabelClass}>NIK</td>
                                  <td className="py-1 break-all">
                                    : <span className="font-mono">{previewSurat.nik}</span>
                                  </td>
                                </tr>
                              ) : null;
                            case '{NO_KK}':
                              return previewSurat.no_kk ? (
                                <tr key={token}>
                                  <td className={tdLabelClass}>Nomor KK</td>
                                  <td className="py-1 break-all">
                                    : <span className="font-mono">{previewSurat.no_kk}</span>
                                  </td>
                                </tr>
                              ) : null;
                            case '{TTL}':
                              return previewSurat.ttl ? (
                                <tr key={token}>
                                  <td className={tdLabelClass}>Tempat, Tgl Lahir</td>
                                  <td className="py-1 break-words">: {previewSurat.ttl}</td>
                                </tr>
                              ) : null;
                            case '{JENIS_KELAMIN}':
                              return previewSurat.jenis_kelamin ? (
                                <tr key={token}>
                                  <td className={tdLabelClass}>Jenis Kelamin</td>
                                  <td className="py-1 break-words">: {previewSurat.jenis_kelamin}</td>
                                </tr>
                              ) : null;
                            case '{STATUS_PERKAWINAN}':
                              return previewSurat.status_perkawinan ? (
                                <tr key={token}>
                                  <td className={tdLabelClass}>Status Perkawinan</td>
                                  <td className="py-1 break-words">: {previewSurat.status_perkawinan}</td>
                                </tr>
                              ) : null;
                            case '{KEWARGANEGARAAN}':
                              return previewSurat.kewarganegaraan ? (
                                <tr key={token}>
                                  <td className={tdLabelClass}>Kewarganegaraan</td>
                                  <td className="py-1 break-words">: {previewSurat.kewarganegaraan}</td>
                                </tr>
                              ) : null;
                            case '{AGAMA}':
                              return previewSurat.agama ? (
                                <tr key={token}>
                                  <td className={tdLabelClass}>Agama</td>
                                  <td className="py-1 break-words">: {previewSurat.agama}</td>
                                </tr>
                              ) : null;
                            case '{PEKERJAAN}':
                              return previewSurat.pekerjaan ? (
                                <tr key={token}>
                                  <td className={tdLabelClass}>Pekerjaan</td>
                                  <td className="py-1 break-words">: {previewSurat.pekerjaan}</td>
                                </tr>
                              ) : null;
                            case '{BLOK_RUMAH}':
                              return (
                                <tr key={token}>
                                  <td className={tdLabelClass}>Alamat / No. Rumah</td>
                                  <td className="py-1 break-words">
                                    : Blok / No. {previewSurat.no_rumah || '-'}, {perumahan.nama_perumahan},{' '}
                                    {perumahan.rt_rw}
                                  </td>
                                </tr>
                              );
                            case '{KEPERLUAN}':
                              return (
                                <tr key={token}>
                                  <td className={tdLabelClass}>Keperluan</td>
                                  <td className="py-1 break-words">: {previewSurat.keperluan}</td>
                                </tr>
                              );
                            default:
                              return null;
                          }
                        })}
                        {customSuratVars.map((cv) => {
                          const key = toCustomSuratKey(cv.token || cv.label);
                          const val = key ? previewSurat.variabel_custom?.[key] : '';
                          if (!val) return null;
                          return (
                            <tr key={cv.id}>
                              <td className="py-1 w-28 sm:w-44 print:w-44 align-top pr-2">{cv.label}</td>
                              <td className="py-1 break-words">: {val}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  <p>
                    Demikian surat pengantar / keterangan ini dibuat dengan sebenarnya untuk dapat
                    dipergunakan sebagaimana mestinya.
                  </p>
                </div>
              )}

              {/* Stempel & Tanda Tangan Perumahan (2 Kolom RW + RT atau 1 Kolom RT) */}
              {perumahan.pengaturan_surat?.tampilkan_ttd_rw !== false ? (
                <div className="pt-8 grid grid-cols-2 gap-6 sm:gap-10 print:grid-cols-2 print:gap-10 items-start break-inside-avoid">
                  {/* Kolom Kiri: Mengetahui — Ketua RW */}
                  <div className="text-center flex flex-col items-center space-y-1.5">
                    <p className="text-sm">
                      {(perumahan.pengaturan_surat?.label_mengetahui_rw || '').trim() ||
                        'Mengetahui,'}
                    </p>
                    <p className="text-sm font-semibold">
                      {(perumahan.pengaturan_surat?.jabatan_penandatangan_rw || '').trim() ||
                        'Ketua RW'}
                    </p>
                    <div className="h-20 w-full flex items-center justify-center">
                      {perumahan.pengaturan_surat?.stempel_ttd_rw_url ? (
                        <img
                          src={perumahan.pengaturan_surat.stempel_ttd_rw_url}
                          alt="Stempel & Tanda Tangan RW"
                          referrerPolicy="no-referrer"
                          className="max-h-20 object-contain"
                        />
                      ) : (
                        <span className="sr-only">Ruang tanda tangan dan stempel Ketua RW</span>
                      )}
                    </div>
                    {(perumahan.pengaturan_surat?.nama_penandatangan_rw || '').trim() ? (
                      <p className="text-sm font-bold underline">
                        {perumahan.pengaturan_surat?.nama_penandatangan_rw?.trim()}
                      </p>
                    ) : (
                      <p className="text-sm font-medium tracking-tight text-slate-800 whitespace-nowrap">
                        ( ........................................ )
                      </p>
                    )}
                  </div>

                  {/* Kolom Kanan: Ketua RT */}
                  <div className="text-center flex flex-col items-center space-y-1.5">
                    <p className="text-sm">
                      {perumahan.kota || 'Setempat'},{' '}
                      {formatDateId(previewSurat.approved_at || new Date())}
                    </p>
                    <p className="text-sm font-semibold">
                      {perumahan.pengaturan_surat?.jabatan_penandatangan}
                    </p>
                    <div className="h-20 w-full flex items-center justify-center">
                      {perumahan.pengaturan_surat?.stempel_ttd_url ? (
                        <img
                          src={perumahan.pengaturan_surat.stempel_ttd_url}
                          alt="Stempel & Tanda Tangan RT"
                          referrerPolicy="no-referrer"
                          className="max-h-20 object-contain"
                        />
                      ) : (
                        <div className="text-xs text-slate-400 italic">[Tanda Tangan & Stempel]</div>
                      )}
                    </div>
                    <p className="text-sm font-bold underline">
                      {perumahan.pengaturan_surat?.nama_penandatangan}
                    </p>
                  </div>
                </div>
              ) : (
                <div className="pt-8 flex justify-end break-inside-avoid">
                  <div className="text-center w-full sm:w-64 max-w-[260px] space-y-2">
                    <p className="text-sm">
                      {perumahan.kota || 'Setempat'},{' '}
                      {formatDateId(previewSurat.approved_at || new Date())}
                    </p>
                    <p className="text-sm font-semibold">
                      {perumahan.pengaturan_surat?.jabatan_penandatangan}
                    </p>
                    <div className="h-24 flex items-center justify-center">
                      {perumahan.pengaturan_surat?.stempel_ttd_url ? (
                        <img
                          src={perumahan.pengaturan_surat.stempel_ttd_url}
                          alt="Stempel & Tanda Tangan RT"
                          referrerPolicy="no-referrer"
                          className="max-h-24 object-contain"
                        />
                      ) : (
                        <div className="text-xs text-slate-400 italic">[Tanda Tangan & Stempel]</div>
                      )}
                    </div>
                    <p className="text-sm font-bold underline">
                      {perumahan.pengaturan_surat?.nama_penandatangan}
                    </p>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
