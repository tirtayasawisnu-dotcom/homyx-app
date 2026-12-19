import mammoth from 'mammoth';
import type { CustomSuratVariable } from '../types/guyub';

export interface SuratVariableInfo {
  token: string;
  label: string;
  example: string;
  isCustom?: boolean;
}

export const SURAT_TEMPLATE_VARIABLES: SuratVariableInfo[] = [
  { token: '{NAMA_WARGA}', label: 'Nama Warga', example: 'Budi Santoso' },
  { token: '{NIK}', label: 'NIK (16 Digit)', example: '3276010101850001' },
  { token: '{NO_KK}', label: 'No. KK (16 Digit)', example: '3276010101010001' },
  { token: '{BLOK_RUMAH}', label: 'Blok / No. Rumah', example: 'B1/04' },
  { token: '{TTL}', label: 'Tempat, Tgl Lahir', example: 'Jakarta, 17 Agustus 1985' },
  { token: '{JENIS_KELAMIN}', label: 'Jenis Kelamin', example: 'Laki-laki' },
  { token: '{STATUS_PERKAWINAN}', label: 'Status Perkawinan', example: 'Kawin' },
  { token: '{KEWARGANEGARAAN}', label: 'Kewarganegaraan', example: 'WNI' },
  { token: '{AGAMA}', label: 'Agama', example: 'Islam' },
  { token: '{PEKERJAAN}', label: 'Pekerjaan', example: 'Karyawan Swasta' },
  { token: '{KEPERLUAN}', label: 'Keperluan Surat', example: 'Pengurusan KTP / KK di Kelurahan' },
  { token: '{TANGGAL_SURAT}', label: 'Tanggal Surat', example: '28 November 2026' },
];

export function toCustomSuratKey(label: string): string {
  return String(label || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
}

export function toCustomSuratToken(label: string): string {
  const key = toCustomSuratKey(label);
  return key ? `{${key}}` : '';
}

export function getOrderedStandardSuratVariables(
  customOrder?: string[] | null
): SuratVariableInfo[] {
  if (!Array.isArray(customOrder) || customOrder.length === 0) {
    return [...SURAT_TEMPLATE_VARIABLES];
  }
  const byToken = new Map<string, SuratVariableInfo>(
    SURAT_TEMPLATE_VARIABLES.map((v) => [v.token.toUpperCase(), v])
  );
  const ordered: SuratVariableInfo[] = [];
  const seen = new Set<string>();

  for (const raw of customOrder) {
    const token = String(raw || '').trim().toUpperCase();
    if (!token || seen.has(token)) continue;
    const found = byToken.get(token);
    if (found) {
      ordered.push(found);
      seen.add(token);
    }
  }
  for (const sv of SURAT_TEMPLATE_VARIABLES) {
    const token = sv.token.toUpperCase();
    if (!seen.has(token)) {
      ordered.push(sv);
      seen.add(token);
    }
  }
  return ordered;
}

export function buildAllSuratVariables(
  customVars?: CustomSuratVariable[] | null,
  disabledStandardTokens?: string[] | null,
  customStandardOrder?: string[] | null
): SuratVariableInfo[] {
  const disabledSet = new Set(
    Array.isArray(disabledStandardTokens)
      ? disabledStandardTokens.map((t) => String(t || '').trim().toUpperCase())
      : []
  );
  const orderedStandard = getOrderedStandardSuratVariables(customStandardOrder);
  const result: SuratVariableInfo[] = orderedStandard.filter(
    (v) => !disabledSet.has(v.token.toUpperCase())
  );
  const seen = new Set(SURAT_TEMPLATE_VARIABLES.map((v) => v.token.toUpperCase()));

  if (Array.isArray(customVars)) {
    for (const cv of customVars) {
      if (!cv || !cv.token || !cv.label) continue;
      const cleanToken = cv.token.startsWith('{') && cv.token.endsWith('}')
        ? cv.token.toUpperCase()
        : `{${toCustomSuratKey(cv.token || cv.label)}}`;
      if (!cleanToken || cleanToken === '{}' || seen.has(cleanToken)) continue;
      seen.add(cleanToken);
      result.push({
        token: cleanToken,
        label: cv.label.trim(),
        example: cv.label.trim(),
        isCustom: true,
      });
    }
  }
  return result;
}

export const DEFAULT_REDAKSI_SURAT = `Yang bertanda tangan di bawah ini Pengurus Lingkungan menerangkan dengan sebenarnya bahwa:

Nama Lengkap       : {NAMA_WARGA}
NIK                : {NIK}
Nomor KK           : {NO_KK}
Tempat, Tgl Lahir  : {TTL}
Jenis Kelamin      : {JENIS_KELAMIN}
Status Perkawinan  : {STATUS_PERKAWINAN}
Kewarganegaraan    : {KEWARGANEGARAAN}
Agama              : {AGAMA}
Pekerjaan          : {PEKERJAAN}
Alamat / Blok      : Blok / No. {BLOK_RUMAH}

Nama tersebut di atas adalah benar warga yang berdomisili di lingkungan kami. Surat pengantar / keterangan ini diberikan untuk keperluan:
"{KEPERLUAN}"

Demikian surat ini dibuat pada tanggal {TANGGAL_SURAT} dengan sebenarnya agar dapat dipergunakan sebagaimana mestinya.`;

const STANDARD_REDAKSI_LINES: Record<string, string> = {
  '{NAMA_WARGA}': 'Nama Lengkap       : {NAMA_WARGA}',
  '{NIK}': 'NIK                : {NIK}',
  '{NO_KK}': 'Nomor KK           : {NO_KK}',
  '{TTL}': 'Tempat, Tgl Lahir  : {TTL}',
  '{JENIS_KELAMIN}': 'Jenis Kelamin      : {JENIS_KELAMIN}',
  '{STATUS_PERKAWINAN}': 'Status Perkawinan  : {STATUS_PERKAWINAN}',
  '{KEWARGANEGARAAN}': 'Kewarganegaraan    : {KEWARGANEGARAAN}',
  '{AGAMA}': 'Agama              : {AGAMA}',
  '{PEKERJAAN}': 'Pekerjaan          : {PEKERJAAN}',
  '{BLOK_RUMAH}': 'Alamat / Blok      : Blok / No. {BLOK_RUMAH}',
};

export function buildDefaultRedaksiSurat(
  disabledStandardTokens?: string[] | null,
  customStandardOrder?: string[] | null
): string {
  const disabledSet = new Set(
    Array.isArray(disabledStandardTokens)
      ? disabledStandardTokens.map((t) => String(t || '').trim().toUpperCase())
      : []
  );
  const hasCustomOrder = Array.isArray(customStandardOrder) && customStandardOrder.length > 0;
  if (disabledSet.size === 0 && !hasCustomOrder) return DEFAULT_REDAKSI_SURAT;

  const isOn = (token: string) => !disabledSet.has(token);
  const orderedStandard = getOrderedStandardSuratVariables(customStandardOrder);
  const bioLines: string[] = [];
  for (const sv of orderedStandard) {
    const token = sv.token.toUpperCase();
    if (!isOn(token)) continue;
    const line = STANDARD_REDAKSI_LINES[token];
    if (line) bioLines.push(line);
  }

  const keperluanBlock = isOn('{KEPERLUAN}')
    ? 'Nama tersebut di atas adalah benar warga yang berdomisili di lingkungan kami. Surat pengantar / keterangan ini diberikan untuk keperluan:\n"{KEPERLUAN}"'
    : 'Nama tersebut di atas adalah benar warga yang berdomisili di lingkungan kami.';

  const penutupLine = isOn('{TANGGAL_SURAT}')
    ? 'Demikian surat ini dibuat pada tanggal {TANGGAL_SURAT} dengan sebenarnya agar dapat dipergunakan sebagaimana mestinya.'
    : 'Demikian surat ini dibuat dengan sebenarnya agar dapat dipergunakan sebagaimana mestinya.';

  const sections = [
    'Yang bertanda tangan di bawah ini Pengurus Lingkungan menerangkan dengan sebenarnya bahwa:',
    bioLines.length > 0 ? bioLines.join('\n') : null,
    keperluanBlock,
    penutupLine,
  ].filter(Boolean);

  return sections.join('\n\n');
}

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

function isValidZlibHeader(bytes: Uint8Array): boolean {
  if (bytes.length < 2) return false;
  const cmf = bytes[0];
  const flg = bytes[1];
  const compressionMethod = cmf & 0x0f;
  const cinfo = cmf >> 4;
  return compressionMethod === 8 && cinfo <= 7 && ((cmf << 8) | flg) % 31 === 0;
}

/**
 * Attempt to decompress a zlib/deflate Uint8Array in the browser using DecompressionStream
 * while safely swallowing any writable stream rejections so no unhandled rejections occur.
 */
async function tryDecompressPdfStream(
  bytes: Uint8Array<ArrayBuffer>,
  isExplicitFlate: boolean
): Promise<string | null> {
  if (typeof DecompressionStream === 'undefined' || bytes.length < 2) return null;

  const hasZlibHeader = isValidZlibHeader(bytes);
  if (!isExplicitFlate && !hasZlibHeader) return null;

  const formats: ReadonlyArray<'deflate' | 'deflate-raw'> = hasZlibHeader
    ? ['deflate', 'deflate-raw']
    : ['deflate-raw'];

  for (const format of formats) {
    const ds = new DecompressionStream(format);
    const writer = ds.writable.getWriter();
    const writePromise = writer.write(bytes).catch(() => undefined);
    const closePromise = writer.close().catch(() => undefined);
    writer.closed.catch(() => undefined);

    try {
      const response = new Response(ds.readable);
      const decompressedBuffer = await response.arrayBuffer();
      await Promise.allSettled([writePromise, closePromise]);
      return new TextDecoder('latin1').decode(decompressedBuffer);
    } catch {
      await Promise.allSettled([writePromise, closePromise]);
      await ds.readable.cancel().catch(() => undefined);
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

  // 2. Cari stream...endstream dan coba dekompresi hanya pada stream FlateDecode non-gambar
  const streamRegex = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let match: RegExpExecArray | null;
  while ((match = streamRegex.exec(rawLatin1)) !== null) {
    const dictLookback = rawLatin1.slice(Math.max(0, match.index - 500), match.index);
    const isImageOrMedia =
      /\/Subtype\s*\/Image\b/i.test(dictLookback) ||
      /\/(DCTDecode|JPXDecode|JBIG2Decode|CCITTFaxDecode)\b/i.test(dictLookback);
    if (isImageOrMedia) continue;

    const hasExplicitFlate = /\/FlateDecode\b/i.test(dictLookback);
    const hasNonFlateFilter =
      !hasExplicitFlate &&
      /\/(LZWDecode|RunLengthDecode|ASCIIHexDecode|ASCII85Decode)\b/i.test(dictLookback);
    if (hasNonFlateFilter) continue;

    const bodyStr = match[1];
    if (!bodyStr || bodyStr.length < 2) continue;

    const bodyBytes = new Uint8Array(bodyStr.length);
    for (let i = 0; i < bodyStr.length; i++) {
      bodyBytes[i] = bodyStr.charCodeAt(i) & 0xff;
    }

    const decompressed = await tryDecompressPdfStream(bodyBytes, hasExplicitFlate);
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
  jenis_kelamin?: string;
  status_perkawinan?: string;
  kewarganegaraan?: string;
  agama: string;
  pekerjaan: string;
  keperluan: string;
  tanggal_surat: string;
  custom_values?: Record<string, string>;
  custom_definitions?: CustomSuratVariable[];
}

function escapeRegex(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Menggabungkan redaksi template surat baku dengan biodata warga & variabel custom perumahan
 */
export function mergeTemplateRedaksi(
  redaksiTemplate: string,
  ctx: SuratMergeContext
): string {
  let merged = redaksiTemplate
    .replace(/\{NAMA_WARGA\}/gi, ctx.nama_warga || '-')
    .replace(/\{NIK\}/gi, ctx.nik || '-')
    .replace(/\{NO_KK\}/gi, ctx.no_kk || '-')
    .replace(/\{BLOK_RUMAH\}/gi, ctx.blok_rumah || '-')
    .replace(/\{TTL\}/gi, ctx.ttl || '-')
    .replace(/\{JENIS_KELAMIN\}/gi, ctx.jenis_kelamin || '-')
    .replace(/\{STATUS_PERKAWINAN\}/gi, ctx.status_perkawinan || '-')
    .replace(/\{KEWARGANEGARAAN\}/gi, ctx.kewarganegaraan || 'WNI')
    .replace(/\{AGAMA\}/gi, ctx.agama || '-')
    .replace(/\{PEKERJAAN\}/gi, ctx.pekerjaan || '-')
    .replace(/\{KEPERLUAN\}/gi, ctx.keperluan || '-')
    .replace(/\{TANGGAL_SURAT\}/gi, ctx.tanggal_surat || '-');

  // Normalized map of custom values keyed by uppercase braced token e.g. {TINGGAL_SEJAK}
  const normalizedValueMap = new Map<string, string>();
  if (ctx.custom_values) {
    for (const [rawKey, rawVal] of Object.entries(ctx.custom_values)) {
      const cleanKey = toCustomSuratKey(rawKey);
      if (!cleanKey) continue;
      normalizedValueMap.set(`{${cleanKey}}`, String(rawVal || '').trim());
    }
  }

  // Ensure defined custom variables for this perumahan are also replaced even if left blank ('-')
  if (Array.isArray(ctx.custom_definitions)) {
    for (const def of ctx.custom_definitions) {
      const cleanKey = toCustomSuratKey(def.token || def.label);
      if (!cleanKey) continue;
      const token = `{${cleanKey}}`;
      if (!normalizedValueMap.has(token)) {
        normalizedValueMap.set(token, '');
      }
    }
  }

  for (const [token, val] of normalizedValueMap.entries()) {
    const pattern = new RegExp(escapeRegex(token), 'gi');
    merged = merged.replace(pattern, val || '-');
  }

  return merged;
}
