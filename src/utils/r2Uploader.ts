import { auth } from '../firebase';
import { sanitizeSafeHttpUrl } from './urlSafety';

export const ALLOWED_R2_IMAGE_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
]);

export const ALLOWED_R2_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
]);

export const MAX_R2_PDF_BYTES = 5 * 1024 * 1024; // 5 MB
export const MAX_R2_IMAGE_BYTES = 15 * 1024 * 1024; // 15 MB before compression
export const R2_IMAGE_MAX_WIDTH = 1080;
export const R2_IMAGE_JPEG_QUALITY = 0.78;

const SIGNED_URL_CACHE_TTL_MS = 12 * 60 * 1000; // 12 minutes (signed URLs valid 15 min)
const signedUrlCache = new Map<string, { signedUrl: string; expiresAt: number }>();

function getR2ApiBaseUrl(): string {
  const raw = (import.meta.env.VITE_WARGA_R2_API_URL || '').trim();
  const normalized = raw.replace(/\/+$/, '');
  const safeBase = sanitizeSafeHttpUrl(normalized);
  if (!safeBase) {
    throw new Error(
      'Konfigurasi server penyimpanan (VITE_WARGA_R2_API_URL) belum tersedia atau tidak valid.'
    );
  }
  return safeBase.replace(/\/+$/, '');
}

async function getFirebaseBearerToken(): Promise<string> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error(
      'Sesi login belum aktif. Silakan masuk kembali untuk mengakses penyimpanan berkas.'
    );
  }
  return user.getIdToken();
}

/**
 * Normalizes folder names for Cloudflare R2 by removing legacy `guyubyuk/` prefixes
 * and preventing unsafe path segments.
 */
export function normalizeR2Folder(folderName?: string): string {
  const cleaned = String(folderName || '')
    .trim()
    .replace(/^\/+|\/+$/g, '')
    .replace(/^guyubyuk\/?/i, '')
    .replace(/^\/+|\/+$/g, '');

  const safeSegments = cleaned
    .split('/')
    .map((seg) => seg.trim().replace(/[^a-zA-Z0-9_-]/g, ''))
    .filter((seg) => seg.length > 0 && seg !== '.' && seg !== '..');

  return safeSegments.length > 0 ? safeSegments.join('/') : 'umum';
}

/**
 * Compresses and resizes an image file in the browser via HTML5 Canvas
 * (max width 1080px, JPEG quality 0.78) before uploading to Cloudflare R2.
 */
export async function compressImageForR2(
  file: File,
  maxWidth = R2_IMAGE_MAX_WIDTH,
  quality = R2_IMAGE_JPEG_QUALITY
): Promise<File> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Gagal membaca file gambar.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Format gambar tidak valid atau rusak.'));
      img.onload = () => {
        const ratio = img.width > maxWidth ? maxWidth / img.width : 1;
        const width = Math.max(1, Math.round(img.width * ratio));
        const height = Math.max(1, Math.round(img.height * ratio));

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Browser tidak mendukung HTML5 Canvas.'));
          return;
        }

        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);

        canvas.toBlob(
          (blob) => {
            if (!blob) {
              reject(new Error('Gagal memproses kompresi gambar di browser.'));
              return;
            }
            const cleanName = file.name.replace(/\.[^.]+$/, '') || 'upload';
            const compressedFile = new File([blob], `${cleanName}.jpg`, {
              type: 'image/jpeg',
            });
            resolve(compressedFile);
          },
          'image/jpeg',
          quality
        );
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

/**
 * Uploads an image or PDF directly to Cloudflare R2 via the authenticated Worker API.
 * Enforces strict MIME validation (`image/jpeg`, `image/png`, `image/webp`, `application/pdf`),
 * size limits (PDF max 5 MB; images max 15 MB pre-compression), and Canvas compression
 * (maxWidth 1080px, JPEG 0.78).
 */
export async function uploadToR2(file: File, folderName = 'umum'): Promise<string> {
  const mime = (file.type || '').toLowerCase();
  const isPdf = mime === 'application/pdf';
  const isAllowedImage = ALLOWED_R2_IMAGE_MIMES.has(mime);

  if (!ALLOWED_R2_MIMES.has(mime)) {
    throw new Error(
      'Format file tidak didukung. Hanya gambar JPEG, PNG, WEBP, atau dokumen PDF yang diizinkan.'
    );
  }

  if (isPdf && file.size > MAX_R2_PDF_BYTES) {
    throw new Error('Ukuran dokumen PDF maksimal 5 MB.');
  }

  if (isAllowedImage && file.size > MAX_R2_IMAGE_BYTES) {
    throw new Error('Ukuran file gambar maksimal 15 MB sebelum kompresi.');
  }

  let fileToUpload: File = file;
  if (isAllowedImage) {
    fileToUpload = await compressImageForR2(
      file,
      R2_IMAGE_MAX_WIDTH,
      R2_IMAGE_JPEG_QUALITY
    );
  }

  const apiBase = getR2ApiBaseUrl();
  const idToken = await getFirebaseBearerToken();
  const normalizedFolder = normalizeR2Folder(folderName);

  const formData = new FormData();
  formData.append('file', fileToUpload);
  formData.append('folder', normalizedFolder);

  const response = await fetch(`${apiBase}/upload`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${idToken}`,
    },
    body: formData,
  });

  if (!response.ok) {
    let errDetail = '';
    try {
      const errJson = (await response.json()) as {
        error?: string | { message?: string };
        message?: string;
      };
      if (typeof errJson.error === 'string') {
        errDetail = errJson.error;
      } else if (errJson.error?.message) {
        errDetail = errJson.error.message;
      } else if (errJson.message) {
        errDetail = errJson.message;
      }
    } catch {
      // ignore non-JSON error body
    }
    throw new Error(
      errDetail
        ? `Gagal mengunggah berkas ke penyimpanan: ${errDetail}`
        : `Gagal mengunggah berkas ke penyimpanan (HTTP ${response.status}).`
    );
  }

  const data = (await response.json()) as {
    url?: string;
    secure_url?: string;
    fileUrl?: string;
  };
  const rawUrl = data.url || data.secure_url || data.fileUrl;
  const safeUrl = sanitizeSafeHttpUrl(rawUrl);
  if (!safeUrl) {
    throw new Error('Respons server penyimpanan tidak menyertakan tautan berkas yang valid.');
  }

  return safeUrl;
}

/**
 * Helper for CMS/platform image upload returning provider metadata.
 */
export async function uploadImageToR2(
  file: File,
  folderName = 'cms'
): Promise<{ secure_url: string; provider: 'r2' }> {
  const secureUrl = await uploadToR2(file, folderName);
  return {
    secure_url: secureUrl,
    provider: 'r2',
  };
}

/**
 * Checks whether a URL points to a private surat document stored on Cloudflare R2 (`/files/surat/`).
 */
export function isR2PrivateSuratUrl(fileUrl?: string | null): boolean {
  const safe = sanitizeSafeHttpUrl(fileUrl);
  if (!safe) return false;
  try {
    const parsed = new URL(safe);
    return parsed.pathname.toLowerCase().includes('/files/surat/');
  } catch {
    return false;
  }
}

/**
 * Exchanges a private Cloudflare R2 surat URL (`/files/surat/...`) for a temporary
 * signed URL (valid ~15 minutes) via `POST ${VITE_WARGA_R2_API_URL}/sign-url` with Bearer token.
 * Non-private URLs (e.g. legacy uploads or public assets) are returned directly after protocol validation.
 */
export async function getSignedR2Url(fileUrl: string): Promise<string> {
  const safeUrl = sanitizeSafeHttpUrl(fileUrl);
  if (!safeUrl) {
    throw new Error('Tautan berkas tidak valid.');
  }

  if (!isR2PrivateSuratUrl(safeUrl)) {
    return safeUrl;
  }

  const cached = signedUrlCache.get(safeUrl);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.signedUrl;
  }

  const apiBase = getR2ApiBaseUrl();
  const idToken = await getFirebaseBearerToken();

  const response = await fetch(`${apiBase}/sign-url`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({ url: safeUrl }),
  });

  if (!response.ok) {
    let errDetail = '';
    try {
      const errJson = (await response.json()) as {
        error?: string | { message?: string };
        message?: string;
      };
      if (typeof errJson.error === 'string') {
        errDetail = errJson.error;
      } else if (errJson.error?.message) {
        errDetail = errJson.error.message;
      } else if (errJson.message) {
        errDetail = errJson.message;
      }
    } catch {
      // ignore non-JSON body
    }
    throw new Error(
      errDetail
        ? `Gagal membuka dokumen privat: ${errDetail}`
        : `Gagal membuat tautan akses sementara dokumen (HTTP ${response.status}).`
    );
  }

  const data = (await response.json()) as {
    signedUrl?: string;
    signed_url?: string;
    url?: string;
  };
  const signedRaw = data.signedUrl || data.signed_url || data.url;
  const safeSigned = sanitizeSafeHttpUrl(signedRaw);
  if (!safeSigned) {
    throw new Error('Tautan sementara dokumen tidak valid.');
  }

  signedUrlCache.set(safeUrl, {
    signedUrl: safeSigned,
    expiresAt: Date.now() + SIGNED_URL_CACHE_TTL_MS,
  });

  return safeSigned;
}

/**
 * Checks whether a URL or filename represents a PDF document.
 */
export function isPdfDocumentUrl(
  url?: string | null,
  labelOrFileName?: string | null
): boolean {
  if (url) {
    const cleanUrl = url.toLowerCase().split('?')[0];
    if (cleanUrl.endsWith('.pdf') || url.toLowerCase().includes('.pdf')) {
      return true;
    }
  }
  if (labelOrFileName && labelOrFileName.toLowerCase().endsWith('.pdf')) {
    return true;
  }
  return false;
}
