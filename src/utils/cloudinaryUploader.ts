import {
  compressImageForR2,
  isPdfDocumentUrl as isPdfDocumentUrlR2,
  R2_IMAGE_JPEG_QUALITY,
  R2_IMAGE_MAX_WIDTH,
  uploadImageToR2,
  uploadToR2,
} from './r2Uploader';

/**
 * Backward-compatible adapter delegating image compression to Cloudflare R2 uploader.
 */
export async function compressImageForCloudinary(
  file: File,
  maxWidth = R2_IMAGE_MAX_WIDTH,
  quality = R2_IMAGE_JPEG_QUALITY
): Promise<File> {
  return compressImageForR2(file, maxWidth, quality);
}

/**
 * Backward-compatible adapter delegating all file uploads to authenticated Cloudflare R2 storage.
 */
export async function uploadToCloudinary(
  file: File,
  folderName = 'umum'
): Promise<string> {
  return uploadToR2(file, folderName);
}

/**
 * Backward-compatible adapter for CMS image upload delegating to Cloudflare R2.
 */
export async function uploadImageToCloudinary(
  file: File,
  folderName = 'cms'
): Promise<{ secure_url: string; provider: 'r2' }> {
  return uploadImageToR2(file, folderName);
}

/**
 * Checks whether a URL or filename represents a PDF document.
 */
export function isPdfDocumentUrl(
  url?: string | null,
  labelOrFileName?: string | null
): boolean {
  return isPdfDocumentUrlR2(url, labelOrFileName);
}

/**
 * Preserves legacy Cloudinary optimization for already-stored historical URLs,
 * while passing Cloudflare R2 and PDF URLs through unchanged.
 */
export function getOptimizedCloudinaryUrl(imageUrl: string | null | undefined): string {
  if (!imageUrl) return '';
  const trimmed = imageUrl.trim();
  if (!trimmed) return '';
  if (isPdfDocumentUrl(trimmed)) return trimmed;

  if (
    trimmed.includes('res.cloudinary.com') &&
    trimmed.includes('/upload/') &&
    !trimmed.includes('f_auto,q_auto')
  ) {
    return trimmed.replace('/upload/', '/upload/f_auto,q_auto/');
  }

  return trimmed;
}
