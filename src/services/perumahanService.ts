import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../firebase';
import { handleFirestoreError, OperationType } from '../lib/firestoreErrors';
import type {
  InvitedWarga,
  PembayaranIuran,
  PengajuanSurat,
  Perumahan,
  PosIuranItem,
  RincianPosSnapshotItem,
  TagihanIuran,
  TransaksiKas,
  UserRole,
  WargaDirectoryUser,
  WargaPrivatePii,
} from '../types/guyub';
import { downloadTextFile, exportToCsv, NAMA_BULAN_ID } from '../utils/imageCompressor';
import { sendHomyxPush } from '../utils/webPush';
import {
  appendAuditLogToBatch,
  recordAdminActivity,
  type AdminAuditActor,
} from './auditService';
import {
  getActivePhoneAuthVersion,
  hashPhoneForVersionLookup,
  normalizePhoneDigits,
  toInviteDocId,
} from './authService';

const ROMAN_MONTHS = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];

export function formatPeriodeBulan(tahun: number, bulan: number): string {
  return `${tahun}-${String(bulan).padStart(2, '0')}`;
}

export function sanitizeTagihanIdSegment(raw: string): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned || 'unknown';
}

export function normalizePhoneTo628(rawPhone: string): string {
  return normalizePhoneDigits(String(rawPhone || '').trim());
}

/**
 * Kunci ID Dokumen Deterministik Anti-Dobel Level Rumah Tangga (1 Tagihan per No. KK):
 * Format: ${perumahan_id}_${no_kk}_${periode_bulan}
 * Contoh: kunciran_mx0dbat2_3671051122330001_2026-11
 */
export function buildTagihanDocId(
  perumahanId: string,
  noKk: string,
  periodeBulan: string
): string {
  const cleanPerumahan = sanitizeTagihanIdSegment(perumahanId);
  const cleanNoKk = sanitizeTagihanIdSegment(noKk);
  const cleanPeriode = String(periodeBulan || '').trim();
  return `${cleanPerumahan}_${cleanNoKk}_${cleanPeriode}`.slice(0, 128);
}

/**
 * Kunci ID Dokumen Deterministik Anti-Dobel Tagihan Susulan Pos Rutin Baru:
 * Format: ${perumahan_id}_${no_kk}_${periode_bulan}_${pos_id}
 */
export function buildTagihanSusulanDocId(
  perumahanId: string,
  noKk: string,
  periodeBulan: string,
  posId: string
): string {
  const cleanPerumahan = sanitizeTagihanIdSegment(perumahanId);
  const cleanNoKk = sanitizeTagihanIdSegment(noKk);
  const cleanPeriode = String(periodeBulan || '').trim();
  const cleanPosId = sanitizeTagihanIdSegment(posId);
  return `${cleanPerumahan}_${cleanNoKk}_${cleanPeriode}_${cleanPosId}`.slice(0, 128);
}

export function sanitizeRincianPosSnapshot(
  rawList?: Array<{ id?: string; nama: string; nominal: number }> | null,
  fallbackTotalNominal?: number
): RincianPosSnapshotItem[] {
  const cleaned: RincianPosSnapshotItem[] = [];
  if (Array.isArray(rawList)) {
    for (const item of rawList) {
      if (!item || !item.nama) continue;
      const nom = Math.max(0, Number(item.nominal || 0));
      cleaned.push({
        ...(item.id ? { id: String(item.id).trim().slice(0, 128) } : {}),
        nama: String(item.nama).trim().slice(0, 120),
        nominal: nom,
      });
    }
  }
  if (cleaned.length === 0 && Number(fallbackTotalNominal || 0) > 0) {
    cleaned.push({
      id: 'rutin_default',
      nama: 'Iuran Rutin Bulanan',
      nominal: Math.max(0, Number(fallbackTotalNominal || 0)),
    });
  }
  return cleaned.slice(0, 50);
}

/**
 * Membaca snapshot rincian_pos yang tersimpan di dokumen tagihan/pembayaran.
 * Untuk dokumen lama yang belum memiliki rincian_pos, mencocokkan pos yang berlaku
 * terhadap nominal dokumen saat itu (sehingga penambahan pos baru tidak merusak
 * rincian maupun status tagihan lama/bulan berjalan).
 */
export function resolveEffectiveRincianPos(
  docRincianPos: RincianPosSnapshotItem[] | undefined | null,
  docNominal: number,
  currentPosList: PosIuranItem[] | undefined | null,
  periodeBulan?: string
): RincianPosSnapshotItem[] {
  if (Array.isArray(docRincianPos) && docRincianPos.length > 0) {
    return sanitizeRincianPosSnapshot(docRincianPos, docNominal);
  }
  const validCurrent = (currentPosList || []).filter(
    (p) => p && p.nama && Number(p.nominal) >= 0
  );
  if (validCurrent.length === 0) {
    return sanitizeRincianPosSnapshot([], docNominal);
  }

  const applicableByDate = periodeBulan
    ? validCurrent.filter((p) => !p.berlaku_mulai || p.berlaku_mulai <= periodeBulan)
    : validCurrent;

  const targetNom = Math.max(0, Number(docNominal || 0));
  if (targetNom > 0) {
    const sumApplicable = applicableByDate.reduce((s, p) => s + Number(p.nominal || 0), 0);
    if (sumApplicable === targetNom && applicableByDate.length > 0) {
      return sanitizeRincianPosSnapshot(applicableByDate, targetNom);
    }

    let prefixSum = 0;
    const prefixItems: PosIuranItem[] = [];
    for (const p of validCurrent) {
      const pNom = Number(p.nominal || 0);
      if (prefixSum + pNom <= targetNom) {
        prefixItems.push(p);
        prefixSum += pNom;
      }
      if (prefixSum === targetNom) break;
    }
    if (prefixSum === targetNom && prefixItems.length > 0) {
      return sanitizeRincianPosSnapshot(prefixItems, targetNom);
    }
  }

  if (applicableByDate.length > 0) {
    return sanitizeRincianPosSnapshot(applicableByDate, targetNom);
  }
  return sanitizeRincianPosSnapshot([], targetNom);
}

/**
 * Menghitung Jumlah KK Aktif unik pada suatu perumahan_id:
 * Dihitung otomatis dari jumlah no_kk unik yang memiliki minimal 1 warga aktif
 * (!is_deleted && status_hunian === 'aktif', di luar akun satpam/security).
 */
export function countUniqueActiveKkForPerumahan(
  perumahanId: string,
  usersList: WargaDirectoryUser[],
  invitesList: InvitedWarga[] = [],
  piiMap: Record<string, WargaPrivatePii> = {}
): number {
  const uniqueKkSet = new Set<string>();
  const matchedInviteIds = new Set<string>();

  const scopedUsers = usersList.filter(
    (u) =>
      (!u.perumahan_id || u.perumahan_id === perumahanId) &&
      !u.is_deleted &&
      u.status_hunian === 'aktif'
  );
  const scopedInvites = invitesList.filter(
    (inv) =>
      inv.perumahan_id === perumahanId &&
      !inv.is_deleted &&
      (inv.status_hunian || 'aktif') === 'aktif'
  );

  for (const u of scopedUsers) {
    if (u.role === 'security' || u.role === 'satpam') continue;
    const matchedInv = scopedInvites.find(
      (inv) =>
        inv.activated_uid === u.uid ||
        (u.no_rumah &&
          inv.no_rumah &&
          inv.no_rumah.trim().toLowerCase() === u.no_rumah.trim().toLowerCase() &&
          inv.nama.trim().toLowerCase() === u.nama.trim().toLowerCase())
    );
    if (matchedInv) {
      matchedInviteIds.add(matchedInv.id);
    }
    const pii = piiMap[u.uid];
    const rawKk = (u.no_kk || pii?.no_kk || matchedInv?.no_kk || u.no_rumah || '').trim();
    const kkKey = rawKk && rawKk !== '-' ? rawKk.toLowerCase() : `uid_${u.uid.toLowerCase()}`;
    uniqueKkSet.add(kkKey);
  }

  for (const inv of scopedInvites) {
    if (inv.role === 'security' || inv.role === 'satpam' || inv.role === 'super_admin') continue;
    if (matchedInviteIds.has(inv.id)) continue;
    if (inv.activated_uid && scopedUsers.some((u) => u.uid === inv.activated_uid)) continue;

    const rawKk = (inv.no_kk || inv.no_rumah || '').trim();
    const kkKey = rawKk && rawKk !== '-' ? rawKk.toLowerCase() : `inv_${inv.id.toLowerCase()}`;
    uniqueKkSet.add(kkKey);
  }

  return uniqueKkSet.size;
}

/**
 * Mengelompokkan warga aktif dari subkoleksi users dan whitelist invited_warga
 * berdasarkan No. KK (no_kk) unik di dalam perumahan_id === perumahanId.
 * Setiap No. KK unik menghasilkan tepat 1 entri Rumah Tangga (1 Tagihan per No. KK).
 */
export function buildActiveWargaListForIuran(
  perumahanId: string,
  usersList: WargaDirectoryUser[],
  invitesList: InvitedWarga[] = [],
  piiMap: Record<string, WargaPrivatePii> = {}
): WargaDirectoryUser[] {
  const householdByKk = new Map<string, WargaDirectoryUser>();
  const seenUids = new Set<string>();
  const matchedInviteIds = new Set<string>();

  const scopedUsers = usersList.filter(
    (u) =>
      (!u.perumahan_id || u.perumahan_id === perumahanId) &&
      !u.is_deleted &&
      u.status_hunian === 'aktif'
  );
  const scopedInvites = invitesList.filter(
    (inv) =>
      inv.perumahan_id === perumahanId &&
      !inv.is_deleted &&
      (inv.status_hunian || 'aktif') === 'aktif'
  );

  for (const u of scopedUsers) {
    if (u.role === 'security' || u.role === 'satpam') continue;
    if (seenUids.has(u.uid)) continue;
    seenUids.add(u.uid);

    const matchedInv = scopedInvites.find(
      (inv) =>
        inv.activated_uid === u.uid ||
        (u.no_rumah &&
          inv.no_rumah &&
          inv.no_rumah.trim().toLowerCase() === u.no_rumah.trim().toLowerCase() &&
          inv.nama.trim().toLowerCase() === u.nama.trim().toLowerCase())
    );
    if (matchedInv) {
      matchedInviteIds.add(matchedInv.id);
    }

    const pii = piiMap[u.uid];
    const resolvedNoKk = (u.no_kk || pii?.no_kk || matchedInv?.no_kk || u.no_rumah || '-').trim();
    const kkGroupKey =
      resolvedNoKk && resolvedNoKk !== '-'
        ? resolvedNoKk.toLowerCase()
        : (u.no_rumah || u.uid).trim().toLowerCase();
    const cleanKkId = sanitizeTagihanIdSegment(
      resolvedNoKk && resolvedNoKk !== '-' ? resolvedNoKk : u.no_rumah || u.uid
    );
    const candidateBulanMasuk = u.bulan_masuk || matchedInv?.bulan_masuk;

    const existing = householdByKk.get(kkGroupKey);
    if (!existing) {
      householdByKk.set(kkGroupKey, {
        ...u,
        uid: cleanKkId,
        perumahan_id: perumahanId,
        no_kk: resolvedNoKk,
        bulan_masuk: candidateBulanMasuk,
      });
    } else {
      // Pilih bulan_masuk paling awal di antara anggota keluarga dalam No. KK yang sama
      if (
        candidateBulanMasuk &&
        (!existing.bulan_masuk || candidateBulanMasuk < existing.bulan_masuk)
      ) {
        existing.bulan_masuk = candidateBulanMasuk;
      }
      if ((!existing.no_rumah || existing.no_rumah === '-') && u.no_rumah) {
        existing.no_rumah = u.no_rumah;
      }
    }
  }

  for (const inv of scopedInvites) {
    if (inv.role === 'security' || inv.role === 'satpam' || inv.role === 'super_admin') continue;
    if (matchedInviteIds.has(inv.id)) continue;
    if (inv.activated_uid && seenUids.has(inv.activated_uid)) continue;

    const resolvedNoKk = (inv.no_kk || inv.no_rumah || '-').trim();
    const kkGroupKey =
      resolvedNoKk && resolvedNoKk !== '-'
        ? resolvedNoKk.toLowerCase()
        : (inv.no_rumah || inv.id).trim().toLowerCase();
    const cleanKkId = sanitizeTagihanIdSegment(
      resolvedNoKk && resolvedNoKk !== '-' ? resolvedNoKk : inv.no_rumah || inv.id
    );

    const existing = householdByKk.get(kkGroupKey);
    if (!existing) {
      householdByKk.set(kkGroupKey, {
        uid: cleanKkId,
        perumahan_id: perumahanId,
        nama: inv.nama,
        no_rumah: inv.no_rumah || '-',
        no_kk: resolvedNoKk,
        role: inv.role,
        status_hunian: inv.status_hunian || 'aktif',
        is_deleted: Boolean(inv.is_deleted),
        bulan_masuk: inv.bulan_masuk,
        created_at: inv.created_at,
        updated_at: inv.created_at,
      });
    } else if (
      inv.bulan_masuk &&
      (!existing.bulan_masuk || inv.bulan_masuk < existing.bulan_masuk)
    ) {
      existing.bulan_masuk = inv.bulan_masuk;
    }
  }

  return Array.from(householdByKk.values()).sort((a, b) =>
    a.no_rumah.localeCompare(b.no_rumah)
  );
}

export async function approveSuratWithNumber(
  perumahanId: string,
  surat: PengajuanSurat,
  decision: 'disetujui' | 'ditolak',
  approverName: string,
  catatanPengurus = '',
  auditActor?: AdminAuditActor,
  customFormatNomor?: string
): Promise<string | null> {
  const perumahanRef = doc(db, 'perumahan', perumahanId);
  const suratRef = doc(db, 'perumahan', perumahanId, 'pengajuan_surat', surat.id);

  try {
    let generatedNumber: string | null = null;
    await runTransaction(db, async (tx) => {
      const pSnap = await tx.get(perumahanRef);
      const sSnap = await tx.get(suratRef);
      if (!pSnap.exists() || !sSnap.exists()) {
        throw new Error('Data perumahan atau surat tidak ditemukan.');
      }
      if (sSnap.data().status !== 'menunggu') {
        throw new Error('Surat ini sudah diproses.');
      }

      if (decision === 'disetujui') {
        const perumahan = pSnap.data() as Perumahan;
        const nextCounter = (perumahan.counter_nomor_surat || 0) + 1;
        const padded = String(nextCounter).padStart(3, '0');
        const now = new Date();
        const blnRoman = ROMAN_MONTHS[now.getMonth()];
        const thn = String(now.getFullYear());
        const fmt =
          (customFormatNomor && customFormatNomor.trim()) ||
          perumahan.pengaturan_surat?.format_nomor_surat ||
          '{NO}/SRT-RT/{BLN}/{THN}';
        generatedNumber = fmt
          .replace('{NO}', padded)
          .replace('{BLN}', blnRoman)
          .replace('{THN}', thn);

        tx.update(perumahanRef, {
          counter_nomor_surat: nextCounter,
        });
        tx.update(suratRef, {
          status: 'disetujui',
          nomor_surat: generatedNumber,
          catatan_pengurus: catatanPengurus.trim(),
          approved_by: approverName,
          approved_at: serverTimestamp(),
        });
      } else {
        tx.update(suratRef, {
          status: 'ditolak',
          catatan_pengurus: catatanPengurus.trim(),
          approved_by: approverName,
          approved_at: serverTimestamp(),
        });
      }
    });

    await recordAdminActivity(perumahanId, auditActor, {
      kategori: 'Surat & Pengumuman',
      jenis_aktivitas: decision === 'disetujui' ? 'Setujui Surat Pengantar' : 'Tolak Surat Pengantar',
      detail:
        decision === 'disetujui'
          ? `Menyetujui ${surat.jenis_surat} milik ${surat.pemohon_nama} (${surat.no_rumah || '-'}) dengan nomor ${generatedNumber || '-'}`
          : `Menolak pengajuan ${surat.jenis_surat} milik ${surat.pemohon_nama} (${surat.no_rumah || '-'})`,
      target_info: `${surat.pemohon_nama} (${surat.no_rumah || '-'})`,
    });

    if (decision === 'disetujui' && surat.pemohon_uid) {
      void sendHomyxPush({
        perumahanId,
        target: 'user',
        targetUid: surat.pemohon_uid,
        title: 'Surat Anda Sudah Siap',
        body: `${surat.jenis_surat}${generatedNumber ? ` (No. ${generatedNumber})` : ''} telah disetujui pengurus dan siap diunduh/dicetak.`,
        tag: `homyx-surat-siap-${surat.id}`,
        url: '/?tab=surat',
      });
    }

    return generatedNumber;
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `perumahan/${perumahanId}/pengajuan_surat/${surat.id}`
    );
  }
}

/**
 * Input Satuan ('+ Tambah Iuran') dengan Kunci ID Deterministik Anti-Dobel Level Rumah Tangga (No. KK):
 * setDoc(doc(db, 'tagihan_iuran', customDocId), data)
 * Format ID: ${perumahan_id}_${no_kk}_${periode_bulan}
 */
export async function createSingleTagihanIuran(
  perumahanId: string,
  payload: {
    warga_id: string;
    nama_warga: string;
    no_rumah: string;
    no_kk?: string;
    bulan: number;
    tahun: number;
    nominal: number;
    rincian_pos?: RincianPosSnapshotItem[];
    status?: 'belum_bayar' | 'lunas';
    keterangan?: string;
    created_by_uid?: string;
    created_by_nama?: string;
  },
  auditActor?: AdminAuditActor
): Promise<{
  id: string;
  docId: string;
  periodeBulan: string;
  nama_warga: string;
  no_rumah: string;
}> {
  if (!perumahanId || perumahanId === 'global_admin') {
    throw new Error('ID Perumahan tidak valid.');
  }
  const effectiveNoKk = (payload.no_kk || payload.warga_id || payload.no_rumah || '').trim();
  const cleanNoKk = sanitizeTagihanIdSegment(effectiveNoKk);
  if (!cleanNoKk || cleanNoKk === 'unknown') {
    throw new Error('Pilih warga / Kepala Keluarga (No. KK) terlebih dahulu.');
  }
  if (Number(payload.nominal) <= 0) {
    throw new Error('Nominal tagihan harus lebih dari Rp 0.');
  }

  const periodeBulan = formatPeriodeBulan(payload.tahun, payload.bulan);
  const customDocId = buildTagihanDocId(perumahanId, cleanNoKk, periodeBulan);
  const tagihanRef = doc(db, 'tagihan_iuran', customDocId);
  const periodeLabel = `${NAMA_BULAN_ID[payload.bulan - 1]} ${payload.tahun}`;

  // 1. Cek apakah dokumen dengan ID deterministik ${perumahan_id}_${no_kk}_${periode_bulan} sudah ada
  const existingSnap = await getDoc(tagihanRef);
  if (existingSnap.exists()) {
    const existingData = existingSnap.data() as TagihanIuran;
    if (existingData.status !== 'dibatalkan' && existingData.status !== 'ditolak') {
      throw new Error(
        `Peringatan: Tagihan untuk No. KK ${effectiveNoKk} - ${payload.nama_warga} (${payload.no_rumah}) pada bulan ${periodeLabel} (ID: ${customDocId}) sudah terdaftar di database dengan status "${existingData.status.replace('_', ' ').toUpperCase()}".`
      );
    }
  }

  // 2. Cek apakah sudah ada tagihan/pembayaran aktif untuk No. KK yang sama pada periode tersebut
  const [perumahanSnap, tagihanKkSnap, paySnap] = await Promise.all([
    getDoc(doc(db, 'perumahan', perumahanId)).catch(() => null),
    getDocs(
      query(
        collection(db, 'tagihan_iuran'),
        where('perumahan_id', '==', perumahanId),
        limit(500)
      )
    ),
    getDocs(
      query(
        collection(db, 'perumahan', perumahanId, 'pembayaran_iuran'),
        where('perumahan_id', '==', perumahanId),
        limit(200)
      )
    ),
  ]);

  const duplicateTagihanKk = tagihanKkSnap.docs.find((d) => {
    const t = d.data() as TagihanIuran;
    if (t.is_susulan || t.pos_id) return false;
    const tNoKk = (t.no_kk || t.warga_id || t.no_rumah || '').trim().toLowerCase();
    return (
      t.perumahan_id === perumahanId &&
      t.periode_bulan === periodeBulan &&
      t.status !== 'dibatalkan' &&
      t.status !== 'ditolak' &&
      (d.id === customDocId || tNoKk === effectiveNoKk.toLowerCase())
    );
  });

  if (duplicateTagihanKk) {
    const tData = duplicateTagihanKk.data() as TagihanIuran;
    throw new Error(
      `Peringatan: Tagihan untuk No. KK ${effectiveNoKk} - ${payload.nama_warga} (${payload.no_rumah}) pada bulan ${periodeLabel} sudah terdaftar di database dengan status "${tData.status.replace('_', ' ').toUpperCase()}".`
    );
  }

  const duplicatePayment = paySnap.docs.find((d) => {
    const p = d.data() as PembayaranIuran;
    if (p.is_susulan || p.pos_id) return false;
    const pNoKk = (p.no_kk || p.uid_warga || p.no_rumah || '').trim().toLowerCase();
    return (
      p.perumahan_id === perumahanId &&
      p.tipe === 'rutin' &&
      p.periode_bulan === payload.bulan &&
      p.periode_tahun === payload.tahun &&
      (p.status === 'lunas' || p.status === 'menunggu_verifikasi') &&
      (p.uid_warga === cleanNoKk || p.id === customDocId || pNoKk === effectiveNoKk.toLowerCase())
    );
  });

  if (duplicatePayment) {
    const pData = duplicatePayment.data() as PembayaranIuran;
    throw new Error(
      `Peringatan: Tagihan untuk No. KK ${effectiveNoKk} - ${payload.nama_warga} (${payload.no_rumah}) pada bulan ${periodeLabel} sudah terdaftar di database dengan status "${pData.status.replace('_', ' ').toUpperCase()}".`
    );
  }

  const initialStatus = payload.status || 'belum_bayar';
  const nominalVal = Number(payload.nominal);
  const perumahanData = perumahanSnap?.exists()
    ? (perumahanSnap.data() as Perumahan)
    : undefined;
  const activePosItems =
    payload.rincian_pos && payload.rincian_pos.length > 0
      ? payload.rincian_pos
      : perumahanData?.pos_iuran_rutin || [];
  const snapshotRincianPos = sanitizeRincianPosSnapshot(activePosItems, nominalVal);
  const ketText = (payload.keterangan || `Iuran Rutin ${periodeLabel}`).trim();
  const actorUid = payload.created_by_uid || auditActor?.uid || 'system';
  const actorNama = payload.created_by_nama || auditActor?.nama || 'Pengurus';

  try {
    let kasDocId = '';
    if (initialStatus === 'lunas') {
      const kasRef = doc(collection(db, 'perumahan', perumahanId, 'transaksi_kas'));
      kasDocId = kasRef.id;
      await setDoc(kasRef, {
        jenis: 'masuk',
        kategori: 'Iuran Tunai Warga',
        keterangan: `Tunai: ${payload.nama_warga} (${payload.no_rumah} / KK ${effectiveNoKk}) periode ${payload.bulan}/${payload.tahun}`,
        nominal: nominalVal,
        sumber: 'iuran_otomatis',
        status: 'sah',
        created_by_uid: actorUid,
        created_by_nama: actorNama,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      });

      const payRef = doc(db, 'perumahan', perumahanId, 'pembayaran_iuran', customDocId);
      await setDoc(payRef, {
        perumahan_id: perumahanId,
        batch_id: `single_${customDocId}`,
        uid_warga: cleanNoKk,
        nama_warga: payload.nama_warga.trim(),
        no_rumah: payload.no_rumah.trim(),
        no_kk: effectiveNoKk,
        tipe: 'rutin',
        tagihan_id: customDocId,
        periode_bulan: payload.bulan,
        periode_tahun: payload.tahun,
        nominal: nominalVal,
        total_nominal: nominalVal,
        rincian_pos: snapshotRincianPos,
        metode: 'tunai',
        status: 'lunas',
        verified_by: actorUid,
        kas_id: kasDocId,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      });
    }

    // Simpan ke koleksi tagihan_iuran menggunakan setDoc dengan customDocId deterministik ${perumahan_id}_${no_kk}_${periode_bulan}
    await setDoc(doc(db, 'tagihan_iuran', customDocId), {
      perumahan_id: perumahanId,
      warga_id: cleanNoKk,
      uid_warga: cleanNoKk,
      nama_warga: payload.nama_warga.trim(),
      no_rumah: payload.no_rumah.trim(),
      no_kk: effectiveNoKk,
      periode_bulan: periodeBulan,
      bulan: payload.bulan,
      tahun: payload.tahun,
      nominal: nominalVal,
      total_nominal: nominalVal,
      rincian_pos: snapshotRincianPos,
      tipe: 'rutin',
      keterangan: ketText,
      status: initialStatus,
      metode: initialStatus === 'lunas' ? 'tunai' : 'belum_dipilih',
      ...(initialStatus === 'lunas'
        ? {
            verified_by: actorUid,
            kas_id: kasDocId,
          }
        : {}),
      created_by_uid: actorUid,
      created_by_nama: actorNama,
      created_at: serverTimestamp(),
      updated_at: serverTimestamp(),
    });

    await recordAdminActivity(perumahanId, auditActor, {
      kategori: 'Tagihan & Iuran',
      jenis_aktivitas: 'Tambah Tagihan Iuran (Satuan)',
      detail: `Membuat tagihan iuran satuan (ID: ${customDocId}) untuk KK ${effectiveNoKk} - ${payload.nama_warga} (${payload.no_rumah}) periode ${periodeLabel} sebesar Rp${nominalVal.toLocaleString('id-ID')} [Status: ${initialStatus}] pada perumahan ${perumahanId}`,
      target_info: `${customDocId}`,
    });

    return {
      id: customDocId,
      docId: customDocId,
      periodeBulan,
      nama_warga: payload.nama_warga.trim(),
      no_rumah: payload.no_rumah.trim(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `tagihan_iuran/${customDocId}`);
  }
}

/**
 * Super Admin / Pengurus: Edit dokumen tagihan_iuran (nominal, periode bulan/tahun, keterangan, status)
 * sekaligus menyinkronkan subkoleksi pembayaran_iuran dan transaksi_kas serta mencatat Log Aktivitas Admin.
 */
export async function updateSuperAdminTagihanIuran(
  perumahanId: string,
  existingTagihan: TagihanIuran,
  updates: {
    nominal: number;
    bulan: number;
    tahun: number;
    keterangan: string;
    status: 'belum_bayar' | 'menunggu_verifikasi' | 'lunas';
    rincian_pos?: RincianPosSnapshotItem[];
  },
  auditActor?: AdminAuditActor
): Promise<void> {
  if (!perumahanId || perumahanId === 'global_admin') {
    throw new Error('ID Perumahan tidak valid untuk mengedit tagihan.');
  }
  const nextNominal = Math.max(0, Number(updates.nominal || 0));
  const nextBulan = Math.min(12, Math.max(1, Number(updates.bulan || existingTagihan.bulan)));
  const nextTahun = Math.min(2100, Math.max(2020, Number(updates.tahun || existingTagihan.tahun)));
  const nextPeriodeBulan = formatPeriodeBulan(nextTahun, nextBulan);
  const nextKeterangan =
    (updates.keterangan || '').trim().slice(0, 300) ||
    `Iuran Rutin ${NAMA_BULAN_ID[nextBulan - 1]} ${nextTahun}`;
  const nextStatus = updates.status;
  const actorUid = (auditActor?.uid || 'super_admin').trim().slice(0, 128) || 'super_admin';
  const actorNama = (auditActor?.nama || 'Super Admin').trim().slice(0, 120) || 'Super Admin';

  const snapshotRincian =
    updates.rincian_pos && updates.rincian_pos.length > 0
      ? sanitizeRincianPosSnapshot(updates.rincian_pos, nextNominal)
      : existingTagihan.rincian_pos && existingTagihan.rincian_pos.length > 0
      ? existingTagihan.rincian_pos.slice(0, 50)
      : sanitizeRincianPosSnapshot([], nextNominal);

  const tagihanRef = doc(db, 'tagihan_iuran', existingTagihan.id);
  const payRef = doc(db, 'perumahan', perumahanId, 'pembayaran_iuran', existingTagihan.id);

  let activeOp: OperationType = OperationType.UPDATE;
  let activePath = `tagihan_iuran/${existingTagihan.id}`;

  try {
    activeOp = OperationType.GET;
    activePath = `tagihan_iuran/${existingTagihan.id}`;
    const [tagihanSnap, paySnap] = await Promise.all([getDoc(tagihanRef), getDoc(payRef)]);
    const currentTagihan = tagihanSnap.exists()
      ? (tagihanSnap.data() as TagihanIuran)
      : existingTagihan;
    const currentPay = paySnap.exists() ? (paySnap.data() as PembayaranIuran) : undefined;

    const safeNamaWarga =
      (currentTagihan.nama_warga || existingTagihan.nama_warga || 'Warga').trim().slice(0, 120) ||
      'Warga';
    const safeNoRumah =
      (currentTagihan.no_rumah || existingTagihan.no_rumah || '-').trim().slice(0, 40) || '-';
    const safeNoKk = (currentTagihan.no_kk || '').trim().slice(0, 128);
    const safeWargaId =
      (
        currentTagihan.warga_id ||
        sanitizeTagihanIdSegment(safeNoKk || safeNoRumah || existingTagihan.id)
      )
        .trim()
        .slice(0, 128) || 'warga';
    const safeUidWarga =
      (currentTagihan.uid_warga || safeWargaId).trim().slice(0, 128) || safeWargaId;

    let resolvedKasId = currentTagihan.kas_id || currentPay?.kas_id || '';

    // Apabila status diubah menjadi 'lunas' dan belum memiliki transaksi_kas, buat transaksi_kas otomatis
    if (nextStatus === 'lunas' && !resolvedKasId && nextNominal > 0) {
      const kasRef = doc(collection(db, 'perumahan', perumahanId, 'transaksi_kas'));
      resolvedKasId = kasRef.id;
      activeOp = OperationType.CREATE;
      activePath = `perumahan/${perumahanId}/transaksi_kas/${kasRef.id}`;
      await setDoc(kasRef, {
        jenis: 'masuk',
        kategori:
          currentTagihan.tipe === 'sekali_bayar' ? 'Iuran Sekali Bayar' : 'Iuran Bulanan Warga',
        keterangan: `Pembayaran ${safeNamaWarga} (${safeNoRumah}) periode ${nextBulan}/${nextTahun}`.slice(
          0,
          300
        ),
        nominal: nextNominal,
        sumber: 'iuran_otomatis',
        status: 'sah',
        created_by_uid: actorUid,
        created_by_nama: actorNama,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      });
    } else if (nextStatus === 'lunas' && resolvedKasId && nextNominal > 0) {
      // Sinkronkan nominal di transaksi_kas apabila dokumen kas ada dan masih sah
      const kasRef = doc(db, 'perumahan', perumahanId, 'transaksi_kas', resolvedKasId);
      const kasSnap = await getDoc(kasRef).catch(() => null);
      if (kasSnap && kasSnap.exists() && kasSnap.data().status === 'sah') {
        await updateDoc(kasRef, {
          jenis: kasSnap.data().jenis || 'masuk',
          kategori: kasSnap.data().kategori || 'Iuran Bulanan Warga',
          keterangan: `Pembayaran ${safeNamaWarga} (${safeNoRumah}) periode ${nextBulan}/${nextTahun}`.slice(
            0,
            300
          ),
          nominal: nextNominal,
          updated_at: serverTimestamp(),
        }).catch(() => null);
      }
    } else if (nextStatus !== 'lunas' && resolvedKasId) {
      // Apabila sebelumnya lunas lalu diubah menjadi belum_bayar / menunggu_verifikasi, batalkan transaksi_kas terkait
      const kasRef = doc(db, 'perumahan', perumahanId, 'transaksi_kas', resolvedKasId);
      const kasSnap = await getDoc(kasRef).catch(() => null);
      if (kasSnap && kasSnap.exists() && kasSnap.data().status === 'sah') {
        await updateDoc(kasRef, {
          status: 'dibatalkan',
          alasan_batal: `Status tagihan diubah menjadi ${nextStatus} oleh ${actorNama}`.slice(
            0,
            300
          ),
          dibatalkan_oleh: actorNama,
          updated_at: serverTimestamp(),
        }).catch(() => null);
      }
      resolvedKasId = '';
    }

    const updatedTagihanDoc: Record<string, unknown> = {
      perumahan_id: perumahanId,
      warga_id: safeWargaId,
      uid_warga: safeUidWarga,
      nama_warga: safeNamaWarga,
      no_rumah: safeNoRumah,
      ...(safeNoKk ? { no_kk: safeNoKk } : {}),
      periode_bulan: nextPeriodeBulan,
      bulan: nextBulan,
      tahun: nextTahun,
      nominal: nextNominal,
      total_nominal: nextNominal,
      rincian_pos: snapshotRincian,
      ...(currentTagihan.pos_id ? { pos_id: String(currentTagihan.pos_id).slice(0, 128) } : {}),
      ...(currentTagihan.is_susulan ? { is_susulan: true } : {}),
      tipe: currentTagihan.tipe || 'rutin',
      keterangan: nextKeterangan,
      status: nextStatus,
      metode:
        nextStatus === 'lunas'
          ? currentTagihan.metode && currentTagihan.metode !== 'belum_dipilih'
            ? currentTagihan.metode
            : 'tunai'
          : currentTagihan.metode || 'belum_dipilih',
      ...(currentTagihan.bukti_url ? { bukti_url: currentTagihan.bukti_url } : {}),
      ...(currentTagihan.batch_id
        ? { batch_id: String(currentTagihan.batch_id).slice(0, 128) }
        : {}),
      ...(nextStatus === 'lunas' && resolvedKasId
        ? { kas_id: String(resolvedKasId).slice(0, 128) }
        : {}),
      ...(nextStatus === 'lunas' ? { verified_by: actorUid } : {}),
      ...(currentTagihan.created_by_uid
        ? { created_by_uid: String(currentTagihan.created_by_uid).slice(0, 128) }
        : {}),
      ...(currentTagihan.created_by_nama
        ? { created_by_nama: String(currentTagihan.created_by_nama).slice(0, 120) }
        : {}),
      created_at:
        tagihanSnap.exists() && currentTagihan.created_at
          ? currentTagihan.created_at
          : serverTimestamp(),
      updated_at: serverTimestamp(),
    };

    activeOp = tagihanSnap.exists() ? OperationType.UPDATE : OperationType.CREATE;
    activePath = `tagihan_iuran/${existingTagihan.id}`;
    await setDoc(tagihanRef, updatedTagihanDoc);

    // Sinkronkan juga dokumen pembayaran_iuran jika sudah ada atau jika status menjadi lunas / menunggu_verifikasi
    if (paySnap.exists() || nextStatus === 'lunas' || nextStatus === 'menunggu_verifikasi') {
      const safePayBatchId = (
        currentPay?.batch_id ||
        currentTagihan.batch_id ||
        `cms_${existingTagihan.id}`
      ).slice(0, 128);
      const safePayUidWarga = (currentPay?.uid_warga || safeUidWarga).trim().slice(0, 128);
      const payPayload: Record<string, unknown> = {
        perumahan_id: perumahanId,
        batch_id: safePayBatchId,
        uid_warga: safePayUidWarga,
        nama_warga: safeNamaWarga,
        no_rumah: safeNoRumah,
        ...(safeNoKk ? { no_kk: safeNoKk } : {}),
        tipe: currentTagihan.tipe || 'rutin',
        tagihan_id: existingTagihan.id.slice(0, 128),
        periode_bulan: nextBulan,
        periode_tahun: nextTahun,
        nominal: nextNominal,
        total_nominal: nextNominal,
        rincian_pos: snapshotRincian,
        ...(currentTagihan.pos_id ? { pos_id: String(currentTagihan.pos_id).slice(0, 128) } : {}),
        ...(currentTagihan.is_susulan ? { is_susulan: true } : {}),
        metode:
          nextStatus === 'lunas'
            ? currentPay?.metode && currentPay.metode !== 'belum_dipilih'
              ? currentPay.metode
              : 'tunai'
            : currentPay?.metode || 'belum_dipilih',
        ...(currentPay?.bukti_url || currentTagihan.bukti_url
          ? { bukti_url: currentPay?.bukti_url || currentTagihan.bukti_url }
          : {}),
        status: nextStatus,
        ...(nextStatus === 'lunas' ? { verified_by: actorUid } : {}),
        ...(nextStatus === 'lunas' && resolvedKasId
          ? { kas_id: String(resolvedKasId).slice(0, 128) }
          : {}),
        created_at:
          paySnap.exists() && currentPay?.created_at
            ? currentPay.created_at
            : serverTimestamp(),
        updated_at: serverTimestamp(),
      };
      activeOp = paySnap.exists() ? OperationType.UPDATE : OperationType.CREATE;
      activePath = `perumahan/${perumahanId}/pembayaran_iuran/${existingTagihan.id}`;
      await setDoc(payRef, payPayload);
    }

    await recordAdminActivity(perumahanId, auditActor, {
      kategori: 'Tagihan & Iuran',
      jenis_aktivitas: 'Edit Tagihan Iuran (CMS Super Admin)',
      detail: `Mengubah tagihan ${safeNamaWarga} (${safeNoRumah} / KK ${safeNoKk || '-'}) ID: ${existingTagihan.id} menjadi periode ${nextPeriodeBulan}, nominal Rp${nextNominal.toLocaleString('id-ID')}, status: ${nextStatus.toUpperCase()}`,
      target_info: existingTagihan.id,
    });
  } catch (error) {
    handleFirestoreError(error, activeOp, activePath);
  }
}

/**
 * Super Admin: Hapus dokumen tagihan_iuran beserta dokumen pembayaran_iuran terkait
 * (dan batalkan/hapus transaksi_kas terkait bila ada), lalu catat ke Log Aktivitas Admin.
 */
export async function deleteSuperAdminTagihanIuran(
  perumahanId: string,
  tagihan: TagihanIuran,
  auditActor?: AdminAuditActor
): Promise<void> {
  if (!perumahanId || perumahanId === 'global_admin') {
    throw new Error('ID Perumahan tidak valid untuk menghapus tagihan.');
  }
  const tagihanRef = doc(db, 'tagihan_iuran', tagihan.id);
  const payRef = doc(db, 'perumahan', perumahanId, 'pembayaran_iuran', tagihan.id);
  const actorNama = auditActor?.nama || 'Super Admin';

  try {
    const paySnap = await getDoc(payRef).catch(() => null);
    const kasId = tagihan.kas_id || (paySnap?.exists() ? (paySnap.data() as PembayaranIuran).kas_id : '');

    if (kasId) {
      const kasRef = doc(db, 'perumahan', perumahanId, 'transaksi_kas', kasId);
      const kasSnap = await getDoc(kasRef).catch(() => null);
      if (kasSnap && kasSnap.exists() && kasSnap.data().status === 'sah') {
        await updateDoc(kasRef, {
          status: 'dibatalkan',
          alasan_batal: `Tagihan ${tagihan.id} dihapus oleh ${actorNama}`,
          dibatalkan_oleh: actorNama,
          updated_at: serverTimestamp(),
        }).catch(() => null);
      }
    }

    if (paySnap && paySnap.exists()) {
      await deleteDoc(payRef);
    }

    await deleteDoc(tagihanRef);

    await recordAdminActivity(perumahanId, auditActor, {
      kategori: 'Tagihan & Iuran',
      jenis_aktivitas: 'Hapus Tagihan Iuran (CMS Super Admin)',
      detail: `Menghapus dokumen tagihan iuran (ID: ${tagihan.id}) milik ${tagihan.nama_warga} (${tagihan.no_rumah} / KK ${tagihan.no_kk || '-'}) periode ${tagihan.periode_bulan} senilai Rp${Number(tagihan.total_nominal ?? tagihan.nominal ?? 0).toLocaleString('id-ID')} pada perumahan ${perumahanId}`,
      target_info: tagihan.id,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `tagihan_iuran/${tagihan.id}`);
  }
}

/**
 * Generate Tagihan Massal 1 Bulan (Level Rumah Tangga: 1 Tagihan per No. KK & Isolasi Ketat per perumahan_id):
 * - Mengelompokkan warga aktif berdasarkan No. KK (no_kk) unik di dalam perumahan_id
 * - Menggunakan setDoc(doc(db, 'tagihan_iuran', customDocId), data) dengan format ID: ${perumahan_id}_${no_kk}_${periode_bulan}
 * - Memastikan setiap No. KK hanya menerima 1 tagihan per bulan (tidak berlipat ganda meskipun 1 KK memiliki banyak akun keluarga)
 * - Melewati (skip) No. KK yang sudah memiliki tagihan pada periode tersebut
 */
export async function generateMassalTagihanIuran(
  perumahanId: string,
  payload: {
    bulan: number;
    tahun: number;
    nominal: number;
    rincian_pos?: RincianPosSnapshotItem[];
    keterangan?: string;
    perbarui_belum_bayar?: boolean;
    created_by_uid?: string;
    created_by_nama?: string;
  },
  auditActor?: AdminAuditActor
): Promise<{
  createdCount: number;
  updatedCount: number;
  skippedCount: number;
  totalActive: number;
  periodeBulan: string;
  message: string;
}> {
  if (!perumahanId || perumahanId === 'global_admin') {
    throw new Error('ID Perumahan tidak valid untuk proses generate tagihan.');
  }
  const nominalVal = Number(payload.nominal);
  if (nominalVal <= 0) {
    throw new Error(
      'Nominal tagihan bulanan harus lebih dari Rp 0. Silakan isi nominal iuran atau atur tarif di menu Pengaturan.'
    );
  }

  const periodeBulan = formatPeriodeBulan(payload.tahun, payload.bulan);
  const periodeLabel = `${NAMA_BULAN_ID[payload.bulan - 1]} ${payload.tahun}`;
  const ketText = (payload.keterangan || `Tagihan Iuran Bulanan ${periodeLabel}`).trim();
  const actorUid = payload.created_by_uid || auditActor?.uid || 'system';
  const actorNama = payload.created_by_nama || auditActor?.nama || 'Pengurus';

  // 1. Baca dokumen perumahan (untuk snapshot rincian_pos aktif), daftar warga, PII, & catatan tagihan
  const [perumahanSnap, usersSnap, invitesSnap, piiSnap, existingTagihanSnap, existingPaySnap] =
    await Promise.all([
      getDoc(doc(db, 'perumahan', perumahanId)).catch(() => null),
      getDocs(
        query(
          collection(db, 'perumahan', perumahanId, 'users'),
          where('perumahan_id', '==', perumahanId),
          limit(500)
        )
      ),
      getDocs(
        query(
          collection(db, 'invited_warga'),
          where('perumahan_id', '==', perumahanId),
          limit(500)
        )
      ),
      getDocs(collection(db, 'perumahan', perumahanId, 'users_pii')).catch(() => null),
      getDocs(
        query(
          collection(db, 'tagihan_iuran'),
          where('perumahan_id', '==', perumahanId),
          limit(1000)
        )
      ),
      getDocs(
        query(
          collection(db, 'perumahan', perumahanId, 'pembayaran_iuran'),
          where('perumahan_id', '==', perumahanId),
          limit(500)
        )
      ),
    ]);

  const perumahanData = perumahanSnap?.exists()
    ? (perumahanSnap.data() as Perumahan)
    : undefined;
  const activePosItems =
    payload.rincian_pos && payload.rincian_pos.length > 0
      ? payload.rincian_pos
      : perumahanData?.pos_iuran_rutin || [];
  let snapshotRincianPos = sanitizeRincianPosSnapshot(activePosItems, nominalVal);
  const sumSnapshotPos = snapshotRincianPos.reduce(
    (sum, item) => sum + Number(item.nominal || 0),
    0
  );
  if (nominalVal > 0 && sumSnapshotPos !== nominalVal && !(payload.rincian_pos && payload.rincian_pos.length > 0)) {
    if (snapshotRincianPos.length > 0 && nominalVal > sumSnapshotPos) {
      snapshotRincianPos = [
        ...snapshotRincianPos,
        {
          id: 'penyesuaian_tarif',
          nama: 'Penyesuaian Tarif Rutin',
          nominal: nominalVal - sumSnapshotPos,
        },
      ];
    } else {
      snapshotRincianPos = sanitizeRincianPosSnapshot([], nominalVal);
    }
  }
  const totalNominalVal = nominalVal > 0 ? nominalVal : sumSnapshotPos;

  const usersList = usersSnap.docs
    .map((d) => d.data() as WargaDirectoryUser)
    .filter((u) => u.perumahan_id === perumahanId);
  const invitesList = invitesSnap.docs
    .map((d) => ({ id: d.id, ...(d.data() as Omit<InvitedWarga, 'id'>) }))
    .filter((inv) => inv.perumahan_id === perumahanId);
  const piiMap: Record<string, WargaPrivatePii> = {};
  if (piiSnap) {
    piiSnap.forEach((d) => {
      piiMap[d.id] = d.data() as WargaPrivatePii;
    });
  }

  // Kelompokkan warga aktif berdasarkan No. KK unik (1 entri per No. KK)
  const activeKkHouseholds = buildActiveWargaListForIuran(
    perumahanId,
    usersList,
    invitesList,
    piiMap
  );
  if (activeKkHouseholds.length === 0) {
    return {
      createdCount: 0,
      updatedCount: 0,
      skippedCount: 0,
      totalActive: 0,
      periodeBulan,
      message: 'Belum ada Kepala Keluarga (No. KK) aktif yang terdaftar pada perumahan ini.',
    };
  }

  // 2. Kumpulkan seluruh tagihan & pembayaran utama pada perumahan_id dan periode_bulan tersebut
  const periodTagihanDocs = existingTagihanSnap.docs
    .map((d) => ({ id: d.id, data: d.data() as TagihanIuran }))
    .filter(
      ({ data: t }) =>
        !t.is_susulan &&
        !t.pos_id &&
        t.perumahan_id === perumahanId &&
        (t.periode_bulan === periodeBulan ||
          (t.bulan === payload.bulan && t.tahun === payload.tahun)) &&
        t.status !== 'dibatalkan' &&
        t.status !== 'ditolak'
    );

  const periodPayDocs = existingPaySnap.docs
    .map((d) => ({ id: d.id, data: d.data() as PembayaranIuran }))
    .filter(
      ({ data: p }) =>
        !p.is_susulan &&
        !p.pos_id &&
        p.perumahan_id === perumahanId &&
        p.tipe === 'rutin' &&
        p.periode_bulan === payload.bulan &&
        p.periode_tahun === payload.tahun &&
        (p.status === 'lunas' || p.status === 'menunggu_verifikasi' || p.status === 'belum_bayar')
    );

  let createdCount = 0;
  let updatedCount = 0;
  let skippedCount = 0;
  const processedDocIds = new Set<string>();

  // 3. Proses 1 tagihan per No. KK unik dengan ID deterministik ${perumahan_id}_${no_kk}_${periode_bulan}
  for (const w of activeKkHouseholds) {
    const effectiveNoKk = (w.no_kk && w.no_kk !== '-' ? w.no_kk : w.no_rumah || w.uid).trim();
    const cleanNoKk = sanitizeTagihanIdSegment(effectiveNoKk);
    const customDocId = buildTagihanDocId(perumahanId, cleanNoKk, periodeBulan);
    const normalizedKk = effectiveNoKk.toLowerCase();
    const cleanUid = sanitizeTagihanIdSegment(w.uid);
    const normalizedRumah = (w.no_rumah || '').trim().toLowerCase();

    const householdMemberUids = new Set<string>([w.uid]);
    for (const u of usersList) {
      if (u.is_deleted || u.status_hunian !== 'aktif') continue;
      const uPiiKk = (u.no_kk || piiMap[u.uid]?.no_kk || u.no_rumah || '').trim().toLowerCase();
      const uRumah = (u.no_rumah || '').trim().toLowerCase();
      if (
        (normalizedKk && uPiiKk && uPiiKk === normalizedKk) ||
        (normalizedRumah && normalizedRumah !== '-' && uRumah === normalizedRumah)
      ) {
        householdMemberUids.add(u.uid);
      }
    }

    const matchingTagihan = periodTagihanDocs.filter(({ id, data: t }) => {
      if (id === customDocId) return true;
      const tWargaSeg = sanitizeTagihanIdSegment(t.warga_id || '');
      const tUidSeg = sanitizeTagihanIdSegment(t.uid_warga || '');
      if (
        (tWargaSeg && (tWargaSeg === cleanNoKk || tWargaSeg === cleanUid)) ||
        (tUidSeg && (tUidSeg === cleanNoKk || tUidSeg === cleanUid)) ||
        householdMemberUids.has(t.uid_warga || '') ||
        householdMemberUids.has(t.warga_id || '')
      ) {
        return true;
      }
      const tNoKk = (t.no_kk || '').trim().toLowerCase();
      if (normalizedKk && tNoKk && tNoKk !== '-' && tNoKk === normalizedKk) return true;
      if (
        normalizedRumah &&
        normalizedRumah !== '-' &&
        (t.no_rumah || '').trim().toLowerCase() === normalizedRumah &&
        (!tNoKk || tNoKk === '-' || tNoKk === normalizedRumah)
      ) {
        return true;
      }
      return false;
    });

    const matchingPay = periodPayDocs.filter(({ id, data: p }) => {
      if (id === customDocId) return true;
      if (matchingTagihan.some((mt) => mt.id === p.tagihan_id || mt.id === id)) return true;
      const pUidSeg = sanitizeTagihanIdSegment(p.uid_warga || '');
      if (
        householdMemberUids.has(p.uid_warga || '') ||
        (pUidSeg && (pUidSeg === cleanNoKk || pUidSeg === cleanUid))
      ) {
        return true;
      }
      const pNoKk = (p.no_kk || '').trim().toLowerCase();
      if (normalizedKk && pNoKk && pNoKk !== '-' && pNoKk === normalizedKk) return true;
      if (
        normalizedRumah &&
        normalizedRumah !== '-' &&
        (p.no_rumah || '').trim().toLowerCase() === normalizedRumah &&
        (!pNoKk || pNoKk === '-' || pNoKk === normalizedRumah)
      ) {
        return true;
      }
      return false;
    });

    const isProtected =
      matchingTagihan.some(
        (t) => t.data.status === 'lunas' || t.data.status === 'menunggu_verifikasi'
      ) ||
      matchingPay.some(
        (p) => p.data.status === 'lunas' || p.data.status === 'menunggu_verifikasi'
      );

    if (isProtected) {
      skippedCount += 1;
      continue;
    }

    if (matchingTagihan.length > 0 || matchingPay.length > 0) {
      if (payload.perbarui_belum_bayar) {
        try {
          for (const td of matchingTagihan) {
            if (td.data.status === 'belum_bayar') {
              await updateDoc(doc(db, 'tagihan_iuran', td.id), {
                nominal: totalNominalVal,
                total_nominal: totalNominalVal,
                rincian_pos: snapshotRincianPos,
                keterangan: ketText,
                updated_at: serverTimestamp(),
              });
            }
          }
          for (const pd of matchingPay) {
            if (pd.data.status === 'belum_bayar') {
              await updateDoc(doc(db, 'perumahan', perumahanId, 'pembayaran_iuran', pd.id), {
                nominal: totalNominalVal,
                total_nominal: totalNominalVal,
                rincian_pos: snapshotRincianPos,
                updated_at: serverTimestamp(),
              });
            }
          }
          updatedCount += 1;
        } catch (error) {
          handleFirestoreError(
            error,
            OperationType.UPDATE,
            `tagihan_iuran/${matchingTagihan[0]?.id || customDocId}`
          );
        }
      } else {
        skippedCount += 1;
      }
      continue;
    }

    if (processedDocIds.has(customDocId)) {
      skippedCount += 1;
      continue;
    }

    try {
      await setDoc(doc(db, 'tagihan_iuran', customDocId), {
        perumahan_id: perumahanId,
        warga_id: cleanNoKk,
        uid_warga: cleanNoKk,
        nama_warga: w.nama.trim(),
        no_rumah: (w.no_rumah || '-').trim(),
        no_kk: effectiveNoKk,
        periode_bulan: periodeBulan,
        bulan: payload.bulan,
        tahun: payload.tahun,
        nominal: totalNominalVal,
        total_nominal: totalNominalVal,
        rincian_pos: snapshotRincianPos,
        tipe: 'rutin',
        keterangan: ketText,
        status: 'belum_bayar',
        metode: 'belum_dipilih',
        created_by_uid: actorUid,
        created_by_nama: actorNama,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      });

      processedDocIds.add(customDocId);
      createdCount += 1;
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `tagihan_iuran/${customDocId}`);
    }
  }

  const posNamesSummary = snapshotRincianPos
    .map((p) => `${p.nama} (Rp${Number(p.nominal).toLocaleString('id-ID')})`)
    .join(' + ');

  let summaryMessage = '';
  if (createdCount === 0 && updatedCount === 0 && skippedCount > 0) {
    summaryMessage = `Semua Kepala Keluarga (No. KK) aktif di perumahan ini sudah memiliki tagihan untuk bulan tersebut (${skippedCount} KK dilewati & dilindungi tanpa perubahan tarif).`;
  } else {
    const parts: string[] = [];
    if (createdCount > 0) parts.push(`${createdCount} tagihan baru dibuat`);
    if (updatedCount > 0) parts.push(`${updatedCount} tagihan belum bayar diperbarui ke tarif baru`);
    if (skippedCount > 0) parts.push(`${skippedCount} KK sudah lunas/menunggu verifikasi tetap dilindungi`);
    summaryMessage = `${parts.join(', ')} dengan snapshot rincian pos [${posNamesSummary}].`;
  }

  // 4. Catat ke dalam Log Aktivitas Admin lengkap dengan perumahan_id
  await recordAdminActivity(perumahanId, auditActor, {
    kategori: 'Tagihan & Iuran',
    jenis_aktivitas: 'Generate Tagihan Massal 1 Bulan',
    detail: `Generate Tagihan Massal periode ${periodeLabel} (${periodeBulan}) pada perumahan_id "${perumahanId}" (Total Rp${totalNominalVal.toLocaleString('id-ID')} · Snapshot Pos: ${posNamesSummary}): ${summaryMessage}`,
    target_info: `${perumahanId} (${periodeBulan})`,
  });

  return {
    createdCount,
    updatedCount,
    skippedCount,
    totalActive: activeKkHouseholds.length,
    periodeBulan,
    message: summaryMessage,
  };
}

/**
 * Terbitkan Tagihan Susulan Bulan Berjalan untuk Pos Iuran Rutin Baru:
 * - Menggunakan ID deterministik anti-dobel: ${perumahan_id}_${no_kk}_${periode_bulan}_${pos_id}
 * - Tidak mengubah tagihan bulanan utama yang sudah terbit
 * - Melewati (skip) No. KK apabila tagihan utamanya bulan ini sudah memuat pos tersebut di rincian_pos
 *   atau apabila tagihan susulan untuk pos tersebut sudah pernah diterbitkan
 */
export async function generateTagihanSusulanPosRutin(
  perumahanId: string,
  payload: {
    pos_id: string;
    nama_pos: string;
    nominal: number;
    bulan?: number;
    tahun?: number;
    created_by_uid?: string;
    created_by_nama?: string;
  },
  auditActor?: AdminAuditActor
): Promise<{
  createdCount: number;
  skippedCount: number;
  totalActive: number;
  periodeBulan: string;
  message: string;
}> {
  if (!perumahanId || perumahanId === 'global_admin') {
    throw new Error('ID Perumahan tidak valid untuk menerbitkan tagihan susulan.');
  }
  const nominalVal = Number(payload.nominal);
  if (nominalVal <= 0) {
    throw new Error('Nominal pos iuran susulan harus lebih dari Rp 0.');
  }
  const cleanPosNama = (payload.nama_pos || '').trim();
  const cleanPosIdRaw = (payload.pos_id || cleanPosNama).trim();
  if (!cleanPosNama || !cleanPosIdRaw) {
    throw new Error('Identitas pos iuran rutin baru tidak lengkap.');
  }

  const now = new Date();
  const bulan = payload.bulan || now.getMonth() + 1;
  const tahun = payload.tahun || now.getFullYear();
  const periodeBulan = formatPeriodeBulan(tahun, bulan);
  const periodeLabel = `${NAMA_BULAN_ID[bulan - 1]} ${tahun}`;
  const actorUid = payload.created_by_uid || auditActor?.uid || 'system';
  const actorNama = payload.created_by_nama || auditActor?.nama || 'Pengurus';

  const [usersSnap, invitesSnap, piiSnap, existingTagihanSnap, existingPaySnap] =
    await Promise.all([
      getDocs(
        query(
          collection(db, 'perumahan', perumahanId, 'users'),
          where('perumahan_id', '==', perumahanId),
          limit(500)
        )
      ),
      getDocs(
        query(
          collection(db, 'invited_warga'),
          where('perumahan_id', '==', perumahanId),
          limit(500)
        )
      ),
      getDocs(collection(db, 'perumahan', perumahanId, 'users_pii')).catch(() => null),
      getDocs(
        query(
          collection(db, 'tagihan_iuran'),
          where('perumahan_id', '==', perumahanId),
          limit(1000)
        )
      ),
      getDocs(
        query(
          collection(db, 'perumahan', perumahanId, 'pembayaran_iuran'),
          where('perumahan_id', '==', perumahanId),
          limit(500)
        )
      ),
    ]);

  const usersList = usersSnap.docs
    .map((d) => d.data() as WargaDirectoryUser)
    .filter((u) => u.perumahan_id === perumahanId);
  const invitesList = invitesSnap.docs
    .map((d) => ({ id: d.id, ...(d.data() as Omit<InvitedWarga, 'id'>) }))
    .filter((inv) => inv.perumahan_id === perumahanId);
  const piiMap: Record<string, WargaPrivatePii> = {};
  if (piiSnap) {
    piiSnap.forEach((d) => {
      piiMap[d.id] = d.data() as WargaPrivatePii;
    });
  }

  const activeKkHouseholds = buildActiveWargaListForIuran(
    perumahanId,
    usersList,
    invitesList,
    piiMap
  );
  if (activeKkHouseholds.length === 0) {
    return {
      createdCount: 0,
      skippedCount: 0,
      totalActive: 0,
      periodeBulan,
      message: 'Belum ada Kepala Keluarga (No. KK) aktif yang terdaftar pada perumahan ini.',
    };
  }

  const existingSusulanIds = new Set<string>();
  const kkAlreadyHasPosInMainBill = new Set<string>();
  const lowerPosNama = cleanPosNama.toLowerCase();

  existingTagihanSnap.docs.forEach((d) => {
    const t = d.data() as TagihanIuran;
    if (
      t.perumahan_id !== perumahanId ||
      t.periode_bulan !== periodeBulan ||
      t.status === 'dibatalkan' ||
      t.status === 'ditolak'
    ) {
      return;
    }
    existingSusulanIds.add(d.id);
    if (
      t.pos_id === cleanPosIdRaw ||
      (Array.isArray(t.rincian_pos) &&
        t.rincian_pos.some(
          (rp) =>
            (rp.id && rp.id === cleanPosIdRaw) ||
            (rp.nama && rp.nama.trim().toLowerCase() === lowerPosNama)
        ))
    ) {
      const k1 = sanitizeTagihanIdSegment(t.no_kk || t.warga_id || t.no_rumah || '');
      if (k1) kkAlreadyHasPosInMainBill.add(k1);
    }
  });

  existingPaySnap.docs.forEach((d) => {
    const p = d.data() as PembayaranIuran;
    if (
      p.perumahan_id !== perumahanId ||
      p.periode_bulan !== bulan ||
      p.periode_tahun !== tahun ||
      p.status === 'dibatalkan' ||
      p.status === 'ditolak'
    ) {
      return;
    }
    existingSusulanIds.add(d.id);
    if (
      p.pos_id === cleanPosIdRaw ||
      (Array.isArray(p.rincian_pos) &&
        p.rincian_pos.some(
          (rp) =>
            (rp.id && rp.id === cleanPosIdRaw) ||
            (rp.nama && rp.nama.trim().toLowerCase() === lowerPosNama)
        ))
    ) {
      const k1 = sanitizeTagihanIdSegment(p.no_kk || p.uid_warga || p.no_rumah || '');
      if (k1) kkAlreadyHasPosInMainBill.add(k1);
    }
  });

  let createdCount = 0;
  let skippedCount = 0;
  const snapshotItem: RincianPosSnapshotItem[] = [
    {
      id: cleanPosIdRaw.slice(0, 128),
      nama: cleanPosNama.slice(0, 120),
      nominal: nominalVal,
    },
  ];

  for (const w of activeKkHouseholds) {
    const effectiveNoKk = (w.no_kk && w.no_kk !== '-' ? w.no_kk : w.no_rumah || w.uid).trim();
    const cleanNoKk = sanitizeTagihanIdSegment(effectiveNoKk);
    const susulanDocId = buildTagihanSusulanDocId(
      perumahanId,
      cleanNoKk,
      periodeBulan,
      cleanPosIdRaw
    );

    if (
      existingSusulanIds.has(susulanDocId) ||
      kkAlreadyHasPosInMainBill.has(cleanNoKk)
    ) {
      skippedCount += 1;
      continue;
    }

    try {
      await setDoc(doc(db, 'tagihan_iuran', susulanDocId), {
        perumahan_id: perumahanId,
        warga_id: cleanNoKk,
        uid_warga: cleanNoKk,
        nama_warga: w.nama.trim().slice(0, 120) || 'Warga',
        no_rumah: (w.no_rumah || '-').trim().slice(0, 40) || '-',
        no_kk: effectiveNoKk.slice(0, 40),
        periode_bulan: periodeBulan,
        bulan,
        tahun,
        nominal: nominalVal,
        total_nominal: nominalVal,
        rincian_pos: snapshotItem,
        pos_id: cleanPosIdRaw.slice(0, 128),
        is_susulan: true,
        tipe: 'rutin',
        keterangan: `Tagihan Susulan ${cleanPosNama} (${periodeLabel})`.slice(0, 300),
        status: 'belum_bayar',
        metode: 'belum_dipilih',
        created_by_uid: actorUid,
        created_by_nama: actorNama,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      });

      existingSusulanIds.add(susulanDocId);
      createdCount += 1;
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `tagihan_iuran/${susulanDocId}`);
    }
  }

  const summaryMessage =
    createdCount === 0 && skippedCount > 0
      ? `Seluruh ${skippedCount} KK aktif sudah memiliki tagihan untuk pos "${cleanPosNama}" pada bulan ${periodeLabel} (tidak ada tagihan ganda yang dibuat).`
      : `Berhasil menerbitkan ${createdCount} Tagihan Susulan Bulan Ini untuk pos "${cleanPosNama}" (Rp${nominalVal.toLocaleString('id-ID')}) dengan ID anti-dobel \${perumahan_id}_\${no_kk}_${periodeBulan}_${sanitizeTagihanIdSegment(cleanPosIdRaw)}. ${skippedCount} KK dilewati.`;

  await recordAdminActivity(perumahanId, auditActor, {
    kategori: 'Tagihan & Iuran',
    jenis_aktivitas: 'Terbitkan Tagihan Susulan Pos Baru',
    detail: `Menerbitkan tagihan susulan bulan berjalan (${periodeLabel}) untuk pos baru "${cleanPosNama}" (Rp${nominalVal.toLocaleString('id-ID')}): ${summaryMessage}`,
    target_info: `${cleanPosNama} (${periodeBulan})`,
  });

  return {
    createdCount,
    skippedCount,
    totalActive: activeKkHouseholds.length,
    periodeBulan,
    message: summaryMessage,
  };
}

export async function submitWargaIuranProof(
  perumahanId: string,
  payload: {
    uid_warga: string;
    nama_warga: string;
    no_rumah: string;
    no_kk?: string;
    tipe: 'rutin' | 'sekali_bayar';
    tagihan_id?: string;
    pos_id?: string;
    is_susulan?: boolean;
    rincian_pos?: RincianPosSnapshotItem[];
    periode_bulan: number;
    periode_tahun: number;
    nominal: number;
    bukti_url: string;
    batch_id?: string;
  }
): Promise<void> {
  if (Number(payload.nominal) <= 0) {
    throw new Error('Nominal tagihan harus lebih dari Rp 0. Atur tarif iuran di menu Pengaturan terlebih dahulu.');
  }
  const path = `perumahan/${perumahanId}/pembayaran_iuran`;
  const rawKk = (payload.no_kk && payload.no_kk.trim() !== '-' ? payload.no_kk.trim() : '') ||
    (payload.no_rumah && payload.no_rumah.trim() !== '-' ? payload.no_rumah.trim() : '') ||
    (payload.uid_warga || '').trim();
  const effectiveNoKk = rawKk.slice(0, 40) || 'WARGA';
  const cleanNoKk = sanitizeTagihanIdSegment(effectiveNoKk);
  const batchId = (payload.batch_id || `batch_${cleanNoKk}_${Date.now()}`).slice(0, 128);
  const safeNamaWarga = (payload.nama_warga || 'Warga').trim().slice(0, 120) || 'Warga';
  const safeNoRumah = (payload.no_rumah || '-').trim().slice(0, 40) || '-';
  const safeUidWarga = (payload.uid_warga || '').trim().slice(0, 128);
  const safeNominal = Number(payload.nominal) || 0;
  const periodeBulanStr = formatPeriodeBulan(payload.periode_tahun, payload.periode_bulan);
  const customDocId =
    payload.tipe === 'rutin'
      ? payload.tagihan_id && payload.tagihan_id.startsWith(`${perumahanId}_`)
        ? payload.tagihan_id.slice(0, 128)
        : payload.pos_id
        ? buildTagihanSusulanDocId(perumahanId, cleanNoKk, periodeBulanStr, payload.pos_id)
        : buildTagihanDocId(perumahanId, cleanNoKk, periodeBulanStr)
      : buildTagihanDocId(
          perumahanId,
          cleanNoKk,
          `once-${sanitizeTagihanIdSegment(payload.tagihan_id || String(Date.now()))}`
        );

  try {
    const payRef = doc(db, 'perumahan', perumahanId, 'pembayaran_iuran', customDocId);
    const tagihanRef = doc(db, 'tagihan_iuran', customDocId);
    const [existingPaySnap, existingTagihanSnap, perumahanSnap] = await Promise.all([
      getDoc(payRef),
      payload.tipe === 'rutin' ? getDoc(tagihanRef) : Promise.resolve(null),
      payload.tipe === 'rutin'
        ? getDoc(doc(db, 'perumahan', perumahanId)).catch(() => null)
        : Promise.resolve(null),
    ]);

    const existingPayData = existingPaySnap.exists()
      ? (existingPaySnap.data() as PembayaranIuran)
      : undefined;
    const existingTagihanData =
      existingTagihanSnap && existingTagihanSnap.exists()
        ? (existingTagihanSnap.data() as TagihanIuran)
        : undefined;
    const perumahanPosList =
      perumahanSnap && perumahanSnap.exists()
        ? (perumahanSnap.data() as Perumahan).pos_iuran_rutin || []
        : [];

    const existingPayCreatedAt = existingPayData?.created_at || serverTimestamp();
    const existingTagihanCreatedAt = existingTagihanData?.created_at || serverTimestamp();

    // Pertahankan snapshot rincian_pos & total_nominal dari dokumen tagihan yang sudah terbit
    const lockedNominal =
      existingTagihanData?.total_nominal ??
      existingTagihanData?.nominal ??
      existingPayData?.total_nominal ??
      existingPayData?.nominal ??
      safeNominal;

    const lockedRincianPos =
      payload.tipe === 'rutin'
        ? resolveEffectiveRincianPos(
            existingTagihanData?.rincian_pos ||
              existingPayData?.rincian_pos ||
              payload.rincian_pos,
            lockedNominal,
            perumahanPosList,
            periodeBulanStr
          )
        : undefined;

    const lockedPosId =
      existingTagihanData?.pos_id || existingPayData?.pos_id || payload.pos_id;
    const lockedIsSusulan = Boolean(
      existingTagihanData?.is_susulan || existingPayData?.is_susulan || payload.is_susulan
    );

    await setDoc(payRef, {
      perumahan_id: perumahanId,
      batch_id: batchId,
      uid_warga: safeUidWarga,
      nama_warga: safeNamaWarga,
      no_rumah: safeNoRumah,
      no_kk: effectiveNoKk,
      tipe: payload.tipe,
      tagihan_id: (payload.tagihan_id || customDocId).slice(0, 128),
      periode_bulan: Number(payload.periode_bulan),
      periode_tahun: Number(payload.periode_tahun),
      nominal: lockedNominal,
      total_nominal: lockedNominal,
      ...(lockedRincianPos ? { rincian_pos: lockedRincianPos } : {}),
      ...(lockedPosId ? { pos_id: lockedPosId.slice(0, 128) } : {}),
      ...(lockedIsSusulan ? { is_susulan: true } : {}),
      metode: 'transfer_qris',
      bukti_url: payload.bukti_url,
      status: 'menunggu_verifikasi',
      created_at: existingPayCreatedAt,
      updated_at: serverTimestamp(),
    });

    if (payload.tipe === 'rutin') {
      await setDoc(tagihanRef, {
        perumahan_id: perumahanId,
        warga_id: cleanNoKk,
        uid_warga: safeUidWarga,
        nama_warga: safeNamaWarga,
        no_rumah: safeNoRumah,
        no_kk: effectiveNoKk,
        periode_bulan: periodeBulanStr,
        bulan: Number(payload.periode_bulan),
        tahun: Number(payload.periode_tahun),
        nominal: lockedNominal,
        total_nominal: lockedNominal,
        ...(lockedRincianPos ? { rincian_pos: lockedRincianPos } : {}),
        ...(lockedPosId ? { pos_id: lockedPosId.slice(0, 128) } : {}),
        ...(lockedIsSusulan ? { is_susulan: true } : {}),
        tipe: 'rutin',
        keterangan:
          existingTagihanData?.keterangan ||
          `Iuran Rutin ${NAMA_BULAN_ID[payload.periode_bulan - 1]} ${payload.periode_tahun}`,
        status: 'menunggu_verifikasi',
        metode: 'transfer_qris',
        bukti_url: payload.bukti_url,
        batch_id: batchId,
        created_at: existingTagihanCreatedAt,
        updated_at: serverTimestamp(),
      });
    }

    const bulanNama = NAMA_BULAN_ID[(Number(payload.periode_bulan) || 1) - 1] || '';
    void sendHomyxPush({
      perumahanId,
      target: 'pengurus',
      title: 'Bukti Iuran Baru',
      body: `${safeNamaWarga} (Rumah ${safeNoRumah}) mengunggah bukti pembayaran ${
        payload.tipe === 'sekali_bayar'
          ? 'iuran sekali bayar'
          : `iuran ${bulanNama} ${payload.periode_tahun}`
      } sebesar Rp${lockedNominal.toLocaleString('id-ID')}.`,
      tag: `homyx-iuran-baru-${batchId}`,
      url: '/?tab=iuran',
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function submitMultiMonthWargaIuranProof(
  perumahanId: string,
  payload: {
    uid_warga: string;
    nama_warga: string;
    no_rumah: string;
    no_kk?: string;
    periodes: Array<{
      bulan: number;
      tahun: number;
      warga_id?: string;
      nominal?: number;
      rincian_pos?: RincianPosSnapshotItem[];
    }>;
    nominalPerBulan: number;
    bukti_url: string;
  }
): Promise<void> {
  if (payload.periodes.length === 0) {
    throw new Error('Pilih minimal 1 bulan periode pembayaran.');
  }
  const hasAnyPositiveNominal =
    Number(payload.nominalPerBulan) > 0 ||
    payload.periodes.some((p) => Number(p.nominal || 0) > 0);
  if (!hasAnyPositiveNominal) {
    throw new Error('Tarif iuran rutin lingkungan masih Rp 0. Pengurus perlu mengatur nominal iuran di Pengaturan terlebih dahulu.');
  }
  const path = `perumahan/${perumahanId}/pembayaran_iuran`;
  const rawKk = (payload.no_kk && payload.no_kk.trim() !== '-' ? payload.no_kk.trim() : '') ||
    (payload.no_rumah && payload.no_rumah.trim() !== '-' ? payload.no_rumah.trim() : '') ||
    (payload.uid_warga || '').trim();
  const effectiveNoKk = rawKk.slice(0, 40) || 'WARGA';
  const cleanNoKk = sanitizeTagihanIdSegment(effectiveNoKk);
  const batchId = `batch_${cleanNoKk}_${Date.now()}`.slice(0, 128);
  const safeNamaWarga = (payload.nama_warga || 'Warga').trim().slice(0, 120) || 'Warga';
  const safeNoRumah = (payload.no_rumah || '-').trim().slice(0, 40) || '-';
  const safeUidWarga = (payload.uid_warga || '').trim().slice(0, 128);

  try {
    const perumahanSnap = await getDoc(doc(db, 'perumahan', perumahanId)).catch(() => null);
    const perumahanPosList =
      perumahanSnap && perumahanSnap.exists()
        ? (perumahanSnap.data() as Perumahan).pos_iuran_rutin || []
        : [];

    for (const p of payload.periodes) {
      const targetKkId = sanitizeTagihanIdSegment(effectiveNoKk || p.warga_id || payload.uid_warga);
      const periodeBulanStr = formatPeriodeBulan(p.tahun, p.bulan);
      const customDocId = buildTagihanDocId(perumahanId, targetKkId, periodeBulanStr);
      const fallbackItemNominal = Number(p.nominal || payload.nominalPerBulan);

      const payRef = doc(db, 'perumahan', perumahanId, 'pembayaran_iuran', customDocId);
      const tagihanRef = doc(db, 'tagihan_iuran', customDocId);
      const [existingPaySnap, existingTagihanSnap] = await Promise.all([
        getDoc(payRef),
        getDoc(tagihanRef),
      ]);

      const existingPayData = existingPaySnap.exists()
        ? (existingPaySnap.data() as PembayaranIuran)
        : undefined;
      const existingTagihanData = existingTagihanSnap.exists()
        ? (existingTagihanSnap.data() as TagihanIuran)
        : undefined;

      const existingPayCreatedAt = existingPayData?.created_at || serverTimestamp();
      const existingCreatedAt = existingTagihanData?.created_at || serverTimestamp();

      // Jangan ubah snapshot tagihan yang sudah terbit
      const lockedNominal =
        existingTagihanData?.total_nominal ??
        existingTagihanData?.nominal ??
        existingPayData?.total_nominal ??
        existingPayData?.nominal ??
        fallbackItemNominal;

      const lockedRincianPos = resolveEffectiveRincianPos(
        existingTagihanData?.rincian_pos ||
          existingPayData?.rincian_pos ||
          p.rincian_pos,
        lockedNominal,
        perumahanPosList,
        periodeBulanStr
      );

      await setDoc(payRef, {
        perumahan_id: perumahanId,
        batch_id: batchId,
        uid_warga: safeUidWarga,
        nama_warga: safeNamaWarga,
        no_rumah: safeNoRumah,
        no_kk: effectiveNoKk,
        tipe: 'rutin',
        tagihan_id: customDocId,
        periode_bulan: Number(p.bulan),
        periode_tahun: Number(p.tahun),
        nominal: lockedNominal,
        total_nominal: lockedNominal,
        rincian_pos: lockedRincianPos,
        metode: 'transfer_qris',
        bukti_url: payload.bukti_url,
        status: 'menunggu_verifikasi',
        created_at: existingPayCreatedAt,
        updated_at: serverTimestamp(),
      });

      await setDoc(tagihanRef, {
        perumahan_id: perumahanId,
        warga_id: targetKkId,
        uid_warga: safeUidWarga,
        nama_warga: safeNamaWarga,
        no_rumah: safeNoRumah,
        no_kk: effectiveNoKk,
        periode_bulan: periodeBulanStr,
        bulan: Number(p.bulan),
        tahun: Number(p.tahun),
        nominal: lockedNominal,
        total_nominal: lockedNominal,
        rincian_pos: lockedRincianPos,
        tipe: 'rutin',
        keterangan:
          existingTagihanData?.keterangan ||
          `Iuran Rutin ${NAMA_BULAN_ID[p.bulan - 1]} ${p.tahun}`,
        status: 'menunggu_verifikasi',
        metode: 'transfer_qris',
        bukti_url: payload.bukti_url,
        batch_id: batchId,
        created_at: existingCreatedAt,
        updated_at: serverTimestamp(),
      });
    }

    const periodeText =
      payload.periodes.length === 1
        ? `${NAMA_BULAN_ID[(payload.periodes[0].bulan || 1) - 1] || ''} ${payload.periodes[0].tahun}`
        : `${payload.periodes.length} bulan`;
    void sendHomyxPush({
      perumahanId,
      target: 'pengurus',
      title: 'Bukti Iuran Baru',
      body: `${safeNamaWarga} (Rumah ${safeNoRumah}) mengunggah bukti transfer iuran ${periodeText}. Mohon verifikasi.`,
      tag: `homyx-iuran-baru-${batchId}`,
      url: '/?tab=iuran',
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function verifyWargaIuranPayment(
  perumahanId: string,
  payment: PembayaranIuran,
  decision: 'lunas' | 'ditolak',
  verifierUid: string,
  verifierNama: string
): Promise<void> {
  await verifyBatchWargaIuranPayments(
    perumahanId,
    [payment],
    decision,
    verifierUid,
    verifierNama
  );
}

export async function verifyBatchWargaIuranPayments(
  perumahanId: string,
  payments: PembayaranIuran[],
  decision: 'lunas' | 'ditolak',
  verifierUid: string,
  verifierNama: string,
  auditActor?: AdminAuditActor
): Promise<void> {
  if (payments.length === 0) return;
  const batch = writeBatch(db);
  const first = payments[0];
  const totalNominal = payments.reduce((sum, p) => sum + Number(p.nominal || 0), 0);
  const periodLabels = payments
    .map((p) => `${p.periode_bulan}/${p.periode_tahun}`)
    .join(', ');

  let kasId = '';
  if (decision === 'lunas') {
    const kasRef = doc(collection(db, 'perumahan', perumahanId, 'transaksi_kas'));
    kasId = kasRef.id;
    batch.set(kasRef, {
      jenis: 'masuk',
      kategori: first.tipe === 'rutin' ? 'Iuran Bulanan Warga' : 'Iuran Sekali Bayar',
      keterangan:
        payments.length > 1
          ? `Pembayaran ${first.nama_warga} (${first.no_rumah}) - ${payments.length} Bulan (${periodLabels})`
          : `Pembayaran ${first.nama_warga} (${first.no_rumah}) periode ${first.periode_bulan}/${first.periode_tahun}`,
      nominal: totalNominal,
      sumber: 'iuran_otomatis',
      status: 'sah',
      created_by_uid: verifierUid,
      created_by_nama: verifierNama,
      created_at: serverTimestamp(),
      updated_at: serverTimestamp(),
    });
  }

  for (const p of payments) {
    const payRef = doc(db, 'perumahan', perumahanId, 'pembayaran_iuran', p.id);
    const paySnap = await getDoc(payRef);
    if (paySnap.exists()) {
      batch.update(payRef, {
        status: decision,
        verified_by: verifierUid,
        ...(decision === 'lunas' ? { kas_id: kasId } : {}),
        updated_at: serverTimestamp(),
      });
    }

    if (p.tipe === 'rutin') {
      const periodeBulanStr = formatPeriodeBulan(p.periode_tahun, p.periode_bulan);
      const targetKkId = sanitizeTagihanIdSegment(p.no_kk || p.uid_warga || p.no_rumah);
      const deterministicId =
        p.tagihan_id && p.tagihan_id.startsWith(`${perumahanId}_`)
          ? p.tagihan_id
          : p.id.startsWith(`${perumahanId}_`)
          ? p.id
          : buildTagihanDocId(perumahanId, targetKkId, periodeBulanStr);
      const tagihanRef = doc(db, 'tagihan_iuran', deterministicId);
      const tagihanSnap = await getDoc(tagihanRef);
      if (tagihanSnap.exists()) {
        const existingData = tagihanSnap.data() as TagihanIuran;
        batch.set(tagihanRef, {
          ...existingData,
          status: decision,
          verified_by: verifierUid,
          ...(decision === 'lunas' ? { kas_id: kasId } : {}),
          updated_at: serverTimestamp(),
        });
      }
    }
  }

  appendAuditLogToBatch(batch, perumahanId, auditActor, {
    kategori: 'Tagihan & Iuran',
    jenis_aktivitas: decision === 'lunas' ? 'Verifikasi Iuran (Lunas)' : 'Tolak Bukti Iuran',
    detail:
      decision === 'lunas'
        ? `Menyetujui pembayaran iuran ${first.nama_warga} (${first.no_rumah}) untuk ${payments.length} periode (${periodLabels}) senilai Rp${totalNominal.toLocaleString('id-ID')} pada perumahan ${perumahanId}`
        : `Menolak bukti pembayaran iuran ${first.nama_warga} (${first.no_rumah}) periode (${periodLabels}) pada perumahan ${perumahanId}`,
    target_info: `${first.nama_warga} (${first.no_rumah})`,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `perumahan/${perumahanId}/pembayaran_iuran/${first.id}`
    );
  }

  if (decision === 'lunas' && first.uid_warga) {
    void sendHomyxPush({
      perumahanId,
      target: 'user',
      targetUid: first.uid_warga,
      title: 'Iuran Dikonfirmasi Lunas',
      body: `Pembayaran iuran ${
        payments.length > 1 ? `${payments.length} bulan (${periodLabels})` : `periode ${periodLabels}`
      } sebesar Rp${totalNominal.toLocaleString('id-ID')} telah diverifikasi lunas.`,
      tag: `homyx-iuran-lunas-${first.id}`,
      url: '/?tab=iuran',
    });
  }
}

export async function recordCashIuranPayment(
  perumahanId: string,
  payload: {
    uid_warga?: string;
    nama_warga: string;
    no_rumah: string;
    no_kk?: string;
    tipe: 'rutin' | 'sekali_bayar';
    tagihan_id?: string;
    periode_bulan: number;
    periode_tahun: number;
    nominal: number;
    kasir_uid: string;
    kasir_nama: string;
  }
): Promise<void> {
  await recordMultiMonthCashIuranPayment(perumahanId, {
    uid_warga: payload.uid_warga,
    nama_warga: payload.nama_warga,
    no_rumah: payload.no_rumah,
    no_kk: payload.no_kk,
    periodes: [{ bulan: payload.periode_bulan, tahun: payload.periode_tahun, tagihan_id: payload.tagihan_id }],
    nominalPerBulan: payload.nominal,
    kasir_uid: payload.kasir_uid,
    kasir_nama: payload.kasir_nama,
  });
}

export async function recordMultiMonthCashIuranPayment(
  perumahanId: string,
  payload: {
    uid_warga?: string;
    nama_warga: string;
    no_rumah: string;
    no_kk?: string;
    periodes: Array<{
      bulan: number;
      tahun: number;
      nominal?: number;
      tagihan_id?: string;
      rincian_pos?: RincianPosSnapshotItem[];
    }>;
    nominalPerBulan: number;
    kasir_uid: string;
    kasir_nama: string;
  },
  auditActor?: AdminAuditActor
): Promise<void> {
  if (payload.periodes.length === 0) {
    throw new Error('Pilih minimal 1 bulan untuk pembayaran tunai.');
  }

  const perumahanSnap = await getDoc(doc(db, 'perumahan', perumahanId)).catch(() => null);
  const perumahanPosList =
    perumahanSnap && perumahanSnap.exists()
      ? (perumahanSnap.data() as Perumahan).pos_iuran_rutin || []
      : [];

  const batch = writeBatch(db);
  const kasRef = doc(collection(db, 'perumahan', perumahanId, 'transaksi_kas'));
  const rawKk =
    (payload.no_kk && payload.no_kk.trim() !== '-' ? payload.no_kk.trim() : '') ||
    (payload.no_rumah && payload.no_rumah.trim() !== '-' ? payload.no_rumah.trim() : '') ||
    (payload.uid_warga || '').trim();
  const effectiveNoKk = rawKk.slice(0, 40) || 'WARGA';
  const cleanNoKk = sanitizeTagihanIdSegment(effectiveNoKk);
  const batchId = `cash_${payload.kasir_uid}_${Date.now()}`.slice(0, 128);
  const periodLabels = payload.periodes.map((p) => `${p.bulan}/${p.tahun}`).join(', ');
  const safeNamaWarga = (payload.nama_warga || 'Warga').trim().slice(0, 120) || 'Warga';
  const safeNoRumah = (payload.no_rumah || '-').trim().slice(0, 40) || '-';

  let resolvedTotalNominal = 0;

  for (const p of payload.periodes) {
    const periodeBulanStr = formatPeriodeBulan(p.tahun, p.bulan);
    const customDocId =
      p.tagihan_id && p.tagihan_id.startsWith(`${perumahanId}_`)
        ? p.tagihan_id.slice(0, 128)
        : buildTagihanDocId(perumahanId, cleanNoKk, periodeBulanStr);
    const fallbackNominal = Number(p.nominal ?? payload.nominalPerBulan ?? 0);

    const payRef = doc(db, 'perumahan', perumahanId, 'pembayaran_iuran', customDocId);
    const tagihanRef = doc(db, 'tagihan_iuran', customDocId);
    const [existingPaySnap, existingTagihanSnap] = await Promise.all([
      getDoc(payRef),
      getDoc(tagihanRef),
    ]);

    const existingPayData = existingPaySnap.exists()
      ? (existingPaySnap.data() as PembayaranIuran)
      : undefined;
    const existingTagihanData = existingTagihanSnap.exists()
      ? (existingTagihanSnap.data() as TagihanIuran)
      : undefined;

    const existingPayCreatedAt = existingPayData?.created_at || serverTimestamp();
    const existingCreatedAt = existingTagihanData?.created_at || serverTimestamp();

    // Pertahankan snapshot tagihan yang sudah terbit
    const lockedNominal =
      existingTagihanData?.total_nominal ??
      existingTagihanData?.nominal ??
      existingPayData?.total_nominal ??
      existingPayData?.nominal ??
      fallbackNominal;

    resolvedTotalNominal += lockedNominal;

    const lockedRincianPos = resolveEffectiveRincianPos(
      existingTagihanData?.rincian_pos ||
        existingPayData?.rincian_pos ||
        p.rincian_pos,
      lockedNominal,
      perumahanPosList,
      periodeBulanStr
    );
    const lockedPosId = existingTagihanData?.pos_id || existingPayData?.pos_id;
    const lockedIsSusulan = Boolean(
      existingTagihanData?.is_susulan || existingPayData?.is_susulan
    );

    batch.set(payRef, {
      perumahan_id: perumahanId,
      batch_id: batchId,
      uid_warga: cleanNoKk,
      nama_warga: safeNamaWarga,
      no_rumah: safeNoRumah,
      no_kk: effectiveNoKk,
      tipe: 'rutin',
      tagihan_id: customDocId,
      periode_bulan: Number(p.bulan),
      periode_tahun: Number(p.tahun),
      nominal: lockedNominal,
      total_nominal: lockedNominal,
      rincian_pos: lockedRincianPos,
      ...(lockedPosId ? { pos_id: lockedPosId } : {}),
      ...(lockedIsSusulan ? { is_susulan: true } : {}),
      metode: 'tunai',
      status: 'lunas',
      verified_by: payload.kasir_uid,
      kas_id: kasRef.id,
      created_at: existingPayCreatedAt,
      updated_at: serverTimestamp(),
    });

    batch.set(tagihanRef, {
      perumahan_id: perumahanId,
      warga_id: cleanNoKk,
      uid_warga: cleanNoKk,
      nama_warga: safeNamaWarga,
      no_rumah: safeNoRumah,
      no_kk: effectiveNoKk,
      periode_bulan: periodeBulanStr,
      bulan: Number(p.bulan),
      tahun: Number(p.tahun),
      nominal: lockedNominal,
      total_nominal: lockedNominal,
      rincian_pos: lockedRincianPos,
      ...(lockedPosId ? { pos_id: lockedPosId } : {}),
      ...(lockedIsSusulan ? { is_susulan: true } : {}),
      tipe: 'rutin',
      keterangan:
        existingTagihanData?.keterangan ||
        `Iuran Rutin ${NAMA_BULAN_ID[p.bulan - 1]} ${p.tahun}`,
      status: 'lunas',
      metode: 'tunai',
      batch_id: batchId,
      verified_by: payload.kasir_uid,
      kas_id: kasRef.id,
      created_by_uid: payload.kasir_uid,
      created_by_nama: payload.kasir_nama,
      created_at: existingCreatedAt,
      updated_at: serverTimestamp(),
    });
  }

  if (resolvedTotalNominal <= 0) {
    throw new Error('Tarif iuran rutin lingkungan masih Rp 0. Atur pos & nominal iuran di Pengaturan terlebih dahulu.');
  }

  batch.set(kasRef, {
    jenis: 'masuk',
    kategori: 'Iuran Tunai Warga',
    keterangan:
      payload.periodes.length > 1
        ? `Tunai: ${safeNamaWarga} (${safeNoRumah}) - ${payload.periodes.length} Bulan (${periodLabels})`
        : `Tunai: ${safeNamaWarga} (${safeNoRumah}) periode ${periodLabels}`,
    nominal: resolvedTotalNominal,
    sumber: 'iuran_otomatis',
    status: 'sah',
    created_by_uid: payload.kasir_uid,
    created_by_nama: payload.kasir_nama,
    created_at: serverTimestamp(),
    updated_at: serverTimestamp(),
  });

  appendAuditLogToBatch(batch, perumahanId, auditActor, {
    kategori: 'Tagihan & Iuran',
    jenis_aktivitas: 'Input Pembayaran Kasir Tunai',
    detail: `Mencatat iuran tunai ${safeNamaWarga} (${safeNoRumah} / KK ${effectiveNoKk}) untuk ${payload.periodes.length} bulan (${periodLabels}) sebesar Rp${resolvedTotalNominal.toLocaleString('id-ID')} pada perumahan ${perumahanId}`,
    target_info: `${safeNamaWarga} (${safeNoRumah})`,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `perumahan/${perumahanId}/pembayaran_iuran`);
  }

  if (payload.uid_warga) {
    void sendHomyxPush({
      perumahanId,
      target: 'user',
      targetUid: payload.uid_warga,
      title: 'Iuran Dikonfirmasi Lunas',
      body: `Pembayaran tunai iuran ${
        payload.periodes.length > 1
          ? `${payload.periodes.length} bulan (${periodLabels})`
          : `periode ${periodLabels}`
      } sebesar Rp${resolvedTotalNominal.toLocaleString('id-ID')} telah dicatat lunas.`,
      tag: `homyx-iuran-lunas-${batchId}`,
      url: '/?tab=iuran',
    });
  }
}

export async function voidIuranPayment(
  perumahanId: string,
  payment: PembayaranIuran,
  alasanBatal: string,
  actorNama: string,
  auditActor?: AdminAuditActor
): Promise<void> {
  if (alasanBatal.trim().length < 3) {
    throw new Error('Alasan pembatalan minimal 3 karakter wajib diisi.');
  }
  const batch = writeBatch(db);
  const payRef = doc(db, 'perumahan', perumahanId, 'pembayaran_iuran', payment.id);
  const paySnap = await getDoc(payRef);
  if (paySnap.exists()) {
    batch.update(payRef, {
      status: 'dibatalkan',
      alasan_batal: alasanBatal.trim(),
      dibatalkan_oleh: actorNama,
      updated_at: serverTimestamp(),
    });
  }

  if (payment.tipe === 'rutin') {
    const periodeBulanStr = formatPeriodeBulan(payment.periode_tahun, payment.periode_bulan);
    const targetKkId = sanitizeTagihanIdSegment(
      payment.no_kk || payment.uid_warga || payment.no_rumah
    );
    const deterministicId =
      payment.tagihan_id && payment.tagihan_id.startsWith(`${perumahanId}_`)
        ? payment.tagihan_id
        : buildTagihanDocId(perumahanId, targetKkId, periodeBulanStr);
    const tagihanRef = doc(db, 'tagihan_iuran', deterministicId);
    const tagihanSnap = await getDoc(tagihanRef);
    if (tagihanSnap.exists()) {
      const existingData = tagihanSnap.data() as TagihanIuran;
      batch.set(tagihanRef, {
        ...existingData,
        status: 'dibatalkan',
        alasan_batal: alasanBatal.trim(),
        dibatalkan_oleh: actorNama,
        updated_at: serverTimestamp(),
      });
    }
  }

  if (payment.kas_id) {
    const kasRef = doc(db, 'perumahan', perumahanId, 'transaksi_kas', payment.kas_id);
    batch.update(kasRef, {
      status: 'dibatalkan',
      alasan_batal: `Pembatalan iuran: ${alasanBatal.trim()}`,
      dibatalkan_oleh: actorNama,
      updated_at: serverTimestamp(),
    });
  }

  appendAuditLogToBatch(batch, perumahanId, auditActor, {
    kategori: 'Tagihan & Iuran',
    jenis_aktivitas: 'Batalkan (Void) Iuran',
    detail: `Membatalkan iuran ${payment.nama_warga} (${payment.no_rumah}) periode ${payment.periode_bulan}/${payment.periode_tahun} senilai Rp${Number(payment.nominal || 0).toLocaleString('id-ID')} pada perumahan ${perumahanId}. Alasan: ${alasanBatal.trim()}`,
    target_info: `${payment.nama_warga} (${payment.no_rumah})`,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `perumahan/${perumahanId}/pembayaran_iuran/${payment.id}`
    );
  }
}

export async function createTransaksiKas(
  perumahanId: string,
  payload: {
    jenis: 'masuk' | 'keluar';
    kategori: string;
    keterangan: string;
    nominal: number;
    bukti_url?: string;
    created_by_uid: string;
    created_by_nama: string;
  },
  auditActor?: AdminAuditActor
): Promise<void> {
  const path = `perumahan/${perumahanId}/transaksi_kas`;
  try {
    const docData: Record<string, unknown> = {
      jenis: payload.jenis,
      kategori: payload.kategori.trim(),
      keterangan: payload.keterangan.trim(),
      nominal: Number(payload.nominal),
      sumber: 'manual',
      status: 'sah',
      created_by_uid: payload.created_by_uid,
      created_by_nama: payload.created_by_nama,
      created_at: serverTimestamp(),
      updated_at: serverTimestamp(),
    };
    if (payload.bukti_url) {
      docData.bukti_url = payload.bukti_url;
    }
    await addDoc(collection(db, 'perumahan', perumahanId, 'transaksi_kas'), docData);
    await recordAdminActivity(perumahanId, auditActor, {
      kategori: 'Keuangan Kas',
      jenis_aktivitas: payload.jenis === 'masuk' ? 'Input Kas Masuk' : 'Input Kas Keluar',
      detail: `Mencatat kas ${payload.jenis} (${payload.kategori.trim()}): "${payload.keterangan.trim()}" sebesar Rp${Number(payload.nominal).toLocaleString('id-ID')}`,
      target_info: payload.kategori.trim(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function voidTransaksiKas(
  perumahanId: string,
  kas: TransaksiKas,
  alasanBatal: string,
  actorNama: string,
  actorRole: UserRole,
  auditActor?: AdminAuditActor
): Promise<void> {
  if (alasanBatal.trim().length < 3) {
    throw new Error('Alasan pembatalan wajib diisi minimal 3 karakter.');
  }
  if (actorRole === 'bendahara' && kas.created_at) {
    const ageHours = (Date.now() - kas.created_at.toMillis()) / (1000 * 3600);
    if (ageHours >= 24) {
      throw new Error('Transaksi lebih dari 24 jam terkunci bagi Bendahara. Hubungi Ketua RT/Sekretaris.');
    }
  }

  const path = `perumahan/${perumahanId}/transaksi_kas/${kas.id}`;
  try {
    await updateDoc(doc(db, 'perumahan', perumahanId, 'transaksi_kas', kas.id), {
      status: 'dibatalkan',
      alasan_batal: alasanBatal.trim(),
      dibatalkan_oleh: actorNama,
      updated_at: serverTimestamp(),
    });
    await recordAdminActivity(perumahanId, auditActor, {
      kategori: 'Keuangan Kas',
      jenis_aktivitas: 'Batalkan (Void) Transaksi Kas',
      detail: `Membatalkan transaksi kas "${kas.keterangan}" senilai Rp${Number(kas.nominal || 0).toLocaleString('id-ID')}. Alasan: ${alasanBatal.trim()}`,
      target_info: kas.kategori,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function inviteWarga(
  perumahanId: string,
  payload: {
    nama: string;
    no_rumah: string;
    no_kk?: string;
    nik?: string;
    no_hp?: string;
    email?: string;
    pin_awal?: string;
    role: Exclude<UserRole, 'super_admin'>;
    bulan_masuk?: string;
  },
  auditActor?: AdminAuditActor
): Promise<void> {
  const normalizedPhone = payload.no_hp ? normalizePhoneTo628(payload.no_hp) : '';
  const cleanNik = (payload.nik || '').replace(/\D/g, '').trim() || (payload.nik || '').trim();
  const cleanEmail = payload.email ? payload.email.trim().toLowerCase() : '';
  const identifier = normalizedPhone || cleanEmail;
  if (!identifier) {
    throw new Error('Wajib isi Nomor HP atau Email Google warga.');
  }

  // Aturan Anti-Dobel Level Individu (No. HP setelah normalisasi 628... & NIK di dalam perumahan_id tersebut)
  // Catatan: No. KK yang sama DIIZINKAN untuk anggota keluarga satu rumah.
  if (normalizedPhone || (cleanNik && cleanNik !== '-')) {
    const [existingInvitesSnap, existingPiiSnap, existingUsersSnap] = await Promise.all([
      getDocs(
        query(
          collection(db, 'invited_warga'),
          where('perumahan_id', '==', perumahanId),
          limit(500)
        )
      ),
      getDocs(collection(db, 'perumahan', perumahanId, 'users_pii')).catch(() => null),
      getDocs(
        query(
          collection(db, 'perumahan', perumahanId, 'users'),
          where('perumahan_id', '==', perumahanId),
          limit(500)
        )
      ).catch(() => null),
    ]);

    const activeUserUids = new Set<string>();
    if (existingUsersSnap) {
      existingUsersSnap.forEach((uDoc) => {
        const uData = uDoc.data() as WargaDirectoryUser;
        if (!uData.is_deleted) {
          activeUserUids.add(uData.uid);
        }
      });
    }

    for (const invDoc of existingInvitesSnap.docs) {
      const inv = invDoc.data() as InvitedWarga;
      if (inv.is_deleted || inv.perumahan_id !== perumahanId) continue;
      const existingHp = inv.no_hp ? normalizePhoneTo628(inv.no_hp) : '';
      const existingNik = (inv.nik || '').replace(/\D/g, '').trim() || (inv.nik || '').trim();
      if (normalizedPhone && existingHp && existingHp === normalizedPhone) {
        throw new Error('Data warga dengan No. HP atau NIK tersebut sudah terdaftar.');
      }
      if (cleanNik && cleanNik !== '-' && existingNik && existingNik !== '-' && existingNik === cleanNik) {
        throw new Error('Data warga dengan No. HP atau NIK tersebut sudah terdaftar.');
      }
    }

    if (existingPiiSnap) {
      for (const piiDoc of existingPiiSnap.docs) {
        if (existingUsersSnap && !activeUserUids.has(piiDoc.id)) continue;
        const pii = piiDoc.data() as WargaPrivatePii;
        const existingHp = pii.no_hp ? normalizePhoneTo628(pii.no_hp) : '';
        const existingNik = (pii.nik || '').replace(/\D/g, '').trim() || (pii.nik || '').trim();
        if (normalizedPhone && existingHp && existingHp === normalizedPhone) {
          throw new Error('Data warga dengan No. HP atau NIK tersebut sudah terdaftar.');
        }
        if (cleanNik && cleanNik !== '-' && existingNik && existingNik !== '-' && existingNik === cleanNik) {
          throw new Error('Data warga dengan No. HP atau NIK tersebut sudah terdaftar.');
        }
      }
    }
  }

  const docId = toInviteDocId(identifier);
  const path = `invited_warga/${docId}`;
  const trimmedRumah = payload.no_rumah.trim();
  const effectiveNoKk = (payload.no_kk || '').trim() || trimmedRumah;
  try {
    await setDoc(doc(db, 'invited_warga', docId), {
      perumahan_id: perumahanId,
      nama: payload.nama.trim(),
      no_rumah: trimmedRumah,
      no_kk: effectiveNoKk,
      nik: cleanNik,
      no_hp: normalizedPhone,
      email: cleanEmail,
      pin_awal: (payload.pin_awal || '123456').trim(),
      role: payload.role,
      status: 'pending',
      status_hunian: 'aktif',
      is_deleted: false,
      bulan_masuk: payload.bulan_masuk || new Date().toISOString().slice(0, 7),
      created_at: serverTimestamp(),
    });
    if (auditActor) {
      await recordAdminActivity(perumahanId, auditActor, {
        kategori: 'Data Warga',
        jenis_aktivitas: 'Tambah / Undang Warga',
        detail: `Mendaftarkan warga ${payload.nama.trim()} (Rumah ${trimmedRumah}, No. KK ${effectiveNoKk}, peran ${payload.role}) ke whitelist`,
        target_info: `${payload.nama.trim()} (${trimmedRumah})`,
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function softDeleteWarga(
  perumahanId: string,
  actorUid: string,
  options: { inviteDoc?: InvitedWarga; userDoc?: WargaDirectoryUser },
  auditActor?: AdminAuditActor
): Promise<void> {
  const { inviteDoc, userDoc } = options;

  // Enforce at least 1 active Ketua RT remains
  const activeUsersSnap = await getDocs(
    query(
      collection(db, 'perumahan', perumahanId, 'users'),
      where('role', '==', 'ketua_rt'),
      where('is_deleted', '==', false)
    )
  );
  const targetRole = userDoc?.role || inviteDoc?.role;
  if (targetRole === 'ketua_rt' && activeUsersSnap.size <= 1) {
    throw new Error('Penghapusan ditolak: minimal 1 Ketua RT aktif wajib ada. Lakukan Serah Terima Jabatan terlebih dahulu.');
  }

  const batch = writeBatch(db);
  if (inviteDoc) {
    batch.update(doc(db, 'invited_warga', inviteDoc.id), {
      is_deleted: true,
      deleted_at: serverTimestamp(),
      deleted_by: actorUid,
      updated_at: serverTimestamp(),
    });
  }
  if (userDoc) {
    batch.update(doc(db, 'perumahan', perumahanId, 'users', userDoc.uid), {
      is_deleted: true,
      deleted_at: serverTimestamp(),
      deleted_by: actorUid,
      updated_at: serverTimestamp(),
    });
  }

  const targetName = userDoc?.nama || inviteDoc?.nama || 'Warga';
  const targetHouse = userDoc?.no_rumah || inviteDoc?.no_rumah || '-';
  appendAuditLogToBatch(batch, perumahanId, auditActor, {
    kategori: 'Data Warga',
    jenis_aktivitas: 'Hapus / Arsipkan Warga',
    detail: `Mengarsipkan (soft delete) data warga ${targetName} (Rumah ${targetHouse})`,
    target_info: `${targetName} (${targetHouse})`,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `perumahan/${perumahanId}/users`);
  }
}

export async function restoreWarga(
  perumahanId: string,
  options: { inviteDoc?: InvitedWarga; userDoc?: WargaDirectoryUser },
  auditActor?: AdminAuditActor
): Promise<void> {
  const batch = writeBatch(db);
  if (options.inviteDoc) {
    batch.update(doc(db, 'invited_warga', options.inviteDoc.id), {
      is_deleted: false,
      deleted_at: null,
      deleted_by: null,
      updated_at: serverTimestamp(),
    });
  }
  if (options.userDoc) {
    batch.update(doc(db, 'perumahan', perumahanId, 'users', options.userDoc.uid), {
      is_deleted: false,
      deleted_at: null,
      deleted_by: null,
      updated_at: serverTimestamp(),
    });
  }

  const targetName = options.userDoc?.nama || options.inviteDoc?.nama || 'Warga';
  const targetHouse = options.userDoc?.no_rumah || options.inviteDoc?.no_rumah || '-';
  appendAuditLogToBatch(batch, perumahanId, auditActor, {
    kategori: 'Data Warga',
    jenis_aktivitas: 'Pulihkan Data Warga',
    detail: `Memulihkan data warga ${targetName} (Rumah ${targetHouse}) dari arsip terhapus`,
    target_info: `${targetName} (${targetHouse})`,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `perumahan/${perumahanId}/users`);
  }
}

async function deleteArchivedWargaDocs(
  perumahanId: string,
  actorUid: string,
  options: { inviteDoc?: InvitedWarga; userDoc?: WargaDirectoryUser }
): Promise<{ deletedAny: boolean; targetName: string; targetHouse: string }> {
  const { inviteDoc, userDoc } = options;
  if (!perumahanId || perumahanId === 'global_admin') {
    throw new Error('ID perumahan tidak valid untuk penghapusan permanen.');
  }
  if (!inviteDoc && !userDoc) {
    throw new Error('Data warga tidak ditemukan.');
  }

  const targetUid = userDoc?.uid || inviteDoc?.activated_uid;
  if (targetUid && targetUid === actorUid) {
    throw new Error('Akun pengurus yang sedang login tidak dapat dihapus permanen.');
  }

  if (inviteDoc && inviteDoc.perumahan_id !== perumahanId) {
    throw new Error('Akses ditolak: Data undangan warga bukan milik perumahan ini.');
  }
  if (userDoc?.perumahan_id && userDoc.perumahan_id !== perumahanId) {
    throw new Error('Akses ditolak: Data warga bukan milik perumahan ini.');
  }

  let verifiedInviteExists = false;
  let inviteMarkedDeleted = Boolean(inviteDoc?.is_deleted);
  if (inviteDoc) {
    const invRef = doc(db, 'invited_warga', inviteDoc.id);
    const invSnap = await getDoc(invRef).catch((err) => {
      handleFirestoreError(err, OperationType.GET, `invited_warga/${inviteDoc.id}`);
      return null;
    });
    if (invSnap?.exists()) {
      const invData = invSnap.data() as InvitedWarga;
      if (invData.perumahan_id !== perumahanId) {
        throw new Error('Akses ditolak: Dokumen undangan warga bukan milik perumahan ini.');
      }
      verifiedInviteExists = true;
      inviteMarkedDeleted = Boolean(invData.is_deleted);
    }
  }

  let verifiedUserExists = false;
  let userMarkedDeleted = Boolean(userDoc?.is_deleted);
  if (targetUid) {
    const usrRef = doc(db, 'perumahan', perumahanId, 'users', targetUid);
    const usrSnap = await getDoc(usrRef).catch((err) => {
      handleFirestoreError(err, OperationType.GET, `perumahan/${perumahanId}/users/${targetUid}`);
      return null;
    });
    if (usrSnap?.exists()) {
      const uData = usrSnap.data() as WargaDirectoryUser;
      if (uData.perumahan_id && uData.perumahan_id !== perumahanId) {
        throw new Error('Akses ditolak: Dokumen direktori warga bukan milik perumahan ini.');
      }
      if (!uData.is_deleted) {
        throw new Error('Hanya warga di tab Arsip Terhapus yang dapat dihapus permanen.');
      }
      verifiedUserExists = true;
      userMarkedDeleted = true;
    }
  }

  if (!inviteMarkedDeleted && !userMarkedDeleted) {
    throw new Error('Hanya warga di tab Arsip Terhapus yang dapat dihapus permanen.');
  }

  let deletedAny = false;

  if (inviteDoc && verifiedInviteExists) {
    try {
      await deleteDoc(doc(db, 'invited_warga', inviteDoc.id));
      deletedAny = true;
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `invited_warga/${inviteDoc.id}`);
    }
  }

  if (targetUid && verifiedUserExists) {
    try {
      await deleteDoc(doc(db, 'user_mappings', targetUid));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `user_mappings/${targetUid}`);
    }
    try {
      await deleteDoc(doc(db, 'perumahan', perumahanId, 'users_pii', targetUid));
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.DELETE,
        `perumahan/${perumahanId}/users_pii/${targetUid}`
      );
    }
    try {
      await deleteDoc(doc(db, 'perumahan', perumahanId, 'users', targetUid));
      deletedAny = true;
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.DELETE,
        `perumahan/${perumahanId}/users/${targetUid}`
      );
    }
  }

  return {
    deletedAny,
    targetName: userDoc?.nama || inviteDoc?.nama || 'Warga',
    targetHouse: userDoc?.no_rumah || inviteDoc?.no_rumah || '-',
  };
}

export async function permanentDeleteWarga(
  perumahanId: string,
  actorUid: string,
  options: { inviteDoc?: InvitedWarga; userDoc?: WargaDirectoryUser },
  auditActor?: AdminAuditActor
): Promise<void> {
  const { deletedAny, targetName, targetHouse } = await deleteArchivedWargaDocs(
    perumahanId,
    actorUid,
    options
  );

  if (deletedAny) {
    await recordAdminActivity(perumahanId, auditActor, {
      kategori: 'Data Warga',
      jenis_aktivitas: 'Hapus Permanen Data Warga',
      detail: `Menghapus permanen data warga ${targetName} (Rumah ${targetHouse}) dari arsip database (perumahan_id: ${perumahanId})`,
      target_info: `${targetName} (${targetHouse})`,
    });
  }
}

export async function emptyArchivedWarga(
  perumahanId: string,
  actorUid: string,
  items: Array<{ inviteDoc?: InvitedWarga; userDoc?: WargaDirectoryUser }>,
  auditActor?: AdminAuditActor
): Promise<{ deletedCount: number; skippedCount: number }> {
  if (!perumahanId || perumahanId === 'global_admin') {
    throw new Error('ID perumahan tidak valid untuk mengosongkan arsip.');
  }

  let deletedCount = 0;
  let skippedCount = 0;

  for (const item of items) {
    const targetUid = item.userDoc?.uid || item.inviteDoc?.activated_uid;
    if (targetUid && targetUid === actorUid) {
      skippedCount++;
      continue;
    }
    if (item.inviteDoc && item.inviteDoc.perumahan_id !== perumahanId) {
      skippedCount++;
      continue;
    }
    if (item.userDoc?.perumahan_id && item.userDoc.perumahan_id !== perumahanId) {
      skippedCount++;
      continue;
    }

    const res = await deleteArchivedWargaDocs(perumahanId, actorUid, item);
    if (res.deletedAny) {
      deletedCount++;
    }
  }

  if (deletedCount > 0) {
    await recordAdminActivity(perumahanId, auditActor, {
      kategori: 'Data Warga',
      jenis_aktivitas: 'Kosongkan Semua Arsip Warga',
      detail: `Mengosongkan dan menghapus permanen ${deletedCount} data warga dari tab Arsip Terhapus (perumahan_id: ${perumahanId})${
        skippedCount > 0 ? ` (${skippedCount} data dilewati)` : ''
      }`,
      target_info: `${deletedCount} warga arsip`,
    });
  }

  return { deletedCount, skippedCount };
}

export async function serahTerimaJabatan(
  perumahanId: string,
  oldUser: WargaDirectoryUser,
  newUser: WargaDirectoryUser,
  jabatan: 'ketua_rt' | 'sekretaris' | 'bendahara' | 'pengurus',
  allInvites: InvitedWarga[],
  auditActor?: AdminAuditActor
): Promise<void> {
  if (oldUser.uid === newUser.uid) {
    throw new Error('Pilih warga lain sebagai penerima jabatan.');
  }
  const batch = writeBatch(db);

  batch.update(doc(db, 'perumahan', perumahanId, 'users', oldUser.uid), {
    role: 'warga',
    updated_at: serverTimestamp(),
  });
  batch.update(doc(db, 'user_mappings', oldUser.uid), {
    perumahan_id: perumahanId,
    role: 'warga',
    updated_at: serverTimestamp(),
  });

  batch.update(doc(db, 'perumahan', perumahanId, 'users', newUser.uid), {
    role: jabatan,
    updated_at: serverTimestamp(),
  });
  batch.update(doc(db, 'user_mappings', newUser.uid), {
    perumahan_id: perumahanId,
    role: jabatan,
    updated_at: serverTimestamp(),
  });

  const oldInvite = allInvites.find((i) => i.activated_uid === oldUser.uid);
  if (oldInvite) {
    batch.update(doc(db, 'invited_warga', oldInvite.id), {
      role: 'warga',
      updated_at: serverTimestamp(),
    });
  }
  const newInvite = allInvites.find((i) => i.activated_uid === newUser.uid);
  if (newInvite) {
    batch.update(doc(db, 'invited_warga', newInvite.id), {
      role: jabatan,
      updated_at: serverTimestamp(),
    });
  }

  appendAuditLogToBatch(batch, perumahanId, auditActor, {
    kategori: 'Data Warga',
    jenis_aktivitas: 'Serah Terima Jabatan',
    detail: `Memindahkan jabatan ${jabatan.replace('_', ' ')} dari ${oldUser.nama} ke ${newUser.nama}`,
    target_info: `${oldUser.nama} -> ${newUser.nama}`,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `perumahan/${perumahanId}/users`);
  }
}

export async function gantiPenghuniRumah(
  perumahanId: string,
  oldResident: { userDoc?: WargaDirectoryUser; inviteDoc?: InvitedWarga },
  newResident: {
    nama: string;
    no_rumah: string;
    no_kk?: string;
    nik?: string;
    no_hp?: string;
    email?: string;
    pin_awal?: string;
    bulan_masuk: string;
  },
  auditActor?: AdminAuditActor
): Promise<void> {
  const identifier = newResident.no_hp?.trim() || newResident.email?.trim();
  if (!identifier) {
    throw new Error('Wajib isi Nomor HP atau Email Google penghuni baru.');
  }
  const newInviteId = toInviteDocId(identifier);
  const batch = writeBatch(db);
  const trimmedRumah = newResident.no_rumah.trim();
  const effectiveNoKk = (newResident.no_kk || '').trim() || trimmedRumah;

  if (oldResident.userDoc) {
    batch.update(doc(db, 'perumahan', perumahanId, 'users', oldResident.userDoc.uid), {
      status_hunian: 'alumni',
      updated_at: serverTimestamp(),
    });
  }
  if (oldResident.inviteDoc) {
    batch.update(doc(db, 'invited_warga', oldResident.inviteDoc.id), {
      status_hunian: 'alumni',
      updated_at: serverTimestamp(),
    });
  }

  batch.set(doc(db, 'invited_warga', newInviteId), {
    perumahan_id: perumahanId,
    nama: newResident.nama.trim(),
    no_rumah: trimmedRumah,
    no_kk: effectiveNoKk,
    nik: (newResident.nik || '').trim(),
    no_hp: newResident.no_hp ? normalizePhoneDigits(newResident.no_hp) : '',
    email: newResident.email ? newResident.email.trim().toLowerCase() : '',
    pin_awal: (newResident.pin_awal || '123456').trim(),
    role: 'warga',
    status: 'pending',
    status_hunian: 'aktif',
    is_deleted: false,
    bulan_masuk: newResident.bulan_masuk,
    created_at: serverTimestamp(),
  });

  const oldName = oldResident.userDoc?.nama || oldResident.inviteDoc?.nama || 'Penghuni Lama';
  appendAuditLogToBatch(batch, perumahanId, auditActor, {
    kategori: 'Data Warga',
    jenis_aktivitas: 'Ganti Penghuni Rumah',
    detail: `Mengarsipkan ${oldName} sebagai alumni dan mendaftarkan penghuni baru ${newResident.nama.trim()} untuk rumah ${trimmedRumah}`,
    target_info: `Rumah ${trimmedRumah}`,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `invited_warga/${newInviteId}`);
  }
}

const SANDBOX_DEMO_PHONE_DIGITS = '6281200001122';

/**
 * Pengurus (Ketua RT / Sekretaris / Pengurus) atau Super Admin:
 * Mereset PIN warga berbasis Nomor HP agar warga bisa langsung login ulang
 * menggunakan Nomor HP yang sama + PIN baru (tanpa perlu hapus manual di Firebase Console).
 *
 * Mekanisme aman (100% gratis di Firebase Spark):
 * 1. Menaikkan pin_version pada invited_warga & phone_auth_version/{sha256(no_hp)}
 *    sehingga jalur aktivasi baru (<no_hp>_r<v>@warga.app) terbuka untuk PIN baru.
 * 2. Menandai users/{oldUid} nonaktif lalu membersihkan user_mappings/{oldUid} & users/{oldUid}
 *    sehingga PIN/sesi lama tidak dapat dipakai lagi dan direktori tidak duplikat.
 * 3. Seluruh riwayat iuran rumah tangga (berbasis No. KK) tetap utuh otomatis.
 */
export async function resetWargaPinByPengurus(
  perumahanId: string,
  targetInvite: InvitedWarga,
  newPin: string,
  actorUid: string,
  auditActor?: AdminAuditActor,
  fallbackOldUid?: string
): Promise<{ nextVersion: number; normalizedPhone: string }> {
  const cleanPin = newPin.trim();
  if (cleanPin.length < 6 || cleanPin.length > 32) {
    throw new Error('PIN baru harus terdiri dari minimal 6 karakter (disarankan 6 digit angka).');
  }

  const normalizedPhone = normalizePhoneDigits(targetInvite.no_hp || '');
  if (normalizedPhone.length < 9) {
    throw new Error(
      'Warga ini tidak memiliki Nomor HP terdaftar. Untuk akun Email asli, minta warga menekan tombol "Lupa PIN?" di halaman login.'
    );
  }
  if (normalizedPhone === SANDBOX_DEMO_PHONE_DIGITS || perumahanId === 'sandbox_playstore_demo') {
    throw new Error('PIN akun demo Play Store tidak dapat direset.');
  }
  const resolvedOldUid = (targetInvite.activated_uid || fallbackOldUid || '').trim();
  if (resolvedOldUid && resolvedOldUid === actorUid) {
    throw new Error(
      'Anda tidak dapat mereset PIN akun Anda sendiri lewat menu ini. Gunakan tombol "Ganti PIN" di menu akun Anda.'
    );
  }

  const phoneHash = await hashPhoneForVersionLookup(normalizedPhone);
  if (!phoneHash) {
    throw new Error('Nomor HP warga tidak valid untuk proses reset PIN.');
  }

  const existingVersion = await getActivePhoneAuthVersion(normalizedPhone);
  const inviteVersion = Math.max(1, Math.floor(Number(targetInvite.pin_version || 1)));
  const nextVersion = Math.min(1000, Math.max(existingVersion, inviteVersion) + 1);

  const inviteRef = doc(db, 'invited_warga', targetInvite.id);
  const versionRef = doc(db, 'phone_auth_version', phoneHash);
  const oldUid = resolvedOldUid;
  let oldUserExists = false;

  if (oldUid && oldUid !== actorUid) {
    try {
      const oldUserSnap = await getDoc(doc(db, 'perumahan', perumahanId, 'users', oldUid));
      oldUserExists = oldUserSnap.exists();
    } catch {
      oldUserExists = false;
    }
  }

  // Batch 1: Update invite whitelist, bump phone_auth_version pointer, mark old directory entry deleted, log audit
  const batch = writeBatch(db);
  batch.update(inviteRef, {
    pin_awal: cleanPin,
    pin_version: nextVersion,
    status: 'pending',
    activated_uid: '',
    is_deleted: false,
    updated_at: serverTimestamp(),
  });
  batch.set(versionRef, {
    version: nextVersion,
    perumahan_id: perumahanId,
    updated_at: serverTimestamp(),
  });
  if (oldUid && oldUid !== actorUid && oldUserExists) {
    batch.update(doc(db, 'perumahan', perumahanId, 'users', oldUid), {
      is_deleted: true,
      deleted_at: serverTimestamp(),
      deleted_by: actorUid,
      updated_at: serverTimestamp(),
    });
  }
  appendAuditLogToBatch(batch, perumahanId, auditActor, {
    kategori: 'Data Warga',
    jenis_aktivitas: 'Reset PIN Login Warga',
    detail: `Mereset PIN login Nomor HP untuk ${targetInvite.nama} (Rumah ${targetInvite.no_rumah || '-'}) ke versi akses #${nextVersion}. PIN lama otomatis dinonaktifkan.`,
    target_info: `${targetInvite.nama} (${targetInvite.no_rumah || '-'})`,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `invited_warga/${targetInvite.id}`);
  }

  // Batch 2: Cleanly detach old UID mapping & directory docs so old session is revoked and no duplicates remain
  if (oldUid && oldUid !== actorUid) {
    const cleanupTargets = [
      doc(db, 'user_mappings', oldUid),
      doc(db, 'perumahan', perumahanId, 'users_pii', oldUid),
      doc(db, 'perumahan', perumahanId, 'users', oldUid),
    ];
    for (const ref of cleanupTargets) {
      try {
        await deleteDoc(ref);
      } catch {
        // Ignore if doc was already removed or never existed
      }
    }
  }

  return { nextVersion, normalizedPhone };
}

export async function migrateWargaContact(
  perumahanId: string,
  oldInvite: InvitedWarga,
  newContact: { no_hp?: string; email?: string; pin_awal?: string },
  actorUid: string,
  auditActor?: AdminAuditActor,
  fallbackOldUid?: string
): Promise<void> {
  const identifier = newContact.no_hp?.trim() || newContact.email?.trim();
  if (!identifier) {
    throw new Error('Masukkan Nomor HP atau Email Google baru.');
  }
  const newId = toInviteDocId(identifier);
  const normalizedPhone = newContact.no_hp
    ? normalizePhoneDigits(newContact.no_hp)
    : oldInvite.no_hp || '';
  const cleanPin = (newContact.pin_awal || oldInvite.pin_awal || '123456').trim();
  const oldUid = (oldInvite.activated_uid || fallbackOldUid || '').trim();

  // Apabila nomor HP yang dimasukkan sama dengan data lama dan akun sudah pernah diaktivasi,
  // otomatis naikkan versi akses phone_auth_version agar PIN baru langsung aktif menggantikan PIN lama.
  const isSamePhoneReset =
    oldInvite.id === newId &&
    newId.startsWith('hp_') &&
    normalizedPhone.length >= 9 &&
    normalizedPhone !== SANDBOX_DEMO_PHONE_DIGITS &&
    Boolean(oldUid || oldInvite.status === 'active') &&
    oldUid !== actorUid;

  let nextPinVersion = Math.max(1, Math.floor(Number(oldInvite.pin_version || 1)));
  let phoneHash = '';
  if (isSamePhoneReset) {
    const existingVersion = await getActivePhoneAuthVersion(normalizedPhone);
    nextPinVersion = Math.min(1000, Math.max(existingVersion, nextPinVersion) + 1);
    phoneHash = await hashPhoneForVersionLookup(normalizedPhone);
  }

  let oldUserExists = false;
  if (isSamePhoneReset && oldUid && oldUid !== actorUid) {
    try {
      const oldUserSnap = await getDoc(doc(db, 'perumahan', perumahanId, 'users', oldUid));
      oldUserExists = oldUserSnap.exists();
    } catch {
      oldUserExists = false;
    }
  }

  const batch = writeBatch(db);

  batch.set(doc(db, 'invited_warga', newId), {
    perumahan_id: perumahanId,
    nama: oldInvite.nama,
    no_rumah: oldInvite.no_rumah || '',
    no_kk: oldInvite.no_kk || '',
    nik: oldInvite.nik || '',
    no_hp: normalizedPhone,
    email: newContact.email ? newContact.email.trim().toLowerCase() : oldInvite.email || '',
    pin_awal: cleanPin,
    ...(nextPinVersion > 1 ? { pin_version: nextPinVersion } : {}),
    role: oldInvite.role,
    status: 'pending',
    activated_uid: '',
    status_hunian: oldInvite.status_hunian || 'aktif',
    is_deleted: false,
    bulan_masuk: oldInvite.bulan_masuk || '',
    created_at: serverTimestamp(),
    updated_at: serverTimestamp(),
  });

  if (isSamePhoneReset && phoneHash) {
    batch.set(doc(db, 'phone_auth_version', phoneHash), {
      version: nextPinVersion,
      perumahan_id: perumahanId,
      updated_at: serverTimestamp(),
    });
    if (oldUid && oldUid !== actorUid && oldUserExists) {
      batch.update(doc(db, 'perumahan', perumahanId, 'users', oldUid), {
        is_deleted: true,
        deleted_at: serverTimestamp(),
        deleted_by: actorUid,
        updated_at: serverTimestamp(),
      });
    }
  }

  if (oldInvite.id !== newId) {
    batch.update(doc(db, 'invited_warga', oldInvite.id), {
      is_deleted: true,
      deleted_at: serverTimestamp(),
      deleted_by: actorUid,
      updated_at: serverTimestamp(),
    });
  }

  if (!isSamePhoneReset && oldInvite.activated_uid) {
    batch.update(doc(db, 'perumahan', perumahanId, 'users_pii', oldInvite.activated_uid), {
      no_hp: normalizedPhone,
      email: newContact.email ? newContact.email.trim().toLowerCase() : oldInvite.email || '',
      updated_at: serverTimestamp(),
    });
  }

  appendAuditLogToBatch(batch, perumahanId, auditActor, {
    kategori: 'Data Warga',
    jenis_aktivitas: isSamePhoneReset ? 'Reset PIN & Migrasi Kontak Warga' : 'Migrasi Kontak Warga',
    detail: isSamePhoneReset
      ? `Mereset PIN login Nomor HP ${oldInvite.nama} (Rumah ${oldInvite.no_rumah || '-'}) ke versi akses #${nextPinVersion}`
      : `Memigrasikan kontak login ${oldInvite.nama} (Rumah ${oldInvite.no_rumah || '-'}) ke ${identifier}`,
    target_info: `${oldInvite.nama} (${oldInvite.no_rumah || '-'})`,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `invited_warga/${newId}`);
  }

  if (isSamePhoneReset && oldUid && oldUid !== actorUid) {
    const cleanupTargets = [
      doc(db, 'user_mappings', oldUid),
      doc(db, 'perumahan', perumahanId, 'users_pii', oldUid),
      doc(db, 'perumahan', perumahanId, 'users', oldUid),
    ];
    for (const ref of cleanupTargets) {
      try {
        await deleteDoc(ref);
      } catch {
        // ignore if missing
      }
    }
  }
}

export async function triggerSosAlert(
  perumahanId: string,
  payload: {
    pengirim_uid: string;
    pengirim_nama: string;
    no_rumah: string;
    jenis_darurat: string;
    catatan?: string;
  }
): Promise<void> {
  const path = `perumahan/${perumahanId}/sinyal_darurat`;
  try {
    await addDoc(collection(db, 'perumahan', perumahanId, 'sinyal_darurat'), {
      pengirim_uid: payload.pengirim_uid,
      pengirim_nama: payload.pengirim_nama,
      no_rumah: payload.no_rumah,
      jenis_darurat: payload.jenis_darurat,
      catatan: (payload.catatan || '').trim(),
      status: 'aktif',
      created_at: serverTimestamp(),
      updated_at: serverTimestamp(),
    });

    void sendHomyxPush({
      perumahanId,
      target: 'pengurus',
      title: 'SINYAL DARURAT',
      body: `${payload.jenis_darurat} — ${payload.pengirim_nama} (Rumah ${payload.no_rumah})${
        payload.catatan?.trim() ? `: ${payload.catatan.trim()}` : ''
      }`,
      tag: `homyx-sos-${Date.now()}`,
      url: '/?tab=darurat',
      urgency: 'high',
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateSosStatus(
  perumahanId: string,
  alertId: string,
  status: 'ditangani' | 'selesai',
  handlerNama: string
): Promise<void> {
  const path = `perumahan/${perumahanId}/sinyal_darurat/${alertId}`;
  try {
    await updateDoc(doc(db, 'perumahan', perumahanId, 'sinyal_darurat', alertId), {
      status,
      ditangani_oleh: handlerNama,
      updated_at: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function downloadFullBackup(
  perumahan: Perumahan,
  auditActor?: AdminAuditActor
): Promise<void> {
  const perumahanId = perumahan.id;
  const [usersSnap, piiSnap, iuranSnap, tagihanSnap, kasSnap, suratSnap, laporanSnap, pengumumanSnap] =
    await Promise.all([
      getDocs(
        query(
          collection(db, 'perumahan', perumahanId, 'users'),
          where('perumahan_id', '==', perumahanId),
          limit(500)
        )
      ),
      getDocs(collection(db, 'perumahan', perumahanId, 'users_pii')),
      getDocs(
        query(
          collection(db, 'perumahan', perumahanId, 'pembayaran_iuran'),
          where('perumahan_id', '==', perumahanId),
          limit(200)
        )
      ),
      getDocs(
        query(
          collection(db, 'tagihan_iuran'),
          where('perumahan_id', '==', perumahanId),
          limit(500)
        )
      ),
      getDocs(query(collection(db, 'perumahan', perumahanId, 'transaksi_kas'), limit(200))),
      getDocs(query(collection(db, 'perumahan', perumahanId, 'pengajuan_surat'), limit(200))),
      getDocs(query(collection(db, 'perumahan', perumahanId, 'laporan'), limit(100))),
      getDocs(query(collection(db, 'perumahan', perumahanId, 'pengumuman'), limit(100))),
    ]);

  const piiMap = new Map<string, WargaPrivatePii>();
  piiSnap.forEach((d) => piiMap.set(d.id, d.data() as WargaPrivatePii));

  const users = usersSnap.docs.map((d) => ({
    ...(d.data() as WargaDirectoryUser),
    pii: piiMap.get(d.id) || null,
  }));
  const iuran = iuranSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
  const tagihan = tagihanSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
  const kas = kasSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
  const surat = suratSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
  const laporan = laporanSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
  const pengumuman = pengumumanSnap.docs.map((d) => ({ id: d.id, ...d.data() }));

  const dateTag = new Date().toISOString().slice(0, 10);
  const fullJson = JSON.stringify(
    {
      exported_at: new Date().toISOString(),
      perumahan,
      warga: users,
      tagihan_iuran: tagihan,
      pembayaran_iuran: iuran,
      transaksi_kas: kas,
      pengajuan_surat: surat,
      laporan,
      pengumuman,
    },
    null,
    2
  );

  downloadTextFile(`backup_${perumahanId}_${dateTag}.json`, fullJson, 'application/json');

  exportToCsv(
    `backup_warga_kas_${perumahanId}_${dateTag}.csv`,
    ['Tipe', 'ID', 'Nama/Keterangan', 'No Rumah/Kategori', 'Nominal', 'Status'],
    [
      ...users.map((u) => ['WARGA', u.uid, u.nama, u.no_rumah, 0, `${u.role}/${u.status_hunian}`]),
      ...iuran.map((i: Record<string, unknown>) => [
        'IURAN',
        String(i.id || ''),
        String(i.nama_warga || ''),
        String(i.no_rumah || ''),
        Number(i.nominal || 0),
        String(i.status || ''),
      ]),
      ...kas.map((k: Record<string, unknown>) => [
        `KAS_${String(k.jenis || '').toUpperCase()}`,
        String(k.id || ''),
        String(k.keterangan || ''),
        String(k.kategori || ''),
        Number(k.nominal || 0),
        String(k.status || ''),
      ]),
    ]
  );

  await recordAdminActivity(perumahanId, auditActor, {
    kategori: 'Pengaturan & Backup',
    jenis_aktivitas: 'Download Backup Data',
    detail: `Mengunduh backup lengkap lingkungan (.JSON & .CSV): ${users.length} warga, ${iuran.length} iuran, ${kas.length} transaksi kas, ${surat.length} surat`,
    target_info: `backup_${perumahanId}_${dateTag}`,
  });
}

export async function removeOnceOffBill(
  perumahanId: string,
  billId: string,
  auditActor?: AdminAuditActor,
  billJudul?: string
): Promise<void> {
  const path = `perumahan/${perumahanId}/iuran_sekali_bayar/${billId}`;
  try {
    await deleteDoc(doc(db, 'perumahan', perumahanId, 'iuran_sekali_bayar', billId));
    await recordAdminActivity(perumahanId, auditActor, {
      kategori: 'Tagihan & Iuran',
      jenis_aktivitas: 'Hapus Tagihan Sekali Bayar',
      detail: `Menghapus tagihan sekali bayar${billJudul ? `: "${billJudul}"` : ` (ID: ${billId})`}`,
      target_info: billJudul || billId,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function updateWargaDataBySuperAdmin(
  perumahanId: string,
  target: {
    uid?: string;
    inviteId?: string;
    oldNama: string;
    oldRumah: string;
    oldRole: UserRole;
  },
  payload: {
    nama: string;
    no_rumah: string;
    no_kk: string;
    nik: string;
    no_hp: string;
    email: string;
    role: Exclude<UserRole, 'super_admin'>;
    bulan_masuk?: string;
    alasan_koreksi?: string;
  },
  auditActor?: AdminAuditActor
): Promise<void> {
  const cleanNama = payload.nama.trim().slice(0, 120);
  if (!cleanNama) {
    throw new Error('Nama lengkap tidak boleh kosong.');
  }

  const cleanRumah = (payload.no_rumah.trim() || '-').slice(0, 40);
  const rawKk = payload.no_kk.trim();
  const cleanKk = (rawKk === '-' ? '' : rawKk).slice(0, 32);
  const rawNik = payload.nik.trim();
  const cleanNik = (rawNik === '-' ? '' : rawNik).slice(0, 32);
  const rawHp = payload.no_hp.trim();
  const cleanHp =
    rawHp && rawHp !== '-' ? (normalizePhoneDigits(rawHp) || rawHp).slice(0, 32) : '';
  const rawEmail = payload.email.trim().toLowerCase();
  const cleanEmail = (rawEmail === '-' ? '' : rawEmail).slice(0, 254);
  const cleanBulanMasuk = (payload.bulan_masuk || '').trim().slice(0, 16);
  const cleanAlasan = (payload.alasan_koreksi || '').trim().slice(0, 250);

  if (!target.uid && !target.inviteId) {
    throw new Error('Identitas dokumen pengguna tidak ditemukan.');
  }

  const batch = writeBatch(db);
  let hasMutation = false;

  if (target.uid) {
    const userRef = doc(db, 'perumahan', perumahanId, 'users', target.uid);
    const piiRef = doc(db, 'perumahan', perumahanId, 'users_pii', target.uid);
    const mappingRef = doc(db, 'user_mappings', target.uid);

    const [userSnap, mappingSnap] = await Promise.all([
      getDoc(userRef),
      getDoc(mappingRef),
    ]);

    if (userSnap.exists()) {
      batch.update(userRef, {
        perumahan_id: perumahanId,
        nama: cleanNama,
        no_rumah: cleanRumah,
        no_kk: cleanKk,
        role: payload.role,
        ...(cleanBulanMasuk ? { bulan_masuk: cleanBulanMasuk } : {}),
        updated_at: serverTimestamp(),
      });
      hasMutation = true;
    }

    batch.set(
      piiRef,
      {
        uid: target.uid,
        nik: cleanNik,
        no_kk: cleanKk,
        no_hp: cleanHp,
        email: cleanEmail,
        updated_at: serverTimestamp(),
      },
      { merge: true }
    );
    hasMutation = true;

    if (mappingSnap.exists()) {
      batch.update(mappingRef, {
        perumahan_id: perumahanId,
        role: payload.role,
        updated_at: serverTimestamp(),
      });
    }
  }

  if (target.inviteId) {
    const inviteRef = doc(db, 'invited_warga', target.inviteId);
    const inviteSnap = await getDoc(inviteRef);
    if (inviteSnap.exists()) {
      batch.update(inviteRef, {
        nama: cleanNama,
        no_rumah: cleanRumah,
        no_kk: cleanKk,
        nik: cleanNik,
        no_hp: cleanHp,
        email: cleanEmail,
        role: payload.role,
        ...(cleanBulanMasuk ? { bulan_masuk: cleanBulanMasuk } : {}),
        updated_at: serverTimestamp(),
      });
      hasMutation = true;
    }
  }

  if (!hasMutation) {
    throw new Error('Dokumen warga tidak ditemukan di database.');
  }

  appendAuditLogToBatch(batch, perumahanId, auditActor, {
    kategori: 'Data Warga',
    jenis_aktivitas: 'Koreksi Data Warga (UU PDP)',
    detail: `Super Admin mengoreksi data ${target.oldNama} (${target.oldRumah}) -> Nama: ${cleanNama}, Rumah: ${cleanRumah}, Peran: ${payload.role}${cleanAlasan ? ` · Alasan: ${cleanAlasan}` : ''}`,
    target_info: `${cleanNama} (${cleanRumah})`,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      target.uid ? `perumahan/${perumahanId}/users/${target.uid}` : `invited_warga/${target.inviteId}`
    );
  }
}
