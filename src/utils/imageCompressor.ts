import type { Timestamp } from 'firebase/firestore';
import { uploadToCloudinary } from './cloudinaryUploader';

/**
 * Uploads an image via Cloudinary Unsigned Upload API (no Base64 or firebase/storage).
 */
export async function uploadCompressedImage(
  storagePathOrFolder: string,
  file: File
): Promise<{ url: string; sizeKb: number }> {
  let folder = 'guyubyuk/umum';
  if (storagePathOrFolder.includes('qris')) {
    folder = 'guyubyuk/qris';
  } else if (storagePathOrFolder.includes('bukti')) {
    folder = 'guyubyuk/bukti_transfer';
  } else if (storagePathOrFolder.includes('stempel') || storagePathOrFolder.includes('surat')) {
    folder = 'guyubyuk/surat';
  } else if (storagePathOrFolder.includes('laporan')) {
    folder = 'guyubyuk/laporan';
  }
  const secureUrl = await uploadToCloudinary(file, folder);
  return {
    url: secureUrl,
    sizeKb: Math.max(1, Math.round(file.size / 1024)),
  };
}

/**
 * Uploads letter supporting documents (Image or PDF) via Cloudinary Unsigned Upload API.
 */
export async function uploadDokumenPendukung(
  _perumahanIdOrIgnored: string,
  _uidOrIgnored: string,
  file: File
): Promise<{ url: string; fileName: string; isPdf: boolean; sizeKb: number }> {
  const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
  const secureUrl = await uploadToCloudinary(file, 'guyubyuk/surat');
  return {
    url: secureUrl,
    fileName: file.name,
    isPdf,
    sizeKb: Math.max(1, Math.round(file.size / 1024)),
  };
}

export function formatRupiah(amount: number): string {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(amount || 0);
}

export function formatDateId(ts: Timestamp | Date | null | undefined): string {
  if (!ts) return '-';
  const date = ts instanceof Date ? ts : ts.toDate();
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

export function formatDateTimeId(ts: Timestamp | Date | null | undefined): string {
  if (!ts) return '-';
  const date = ts instanceof Date ? ts : ts.toDate();
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function maskIdentifier(value?: string): string {
  if (!value) return '-';
  const clean = value.trim();
  if (clean.length <= 6) return '••••••';
  return `${clean.slice(0, 4)}••••••••${clean.slice(-4)}`;
}

export function downloadTextFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function exportToCsv(
  filename: string,
  headers: string[],
  rows: Array<Array<string | number | boolean | null | undefined>>
): void {
  const escapeCell = (val: string | number | boolean | null | undefined) => {
    const str = val == null ? '' : String(val);
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const csvLines = [
    headers.map(escapeCell).join(','),
    ...rows.map((r) => r.map(escapeCell).join(',')),
  ];
  downloadTextFile(filename, `\uFEFF${csvLines.join('\n')}`, 'text/csv;charset=utf-8;');
}

export function parseCsvLines(csvText: string): string[][] {
  const lines = csvText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  return lines.map((line) => {
    const cells: string[] = [];
    let current = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === ',' && !inQuotes) {
        cells.push(current.trim());
        current = '';
      } else {
        current += ch;
      }
    }
    cells.push(current.trim());
    return cells;
  });
}

export const NAMA_BULAN_ID = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];
