import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  Building2,
  CheckCircle2,
  Edit3,
  Eye,
  FileText,
  Globe,
  ImagePlus,
  Loader2,
  Pin,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { db } from '../firebase';
import { handleFirestoreError, OperationType } from '../lib/firestoreErrors';
import { recordAdminActivity, type AdminAuditActor } from '../services/auditService';
import type { CmsCategory, CmsContent, Perumahan, UserRole } from '../types/guyub';
import {
  CLOUDINARY_CLOUD_NAME,
  CLOUDINARY_UPLOAD_PRESET,
  getOptimizedCloudinaryUrl,
  uploadImageToCloudinary,
} from '../utils/cloudinaryUploader';
import { formatDateTimeId } from '../utils/imageCompressor';

interface TabKelolaCmsProps {
  userUid: string;
  userEmail?: string;
  authorName: string;
  role: UserRole;
  perumahanId?: string;
  namaPerumahan?: string;
  perumahanList?: Perumahan[];
}

const CMS_CATEGORIES: CmsCategory[] = [
  'Pengumuman Lingkungan',
  'Agenda Kegiatan',
  'Tata Tertib',
  'Banner Info Utama',
];

export function TabKelolaCms({
  userUid,
  userEmail,
  authorName,
  role,
  perumahanId = '',
  namaPerumahan = '',
  perumahanList = [],
}: TabKelolaCmsProps) {
  const isSuperAdmin = role === 'super_admin';
  const isPengurus =
    role === 'ketua_rt' || role === 'sekretaris' || role === 'bendahara' || role === 'pengurus';
  const isAllowed = isSuperAdmin || isPengurus;

  const auditActor: AdminAuditActor | undefined = isAllowed
    ? {
        uid: userUid,
        nama: authorName || userEmail || (isSuperAdmin ? 'Super Admin' : 'Pengurus'),
        email: userEmail,
        role,
      }
    : undefined;

  const [contents, setContents] = useState<CmsContent[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterCategory, setFilterCategory] = useState<'Semua' | CmsCategory>('Semua');
  const [filterStatus, setFilterStatus] = useState<'Semua' | 'published' | 'draft'>('Semua');
  const [filterPerumahan, setFilterPerumahan] = useState<string>('Semua');

  // Form states
  const [editingItem, setEditingItem] = useState<CmsContent | null>(null);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<CmsCategory>('Pengumuman Lingkungan');
  const [content, setContent] = useState('');
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [status, setStatus] = useState<'draft' | 'published'>('published');
  const [isPinned, setIsPinned] = useState(false);
  const [targetPerumahanId, setTargetPerumahanId] = useState<string>(
    isSuperAdmin ? 'ALL' : perumahanId
  );

  // Upload & Submission states
  const [isUploadingImage, setIsUploadingImage] = useState(false);
  const [uploadStatusMsg, setUploadStatusMsg] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<CmsContent | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Ensure targetPerumahanId stays synchronized for Pengurus
  useEffect(() => {
    if (!isSuperAdmin && perumahanId) {
      setTargetPerumahanId(perumahanId);
    }
  }, [isSuperAdmin, perumahanId]);

  useEffect(() => {
    if (!isAllowed) return;
    if (!isSuperAdmin && !perumahanId) return;

    const q = isSuperAdmin
      ? query(collection(db, 'cms_contents'), limit(150))
      : query(
          collection(db, 'cms_contents'),
          where('perumahan_id', '==', perumahanId),
          limit(100)
        );

    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => ({
            id: d.id,
            ...(d.data() as Omit<CmsContent, 'id'>),
          }))
          // Extra client-side safety guard: Pengurus only sees items matching their perumahan_id (not 'ALL')
          .filter((item) => isSuperAdmin || item.perumahan_id === perumahanId);
        setContents(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'cms_contents')
    );
    return () => unsub();
  }, [isAllowed, isSuperAdmin, perumahanId]);

  const perumahanNameMap = useMemo(() => {
    const map: Record<string, string> = {
      ALL: 'Semua Perumahan (Global)',
    };
    if (perumahanId && namaPerumahan) {
      map[perumahanId] = namaPerumahan;
    }
    for (const p of perumahanList) {
      map[p.id] = p.nama_perumahan;
    }
    return map;
  }, [perumahanId, namaPerumahan, perumahanList]);

  const sortedAndFilteredContents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return [...contents]
      .filter((item) => {
        if (filterCategory !== 'Semua' && item.category !== filterCategory) return false;
        if (filterStatus !== 'Semua' && item.status !== filterStatus) return false;
        if (isSuperAdmin && filterPerumahan !== 'Semua' && item.perumahan_id !== filterPerumahan) {
          return false;
        }
        if (!q) return true;
        return (
          item.title.toLowerCase().includes(q) ||
          item.content.toLowerCase().includes(q) ||
          item.category.toLowerCase().includes(q) ||
          (item.authorName || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        if (Boolean(a.isPinned) !== Boolean(b.isPinned)) {
          return a.isPinned ? -1 : 1;
        }
        const ta = a.createdAt?.toMillis() ?? 0;
        const tb = b.createdAt?.toMillis() ?? 0;
        return tb - ta;
      });
  }, [contents, searchQuery, filterCategory, filterStatus, isSuperAdmin, filterPerumahan]);

  const resetForm = () => {
    setEditingItem(null);
    setTitle('');
    setCategory('Pengumuman Lingkungan');
    setContent('');
    setImageUrl(null);
    setStatus('published');
    setIsPinned(false);
    setTargetPerumahanId(isSuperAdmin ? 'ALL' : perumahanId);
    setUploadStatusMsg(null);
    setErrorMsg(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const canModifyItem = (item: CmsContent): boolean => {
    if (isSuperAdmin) return true;
    // Pengurus cannot edit or delete global content ('ALL') or content from other perumahan
    return item.perumahan_id !== 'ALL' && item.perumahan_id === perumahanId;
  };

  const handleStartEdit = (item: CmsContent) => {
    if (!canModifyItem(item)) {
      setErrorMsg('Anda tidak memiliki hak akses untuk mengedit konten global milik Super Admin.');
      return;
    }
    setEditingItem(item);
    setTitle(item.title);
    setCategory(item.category);
    setContent(item.content);
    setImageUrl(item.imageUrl || null);
    setStatus(item.status);
    setIsPinned(Boolean(item.isPinned));
    setTargetPerumahanId(isSuperAdmin ? item.perumahan_id || 'ALL' : perumahanId);
    setFeedback(null);
    setErrorMsg(null);
    setUploadStatusMsg(null);
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const allowedTypes = ['image/jpeg', 'image/png', 'image/webp'];
    if (!allowedTypes.includes(file.type)) {
      setErrorMsg('Format gambar harus JPEG, PNG, atau WEBP.');
      return;
    }

    setIsUploadingImage(true);
    setErrorMsg(null);
    setUploadStatusMsg(
      `Mengunggah gambar ke Cloudinary (${CLOUDINARY_CLOUD_NAME} / preset: ${CLOUDINARY_UPLOAD_PRESET})...`
    );

    try {
      const result = await uploadImageToCloudinary(file);
      setImageUrl(result.secure_url);
      setUploadStatusMsg(
        result.provider === 'cloudinary'
          ? 'Gambar berhasil diunggah ke Cloudinary (secure_url tersimpan).'
          : 'Gambar berhasil dioptimasi & siap disimpan.'
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengunggah gambar.');
      setUploadStatusMsg(null);
    } finally {
      setIsUploadingImage(false);
    }
  };

  const handleRemoveImage = () => {
    setImageUrl(null);
    setUploadStatusMsg(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!isAllowed) return;

    const cleanTitle = title.trim();
    const cleanContent = content.trim();
    if (!cleanTitle || !cleanContent) {
      setErrorMsg('Judul Konten dan Isi Konten wajib diisi.');
      return;
    }

    const effectivePerumahanId = isSuperAdmin
      ? (targetPerumahanId || 'ALL').trim()
      : perumahanId.trim();

    if (!effectivePerumahanId || (!isSuperAdmin && effectivePerumahanId === 'ALL')) {
      setErrorMsg('ID Perumahan tidak valid untuk akun Pengurus.');
      return;
    }

    setIsSubmitting(true);
    setErrorMsg(null);
    setFeedback(null);

    try {
      const safeAuthorName = (
        authorName ||
        userEmail ||
        (isSuperAdmin ? 'Super Admin' : 'Pengurus')
      )
        .trim()
        .slice(0, 120);
      const safeAuthorEmail = (userEmail || '').trim().slice(0, 254);
      const safeAuthorRole: 'admin' | 'superadmin' = isSuperAdmin ? 'superadmin' : 'admin';

      // Strictly adhere to allowed schema fields:
      // Required: title, category, content, status, perumahan_id
      // Optional: imageUrl, isPinned, authorName, authorEmail, authorRole, createdAt, updatedAt
      if (editingItem) {
        if (!canModifyItem(editingItem)) {
          throw new Error('Pengurus tidak dapat mengedit konten global milik Super Admin.');
        }

        const updatePayload: Record<string, unknown> = {
          title: cleanTitle.slice(0, 200),
          category,
          content: cleanContent.slice(0, 5000),
          status,
          perumahan_id: isSuperAdmin ? effectivePerumahanId : editingItem.perumahan_id,
          imageUrl: imageUrl ? imageUrl.slice(0, 600000) : null,
          isPinned,
          authorName: safeAuthorName,
          authorRole: safeAuthorRole,
          updatedAt: serverTimestamp(),
        };
        if (safeAuthorEmail) {
          updatePayload.authorEmail = safeAuthorEmail;
        }

        await updateDoc(doc(db, 'cms_contents', editingItem.id), updatePayload);

        const auditTenantId =
          effectivePerumahanId === 'ALL' ? 'global_admin' : effectivePerumahanId;
        await recordAdminActivity(auditTenantId, auditActor, {
          kategori: 'Kelola Konten (CMS)',
          jenis_aktivitas: 'Edit Konten CMS',
          detail: `Memperbarui konten "${cleanTitle}" [${category}] untuk target ${perumahanNameMap[effectivePerumahanId] || effectivePerumahanId} (Status: ${status})`,
          target_info: `${editingItem.id} · ${cleanTitle}`,
        });

        setFeedback(`Konten "${cleanTitle}" berhasil diperbarui.`);
      } else {
        const createPayload: Record<string, unknown> = {
          title: cleanTitle.slice(0, 200),
          category,
          content: cleanContent.slice(0, 5000),
          status,
          perumahan_id: effectivePerumahanId,
          imageUrl: imageUrl ? imageUrl.slice(0, 600000) : null,
          isPinned,
          authorName: safeAuthorName,
          authorRole: safeAuthorRole,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        if (safeAuthorEmail) {
          createPayload.authorEmail = safeAuthorEmail;
        }

        const docRef = await addDoc(collection(db, 'cms_contents'), createPayload);

        const auditTenantId =
          effectivePerumahanId === 'ALL' ? 'global_admin' : effectivePerumahanId;
        await recordAdminActivity(auditTenantId, auditActor, {
          kategori: 'Kelola Konten (CMS)',
          jenis_aktivitas: 'Tambah Konten CMS',
          detail: `Membuat konten baru "${cleanTitle}" [${category}] untuk target ${perumahanNameMap[effectivePerumahanId] || effectivePerumahanId} (Status: ${status})`,
          target_info: `${docRef.id} · ${cleanTitle}`,
        });

        setFeedback(`Konten "${cleanTitle}" berhasil disimpan ke cms_contents.`);
      }

      resetForm();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan konten CMS.');
      handleFirestoreError(
        err,
        editingItem ? OperationType.UPDATE : OperationType.CREATE,
        editingItem ? `cms_contents/${editingItem.id}` : 'cms_contents'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || !isAllowed) return;
    if (!canModifyItem(deleteTarget)) {
      setErrorMsg('Pengurus tidak dapat menghapus konten global milik Super Admin.');
      setDeleteTarget(null);
      return;
    }

    const target = deleteTarget;
    setIsSubmitting(true);
    setErrorMsg(null);
    try {
      await deleteDoc(doc(db, 'cms_contents', target.id));
      const auditTenantId =
        target.perumahan_id === 'ALL' ? 'global_admin' : target.perumahan_id;
      await recordAdminActivity(auditTenantId, auditActor, {
        kategori: 'Kelola Konten (CMS)',
        jenis_aktivitas: 'Hapus Konten CMS',
        detail: `Menghapus konten "${target.title}" [${target.category}] (Target: ${perumahanNameMap[target.perumahan_id] || target.perumahan_id})`,
        target_info: `${target.id} · ${target.title}`,
      });
      setFeedback(`Konten "${target.title}" berhasil dihapus.`);
      if (editingItem?.id === target.id) {
        resetForm();
      }
      setDeleteTarget(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menghapus konten CMS.');
      handleFirestoreError(err, OperationType.DELETE, `cms_contents/${target.id}`);
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!isAllowed) {
    return (
      <div className="bg-white dark:bg-slate-900 border border-red-200 dark:border-red-800 rounded-xl p-8 text-center">
        <p className="text-sm font-semibold text-red-700 dark:text-red-300">
          Akses Ditolak: Halaman ini hanya dapat diakses oleh Super Admin / Pengurus.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <FileText className="w-5 h-5 text-emerald-700 dark:text-emerald-400" />
            <span>{isSuperAdmin ? 'Konten Global (CMS)' : 'Info & Pengumuman'}</span>
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            {isSuperAdmin
              ? 'Kelola pengumuman global (Semua Perumahan) maupun konten spesifik per perumahan secara real-time.'
              : `Kelola pengumuman lingkungan, agenda kegiatan, dan tata tertib khusus warga ${namaPerumahan || perumahanId}.`}
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs">
          <span className="px-2.5 py-1 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-200 border border-emerald-200 dark:border-emerald-800 rounded-md font-semibold">
            Published: {contents.filter((c) => c.status === 'published').length}
          </span>
          <span className="px-2.5 py-1 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 rounded-md font-semibold">
            Draft: {contents.filter((c) => c.status === 'draft').length}
          </span>
        </div>
      </div>

      {feedback && (
        <div className="p-3.5 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 rounded-xl text-sm text-emerald-900 dark:text-emerald-100 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
            <span>{feedback}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-emerald-700 dark:text-emerald-300 hover:text-emerald-950 dark:hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {errorMsg && (
        <div className="p-3.5 bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 rounded-xl text-sm text-red-800 dark:text-red-200 flex items-center justify-between gap-3">
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="text-red-700 dark:text-red-300 hover:text-red-950 dark:hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Form Tambah / Edit Konten CMS */}
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-5 min-w-0 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 space-y-4"
        >
          <div className="flex items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 min-w-0">
              {editingItem
                ? 'Edit Konten'
                : isSuperAdmin
                ? 'Tambah Konten Global / Perumahan'
                : 'Buat Info & Pengumuman Baru'}
            </h3>
            {editingItem && (
              <button
                type="button"
                onClick={resetForm}
                className="min-h-[36px] px-2 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer shrink-0"
              >
                Batal Edit
              </button>
            )}
          </div>

          {/* Target Perumahan: Dropdown untuk Super Admin, Otomatis & Terkunci untuk Pengurus */}
          {isSuperAdmin ? (
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Target Perumahan <span className="text-red-600 dark:text-red-400">*</span>
              </label>
              <select
                value={targetPerumahanId}
                onChange={(e) => setTargetPerumahanId(e.target.value)}
                className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                <option value="ALL">Semua Perumahan (Global)</option>
                {perumahanList.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nama_perumahan} ({p.rt_rw} · {p.id})
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div className="p-2.5 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg flex flex-wrap items-center justify-between gap-1.5 text-xs">
              <span className="text-slate-500 dark:text-slate-400 font-medium">Lingkup Perumahan:</span>
              <span className="font-semibold text-slate-800 dark:text-slate-100 break-all">
                {namaPerumahan || perumahanId} (<code className="font-mono">{perumahanId}</code>)
              </span>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Judul Konten <span className="text-red-600 dark:text-red-400">*</span>
            </label>
            <input
              type="text"
              required
              maxLength={200}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Contoh: Jadwal Kerja Bakti & Fogging Lingkungan"
              className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Kategori <span className="text-red-600 dark:text-red-400">*</span>
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as CmsCategory)}
                className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                {CMS_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Status Publikasi <span className="text-red-600 dark:text-red-400">*</span>
              </label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as 'draft' | 'published')}
                className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                <option value="published">Published (Tayang di Warga)</option>
                <option value="draft">Draft (Simpan Konsep)</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Isi Konten <span className="text-red-600 dark:text-red-400">*</span>
            </label>
            <textarea
              rows={5}
              required
              maxLength={5000}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="Tuliskan informasi lengkap, jadwal, atau tata tertib untuk warga..."
              className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>

          {/* Unggah Gambar via Cloudinary Unsigned API (CLOUD_NAME = "pkzlsjuw", UPLOAD_PRESET = "guyubyuk_cms") */}
          <div className="space-y-2 pt-1">
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 break-words">
              Unggah Gambar (Cloudinary:{' '}
              <code className="font-mono text-emerald-700 dark:text-emerald-400">
                {CLOUDINARY_CLOUD_NAME} / {CLOUDINARY_UPLOAD_PRESET}
              </code>
              )
            </label>

            <label className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-3 py-2.5 text-xs font-semibold text-slate-800 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 rounded-lg cursor-pointer">
              {isUploadingImage ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin text-emerald-700 dark:text-emerald-400" />
                  <span>Mengunggah ke Cloudinary...</span>
                </>
              ) : (
                <>
                  <ImagePlus className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                  <span>Pilih Gambar (JPG, PNG, WEBP)</span>
                </>
              )}
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg, image/png, image/webp"
                disabled={isUploadingImage}
                onChange={(e) => void handleFileChange(e)}
                className="sr-only"
              />
            </label>

            {uploadStatusMsg && (
              <p className="text-xs text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                {isUploadingImage && (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-700 dark:text-emerald-400" />
                )}
                <span>{uploadStatusMsg}</span>
              </p>
            )}

            {imageUrl && (
              <div className="relative rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 p-2.5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300 flex items-center gap-1">
                    <Eye className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                    <span>Pratinjau Gambar</span>
                  </span>
                  <button
                    type="button"
                    onClick={handleRemoveImage}
                    className="inline-flex items-center gap-1 px-2 py-1 text-xs font-semibold text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/60 hover:bg-red-100 dark:hover:bg-red-900/60 border border-red-200 dark:border-red-800 rounded-md cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Hapus Foto</span>
                  </button>
                </div>
                <img
                  src={getOptimizedCloudinaryUrl(imageUrl)}
                  alt="Pratinjau Konten CMS"
                  referrerPolicy="no-referrer"
                  className="w-full max-h-48 object-cover rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
              </div>
            )}
          </div>

          <div className="pt-1">
            <label className="inline-flex items-center gap-2.5 text-xs sm:text-sm font-medium text-slate-800 dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={isPinned}
                onChange={(e) => setIsPinned(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 dark:border-slate-600 text-emerald-700 focus:ring-emerald-600"
              />
              <span className="inline-flex items-center gap-1.5">
                <Pin className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                <span>Sematkan di Atas (isPinned — tampil paling atas di Beranda Warga)</span>
              </span>
            </label>
          </div>

          <div className="pt-2 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2">
            {editingItem && (
              <button
                type="button"
                onClick={resetForm}
                className="w-full sm:w-auto min-h-[44px] sm:min-h-[40px] px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg cursor-pointer"
              >
                Batal
              </button>
            )}
            <button
              type="submit"
              disabled={isSubmitting || isUploadingImage}
              className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-1.5 px-5 py-2.5 text-xs sm:text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 disabled:opacity-50 rounded-lg cursor-pointer"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Menyimpan...</span>
                </>
              ) : editingItem ? (
                <>
                  <Edit3 className="w-4 h-4" />
                  <span>Simpan Perubahan</span>
                </>
              ) : (
                <>
                  <Plus className="w-4 h-4" />
                  <span>Simpan Konten</span>
                </>
              )}
            </button>
          </div>
        </form>

        {/* Daftar Konten CMS (CRUD List) */}
        <div className="lg:col-span-7 min-w-0 space-y-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 sm:p-4 flex flex-col sm:flex-row flex-wrap gap-3">
            <div className="relative flex-1 min-w-0 sm:min-w-[200px]">
              <Search className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari judul, isi, atau penulis..."
                className="w-full min-h-[44px] sm:min-h-[40px] pl-9 pr-3 py-2 text-xs sm:text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500"
              />
            </div>

            {isSuperAdmin && (
              <select
                value={filterPerumahan}
                onChange={(e) => setFilterPerumahan(e.target.value)}
                className="w-full sm:w-auto max-w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-xs sm:text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                <option value="Semua">Semua Target Perumahan</option>
                <option value="ALL">Semua Perumahan (Global)</option>
                {perumahanList.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nama_perumahan}
                  </option>
                ))}
              </select>
            )}

            <select
              value={filterCategory}
              onChange={(e) => setFilterCategory(e.target.value as 'Semua' | CmsCategory)}
              className="w-full sm:w-auto max-w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-xs sm:text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            >
              <option value="Semua">Semua Kategori</option>
              {CMS_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>

            <select
              value={filterStatus}
              onChange={(e) =>
                setFilterStatus(e.target.value as 'Semua' | 'published' | 'draft')
              }
              className="w-full sm:w-auto max-w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-xs sm:text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            >
              <option value="Semua">Semua Status</option>
              <option value="published">Published</option>
              <option value="draft">Draft</option>
            </select>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-200 dark:divide-slate-800">
            {sortedAndFilteredContents.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
                Belum ada konten yang sesuai dengan filter pencarian.
              </div>
            ) : (
              sortedAndFilteredContents.map((item) => {
                const isGlobal = item.perumahan_id === 'ALL';
                const editable = canModifyItem(item);
                return (
                  <article key={item.id} className="p-4 sm:p-5 space-y-3">
                    {item.imageUrl && (
                      <div className="overflow-hidden rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800">
                        <img
                          src={getOptimizedCloudinaryUrl(item.imageUrl)}
                          alt={item.title}
                          referrerPolicy="no-referrer"
                          className="w-full max-h-52 object-cover"
                        />
                      </div>
                    )}

                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5 text-xs">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 font-semibold rounded border max-w-full ${
                              isGlobal
                                ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-800 dark:text-indigo-200 border-indigo-200 dark:border-indigo-800'
                                : 'bg-teal-50 dark:bg-teal-950/60 text-teal-800 dark:text-teal-200 border-teal-200 dark:border-teal-800'
                            }`}
                          >
                            {isGlobal ? (
                              <>
                                <Globe className="w-3 h-3 shrink-0" />
                                <span>Info Sistem (Global)</span>
                              </>
                            ) : (
                              <>
                                <Building2 className="w-3 h-3 shrink-0" />
                                <span className="break-words">
                                  Info Lingkungan ({perumahanNameMap[item.perumahan_id] || item.perumahan_id})
                                </span>
                              </>
                            )}
                          </span>

                          {item.isPinned && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 font-semibold bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-200 border border-amber-200 dark:border-amber-800 rounded">
                              <Pin className="w-3 h-3" />
                              <span>Disematkan</span>
                            </span>
                          )}

                          <span className="px-2 py-0.5 font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 rounded">
                            {item.category}
                          </span>

                          <span
                            className={`px-2 py-0.5 font-semibold rounded border ${
                              item.status === 'published'
                                ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-700'
                            }`}
                          >
                            {item.status === 'published' ? 'Published' : 'Draft'}
                          </span>
                        </div>

                        <h4 className="text-base font-bold text-slate-900 dark:text-slate-100 pt-0.5 break-words">{item.title}</h4>
                        <p className="text-xs text-slate-500 dark:text-slate-400 break-words">
                          Oleh{' '}
                          <span className="font-medium text-slate-700 dark:text-slate-200">
                            {item.authorName || 'Admin'}
                          </span>
                          {item.authorRole ? ` (${item.authorRole})` : ''}
                          <span className="mx-1.5">·</span>
                          <span className="font-mono">{formatDateTimeId(item.createdAt)}</span>
                        </p>
                      </div>

                      {editable && (
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleStartEdit(item)}
                            className="min-h-[44px] sm:min-h-[36px] inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>Edit</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(item)}
                            className="min-h-[44px] sm:min-h-[36px] inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/60 hover:bg-red-100 dark:hover:bg-red-900/60 border border-red-200 dark:border-red-800 rounded-lg cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Hapus</span>
                          </button>
                        </div>
                      )}
                    </div>

                    <p className="text-sm text-slate-700 dark:text-slate-300 whitespace-pre-wrap break-words">{item.content}</p>
                  </article>
                );
              })
            )}
          </div>
        </div>
      </div>

      {/* Modal Konfirmasi Hapus Konten */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 dark:bg-black/75 flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 space-y-4 my-auto max-h-[90dvh] overflow-y-auto">
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">Hapus Konten?</h3>
            <p className="text-sm text-slate-600 dark:text-slate-300 break-words">
              Apakah Anda yakin ingin menghapus konten{' '}
              <span className="font-semibold text-slate-900 dark:text-slate-100">"{deleteTarget.title}"</span>? Tindakan
              ini akan langsung dicatat ke dalam Log Aktivitas Admin.
            </p>
            <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="w-full sm:w-auto px-4 py-2 min-h-[44px] sm:min-h-[40px] text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => void handleConfirmDelete()}
                className="w-full sm:w-auto px-4 py-2 min-h-[44px] sm:min-h-[40px] text-xs font-semibold text-white bg-red-600 hover:bg-red-700 disabled:opacity-50 rounded-lg cursor-pointer"
              >
                {isSubmitting ? 'Menghapus...' : 'Ya, Hapus Permanen'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
