import { useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  ArchiveRestore,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Home,
  PhoneForwarded,
  Plus,
  Search,
  Trash2,
  Upload,
  UserCheck,
  X,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { recordAdminActivity, type AdminAuditActor } from '../services/auditService';
import {
  emptyArchivedWarga,
  gantiPenghuniRumah,
  inviteWarga,
  migrateWargaContact,
  normalizePhoneTo628,
  permanentDeleteWarga,
  restoreWarga,
  serahTerimaJabatan,
  softDeleteWarga,
} from '../services/perumahanService';
import type {
  InvitedWarga,
  UserRole,
  WargaDirectoryUser,
  WargaPrivatePii,
} from '../types/guyub';
import { maskIdentifier, parseCsvLines } from '../utils/imageCompressor';

interface TabWargaProps {
  perumahanId: string;
  userUid: string;
  userEmail?: string;
  actorNama?: string;
  role: UserRole;
  wargaList: WargaDirectoryUser[];
  piiMap: Record<string, WargaPrivatePii>;
  inviteList: InvitedWarga[];
}

export type ImportableRole = Exclude<UserRole, 'super_admin'>;

export interface ParsedImportRow {
  rowIndex: number;
  nama: string;
  no_rumah: string;
  no_kk: string;
  nik: string;
  no_hp: string;
  normalized_hp: string;
  email: string;
  pin_awal: string;
  raw_role: string;
  role: Exclude<UserRole, 'super_admin'>;
  perumahan_id: string;
  isValid: boolean;
  isDuplicate?: boolean;
  validationNote?: string;
}

const ROLE_DISPLAY_LABELS: Record<Exclude<UserRole, 'super_admin'>, string> = {
  ketua_rt: 'Ketua RT (ketua_rt)',
  sekretaris: 'Sekretaris (sekretaris)',
  bendahara: 'Bendahara (bendahara)',
  pengurus: 'Pengurus (pengurus)',
  satpam: 'Satpam (satpam)',
  security: 'Satpam / Security (security)',
  warga: 'Warga Biasa (warga)',
};

/**
 * Normalisasi Otomatis Kolom Peran / Jabatan (Case-Insensitive & Trim Spasi)
 */
export function normalizeImportedRole(rawInput: unknown): Exclude<UserRole, 'super_admin'> {
  const cleaned = String(rawInput ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');

  if (!cleaned) return 'warga';

  if (
    cleaned === 'rt' ||
    cleaned === 'ketua rt' ||
    cleaned === 'ketua_rt' ||
    cleaned === 'pak rt'
  ) {
    return 'ketua_rt';
  }

  if (cleaned === 'sekretaris' || cleaned === 'sekretaris rt') {
    return 'sekretaris';
  }

  if (cleaned === 'bendahara' || cleaned === 'bendahara rt') {
    return 'bendahara';
  }

  if (
    cleaned === 'satpam' ||
    cleaned === 'security' ||
    cleaned === 'keamanan' ||
    cleaned === 'hansip'
  ) {
    return 'satpam';
  }

  if (cleaned === 'pengurus' || cleaned === 'admin') {
    return 'pengurus';
  }

  if (cleaned === 'warga' || cleaned === 'warga biasa') {
    return 'warga';
  }

  return 'warga';
}

/**
 * Konversi Tipe Data Aman untuk No. KK, NIK, No. HP, dan PIN
 * Mencegah 16 digit angka berubah menjadi notasi ilmiah (E+15)
 * dan mengembalikan angka 0 di depan No. HP yang terpotong oleh Excel.
 */
function sanitizeExcelTextValue(
  rawVal: unknown,
  options: { isPhone?: boolean; isSixteenDigitId?: boolean; isPin?: boolean } = {}
): string {
  if (rawVal === null || rawVal === undefined) {
    return options.isPin ? '123456' : '';
  }

  let str = '';

  if (typeof rawVal === 'number') {
    if (Number.isFinite(rawVal)) {
      str = BigInt(Math.round(rawVal)).toString();
    } else {
      str = String(rawVal);
    }
  } else {
    str = String(rawVal).trim().replace(/^'+/, '');
    // Jika string berbentuk notasi ilmiah seperti "3.27601E+15" atau "3,27601E+15"
    const sciCandidate = str.replace(',', '.');
    if (/^[+-]?\d+(?:\.\d+)?[eE][+-]?\d+$/.test(sciCandidate)) {
      const parsedNum = Number(sciCandidate);
      if (Number.isFinite(parsedNum)) {
        str = BigInt(Math.round(parsedNum)).toString();
      }
    }
  }

  str = str.trim();

  if (options.isSixteenDigitId) {
    // Hilangkan spasi atau tanda strip jika ada pada NIK/KK
    const digitsOnly = str.replace(/[\s.-]/g, '');
    if (/^\d+$/.test(digitsOnly)) {
      str = digitsOnly;
    }
  }

  if (options.isPhone) {
    const cleanedPhone = str.replace(/[\s.-]/g, '');
    // Jika Excel memotong angka 0 di depan nomor HP Indonesia (misal 81299887766)
    if (/^8\d{7,13}$/.test(cleanedPhone)) {
      str = `0${cleanedPhone}`;
    } else {
      str = cleanedPhone;
    }
  }

  if (options.isPin) {
    // Jika PIN kosong, isi otomatis dengan '123456'
    if (!str) return '123456';
  }

  return str;
}

/**
 * Membaca matriks baris dari WorkSheet SheetJS dengan mengambil nilai mentah (cell.v)
 * untuk sel numerik agar presisi penuh (16 digit) tidak terpotong oleh format tampilan E+15.
 */
function extractMatrixFromWorksheet(sheet: XLSX.WorkSheet): unknown[][] {
  const ref = sheet['!ref'];
  if (!ref) return [];
  const range = XLSX.utils.decode_range(ref);
  const rows: unknown[][] = [];

  for (let R = range.s.r; R <= range.e.r; ++R) {
    const row: unknown[] = [];
    let hasContent = false;
    for (let C = range.s.c; C <= range.e.c; ++C) {
      const addr = XLSX.utils.encode_cell({ r: R, c: C });
      const cell = sheet[addr] as XLSX.CellObject | undefined;
      if (!cell || cell.v === undefined || cell.v === null) {
        row.push('');
      } else {
        // Jika tipe sel string atau formatted text bukan notasi ilmiah, prioritaskan nilai asli
        if (cell.t === 'n') {
          row.push(cell.v);
        } else if (cell.w !== undefined && !/[eE][+-]?\d+/.test(cell.w)) {
          row.push(cell.w);
        } else {
          row.push(cell.v);
        }
        if (String(cell.v).trim() !== '') {
          hasContent = true;
        }
      }
    }
    if (hasContent) {
      rows.push(row);
    }
  }
  return rows;
}

/**
 * Mengubah matriks 2D (baris header + baris data) menjadi daftar ParsedImportRow.
 * - Mengizinkan beberapa warga berbeda memiliki No. KK yang sama (anggota keluarga satu rumah).
 * - Mencegah duplikasi individu dengan memeriksa No. HP (setelah dinormalisasi ke 628...) dan NIK
 *   terhadap database perumahan_id tersebut maupun duplikasi ganda di dalam file Excel/CSV.
 */
function buildParsedRowsFromMatrix(
  matrix: unknown[][],
  perumahanId: string,
  existingPhoneSet: Set<string> = new Set(),
  existingNikSet: Set<string> = new Set()
): ParsedImportRow[] {
  if (matrix.length < 2) return [];

  const rawHeaders = matrix[0].map((h) =>
    String(h ?? '')
      .trim()
      .toLowerCase()
      .replace(/\s+/g, ' ')
  );

  const findColIndex = (aliases: string[], fallbackIndex?: number): number => {
    for (const alias of aliases) {
      const idx = rawHeaders.indexOf(alias);
      if (idx !== -1) return idx;
    }
    for (const alias of aliases) {
      const idx = rawHeaders.findIndex((h) => h.includes(alias));
      if (idx !== -1) return idx;
    }
    return fallbackIndex !== undefined && fallbackIndex < rawHeaders.length ? fallbackIndex : -1;
  };

  const idxNama = findColIndex(['nama lengkap', 'nama', 'nama warga'], 0);
  const idxRumah = findColIndex(['blok / no. rumah', 'blok/no. rumah', 'no_rumah', 'no. rumah', 'no rumah', 'blok'], 1);
  const idxKk = findColIndex(['no. kk', 'no_kk', 'no kk', 'nomor kk', 'kk'], 2);
  const idxNik = findColIndex(['nik', 'no. nik', 'nomor nik'], 3);
  const idxHp = findColIndex(['no. hp', 'no_hp', 'no hp', 'nomor hp', 'whatsapp', 'telepon', 'hp'], 4);
  const idxEmail = findColIndex(['email', 'email google', 'alamat email'], 5);
  const idxPin = findColIndex(['pin', 'pin_awal', 'pin awal', 'password'], 6);
  const idxPeran = findColIndex(['peran', 'jabatan', 'role', 'peran / jabatan'], 7);

  const result: ParsedImportRow[] = [];
  const seenPhonesInFile = new Set<string>();
  const seenNiksInFile = new Set<string>();

  for (let i = 1; i < matrix.length; i++) {
    const row = matrix[i];
    if (!row || row.length === 0) continue;

    const getCell = (colIdx: number): unknown => (colIdx >= 0 && colIdx < row.length ? row[colIdx] : '');

    const nama = String(getCell(idxNama) ?? '').trim();
    const no_rumah = String(getCell(idxRumah) ?? '').trim() || '-';
    const no_kk = sanitizeExcelTextValue(getCell(idxKk), { isSixteenDigitId: true });
    const nik = sanitizeExcelTextValue(getCell(idxNik), { isSixteenDigitId: true });
    const no_hp = sanitizeExcelTextValue(getCell(idxHp), { isPhone: true });
    const normalized_hp = no_hp ? normalizePhoneTo628(no_hp) : '';
    const cleanNik = nik && nik !== '-' ? nik.replace(/\D/g, '').trim() || nik.trim() : '';
    const email = String(getCell(idxEmail) ?? '').trim().toLowerCase();
    const pin_awal = sanitizeExcelTextValue(getCell(idxPin), { isPin: true });
    const raw_role = String(getCell(idxPeran) ?? '').trim();
    const role = normalizeImportedRole(raw_role);

    // Skip baris yang benar-benar kosong
    if (!nama && !no_hp && !email && !no_kk && !nik) {
      continue;
    }

    const hasContact = Boolean(no_hp || email);
    let isDuplicate = false;
    let validationNote: string | undefined;

    if (!nama) {
      validationNote = 'Nama Lengkap wajib diisi';
    } else if (!hasContact) {
      validationNote = 'Wajib isi No. HP atau Email';
    } else {
      const hpInDb = Boolean(normalized_hp && existingPhoneSet.has(normalized_hp));
      const nikInDb = Boolean(cleanNik && existingNikSet.has(cleanNik));
      const hpInFile = Boolean(normalized_hp && seenPhonesInFile.has(normalized_hp));
      const nikInFile = Boolean(cleanNik && seenNiksInFile.has(cleanNik));

      if (hpInDb || nikInDb) {
        isDuplicate = true;
        validationNote = 'No. HP / NIK sudah terdaftar di database perumahan ini';
      } else if (hpInFile || nikInFile) {
        isDuplicate = true;
        validationNote = 'No. HP / NIK ganda di dalam file Excel/CSV ini';
      }
    }

    if (normalized_hp) seenPhonesInFile.add(normalized_hp);
    if (cleanNik) seenNiksInFile.add(cleanNik);

    const isValid = Boolean(nama && hasContact && !isDuplicate);

    result.push({
      rowIndex: i,
      nama,
      no_rumah,
      no_kk,
      nik,
      no_hp,
      normalized_hp,
      email,
      pin_awal,
      raw_role,
      role,
      perumahan_id: perumahanId,
      isValid,
      isDuplicate,
      validationNote,
    });
  }

  return result;
}

export function TabWarga({
  perumahanId,
  userUid,
  userEmail,
  actorNama,
  role,
  wargaList,
  piiMap,
  inviteList,
}: TabWargaProps) {
  const isPimpinan = role === 'ketua_rt' || role === 'sekretaris' || role === 'pengurus';
  const isSecurity = role === 'security' || role === 'satpam';
  const isBendahara = role === 'bendahara';
  const auditActor: AdminAuditActor | undefined =
    isPimpinan || isBendahara
      ? { uid: userUid, nama: actorNama || 'Pengurus', email: userEmail, role }
      : undefined;

  const [subTab, setSubTab] = useState<'aktif' | 'alumni' | 'terhapus'>('aktif');
  const [search, setSearch] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [addFormError, setAddFormError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  // Add Warga Modal
  const [showAdd, setShowAdd] = useState(false);
  const [addNama, setAddNama] = useState('');
  const [addRumah, setAddRumah] = useState('');
  const [addKk, setAddKk] = useState('');
  const [addNik, setAddNik] = useState('');
  const [addHp, setAddHp] = useState('');
  const [addEmail, setAddEmail] = useState('');
  const [addPin, setAddPin] = useState('123456');
  const [addRole, setAddRole] = useState<Exclude<UserRole, 'super_admin'>>('warga');

  // Bulk Excel / CSV Import Modal
  const [showCsv, setShowCsv] = useState(false);
  const [importFileName, setImportFileName] = useState<string | null>(null);
  const [csvText, setCsvText] = useState(
    'Nama Lengkap,Blok / No. Rumah,No. KK,NIK,No. HP,Email,PIN,Peran\nSiti Aminah,A2/03,3276010101010001,3276015505800002,081299887766,siti@example.com,123456,Warga\nBudi Santoso,Pos Gerbang,3276010101010099,3276014404750009,081388776655,,123456,Satpam'
  );
  const [rawImportMatrix, setRawImportMatrix] = useState<unknown[][]>(() =>
    parseCsvLines(
      'Nama Lengkap,Blok / No. Rumah,No. KK,NIK,No. HP,Email,PIN,Peran\nSiti Aminah,A2/03,3276010101010001,3276015505800002,081299887766,siti@example.com,123456,Warga\nBudi Santoso,Pos Gerbang,3276010101010099,3276014404750009,081388776655,,123456,Satpam'
    )
  );
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Kumpulan No. HP (ternormalisasi ke 628...) dan NIK yang sudah terdaftar di perumahan_id ini
  const { existingPhoneSet, existingNikSet } = useMemo(() => {
    const phones = new Set<string>();
    const niks = new Set<string>();

    for (const inv of inviteList) {
      if (inv.is_deleted || inv.perumahan_id !== perumahanId) continue;
      const normHp = inv.no_hp ? normalizePhoneTo628(inv.no_hp) : '';
      if (normHp) phones.add(normHp);
      const cleanNik = (inv.nik || '').replace(/\D/g, '').trim() || (inv.nik || '').trim();
      if (cleanNik && cleanNik !== '-') niks.add(cleanNik);
    }

    for (const u of wargaList) {
      if (u.is_deleted || (u.perumahan_id && u.perumahan_id !== perumahanId)) continue;
      const pii = piiMap[u.uid];
      if (!pii) continue;
      const normHp = pii.no_hp ? normalizePhoneTo628(pii.no_hp) : '';
      if (normHp) phones.add(normHp);
      const cleanNik = (pii.nik || '').replace(/\D/g, '').trim() || (pii.nik || '').trim();
      if (cleanNik && cleanNik !== '-') niks.add(cleanNik);
    }

    return { existingPhoneSet: phones, existingNikSet: niks };
  }, [inviteList, wargaList, piiMap, perumahanId]);

  const previewRows = useMemo(
    () => buildParsedRowsFromMatrix(rawImportMatrix, perumahanId, existingPhoneSet, existingNikSet),
    [rawImportMatrix, perumahanId, existingPhoneSet, existingNikSet]
  );

  // Migrate Contact Modal
  const [migrateTarget, setMigrateTarget] = useState<InvitedWarga | null>(null);
  const [migHp, setMigHp] = useState('');
  const [migEmail, setMigEmail] = useState('');
  const [migPin, setMigPin] = useState('123456');

  // Serah Terima Jabatan Modal
  const [handoverSource, setHandoverSource] = useState<WargaDirectoryUser | null>(null);
  const [handoverTargetUid, setHandoverTargetUid] = useState('');

  // Ganti Penghuni Modal
  const [swapTarget, setSwapTarget] = useState<{
    userDoc?: WargaDirectoryUser;
    inviteDoc?: InvitedWarga;
    noRumah: string;
  } | null>(null);
  const [swapNama, setSwapNama] = useState('');
  const [swapKk, setSwapKk] = useState('');
  const [swapNik, setSwapNik] = useState('');
  const [swapHp, setSwapHp] = useState('');
  const [swapEmail, setSwapEmail] = useState('');
  const [swapBulanMasuk, setSwapBulanMasuk] = useState(new Date().toISOString().slice(0, 7));

  // Permanent Delete Confirmation Modal
  const [permDeleteModal, setPermDeleteModal] = useState<
    | {
        mode: 'single';
        targetName: string;
        targetHouse: string;
        userDoc?: WargaDirectoryUser;
        inviteDoc?: InvitedWarga;
      }
    | {
        mode: 'all';
        count: number;
      }
    | null
  >(null);

  // Combined view merging activated users & pending invites (strictly scoped to perumahanId)
  const allMergedRows = useMemo(() => {
    const scopedUsers = wargaList.filter(
      (u) => !u.perumahan_id || u.perumahan_id === perumahanId
    );
    const scopedInvites = inviteList.filter(
      (inv) => inv.perumahan_id === perumahanId
    );
    const userByUid = new Map(scopedUsers.map((u) => [u.uid, u]));
    const matchedUids = new Set<string>();

    type RowItem = {
      key: string;
      nama: string;
      no_rumah: string;
      role: UserRole;
      status_hunian: 'aktif' | 'alumni';
      is_deleted: boolean;
      status_akun: 'aktif' | 'menunggu_login';
      userDoc?: WargaDirectoryUser;
      inviteDoc?: InvitedWarga;
      pii?: WargaPrivatePii;
    };

    const rows: RowItem[] = [];

    for (const inv of scopedInvites) {
      const u = inv.activated_uid ? userByUid.get(inv.activated_uid) : undefined;
      if (u) matchedUids.add(u.uid);
      rows.push({
        key: `inv_${inv.id}`,
        nama: u?.nama || inv.nama,
        no_rumah: u?.no_rumah || inv.no_rumah || '-',
        role: u?.role || inv.role,
        status_hunian: u?.status_hunian || inv.status_hunian || 'aktif',
        is_deleted: u ? u.is_deleted : inv.is_deleted,
        status_akun: u ? 'aktif' : 'menunggu_login',
        userDoc: u,
        inviteDoc: inv,
        pii: u ? piiMap[u.uid] : undefined,
      });
    }

    for (const u of scopedUsers) {
      if (matchedUids.has(u.uid)) continue;
      rows.push({
        key: `usr_${u.uid}`,
        nama: u.nama,
        no_rumah: u.no_rumah,
        role: u.role,
        status_hunian: u.status_hunian,
        is_deleted: u.is_deleted,
        status_akun: 'aktif',
        userDoc: u,
        pii: piiMap[u.uid],
      });
    }

    return rows;
  }, [wargaList, inviteList, piiMap, perumahanId]);

  const archivedRowsAll = useMemo(
    () => allMergedRows.filter((r) => r.is_deleted),
    [allMergedRows]
  );

  const combinedRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allMergedRows
      .filter((r) => {
        if (subTab === 'terhapus') return r.is_deleted;
        if (r.is_deleted) return false;
        if (subTab === 'alumni') return r.status_hunian === 'alumni';
        return r.status_hunian === 'aktif';
      })
      .filter((r) => !q || `${r.nama} ${r.no_rumah}`.toLowerCase().includes(q))
      .sort((a, b) => a.no_rumah.localeCompare(b.no_rumah));
  }, [allMergedRows, subTab, search]);

  const activeCandidates = useMemo(
    () =>
      wargaList.filter(
        (w) => !w.is_deleted && w.status_hunian === 'aktif' && w.role === 'warga'
      ),
    [wargaList]
  );

  const handleAddWarga = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setAddFormError(null);
    setFeedback(null);

    const normalizedHp = addHp.trim() ? normalizePhoneTo628(addHp) : '';
    const cleanedNik = addNik.replace(/\D/g, '').trim() || addNik.trim();

    if (
      (normalizedHp && existingPhoneSet.has(normalizedHp)) ||
      (cleanedNik && cleanedNik !== '-' && existingNikSet.has(cleanedNik))
    ) {
      const dupMsg = 'Data warga dengan No. HP atau NIK tersebut sudah terdaftar.';
      setAddFormError(dupMsg);
      setErrorMsg(dupMsg);
      return;
    }

    setIsBusy(true);
    try {
      await inviteWarga(
        perumahanId,
        {
          nama: addNama,
          no_rumah: addRumah,
          no_kk: addKk,
          nik: addNik,
          no_hp: addHp,
          email: addEmail,
          pin_awal: addPin,
          role: addRole,
        },
        auditActor
      );
      setFeedback(`Warga ${addNama} berhasil didaftarkan ke whitelist.`);
      setShowAdd(false);
      setAddFormError(null);
      setAddNama('');
      setAddRumah('');
      setAddKk('');
      setAddNik('');
      setAddHp('');
      setAddEmail('');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal menambahkan warga.';
      setAddFormError(msg);
      setErrorMsg(msg);
    } finally {
      setIsBusy(false);
    }
  };

  /**
   * Download Template Excel (.xlsx) 8 Kolom sesuai urutan formulir manual
   */
  const handleDownloadTemplateExcel = () => {
    const headers = [
      'Nama Lengkap',
      'Blok / No. Rumah',
      'No. KK',
      'NIK',
      'No. HP',
      'Email',
      'PIN',
      'Peran',
    ];
    const sampleRows = [
      [
        'Siti Aminah',
        'A2/03',
        '3276010101010001',
        '3276015505800002',
        '081299887766',
        'siti.aminah@gmail.com',
        '123456',
        'Warga',
      ],
      [
        'Budi Santoso',
        'B1/01',
        '3276010101010099',
        '3276014404750009',
        '081388776655',
        '',
        '123456',
        'Satpam',
      ],
    ];

    const ws = XLSX.utils.aoa_to_sheet([headers, ...sampleRows]);

    // Paksa kolom No. KK (C), NIK (D), No. HP (E), dan PIN (G) sebagai Text ('s' dengan format '@')
    const textColIndices = [2, 3, 4, 6];
    for (let r = 1; r <= sampleRows.length; r++) {
      for (const c of textColIndices) {
        const addr = XLSX.utils.encode_cell({ r, c });
        if (ws[addr]) {
          ws[addr].t = 's';
          ws[addr].z = '@';
        }
      }
    }

    ws['!cols'] = [
      { wch: 22 }, // Nama Lengkap
      { wch: 18 }, // Blok / No. Rumah
      { wch: 20 }, // No. KK
      { wch: 20 }, // NIK
      { wch: 16 }, // No. HP
      { wch: 24 }, // Email
      { wch: 10 }, // PIN
      { wch: 16 }, // Peran
    ];

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Template Data Warga');
    XLSX.writeFile(wb, 'Template_Import_Warga_GuyubYuk.xlsx');
  };

  /**
   * Baca File Excel (.xlsx, .xls) atau .csv menggunakan SheetJS (xlsx)
   */
  const handleFileUploadChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);

    try {
      const buffer = await file.arrayBuffer();
      const workbook = XLSX.read(buffer, { type: 'array', raw: true });
      const firstSheetName = workbook.SheetNames[0];
      if (!firstSheetName) {
        throw new Error('File Excel/CSV tidak memiliki sheet yang valid.');
      }
      const worksheet = workbook.Sheets[firstSheetName];
      const matrix = extractMatrixFromWorksheet(worksheet);
      if (matrix.length < 2) {
        throw new Error('File minimal harus berisi 1 baris header dan 1 baris data warga.');
      }

      const parsed = buildParsedRowsFromMatrix(
        matrix,
        perumahanId,
        existingPhoneSet,
        existingNikSet
      );
      setImportFileName(file.name);
      setRawImportMatrix(matrix);

      // Sinkronkan juga ke tampilan teks CSV agar transparan
      const csvLines = [
        'Nama Lengkap,Blok / No. Rumah,No. KK,NIK,No. HP,Email,PIN,Peran',
        ...parsed.map(
          (r) =>
            `${r.nama},${r.no_rumah},${r.no_kk},${r.nik},${r.no_hp},${r.email},${r.pin_awal},${r.raw_role || r.role}`
        ),
      ];
      setCsvText(csvLines.join('\n'));
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Gagal membaca file Excel / CSV. Pastikan formatnya benar.'
      );
    } finally {
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  /**
   * Update pratinjau saat pengguna mengetik/menempel teks CSV secara manual
   */
  const handleCsvTextChange = (text: string) => {
    setCsvText(text);
    setImportFileName(null);
    const matrix = parseCsvLines(text);
    setRawImportMatrix(matrix);
  };

  const handleImportExcelOrCsv = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setFeedback(null);

    const validRows = previewRows.filter((r) => r.isValid && !r.isDuplicate);
    const skippedDuplicateCount = previewRows.filter((r) => r.isDuplicate).length;
    if (validRows.length === 0) {
      setErrorMsg(
        skippedDuplicateCount > 0
          ? `Semua baris (${skippedDuplicateCount} baris) terdeteksi sebagai Duplikat (Dilewati) karena No. HP atau NIK sudah terdaftar.`
          : 'Tidak ada baris data warga yang valid untuk diimpor. Pastikan Nama Lengkap dan No. HP / Email terisi.'
      );
      return;
    }

    setIsBusy(true);
    try {
      let imported = 0;
      let skippedDuringSave = skippedDuplicateCount;

      for (const row of validRows) {
        try {
          await inviteWarga(perumahanId, {
            nama: row.nama,
            no_rumah: row.no_rumah || '-',
            no_kk: row.no_kk,
            nik: row.nik,
            no_hp: row.no_hp,
            email: row.email,
            pin_awal: row.pin_awal || '123456',
            role: row.role,
          });
          imported++;
        } catch (rowErr) {
          if (
            rowErr instanceof Error &&
            rowErr.message.includes('Data warga dengan No. HP atau NIK tersebut sudah terdaftar')
          ) {
            skippedDuringSave++;
          } else {
            throw rowErr;
          }
        }
      }

      if (imported > 0) {
        await recordAdminActivity(perumahanId, auditActor, {
          kategori: 'Data Warga',
          jenis_aktivitas: 'Import Massal Excel/CSV Warga',
          detail: `Mengimpor ${imported} data warga ke whitelist melalui ${
            importFileName ? `file ${importFileName}` : 'Import Excel/CSV'
          }${skippedDuringSave > 0 ? ` (${skippedDuringSave} duplikat dilewati)` : ''}`,
          target_info: `${imported} warga`,
        });
      }

      setFeedback(
        `${imported} data warga berhasil diimpor ke whitelist (perumahan_id: ${perumahanId})${
          skippedDuringSave > 0 ? `. ${skippedDuringSave} baris duplikat otomatis dilewati.` : '.'
        }`
      );
      setShowCsv(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memproses import Excel / CSV.');
    } finally {
      setIsBusy(false);
    }
  };

  const handleSoftDelete = async (userDoc?: WargaDirectoryUser, inviteDoc?: InvitedWarga) => {
    setErrorMsg(null);
    setFeedback(null);
    setIsBusy(true);
    try {
      await softDeleteWarga(perumahanId, userUid, { userDoc, inviteDoc }, auditActor);
      setFeedback('Data dipindahkan ke Arsip Terhapus (Soft Delete). Riwayat transaksi tetap aman.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menghapus warga.');
    } finally {
      setIsBusy(false);
    }
  };

  const handleRestore = async (userDoc?: WargaDirectoryUser, inviteDoc?: InvitedWarga) => {
    setErrorMsg(null);
    setFeedback(null);
    setIsBusy(true);
    try {
      await restoreWarga(perumahanId, { userDoc, inviteDoc }, auditActor);
      setFeedback('Data warga berhasil dipulihkan kembali ke status aktif.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memulihkan warga.');
    } finally {
      setIsBusy(false);
    }
  };

  const handleConfirmPermanentDelete = async () => {
    if (!permDeleteModal) return;
    setErrorMsg(null);
    setFeedback(null);
    setIsBusy(true);
    try {
      if (permDeleteModal.mode === 'single') {
        await permanentDeleteWarga(
          perumahanId,
          userUid,
          { userDoc: permDeleteModal.userDoc, inviteDoc: permDeleteModal.inviteDoc },
          auditActor
        );
        setFeedback(
          `Data warga ${permDeleteModal.targetName} (Rumah ${permDeleteModal.targetHouse}) berhasil dihapus permanen dari database.`
        );
      } else {
        const { deletedCount, skippedCount } = await emptyArchivedWarga(
          perumahanId,
          userUid,
          archivedRowsAll.map((r) => ({ userDoc: r.userDoc, inviteDoc: r.inviteDoc })),
          auditActor
        );
        setFeedback(
          `Berhasil mengosongkan arsip: ${deletedCount} data warga dihapus permanen dari database${
            skippedCount > 0 ? ` (${skippedCount} data dilewati)` : ''
          }.`
        );
      }
      setPermDeleteModal(null);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Gagal menghapus data warga secara permanen.'
      );
      setPermDeleteModal(null);
    } finally {
      setIsBusy(false);
    }
  };

  const handleMigrate = async (e: FormEvent) => {
    e.preventDefault();
    if (!migrateTarget) return;
    setErrorMsg(null);
    setIsBusy(true);
    try {
      await migrateWargaContact(
        perumahanId,
        migrateTarget,
        { no_hp: migHp, email: migEmail, pin_awal: migPin },
        userUid,
        auditActor
      );
      setFeedback(`Akses login ${migrateTarget.nama} berhasil dimigrasikan.`);
      setMigrateTarget(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal migrasi kontak.');
    } finally {
      setIsBusy(false);
    }
  };

  const handleHandover = async (e: FormEvent) => {
    e.preventDefault();
    if (!handoverSource || !handoverTargetUid) return;
    const target = wargaList.find((w) => w.uid === handoverTargetUid);
    if (!target) return;
    if (
      handoverSource.role !== 'ketua_rt' &&
      handoverSource.role !== 'sekretaris' &&
      handoverSource.role !== 'bendahara' &&
      handoverSource.role !== 'pengurus'
    ) {
      return;
    }
    setErrorMsg(null);
    setIsBusy(true);
    try {
      await serahTerimaJabatan(
        perumahanId,
        handoverSource,
        target,
        handoverSource.role,
        inviteList,
        auditActor
      );
      setFeedback(
        `Serah terima jabatan ${handoverSource.role} dari ${handoverSource.nama} ke ${target.nama} berhasil.`
      );
      setHandoverSource(null);
      setHandoverTargetUid('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal serah terima jabatan.');
    } finally {
      setIsBusy(false);
    }
  };

  const handleSwapResident = async (e: FormEvent) => {
    e.preventDefault();
    if (!swapTarget) return;
    setErrorMsg(null);
    setIsBusy(true);
    try {
      await gantiPenghuniRumah(
        perumahanId,
        { userDoc: swapTarget.userDoc, inviteDoc: swapTarget.inviteDoc },
        {
          nama: swapNama,
          no_rumah: swapTarget.noRumah,
          no_kk: swapKk,
          nik: swapNik,
          no_hp: swapHp,
          email: swapEmail,
          bulan_masuk: swapBulanMasuk,
        },
        auditActor
      );
      setFeedback(`Penghuni lama diarsipkan sebagai Alumni & penghuni baru ${swapNama} terdaftar.`);
      setSwapTarget(null);
      setSwapNama('');
      setSwapKk('');
      setSwapNik('');
      setSwapHp('');
      setSwapEmail('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengganti penghuni rumah.');
    } finally {
      setIsBusy(false);
    }
  };

  // Security / Satpam Role: Directory Only (Nama & No. Rumah)
  if (isSecurity) {
    const activeDirectory = wargaList
      .filter((w) => !w.is_deleted && w.status_hunian === 'aktif')
      .filter((w) => !search.trim() || `${w.nama} ${w.no_rumah}`.toLowerCase().includes(search.toLowerCase()))
      .sort((a, b) => a.no_rumah.localeCompare(b.no_rumah));

    return (
      <div className="space-y-6">
        <div>
          <h2 className="text-xl font-semibold text-slate-900">Direktori Penghuni (Pos Keamanan)</h2>
          <p className="text-sm text-slate-500 mt-0.5">
            Daftar nama penghuni & nomor rumah untuk verifikasi tamu/kurir. Data kependudukan pribadi (NIK/KK) disembunyikan.
          </p>
        </div>
        <div className="relative max-w-sm">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nomor rumah atau nama..."
            className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
          />
        </div>
        <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs text-slate-500">
                <th className="py-3 px-4 font-semibold">Nomor Rumah</th>
                <th className="py-3 px-4 font-semibold">Nama Penghuni</th>
                <th className="py-3 px-4 font-semibold">Keterangan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {activeDirectory.map((w) => (
                <tr key={w.uid}>
                  <td className="py-3 px-4 font-mono font-semibold text-slate-900">{w.no_rumah}</td>
                  <td className="py-3 px-4 text-slate-900">{w.nama}</td>
                  <td className="py-3 px-4 text-xs text-slate-500 capitalize">{w.role.replace('_', ' ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  const validPreviewCount = previewRows.filter((r) => r.isValid).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-900">
            Data Warga, Import Excel/CSV, Migrasi & Arsip
          </h2>
          <p className="text-sm text-slate-500 mt-0.5">
            {isBendahara
              ? 'Tampilan Bendahara: NIK & No. KK disensor untuk privasi. Hubungi Ketua RT/Sekretaris untuk perubahan struktur warga.'
              : 'Kelola whitelist warga, import Excel (.xlsx/.xls) atau CSV, serah terima jabatan, ganti penghuni rumah, dan pemulihan arsip.'}
          </p>
        </div>

        {isPimpinan && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowCsv(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
            >
              <FileSpreadsheet className="w-4 h-4 text-emerald-700" />
              <span>Import Excel / CSV</span>
            </button>
            <button
              type="button"
              onClick={() => setShowAdd(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Tambah Warga</span>
            </button>
          </div>
        )}
      </div>

      {feedback && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-sm text-emerald-900">
          {feedback}
        </div>
      )}
      {errorMsg && (
        <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-900">
          {errorMsg}
        </div>
      )}

      {/* Sub-tabs & Search */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex p-1 bg-slate-200/70 rounded-lg self-start">
          <button
            type="button"
            onClick={() => setSubTab('aktif')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
              subTab === 'aktif' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            Penghuni Aktif
          </button>
          <button
            type="button"
            onClick={() => setSubTab('alumni')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
              subTab === 'alumni' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            Alumni (Pindah)
          </button>
          {isPimpinan && (
            <button
              type="button"
              onClick={() => setSubTab('terhapus')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                subTab === 'terhapus' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              Arsip Terhapus
            </button>
          )}
        </div>

        <div className="relative sm:w-72">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nama atau nomor rumah..."
            className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
          />
        </div>
      </div>

      {/* Bulk Empty Archive Bar (Visible only on Arsip Terhapus tab) */}
      {isPimpinan && subTab === 'terhapus' && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-red-50/70 border border-red-200 rounded-xl px-4 py-3">
          <div className="text-xs text-red-900">
            <span className="font-semibold">Arsip Terhapus ({archivedRowsAll.length} warga)</span>
            <span className="text-red-700 ml-1.5">
              — Data terisolasi untuk perumahan ini dan masih bisa dipulihkan sebelum dihapus permanen.
            </span>
          </div>
          <button
            type="button"
            disabled={isBusy || archivedRowsAll.length === 0}
            onClick={() =>
              setPermDeleteModal({
                mode: 'all',
                count: archivedRowsAll.length,
              })
            }
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-red-600 rounded-lg hover:bg-red-700 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer shrink-0"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Kosongkan Semua Arsip</span>
          </button>
        </div>
      )}

      {/* Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
        <table className="w-full text-left border-collapse text-sm">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-xs text-slate-500">
              <th className="py-3 px-4 font-semibold">Rumah</th>
              <th className="py-3 px-4 font-semibold">Nama & Peran</th>
              <th className="py-3 px-4 font-semibold">No. KK / NIK</th>
              <th className="py-3 px-4 font-semibold">Kontak Login</th>
              <th className="py-3 px-4 font-semibold">Status</th>
              {isPimpinan && <th className="py-3 px-4 font-semibold text-right">Kelola</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {combinedRows.length === 0 ? (
              <tr>
                <td colSpan={isPimpinan ? 6 : 5} className="py-8 text-center text-slate-500">
                  Tidak ada data warga di kategori ini.
                </td>
              </tr>
            ) : (
              combinedRows.map((row) => {
                const rawNik = row.pii?.nik || row.inviteDoc?.nik || '';
                const rawKk = row.pii?.no_kk || row.inviteDoc?.no_kk || '';
                const rawHp = row.pii?.no_hp || row.inviteDoc?.no_hp || '';
                const rawEmail = row.pii?.email || row.inviteDoc?.email || '';
                const isJabatan =
                  row.userDoc &&
                  (row.role === 'ketua_rt' ||
                    row.role === 'sekretaris' ||
                    row.role === 'bendahara' ||
                    row.role === 'pengurus');

                return (
                  <tr key={row.key} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 font-mono font-semibold text-slate-900 whitespace-nowrap">
                      {row.no_rumah}
                    </td>
                    <td className="py-3 px-4">
                      <p className="font-medium text-slate-900">{row.nama}</p>
                      <p className="text-xs text-slate-500 capitalize">
                        {row.role.replace('_', ' ')}
                      </p>
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-600">
                      {isPimpinan ? (
                        <div>
                          <p>KK: {rawKk || '-'}</p>
                          <p>NIK: {rawNik || '-'}</p>
                        </div>
                      ) : (
                        <div>
                          <p>KK: {maskIdentifier(rawKk)}</p>
                          <p>NIK: {maskIdentifier(rawNik)}</p>
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600">
                      <p className="font-mono">{rawHp || '-'}</p>
                      <p>{rawEmail || '-'}</p>
                    </td>
                    <td className="py-3 px-4 text-xs whitespace-nowrap">
                      <span
                        className={
                          row.status_akun === 'aktif'
                            ? 'text-emerald-700 font-semibold'
                            : 'text-amber-700'
                        }
                      >
                        {row.status_akun === 'aktif' ? 'Sudah Aktivasi' : 'Menunggu Login'}
                      </span>
                    </td>
                    {isPimpinan && (
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        {subTab === 'terhapus' ? (
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleRestore(row.userDoc, row.inviteDoc)}
                              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 disabled:opacity-50 cursor-pointer"
                            >
                              <ArchiveRestore className="w-3.5 h-3.5" />
                              <span>Pulihkan 1-Klik</span>
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() =>
                                setPermDeleteModal({
                                  mode: 'single',
                                  targetName: row.nama,
                                  targetHouse: row.no_rumah,
                                  userDoc: row.userDoc,
                                  inviteDoc: row.inviteDoc,
                                })
                              }
                              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-red-700 bg-red-50 border border-red-200 rounded-lg hover:bg-red-100 disabled:opacity-50 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>Hapus Permanen</span>
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1">
                            {row.inviteDoc && (
                              <button
                                type="button"
                                onClick={() => {
                                  setMigrateTarget(row.inviteDoc!);
                                  setMigHp(row.inviteDoc!.no_hp || '');
                                  setMigEmail(row.inviteDoc!.email || '');
                                }}
                                title="Migrasi No. HP / Email"
                                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg cursor-pointer"
                              >
                                <PhoneForwarded className="w-4 h-4" />
                              </button>
                            )}
                            {subTab === 'aktif' && (
                              <button
                                type="button"
                                onClick={() =>
                                  setSwapTarget({
                                    userDoc: row.userDoc,
                                    inviteDoc: row.inviteDoc,
                                    noRumah: row.no_rumah,
                                  })
                                }
                                title="Ganti Penghuni Rumah (Pindah)"
                                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg cursor-pointer"
                              >
                                <Home className="w-4 h-4" />
                              </button>
                            )}
                            {isJabatan && row.userDoc && (
                              <button
                                type="button"
                                onClick={() => setHandoverSource(row.userDoc!)}
                                title="Serah Terima Jabatan"
                                className="p-1.5 text-emerald-700 hover:bg-emerald-50 rounded-lg cursor-pointer"
                              >
                                <ArrowLeftRight className="w-4 h-4" />
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleSoftDelete(row.userDoc, row.inviteDoc)}
                              title="Arsipkan (Soft Delete)"
                              className="p-1.5 text-slate-400 hover:text-red-700 rounded-lg cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Add Resident Modal */}
      {showAdd && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto" role="dialog" aria-modal="true">
          <form
            onSubmit={handleAddWarga}
            className="w-full max-w-lg bg-white border border-slate-200 rounded-xl p-6 space-y-4 my-8"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h3 className="text-base font-semibold text-slate-900">Daftarkan Warga ke Whitelist</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Anggota keluarga satu rumah boleh menggunakan No. KK yang sama (No. HP & NIK wajib unik).
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowAdd(false);
                  setAddFormError(null);
                }}
                className="p-1 text-slate-400 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {addFormError && (
              <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs font-medium text-red-700">
                {addFormError}
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                required
                value={addNama}
                onChange={(e) => setAddNama(e.target.value)}
                placeholder="Nama Lengkap"
                className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
              <input
                type="text"
                required
                value={addRumah}
                onChange={(e) => setAddRumah(e.target.value)}
                placeholder="Blok / No. Rumah (misal: B1/04)"
                className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
              <input
                type="text"
                value={addKk}
                onChange={(e) => setAddKk(e.target.value)}
                placeholder="No. KK (16 digit)"
                className="px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
              />
              <input
                type="text"
                value={addNik}
                onChange={(e) => {
                  setAddNik(e.target.value);
                  setAddFormError(null);
                }}
                placeholder="NIK (16 digit)"
                className="px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
              />
              <input
                type="tel"
                value={addHp}
                onChange={(e) => {
                  setAddHp(e.target.value);
                  setAddFormError(null);
                }}
                placeholder="No. HP (08xxx)"
                className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
              <input
                type="email"
                value={addEmail}
                onChange={(e) => setAddEmail(e.target.value)}
                placeholder="Email Google (opsional)"
                className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
              <input
                type="text"
                value={addPin}
                onChange={(e) => setAddPin(e.target.value)}
                placeholder="PIN Awal (default 123456)"
                className="px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
              />
              <select
                value={addRole}
                onChange={(e) => setAddRole(e.target.value as Exclude<UserRole, 'super_admin'>)}
                className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="warga">Warga Biasa</option>
                <option value="satpam">Satpam</option>
                <option value="pengurus">Pengurus</option>
                <option value="bendahara">Bendahara</option>
                <option value="sekretaris">Sekretaris</option>
                <option value="ketua_rt">Ketua RT</option>
              </select>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setShowAdd(false);
                  setAddFormError(null);
                }}
                className="px-4 py-2 text-sm text-slate-700 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={isBusy}
                className="px-4 py-2 text-sm font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 cursor-pointer"
              >
                {isBusy ? 'Menyimpan...' : 'Simpan Whitelist'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Excel / CSV Import Modal */}
      {showCsv && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleImportExcelOrCsv}
            className="w-full max-w-5xl bg-white border border-slate-200 rounded-xl p-6 space-y-4 my-8 max-h-[92vh] overflow-y-auto"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 pb-3">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  Import Massal Warga via Excel (.xlsx / .xls) atau CSV
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Otomatis terhubung ke <span className="font-mono font-semibold text-slate-700">perumahan_id: {perumahanId}</span> dengan konversi aman 16 digit KK/NIK & normalisasi jabatan otomatis.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleDownloadTemplateExcel}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download Template Excel (.xlsx)</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowCsv(false)}
                  className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* File Upload Area */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <div className="lg:col-span-5 flex flex-col justify-between p-4 bg-slate-50 border border-dashed border-slate-300 rounded-xl space-y-3">
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-slate-800">
                    1. Unggah File Microsoft Excel (.xlsx, .xls) atau .csv
                  </label>
                  <p className="text-xs text-slate-500">
                    Urutan 8 Kolom: <span className="font-mono text-slate-700">Nama Lengkap, Blok / No. Rumah, No. KK, NIK, No. HP, Email, PIN, Peran</span>
                  </p>
                </div>

                <div>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".xlsx,.xls,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv"
                    onChange={handleFileUploadChange}
                    className="hidden"
                    id="excel-csv-upload-input"
                  />
                  <label
                    htmlFor="excel-csv-upload-input"
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 cursor-pointer"
                  >
                    <Upload className="w-4 h-4" />
                    <span>Pilih File Excel (.xlsx / .xls) atau CSV</span>
                  </label>
                  {importFileName && (
                    <p className="mt-2 text-xs text-emerald-800 font-medium flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      <span>File dimuat: <strong>{importFileName}</strong></span>
                    </p>
                  )}
                </div>

                <div className="pt-2 border-t border-slate-200/80 text-[11px] text-slate-600 space-y-1">
                  <p className="font-semibold text-slate-700">Deteksi Otomatis Kolom Peran / Jabatan:</p>
                  <ul className="grid grid-cols-1 gap-0.5 text-slate-500">
                    <li>• <span className="font-mono">rt / ketua rt / pak rt</span> ➔ <strong className="text-slate-700">ketua_rt</strong></li>
                    <li>• <span className="font-mono">sekretaris / sekretaris rt</span> ➔ <strong className="text-slate-700">sekretaris</strong></li>
                    <li>• <span className="font-mono">bendahara / bendahara rt</span> ➔ <strong className="text-slate-700">bendahara</strong></li>
                    <li>• <span className="font-mono">satpam / security / keamanan / hansip</span> ➔ <strong className="text-slate-700">satpam</strong></li>
                    <li>• <span className="font-mono">pengurus / admin</span> ➔ <strong className="text-slate-700">pengurus</strong></li>
                    <li>• <span className="font-mono">kosong / warga / lainnya</span> ➔ <strong className="text-slate-700">warga</strong></li>
                  </ul>
                </div>
              </div>

              {/* Optional Manual CSV Text Editor */}
              <div className="lg:col-span-7 space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-semibold text-slate-800">
                    2. Atau Tempel / Edit Teks CSV Secara Langsung
                  </label>
                  <span className="text-[11px] text-slate-500">
                    PIN kosong otomatis diisi <span className="font-mono font-semibold">123456</span>
                  </span>
                </div>
                <textarea
                  rows={6}
                  value={csvText}
                  onChange={(e) => handleCsvTextChange(e.target.value)}
                  placeholder="Nama Lengkap,Blok / No. Rumah,No. KK,NIK,No. HP,Email,PIN,Peran"
                  className="w-full p-3 text-xs font-mono border border-slate-300 rounded-lg bg-white"
                />
              </div>
            </div>

            {/* Tabel Pratinjau (Preview Table) */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-xs font-semibold text-slate-900">
                  Tabel Pratinjau Import & Hasil Normalisasi Peran ({validPreviewCount} baris siap disimpan)
                </h4>
                <span className="text-xs text-slate-500">
                  Target Perumahan: <strong className="font-mono text-slate-800">{perumahanId}</strong>
                </span>
              </div>

              <div className="border border-slate-200 rounded-xl overflow-x-auto max-h-64 overflow-y-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="sticky top-0 bg-slate-100 border-b border-slate-200 text-slate-600">
                    <tr>
                      <th className="py-2.5 px-3 font-semibold">#</th>
                      <th className="py-2.5 px-3 font-semibold">Nama Lengkap</th>
                      <th className="py-2.5 px-3 font-semibold">Blok / Rumah</th>
                      <th className="py-2.5 px-3 font-semibold">No. KK (Teks)</th>
                      <th className="py-2.5 px-3 font-semibold">NIK (Teks)</th>
                      <th className="py-2.5 px-3 font-semibold">No. HP</th>
                      <th className="py-2.5 px-3 font-semibold">Email</th>
                      <th className="py-2.5 px-3 font-semibold">PIN</th>
                      <th className="py-2.5 px-3 font-semibold">Normalisasi Peran / Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 bg-white">
                    {previewRows.length === 0 ? (
                      <tr>
                        <td colSpan={9} className="py-6 text-center text-slate-400">
                          Belum ada baris data untuk ditampilkan. Unggah file Excel (.xlsx/.xls) atau tempel data CSV di atas.
                        </td>
                      </tr>
                    ) : (
                      previewRows.map((r) => (
                        <tr
                          key={r.rowIndex}
                          className={
                            r.isDuplicate
                              ? 'bg-amber-50/80 text-amber-950'
                              : r.isValid
                              ? 'hover:bg-slate-50'
                              : 'bg-red-50/70 text-red-900'
                          }
                        >
                          <td className="py-2 px-3 font-mono text-slate-400">{r.rowIndex}</td>
                          <td className="py-2 px-3 font-medium text-slate-900">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span>{r.nama || <span className="text-red-600 italic">Kosong</span>}</span>
                              {r.isDuplicate && (
                                <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-semibold bg-amber-100 text-amber-900 border border-amber-300">
                                  Duplikat (Dilewati)
                                </span>
                              )}
                            </div>
                            {!r.isValid && r.validationNote && (
                              <span
                                className={`block text-[10px] font-normal ${
                                  r.isDuplicate ? 'text-amber-800' : 'text-red-600'
                                }`}
                              >
                                {r.validationNote}
                              </span>
                            )}
                          </td>
                          <td className="py-2 px-3 font-mono font-semibold text-slate-800">
                            {r.no_rumah}
                          </td>
                          <td className="py-2 px-3 font-mono text-slate-700">{r.no_kk || '-'}</td>
                          <td className="py-2 px-3 font-mono text-slate-700">{r.nik || '-'}</td>
                          <td className="py-2 px-3 font-mono text-slate-800">{r.no_hp || '-'}</td>
                          <td className="py-2 px-3 text-slate-600">{r.email || '-'}</td>
                          <td className="py-2 px-3 font-mono text-slate-700">{r.pin_awal}</td>
                          <td className="py-2 px-3 whitespace-nowrap">
                            {r.isDuplicate ? (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold bg-amber-100 text-amber-900 border border-amber-300">
                                Duplikat (Dilewati)
                              </span>
                            ) : (
                              <>
                                <span className="text-slate-400 font-mono">
                                  {r.raw_role ? `"${r.raw_role}"` : '(kosong)'}
                                </span>{' '}
                                <span className="text-slate-400">➔</span>{' '}
                                <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200">
                                  {ROLE_DISPLAY_LABELS[r.role] || r.role}
                                </span>
                              </>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-slate-200">
              <p className="text-xs text-slate-500">
                Total baris terbaca: <strong>{previewRows.length}</strong> ({validPreviewCount} siap disimpan
                {previewRows.some((r) => r.isDuplicate)
                  ? `, ${previewRows.filter((r) => r.isDuplicate).length} duplikat dilewati`
                  : ''}
                )
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowCsv(false)}
                  className="px-4 py-2 text-sm text-slate-700 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isBusy || validPreviewCount === 0}
                  className="px-4 py-2 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                >
                  {isBusy
                    ? 'Menyimpan ke Firestore...'
                    : `Simpan ${validPreviewCount} Data Warga ke Whitelist`}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Migrate Contact Modal */}
      {migrateTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <form
            onSubmit={handleMigrate}
            className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-6 space-y-4"
          >
            <h3 className="text-base font-semibold text-slate-900">
              Migrasi No. HP / Email — {migrateTarget.nama}
            </h3>
            <p className="text-xs text-slate-600">
              Riwayat pembayaran rumah <span className="font-semibold">{migrateTarget.no_rumah}</span> tetap tersimpan utuh.
            </p>
            <input
              type="tel"
              value={migHp}
              onChange={(e) => setMigHp(e.target.value)}
              placeholder="Nomor HP Baru (08xxx)"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
            <input
              type="email"
              value={migEmail}
              onChange={(e) => setMigEmail(e.target.value)}
              placeholder="Email Google Baru (opsional)"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
            <input
              type="text"
              value={migPin}
              onChange={(e) => setMigPin(e.target.value)}
              placeholder="PIN Baru (6 digit)"
              className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setMigrateTarget(null)} className="px-4 py-2 text-sm text-slate-700 cursor-pointer">
                Batal
              </button>
              <button type="submit" disabled={isBusy} className="px-4 py-2 text-sm font-semibold text-white bg-emerald-700 rounded-lg cursor-pointer">
                Simpan Migrasi
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Serah Terima Jabatan Modal */}
      {handoverSource && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <form
            onSubmit={handleHandover}
            className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-6 space-y-4"
          >
            <div className="flex items-center gap-2">
              <UserCheck className="w-5 h-5 text-emerald-700" />
              <h3 className="text-base font-semibold text-slate-900">
                Serah Terima Jabatan ({handoverSource.role.replace('_', ' ')})
              </h3>
            </div>
            <p className="text-sm text-slate-600">
              Jabatan dari <span className="font-semibold">{handoverSource.nama}</span> akan dipindahkan ke warga terpilih, dan pengurus lama kembali menjadi Warga biasa.
            </p>
            <select
              required
              value={handoverTargetUid}
              onChange={(e) => setHandoverTargetUid(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
            >
              <option value="">-- Pilih Warga Penerima Jabatan --</option>
              {activeCandidates.map((c) => (
                <option key={c.uid} value={c.uid}>
                  {c.nama} (Rumah {c.no_rumah})
                </option>
              ))}
            </select>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setHandoverSource(null)} className="px-4 py-2 text-sm text-slate-700 cursor-pointer">
                Batal
              </button>
              <button type="submit" disabled={isBusy || !handoverTargetUid} className="px-4 py-2 text-sm font-semibold text-white bg-emerald-700 rounded-lg disabled:opacity-50 cursor-pointer">
                Serah Terima Sekarang
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Ganti Penghuni Rumah Modal */}
      {swapTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto" role="dialog" aria-modal="true">
          <form
            onSubmit={handleSwapResident}
            className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-6 space-y-4 my-8"
          >
            <h3 className="text-base font-semibold text-slate-900">
              Ganti Penghuni Rumah {swapTarget.noRumah}
            </h3>
            <p className="text-xs text-slate-600">
              Penghuni lama akan diarsipkan sebagai <strong>Alumni</strong> (tetap dapat login melihat riwayat lamanya), dan penghuni baru aktif mulai bulan masuk.
            </p>
            <input
              type="text"
              required
              value={swapNama}
              onChange={(e) => setSwapNama(e.target.value)}
              placeholder="Nama Penghuni Baru"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
            <div className="grid grid-cols-2 gap-3">
              <input
                type="text"
                value={swapKk}
                onChange={(e) => setSwapKk(e.target.value)}
                placeholder="No. KK Baru"
                className="px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
              />
              <input
                type="text"
                value={swapNik}
                onChange={(e) => setSwapNik(e.target.value)}
                placeholder="NIK Baru"
                className="px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
              />
            </div>
            <input
              type="tel"
              value={swapHp}
              onChange={(e) => setSwapHp(e.target.value)}
              placeholder="No. HP Penghuni Baru"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
            <input
              type="email"
              value={swapEmail}
              onChange={(e) => setSwapEmail(e.target.value)}
              placeholder="Email Google Penghuni Baru (opsional)"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Bulan Masuk</label>
              <input
                type="month"
                required
                value={swapBulanMasuk}
                onChange={(e) => setSwapBulanMasuk(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setSwapTarget(null)} className="px-4 py-2 text-sm text-slate-700 cursor-pointer">
                Batal
              </button>
              <button type="submit" disabled={isBusy} className="px-4 py-2 text-sm font-semibold text-white bg-slate-900 rounded-lg cursor-pointer">
                Arsipkan Lama & Daftarkan Baru
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Red Warning Permanent Delete Confirmation Modal */}
      {permDeleteModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md bg-white border-2 border-red-200 rounded-xl p-6 space-y-4 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full bg-red-100 text-red-700 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-red-900">
                    {permDeleteModal.mode === 'single'
                      ? 'Konfirmasi Hapus Permanen'
                      : 'Konfirmasi Kosongkan Semua Arsip'}
                  </h3>
                  <p className="text-xs text-red-700 mt-0.5">
                    {permDeleteModal.mode === 'single'
                      ? `${permDeleteModal.targetName} (Rumah ${permDeleteModal.targetHouse})`
                      : `Seluruh ${permDeleteModal.count} data warga di Arsip Terhapus`}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => setPermDeleteModal(null)}
                className="p-1 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-3.5 bg-red-50 border border-red-300 rounded-lg text-sm font-medium text-red-900 leading-relaxed">
              Tindakan ini tidak dapat dibatalkan. Data warga akan dihapus permanen dari database.
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={isBusy}
                onClick={() => setPermDeleteModal(null)}
                className="px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 disabled:opacity-50 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void handleConfirmPermanentDelete()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-red-600 rounded-lg hover:bg-red-700 disabled:opacity-50 cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
                <span>
                  {isBusy
                    ? 'Menghapus...'
                    : permDeleteModal.mode === 'single'
                    ? 'Ya, Hapus Permanen'
                    : 'Ya, Kosongkan Semua Arsip'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
