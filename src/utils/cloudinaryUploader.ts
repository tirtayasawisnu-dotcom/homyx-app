export const CLOUDINARY_CLOUD_NAME = 'pkzlsjuw';
export const CLOUDINARY_UPLOAD_PRESET = 'guyubyuk_cms';

/**
 * Compresses and resizes an image file in the browser via HTML5 Canvas
 * (max width 1080px, JPEG quality 0.75) before uploading to Cloudinary.
 */
export async function compressImageForCloudinary(
  file: File,
  maxWidth = 1080,
  quality = 0.75
): Promise<File> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Gagal membaca file gambar.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Format gambar tidak didukung.'));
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
 * Centralized Cloudinary Unsigned Upload Helper (`uploadToCloudinary`).
 * - CLOUD_NAME = "pkzlsjuw"
 * - UPLOAD_PRESET = "guyubyuk_cms"
 * - If `file` is an image (`image/*`), automatically compresses & resizes in the browser
 *   (HTML5 Canvas, max width 1080px, quality 0.75) before uploading.
 * - If `file` is a PDF (`application/pdf`), uploads directly without resize.
 * - Sends FormData with `file`, `upload_preset: "guyubyuk_cms"`, and `folder: folderName`.
 * - Returns the Cloudinary `secure_url` string.
 */
export async function uploadToCloudinary(
  file: File,
  folderName = 'guyubyuk/umum'
): Promise<string> {
  const isPdf =
    file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
  const isImage = file.type.startsWith('image/');

  if (!isPdf && !isImage) {
    throw new Error(
      'Format file tidak didukung. Harap unggah gambar (JPG, PNG, WEBP) atau dokumen PDF.'
    );
  }

  let fileToUpload: File = file;
  if (isImage && !isPdf) {
    fileToUpload = await compressImageForCloudinary(file, 1080, 0.75);
  }

  const endpoint = `https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD_NAME}/auto/upload`;
  const formData = new FormData();
  formData.append('file', fileToUpload);
  formData.append('upload_preset', CLOUDINARY_UPLOAD_PRESET);
  if (folderName && folderName.trim()) {
    formData.append('folder', folderName.trim());
  }

  const response = await fetch(endpoint, {
    method: 'POST',
    body: formData,
  });

  if (!response.ok) {
    let errDetail = '';
    try {
      const errJson = (await response.json()) as { error?: { message?: string } };
      errDetail = errJson?.error?.message || '';
    } catch {
      // ignore parse error
    }
    throw new Error(
      errDetail
        ? `Gagal mengunggah ke Cloudinary: ${errDetail}`
        : `Gagal mengunggah file ke Cloudinary (HTTP ${response.status}).`
    );
  }

  const data = (await response.json()) as { secure_url?: string; url?: string };
  const secureUrl = data.secure_url || data.url;
  if (!secureUrl) {
    throw new Error('Respons Cloudinary tidak menyertakan secure_url.');
  }

  return secureUrl;
}

/**
 * Helper for CMS image upload using the centralized `uploadToCloudinary` function.
 */
export async function uploadImageToCloudinary(
  file: File,
  folderName = 'guyubyuk/cms'
): Promise<{ secure_url: string; provider: 'cloudinary' }> {
  const secureUrl = await uploadToCloudinary(file, folderName);
  return {
    secure_url: secureUrl,
    provider: 'cloudinary',
  };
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

/**
 * Adds Cloudinary automatic format and quality optimization (`f_auto,q_auto`) to a Cloudinary image URL.
 * Preserves PDF URLs and non-Cloudinary URLs unchanged.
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
