import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  ArrowUpDown,
  ArchiveRestore,
  CheckCircle2,
  ChevronDown,
  Download,
  FileSpreadsheet,
  Filter,
  Home,
  KeyRound,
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
  resetWargaPinByPengurus,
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
import { exportToCsv, maskIdentifier, parseCsvLines } from '../utils/imageCompressor';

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

export type WargaSortOption =
  | 'rumah_asc'
  | 'nama_asc'
  | 'nama_desc'
  | 'status_aktif_dulu'
  | 'status_nonaktif_dulu';

/**
 * Mengekstrak nama/kode blok dari string nomor rumah (misal "A2/03" -> "A2", "Blok B-05" -> "B", "C12" -> "C")
 */
function extractBlokRumah(rawNoRumah: string): string {
  const trimmed = rawNoRumah.trim();
  if (!trimmed || trimmed === '-') return 'Tanpa Blok';
  const withoutPrefix = trimmed.replace(/^blok\s+/i, '').trim();
  if (/[/-]/.test(withoutPrefix)) {
    const firstPart = withoutPrefix.split(/[/-]/)[0]?.trim() || '';
    if (!firstPart) return 'Tanpa Blok';
    return firstPart.length <= 4 ? firstPart.toUpperCase() : firstPart;
  }
  const spaceToken = withoutPrefix.split(/\s+/)[0]?.trim() || '';
  const letterPrefix = spaceToken.match(/^[A-Za-z]+/)?.[0];
  if (letterPrefix && /\d/.test(spaceToken)) {
    return letterPrefix.toUpperCase();
  }
  const result = spaceToken || withoutPrefix;
  return result.length <= 4 ? result.toUpperCase() : result;
}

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
  const [selectedBlok, setSelectedBlok] = useState<string>('ALL');
  const [sortOption, setSortOption] = useState<WargaSortOption>('rumah_asc');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [addFormError, setAddFormError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [showExportMenu, setShowExportMenu] = useState(false);
  const exportMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!showExportMenu) return;
    const handleOutside = (event: MouseEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(event.target as Node)) {
        setShowExportMenu(false);
      }
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setShowExportMenu(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [showExportMenu]);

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

  // Unified Akses Login Modal (Reset PIN + Ubah No. HP / Email)
  const [accessModalTarget, setAccessModalTarget] = useState<{
    invite: InvitedWarga;
    fallbackOldUid?: string;
  } | null>(null);
  const [accessModalTab, setAccessModalTab] = useState<'reset_pin' | 'migrate_contact'>('reset_pin');
  const [resetPinValue, setResetPinValue] = useState('123456');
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

  const subTabRows = useMemo(() => {
    return allMergedRows.filter((r) => {
      if (subTab === 'terhapus') return r.is_deleted;
      if (r.is_deleted) return false;
      if (subTab === 'alumni') return r.status_hunian === 'alumni';
      return r.status_hunian === 'aktif';
    });
  }, [allMergedRows, subTab]);

  const availableBloks = useMemo(() => {
    const counts = new Map<string, number>();
    for (const r of subTabRows) {
      const blok = extractBlokRumah(r.no_rumah);
      counts.set(blok, (counts.get(blok) || 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([blok, count]) => ({ blok, count }))
      .sort((a, b) => {
        if (a.blok === 'Tanpa Blok') return 1;
        if (b.blok === 'Tanpa Blok') return -1;
        return a.blok.localeCompare(b.blok, 'id', { numeric: true, sensitivity: 'base' });
      });
  }, [subTabRows]);

  const activeBlokFilter = useMemo(() => {
    if (selectedBlok === 'ALL') return 'ALL';
    return availableBloks.some((b) => b.blok === selectedBlok) ? selectedBlok : 'ALL';
  }, [selectedBlok, availableBloks]);

  const combinedRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return subTabRows
      .filter((r) => activeBlokFilter === 'ALL' || extractBlokRumah(r.no_rumah) === activeBlokFilter)
      .filter((r) => !q || `${r.nama} ${r.no_rumah}`.toLowerCase().includes(q))
      .sort((a, b) => {
        const cmpRumah = () =>
          a.no_rumah.localeCompare(b.no_rumah, 'id', { numeric: true, sensitivity: 'base' });
        const cmpNama = () =>
          a.nama.localeCompare(b.nama, 'id', { sensitivity: 'base' });

        switch (sortOption) {
          case 'nama_asc':
            return cmpNama() || cmpRumah();
          case 'nama_desc':
            return -cmpNama() || cmpRumah();
          case 'status_aktif_dulu': {
            const rankA = a.status_akun === 'aktif' ? 0 : 1;
            const rankB = b.status_akun === 'aktif' ? 0 : 1;
            return rankA - rankB || cmpRumah() || cmpNama();
          }
          case 'status_nonaktif_dulu': {
            const rankA = a.status_akun === 'menunggu_login' ? 0 : 1;
            const rankB = b.status_akun === 'menunggu_login' ? 0 : 1;
            return rankA - rankB || cmpRumah() || cmpNama();
          }
          case 'rumah_asc':
          default:
            return cmpRumah() || cmpNama();
        }
      });
  }, [subTabRows, activeBlokFilter, search, sortOption]);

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
    XLSX.writeFile(wb, 'Template_Import_Warga_Homyx.xlsx');
  };

  /**
   * Ekspor daftar warga saat ini (mengikuti filter sub-tab & pencarian) ke Excel (.xlsx) atau CSV (.csv)
   */
  const handleExportWarga = (format: 'xlsx' | 'csv') => {
    setShowExportMenu(false);
    setErrorMsg(null);
    setFeedback(null);

    if (combinedRows.length === 0) {
      setErrorMsg('Tidak ada data warga pada daftar saat ini untuk diekspor.');
      return;
    }

    const roleLabelMap: Record<UserRole, string> = {
      super_admin: 'Super Admin',
      ketua_rt: 'Ketua RT',
      sekretaris: 'Sekretaris',
      bendahara: 'Bendahara',
      pengurus: 'Pengurus',
      satpam: 'Satpam',
      security: 'Satpam',
      warga: 'Warga',
    };

    const subTabMeta =
      subTab === 'aktif'
        ? { slug: 'Aktif', label: 'Penghuni Aktif' }
        : subTab === 'alumni'
        ? { slug: 'Alumni', label: 'Alumni (Pindah)' }
        : { slug: 'Arsip_Terhapus', label: 'Arsip Terhapus' };

    const headers = [
      'No',
      'Blok / No. Rumah',
      'Nama Lengkap',
      'Peran / Jabatan',
      'No. KK',
      'NIK',
      'No. HP',
      'Email',
      'Status Hunian',
      'Status Akun',
    ];

    const exportRows = combinedRows.map((row, idx) => {
      const rawKk = (row.pii?.no_kk || row.inviteDoc?.no_kk || '').trim();
      const rawNik = (row.pii?.nik || row.inviteDoc?.nik || '').trim();
      const rawHp = (row.pii?.no_hp || row.inviteDoc?.no_hp || '').trim();
      const rawEmail = (row.pii?.email || row.inviteDoc?.email || '').trim();

      const kkValue = isPimpinan ? rawKk || '-' : maskIdentifier(rawKk);
      const nikValue = isPimpinan ? rawNik || '-' : maskIdentifier(rawNik);
      const statusHunianLabel = row.is_deleted
        ? 'Arsip Terhapus'
        : row.status_hunian === 'alumni'
        ? 'Alumni (Pindah)'
        : 'Aktif';
      const statusAkunLabel = row.status_akun === 'aktif' ? 'Sudah Aktivasi' : 'Menunggu Login';

      return [
        idx + 1,
        row.no_rumah || '-',
        row.nama || '-',
        roleLabelMap[row.role] || row.role,
        kkValue,
        nikValue,
        rawHp || '-',
        rawEmail || '-',
        statusHunianLabel,
        statusAkunLabel,
      ];
    });

    const dateTag = new Date().toISOString().slice(0, 10);
    const safeTenant = perumahanId.replace(/[^a-zA-Z0-9_-]/g, '_');
    const baseFilename = `Data_Warga_${safeTenant}_${subTabMeta.slug}_${dateTag}`;

    if (format === 'xlsx') {
      const ws = XLSX.utils.aoa_to_sheet([headers, ...exportRows]);
      // Paksa kolom No. KK (4), NIK (5), dan No. HP (6) bertipe Teks ('s' / '@') agar 16 digit & angka 0 depan aman
      const textColIndices = [4, 5, 6];
      for (let r = 1; r <= exportRows.length; r++) {
        for (const c of textColIndices) {
          const addr = XLSX.utils.encode_cell({ r, c });
          if (ws[addr]) {
            ws[addr].t = 's';
            ws[addr].v = String(ws[addr].v ?? '');
            ws[addr].z = '@';
          }
        }
      }
      ws['!cols'] = [
        { wch: 6 },  // No
        { wch: 18 }, // Blok / No. Rumah
        { wch: 26 }, // Nama Lengkap
        { wch: 16 }, // Peran / Jabatan
        { wch: 20 }, // No. KK
        { wch: 20 }, // NIK
        { wch: 16 }, // No. HP
        { wch: 26 }, // Email
        { wch: 16 }, // Status Hunian
        { wch: 16 }, // Status Akun
      ];
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Data Warga');
      XLSX.writeFile(wb, `${baseFilename}.xlsx`);
    } else {
      exportToCsv(`${baseFilename}.csv`, headers, exportRows);
    }

    setFeedback(
      `Berhasil mengekspor ${exportRows.length} data warga (${subTabMeta.label}) ke file ${baseFilename}.${format}.`
    );

    if (auditActor) {
      void recordAdminActivity(perumahanId, auditActor, {
        kategori: 'Data Warga',
        jenis_aktivitas: `Ekspor Data Warga (${format.toUpperCase()})`,
        detail: `Mengunduh ${exportRows.length} data warga dari kategori ${subTabMeta.label}${
          search.trim() ? ` dengan filter "${search.trim()}"` : ''
        } ke file ${baseFilename}.${format}`,
        target_info: `${exportRows.length} warga`,
      }).catch(() => undefined);
    }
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

  const openAccessModal = (invite: InvitedWarga, fallbackOldUid?: string) => {
    const isSelf = invite.activated_uid === userUid || fallbackOldUid === userUid;
    const canResetPin = Boolean(invite.no_hp && invite.no_hp.trim()) && !isSelf;
    setAccessModalTarget({ invite, fallbackOldUid });
    setAccessModalTab(canResetPin ? 'reset_pin' : 'migrate_contact');
    setResetPinValue('123456');
    setMigHp(invite.no_hp || '');
    setMigEmail(invite.email || '');
    setMigPin('123456');
  };

  const handleMigrate = async (e: FormEvent) => {
    e.preventDefault();
    if (!accessModalTarget) return;
    setErrorMsg(null);
    setFeedback(null);
    setIsBusy(true);
    try {
      await migrateWargaContact(
        perumahanId,
        accessModalTarget.invite,
        { no_hp: migHp, email: migEmail, pin_awal: migPin },
        userUid,
        auditActor,
        accessModalTarget.fallbackOldUid
      );
      setFeedback(`Kontak & akses login ${accessModalTarget.invite.nama} berhasil diperbarui.`);
      setAccessModalTarget(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memperbarui kontak login.');
    } finally {
      setIsBusy(false);
    }
  };

  const generateRandomSixDigitPin = (): string => {
    const arr = new Uint32Array(1);
    if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.getRandomValues) {
      globalThis.crypto.getRandomValues(arr);
      return String(100000 + (arr[0] % 900000));
    }
    return String(Math.floor(100000 + Math.random() * 900000));
  };

  const handleResetWargaPin = async (e: FormEvent) => {
    e.preventDefault();
    if (!accessModalTarget) return;
    setErrorMsg(null);
    setFeedback(null);
    setIsBusy(true);
    try {
      const cleanNewPin = resetPinValue.trim();
      const res = await resetWargaPinByPengurus(
        perumahanId,
        accessModalTarget.invite,
        cleanNewPin,
        userUid,
        auditActor,
        accessModalTarget.fallbackOldUid
      );
      setFeedback(
        `PIN login ${accessModalTarget.invite.nama} (HP ${res.normalizedPhone}) berhasil direset ke "${cleanNewPin}". PIN lama sudah dinonaktifkan; warga dapat langsung masuk memakai Nomor HP yang sama dan PIN baru ini.`
      );
      setAccessModalTarget(null);
      setResetPinValue('123456');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mereset PIN warga.');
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
    const securityActiveBase = wargaList.filter(
      (w) => !w.is_deleted && w.status_hunian === 'aktif'
    );
    const securityBlokCounts = new Map<string, number>();
    for (const w of securityActiveBase) {
      const blok = extractBlokRumah(w.no_rumah);
      securityBlokCounts.set(blok, (securityBlokCounts.get(blok) || 0) + 1);
    }
    const securityBloks = Array.from(securityBlokCounts.entries())
      .map(([blok, count]) => ({ blok, count }))
      .sort((a, b) => {
        if (a.blok === 'Tanpa Blok') return 1;
        if (b.blok === 'Tanpa Blok') return -1;
        return a.blok.localeCompare(b.blok, 'id', { numeric: true, sensitivity: 'base' });
      });
    const effectiveSecurityBlok =
      selectedBlok !== 'ALL' && securityBloks.some((b) => b.blok === selectedBlok)
        ? selectedBlok
        : 'ALL';

    const activeDirectory = securityActiveBase
      .filter((w) => effectiveSecurityBlok === 'ALL' || extractBlokRumah(w.no_rumah) === effectiveSecurityBlok)
      .filter((w) => !search.trim() || `${w.nama} ${w.no_rumah}`.toLowerCase().includes(search.toLowerCase()))
      .sort((a, b) => {
        const cmpRumah = a.no_rumah.localeCompare(b.no_rumah, 'id', {
          numeric: true,
          sensitivity: 'base',
        });
        const cmpNama = a.nama.localeCompare(b.nama, 'id', { sensitivity: 'base' });
        if (sortOption === 'nama_asc') return cmpNama || cmpRumah;
        if (sortOption === 'nama_desc') return -cmpNama || cmpRumah;
        return cmpRumah || cmpNama;
      });

    return (
      <div className="space-y-6">
        <div>
          <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">Direktori Penghuni (Pos Keamanan)</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Daftar nama penghuni & nomor rumah untuk verifikasi tamu/kurir. Data kependudukan pribadi (NIK/KK) disembunyikan.
          </p>
        </div>
        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2.5">
          <div className="relative w-full sm:flex-1 min-w-0 sm:min-w-[220px] sm:max-w-sm">
            <Search className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nomor rumah atau nama..."
              className="w-full min-h-[44px] sm:min-h-[40px] pl-9 pr-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500"
            />
          </div>
          <div className="relative w-full sm:w-auto">
            <Filter className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <select
              aria-label="Filter Blok Rumah"
              value={effectiveSecurityBlok}
              onChange={(e) => setSelectedBlok(e.target.value)}
              className="w-full sm:w-auto max-w-full min-h-[44px] sm:min-h-[40px] pl-8 pr-7 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-200 cursor-pointer"
            >
              <option value="ALL">Semua Blok ({securityActiveBase.length})</option>
              {securityBloks.map((item) => (
                <option key={item.blok} value={item.blok}>
                  {item.blok === 'Tanpa Blok' ? 'Tanpa Blok' : `Blok ${item.blok}`} ({item.count})
                </option>
              ))}
            </select>
          </div>
          <div className="relative w-full sm:w-auto">
            <ArrowUpDown className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <select
              aria-label="Urutkan Daftar Penghuni"
              value={sortOption === 'nama_asc' || sortOption === 'nama_desc' ? sortOption : 'rumah_asc'}
              onChange={(e) => setSortOption(e.target.value as WargaSortOption)}
              className="w-full sm:w-auto max-w-full min-h-[44px] sm:min-h-[40px] pl-8 pr-7 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-200 cursor-pointer"
            >
              <option value="rumah_asc">Urut: Blok / No. Rumah</option>
              <option value="nama_asc">Urut: Nama (A–Z)</option>
              <option value="nama_desc">Urut: Nama (Z–A)</option>
            </select>
          </div>
        </div>
        <div className="md:hidden space-y-2.5">
          {activeDirectory.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 text-center text-sm text-slate-500 dark:text-slate-400">
              Tidak ada penghuni yang sesuai dengan filter atau pencarian.
            </div>
          ) : (
            activeDirectory.map((w) => (
              <div
                key={w.uid}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <p className="font-mono text-xs font-bold text-emerald-700 dark:text-emerald-400">{w.no_rumah}</p>
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 break-words">{w.nama}</p>
                </div>
                <span className="text-xs text-slate-500 dark:text-slate-400 capitalize shrink-0 bg-slate-100 dark:bg-slate-800 px-2.5 py-1 rounded-md">
                  {w.role.replace('_', ' ')}
                </span>
              </div>
            ))
          )}
        </div>
        <div className="hidden md:block bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/70 text-xs text-slate-500 dark:text-slate-400">
                <th className="py-3 px-4 font-semibold">Nomor Rumah</th>
                <th className="py-3 px-4 font-semibold">Nama Penghuni</th>
                <th className="py-3 px-4 font-semibold">Keterangan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {activeDirectory.length === 0 ? (
                <tr>
                  <td colSpan={3} className="py-8 text-center text-slate-500 dark:text-slate-400">
                    Tidak ada penghuni yang sesuai dengan filter atau pencarian.
                  </td>
                </tr>
              ) : (
                activeDirectory.map((w) => (
                  <tr key={w.uid} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-4 font-mono font-semibold text-slate-900 dark:text-slate-100">{w.no_rumah}</td>
                    <td className="py-3 px-4 text-slate-900 dark:text-slate-100">{w.nama}</td>
                    <td className="py-3 px-4 text-xs text-slate-500 dark:text-slate-400 capitalize">{w.role.replace('_', ' ')}</td>
                  </tr>
                ))
              )}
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
          <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
            Data Warga, Import Excel/CSV, Migrasi & Arsip
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            {isBendahara
              ? 'Tampilan Bendahara: NIK & No. KK disensor untuk privasi. Hubungi Ketua RT/Sekretaris untuk perubahan struktur warga.'
              : 'Kelola whitelist warga, import Excel (.xlsx/.xls) atau CSV, serah terima jabatan, ganti penghuni rumah, dan pemulihan arsip.'}
          </p>
        </div>

        {(isPimpinan || isBendahara) && (
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative" ref={exportMenuRef}>
              <button
                type="button"
                disabled={combinedRows.length === 0}
                onClick={() => setShowExportMenu((prev) => !prev)}
                aria-expanded={showExportMenu}
                aria-haspopup="menu"
                className="inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-[40px] px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              >
                <Download className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                <span>Ekspor ke Excel/CSV</span>
                <ChevronDown className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
              </button>

              {showExportMenu && (
                <div
                  role="menu"
                  className="absolute left-0 sm:left-auto sm:right-0 mt-1.5 w-60 max-w-[calc(100vw-2rem)] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-lg py-1.5 z-30"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => handleExportWarga('xlsx')}
                    className="w-full text-left px-3.5 py-2 hover:bg-emerald-50/70 dark:hover:bg-emerald-950/60 transition-colors cursor-pointer"
                  >
                    <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                      <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                      <span>Unduh Excel (.xlsx)</span>
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 pl-5">
                      Format rapi &amp; aman 16 digit KK/NIK
                    </p>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => handleExportWarga('csv')}
                    className="w-full text-left px-3.5 py-2 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer border-t border-slate-100 dark:border-slate-800"
                  >
                    <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                      <Download className="w-3.5 h-3.5 text-slate-600 dark:text-slate-400" />
                      <span>Unduh CSV (.csv)</span>
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 pl-5">
                      Teks standar UTF-8 terpisah koma
                    </p>
                  </button>
                </div>
              )}
            </div>

            {isPimpinan && (
              <>
                <button
                  type="button"
                  onClick={() => setShowCsv(true)}
                  className="inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-[40px] px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <FileSpreadsheet className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                  <span>Import Excel / CSV</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowAdd(true)}
                  className="inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-[40px] px-4 py-2 text-xs font-semibold text-white bg-emerald-700 dark:bg-emerald-600 rounded-lg hover:bg-emerald-800 dark:hover:bg-emerald-500 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>Tambah Warga</span>
                </button>
              </>
            )}
          </div>
        )}
      </div>

      {feedback && (
        <div className="p-3 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 rounded-lg text-sm text-emerald-900 dark:text-emerald-100">
          {feedback}
        </div>
      )}
      {errorMsg && (
        <div className="p-3 bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 rounded-lg text-sm text-red-900 dark:text-red-100">
          {errorMsg}
        </div>
      )}

      {/* Sub-tabs, Block Filter, Sort & Search */}
      <div className="space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap sm:inline-flex gap-1 p-1 bg-slate-200/70 dark:bg-slate-800/90 rounded-lg self-start w-full sm:w-auto max-w-full">
            <button
              type="button"
              onClick={() => {
                setSubTab('aktif');
                setSelectedBlok('ALL');
              }}
              className={`flex-1 sm:flex-none min-h-[44px] sm:min-h-[36px] px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer text-center sm:whitespace-nowrap ${
                subTab === 'aktif'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Penghuni Aktif
            </button>
            <button
              type="button"
              onClick={() => {
                setSubTab('alumni');
                setSelectedBlok('ALL');
              }}
              className={`flex-1 sm:flex-none min-h-[44px] sm:min-h-[36px] px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer text-center sm:whitespace-nowrap ${
                subTab === 'alumni'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Alumni (Pindah)
            </button>
            {isPimpinan && (
              <button
                type="button"
                onClick={() => {
                  setSubTab('terhapus');
                  setSelectedBlok('ALL');
                }}
                className={`flex-1 sm:flex-none min-h-[44px] sm:min-h-[36px] px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer text-center sm:whitespace-nowrap ${
                  subTab === 'terhapus'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                Arsip Terhapus
              </button>
            )}
          </div>

          <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2">
            <div className="relative w-full sm:w-64 min-w-0">
              <Search className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari nama atau nomor rumah..."
                className="w-full min-h-[44px] sm:min-h-[40px] pl-9 pr-3 py-2 text-xs sm:text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500"
              />
            </div>

            <div className="relative w-full sm:w-auto">
              <Filter className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <select
                aria-label="Filter Blok Rumah"
                value={activeBlokFilter}
                onChange={(e) => setSelectedBlok(e.target.value)}
                className="w-full sm:w-auto max-w-full min-h-[44px] sm:min-h-[40px] pl-8 pr-7 py-2 text-xs sm:text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                <option value="ALL">Semua Blok ({subTabRows.length})</option>
                {availableBloks.map((item) => (
                  <option key={item.blok} value={item.blok}>
                    {item.blok === 'Tanpa Blok' ? 'Tanpa Blok' : `Blok ${item.blok}`} ({item.count})
                  </option>
                ))}
              </select>
            </div>

            <div className="relative w-full sm:w-auto">
              <ArrowUpDown className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <select
                aria-label="Urutkan Data Warga"
                value={sortOption}
                onChange={(e) => setSortOption(e.target.value as WargaSortOption)}
                className="w-full sm:w-auto max-w-full min-h-[44px] sm:min-h-[40px] pl-8 pr-7 py-2 text-xs sm:text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                <option value="rumah_asc">Urut: Blok / No. Rumah</option>
                <option value="nama_asc">Urut: Nama (A–Z)</option>
                <option value="nama_desc">Urut: Nama (Z–A)</option>
                <option value="status_aktif_dulu">Urut: Status Aktif Dulu</option>
                <option value="status_nonaktif_dulu">Urut: Status Tidak Aktif Dulu</option>
              </select>
            </div>
          </div>
        </div>

        {(activeBlokFilter !== 'ALL' || search.trim() || sortOption !== 'rumah_asc') && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300 px-1">
            <span>
              Menampilkan <strong className="text-slate-900 dark:text-slate-100 tabular-nums">{combinedRows.length}</strong> dari{' '}
              <strong className="text-slate-900 dark:text-slate-100 tabular-nums">{subTabRows.length}</strong> warga
              {activeBlokFilter !== 'ALL'
                ? ` · ${activeBlokFilter === 'Tanpa Blok' ? 'Tanpa Blok' : `Blok ${activeBlokFilter}`}`
                : ''}
            </span>
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setSelectedBlok('ALL');
                setSortOption('rumah_asc');
              }}
              className="min-h-[36px] inline-flex items-center font-medium text-emerald-700 dark:text-emerald-400 hover:text-emerald-800 dark:hover:text-emerald-300 hover:underline cursor-pointer"
            >
              Reset filter &amp; urutan
            </button>
          </div>
        )}
      </div>

      {/* Bulk Empty Archive Bar (Visible only on Arsip Terhapus tab) */}
      {isPimpinan && subTab === 'terhapus' && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-red-50/70 dark:bg-red-950/50 border border-red-200 dark:border-red-800 rounded-xl px-4 py-3">
          <div className="text-xs text-red-900 dark:text-red-100 min-w-0">
            <span className="font-semibold">Arsip Terhapus ({archivedRowsAll.length} warga)</span>
            <span className="text-red-700 dark:text-red-300 ml-1.5">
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
            className="w-full sm:w-auto min-h-[44px] sm:min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-red-600 rounded-lg hover:bg-red-700 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer shrink-0"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Kosongkan Semua Arsip</span>
          </button>
        </div>
      )}

      {/* Mobile Resident Cards (<768px) */}
      <div className="md:hidden space-y-3">
        {combinedRows.length === 0 ? (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 text-center text-sm text-slate-500 dark:text-slate-400">
            Tidak ada data warga di kategori ini.
          </div>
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
              <div
                key={row.key}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100">
                        {row.no_rumah}
                      </span>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 capitalize">
                        {row.role.replace('_', ' ')}
                      </span>
                    </div>
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 mt-1 break-words">
                      {row.nama}
                    </p>
                  </div>
                  <span
                    className={`text-[11px] px-2 py-0.5 rounded-md font-semibold shrink-0 ${
                      row.status_akun === 'aktif'
                        ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400'
                        : 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-400'
                    }`}
                  >
                    {row.status_akun === 'aktif' ? 'Sudah Aktivasi' : 'Menunggu Login'}
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-1.5 text-xs bg-slate-50 dark:bg-slate-800/60 rounded-lg p-3">
                  <div className="font-mono text-slate-600 dark:text-slate-300 break-all">
                    <p>KK: {isPimpinan ? rawKk || '-' : maskIdentifier(rawKk)}</p>
                    <p>NIK: {isPimpinan ? rawNik || '-' : maskIdentifier(rawNik)}</p>
                  </div>
                  <div className="pt-1.5 border-t border-slate-200/80 dark:border-slate-700/80 text-slate-600 dark:text-slate-300 break-all">
                    <p className="font-mono">{rawHp || '-'}</p>
                    <p>{rawEmail || '-'}</p>
                  </div>
                </div>

                {isPimpinan && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {subTab === 'terhapus' ? (
                      <>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleRestore(row.userDoc, row.inviteDoc)}
                          className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 rounded-lg hover:bg-emerald-100 dark:hover:bg-emerald-900/60 disabled:opacity-50 cursor-pointer"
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
                          className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 rounded-lg hover:bg-red-100 dark:hover:bg-red-900/60 disabled:opacity-50 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Hapus Permanen</span>
                        </button>
                      </>
                    ) : (
                      <>
                        {row.inviteDoc && (
                          <button
                            type="button"
                            onClick={() => openAccessModal(row.inviteDoc!, row.userDoc?.uid)}
                            className="flex-1 min-[420px]:flex-none min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 rounded-lg cursor-pointer"
                          >
                            <KeyRound className="w-3.5 h-3.5" />
                            <span>Reset PIN / Kontak</span>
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
                            className="flex-1 min-[420px]:flex-none min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 rounded-lg cursor-pointer"
                          >
                            <Home className="w-3.5 h-3.5" />
                            <span>Ganti Penghuni</span>
                          </button>
                        )}
                        {isJabatan && row.userDoc && (
                          <button
                            type="button"
                            onClick={() => setHandoverSource(row.userDoc!)}
                            className="flex-1 min-[420px]:flex-none min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 rounded-lg cursor-pointer"
                          >
                            <ArrowLeftRight className="w-3.5 h-3.5" />
                            <span>Serah Terima</span>
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleSoftDelete(row.userDoc, row.inviteDoc)}
                          className="flex-1 min-[420px]:flex-none min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 rounded-lg cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Arsipkan</span>
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Desktop Table */}
      <div className="hidden md:block bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
        <table className="w-full text-left border-collapse text-sm">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/70 text-xs text-slate-500 dark:text-slate-400">
              <th className="py-3 px-4 font-semibold">Rumah</th>
              <th className="py-3 px-4 font-semibold">Nama & Peran</th>
              <th className="py-3 px-4 font-semibold">No. KK / NIK</th>
              <th className="py-3 px-4 font-semibold">Kontak Login</th>
              <th className="py-3 px-4 font-semibold">Status</th>
              {isPimpinan && <th className="py-3 px-4 font-semibold text-right">Kelola</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
            {combinedRows.length === 0 ? (
              <tr>
                <td colSpan={isPimpinan ? 6 : 5} className="py-8 text-center text-slate-500 dark:text-slate-400">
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
                  <tr key={row.key} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-4 font-mono font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      {row.no_rumah}
                    </td>
                    <td className="py-3 px-4">
                      <p className="font-medium text-slate-900 dark:text-slate-100">{row.nama}</p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 capitalize">
                        {row.role.replace('_', ' ')}
                      </p>
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-600 dark:text-slate-300">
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
                    <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-300">
                      <p className="font-mono">{rawHp || '-'}</p>
                      <p>{rawEmail || '-'}</p>
                    </td>
                    <td className="py-3 px-4 text-xs whitespace-nowrap">
                      <span
                        className={
                          row.status_akun === 'aktif'
                            ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                            : 'text-amber-700 dark:text-amber-400'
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
                              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 rounded-lg hover:bg-emerald-100 dark:hover:bg-emerald-900/60 disabled:opacity-50 cursor-pointer"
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
                              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 rounded-lg hover:bg-red-100 dark:hover:bg-red-900/60 disabled:opacity-50 cursor-pointer"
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
                                onClick={() => openAccessModal(row.inviteDoc!, row.userDoc?.uid)}
                                title="Reset PIN / Ubah Kontak Login"
                                className="p-1.5 text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/60 rounded-lg cursor-pointer"
                              >
                                <KeyRound className="w-4 h-4" />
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
                                className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white rounded-lg cursor-pointer"
                              >
                                <Home className="w-4 h-4" />
                              </button>
                            )}
                            {isJabatan && row.userDoc && (
                              <button
                                type="button"
                                onClick={() => setHandoverSource(row.userDoc!)}
                                title="Serah Terima Jabatan"
                                className="p-1.5 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/60 rounded-lg cursor-pointer"
                              >
                                <ArrowLeftRight className="w-4 h-4" />
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleSoftDelete(row.userDoc, row.inviteDoc)}
                              title="Arsipkan (Soft Delete)"
                              className="p-1.5 text-slate-400 hover:text-red-700 dark:hover:text-red-400 rounded-lg cursor-pointer"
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
        <div className="fixed inset-0 z-50 bg-slate-900/50 dark:bg-black/75 flex items-center justify-center p-3 sm:p-4 overflow-y-auto" role="dialog" aria-modal="true">
          <form
            onSubmit={handleAddWarga}
            className="w-full max-w-lg max-h-[92dvh] overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 space-y-4 my-auto"
          >
            <div className="flex items-start justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
              <div className="min-w-0">
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">Daftarkan Warga ke Whitelist</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Anggota keluarga satu rumah boleh menggunakan No. KK yang sama (No. HP & NIK wajib unik).
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowAdd(false);
                  setAddFormError(null);
                }}
                className="min-w-[44px] min-h-[44px] sm:min-w-[38px] sm:min-h-[38px] inline-flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-white rounded-lg cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {addFormError && (
              <div className="p-3 bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 rounded-lg text-xs font-medium text-red-700 dark:text-red-200">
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
                className="min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500"
              />
              <input
                type="text"
                required
                value={addRumah}
                onChange={(e) => setAddRumah(e.target.value)}
                placeholder="Blok / No. Rumah (misal: B1/04)"
                className="min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500"
              />
              <input
                type="text"
                value={addKk}
                onChange={(e) => setAddKk(e.target.value)}
                placeholder="No. KK (16 digit)"
                className="min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm font-mono border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500"
              />
              <input
                type="text"
                value={addNik}
                onChange={(e) => {
                  setAddNik(e.target.value);
                  setAddFormError(null);
                }}
                placeholder="NIK (16 digit)"
                className="min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm font-mono border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500"
              />
              <input
                type="tel"
                value={addHp}
                onChange={(e) => {
                  setAddHp(e.target.value);
                  setAddFormError(null);
                }}
                placeholder="No. HP (08xxx)"
                className="min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500"
              />
              <input
                type="email"
                value={addEmail}
                onChange={(e) => setAddEmail(e.target.value)}
                placeholder="Email Google (opsional)"
                className="min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500"
              />
              <input
                type="text"
                value={addPin}
                onChange={(e) => setAddPin(e.target.value)}
                placeholder="PIN Awal (default 123456)"
                className="min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm font-mono border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500"
              />
              <select
                value={addRole}
                onChange={(e) => setAddRole(e.target.value as Exclude<UserRole, 'super_admin'>)}
                className="min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                <option value="warga">Warga Biasa</option>
                <option value="satpam">Satpam</option>
                <option value="pengurus">Pengurus</option>
                <option value="bendahara">Bendahara</option>
                <option value="sekretaris">Sekretaris</option>
                <option value="ketua_rt">Ketua RT</option>
              </select>
            </div>
            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setShowAdd(false);
                  setAddFormError(null);
                }}
                className="w-full sm:w-auto min-h-[44px] px-4 py-2 text-sm text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={isBusy}
                className="w-full sm:w-auto min-h-[44px] px-4 py-2 text-sm font-semibold text-white bg-emerald-700 dark:bg-emerald-600 rounded-lg hover:bg-emerald-800 dark:hover:bg-emerald-500 cursor-pointer"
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
          className="fixed inset-0 z-50 bg-slate-900/50 dark:bg-black/75 flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleImportExcelOrCsv}
            className="w-full max-w-5xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 space-y-4 my-auto max-h-[92dvh] overflow-y-auto"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
              <div className="min-w-0">
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Import Massal Warga via Excel (.xlsx / .xls) atau CSV
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 break-words">
                  Otomatis terhubung ke <span className="font-mono font-semibold text-slate-700 dark:text-slate-200">perumahan_id: {perumahanId}</span> dengan konversi aman 16 digit KK/NIK & normalisasi jabatan otomatis.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-between sm:justify-end gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleDownloadTemplateExcel}
                  className="inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-[38px] px-3 py-1.5 text-xs font-semibold text-emerald-800 dark:text-emerald-200 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 rounded-lg hover:bg-emerald-100 dark:hover:bg-emerald-900/60 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download Template Excel (.xlsx)</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowCsv(false)}
                  className="min-w-[44px] min-h-[44px] sm:min-w-[38px] sm:min-h-[38px] inline-flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-white rounded-lg cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* File Upload Area */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <div className="lg:col-span-5 flex flex-col justify-between p-4 bg-slate-50 dark:bg-slate-800/60 border border-dashed border-slate-300 dark:border-slate-700 rounded-xl space-y-3">
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-slate-800 dark:text-slate-100">
                    1. Unggah File Microsoft Excel (.xlsx, .xls) atau .csv
                  </label>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Urutan 8 Kolom: <span className="font-mono text-slate-700 dark:text-slate-300">Nama Lengkap, Blok / No. Rumah, No. KK, NIK, No. HP, Email, PIN, Peran</span>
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
                    className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-emerald-700 dark:bg-emerald-600 rounded-lg hover:bg-emerald-800 dark:hover:bg-emerald-500 cursor-pointer text-center"
                  >
                    <Upload className="w-4 h-4" />
                    <span>Pilih File Excel (.xlsx / .xls) atau CSV</span>
                  </label>
                  {importFileName && (
                    <p className="mt-2 text-xs text-emerald-800 dark:text-emerald-300 font-medium flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      <span>File dimuat: <strong>{importFileName}</strong></span>
                    </p>
                  )}
                </div>

                <div className="pt-2 border-t border-slate-200/80 dark:border-slate-700 text-[11px] text-slate-600 dark:text-slate-300 space-y-1">
                  <p className="font-semibold text-slate-700 dark:text-slate-200">Deteksi Otomatis Kolom Peran / Jabatan:</p>
                  <ul className="grid grid-cols-1 gap-0.5 text-slate-500 dark:text-slate-400">
                    <li>• <span className="font-mono">rt / ketua rt / pak rt</span> ➔ <strong className="text-slate-700 dark:text-slate-200">ketua_rt</strong></li>
                    <li>• <span className="font-mono">sekretaris / sekretaris rt</span> ➔ <strong className="text-slate-700 dark:text-slate-200">sekretaris</strong></li>
                    <li>• <span className="font-mono">bendahara / bendahara rt</span> ➔ <strong className="text-slate-700 dark:text-slate-200">bendahara</strong></li>
                    <li>• <span className="font-mono">satpam / security / keamanan / hansip</span> ➔ <strong className="text-slate-700 dark:text-slate-200">satpam</strong></li>
                    <li>• <span className="font-mono">pengurus / admin</span> ➔ <strong className="text-slate-700 dark:text-slate-200">pengurus</strong></li>
                    <li>• <span className="font-mono">kosong / warga / lainnya</span> ➔ <strong className="text-slate-700 dark:text-slate-200">warga</strong></li>
                  </ul>
                </div>
              </div>

              {/* Optional Manual CSV Text Editor */}
              <div className="lg:col-span-7 space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <label className="block text-xs font-semibold text-slate-800 dark:text-slate-100">
                    2. Atau Tempel / Edit Teks CSV Secara Langsung
                  </label>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    PIN kosong otomatis diisi <span className="font-mono font-semibold">123456</span>
                  </span>
                </div>
                <textarea
                  rows={6}
                  value={csvText}
                  onChange={(e) => handleCsvTextChange(e.target.value)}
                  placeholder="Nama Lengkap,Blok / No. Rumah,No. KK,NIK,No. HP,Email,PIN,Peran"
                  className="w-full p-3 text-xs font-mono border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500"
                />
              </div>
            </div>

            {/* Tabel Pratinjau (Preview Table) */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Tabel Pratinjau Import & Hasil Normalisasi Peran ({validPreviewCount} baris siap disimpan)
                </h4>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  Target Perumahan: <strong className="font-mono text-slate-800 dark:text-slate-200">{perumahanId}</strong>
                </span>
              </div>

              <div className="border border-slate-200 dark:border-slate-700 rounded-xl overflow-x-auto max-h-64 overflow-y-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="sticky top-0 bg-slate-100 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300">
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
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800 bg-white dark:bg-slate-900">
                    {previewRows.length === 0 ? (
                      <tr>
                        <td colSpan={9} className="py-6 text-center text-slate-400 dark:text-slate-500">
                          Belum ada baris data untuk ditampilkan. Unggah file Excel (.xlsx/.xls) atau tempel data CSV di atas.
                        </td>
                      </tr>
                    ) : (
                      previewRows.map((r) => (
                        <tr
                          key={r.rowIndex}
                          className={
                            r.isDuplicate
                              ? 'bg-amber-50/80 dark:bg-amber-950/40 text-amber-950 dark:text-amber-100'
                              : r.isValid
                              ? 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                              : 'bg-red-50/70 dark:bg-red-950/40 text-red-900 dark:text-red-100'
                          }
                        >
                          <td className="py-2 px-3 font-mono text-slate-400 dark:text-slate-500">{r.rowIndex}</td>
                          <td className="py-2 px-3 font-medium text-slate-900 dark:text-slate-100">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span>{r.nama || <span className="text-red-600 dark:text-red-400 italic">Kosong</span>}</span>
                              {r.isDuplicate && (
                                <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-semibold bg-amber-100 dark:bg-amber-950/70 text-amber-900 dark:text-amber-200 border border-amber-300 dark:border-amber-800">
                                  Duplikat (Dilewati)
                                </span>
                              )}
                            </div>
                            {!r.isValid && r.validationNote && (
                              <span
                                className={`block text-[10px] font-normal ${
                                  r.isDuplicate ? 'text-amber-800 dark:text-amber-300' : 'text-red-600 dark:text-red-400'
                                }`}
                              >
                                {r.validationNote}
                              </span>
                            )}
                          </td>
                          <td className="py-2 px-3 font-mono font-semibold text-slate-800 dark:text-slate-200">
                            {r.no_rumah}
                          </td>
                          <td className="py-2 px-3 font-mono text-slate-700 dark:text-slate-300">{r.no_kk || '-'}</td>
                          <td className="py-2 px-3 font-mono text-slate-700 dark:text-slate-300">{r.nik || '-'}</td>
                          <td className="py-2 px-3 font-mono text-slate-800 dark:text-slate-200">{r.no_hp || '-'}</td>
                          <td className="py-2 px-3 text-slate-600 dark:text-slate-300">{r.email || '-'}</td>
                          <td className="py-2 px-3 font-mono text-slate-700 dark:text-slate-300">{r.pin_awal}</td>
                          <td className="py-2 px-3 whitespace-nowrap">
                            {r.isDuplicate ? (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold bg-amber-100 dark:bg-amber-950/70 text-amber-900 dark:text-amber-200 border border-amber-300 dark:border-amber-800">
                                Duplikat (Dilewati)
                              </span>
                            ) : (
                              <>
                                <span className="text-slate-400 dark:text-slate-500 font-mono">
                                  {r.raw_role ? `"${r.raw_role}"` : '(kosong)'}
                                </span>{' '}
                                <span className="text-slate-400 dark:text-slate-500">➔</span>{' '}
                                <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-200 border border-emerald-200 dark:border-emerald-800">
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

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Total baris terbaca: <strong className="text-slate-900 dark:text-slate-100">{previewRows.length}</strong> ({validPreviewCount} siap disimpan
                {previewRows.some((r) => r.isDuplicate)
                  ? `, ${previewRows.filter((r) => r.isDuplicate).length} duplikat dilewati`
                  : ''}
                )
              </p>
              <div className="flex flex-col-reverse sm:flex-row sm:items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowCsv(false)}
                  className="w-full sm:w-auto min-h-[44px] px-4 py-2 text-sm text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isBusy || validPreviewCount === 0}
                  className="w-full sm:w-auto min-h-[44px] px-4 py-2 text-sm font-semibold text-white bg-slate-900 dark:bg-emerald-600 rounded-lg hover:bg-slate-800 dark:hover:bg-emerald-500 disabled:opacity-50 cursor-pointer"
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

      {/* Unified Akses Login Modal (Reset PIN + Ubah No. HP / Email) */}
      {accessModalTarget && (() => {
        const targetInvite = accessModalTarget.invite;
        const isSelfTarget =
          targetInvite.activated_uid === userUid || accessModalTarget.fallbackOldUid === userUid;
        const hasPhone = Boolean(targetInvite.no_hp && targetInvite.no_hp.trim());

        return (
          <div
            className="fixed inset-0 z-50 bg-slate-900/50 dark:bg-black/75 flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
            role="dialog"
            aria-modal="true"
          >
            <div className="w-full max-w-md max-h-[92dvh] overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 space-y-4 my-auto shadow-2xl">
              <div className="flex items-start justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
                <div className="flex items-center gap-2 min-w-0">
                  <KeyRound className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0" />
                  <div className="min-w-0">
                    <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 truncate">
                      Akses Login — {targetInvite.nama}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Rumah <span className="font-mono font-semibold text-slate-700 dark:text-slate-300">{targetInvite.no_rumah || '-'}</span>
                      {hasPhone ? (
                        <>
                          {' '}· HP <span className="font-mono">{targetInvite.no_hp}</span>
                        </>
                      ) : targetInvite.email ? (
                        <>
                          {' '}· <span className="font-mono">{targetInvite.email}</span>
                        </>
                      ) : null}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setAccessModalTarget(null)}
                  className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-lg cursor-pointer shrink-0"
                  aria-label="Tutup"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
                <button
                  type="button"
                  onClick={() => setAccessModalTab('reset_pin')}
                  className={`min-h-[40px] inline-flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                    accessModalTab === 'reset_pin'
                      ? 'bg-white dark:bg-slate-700 text-amber-800 dark:text-amber-300 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>Reset PIN</span>
                </button>
                <button
                  type="button"
                  onClick={() => setAccessModalTab('migrate_contact')}
                  className={`min-h-[40px] inline-flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                    accessModalTab === 'migrate_contact'
                      ? 'bg-white dark:bg-slate-700 text-emerald-800 dark:text-emerald-300 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  <PhoneForwarded className="w-3.5 h-3.5" />
                  <span>Ganti HP / Email</span>
                </button>
              </div>

              {accessModalTab === 'reset_pin' ? (
                !hasPhone ? (
                  <div className="space-y-4">
                    <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-300 leading-relaxed space-y-1.5">
                      <p className="font-semibold text-slate-900 dark:text-slate-100">
                        Akun ini tidak terdaftar dengan Nomor HP.
                      </p>
                      <p>
                        Jika warga masuk memakai Email &amp; PIN, arahkan warga menekan tombol <strong>&ldquo;Lupa PIN?&rdquo;</strong> di halaman login agar tautan reset dikirim ke emailnya. Atau gunakan tab <strong>Ganti HP / Email</strong> untuk menambahkan Nomor HP.
                      </p>
                    </div>
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setAccessModalTab('migrate_contact')}
                        className="min-h-[44px] px-4 py-2 text-sm font-semibold text-white bg-emerald-700 dark:bg-emerald-600 rounded-lg hover:bg-emerald-800 dark:hover:bg-emerald-500 cursor-pointer"
                      >
                        Ke Tab Ganti HP / Email
                      </button>
                    </div>
                  </div>
                ) : isSelfTarget ? (
                  <div className="space-y-4">
                    <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-xs text-amber-950 dark:text-amber-200 leading-relaxed">
                      Anda tidak dapat mereset PIN akun Anda sendiri di sini. Gunakan tombol <strong>Ganti PIN</strong> pada menu akun Anda (sidebar/header).
                    </div>
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() => setAccessModalTarget(null)}
                        className="min-h-[44px] px-4 py-2 text-sm text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                      >
                        Tutup
                      </button>
                    </div>
                  </div>
                ) : (
                  <form onSubmit={handleResetWargaPin} className="space-y-4">
                    <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-xs text-amber-950 dark:text-amber-200 leading-relaxed">
                      PIN lama warga akan otomatis dinonaktifkan. Warga cukup masuk ulang memakai Nomor HP yang sama dan PIN baru di bawah ini. Seluruh riwayat iuran rumah tetap utuh.
                    </div>
                    <div className="space-y-1.5">
                      <label
                        htmlFor="reset-pin-input"
                        className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                      >
                        PIN Baru untuk Warga (minimal 6 karakter)
                      </label>
                      <input
                        id="reset-pin-input"
                        type="text"
                        required
                        minLength={6}
                        maxLength={32}
                        value={resetPinValue}
                        onChange={(e) => setResetPinValue(e.target.value)}
                        placeholder="Contoh: 123456"
                        className="w-full min-h-[44px] px-3 py-2 text-sm font-mono border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                      />
                      <div className="flex items-center gap-2 pt-0.5">
                        <button
                          type="button"
                          onClick={() => setResetPinValue('123456')}
                          className="text-xs font-medium text-slate-600 dark:text-slate-300 hover:underline cursor-pointer"
                        >
                          Pakai 123456
                        </button>
                        <span className="text-slate-300 dark:text-slate-700">·</span>
                        <button
                          type="button"
                          onClick={() => setResetPinValue(generateRandomSixDigitPin())}
                          className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                        >
                          Acak 6 Digit Aman
                        </button>
                      </div>
                    </div>
                    <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setAccessModalTarget(null)}
                        className="w-full sm:w-auto min-h-[44px] px-4 py-2 text-sm text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                      >
                        Batal
                      </button>
                      <button
                        type="submit"
                        disabled={isBusy}
                        className="w-full sm:w-auto min-h-[44px] px-4 py-2 text-sm font-semibold text-white bg-amber-600 hover:bg-amber-700 disabled:opacity-50 rounded-lg cursor-pointer"
                      >
                        {isBusy ? 'Mereset PIN...' : 'Konfirmasi Reset PIN'}
                      </button>
                    </div>
                  </form>
                )
              ) : (
                <form onSubmit={handleMigrate} className="space-y-3.5">
                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    Gunakan menu ini jika warga ganti Nomor HP atau Email login. Riwayat pembayaran rumah{' '}
                    <span className="font-semibold text-slate-900 dark:text-slate-100">{targetInvite.no_rumah || '-'}</span> tetap tersimpan utuh.
                  </p>
                  <div className="space-y-1">
                    <label htmlFor="mig-hp-input" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Nomor HP Baru
                    </label>
                    <input
                      id="mig-hp-input"
                      type="tel"
                      value={migHp}
                      onChange={(e) => setMigHp(e.target.value)}
                      placeholder="Contoh: 0812xxxxxxxx"
                      className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500"
                    />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="mig-email-input" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Email Baru (opsional)
                    </label>
                    <input
                      id="mig-email-input"
                      type="email"
                      value={migEmail}
                      onChange={(e) => setMigEmail(e.target.value)}
                      placeholder="nama@gmail.com"
                      className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500"
                    />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="mig-pin-input" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                      PIN Awal untuk Kontak Baru (minimal 6 karakter)
                    </label>
                    <input
                      id="mig-pin-input"
                      type="text"
                      minLength={6}
                      maxLength={32}
                      value={migPin}
                      onChange={(e) => setMigPin(e.target.value)}
                      placeholder="Contoh: 123456"
                      className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm font-mono border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500"
                    />
                    <div className="flex items-center gap-2 pt-0.5">
                      <button
                        type="button"
                        onClick={() => setMigPin('123456')}
                        className="text-xs font-medium text-slate-600 dark:text-slate-300 hover:underline cursor-pointer"
                      >
                        Pakai 123456
                      </button>
                      <span className="text-slate-300 dark:text-slate-700">·</span>
                      <button
                        type="button"
                        onClick={() => setMigPin(generateRandomSixDigitPin())}
                        className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                      >
                        Acak 6 Digit Aman
                      </button>
                    </div>
                  </div>
                  <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setAccessModalTarget(null)}
                      className="w-full sm:w-auto min-h-[44px] px-4 py-2 text-sm text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                    >
                      Batal
                    </button>
                    <button
                      type="submit"
                      disabled={isBusy}
                      className="w-full sm:w-auto min-h-[44px] px-4 py-2 text-sm font-semibold text-white bg-emerald-700 dark:bg-emerald-600 rounded-lg hover:bg-emerald-800 dark:hover:bg-emerald-500 disabled:opacity-50 cursor-pointer"
                    >
                      {isBusy ? 'Menyimpan...' : 'Simpan Kontak Baru'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        );
      })()}

      {/* Serah Terima Jabatan Modal */}
      {handoverSource && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 dark:bg-black/75 flex items-center justify-center p-3 sm:p-4 overflow-y-auto" role="dialog" aria-modal="true">
          <form
            onSubmit={handleHandover}
            className="w-full max-w-md max-h-[92dvh] overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 space-y-4 my-auto"
          >
            <div className="flex items-center gap-2">
              <UserCheck className="w-5 h-5 text-emerald-700 dark:text-emerald-400" />
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Serah Terima Jabatan ({handoverSource.role.replace('_', ' ')})
              </h3>
            </div>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Jabatan dari <span className="font-semibold text-slate-900 dark:text-slate-100">{handoverSource.nama}</span> akan dipindahkan ke warga terpilih, dan pengurus lama kembali menjadi Warga biasa.
            </p>
            <select
              required
              value={handoverTargetUid}
              onChange={(e) => setHandoverTargetUid(e.target.value)}
              className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            >
              <option value="">-- Pilih Warga Penerima Jabatan --</option>
              {activeCandidates.map((c) => (
                <option key={c.uid} value={c.uid}>
                  {c.nama} (Rumah {c.no_rumah})
                </option>
              ))}
            </select>
            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
              <button type="button" onClick={() => setHandoverSource(null)} className="w-full sm:w-auto min-h-[44px] px-4 py-2 text-sm text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer">
                Batal
              </button>
              <button type="submit" disabled={isBusy || !handoverTargetUid} className="w-full sm:w-auto min-h-[44px] px-4 py-2 text-sm font-semibold text-white bg-emerald-700 dark:bg-emerald-600 rounded-lg hover:bg-emerald-800 dark:hover:bg-emerald-500 disabled:opacity-50 cursor-pointer">
                Serah Terima Sekarang
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Ganti Penghuni Rumah Modal */}
      {swapTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 dark:bg-black/75 flex items-center justify-center p-3 sm:p-4 overflow-y-auto" role="dialog" aria-modal="true">
          <form
            onSubmit={handleSwapResident}
            className="w-full max-w-md max-h-[92dvh] overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 space-y-4 my-auto"
          >
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Ganti Penghuni Rumah {swapTarget.noRumah}
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Penghuni lama akan diarsipkan sebagai <strong className="text-slate-900 dark:text-slate-100">Alumni</strong> (tetap dapat login melihat riwayat lamanya), dan penghuni baru aktif mulai bulan masuk.
            </p>
            <input
              type="text"
              required
              value={swapNama}
              onChange={(e) => setSwapNama(e.target.value)}
              placeholder="Nama Penghuni Baru"
              className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500"
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                value={swapKk}
                onChange={(e) => setSwapKk(e.target.value)}
                placeholder="No. KK Baru"
                className="min-h-[44px] px-3 py-2 text-sm font-mono border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500"
              />
              <input
                type="text"
                value={swapNik}
                onChange={(e) => setSwapNik(e.target.value)}
                placeholder="NIK Baru"
                className="min-h-[44px] px-3 py-2 text-sm font-mono border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500"
              />
            </div>
            <input
              type="tel"
              value={swapHp}
              onChange={(e) => setSwapHp(e.target.value)}
              placeholder="No. HP Penghuni Baru"
              className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500"
            />
            <input
              type="email"
              value={swapEmail}
              onChange={(e) => setSwapEmail(e.target.value)}
              placeholder="Email Google Penghuni Baru (opsional)"
              className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500"
            />
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Bulan Masuk</label>
              <input
                type="month"
                required
                value={swapBulanMasuk}
                onChange={(e) => setSwapBulanMasuk(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
              <button type="button" onClick={() => setSwapTarget(null)} className="w-full sm:w-auto min-h-[44px] px-4 py-2 text-sm text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer">
                Batal
              </button>
              <button type="submit" disabled={isBusy} className="w-full sm:w-auto min-h-[44px] px-4 py-2 text-sm font-semibold text-white bg-slate-900 dark:bg-emerald-600 rounded-lg hover:bg-slate-800 dark:hover:bg-emerald-500 cursor-pointer">
                Arsipkan Lama & Daftarkan Baru
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Red Warning Permanent Delete Confirmation Modal */}
      {permDeleteModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 dark:bg-black/75 flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md max-h-[92dvh] overflow-y-auto bg-white dark:bg-slate-900 border-2 border-red-200 dark:border-red-800 rounded-xl p-4 sm:p-6 space-y-4 shadow-xl my-auto">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-full bg-red-100 dark:bg-red-950/70 text-red-700 dark:text-red-400 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-base font-bold text-red-900 dark:text-red-200">
                    {permDeleteModal.mode === 'single'
                      ? 'Konfirmasi Hapus Permanen'
                      : 'Konfirmasi Kosongkan Semua Arsip'}
                  </h3>
                  <p className="text-xs text-red-700 dark:text-red-300 mt-0.5 break-words">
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
                className="min-w-[44px] min-h-[44px] sm:min-w-[38px] sm:min-h-[38px] inline-flex items-center justify-center text-slate-400 hover:text-slate-600 dark:hover:text-white rounded-lg cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-3.5 bg-red-50 dark:bg-red-950/60 border border-red-300 dark:border-red-800 rounded-lg text-sm font-medium text-red-900 dark:text-red-100 leading-relaxed">
              Tindakan ini tidak dapat dibatalkan. Data warga akan dihapus permanen dari database.
            </div>

            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={isBusy}
                onClick={() => setPermDeleteModal(null)}
                className="w-full sm:w-auto min-h-[44px] px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-50 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void handleConfirmPermanentDelete()}
                className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-red-600 rounded-lg hover:bg-red-700 disabled:opacity-50 cursor-pointer"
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
