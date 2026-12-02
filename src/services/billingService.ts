import {
  addDoc,
  collection,
  doc,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
} from 'firebase/firestore';
import { db } from '../firebase';
import { handleFirestoreError, OperationType } from '../lib/firestoreErrors';
import type {
  PembayaranLangganan,
  PlatformAnnouncement,
  PlatformBillingConfig,
  TargetedBanner,
} from '../types/guyub';

export const DEFAULT_BILLING_CONFIG: PlatformBillingConfig = {
  harga_per_kk_bulanan: 500,
  harga_per_kk_tahunan: 5000,
  durasi_trial_hari: 30,
  catatan_perubahan_harga: '',
  metode_aktif: 'keduanya',
  qris_image_url: '',
  qris_nama_merchant: 'Homyx Perumahan Official',
  payment_link_bulanan_url: '',
  payment_link_tahunan_url: '',
  bank_nama: 'BCA',
  bank_norek: '',
  bank_atas_nama: 'PT Homyx Digital Nusantara',
  whatsapp_admin_pusat: '',
  email_admin_pusat: 'halo@homyx.id',
};

export function calculateSubscriptionFee(
  kkAktif: number,
  paket: 'bulanan' | 'tahunan',
  config: PlatformBillingConfig
): { jumlahKk: number; tarifPerKk: number; totalTagihan: number } {
  const jumlahKk = Math.max(1, kkAktif);
  const tarifPerKk =
    paket === 'tahunan' ? config.harga_per_kk_tahunan : config.harga_per_kk_bulanan;
  return {
    jumlahKk,
    tarifPerKk,
    totalTagihan: jumlahKk * tarifPerKk,
  };
}

export async function updatePlatformBillingConfig(
  config: PlatformBillingConfig
): Promise<void> {
  const path = 'platform_config/billing';
  try {
    await setDoc(doc(db, 'platform_config', 'billing'), {
      ...config,
      updated_at: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function createPlatformAnnouncement(payload: {
  judul: string;
  isi: string;
  tipe: PlatformAnnouncement['tipe'];
  dibuat_oleh: string;
}): Promise<void> {
  const path = 'platform_announcements';
  try {
    await addDoc(collection(db, 'platform_announcements'), {
      judul: payload.judul.trim(),
      isi: payload.isi.trim(),
      tipe: payload.tipe,
      aktif: true,
      dibuat_oleh: payload.dibuat_oleh,
      created_at: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function createTargetedBanner(payload: {
  judul: string;
  isi: string;
  tipe: TargetedBanner['tipe'];
  scope: TargetedBanner['scope'];
  perumahan_id: string;
  target_uid?: string;
  target_label?: string;
  dibuat_oleh: string;
}): Promise<void> {
  const path = 'targeted_banners';
  try {
    const docData: Record<string, unknown> = {
      judul: payload.judul.trim(),
      isi: payload.isi.trim(),
      tipe: payload.tipe,
      scope: payload.scope,
      perumahan_id: payload.perumahan_id,
      aktif: true,
      dibuat_oleh: payload.dibuat_oleh,
      created_at: serverTimestamp(),
    };
    if (payload.scope === 'user' && payload.target_uid) {
      docData.target_uid = payload.target_uid;
    }
    if (payload.target_label && payload.target_label.trim()) {
      docData.target_label = payload.target_label.trim().slice(0, 200);
    }
    await addDoc(collection(db, 'targeted_banners'), docData);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function submitPembayaranLangganan(payload: {
  perumahan_id: string;
  nama_perumahan: string;
  paket_dipilih: 'bulanan' | 'tahunan';
  jumlah_kk_aktif: number;
  tarif_per_kk: number;
  total_tagihan: number;
  bukti_url: string;
  dibayar_oleh_nama: string;
}): Promise<void> {
  const path = 'pembayaran_langganan';
  try {
    await addDoc(collection(db, 'pembayaran_langganan'), {
      perumahan_id: payload.perumahan_id,
      nama_perumahan: payload.nama_perumahan,
      paket_dipilih: payload.paket_dipilih,
      jumlah_kk_aktif: payload.jumlah_kk_aktif,
      tarif_per_kk: payload.tarif_per_kk,
      total_tagihan: payload.total_tagihan,
      bukti_url: payload.bukti_url,
      dibayar_oleh_nama: payload.dibayar_oleh_nama,
      status: 'menunggu_verifikasi',
      created_at: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

/**
 * Super Admin verifies SaaS subscription payment and atomically extends perumahan active period via runTransaction.
 */
export async function verifyPembayaranLangganan(
  trx: PembayaranLangganan,
  decision: 'lunas' | 'ditolak',
  adminName: string,
  catatanAdmin = ''
): Promise<void> {
  const trxRef = doc(db, 'pembayaran_langganan', trx.id);
  const perumahanRef = doc(db, 'perumahan', trx.perumahan_id);

  try {
    await runTransaction(db, async (tx) => {
      const trxSnap = await tx.get(trxRef);
      if (!trxSnap.exists()) {
        throw new Error('Data pembayaran langganan tidak ditemukan.');
      }
      const currentTrx = trxSnap.data() as PembayaranLangganan;
      if (currentTrx.status !== 'menunggu_verifikasi') {
        throw new Error('Transaksi ini sudah diproses sebelumnya.');
      }

      if (decision === 'lunas') {
        const perumahanSnap = await tx.get(perumahanRef);
        if (!perumahanSnap.exists()) {
          throw new Error('Data perumahan tidak ditemukan.');
        }
        const currentPerumahan = perumahanSnap.data();
        const currentExpiry: Timestamp | undefined = currentPerumahan.masa_aktif_hingga;
        const baseMs =
          currentExpiry && currentExpiry.toMillis() > Date.now()
            ? currentExpiry.toMillis()
            : Date.now();
        const addDays = trx.paket_dipilih === 'tahunan' ? 365 : 30;
        const nextExpiry = Timestamp.fromMillis(baseMs + addDays * 24 * 60 * 60 * 1000);

        tx.update(perumahanRef, {
          paket_langganan: trx.paket_dipilih,
          masa_aktif_hingga: nextExpiry,
          status_aktif: true,
          updated_at: serverTimestamp(),
        });
      }

      tx.update(trxRef, {
        status: decision,
        verified_by: adminName,
        verified_at: serverTimestamp(),
        catatan_admin: catatanAdmin.trim(),
      });
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `pembayaran_langganan/${trx.id}`);
  }
}
