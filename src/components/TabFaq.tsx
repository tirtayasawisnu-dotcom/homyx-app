import { useEffect, useState } from 'react';
import { collection, limit, onSnapshot, orderBy, query } from 'firebase/firestore';
import { ChevronDown, HelpCircle } from 'lucide-react';
import { db } from '../firebase';
import type { FaqPanduan, UserRole } from '../types/guyub';
import { FormLaporanBug } from './FormLaporanBug';

const BUILTIN_FAQS: FaqPanduan[] = [
  {
    id: 'w1',
    target_role: 'warga',
    kategori: 'Pembayaran Iuran',
    pertanyaan: 'Bagaimana cara membayar iuran bulanan dari HP?',
    jawaban:
      'Buka tab Beranda, tekan tombol hijau besar "Bayar Iuran Bulan Ini", transfer atau pindai QRIS yang tertera, lalu unggah foto bukti bayar. Bendahara akan memverifikasi sehingga status otomatis berubah menjadi Lunas.',
    urutan: 1,
  },
  {
    id: 'w2',
    target_role: 'warga',
    kategori: 'Darurat SOS',
    pertanyaan: 'Kapan saya boleh menekan tombol merah DARURAT SOS?',
    jawaban:
      'Gunakan tombol SOS hanya untuk keadaan darurat nyata (pencurian, kebakaran, atau butuh ambulans). Untuk mencegah penyalahgunaan, setiap rumah memiliki jeda 10 menit sebelum dapat menekan SOS kembali.',
    urutan: 2,
  },
  {
    id: 'p1',
    target_role: 'pengurus',
    kategori: 'Audit & Koreksi',
    pertanyaan: 'Bagaimana jika Bendahara salah input transaksi kas atau iuran tunai?',
    jawaban:
      'Gunakan tombol "Batalkan (Void)" dan isi alasan pembatalan. Transaksi tidak dihapus diam-diam melainkan dicoret transparan untuk menjaga akuntabilitas kas warga. Untuk transaksi >24 jam, pembatalan memerlukan Ketua RT atau Sekretaris.',
    urutan: 3,
  },
  {
    id: 'p2',
    target_role: 'pengurus',
    kategori: 'Pergantian Pengurus',
    pertanyaan: 'Bagaimana cara memindahkan jabatan Ketua RT saat masa bakti berakhir?',
    jawaban:
      'Masuk ke tab Data Warga, klik ikon Serah Terima Jabatan pada baris Ketua RT, lalu pilih warga pengganti. Sistem menjaga agar minimal selalu ada 1 Ketua RT aktif.',
    urutan: 4,
  },
  {
    id: 'a1',
    target_role: 'admin_guyub',
    kategori: 'Verifikasi SaaS',
    pertanyaan: 'Apa yang terjadi setelah Super Admin menyetujui bukti bayar langganan?',
    jawaban:
      'Sistem menjalankan runTransaction Firestore untuk menandai transaksi sebagai Lunas dan memperpanjang masa_aktif_hingga perumahan secara atomik (30 hari untuk bulanan, 365 hari untuk tahunan).',
    urutan: 5,
  },
];

interface TabFaqProps {
  defaultRole?: 'warga' | 'pengurus' | 'admin_guyub';
  userUid?: string;
  userEmail?: string;
  pelaporNama?: string;
  perumahanId?: string;
  namaPerumahan?: string;
  noRumah?: string;
  role?: UserRole;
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
}: TabFaqProps) {
  const [roleTab, setRoleTab] = useState<'warga' | 'pengurus' | 'admin_guyub'>(defaultRole);
  const [faqs, setFaqs] = useState<FaqPanduan[]>(BUILTIN_FAQS);
  const [openId, setOpenId] = useState<string | null>(null);

  useEffect(() => {
    const q = query(collection(db, 'faq_panduan'), orderBy('urutan', 'asc'), limit(50));
    const unsub = onSnapshot(
      q,
      (snap) => {
        if (!snap.empty) {
          setFaqs(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<FaqPanduan, 'id'>) })));
        }
      },
      () => {
        // Keep built-in defaults
      }
    );
    return () => unsub();
  }, []);

  const filtered = faqs.filter((f) => f.target_role === roleTab);

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold text-slate-900 flex items-center gap-2">
          <HelpCircle className="w-5 h-5 text-emerald-700" />
          <span>Pusat Bantuan & Panduan Penggunaan</span>
        </h2>
        <p className="text-sm text-slate-500 mt-0.5">
          Pilih panduan sesuai peran Anda di lingkungan.
        </p>
      </div>

      <div className="inline-flex p-1 bg-slate-200/70 rounded-lg">
        <button
          type="button"
          onClick={() => setRoleTab('warga')}
          className={`px-3.5 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
            roleTab === 'warga' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
          }`}
        >
          Panduan Warga
        </button>
        <button
          type="button"
          onClick={() => setRoleTab('pengurus')}
          className={`px-3.5 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
            roleTab === 'pengurus' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
          }`}
        >
          Panduan Pengurus RT/RW
        </button>
        <button
          type="button"
          onClick={() => setRoleTab('admin_guyub')}
          className={`px-3.5 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
            roleTab === 'admin_guyub' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
          }`}
        >
          Panduan Admin Guyub
        </button>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-200">
        {filtered.length === 0 ? (
          <p className="p-6 text-sm text-slate-500">Belum ada FAQ untuk peran ini.</p>
        ) : (
          filtered.map((item) => {
            const isOpen = openId === item.id;
            return (
              <div key={item.id}>
                <button
                  type="button"
                  onClick={() => setOpenId(isOpen ? null : item.id)}
                  className="w-full px-5 py-4 flex items-center justify-between gap-4 text-left hover:bg-slate-50 cursor-pointer"
                >
                  <div>
                    <p className="text-xs text-slate-500">{item.kategori}</p>
                    <p className="text-sm font-semibold text-slate-900 mt-0.5">{item.pertanyaan}</p>
                  </div>
                  <ChevronDown
                    className={`w-4 h-4 text-slate-400 shrink-0 transition-transform ${
                      isOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>
                {isOpen && (
                  <div className="px-5 pb-4 text-sm text-slate-600 leading-relaxed">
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
    </div>
  );
}
