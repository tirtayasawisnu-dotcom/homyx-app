import type { User } from 'firebase/auth';
import {
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
} from 'firebase/firestore';
import { db } from '../firebase';
import { handleFirestoreError, OperationType } from '../lib/firestoreErrors';

export const SANDBOX_PERUMAHAN_ID = 'sandbox_playstore_demo';
export const SANDBOX_WARGA_PHONE_DISPLAY = '081200001122';
export const SANDBOX_WARGA_PHONE_NORM = '6281200001122';
export const SANDBOX_WARGA_INVITE_ID = 'hp_6281200001122';
export const SANDBOX_WARGA_PIN = '123456';
export const SANDBOX_WARGA_NO_KK = '3275010101900001';

export const SANDBOX_KETUA_INVITE_ID = 'hp_6281200001100';
export const SANDBOX_KETUA_PHONE_NORM = '6281200001100';

export interface SandboxGenerationResult {
  perumahanId: string;
  wargaPhone: string;
  wargaPin: string;
  ketuaPhone: string;
  ketuaPin: string;
  wasResidentRecreated: boolean;
}

/**
 * Creates or resets an isolated Play Store Review Sandbox housing complex (`sandbox_playstore_demo`)
 * complete with a ready-to-login Resident account (Phone + PIN), sample announcements,
 * cash ledger entries, and a current-month dues bill. Never touches any real tenant data.
 */
export async function seedOrResetPlayStoreSandbox(
  adminUser: User
): Promise<SandboxGenerationResult> {
  const now = new Date();
  const expiry = new Date(now.getTime() + 365 * 24 * 60 * 60 * 1000);
  const bulan = now.getMonth() + 1;
  const tahun = now.getFullYear();
  const periodeBulan = `${tahun}-${String(bulan).padStart(2, '0')}`;
  const bulanMasuk = periodeBulan;

  try {
    // 1. Upsert isolated sandbox Perumahan
    const perumahanRef = doc(db, 'perumahan', SANDBOX_PERUMAHAN_ID);
    const existingPerum = await getDoc(perumahanRef);

    const perumahanPayload = {
      nama_perumahan: 'Cluster Harmoni Demo (Sandbox)',
      rt_rw: 'RT 01 / RW 05',
      kelurahan: 'Sukamaju',
      kecamatan: 'Cilodong',
      kota: 'Kota Depok',
      alamat_sekretariat: 'Jl. Harmoni Raya Blok A1 No. 00',
      kontak_pengurus: SANDBOX_KETUA_PHONE_NORM,
      paket_langganan: 'tahunan' as const,
      masa_aktif_hingga: Timestamp.fromDate(expiry),
      status_aktif: true,
      pos_iuran_rutin: [
        { id: 'pos_keamanan', nama: 'Keamanan & Satpam', nominal: 75000 },
        { id: 'pos_kebersihan', nama: 'Kebersihan & Sampah', nominal: 50000 },
      ],
      total_iuran_rutin: 125000,
      tanggal_jatuh_tempo: 10,
      pengaturan_pembayaran: {
        metode_aktif: 'transfer_bank' as const,
        qris_image_url: '',
        qris_nama_merchant: '',
        payment_link_url: '',
        payment_link_label: '',
        bank_nama: 'Bank Mandiri (Contoh Demo)',
        bank_norek: '1230009988776',
        bank_atas_nama: 'Kas RT 01 Cluster Harmoni Demo',
      },
      pengaturan_surat: {
        kop_baris_1: 'RUKUN TETANGGA 01 / RUKUN WARGA 05',
        kop_baris_2: 'CLUSTER HARMONI DEMO',
        kop_baris_3: 'Sukamaju, Cilodong, Kota Depok',
        format_nomor_surat: '{NO}/SRT-RT/{BLN}/{THN}',
        nama_penandatangan: 'H. Ahmad Wijaya',
        jabatan_penandatangan: 'Ketua RT 01',
        stempel_ttd_url: '',
        jenis_surat_tersedia: [
          'Surat Pengantar KTP / KK',
          'Surat Keterangan Domisili',
          'Surat Keterangan Usaha',
        ],
        variabel_custom: [],
      },
      counter_nomor_surat: 1,
      nomor_penting: [
        { id: 'np_112', nama: 'Darurat Nasional (112)', nomor: '112', kategori: 'Darurat', isWa: false },
        { id: 'np_pos', nama: 'Pos Satpam Gerbang Utama', nomor: '081200001199', kategori: 'Keamanan', isWa: true },
        { id: 'np_113', nama: 'Pemadam Kebakaran', nomor: '113', kategori: 'Darurat', isWa: false },
        { id: 'np_119', nama: 'Ambulans / Medis', nomor: '119', kategori: 'Kesehatan', isWa: false },
      ],
      daftar_cctv: [],
      created_at: existingPerum.exists()
        ? existingPerum.data()?.created_at || serverTimestamp()
        : serverTimestamp(),
      updated_at: serverTimestamp(),
    };

    await setDoc(perumahanRef, perumahanPayload);

    // 2. Upsert Demo Resident Whitelist (Budi Santoso: 081200001122 / PIN 123456)
    const wargaInviteRef = doc(db, 'invited_warga', SANDBOX_WARGA_INVITE_ID);
    const existingWargaInvite = await getDoc(wargaInviteRef);
    let keepActivatedUid: string | undefined;
    let wasResidentRecreated = true;

    if (
      existingWargaInvite.exists() &&
      existingWargaInvite.data()?.perumahan_id === SANDBOX_PERUMAHAN_ID &&
      existingWargaInvite.data()?.is_deleted !== true &&
      existingWargaInvite.data()?.activated_uid
    ) {
      const candidateUid = String(existingWargaInvite.data()?.activated_uid);
      const userSnap = await getDoc(
        doc(db, 'perumahan', SANDBOX_PERUMAHAN_ID, 'users', candidateUid)
      );
      if (userSnap.exists() && userSnap.data()?.is_deleted !== true) {
        keepActivatedUid = candidateUid;
        wasResidentRecreated = false;
      }
    }

    await setDoc(wargaInviteRef, {
      perumahan_id: SANDBOX_PERUMAHAN_ID,
      nama: 'Budi Santoso (Demo Warga)',
      no_rumah: 'A1 / 01',
      no_kk: SANDBOX_WARGA_NO_KK,
      no_hp: SANDBOX_WARGA_PHONE_NORM,
      email: '',
      pin_awal: SANDBOX_WARGA_PIN,
      role: 'warga',
      status: keepActivatedUid ? 'active' : 'pending',
      status_hunian: 'aktif',
      is_deleted: false,
      ...(keepActivatedUid ? { activated_uid: keepActivatedUid } : {}),
      bulan_masuk: bulanMasuk,
      created_at: existingWargaInvite.exists()
        ? existingWargaInvite.data()?.created_at || serverTimestamp()
        : serverTimestamp(),
      updated_at: serverTimestamp(),
    });

    // 3. Upsert Demo Ketua RT contact placeholder in invited_warga (for Pengurus WA contact lookup)
    const ketuaInviteRef = doc(db, 'invited_warga', SANDBOX_KETUA_INVITE_ID);
    const existingKetuaInvite = await getDoc(ketuaInviteRef);
    await setDoc(ketuaInviteRef, {
      perumahan_id: SANDBOX_PERUMAHAN_ID,
      nama: 'H. Ahmad Wijaya (Ketua RT Demo)',
      no_rumah: 'A1 / 00',
      no_kk: '3275010101900000',
      no_hp: SANDBOX_KETUA_PHONE_NORM,
      email: '',
      pin_awal: SANDBOX_WARGA_PIN,
      role: 'ketua_rt',
      status:
        existingKetuaInvite.exists() && existingKetuaInvite.data()?.activated_uid
          ? 'active'
          : 'pending',
      status_hunian: 'aktif',
      is_deleted: false,
      ...(existingKetuaInvite.exists() && existingKetuaInvite.data()?.activated_uid
        ? { activated_uid: existingKetuaInvite.data()?.activated_uid }
        : {}),
      bulan_masuk: bulanMasuk,
      created_at: existingKetuaInvite.exists()
        ? existingKetuaInvite.data()?.created_at || serverTimestamp()
        : serverTimestamp(),
      updated_at: serverTimestamp(),
    });

    // 4. Sample Neighborhood Announcements (idempotent create)
    const info1Ref = doc(db, 'perumahan', SANDBOX_PERUMAHAN_ID, 'pengumuman', 'demo_info_1');
    const info1Snap = await getDoc(info1Ref);
    if (!info1Snap.exists()) {
      await setDoc(info1Ref, {
        judul: 'Kerja Bakti & Pembersihan Drainase Akhir Pekan',
        isi: 'Diharapkan seluruh warga Blok A–C dapat berpartisipasi dalam kerja bakti lingkungan hari Minggu pukul 07.00 WIB. Peralatan kebersihan tersedia di Pos Utama.',
        penting: true,
        author_uid: adminUser.uid,
        author_nama: 'Pengurus RT 01',
        created_at: serverTimestamp(),
      });
    }

    const info2Ref = doc(db, 'perumahan', SANDBOX_PERUMAHAN_ID, 'pengumuman', 'demo_info_2');
    const info2Snap = await getDoc(info2Ref);
    if (!info2Snap.exists()) {
      await setDoc(info2Ref, {
        judul: 'Jadwal Pengangkutan Sampah Rutin',
        isi: 'Pengangkutan sampah rumah tangga berlangsung setiap hari Senin, Rabu, dan Sabtu pagi pukul 06.30 WIB. Mohon pilah sampah organik dan anorganik.',
        penting: false,
        author_uid: adminUser.uid,
        author_nama: 'Pengurus RT 01',
        created_at: serverTimestamp(),
      });
    }

    // 5. Sample Cash Ledger Transactions (idempotent)
    const kas1Ref = doc(db, 'perumahan', SANDBOX_PERUMAHAN_ID, 'transaksi_kas', 'demo_kas_1');
    const kas1Snap = await getDoc(kas1Ref);
    if (!kas1Snap.exists()) {
      await setDoc(kas1Ref, {
        jenis: 'masuk',
        kategori: 'Iuran Warga',
        keterangan: 'Penerimaan iuran rutin warga periode berjalan (Contoh Demo)',
        nominal: 3750000,
        sumber: 'manual',
        status: 'sah',
        created_by_uid: adminUser.uid,
        created_by_nama: 'Bendahara Demo',
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      });
    }

    const kas2Ref = doc(db, 'perumahan', SANDBOX_PERUMAHAN_ID, 'transaksi_kas', 'demo_kas_2');
    const kas2Snap = await getDoc(kas2Ref);
    if (!kas2Snap.exists()) {
      await setDoc(kas2Ref, {
        jenis: 'keluar',
        kategori: 'Keamanan & Kebersihan',
        keterangan: 'Perawatan lampu jalan cluster & perlengkapan pos gerbang',
        nominal: 450000,
        sumber: 'manual',
        status: 'sah',
        created_by_uid: adminUser.uid,
        created_by_nama: 'Bendahara Demo',
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      });
    }

    // 6. Sample Once-Off Bill
    const sekaliRef = doc(
      db,
      'perumahan',
      SANDBOX_PERUMAHAN_ID,
      'iuran_sekali_bayar',
      'demo_sekali_1'
    );
    const sekaliSnap = await getDoc(sekaliRef);
    if (!sekaliSnap.exists()) {
      await setDoc(sekaliRef, {
        perumahan_id: SANDBOX_PERUMAHAN_ID,
        judul: 'Dana Sosial & Perbaikan Gerbang',
        nominal: 50000,
        keterangan: 'Contoh iuran insidental lingkungan (opsional uji coba).',
        aktif: true,
        created_by: adminUser.uid,
        created_at: serverTimestamp(),
      });
    }

    // 7. Current-month unpaid Dues Bill linked to Budi Santoso's No. KK (`3275010101900001`)
    const tagihanId = `${SANDBOX_PERUMAHAN_ID}_${SANDBOX_WARGA_NO_KK}_${periodeBulan}`;
    const tagihanRef = doc(db, 'tagihan_iuran', tagihanId);
    const tagihanSnap = await getDoc(tagihanRef);
    if (!tagihanSnap.exists()) {
      await setDoc(tagihanRef, {
        perumahan_id: SANDBOX_PERUMAHAN_ID,
        warga_id: SANDBOX_WARGA_NO_KK,
        nama_warga: 'Budi Santoso (Demo Warga)',
        no_rumah: 'A1 / 01',
        no_kk: SANDBOX_WARGA_NO_KK,
        periode_bulan: periodeBulan,
        bulan,
        tahun,
        nominal: 125000,
        total_nominal: 125000,
        rincian_pos: [
          { id: 'pos_keamanan', nama: 'Keamanan & Satpam', nominal: 75000 },
          { id: 'pos_kebersihan', nama: 'Kebersihan & Sampah', nominal: 50000 },
        ],
        tipe: 'rutin',
        keterangan: `Iuran Rutin ${periodeBulan} (Contoh Demo)`,
        status: 'belum_bayar',
        created_by_uid: adminUser.uid,
        created_by_nama: 'Pengurus RT Demo',
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      });
    } else if (tagihanSnap.data()?.status !== 'belum_bayar') {
      await updateDoc(tagihanRef, {
        status: 'belum_bayar',
        updated_at: serverTimestamp(),
      });
    }

    return {
      perumahanId: SANDBOX_PERUMAHAN_ID,
      wargaPhone: SANDBOX_WARGA_PHONE_DISPLAY,
      wargaPin: SANDBOX_WARGA_PIN,
      ketuaPhone: '081200001100',
      ketuaPin: SANDBOX_WARGA_PIN,
      wasResidentRecreated,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `perumahan/${SANDBOX_PERUMAHAN_ID}`);
    throw err;
  }
}
