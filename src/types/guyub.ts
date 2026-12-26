import type { Timestamp } from 'firebase/firestore';

export type UserRole =
  | 'super_admin'
  | 'ketua_rt'
  | 'sekretaris'
  | 'bendahara'
  | 'pengurus'
  | 'security'
  | 'satpam'
  | 'warga';

export type StatusHunian = 'aktif' | 'alumni';

export interface PlatformBillingConfig {
  harga_per_kk_bulanan: number;
  harga_per_kk_tahunan: number;
  durasi_trial_hari: number;
  catatan_perubahan_harga?: string;
  metode_aktif: 'qris_statis' | 'payment_link' | 'keduanya';
  qris_image_url?: string;
  qris_nama_merchant?: string;
  payment_link_bulanan_url?: string;
  payment_link_tahunan_url?: string;
  bank_nama?: string;
  bank_norek?: string;
  bank_atas_nama?: string;
  whatsapp_admin_pusat?: string;
  email_admin_pusat?: string;
  updated_at?: Timestamp;
}

export interface PlatformAnnouncement {
  id: string;
  judul: string;
  isi: string;
  tipe: 'info_harga' | 'pembaruan_fitur' | 'peringatan';
  aktif: boolean;
  dibuat_oleh: string;
  created_at: Timestamp | null;
}

export interface TargetedBanner {
  id: string;
  judul: string;
  isi: string;
  tipe: 'peringatan' | 'pembaruan_fitur';
  scope: 'perumahan' | 'user';
  perumahan_id: string;
  target_uid?: string;
  target_label?: string;
  aktif: boolean;
  dibuat_oleh: string;
  created_at: Timestamp | null;
}

export interface PembayaranLangganan {
  id: string;
  perumahan_id: string;
  nama_perumahan: string;
  paket_dipilih: 'bulanan' | 'tahunan';
  jumlah_kk_aktif: number;
  tarif_per_kk: number;
  total_tagihan: number;
  biaya_admin?: number;
  total_bayar?: number;
  invoice_number?: string;
  invoiceNumber?: string;
  metode_pembayaran?: string;
  bukti_url?: string;
  dibayar_oleh_nama?: string;
  status:
    | 'menunggu_verifikasi'
    | 'menunggu_pembayaran'
    | 'pending'
    | 'lunas'
    | 'paid'
    | 'kedaluwarsa'
    | 'expired'
    | 'ditolak'
    | 'gagal'
    | string;
  verified_by?: string;
  verified_at?: Timestamp | null;
  paid_at?: Timestamp | null;
  catatan_admin?: string;
  created_at: Timestamp | null;
}

export interface InvitedWarga {
  id: string;
  perumahan_id: string;
  nama: string;
  no_rumah?: string;
  no_kk?: string;
  nik?: string;
  no_hp?: string;
  email?: string;
  pin_awal?: string;
  pin_version?: number;
  role: UserRole;
  status: 'pending' | 'active';
  status_hunian: StatusHunian;
  is_deleted: boolean;
  deleted_at?: Timestamp | null;
  deleted_by?: string;
  activated_uid?: string;
  bulan_masuk?: string;
  created_at: Timestamp | null;
}

export interface UserMapping {
  perumahan_id: string;
  role: UserRole;
  invite_id?: string;
  updated_at: Timestamp | null;
}

export interface RincianPosSnapshotItem {
  id?: string;
  nama: string;
  nominal: number;
}

export interface PosIuranItem {
  id: string;
  nama: string;
  nominal: number;
  created_periode?: string;
  berlaku_mulai?: string;
}

export interface PengaturanPembayaranWarga {
  metode_aktif: 'qris_statis' | 'payment_link' | 'keduanya' | 'transfer_bank';
  qris_image_url?: string;
  qris_nama_merchant?: string;
  payment_link_url?: string;
  payment_link_label?: string;
  bank_nama?: string;
  bank_norek?: string;
  bank_atas_nama?: string;
}

export interface CustomSuratVariable {
  id: string;
  label: string;
  token: string;
}

export interface PengaturanSurat {
  kop_baris_1: string;
  kop_baris_2: string;
  kop_baris_3: string;
  format_nomor_surat: string;
  nama_penandatangan: string;
  jabatan_penandatangan: string;
  stempel_ttd_url?: string;
  tampilkan_ttd_rw?: boolean;
  label_mengetahui_rw?: string;
  jabatan_penandatangan_rw?: string;
  nama_penandatangan_rw?: string;
  stempel_ttd_rw_url?: string;
  jenis_surat_tersedia: string[];
  variabel_custom?: CustomSuratVariable[];
  variabel_standar_nonaktif?: string[];
  variabel_standar_urutan?: string[];
}

export interface NomorPentingItem {
  id: string;
  nama: string;
  nomor: string;
  kategori: 'Darurat' | 'Keamanan' | 'Kesehatan' | 'Pengurus' | 'Utilitas';
  isWa: boolean;
}

export interface CctvItem {
  id: string;
  nama_titik: string;
  lokasi: string;
  stream_url: string;
  tipe_stream: 'youtube' | 'hls' | 'embed' | 'direct';
  aktif: boolean;
  khusus_pengurus: boolean;
}

export interface Perumahan {
  id: string;
  nama_perumahan: string;
  rt_rw: string;
  kelurahan?: string;
  kecamatan?: string;
  kota?: string;
  alamat_sekretariat?: string;
  kontak_pengurus?: string;
  paket_langganan: 'trial' | 'bulanan' | 'tahunan';
  masa_aktif_hingga: Timestamp | null;
  status_aktif: boolean;
  pos_iuran_rutin: PosIuranItem[];
  total_iuran_rutin: number;
  tanggal_jatuh_tempo: number;
  pengaturan_pembayaran: PengaturanPembayaranWarga;
  pengaturan_surat: PengaturanSurat;
  counter_nomor_surat: number;
  nomor_penting: NomorPentingItem[];
  daftar_cctv: CctvItem[];
}

export interface WargaDirectoryUser {
  uid: string;
  perumahan_id?: string;
  nama: string;
  no_rumah: string;
  no_kk?: string;
  role: Exclude<UserRole, 'super_admin'>;
  status_hunian: StatusHunian;
  is_deleted: boolean;
  deleted_at?: Timestamp | null;
  deleted_by?: string;
  bulan_masuk?: string;
  created_at: Timestamp | null;
  updated_at: Timestamp | null;
}

export interface WargaPrivatePii {
  uid: string;
  nik?: string;
  no_kk?: string;
  no_hp?: string;
  email?: string;
  ttl?: string;
  agama?: string;
  pekerjaan?: string;
  jenis_kelamin?: string;
  status_perkawinan?: string;
  kewarganegaraan?: string;
  variabel_custom?: Record<string, string>;
  updated_at: Timestamp | null;
}

export interface IuranSekaliBayar {
  id: string;
  perumahan_id?: string;
  judul: string;
  nominal: number;
  keterangan?: string;
  aktif: boolean;
  created_by: string;
  created_at: Timestamp | null;
}

export interface TagihanIuran {
  id: string;
  perumahan_id: string;
  warga_id: string;
  uid_warga?: string;
  nama_warga: string;
  no_rumah: string;
  no_kk?: string;
  periode_bulan: string;
  bulan: number;
  tahun: number;
  nominal: number;
  total_nominal?: number;
  rincian_pos?: RincianPosSnapshotItem[];
  pos_id?: string;
  is_susulan?: boolean;
  tipe: 'rutin' | 'sekali_bayar';
  keterangan?: string;
  status: 'belum_bayar' | 'menunggu_verifikasi' | 'lunas' | 'ditolak' | 'dibatalkan';
  metode?: 'transfer_qris' | 'tunai' | 'belum_dipilih';
  bukti_url?: string;
  batch_id?: string;
  kas_id?: string;
  verified_by?: string;
  alasan_batal?: string;
  dibatalkan_oleh?: string;
  created_by_uid?: string;
  created_by_nama?: string;
  created_at: Timestamp | null;
  updated_at: Timestamp | null;
}

export interface PembayaranIuran {
  id: string;
  perumahan_id?: string;
  batch_id?: string;
  uid_warga?: string;
  nama_warga: string;
  no_rumah: string;
  no_kk?: string;
  tipe: 'rutin' | 'sekali_bayar';
  tagihan_id?: string;
  periode_bulan: number;
  periode_tahun: number;
  nominal: number;
  total_nominal?: number;
  rincian_pos?: RincianPosSnapshotItem[];
  pos_id?: string;
  is_susulan?: boolean;
  metode: 'transfer_qris' | 'tunai' | 'belum_dipilih';
  bukti_url?: string;
  status: 'belum_bayar' | 'menunggu_verifikasi' | 'lunas' | 'ditolak' | 'dibatalkan';
  alasan_batal?: string;
  dibatalkan_oleh?: string;
  verified_by?: string;
  kas_id?: string;
  created_at: Timestamp | null;
  updated_at: Timestamp | null;
}

export interface TransaksiKas {
  id: string;
  jenis: 'masuk' | 'keluar';
  kategori: string;
  keterangan: string;
  nominal: number;
  sumber: 'manual' | 'iuran_otomatis';
  status: 'sah' | 'dibatalkan';
  alasan_batal?: string;
  dibatalkan_oleh?: string;
  bukti_url?: string;
  created_by_uid: string;
  created_by_nama: string;
  created_at: Timestamp | null;
  updated_at: Timestamp | null;
}

export interface Pengumuman {
  id: string;
  judul: string;
  isi: string;
  penting: boolean;
  foto_url?: string;
  author_uid: string;
  author_nama: string;
  created_at: Timestamp | null;
}

export interface LaporanWarga {
  id: string;
  pelapor_uid: string;
  pelapor_nama: string;
  no_rumah?: string;
  kategori: 'Keamanan' | 'Kebersihan' | 'Fasilitas' | 'Sosial' | 'Lainnya';
  judul: string;
  deskripsi: string;
  foto_url?: string;
  status: 'baru' | 'diproses' | 'selesai';
  tanggapan_pengurus?: string;
  created_at: Timestamp | null;
  updated_at: Timestamp | null;
}

export interface TemplateSurat {
  id: string;
  perumahan_id: string;
  nama_jenis_surat: string;
  format_nomor_khusus?: string;
  syarat_lampiran_wajib?: string;
  redaksi_isi_surat: string;
  nama_file_asli?: string;
  aktif: boolean;
  created_by_uid?: string;
  created_by_nama?: string;
  created_at: Timestamp | null;
  updated_at: Timestamp | null;
}

export interface PengajuanSurat {
  id: string;
  pemohon_uid: string;
  pemohon_nama: string;
  no_rumah?: string;
  nik?: string;
  no_kk?: string;
  ttl?: string;
  jenis_kelamin?: string;
  status_perkawinan?: string;
  kewarganegaraan?: string;
  agama?: string;
  pekerjaan?: string;
  variabel_custom?: Record<string, string>;
  template_id?: string;
  jenis_surat: string;
  keperluan: string;
  lampiran_url?: string;
  keterangan_lampiran?: string;
  status: 'menunggu' | 'disetujui' | 'ditolak';
  nomor_surat?: string;
  catatan_pengurus?: string;
  approved_by?: string;
  approved_at?: Timestamp | null;
  created_at: Timestamp | null;
}

export interface SinyalDarurat {
  id: string;
  pengirim_uid: string;
  pengirim_nama: string;
  no_rumah: string;
  jenis_darurat: string;
  catatan?: string;
  status: 'aktif' | 'ditangani' | 'selesai';
  ditangani_oleh?: string;
  created_at: Timestamp | null;
  updated_at: Timestamp | null;
}

export interface FaqPanduan {
  id: string;
  target_role: 'warga' | 'satpam' | 'pengurus' | 'admin_guyub';
  kategori: string;
  pertanyaan: string;
  jawaban: string;
  urutan: number;
}

export type BugCategory =
  | 'Masalah UI / Tampilan'
  | 'Data Tidak Akurat'
  | 'Error / Bug Sistem'
  | 'Lainnya';

export interface LaporanBug {
  id: string;
  pelapor_uid: string;
  pelapor_nama: string;
  pelapor_email?: string;
  perumahan_id: string;
  nama_perumahan?: string;
  no_rumah?: string;
  role?: UserRole;
  kategori: BugCategory;
  halaman_fitur: string;
  judul: string;
  deskripsi: string;
  screenshot_url?: string;
  status: 'baru' | 'ditinjau' | 'selesai';
  catatan_admin?: string;
  created_at: Timestamp | null;
  updated_at: Timestamp | null;
}

export type AuditCategory =
  | 'Tagihan & Iuran'
  | 'Keuangan Kas'
  | 'Data Warga'
  | 'Pengaturan & Backup'
  | 'Surat & Pengumuman'
  | 'Kelola Konten (CMS)'
  | 'Lainnya';

export interface LogAktivitasAdmin {
  id: string;
  perumahan_id: string;
  actor_uid: string;
  actor_nama: string;
  actor_email?: string;
  actor_role: UserRole;
  kategori: AuditCategory;
  jenis_aktivitas: string;
  detail: string;
  target_info?: string;
  created_at: Timestamp | null;
}

export type CmsCategory =
  | 'Pengumuman Lingkungan'
  | 'Agenda Kegiatan'
  | 'Tata Tertib'
  | 'Banner Info Utama';

export interface CmsContent {
  id: string;
  title: string;
  category: CmsCategory;
  content: string;
  status: 'draft' | 'published';
  perumahan_id: string;
  imageUrl?: string | null;
  isPinned?: boolean;
  authorName?: string;
  authorEmail?: string;
  authorRole?: 'admin' | 'superadmin';
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export type JenisPermohonanHapusAkun = 'hapus_akun_permanen' | 'hapus_data_pribadi';
export type TipeProsesHapusAkun = 'pengajuan_admin' | 'mandiri_instan';
export type StatusPermohonanHapusAkun =
  | 'menunggu'
  | 'diproses'
  | 'selesai'
  | 'ditolak'
  | 'dibatalkan';

export interface PermohonanHapusAkun {
  id: string;
  pemohon_uid: string;
  pemohon_nama: string;
  pemohon_email?: string;
  pemohon_no_hp?: string;
  perumahan_id: string;
  nama_perumahan?: string;
  no_rumah?: string;
  role: UserRole;
  jenis_permintaan: JenisPermohonanHapusAkun;
  tipe_proses: TipeProsesHapusAkun;
  alasan?: string;
  status: StatusPermohonanHapusAkun;
  catatan_admin?: string;
  diproses_oleh?: string;
  created_at: Timestamp | null;
  updated_at: Timestamp | null;
}

export type SecurityLoginMethod = 'google' | 'email_password' | 'phone_pin' | 'session_sync';
export type SecurityLoginOutcome = 'success' | 'unregistered' | 'recovered';

export interface SecurityLoginEvent {
  id: string;
  uid: string;
  identifier_label: string;
  perumahan_id: string;
  role: UserRole | 'unregistered';
  method: SecurityLoginMethod;
  outcome: SecurityLoginOutcome;
  device_id: string;
  user_agent_summary: string;
  failed_attempts_before: number;
  is_new_device: boolean;
  created_at: Timestamp | null;
}

export type SecurityAlertSource =
  | 'activity_audit'
  | 'login_guard'
  | 'deletion_monitor'
  | 'quota_monitor'
  | 'manual';
export type SecurityAlertCategory =
  | 'Aktivitas Sensitif Pengurus'
  | 'Aksi Super Admin'
  | 'Lonjakan Aktivitas'
  | 'Login Tidak Wajar'
  | 'Percobaan Gagal Berulang'
  | 'Akses Akun Tak Terdaftar'
  | 'Permohonan Hapus Akun / PDP'
  | 'Kuota & Infrastruktur';
export type SecurityAlertSeverity = 'kritis' | 'tinggi' | 'sedang' | 'rendah';
export type SecurityAlertStatus = 'baru' | 'ditinjau' | 'selesai' | 'diabaikan';

export interface SecurityAlert {
  id: string;
  ref_key: string;
  source: SecurityAlertSource;
  category: SecurityAlertCategory;
  severity: SecurityAlertSeverity;
  title: string;
  description: string;
  perumahan_id: string;
  actor_uid: string;
  actor_label: string;
  status: SecurityAlertStatus;
  catatan_admin?: string;
  reviewed_by?: string;
  created_at: Timestamp | null;
  updated_at: Timestamp | null;
}

export interface SecurityAccountControl {
  uid: string;
  perumahan_id: string;
  target_label: string;
  is_blocked: boolean;
  revoked_after_epoch_sec: number;
  reason: string;
  action_by: string;
  created_at: Timestamp | null;
  updated_at: Timestamp | null;
}

export interface UsageTelemetrySnapshot {
  id: string;
  captured_by: string;
  cloudinary_plan?: string;
  cloudinary_storage_bytes?: number;
  cloudinary_bandwidth_bytes?: number;
  cloudinary_credits_pct?: number;
  cloudflare_requests_24h?: number;
  cloudflare_threats_24h?: number;
  cloudflare_bandwidth_bytes?: number;
  firestore_tenants_count: number;
  firestore_users_count: number;
  firestore_logs_count: number;
  created_at: Timestamp | null;
}

export interface CloudinaryTelemetryData {
  configured: boolean;
  cloudName: string | null;
  missingVars: string[];
  error: string | null;
  plan?: string;
  lastUpdated?: string | null;
  storageBytes?: number | null;
  storageLimitBytes?: number | null;
  bandwidthBytes?: number | null;
  bandwidthLimitBytes?: number | null;
  transformationsUsage?: number | null;
  transformationsLimit?: number | null;
  objectsUsage?: number | null;
  objectsLimit?: number | null;
  creditsUsage?: number | null;
  creditsLimit?: number | null;
  creditsUsedPercent?: number | null;
  resourcesCount?: number | null;
  derivedResourcesCount?: number | null;
}

export interface CloudflareTelemetryData {
  configured: boolean;
  zoneId: string | null;
  missingVars: string[];
  error: string | null;
  windowLabel?: string;
  requestsTotal?: number;
  cachedRequestsTotal?: number;
  bytesTotal?: number;
  cachedBytesTotal?: number;
  threatsTotal?: number;
  pageViewsTotal?: number;
  uniquesTotal?: number;
  wafAvailable?: boolean;
  wafNote?: string | null;
  wafEvents?: Array<{ action: string; count: number }>;
}

export interface InfraTelemetryResponse {
  endpointAvailable: boolean;
  endpointMessage?: string;
  fetchedAt?: string;
  cloudinary?: CloudinaryTelemetryData;
  cloudflare?: CloudflareTelemetryData;
}

export interface FirestoreCapacityMetrics {
  fetchedAt: string;
  tenantsCount: number;
  totalResidentDirCount: number;
  invitedWargaCount: number;
  tagihanCount: number;
  pembayaranCount: number;
  adminLogsCount: number;
  loginEventsCount: number;
  securityAlertsCount: number;
  bugReportsCount: number;
  deletionRequestsCount: number;
  totalEstimatedDocs: number;
  tenantBreakdown: Array<{
    perumahanId: string;
    namaPerumahan: string;
    usersCount: number;
    pembayaranCount: number;
  }>;
}


