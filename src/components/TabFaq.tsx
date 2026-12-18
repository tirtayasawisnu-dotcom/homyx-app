import { useEffect, useMemo, useState } from 'react';
import { collection, limit, onSnapshot, orderBy, query, where } from 'firebase/firestore';
import { ChevronDown, Download, HelpCircle, MessageCircle, Presentation, ShieldCheck, Users } from 'lucide-react';
import { db } from '../firebase';
import {
  BUILTIN_FAQS,
  buildWhatsAppUrl,
  normalizeWaPhone628,
} from '../data/faqSeedData';
import type {
  FaqPanduan,
  InvitedWarga,
  Perumahan,
  PlatformBillingConfig,
  UserRole,
  WargaDirectoryUser,
} from '../types/guyub';
import { FormLaporanBug } from './FormLaporanBug';

interface TabFaqProps {
  defaultRole?: 'warga' | 'satpam' | 'pengurus' | 'admin_guyub';
  userUid?: string;
  userEmail?: string;
  pelaporNama?: string;
  perumahanId?: string;
  namaPerumahan?: string;
  noRumah?: string;
  role?: UserRole;
  perumahan?: Perumahan | null;
  billingConfig?: PlatformBillingConfig;
  wargaList?: WargaDirectoryUser[];
  onNavigate?: (path: string) => void;
}

export function TabFaq({
  defaultRole = 'warga',
  userUid,
  userEmail,
  pelaporNama,
  perumahanId,
  namaPerumahan,
  noRumah,
  role,
  perumahan,
  billingConfig,
  wargaList = [],
  onNavigate,
}: TabFaqProps) {
  const [roleTab, setRoleTab] = useState<'warga' | 'satpam' | 'pengurus' | 'admin_guyub'>(defaultRole);
  const [firestoreFaqs, setFirestoreFaqs] = useState<FaqPanduan[]>([]);
  const [hasFirestoreFaqs, setHasFirestoreFaqs] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [tenantInvites, setTenantInvites] = useState<InvitedWarga[]>([]);

  useEffect(() => {
    setRoleTab(defaultRole);
  }, [defaultRole]);

  useEffect(() => {
    const q = query(collection(db, 'faq_panduan'), orderBy('urutan', 'asc'), limit(100));
    const unsub = onSnapshot(
      q,
      (snap) => {
        if (!snap.empty) {
          setFirestoreFaqs(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<FaqPanduan, 'id'>) }))
          );
          setHasFirestoreFaqs(true);
        } else {
          setFirestoreFaqs([]);
          setHasFirestoreFaqs(false);
        }
      },
      () => {
        setHasFirestoreFaqs(false);
      }
    );
    return () => unsub();
  }, []);

  const isWargaOrSatpam =
    role === 'warga' || role === 'security' || role === 'satpam';

  // For Warga & Satpam, fetch active invited_warga records of the same perumahan_id to locate Ketua RT / Pengurus phone
  useEffect(() => {
    if (!perumahanId || !isWargaOrSatpam) {
      setTenantInvites([]);
      return;
    }
    const q = query(
      collection(db, 'invited_warga'),
      where('perumahan_id', '==', perumahanId),
      limit(150)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        setTenantInvites(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<InvitedWarga, 'id'>) }))
        );
      },
      () => {
        // Fallback smoothly to perumahan.kontak_pengurus / nomor_penting
      }
    );
    return () => unsub();
  }, [perumahanId, isWargaOrSatpam]);

  // Use Firestore FAQs for a role tab when present; otherwise gracefully fall back to up-to-date BUILTIN_FAQS
  const filtered = useMemo(() => {
    if (hasFirestoreFaqs) {
      const fromDb = firestoreFaqs.filter((f) => f.target_role === roleTab);
      if (fromDb.length > 0) return fromDb;
    }
    return BUILTIN_FAQS.filter((f) => f.target_role === roleTab);
  }, [hasFirestoreFaqs, firestoreFaqs, roleTab]);

  // Resolve active Ketua RT / Pengurus contact for the same perumahan_id (for Warga & Satpam)
  const pengurusContact = useMemo(() => {
    const activeDirectoryUids = new Set(
      wargaList
        .filter((u) => !u.is_deleted && u.status_hunian === 'aktif')
        .map((u) => u.uid)
    );

    const activePengurusInvites = tenantInvites.filter((inv) => {
      if (inv.perumahan_id !== perumahanId) return false;
      if (inv.is_deleted || inv.status_hunian === 'alumni') return false;
      if (!['ketua_rt', 'pengurus', 'sekretaris', 'bendahara'].includes(inv.role)) return false;
      if (inv.activated_uid && activeDirectoryUids.size > 0 && !activeDirectoryUids.has(inv.activated_uid)) {
        // Keep if directory only fetched own KK (warga role), skip only if explicitly deactivated in tenantInvites
      }
      return normalizeWaPhone628(inv.no_hp).length >= 9;
    });

    const ketuaRtInvite = activePengurusInvites.find((inv) => inv.role === 'ketua_rt');
    if (ketuaRtInvite) {
      return {
        phone: normalizeWaPhone628(ketuaRtInvite.no_hp),
        label: `Ketua RT · ${ketuaRtInvite.nama}`,
      };
    }

    const otherPengurusInvite = activePengurusInvites[0];
    if (otherPengurusInvite) {
      const roleText =
        otherPengurusInvite.role === 'sekretaris'
          ? 'Sekretaris'
          : otherPengurusInvite.role === 'bendahara'
          ? 'Bendahara'
          : 'Pengurus';
      return {
        phone: normalizeWaPhone628(otherPengurusInvite.no_hp),
        label: `${roleText} · ${otherPengurusInvite.nama}`,
      };
    }

    const directKontak = normalizeWaPhone628(perumahan?.kontak_pengurus);
    if (directKontak.length >= 9) {
      return {
        phone: directKontak,
        label: `Pengurus ${namaPerumahan || 'Lingkungan'}`,
      };
    }

    const pentingPengurus = (perumahan?.nomor_penting || []).find(
      (np) => np.kategori === 'Pengurus' && normalizeWaPhone628(np.nomor).length >= 9
    );
    if (pentingPengurus) {
      return {
        phone: normalizeWaPhone628(pentingPengurus.nomor),
        label: pentingPengurus.nama || 'Pengurus Lingkungan',
      };
    }

    return null;
  }, [tenantInvites, wargaList, perumahanId, perumahan?.kontak_pengurus, perumahan?.nomor_penting, namaPerumahan]);

  const adminPusatWaPhone = normalizeWaPhone628(billingConfig?.whatsapp_admin_pusat);
  const pengurusWaUrl = useMemo(() => {
    if (!pengurusContact) return null;
    const houseSuffix = noRumah ? ` (Rumah ${noRumah})` : '';
    const msg = `Halo ${pengurusContact.label} di ${
      namaPerumahan || perumahanId || 'lingkungan'
    }, saya ${pelaporNama || 'Warga'}${houseSuffix}. Saya ingin meminta bantuan terkait penggunaan aplikasi Homyx.`;
    return buildWhatsAppUrl(pengurusContact.phone, msg);
  }, [pengurusContact, namaPerumahan, perumahanId, pelaporNama, noRumah]);

  const adminPusatWaUrl = useMemo(() => {
    if (!adminPusatWaPhone) return null;
    const roleLabel =
      role === 'ketua_rt'
        ? 'Ketua RT'
        : role === 'sekretaris'
        ? 'Sekretaris'
        : role === 'bendahara'
        ? 'Bendahara'
        : role === 'pengurus'
        ? 'Pengurus'
        : role === 'security' || role === 'satpam'
        ? 'Satpam'
        : 'Warga';
    const houseSuffix = noRumah ? `, Rumah ${noRumah}` : '';
    const msg = `Halo Admin Pusat Homyx, saya ${pelaporNama || 'Pengguna'} (${roleLabel}${houseSuffix}) dari ${
      namaPerumahan || perumahanId || 'lingkungan Homyx'
    }. Saya membutuhkan bantuan terkait aplikasi Homyx.`;
    return buildWhatsAppUrl(adminPusatWaPhone, msg);
  }, [adminPusatWaPhone, role, pelaporNama, noRumah, namaPerumahan, perumahanId]);

  const isPengurus =
    role === 'ketua_rt' ||
    role === 'sekretaris' ||
    role === 'bendahara' ||
    role === 'pengurus';

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
          <HelpCircle className="w-5 h-5 text-emerald-700 dark:text-emerald-400" />
          <span>Pusat Bantuan & Panduan Penggunaan</span>
        </h2>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
          Pilih panduan sesuai peran Anda di lingkungan (diperbarui sesuai fitur terbaru aplikasi).
        </p>
      </div>

      {/* Materi Presentasi Sosialisasi (PDF) */}
      <div className="bg-emerald-50/70 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/80 rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <Presentation className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
            <span>Materi Presentasi Sosialisasi Warga &amp; Pengurus (12 Slide PDF)</span>
          </h3>
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            Siap dipaparkan saat rapat warga atau dibagikan ke grup WhatsApp RT/RW—berisi perkenalan aplikasi, fungsi 8 fitur utama, serta cara pakai untuk Warga dan Pengurus.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              if (onNavigate) {
                onNavigate('/presentasi');
              } else {
                window.history.pushState({}, '', '/presentasi');
                window.dispatchEvent(new PopStateEvent('popstate'));
              }
            }}
            className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer transition-colors"
          >
            <Presentation className="w-3.5 h-3.5" />
            <span>Lihat Presentasi</span>
          </button>
          <a
            href="/Presentasi-Homyx.pdf"
            download="Presentasi-Homyx-Warga-Pengurus.pdf"
            className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Unduh PDF</span>
          </a>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg w-full sm:w-fit">
        <button
          type="button"
          onClick={() => {
            setRoleTab('warga');
            setOpenId(null);
          }}
          className={`min-h-[44px] sm:min-h-[36px] px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer transition-colors text-center ${
            roleTab === 'warga'
              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
              : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          Panduan Warga
        </button>
        <button
          type="button"
          onClick={() => {
            setRoleTab('satpam');
            setOpenId(null);
          }}
          className={`min-h-[44px] sm:min-h-[36px] px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer transition-colors text-center ${
            roleTab === 'satpam'
              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
              : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          Panduan Satpam / Keamanan
        </button>
        <button
          type="button"
          onClick={() => {
            setRoleTab('pengurus');
            setOpenId(null);
          }}
          className={`min-h-[44px] sm:min-h-[36px] px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer transition-colors text-center ${
            roleTab === 'pengurus'
              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
              : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          Panduan Pengurus RT/RW
        </button>
        <button
          type="button"
          onClick={() => {
            setRoleTab('admin_guyub');
            setOpenId(null);
          }}
          className={`min-h-[44px] sm:min-h-[36px] px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer transition-colors text-center ${
            roleTab === 'admin_guyub'
              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
              : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          Panduan Admin Homyx
        </button>
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-200 dark:divide-slate-800">
        {filtered.length === 0 ? (
          <p className="p-6 text-sm text-slate-500 dark:text-slate-400">Belum ada FAQ untuk peran ini.</p>
        ) : (
          filtered.map((item) => {
            const isOpen = openId === item.id;
            return (
              <div key={item.id}>
                <button
                  type="button"
                  onClick={() => setOpenId(isOpen ? null : item.id)}
                  className="w-full min-h-[44px] px-4 sm:px-5 py-4 flex items-center justify-between gap-3 sm:gap-4 text-left hover:bg-slate-50 dark:hover:bg-slate-800/60 cursor-pointer"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-emerald-700 dark:text-emerald-400">{item.kategori}</p>
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 mt-0.5 break-words">{item.pertanyaan}</p>
                  </div>
                  <ChevronDown
                    className={`w-4 h-4 text-slate-400 shrink-0 transition-transform ${
                      isOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>
                {isOpen && (
                  <div className="px-4 sm:px-5 pb-4 text-sm text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-line break-words">
                    {item.jawaban}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {userUid && perumahanId && (
        <FormLaporanBug
          userUid={userUid}
          userEmail={userEmail}
          pelaporNama={pelaporNama || 'Warga'}
          perumahanId={perumahanId}
          namaPerumahan={namaPerumahan}
          noRumah={noRumah}
          role={role}
        />
      )}

      {/* Kartu Bantuan WhatsApp Dinamis */}
      <section className="bg-emerald-50/70 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/80 rounded-xl p-4 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <MessageCircle className="w-5 h-5 text-emerald-700 dark:text-emerald-400" />
              <span>Masih Butuh Bantuan?</span>
            </h3>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 max-w-2xl">
              {isPengurus
                ? 'Jika Anda mengalami kendala operasional lingkungan, import data warga, atau verifikasi langganan perumahan, hubungi langsung tim Customer Support Admin Pusat Homyx via WhatsApp.'
                : 'Butuh bantuan terkait iuran, surat pengantar, atau akses akun? Hubungi Pengurus Lingkungan Anda atau Admin Pusat Aplikasi Homyx via WhatsApp.'}
            </p>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row flex-wrap gap-3">
          {isWargaOrSatpam && (
            pengurusWaUrl ? (
              <a
                href={pengurusWaUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 px-4 sm:px-5 py-3 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg shadow-xs transition-colors text-center"
              >
                <Users className="w-4 h-4 shrink-0" />
                <span>Hubungi Pengurus Lingkungan</span>
                {pengurusContact?.label && (
                  <span className="text-xs font-normal text-emerald-100 hidden sm:inline">
                    ({pengurusContact.label})
                  </span>
                )}
              </a>
            ) : (
              <div className="w-full sm:w-auto inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg">
                <Users className="w-4 h-4 text-slate-400 shrink-0" />
                <span>
                  Nomor WhatsApp Pengurus Lingkungan belum diatur di menu Pengaturan / Data Warga.
                </span>
              </div>
            )
          )}

          {adminPusatWaUrl ? (
            <a
              href={adminPusatWaUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={`w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 px-4 sm:px-5 py-3 text-sm font-semibold rounded-lg shadow-xs transition-colors text-center ${
                isPengurus
                  ? 'text-white bg-emerald-700 hover:bg-emerald-800'
                  : 'text-white bg-green-600 hover:bg-green-700'
              }`}
            >
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>
                {isPengurus ? 'Hubungi WhatsApp Admin Pusat' : 'Hubungi Admin Pusat Aplikasi'}
              </span>
            </a>
          ) : (
            <div className="w-full sm:w-auto inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg">
              <ShieldCheck className="w-4 h-4 text-slate-400 shrink-0" />
              <span>
                Nomor WhatsApp Admin Pusat belum diatur oleh Super Admin di Konsol Super Admin.
              </span>
            </div>
          )}
        </div>
      </section>

      {/* Tautan Dokumen Legal Resmi */}
      <footer className="pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
        <span>Dokumen Legal Resmi Homyx · Berlaku untuk Warga, Pengurus &amp; Satpam</span>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <a
            href="/privacy-policy"
            onClick={(e) => {
              e.preventDefault();
              if (onNavigate) {
                onNavigate('/privacy-policy');
              } else {
                window.history.pushState({}, '', '/privacy-policy');
                window.dispatchEvent(new PopStateEvent('popstate'));
              }
            }}
            className="inline-flex items-center min-h-[36px] py-1 font-medium text-slate-700 dark:text-slate-200 hover:text-emerald-700 dark:hover:text-emerald-400 hover:underline whitespace-nowrap"
          >
            Kebijakan Privasi
          </a>
          <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
          <a
            href="/terms-of-service"
            onClick={(e) => {
              e.preventDefault();
              if (onNavigate) {
                onNavigate('/terms-of-service');
              } else {
                window.history.pushState({}, '', '/terms-of-service');
                window.dispatchEvent(new PopStateEvent('popstate'));
              }
            }}
            className="inline-flex items-center min-h-[36px] py-1 font-medium text-slate-700 dark:text-slate-200 hover:text-emerald-700 dark:hover:text-emerald-400 hover:underline whitespace-nowrap"
          >
            Syarat &amp; Ketentuan
          </a>
          <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
          <a
            href="/hapus-akun"
            onClick={(e) => {
              e.preventDefault();
              if (onNavigate) {
                onNavigate('/hapus-akun');
              } else {
                window.history.pushState({}, '', '/hapus-akun');
                window.dispatchEvent(new PopStateEvent('popstate'));
              }
            }}
            className="inline-flex items-center min-h-[36px] py-1 font-medium text-slate-700 dark:text-slate-200 hover:text-rose-700 dark:hover:text-rose-400 hover:underline whitespace-nowrap"
          >
            Hapus Akun
          </a>
        </div>
      </footer>
    </div>
  );
}
