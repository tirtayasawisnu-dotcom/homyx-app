import {
  addDoc,
  collection,
  deleteDoc,
  doc,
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
  TransaksiKas,
  UserRole,
  WargaDirectoryUser,
  WargaPrivatePii,
} from '../types/guyub';
import { downloadTextFile, exportToCsv } from '../utils/imageCompressor';
import {
  appendAuditLogToBatch,
  recordAdminActivity,
  type AdminAuditActor,
} from './auditService';
import { normalizePhoneDigits, toInviteDocId } from './authService';

const ROMAN_MONTHS = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];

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

    return generatedNumber;
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `perumahan/${perumahanId}/pengajuan_surat/${surat.id}`
    );
  }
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
    periode_bulan: number;
    periode_tahun: number;
    nominal: number;
    bukti_url: string;
    batch_id?: string;
  }
): Promise<void> {
  const path = `perumahan/${perumahanId}/pembayaran_iuran`;
  const effectiveNoKk = (payload.no_kk || payload.no_rumah || '').trim();
  const batchId = payload.batch_id || `batch_${payload.uid_warga}_${Date.now()}`;
  try {
    const batch = writeBatch(db);
    const payRef = doc(collection(db, 'perumahan', perumahanId, 'pembayaran_iuran'));
    batch.set(payRef, {
      perumahan_id: perumahanId,
      batch_id: batchId,
      uid_warga: payload.uid_warga,
      nama_warga: payload.nama_warga,
      no_rumah: payload.no_rumah,
      no_kk: effectiveNoKk,
      tipe: payload.tipe,
      tagihan_id: payload.tagihan_id || '',
      periode_bulan: payload.periode_bulan,
      periode_tahun: payload.periode_tahun,
      nominal: payload.nominal,
      metode: 'transfer_qris',
      bukti_url: payload.bukti_url,
      status: 'menunggu_verifikasi',
      created_at: serverTimestamp(),
      updated_at: serverTimestamp(),
    });
    await batch.commit();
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
    periodes: Array<{ bulan: number; tahun: number }>;
    nominalPerBulan: number;
    bukti_url: string;
  }
): Promise<void> {
  if (payload.periodes.length === 0) {
    throw new Error('Pilih minimal 1 bulan periode pembayaran.');
  }
  const path = `perumahan/${perumahanId}/pembayaran_iuran`;
  const effectiveNoKk = (payload.no_kk || payload.no_rumah || '').trim();
  const batchId = `batch_${payload.uid_warga}_${Date.now()}`;
  const batch = writeBatch(db);

  for (const p of payload.periodes) {
    const payRef = doc(collection(db, 'perumahan', perumahanId, 'pembayaran_iuran'));
    batch.set(payRef, {
      perumahan_id: perumahanId,
      batch_id: batchId,
      uid_warga: payload.uid_warga,
      nama_warga: payload.nama_warga,
      no_rumah: payload.no_rumah,
      no_kk: effectiveNoKk,
      tipe: 'rutin',
      tagihan_id: '',
      periode_bulan: p.bulan,
      periode_tahun: p.tahun,
      nominal: payload.nominalPerBulan,
      metode: 'transfer_qris',
      bukti_url: payload.bukti_url,
      status: 'menunggu_verifikasi',
      created_at: serverTimestamp(),
      updated_at: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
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

  if (decision === 'lunas') {
    const kasRef = doc(collection(db, 'perumahan', perumahanId, 'transaksi_kas'));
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

    for (const p of payments) {
      const payRef = doc(db, 'perumahan', perumahanId, 'pembayaran_iuran', p.id);
      batch.update(payRef, {
        status: 'lunas',
        verified_by: verifierUid,
        kas_id: kasRef.id,
        updated_at: serverTimestamp(),
      });
    }
  } else {
    for (const p of payments) {
      const payRef = doc(db, 'perumahan', perumahanId, 'pembayaran_iuran', p.id);
      batch.update(payRef, {
        status: 'ditolak',
        verified_by: verifierUid,
        updated_at: serverTimestamp(),
      });
    }
  }

  appendAuditLogToBatch(batch, perumahanId, auditActor, {
    kategori: 'Tagihan & Iuran',
    jenis_aktivitas: decision === 'lunas' ? 'Verifikasi Iuran (Lunas)' : 'Tolak Bukti Iuran',
    detail:
      decision === 'lunas'
        ? `Menyetujui pembayaran iuran ${first.nama_warga} (${first.no_rumah}) untuk ${payments.length} periode (${periodLabels}) senilai Rp${totalNominal.toLocaleString('id-ID')}`
        : `Menolak bukti pembayaran iuran ${first.nama_warga} (${first.no_rumah}) periode (${periodLabels})`,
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
    periodes: [{ bulan: payload.periode_bulan, tahun: payload.periode_tahun }],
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
    periodes: Array<{ bulan: number; tahun: number }>;
    nominalPerBulan: number;
    kasir_uid: string;
    kasir_nama: string;
  },
  auditActor?: AdminAuditActor
): Promise<void> {
  if (payload.periodes.length === 0) {
    throw new Error('Pilih minimal 1 bulan untuk pembayaran tunai.');
  }
  const batch = writeBatch(db);
  const kasRef = doc(collection(db, 'perumahan', perumahanId, 'transaksi_kas'));
  const effectiveNoKk = (payload.no_kk || payload.no_rumah || '').trim();
  const batchId = `cash_${payload.kasir_uid}_${Date.now()}`;
  const totalNominal = payload.periodes.length * payload.nominalPerBulan;
  const periodLabels = payload.periodes.map((p) => `${p.bulan}/${p.tahun}`).join(', ');

  batch.set(kasRef, {
    jenis: 'masuk',
    kategori: 'Iuran Tunai Warga',
    keterangan:
      payload.periodes.length > 1
        ? `Tunai: ${payload.nama_warga} (${payload.no_rumah}) - ${payload.periodes.length} Bulan (${periodLabels})`
        : `Tunai: ${payload.nama_warga} (${payload.no_rumah}) periode ${periodLabels}`,
    nominal: totalNominal,
    sumber: 'iuran_otomatis',
    status: 'sah',
    created_by_uid: payload.kasir_uid,
    created_by_nama: payload.kasir_nama,
    created_at: serverTimestamp(),
    updated_at: serverTimestamp(),
  });

  for (const p of payload.periodes) {
    const payRef = doc(collection(db, 'perumahan', perumahanId, 'pembayaran_iuran'));
    batch.set(payRef, {
      perumahan_id: perumahanId,
      batch_id: batchId,
      uid_warga: payload.uid_warga || '',
      nama_warga: payload.nama_warga,
      no_rumah: payload.no_rumah,
      no_kk: effectiveNoKk,
      tipe: 'rutin',
      tagihan_id: '',
      periode_bulan: p.bulan,
      periode_tahun: p.tahun,
      nominal: payload.nominalPerBulan,
      metode: 'tunai',
      status: 'lunas',
      verified_by: payload.kasir_uid,
      kas_id: kasRef.id,
      created_at: serverTimestamp(),
      updated_at: serverTimestamp(),
    });
  }

  appendAuditLogToBatch(batch, perumahanId, auditActor, {
    kategori: 'Tagihan & Iuran',
    jenis_aktivitas: 'Input Pembayaran Kasir Tunai',
    detail: `Mencatat iuran tunai ${payload.nama_warga} (${payload.no_rumah}) untuk ${payload.periodes.length} bulan (${periodLabels}) sebesar Rp${totalNominal.toLocaleString('id-ID')}`,
    target_info: `${payload.nama_warga} (${payload.no_rumah})`,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `perumahan/${perumahanId}/pembayaran_iuran`);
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
  batch.update(payRef, {
    status: 'dibatalkan',
    alasan_batal: alasanBatal.trim(),
    dibatalkan_oleh: actorNama,
    updated_at: serverTimestamp(),
  });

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
    detail: `Membatalkan iuran ${payment.nama_warga} (${payment.no_rumah}) periode ${payment.periode_bulan}/${payment.periode_tahun} senilai Rp${Number(payment.nominal || 0).toLocaleString('id-ID')}. Alasan: ${alasanBatal.trim()}`,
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
  const identifier = payload.no_hp?.trim() || payload.email?.trim();
  if (!identifier) {
    throw new Error('Wajib isi Nomor HP atau Email Google warga.');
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
      nik: (payload.nik || '').trim(),
      no_hp: payload.no_hp ? normalizePhoneDigits(payload.no_hp) : '',
      email: payload.email ? payload.email.trim().toLowerCase() : '',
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
        detail: `Mendaftarkan warga ${payload.nama.trim()} (Rumah ${trimmedRumah}, peran ${payload.role}) ke whitelist`,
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

export async function migrateWargaContact(
  perumahanId: string,
  oldInvite: InvitedWarga,
  newContact: { no_hp?: string; email?: string; pin_awal?: string },
  actorUid: string,
  auditActor?: AdminAuditActor
): Promise<void> {
  const identifier = newContact.no_hp?.trim() || newContact.email?.trim();
  if (!identifier) {
    throw new Error('Masukkan Nomor HP atau Email Google baru.');
  }
  const newId = toInviteDocId(identifier);
  const batch = writeBatch(db);

  batch.set(doc(db, 'invited_warga', newId), {
    perumahan_id: perumahanId,
    nama: oldInvite.nama,
    no_rumah: oldInvite.no_rumah || '',
    no_kk: oldInvite.no_kk || '',
    nik: oldInvite.nik || '',
    no_hp: newContact.no_hp ? normalizePhoneDigits(newContact.no_hp) : oldInvite.no_hp || '',
    email: newContact.email ? newContact.email.trim().toLowerCase() : oldInvite.email || '',
    pin_awal: (newContact.pin_awal || oldInvite.pin_awal || '123456').trim(),
    role: oldInvite.role,
    status: 'pending',
    status_hunian: oldInvite.status_hunian || 'aktif',
    is_deleted: false,
    bulan_masuk: oldInvite.bulan_masuk || '',
    created_at: serverTimestamp(),
  });

  if (oldInvite.id !== newId) {
    batch.update(doc(db, 'invited_warga', oldInvite.id), {
      is_deleted: true,
      deleted_at: serverTimestamp(),
      deleted_by: actorUid,
      updated_at: serverTimestamp(),
    });
  }

  if (oldInvite.activated_uid) {
    batch.update(doc(db, 'perumahan', perumahanId, 'users_pii', oldInvite.activated_uid), {
      no_hp: newContact.no_hp ? normalizePhoneDigits(newContact.no_hp) : oldInvite.no_hp || '',
      email: newContact.email ? newContact.email.trim().toLowerCase() : oldInvite.email || '',
      updated_at: serverTimestamp(),
    });
  }

  appendAuditLogToBatch(batch, perumahanId, auditActor, {
    kategori: 'Data Warga',
    jenis_aktivitas: 'Migrasi Kontak Warga',
    detail: `Memigrasikan kontak login ${oldInvite.nama} (Rumah ${oldInvite.no_rumah || '-'}) ke ${identifier}`,
    target_info: `${oldInvite.nama} (${oldInvite.no_rumah || '-'})`,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `invited_warga/${newId}`);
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
  const [usersSnap, piiSnap, iuranSnap, kasSnap, suratSnap, laporanSnap, pengumumanSnap] =
    await Promise.all([
      getDocs(collection(db, 'perumahan', perumahanId, 'users')),
      getDocs(collection(db, 'perumahan', perumahanId, 'users_pii')),
      getDocs(query(collection(db, 'perumahan', perumahanId, 'pembayaran_iuran'), limit(200))),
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
