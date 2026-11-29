import mammoth from 'mammoth';

export interface SuratVariableInfo {
  token: string;
  label: string;
  example: string;
}

export const SURAT_TEMPLATE_VARIABLES: SuratVariableInfo[] = [
  { token: '{NAMA_WARGA}', label: 'Nama Warga', example: 'Budi Santoso' },
  { token: '{NIK}', label: 'NIK (16 Digit)', example: '3276010101850001' },
  { token: '{NO_KK}', label: 'No. KK (16 Digit)', example: '3276010101010001' },
  { token: '{BLOK_RUMAH}', label: 'Blok / No. Rumah', example: 'B1/04' },
  { token: '{TTL}', label: 'Tempat, Tgl Lahir', example: 'Jakarta, 17 Agustus 1985' },
  { token: '{AGAMA}', label: 'Agama', example: 'Islam' },
  { token: '{PEKERJAAN}', label: 'Pekerjaan', example: 'Karyawan Swasta' },
  { token: '{KEPERLUAN}', label: 'Keperluan Surat', example: 'Pengurusan KTP / KK di Kelurahan' },
  { token: '{TANGGAL_SURAT}', label: 'Tanggal Surat', example: '28 November 2026' },
];

export const DEFAULT_REDAKSI_SURAT = `Yang bertanda tangan di bawah ini Pengurus Lingkungan menerangkan dengan sebenarnya bahwa:

Nama Lengkap       : {NAMA_WARGA}
NIK                : {NIK}
Nomor KK           : {NO_KK}
Tempat, Tgl Lahir  : {TTL}
Agama              : {AGAMA}
Pekerjaan          : {PEKERJAAN}
Alamat / Blok      : Blok / No. {BLOK_RUMAH}

Nama tersebut di atas adalah benar warga yang berdomisili di lingkungan kami. Surat pengantar / keterangan ini diberikan untuk keperluan:
"{KEPERLUAN}"

Demikian surat ini dibuat pada tanggal {TANGGAL_SURAT} dengan sebenarnya agar dapat dipergunakan sebagaimana mestinya.`;

/**
 * Decode PDF literal string escapes like \n, \r, \t, \(, \), and octal \ddd
 */
function decodePdfLiteralString(raw: string): string {
  return raw
    .replace(/\\([0-7]{1,3})/g, (_, oct: string) => String.fromCharCode(parseInt(oct, 8)))
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, '\r')
    .replace(/\\t/g, '\t')
    .replace(/\\\(/g, '(')
    .replace(/\\\)/g, ')')
    .replace(/\\\\/g, '\\');
}

/**
 * Extract readable text tokens from a PDF content stream string
 */
function extractTokensFromPdfStreamText(streamContent: string): string[] {
  const lines: string[] = [];
  const btEtRegex = /BT([\s\S]*?)ET/g;
  let blockMatch: RegExpExecArray | null;

  while ((blockMatch = btEtRegex.exec(streamContent)) !== null) {
    const block = blockMatch[1];
    const parts: string[] = [];
    const strRegex = /\((?:\\.|[^\\()])*\)|<[0-9A-Fa-f]{2,}>/g;
    let tok: RegExpExecArray | null;
    while ((tok = strRegex.exec(block)) !== null) {
      const val = tok[0];
      if (val.startsWith('(') && val.endsWith(')')) {
        const decoded = decodePdfLiteralString(val.slice(1, -1));
        if (decoded.trim()) {
          parts.push(decoded);
        }
      } else if (val.startsWith('<') && val.endsWith('>')) {
        const hex = val.slice(1, -1);
        let acc = '';
        for (let i = 0; i + 1 < hex.length; i += 2) {
          const code = parseInt(hex.slice(i, i + 2), 16);
          if (code >= 32 && code <= 126) {
            acc += String.fromCharCode(code);
          }
        }
        if (acc.trim()) {
          parts.push(acc);
        }
      }
    }
    if (parts.length > 0) {
      lines.push(parts.join(' ').replace(/\s+/g, ' ').trim());
    }
  }
  return lines;
}

/**
 * Attempt to decompress a zlib/deflate Uint8Array in the browser using DecompressionStream
 */
async function tryDecompressPdfStream(bytes: Uint8Array<ArrayBuffer>): Promise<string | null> {
  if (typeof DecompressionStream === 'undefined') return null;

  for (const format of ['deflate', 'deflate-raw'] as const) {
    try {
      const ds = new DecompressionStream(format);
      const writer = ds.writable.getWriter();
      void writer.write(bytes);
      void writer.close();
      const response = new Response(ds.readable);
      const decompressedBuffer = await response.arrayBuffer();
      return new TextDecoder('latin1').decode(decompressedBuffer);
    } catch {
      // Try next format
    }
  }
  return null;
}

/**
 * Ekstrak teks otomatis dari file .pdf di sisi browser
 */
async function extractTextFromPdfBuffer(buffer: ArrayBuffer): Promise<string> {
  const rawBytes = new Uint8Array(buffer);
  const rawLatin1 = new TextDecoder('latin1').decode(rawBytes);

  const extractedLines: string[] = [];

  // 1. Cari teks tidak terkompresi langsung di dalam BT...ET
  extractedLines.push(...extractTokensFromPdfStreamText(rawLatin1));

  // 2. Cari stream...endstream dan coba dekompresi FlateDecode
  const streamRegex = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let match: RegExpExecArray | null;
  while ((match = streamRegex.exec(rawLatin1)) !== null) {
    const bodyStr = match[1];
    const bodyBytes = new Uint8Array(bodyStr.length);
    for (let i = 0; i < bodyStr.length; i++) {
      bodyBytes[i] = bodyStr.charCodeAt(i) & 0xff;
    }
    const decompressed = await tryDecompressPdfStream(bodyBytes);
    if (decompressed) {
      const lines = extractTokensFromPdfStreamText(decompressed);
      if (lines.length > 0) {
        extractedLines.push(...lines);
      }
    }
  }

  const cleaned = extractedLines
    .map((l) => l.trim())
    .filter((l) => l.length > 1)
    .join('\n');

  if (cleaned.trim().length >= 15) {
    return cleaned;
  }

  // Fallback jika PDF merupakan hasil scan gambar (tanpa layer teks)
  return DEFAULT_REDAKSI_SURAT;
}

/**
 * Ekstrak teks dari file Contoh Surat Baku (.docx menggunakan mammoth, atau .pdf)
 */
export async function extractTextFromSuratFile(file: File): Promise<{
  extractedText: string;
  usedFallbackFromScan: boolean;
}> {
  const lowerName = file.name.toLowerCase();
  const buffer = await file.arrayBuffer();

  if (
    lowerName.endsWith('.docx') ||
    file.type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    const result = await mammoth.extractRawText({ arrayBuffer: buffer });
    const text = (result.value || '').trim();
    return {
      extractedText: text || DEFAULT_REDAKSI_SURAT,
      usedFallbackFromScan: !text,
    };
  }

  if (lowerName.endsWith('.pdf') || file.type === 'application/pdf') {
    const pdfText = await extractTextFromPdfBuffer(buffer);
    return {
      extractedText: pdfText,
      usedFallbackFromScan: pdfText === DEFAULT_REDAKSI_SURAT,
    };
  }

  throw new Error('Format file tidak didukung. Unggah file .docx (Word) atau .pdf.');
}

export interface SuratMergeContext {
  nama_warga: string;
  nik: string;
  no_kk: string;
  blok_rumah: string;
  ttl: string;
  agama: string;
  pekerjaan: string;
  keperluan: string;
  tanggal_surat: string;
}

/**
 * Menggabungkan redaksi template surat baku dengan biodata warga
 */
export function mergeTemplateRedaksi(
  redaksiTemplate: string,
  ctx: SuratMergeContext
): string {
  return redaksiTemplate
    .replace(/\{NAMA_WARGA\}/gi, ctx.nama_warga || '-')
    .replace(/\{NIK\}/gi, ctx.nik || '-')
    .replace(/\{NO_KK\}/gi, ctx.no_kk || '-')
    .replace(/\{BLOK_RUMAH\}/gi, ctx.blok_rumah || '-')
    .replace(/\{TTL\}/gi, ctx.ttl || '-')
    .replace(/\{AGAMA\}/gi, ctx.agama || '-')
    .replace(/\{PEKERJAAN\}/gi, ctx.pekerjaan || '-')
    .replace(/\{KEPERLUAN\}/gi, ctx.keperluan || '-')
    .replace(/\{TANGGAL_SURAT\}/gi, ctx.tanggal_surat || '-');
}
