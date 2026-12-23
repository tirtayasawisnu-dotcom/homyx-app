import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  updateDoc,
} from 'firebase/firestore';
import {
  AlertTriangle,
  BellRing,
  Building2,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  FileText,
  Globe2,
  Mail,
  MessageCircle,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserCheck,
} from 'lucide-react';
import { db } from '../firebase';
import { normalizeWaPhone628 } from '../data/faqSeedData';
import { handleFirestoreError, OperationType } from '../lib/firestoreErrors';
import { recordAdminActivity } from '../services/auditService';
import {
  createPlatformAnnouncement,
  createTargetedBanner,
} from '../services/billingService';
import type {
  InvitedWarga,
  LogAktivitasAdmin,
  Perumahan,
  PlatformAnnouncement,
  TargetedBanner,
  WargaDirectoryUser,
  WargaPrivatePii,
} from '../types/guyub';
import { formatDateTimeId } from '../utils/imageCompressor';

import type { EscalatedIncidentPayload } from './TabSuperAdminSecurityAlerts';

interface TabSuperAdminPrivasiPdpProps {
  perumahanList: Perumahan[];
  dirUsersByPerumahan: Record<string, WargaDirectoryUser[]>;
  invitedList?: InvitedWarga[];
  announcements: PlatformAnnouncement[];
  targetedBanners: TargetedBanner[];
  adminLogs: LogAktivitasAdmin[];
  adminUid: string;
  adminEmail: string;
  adminName: string;
  escalatedIncident?: EscalatedIncidentPayload | null;
  onFeedback: (msg: string) => void;
}

type PdpTemplateMode = 'insiden' | 'kebijakan';

function getCurrentIdDateTimeLabel(): string {
  try {
    return new Intl.DateTimeFormat('id-ID', {
      day: '2-digit',
      month: 'long',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      timeZoneName: 'short',
    }).format(new Date());
  } catch {
    return new Date().toLocaleString('id-ID');
  }
}

export function TabSuperAdminPrivasiPdp({
  perumahanList,
  dirUsersByPerumahan,
  invitedList = [],
  announcements,
  targetedBanners,
  adminLogs,
  adminUid,
  adminEmail,
  adminName,
  escalatedIncident,
  onFeedback,
}: TabSuperAdminPrivasiPdpProps) {
  const [mode, setMode] = useState<PdpTemplateMode>('insiden');
  const [targetScope, setTargetScope] = useState<'user' | 'perumahan' | 'all'>('perumahan');
  const [targetPerumahanId, setTargetPerumahanId] = useState<string>('');
  const [targetUid, setTargetUid] = useState<string>('');
  const [escalatedTargetLabel, setEscalatedTargetLabel] = useState<string>('');
  const [piiMap, setPiiMap] = useState<Record<string, WargaPrivatePii>>({});
  const hasAutoInitRef = useRef(false);
  const waEditedByUserRef = useRef(false);

  // Incident fields
  const [waktuTerdeteksi, setWaktuTerdeteksi] = useState<string>(() =>
    getCurrentIdDateTimeLabel()
  );
  const [dataTerdampak, setDataTerdampak] = useState<string>(
    'Data kontak / profil akun warga pada lingkungan terkait'
  );
  const [ringkasanKejadian, setRingkasanKejadian] = useState<string>('');
  const [langkahMitigasi, setLangkahMitigasi] = useState<string>(
    'Akses mencurigakan telah diblokir, sesi login terkait telah direset, dan aturan keamanan Firestore telah diperiksa.'
  );

  // Policy update fields
  const [tanggalBerlaku, setTanggalBerlaku] = useState<string>('Desember 2026');
  const [ringkasanPerubahan, setRingkasanPerubahan] = useState<string>(
    'Penambahan hak koreksi data melalui Admin Pusat (UU PDP No. 27 Tahun 2022), penyelarasan batas waktu penanganan maksimal 3 x 24 jam, serta kejelasan infrastruktur cloud dan enkripsi.'
  );

  // Editable broadcast & drafts
  const [broadcastJudul, setBroadcastJudul] = useState<string>(
    '[Pemberitahuan Keamanan Data] Penanganan Insiden & Perlindungan Akun'
  );
  const [broadcastIsi, setBroadcastIsi] = useState<string>('');
  const [emailSubject, setEmailSubject] = useState<string>(
    '[RESMI UU PDP] Pemberitahuan Kegagalan Pelindungan Data Pribadi — Homyx'
  );
  const [emailBody, setEmailBody] = useState<string>('');
  const [waBody, setWaBody] = useState<string>('');

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (!targetPerumahanId && perumahanList.length > 0) {
      setTargetPerumahanId(perumahanList[0].id);
    }
  }, [perumahanList, targetPerumahanId]);

  useEffect(() => {
    if (!escalatedIncident) return;
    setMode('insiden');
    setTargetScope(escalatedIncident.scope);
    if (escalatedIncident.perumahanId && escalatedIncident.perumahanId !== 'ALL') {
      setTargetPerumahanId(escalatedIncident.perumahanId);
    } else if (perumahanList.length > 0) {
      setTargetPerumahanId(perumahanList[0].id);
    }
    setTargetUid(escalatedIncident.targetUid || '');
    setEscalatedTargetLabel(escalatedIncident.targetLabel || '');
    setWaktuTerdeteksi(getCurrentIdDateTimeLabel());
    setDataTerdampak(escalatedIncident.affectedData);
    setRingkasanKejadian(escalatedIncident.summary);
  }, [escalatedIncident, perumahanList]);

  useEffect(() => {
    if (targetScope === 'all' || !targetPerumahanId) {
      setPiiMap({});
      return;
    }
    const unsub = onSnapshot(
      collection(db, 'perumahan', targetPerumahanId, 'users_pii'),
      (snap) => {
        const nextMap: Record<string, WargaPrivatePii> = {};
        snap.docs.forEach((d) => {
          nextMap[d.id] = d.data() as WargaPrivatePii;
        });
        setPiiMap(nextMap);
      },
      (err) =>
        handleFirestoreError(err, OperationType.LIST, `perumahan/${targetPerumahanId}/users_pii`)
    );
    return () => unsub();
  }, [targetPerumahanId, targetScope]);

  const selectedPerumahan = useMemo(
    () => perumahanList.find((p) => p.id === targetPerumahanId) || null,
    [perumahanList, targetPerumahanId]
  );

  const resolvedPengurusRecipient = useMemo(() => {
    if (targetScope === 'all' || !targetPerumahanId) return null;

    const roleLabelMap: Record<string, string> = {
      ketua_rt: 'Ketua RT',
      pengurus: 'Pengurus Utama',
      sekretaris: 'Sekretaris',
      bendahara: 'Bendahara',
    };

    const dirUsers = (dirUsersByPerumahan[targetPerumahanId] || []).filter(
      (u) => !u.is_deleted && u.status_hunian !== 'alumni'
    );
    const tenantInvites = invitedList.filter(
      (inv) =>
        inv.perumahan_id === targetPerumahanId &&
        !inv.is_deleted &&
        inv.status_hunian !== 'alumni'
    );

    const resolveDirPhone = (u: WargaDirectoryUser): string => {
      const fromPii = normalizeWaPhone628(piiMap[u.uid]?.no_hp || '');
      if (fromPii.length >= 9) return fromPii;
      const matchedInv = tenantInvites.find(
        (inv) =>
          inv.activated_uid === u.uid ||
          (u.nama && inv.nama && inv.nama.trim().toLowerCase() === u.nama.trim().toLowerCase())
      );
      const fromInv = normalizeWaPhone628(matchedInv?.no_hp || '');
      return fromInv.length >= 9 ? fromInv : '';
    };

    const priorityRoles = ['ketua_rt', 'pengurus', 'sekretaris', 'bendahara'] as const;

    for (const r of priorityRoles) {
      for (const u of dirUsers.filter((x) => x.role === r)) {
        const digits = resolveDirPhone(u);
        if (digits) {
          return {
            nama: u.nama,
            roleLabel: roleLabelMap[r] || 'Pengurus',
            digits,
            source: 'Direktori & PII Pengurus',
          };
        }
      }
      for (const inv of tenantInvites.filter((x) => x.role === r)) {
        const digits = normalizeWaPhone628(inv.no_hp || '');
        if (digits.length >= 9) {
          return {
            nama: inv.nama,
            roleLabel: roleLabelMap[r] || 'Pengurus',
            digits,
            source: 'Daftar Undangan Pengurus',
          };
        }
      }
    }

    const fallbackLeaderName =
      dirUsers.find((u) => u.role === 'ketua_rt')?.nama ||
      tenantInvites.find((inv) => inv.role === 'ketua_rt')?.nama ||
      dirUsers.find((u) => ['pengurus', 'sekretaris', 'bendahara'].includes(u.role))?.nama ||
      'Pengurus Lingkungan';

    const kontakDigits = normalizeWaPhone628(selectedPerumahan?.kontak_pengurus || '');
    if (kontakDigits.length >= 9) {
      return {
        nama: fallbackLeaderName,
        roleLabel: 'Ketua RT / Pengurus Utama',
        digits: kontakDigits,
        source: 'Kontak Pengurus Perumahan',
      };
    }

    const importantPengurus = (selectedPerumahan?.nomor_penting || []).find(
      (n) => (n.kategori === 'Pengurus' || n.isWa) && normalizeWaPhone628(n.nomor || '').length >= 9
    );
    if (importantPengurus) {
      return {
        nama: importantPengurus.nama || fallbackLeaderName,
        roleLabel: 'Pengurus Lingkungan',
        digits: normalizeWaPhone628(importantPengurus.nomor || ''),
        source: 'Nomor Penting Perumahan',
      };
    }

    if (fallbackLeaderName !== 'Pengurus Lingkungan') {
      return {
        nama: fallbackLeaderName,
        roleLabel: 'Ketua RT / Pengurus Utama',
        digits: '',
        source: '',
      };
    }

    return null;
  }, [targetScope, targetPerumahanId, dirUsersByPerumahan, invitedList, piiMap, selectedPerumahan]);

  const availableUsersInPerumahan = useMemo(() => {
    if (!targetPerumahanId) {
      return Object.entries(dirUsersByPerumahan).flatMap(([pId, users]) =>
        users.filter((u) => !u.is_deleted).map((u) => ({ ...u, _pId: pId }))
      );
    }
    return (dirUsersByPerumahan[targetPerumahanId] || [])
      .filter((u) => !u.is_deleted)
      .map((u) => ({ ...u, _pId: targetPerumahanId }));
  }, [dirUsersByPerumahan, targetPerumahanId]);

  const selectedTargetUser = useMemo(() => {
    for (const users of Object.values(dirUsersByPerumahan)) {
      const found = users.find((u) => u.uid === targetUid);
      if (found) return found;
    }
    return null;
  }, [dirUsersByPerumahan, targetUid]);

  const targetUserDisplayLabel = useMemo(() => {
    if (selectedTargetUser) {
      return `${selectedTargetUser.nama}${selectedTargetUser.no_rumah ? ` (Rumah ${selectedTargetUser.no_rumah})` : ''}${selectedPerumahan ? ` · ${selectedPerumahan.nama_perumahan}` : ''}`;
    }
    if (escalatedTargetLabel) return escalatedTargetLabel;
    return targetUid ? `Akun UID ${targetUid}` : '1 Akun Warga/Pengurus Terpilih';
  }, [selectedTargetUser, selectedPerumahan, escalatedTargetLabel, targetUid]);

  const targetLabel = useMemo(() => {
    if (targetScope === 'user') {
      return `Khusus 1 Akun: ${targetUserDisplayLabel}`;
    }
    if (targetScope === 'perumahan') {
      return selectedPerumahan
        ? `Khusus Perumahan: ${selectedPerumahan.nama_perumahan} (${selectedPerumahan.rt_rw} · ${selectedPerumahan.id})`
        : 'Khusus 1 Perumahan Terkait';
    }
    return 'Seluruh Perumahan Terdaftar (Platform Homyx)';
  }, [targetScope, targetUserDisplayLabel, selectedPerumahan]);

  const handleApplyTemplate = useCallback((selectedMode: PdpTemplateMode = mode) => {
    setLocalError(null);
    const contactEmail = adminEmail || 'halo@homyx.id';

    if (selectedMode === 'insiden') {
      const incidentSummary =
        ringkasanKejadian.trim() ||
        'Terdeteksi indikasi akses tidak sah terhadap sebagian data pengguna yang segera berhasil diisolasi oleh tim teknis Homyx.';
      const scope =
        dataTerdampak.trim() || 'Data profil akun dan kontak terdaftar';
      const mitigation =
        langkahMitigasi.trim() ||
        'Pemblokiran akses mencurigakan, reset kredensial terkait, dan audit keamanan sistem.';
      const detectedAt = waktuTerdeteksi.trim() || getCurrentIdDateTimeLabel();

      setBroadcastJudul(
        targetScope === 'user'
          ? `[Pemberitahuan Keamanan Akun] Tindakan Perlindungan Data`
          : targetScope === 'perumahan' && selectedPerumahan
          ? `[Peringatan Keamanan Data] ${selectedPerumahan.nama_perumahan}`
          : '[Peringatan Keamanan Data] Pemberitahuan Resmi Perlindungan Data (UU PDP)'
      );
      setBroadcastIsi(
        `Pada ${detectedAt}, Homyx mendeteksi potensi insiden keamanan pada cakupan: ${scope}. Tim kami telah melakukan mitigasi: ${mitigation}. Demi keamanan, mohon segera perbarui PIN/Password akun dan hubungi Pengurus atau ${contactEmail} jika melihat aktivitas mencurigakan.`
      );

      setEmailSubject(
        `[RESMI UU PDP 3x24 Jam] Pemberitahuan Kegagalan Pelindungan Data — ${
          targetScope === 'user'
            ? targetUserDisplayLabel
            : targetScope === 'perumahan' && selectedPerumahan
            ? selectedPerumahan.nama_perumahan
            : 'Platform Homyx'
        }`
      );
      setEmailBody(
        [
          targetScope === 'user'
            ? `Kepada Yth. Pemilik Akun (${targetUserDisplayLabel})`
            : `Kepada Yth. Pengurus Lingkungan (Pengendali Data) & Warga Terdampak`,
          `Target Cakupan: ${targetLabel}`,
          ``,
          `Sesuai Pasal 46 Undang-Undang Nomor 27 Tahun 2022 tentang Pelindungan Data Pribadi (UU PDP) dan Kebijakan Privasi Homyx (batas maksimal 3 x 24 jam sejak terdeteksi), kami menyampaikan pemberitahuan tertulis terkait insiden keamanan data sebagai berikut:`,
          ``,
          `1. Waktu Terdeteksi:`,
          `   ${detectedAt}`,
          ``,
          `2. Data Pribadi yang Berpotensi Terungkap:`,
          `   ${scope}`,
          ``,
          `3. Kronologi Singkat & Penyebab:`,
          `   ${incidentSummary}`,
          ``,
          `4. Upaya Penanganan, Pemulihan & Mitigasi yang Dilakukan Homyx:`,
          `   ${mitigation}`,
          ``,
          `5. Imbauan Keamanan untuk Pengurus & Warga:`,
          `   - Segera perbarui PIN / Password akun Homyx jika menggunakan kombinasi lama.`,
          `   - Jangan membagikan kode OTP, tautan login, atau bukti transaksi kepada pihak tidak dikenal.`,
          `   - Pengurus Lingkungan dimohon meneruskan informasi ini kepada warga terdampak apabila diperlukan.`,
          ``,
          `Untuk pertanyaan, koreksi data, atau laporan lanjutan, silakan hubungi Admin Pusat Homyx melalui email resmi ${contactEmail}.`,
          ``,
          `Hormat kami,`,
          `Tim Keamanan & Privasi Data Homyx`,
        ].join('\n')
      );

      const waGreeting = resolvedPengurusRecipient?.nama
        ? `Yth. Bapak/Ibu ${resolvedPengurusRecipient.nama} (${resolvedPengurusRecipient.roleLabel}),`
        : 'Yth. Pengurus Lingkungan,';

      setWaBody(
        [
          `*PEMBERITAHUAN RESMI KEAMANAN DATA HOMYX (UU PDP)*`,
          waGreeting,
          `Lingkungan: ${targetLabel}`,
          `Waktu Terdeteksi: ${detectedAt}`,
          ``,
          `Kami informasikan adanya insiden keamanan terkait: *${scope}*.`,
          `Kronologi: ${incidentSummary}`,
          `Mitigasi saat ini: ${mitigation}`,
          ``,
          `Mohon Pengurus Lingkungan dan warga terdampak tetap waspada serta mengganti PIN akun bila diperlukan. Info & bantuan resmi: ${contactEmail}`,
        ].join('\n')
      );
    } else {
      const effectiveDate = tanggalBerlaku.trim() || 'Desember 2026';
      const changesSummary =
        ringkasanPerubahan.trim() ||
        'Pembaruan kejelasan tata kelola data pribadi sesuai UU PDP No. 27 Tahun 2022.';

      setBroadcastJudul(`Pembaruan Kebijakan Privasi Homyx (${effectiveDate})`);
      setBroadcastIsi(
        `Homyx telah memperbarui Kebijakan Privasi (berlaku ${effectiveDate}): ${changesSummary} Silakan tinjau selengkapnya di halaman Kebijakan Privasi (/privacy-policy) atau hubungi ${contactEmail}.`
      );

      setEmailSubject(
        `Pemberitahuan Pembaruan Kebijakan Privasi Homyx (${effectiveDate})`
      );
      setEmailBody(
        [
          `Kepada Yth. Pengurus Lingkungan & Seluruh Pengguna Homyx,`,
          ``,
          `Kami informasikan bahwa Homyx melakukan pembaruan pada Kebijakan Privasi yang mulai berlaku efektif pada ${effectiveDate}.`,
          ``,
          `Ringkasan Perubahan Utama:`,
          `${changesSummary}`,
          ``,
          `Dokumen lengkap dapat diakses kapan saja melalui tautan resmi:`,
          `- Kebijakan Privasi: https://warga.homyx.id/privacy-policy`,
          `- Penghapusan Akun & Data: https://warga.homyx.id/hapus-akun`,
          ``,
          `Jika terdapat pertanyaan atau permohonan koreksi/penghapusan data pribadi, silakan hubungi Admin Pusat Homyx melalui ${contactEmail}.`,
          ``,
          `Terima kasih,`,
          `Admin Pusat Homyx`,
        ].join('\n')
      );

      const waGreeting = resolvedPengurusRecipient?.nama
        ? `Yth. Bapak/Ibu ${resolvedPengurusRecipient.nama} (${resolvedPengurusRecipient.roleLabel}),`
        : 'Yth. Pengurus Lingkungan,';

      setWaBody(
        [
          `*INFO PEMBARUAN KEBIJAKAN PRIVASI HOMYX*`,
          waGreeting,
          `Berlaku efektif: ${effectiveDate}`,
          ``,
          `Ringkasan pembaruan: ${changesSummary}`,
          ``,
          `Detail lengkap: https://warga.homyx.id/privacy-policy`,
          `Kontak Admin Pusat: ${contactEmail}`,
        ].join('\n')
      );
    }
    waEditedByUserRef.current = false;
  }, [
    mode,
    adminEmail,
    ringkasanKejadian,
    dataTerdampak,
    langkahMitigasi,
    waktuTerdeteksi,
    targetScope,
    selectedPerumahan,
    targetUserDisplayLabel,
    targetLabel,
    resolvedPengurusRecipient,
    tanggalBerlaku,
    ringkasanPerubahan,
  ]);

  useEffect(() => {
    if (!hasAutoInitRef.current && perumahanList.length > 0 && targetPerumahanId) {
      hasAutoInitRef.current = true;
      handleApplyTemplate('insiden');
    }
  }, [perumahanList.length, targetPerumahanId, handleApplyTemplate]);

  useEffect(() => {
    if (hasAutoInitRef.current && !waEditedByUserRef.current) {
      handleApplyTemplate(mode);
    }
  }, [resolvedPengurusRecipient, targetPerumahanId, targetScope, mode, handleApplyTemplate]);

  useEffect(() => {
    if (escalatedIncident) {
      waEditedByUserRef.current = false;
      handleApplyTemplate('insiden');
    }
  }, [escalatedIncident, resolvedPengurusRecipient, handleApplyTemplate]);

  const handleSwitchMode = (nextMode: PdpTemplateMode) => {
    setMode(nextMode);
    handleApplyTemplate(nextMode);
  };

  const handleCopyText = async (key: string, text: string) => {
    if (!text.trim()) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 2200);
    } catch {
      setLocalError('Browser menolak akses salin otomatis. Silakan blok teks lalu salin manual.');
    }
  };

  const handlePublishAndLog = async (e: FormEvent, withInAppBroadcast: boolean) => {
    e.preventDefault();
    setLocalError(null);

    const cleanJudul = broadcastJudul.trim();
    const cleanIsi = broadcastIsi.trim();

    if (withInAppBroadcast && (!cleanJudul || !cleanIsi)) {
      setLocalError(
        'Judul dan isi notifikasi dalam aplikasi wajib diisi (atau klik "Isi Template Otomatis").'
      );
      return;
    }

    if (targetScope === 'perumahan' && !selectedPerumahan) {
      setLocalError('Pilih perumahan tujuan terlebih dahulu sebelum menerbitkan banner.');
      return;
    }

    if (targetScope === 'user' && !targetUid.trim()) {
      setLocalError('Pilih warga / akun tujuan (atau masukkan UID akun) agar banner hanya tampil ke pihak tersebut.');
      return;
    }

    setIsSubmitting(true);
    try {
      const scopedPerumahanId =
        targetScope === 'all'
          ? 'global_admin'
          : selectedPerumahan?.id || 'global_admin';

      if (withInAppBroadcast) {
        if (targetScope === 'all') {
          await createPlatformAnnouncement({
            judul: cleanJudul.slice(0, 160),
            isi: cleanIsi.slice(0, 2000),
            tipe: mode === 'insiden' ? 'peringatan' : 'pembaruan_fitur',
            dibuat_oleh: adminName || adminEmail || 'Super Admin',
          });
        } else if (targetScope === 'perumahan' && selectedPerumahan) {
          await createTargetedBanner({
            judul: cleanJudul.slice(0, 160),
            isi: cleanIsi.slice(0, 2000),
            tipe: mode === 'insiden' ? 'peringatan' : 'pembaruan_fitur',
            scope: 'perumahan',
            perumahan_id: selectedPerumahan.id,
            target_label: `${selectedPerumahan.nama_perumahan} (${selectedPerumahan.rt_rw})`,
            dibuat_oleh: adminName || adminEmail || 'Super Admin',
          });
        } else if (targetScope === 'user') {
          await createTargetedBanner({
            judul: cleanJudul.slice(0, 160),
            isi: cleanIsi.slice(0, 2000),
            tipe: mode === 'insiden' ? 'peringatan' : 'pembaruan_fitur',
            scope: 'user',
            perumahan_id: selectedPerumahan?.id || 'unregistered',
            target_uid: targetUid.trim(),
            target_label: targetUserDisplayLabel,
            dibuat_oleh: adminName || adminEmail || 'Super Admin',
          });
        }
      }

      const auditDetail =
        mode === 'insiden'
          ? `[Insiden UU PDP] Cakupan penerima: ${targetScope} (${targetLabel}) | Waktu deteksi: ${
              waktuTerdeteksi.trim() || '-'
            } | Data terdampak: ${dataTerdampak.trim() || '-'} | Mitigasi: ${
              langkahMitigasi.trim() || '-'
            } | Banner aplikasi: ${withInAppBroadcast ? 'Ya (Terscope)' : 'Hanya Catat Audit'}`
          : `[Pembaruan Kebijakan Privasi] Cakupan penerima: ${targetScope} (${targetLabel}) | Berlaku: ${
              tanggalBerlaku.trim() || '-'
            } | Ringkasan: ${ringkasanPerubahan.trim() || cleanIsi} | Banner aplikasi: ${
              withInAppBroadcast ? 'Ya (Terscope)' : 'Hanya Catat Audit'
            }`;

      await recordAdminActivity(
        scopedPerumahanId,
        {
          uid: adminUid,
          nama: adminName || adminEmail || 'Super Admin',
          email: adminEmail,
          role: 'super_admin',
        },
        {
          kategori: 'Pengaturan & Backup',
          jenis_aktivitas:
            mode === 'insiden'
              ? 'Notifikasi Insiden Keamanan Data (UU PDP)'
              : 'Notifikasi Pembaruan Kebijakan Privasi (UU PDP)',
          detail: auditDetail,
          target_info: targetLabel,
        }
      );

      onFeedback(
        withInAppBroadcast
          ? `Banner notifikasi berhasil diterbitkan KHUSUS untuk ${targetLabel} (tidak tampil ke pihak lain) dan dicatat ke log audit permanen.`
          : 'Pencatatan insiden / kepatuhan UU PDP berhasil disimpan ke log audit permanen tanpa banner aplikasi.'
      );
    } catch (err) {
      setLocalError(
        err instanceof Error ? err.message : 'Gagal menyimpan atau menerbitkan notifikasi UU PDP.'
      );
      handleFirestoreError(
        err,
        OperationType.CREATE,
        targetScope === 'all' ? 'platform_announcements' : 'targeted_banners'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleToggleAnnouncement = async (item: PlatformAnnouncement) => {
    try {
      await updateDoc(doc(db, 'platform_announcements', item.id), {
        aktif: !item.aktif,
      });
      onFeedback(
        `Banner global "${item.judul}" ${!item.aktif ? 'diaktifkan kembali' : 'dinonaktifkan'}.`
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `platform_announcements/${item.id}`);
    }
  };

  const handleDeleteAnnouncement = async (item: PlatformAnnouncement) => {
    try {
      await deleteDoc(doc(db, 'platform_announcements', item.id));
      onFeedback(`Banner global "${item.judul}" dihapus.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `platform_announcements/${item.id}`);
    }
  };

  const handleToggleTargetedBanner = async (item: TargetedBanner) => {
    try {
      await updateDoc(doc(db, 'targeted_banners', item.id), {
        aktif: !item.aktif,
      });
      onFeedback(
        `Banner tertarget "${item.judul}" ${!item.aktif ? 'diaktifkan kembali' : 'dinonaktifkan'}.`
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `targeted_banners/${item.id}`);
    }
  };

  const handleDeleteTargetedBanner = async (item: TargetedBanner) => {
    try {
      await deleteDoc(doc(db, 'targeted_banners', item.id));
      onFeedback(`Banner tertarget "${item.judul}" dihapus.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `targeted_banners/${item.id}`);
    }
  };

  const pdpLogs = useMemo(
    () =>
      adminLogs.filter((log) => {
        const j = (log.jenis_aktivitas || '').toLowerCase();
        const d = (log.detail || '').toLowerCase();
        return (
          j.includes('uu pdp') ||
          j.includes('privasi') ||
          j.includes('insiden') ||
          j.includes('koreksi data') ||
          d.includes('[insiden uu pdp]') ||
          d.includes('[pembaruan kebijakan privasi]')
        );
      }),
    [adminLogs]
  );

  const policyAnnouncements = useMemo(
    () => announcements.filter((a) => a.tipe === 'peringatan' || a.tipe === 'pembaruan_fitur'),
    [announcements]
  );

  const totalBannerCount = targetedBanners.length + policyAnnouncements.length;

  const pengurusWaHref = useMemo(() => {
    if (!resolvedPengurusRecipient?.digits || !waBody.trim()) return '';
    return `https://wa.me/${resolvedPengurusRecipient.digits}?text=${encodeURIComponent(waBody)}`;
  }, [resolvedPengurusRecipient, waBody]);

  const mailtoHref = useMemo(() => {
    const subj = emailSubject.trim() || 'Pemberitahuan Resmi Privasi & Data Homyx';
    const body = emailBody.trim();
    return `mailto:?subject=${encodeURIComponent(subj)}&body=${encodeURIComponent(body)}`;
  }, [emailSubject, emailBody]);

  return (
    <div className="space-y-6">
      {/* Header & UU PDP Quick Checklist */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 space-y-4 min-w-0">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400 uppercase tracking-wider">
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>Pusat Kepatuhan UU PDP No. 27 Tahun 2022</span>
            </div>
            <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100 break-words">
              Pencatatan Insiden Data &amp; Notifikasi Pembaruan Kebijakan
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 max-w-3xl break-words">
              Gunakan template resmi ini untuk menerbitkan banner pemberitahuan di dalam aplikasi, mencatat log audit permanen, dan menyalin draf pemberitahuan tertulis via Email / WhatsApp dalam batas waktu maksimal <strong>3 x 24 jam</strong>.
            </p>
          </div>
          <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2 shrink-0">
            <a
              href="/privacy-policy"
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[44px] sm:min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg"
            >
              <span>Kebijakan Privasi</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
            <a
              href="/hapus-akun"
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[44px] sm:min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg"
            >
              <span>Halaman Hapus Akun</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex items-start gap-2.5 min-w-0">
            <Clock className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <p className="font-semibold text-slate-900 dark:text-slate-100">
                Batas Waktu Pasal 46 UU PDP
              </p>
              <p className="text-slate-600 dark:text-slate-300 mt-0.5 break-words">
                Pemberitahuan tertulis insiden kebocoran data maksimal <strong>3 x 24 jam</strong> sejak terdeteksi.
              </p>
            </div>
          </div>
          <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex items-start gap-2.5 min-w-0">
            <BellRing className="w-4 h-4 text-sky-700 dark:text-sky-400 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <p className="font-semibold text-slate-900 dark:text-slate-100">
                Banner Ketat Sesuai Cakupan
              </p>
              <p className="text-slate-600 dark:text-slate-300 mt-0.5 break-words">
                Bisa dikunci ke <strong>1 Warga/Akun</strong> saja, <strong>1 Perumahan</strong> saja, atau Global Semua Perumahan.
              </p>
            </div>
          </div>
          <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex items-start gap-2.5 min-w-0">
            <Mail className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <p className="font-semibold text-slate-900 dark:text-slate-100">
                Pengirim Email Resmi
              </p>
              <p className="text-slate-600 dark:text-slate-300 mt-0.5 font-mono break-all">
                {adminEmail || 'halo@homyx.id'}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Template Generator & Broadcast Form */}
      <form
        onSubmit={(e) => void handlePublishAndLog(e, true)}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 space-y-5 min-w-0"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
          <div className="flex flex-col sm:flex-row sm:flex-wrap gap-2">
            <button
              type="button"
              onClick={() => handleSwitchMode('insiden')}
              className={`min-h-[44px] sm:min-h-[38px] inline-flex items-center justify-center sm:justify-start gap-2 px-3.5 py-2 text-xs font-semibold rounded-lg border transition-colors cursor-pointer text-left ${
                mode === 'insiden'
                  ? 'bg-red-50 dark:bg-red-950/60 border-red-300 dark:border-red-700 text-red-900 dark:text-red-200'
                  : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'
              }`}
            >
              <ShieldAlert className="w-4 h-4 shrink-0" />
              <span>1. Template Insiden Keamanan Data (3x24 Jam)</span>
            </button>
            <button
              type="button"
              onClick={() => handleSwitchMode('kebijakan')}
              className={`min-h-[44px] sm:min-h-[38px] inline-flex items-center justify-center sm:justify-start gap-2 px-3.5 py-2 text-xs font-semibold rounded-lg border transition-colors cursor-pointer text-left ${
                mode === 'kebijakan'
                  ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-300 dark:border-emerald-700 text-emerald-900 dark:text-emerald-200'
                  : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'
              }`}
            >
              <FileText className="w-4 h-4 shrink-0" />
              <span>2. Template Pembaruan Kebijakan Privasi</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => handleApplyTemplate(mode)}
            className="w-full sm:w-auto min-h-[44px] sm:min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 dark:bg-emerald-700 hover:bg-slate-800 dark:hover:bg-emerald-600 rounded-lg cursor-pointer shrink-0"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Isi Template Otomatis</span>
          </button>
        </div>

        {localError && (
          <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 text-xs text-red-800 dark:text-red-200 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{localError}</span>
          </div>
        )}

        {/* Step 1: Context Fields — Strict 3-tier Scope Picker */}
        <div className="space-y-3 p-3.5 sm:p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
              Cakupan Penerima Banner Aplikasi (Agar Tidak Bocor ke Pihak Lain)
            </label>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => setTargetScope('user')}
              className={`min-h-[44px] flex items-center gap-2 px-3 py-2 text-xs font-semibold rounded-lg border text-left transition-colors cursor-pointer ${
                targetScope === 'user'
                  ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-400 dark:border-emerald-700 text-emerald-900 dark:text-emerald-200'
                  : 'bg-white dark:bg-slate-950 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <UserCheck className="w-4 h-4 shrink-0" />
              <span>Khusus 1 Warga / Akun Saja</span>
            </button>
            <button
              type="button"
              onClick={() => setTargetScope('perumahan')}
              className={`min-h-[44px] flex items-center gap-2 px-3 py-2 text-xs font-semibold rounded-lg border text-left transition-colors cursor-pointer ${
                targetScope === 'perumahan'
                  ? 'bg-sky-50 dark:bg-sky-950/60 border-sky-400 dark:border-sky-700 text-sky-900 dark:text-sky-200'
                  : 'bg-white dark:bg-slate-950 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Building2 className="w-4 h-4 shrink-0" />
              <span>Khusus 1 Perumahan Saja</span>
            </button>
            <button
              type="button"
              onClick={() => setTargetScope('all')}
              className={`min-h-[44px] flex items-center gap-2 px-3 py-2 text-xs font-semibold rounded-lg border text-left transition-colors cursor-pointer ${
                targetScope === 'all'
                  ? 'bg-amber-50 dark:bg-amber-950/60 border-amber-400 dark:border-amber-700 text-amber-900 dark:text-amber-200'
                  : 'bg-white dark:bg-slate-950 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Globe2 className="w-4 h-4 shrink-0" />
              <span>Semua Perumahan (Global)</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
            {targetScope !== 'all' && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {targetScope === 'user' ? 'Filter Perumahan Akun Terdampak' : 'Pilih Perumahan Terdampak'}
                </label>
                <select
                  value={targetPerumahanId}
                  onChange={(e) => {
                    setTargetPerumahanId(e.target.value);
                    if (targetScope === 'user') {
                      setTargetUid('');
                      setEscalatedTargetLabel('');
                    }
                  }}
                  className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg"
                >
                  {perumahanList.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.nama_perumahan} ({p.rt_rw} · {p.id})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {targetScope === 'user' && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Pilih Warga / Pengurus Terdampak (Hanya Akun Ini yang Melihat Banner)
                </label>
                <select
                  value={targetUid}
                  onChange={(e) => {
                    setTargetUid(e.target.value);
                    setEscalatedTargetLabel('');
                  }}
                  className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg"
                >
                  <option value="">-- Pilih Akun Warga / Pengurus --</option>
                  {targetUid && !availableUsersInPerumahan.some((u) => u.uid === targetUid) && (
                    <option value={targetUid}>
                      {escalatedTargetLabel || targetUid} (UID: {targetUid})
                    </option>
                  )}
                  {availableUsersInPerumahan.map((u) => (
                    <option key={u.uid} value={u.uid}>
                      {u.nama} {u.no_rumah ? `(Rumah ${u.no_rumah})` : ''} · {u.role}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {mode === 'insiden' ? (
              <div className={targetScope === 'all' ? 'md:col-span-2' : ''}>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Waktu Insiden Terdeteksi
                </label>
                <input
                  type="text"
                  value={waktuTerdeteksi}
                  onChange={(e) => setWaktuTerdeteksi(e.target.value)}
                  placeholder="Contoh: 1 Desember 2026 pukul 14:15 WIB"
                  className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg"
                />
              </div>
            ) : (
              <div className={targetScope === 'all' ? 'md:col-span-2' : ''}>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Tanggal Berlaku Efektif
                </label>
                <input
                  type="text"
                  value={tanggalBerlaku}
                  onChange={(e) => setTanggalBerlaku(e.target.value)}
                  placeholder="Contoh: 15 Desember 2026"
                  className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg"
                />
              </div>
            )}
          </div>

          <p
            className={`text-xs rounded-lg px-3 py-2 border ${
              targetScope === 'all'
                ? 'bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200'
                : 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
            }`}
          >
            {targetScope === 'user' && (
              <>
                <strong>Privasi Terjaga:</strong> Banner hanya akan muncul di aplikasi akun <strong>{targetUserDisplayLabel}</strong>. Warga lain dalam perumahan yang sama maupun perumahan lain tidak akan melihat atau bisa membaca banner ini.
              </>
            )}
            {targetScope === 'perumahan' && (
              <>
                <strong>Terisolasi Per Perumahan:</strong> Banner hanya akan muncul di akun warga &amp; pengurus <strong>{selectedPerumahan?.nama_perumahan || 'perumahan terkait'}</strong> saja. Perumahan lain tidak akan menerima notifikasi ini.
              </>
            )}
            {targetScope === 'all' && (
              <>
                <strong>Perhatian Broadcast Global:</strong> Banner ini akan tampil di seluruh perumahan di platform Homyx. Gunakan hanya jika insiden atau pembaruan kebijakan berdampak lintas seluruh platform.
              </>
            )}
          </p>
        </div>

        {mode === 'insiden' ? (
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Cakupan Data Pribadi yang Terungkap / Terdampak
              </label>
              <input
                type="text"
                value={dataTerdampak}
                onChange={(e) => setDataTerdampak(e.target.value)}
                placeholder="Contoh: Nama, No. HP, atau email warga pada perumahan terkait"
                className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg"
              />
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Ringkasan Kejadian &amp; Penyebab
                </label>
                <textarea
                  rows={3}
                  value={ringkasanKejadian}
                  onChange={(e) => setRingkasanKejadian(e.target.value)}
                  placeholder="Jelaskan singkat kapan dan bagaimana insiden akses tidak sah terjadi..."
                  className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Langkah Penanganan &amp; Mitigasi yang Dilakukan
                </label>
                <textarea
                  rows={3}
                  value={langkahMitigasi}
                  onChange={(e) => setLangkahMitigasi(e.target.value)}
                  placeholder="Jelaskan tindakan isolasi, pemblokiran akses, reset sesi, dll..."
                  className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg"
                />
              </div>
            </div>
          </div>
        ) : (
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Ringkasan Perubahan Substansial Kebijakan Privasi
            </label>
            <textarea
              rows={2}
              value={ringkasanPerubahan}
              onChange={(e) => setRingkasanPerubahan(e.target.value)}
              placeholder="Jelaskan poin perubahan yang perlu diketahui warga dan pengurus..."
              className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg"
            />
          </div>
        )}

        {/* Step 2: In-App Notification Preview / Editor */}
        <div className="p-3.5 sm:p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200 flex items-center gap-1.5 min-w-0">
              <BellRing className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" />
              <span className="break-words">
                Teks Banner Aplikasi (
                {targetScope === 'user'
                  ? `Khusus Akun: ${targetUserDisplayLabel}`
                  : targetScope === 'perumahan'
                  ? `Khusus Perumahan: ${selectedPerumahan?.nama_perumahan || '-'}`
                  : 'Global Semua Perumahan'}
                )
              </span>
            </h3>
            <span className="text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
              {broadcastIsi.length}/2000 karakter
            </span>
          </div>

          <input
            type="text"
            maxLength={160}
            value={broadcastJudul}
            onChange={(e) => setBroadcastJudul(e.target.value)}
            placeholder="Judul notifikasi di dalam aplikasi..."
            className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg"
          />
          <textarea
            rows={3}
            maxLength={2000}
            value={broadcastIsi}
            onChange={(e) => setBroadcastIsi(e.target.value)}
            placeholder='Klik "Isi Template Otomatis" di atas atau tulis pesan notifikasi dalam aplikasi...'
            className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg"
          />
        </div>

        {/* Step 3: Ready-to-Send Written Email & WhatsApp Templates */}
        {(emailBody || waBody) && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="p-3.5 sm:p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 space-y-2.5 min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-xs font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5 min-w-0">
                  <Mail className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" />
                  <span>Draf Email Tertulis Resmi (Pasal 46 UU PDP)</span>
                </h4>
                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      void handleCopyText('email', `${emailSubject}\n\n${emailBody}`)
                    }
                    className="min-h-[40px] sm:min-h-[32px] inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    {copiedKey === 'email' ? (
                      <Check className="w-3 h-3 text-emerald-600" />
                    ) : (
                      <Copy className="w-3 h-3" />
                    )}
                    <span>{copiedKey === 'email' ? 'Tersalin' : 'Salin Email'}</span>
                  </button>
                  <a
                    href={mailtoHref}
                    className="min-h-[40px] sm:min-h-[32px] inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-white bg-slate-900 dark:bg-emerald-700 hover:bg-slate-800 dark:hover:bg-emerald-600 rounded-md"
                  >
                    <Mail className="w-3 h-3" />
                    <span>Buka Email</span>
                  </a>
                </div>
              </div>
              <input
                type="text"
                value={emailSubject}
                onChange={(e) => setEmailSubject(e.target.value)}
                className="w-full min-h-[40px] sm:min-h-[34px] px-2.5 py-1.5 text-xs font-semibold bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100"
              />
              <textarea
                rows={7}
                value={emailBody}
                onChange={(e) => setEmailBody(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-800 dark:text-slate-200 font-mono leading-relaxed"
              />
            </div>

            <div className="p-3.5 sm:p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 space-y-2.5 min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-xs font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5 min-w-0">
                  <MessageCircle className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" />
                  <span>Draf WhatsApp ke Ketua RT / Pengurus Utama</span>
                </h4>
                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => void handleCopyText('wa', waBody)}
                    className="min-h-[40px] sm:min-h-[32px] inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    {copiedKey === 'wa' ? (
                      <Check className="w-3 h-3 text-emerald-600" />
                    ) : (
                      <Copy className="w-3 h-3" />
                    )}
                    <span>{copiedKey === 'wa' ? 'Tersalin' : 'Salin WA'}</span>
                  </button>
                  {pengurusWaHref && (
                    <a
                      href={pengurusWaHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[40px] sm:min-h-[32px] inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-md"
                    >
                      <MessageCircle className="w-3 h-3" />
                      <span>Kirim via WhatsApp</span>
                    </a>
                  )}
                </div>
              </div>
              {targetScope === 'all' ? (
                <p className="text-[11px] text-slate-600 dark:text-slate-300 bg-white/80 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700 rounded-md px-2.5 py-1.5">
                  Mode Global (Semua Perumahan): pilih cakupan 1 perumahan spesifik jika ingin mengaktifkan tombol pintasan <strong>Kirim via WhatsApp</strong> ke Ketua RT terdampak.
                </p>
              ) : resolvedPengurusRecipient?.digits ? (
                <div className="text-[11px] bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200 rounded-md px-2.5 py-1.5 flex flex-wrap items-center justify-between gap-2">
                  <span>
                    Penerima Otomatis: <strong>{resolvedPengurusRecipient.nama}</strong> ({resolvedPengurusRecipient.roleLabel}) ·{' '}
                    <span className="font-mono font-semibold">+{resolvedPengurusRecipient.digits}</span>
                  </span>
                  <span className="text-[10px] text-emerald-700 dark:text-emerald-300">
                    Sumber: {resolvedPengurusRecipient.source}
                  </span>
                </div>
              ) : (
                <p className="text-[11px] text-amber-700 dark:text-amber-300">
                  Nomor HP Ketua RT / Pengurus utama pada perumahan ini belum ditemukan di data PII, undangan, atau kontak pengurus. Gunakan tombol Salin WA untuk kirim manual.
                </p>
              )}
              <textarea
                rows={9}
                value={waBody}
                onChange={(e) => {
                  waEditedByUserRef.current = true;
                  setWaBody(e.target.value);
                }}
                className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-800 dark:text-slate-200 leading-relaxed"
              />
            </div>
          </div>
        )}

        {/* Submit Actions */}
        <div className="flex flex-col-reverse sm:flex-row sm:flex-wrap sm:items-center justify-end gap-2.5 pt-2 border-t border-slate-200 dark:border-slate-800">
          <button
            type="button"
            disabled={isSubmitting}
            onClick={(e) => void handlePublishAndLog(e, false)}
            className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer disabled:opacity-50"
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>Catat ke Log Audit Saja</span>
          </button>
          <button
            type="submit"
            disabled={isSubmitting}
            className={`w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-semibold text-white rounded-lg cursor-pointer disabled:opacity-50 ${
              mode === 'insiden'
                ? 'bg-red-700 hover:bg-red-800'
                : 'bg-emerald-700 hover:bg-emerald-800'
            }`}
          >
            <Send className="w-4 h-4" />
            <span>Terbitkan Notifikasi Aplikasi &amp; Catat Audit</span>
          </button>
        </div>
      </form>

      {/* Active In-App Policy/Incident Banners (Targeted & Global) */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
            Daftar Banner Peringatan &amp; Pembaruan Aplikasi ({totalBannerCount})
          </h3>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Nonaktifkan setelah masa pemberitahuan selesai
          </span>
        </div>
        {totalBannerCount === 0 ? (
          <p className="p-5 text-xs text-slate-500 dark:text-slate-400">
            Belum ada banner peringatan sistem atau pembaruan kebijakan yang diterbitkan.
          </p>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {targetedBanners.map((item) => (
              <div
                key={`tb-${item.id}`}
                className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-sm bg-emerald-50/20 dark:bg-emerald-950/10"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="px-2 py-0.5 text-[11px] font-semibold rounded-md bg-emerald-100 dark:bg-emerald-950 text-emerald-900 dark:text-emerald-200">
                      {item.scope === 'user'
                        ? `Khusus Akun: ${item.target_label || item.target_uid}`
                        : `Khusus Perumahan: ${item.target_label || item.perumahan_id}`}
                    </span>
                    <span
                      className={`px-2 py-0.5 text-[11px] font-semibold rounded-md ${
                        item.tipe === 'peringatan'
                          ? 'bg-red-100 dark:bg-red-950 text-red-800 dark:text-red-300'
                          : 'bg-sky-100 dark:bg-sky-950 text-sky-800 dark:text-sky-300'
                      }`}
                    >
                      {item.tipe === 'peringatan' ? 'Peringatan / Insiden' : 'Pembaruan Fitur / Privasi'}
                    </span>
                    <span
                      className={`px-2 py-0.5 text-[11px] font-semibold rounded-md ${
                        item.aktif
                          ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {item.aktif ? 'Aktif (Terscope)' : 'Nonaktif'}
                    </span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      {formatDateTimeId(item.created_at)}
                    </span>
                  </div>
                  <p className="font-semibold text-slate-900 dark:text-slate-100 break-words">{item.judul}</p>
                  <p className="text-xs text-slate-600 dark:text-slate-300 break-words">{item.isi}</p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => void handleToggleTargetedBanner(item)}
                    className="min-h-[44px] sm:min-h-[36px] px-3 py-1.5 text-xs font-semibold border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    {item.aktif ? 'Nonaktifkan' : 'Aktifkan'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDeleteTargetedBanner(item)}
                    title="Hapus banner"
                    aria-label="Hapus banner"
                    className="min-w-[44px] min-h-[44px] sm:min-w-[36px] sm:min-h-[36px] inline-flex items-center justify-center p-2 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/60 rounded-lg cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
            {policyAnnouncements.map((item) => (
              <div
                key={`pa-${item.id}`}
                className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-sm"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="px-2 py-0.5 text-[11px] font-semibold rounded-md bg-amber-100 dark:bg-amber-950 text-amber-900 dark:text-amber-200">
                      Global Semua Perumahan
                    </span>
                    <span
                      className={`px-2 py-0.5 text-[11px] font-semibold rounded-md ${
                        item.tipe === 'peringatan'
                          ? 'bg-red-100 dark:bg-red-950 text-red-800 dark:text-red-300'
                          : 'bg-sky-100 dark:bg-sky-950 text-sky-800 dark:text-sky-300'
                      }`}
                    >
                      {item.tipe === 'peringatan' ? 'Peringatan / Insiden' : 'Pembaruan Fitur / Privasi'}
                    </span>
                    <span
                      className={`px-2 py-0.5 text-[11px] font-semibold rounded-md ${
                        item.aktif
                          ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {item.aktif ? 'Aktif di Aplikasi' : 'Nonaktif'}
                    </span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      {formatDateTimeId(item.created_at)}
                    </span>
                  </div>
                  <p className="font-semibold text-slate-900 dark:text-slate-100 break-words">{item.judul}</p>
                  <p className="text-xs text-slate-600 dark:text-slate-300 break-words">{item.isi}</p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => void handleToggleAnnouncement(item)}
                    className="min-h-[44px] sm:min-h-[36px] px-3 py-1.5 text-xs font-semibold border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    {item.aktif ? 'Nonaktifkan' : 'Aktifkan'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDeleteAnnouncement(item)}
                    title="Hapus banner"
                    aria-label="Hapus banner"
                    className="min-w-[44px] min-h-[44px] sm:min-w-[36px] sm:min-h-[36px] inline-flex items-center justify-center p-2 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/60 rounded-lg cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Filtered UU PDP Compliance Audit Log */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
            Riwayat Log Audit Privasi, Koreksi Data &amp; Insiden UU PDP ({pdpLogs.length})
          </h3>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Tercatat permanen &amp; tidak dapat diubah
          </span>
        </div>
        {pdpLogs.length === 0 ? (
          <p className="p-5 text-xs text-slate-500 dark:text-slate-400">
            Belum ada catatan insiden, notifikasi pembaruan kebijakan, atau koreksi data UU PDP.
          </p>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {pdpLogs.slice(0, 30).map((log) => (
              <div key={log.id} className="p-4 text-xs space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-slate-900 dark:text-slate-100">
                    {log.jenis_aktivitas}
                  </span>
                  <span className="text-slate-500 dark:text-slate-400">
                    {formatDateTimeId(log.created_at)}
                  </span>
                </div>
                <p className="text-slate-600 dark:text-slate-300 leading-relaxed break-words">{log.detail}</p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 break-words">
                  Admin: {log.actor_nama} {log.target_info ? `· Target: ${log.target_info}` : ''}
                </p>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
