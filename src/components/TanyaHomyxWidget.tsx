import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  ArrowUpRight,
  Mail,
  MessageCircle,
  RotateCcw,
  Send,
  X,
} from 'lucide-react';
import { HomyxLogo } from './HomyxLogo';

interface TanyaHomyxWidgetProps {
  isPlayStoreCompanion?: boolean;
}

interface ChatLink {
  label: string;
  href: string;
  external?: boolean;
}

interface ChatMessage {
  id: string;
  sender: 'bot' | 'user';
  text: string;
  links?: ChatLink[];
}

interface QuickTopic {
  id: string;
  label: string;
  keywords: string[];
  answer: string;
  links?: ChatLink[];
  hideInPlayStore?: boolean;
}

const QUICK_TOPICS: QuickTopic[] = [
  {
    id: 'biaya',
    label: 'Biaya & Uji Coba',
    hideInPlayStore: true,
    keywords: [
      'biaya',
      'harga',
      'tarif',
      'gratis',
      'trial',
      'uji coba',
      'langganan',
      'tahunan',
      'bulanan',
      'berapa',
      'mahal',
      'murah',
      'paket',
      'per kk',
      '300',
      '3000',
    ],
    answer:
      'Lingkungan baru mendapatkan masa uji coba gratis penuh selama 30 hari. Setelahnya, tarif sangat ringan: Rp 300 / KK / bulan atau paket hemat Rp 3.000 / KK / tahun (hemat 2 bulan).\n\nBiaya dihitung per Nomor KK unik aktif — jadi suami, istri, dan anggota keluarga dalam satu rumah tetap dihitung 1 KK saja.',
  },
  {
    id: 'bayar',
    label: 'Cara Bayar & Iuran Warga',
    hideInPlayStore: true,
    keywords: [
      'bayar',
      'pembayaran',
      'doku',
      'va',
      'virtual account',
      'iuran',
      'qris',
      'rekening',
      'transfer',
      'potongan',
      'admin',
      'kas',
      '4500',
      '4.500',
    ],
    answer:
      'Untuk perpanjangan langganan pengurus ke Homyx Warga, pembayaran diproses otomatis melalui pembayaran Virtual Account Bank resmi (+ biaya admin VA Rp 4.500 per transaksi yang ditampilkan transparan sebelum bayar).\n\nSementara itu, uang iuran warga 100% langsung masuk ke rekening bank atau QRIS resmi milik RT/RW masing-masing tanpa potongan apa pun dari Homyx Warga.',
  },
  {
    id: 'login',
    label: 'Cara Warga Login & Install',
    keywords: [
      'login',
      'masuk',
      'pin',
      'lupa pin',
      'install',
      'instal',
      'pasang',
      'pwa',
      'aplikasi',
      'playstore',
      'play store',
      'iphone',
      'safari',
      'android',
      'chrome',
      'hp',
      '123456',
      'download',
      'unduh',
    ],
    answer:
      'Pengurus cukup mendaftarkan Nomor HP atau Email warga di menu Data Warga (PIN awal standar: 123456). Setelah terdaftar, warga tinggal membuka https://warga.homyx.id lewat Chrome Android atau Safari iPhone, lalu klik tombol "Pasang Aplikasi" (PWA) agar ikon Homyx Warga terpasang langsung di layar utama HP.\n\nSetelah berhasil masuk, warga disarankan segera mengganti PIN pribadi lewat menu Profil.',
    links: [{ label: 'Buka Portal warga.homyx.id', href: 'https://warga.homyx.id', external: true }],
  },
  {
    id: 'keamanan',
    label: 'Keamanan Data & KTP/KK',
    keywords: [
      'aman',
      'keamanan',
      'privasi',
      'ktp',
      'kk',
      'nik',
      'satpam',
      'security',
      'bocor',
      'isolasi',
      'terpisah',
      'cloudflare',
      'r2',
      'lampiran',
      'dokumen',
      'surat',
      'perumahan lain',
    ],
    answer:
      'Setiap lingkungan memiliki ruang data tersendiri khusus untuk perumahan tersebut, sehingga data warga tidak pernah tercampur atau terlihat oleh perumahan lain.\n\nAkun Satpam hanya melihat direktori nama dan nomor/blok rumah — tidak bisa melihat NIK, No. KK, maupun buku kas. Selain itu, lampiran dokumen seperti KTP/KK pada pengajuan surat disimpan di penyimpanan privat yang aman dan hanya bisa dibuka melalui tautan aman khusus akun berwenang (berlaku sementara 15 menit).',
  },
  {
    id: 'kontak',
    label: 'Hubungi Tim Homyx Warga',
    keywords: [
      'kontak',
      'hubungi',
      'admin',
      'cs',
      'email',
      'tim',
      'bantuan',
      'halo',
      'business',
      'perusahaan',
      'pt',
      'ekosistem',
      'demo',
      'kerjasama',
      'whatsapp',
      'wa',
    ],
    answer:
      'Tim Homyx Warga siap membantu pendaftaran lingkungan baru, panduan impor data warga, maupun pertanyaan operasional RT/RW.\n\nSilakan kirim pesan ke email resmi kami di halo@homyx.id, atau kenal lebih dekat ekosistem PT Homyx Digital Indonesia melalui portal bisnis kami di https://business.homyx.id.',
    links: [
      { label: 'Kirim Email ke halo@homyx.id', href: 'mailto:halo@homyx.id' },
      { label: 'Kunjungi business.homyx.id', href: 'https://business.homyx.id', external: true },
    ],
  },
];

const EXTRA_LOCAL_ANSWERS: Array<{ keywords: string[]; answer: string; links?: ChatLink[] }> = [
  {
    keywords: ['daftar', 'registrasi', 'rt baru', 'cluster baru', 'mulai', 'cara daftar'],
    answer:
      'Untuk mendaftarkan RT/RW atau perumahan baru, klik tombol "Coba Gratis 30 Hari (Daftar Lingkungan Baru)" di bagian atas halaman ini. Anda bisa menghubungkan akun Ketua RT memakai Google, Email, atau Nomor HP, lalu isi profil lingkungan dan impor data warga dari Excel/CSV dalam hitungan menit.',
  },
  {
    keywords: ['fitur', 'sos', 'darurat', 'cctv', 'excel', 'csv', 'impor', 'pengumuman', 'laporan'],
    answer:
      'Homyx Warga mencakup manajemen iuran per No. KK, buku kas RT/RW transparan lengkap dengan foto nota, surat pengantar PDF berstempel, impor warga via Excel/CSV, papan pengumuman, pantauan CCTV lingkungan, serta tombol Darurat SOS yang langsung memberi sinyal ke Pengurus dan Pos Satpam.',
  },
  {
    keywords: ['halo', 'hai', 'assalamualaikum', 'selamat pagi', 'selamat siang', 'selamat sore', 'selamat malam', 'permisi'],
    answer:
      'Halo Bapak/Ibu! Selamat datang di Homyx Warga. Ada yang bisa kami bantu seputar pengelolaan iuran, kas RT/RW, cara pasang aplikasi, atau pendaftaran lingkungan baru? Bapak/Ibu juga dapat memilih topik cepat di bawah ini.',
  },
];

const WELCOME_MESSAGE: ChatMessage = {
  id: 'welcome',
  sender: 'bot',
  text: 'Halo Bapak/Ibu Pengurus & Warga! Ada yang ingin ditanyakan tentang Homyx Warga? Pilih topik cepat di bawah atau ketik pertanyaan Anda langsung di sini.',
};

function findLocalReply(input: string, isPlayStoreCompanion: boolean): { text: string; links?: ChatLink[] } {
  const normalized = input.toLowerCase().trim();

  const availableTopics = QUICK_TOPICS.filter(
    (topic) => !(isPlayStoreCompanion && topic.hideInPlayStore)
  );

  // Score each topic by keyword hits (longer keyword phrases score higher)
  let bestTopic: QuickTopic | null = null;
  let bestScore = 0;

  for (const topic of availableTopics) {
    let score = 0;
    for (const kw of topic.keywords) {
      if (normalized.includes(kw)) {
        score += kw.length >= 6 ? 3 : 2;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      bestTopic = topic;
    }
  }

  if (bestTopic && bestScore > 0) {
    return { text: bestTopic.answer, links: bestTopic.links };
  }

  for (const extra of EXTRA_LOCAL_ANSWERS) {
    if (extra.keywords.some((kw) => normalized.includes(kw))) {
      return { text: extra.answer, links: extra.links };
    }
  }

  return {
    text: 'Terima kasih atas pertanyaannya! Untuk informasi yang paling pas, silakan pilih salah satu topik cepat di bawah, atau hubungi tim kami langsung melalui email resmi halo@homyx.id.',
    links: [{ label: 'Kirim Email ke halo@homyx.id', href: 'mailto:halo@homyx.id' }],
  };
}

export function TanyaHomyxWidget({ isPlayStoreCompanion = false }: TanyaHomyxWidgetProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([WELCOME_MESSAGE]);
  const [draft, setDraft] = useState('');
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const visibleChips = QUICK_TOPICS.filter(
    (topic) => !(isPlayStoreCompanion && topic.hideInPlayStore)
  );

  useEffect(() => {
    if (isOpen) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsOpen(false);
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isOpen]);

  const appendExchange = (userText: string, replyText: string, links?: ChatLink[]) => {
    const ts = Date.now();
    setMessages((prev) => [
      ...prev,
      { id: `u_${ts}`, sender: 'user', text: userText },
      { id: `b_${ts + 1}`, sender: 'bot', text: replyText, links },
    ]);
  };

  const handleChipClick = (topic: QuickTopic) => {
    appendExchange(topic.label, topic.answer, topic.links);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = draft.trim();
    if (!cleaned) return;
    const reply = findLocalReply(cleaned, isPlayStoreCompanion);
    appendExchange(cleaned, reply.text, reply.links);
    setDraft('');
    inputRef.current?.focus();
  };

  const handleReset = () => {
    setMessages([WELCOME_MESSAGE]);
    setDraft('');
  };

  return (
    <div className="fixed bottom-4 right-4 sm:bottom-6 sm:right-6 z-30 flex flex-col items-end [color-scheme:light]">
      {/* Interactive Chat Panel */}
      {isOpen && (
        <section
          aria-label="Panel Chat Tanya Homyx"
          className="mb-3 w-[calc(100vw-2rem)] sm:w-[390px] max-w-[400px] h-[min(560px,calc(100dvh-6.5rem))] bg-white border border-slate-200 rounded-2xl shadow-2xl flex flex-col overflow-hidden"
        >
          {/* Executive Deep Emerald Header */}
          <div className="bg-gradient-to-r from-[#071A15] to-[#0C2B22] px-4 py-3.5 border-b border-[#E5C98B]/20 flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-[#E5C98B]/15 border border-[#E5C98B]/35 flex items-center justify-center shrink-0">
                <HomyxLogo variant="dark" size={20} showWordmark={false} />
              </div>
              <div className="min-w-0">
                <h2 className="text-sm font-bold text-white leading-tight truncate">
                  Tanya Homyx
                </h2>
                <p className="text-[11px] text-[#E5C98B]/90 truncate">
                  Panduan Cepat Homyx Warga · Respon Instan
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              {messages.length > 1 && (
                <button
                  type="button"
                  onClick={handleReset}
                  title="Mulai ulang percakapan"
                  aria-label="Mulai ulang percakapan"
                  className="p-2 min-w-[38px] min-h-[38px] inline-flex items-center justify-center rounded-xl text-emerald-100/80 hover:text-[#E5C98B] hover:bg-white/10 transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                </button>
              )}
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                title="Tutup Tanya Homyx"
                aria-label="Tutup Tanya Homyx"
                className="p-2 min-w-[38px] min-h-[38px] inline-flex items-center justify-center rounded-xl text-emerald-100/80 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Conversation History */}
          <div className="flex-1 overflow-y-auto bg-slate-50 px-4 py-4 space-y-3">
            {messages.map((msg) => {
              const isUser = msg.sender === 'user';
              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-xs sm:text-[13px] leading-relaxed whitespace-pre-line break-words ${
                      isUser
                        ? 'bg-[#071A15] text-white rounded-br-md border border-[#E5C98B]/25'
                        : 'bg-white text-slate-800 rounded-bl-md border border-slate-200 shadow-2xs'
                    }`}
                  >
                    {msg.text}
                    {msg.links && msg.links.length > 0 && (
                      <div className="mt-2.5 pt-2 border-t border-slate-100 flex flex-col gap-1.5">
                        {msg.links.map((link) => (
                          <a
                            key={link.href}
                            href={link.href}
                            target={link.external ? '_blank' : undefined}
                            rel={link.external ? 'noopener noreferrer' : undefined}
                            className="inline-flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-semibold transition-colors"
                          >
                            <span className="inline-flex items-center gap-1.5 truncate">
                              {link.href.startsWith('mailto:') && (
                                <Mail className="w-3.5 h-3.5 shrink-0" />
                              )}
                              <span className="truncate">{link.label}</span>
                            </span>
                            <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
                          </a>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
            <div ref={messagesEndRef} />
          </div>

          {/* Quick Chips Bar */}
          <div className="bg-white border-t border-slate-200 px-3.5 py-2.5 shrink-0">
            <p className="text-[11px] font-semibold text-slate-500 mb-2">
              Pertanyaan cepat:
            </p>
            <div className="flex flex-wrap gap-1.5">
              {visibleChips.map((topic) => (
                <button
                  key={topic.id}
                  type="button"
                  onClick={() => handleChipClick(topic)}
                  className="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold text-[#071A15] bg-emerald-50/90 hover:bg-[#071A15] hover:text-[#E5C98B] border border-emerald-200 hover:border-[#071A15] transition-colors cursor-pointer text-left"
                >
                  {topic.label}
                </button>
              ))}
            </div>
          </div>

          {/* Local Keyword Input Bar */}
          <form
            onSubmit={handleSubmit}
            className="bg-white border-t border-slate-200 px-3 py-2.5 flex items-center gap-2 shrink-0"
          >
            <input
              ref={inputRef}
              type="text"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="Ketik pertanyaan (mis. biaya, login, keamanan)..."
              aria-label="Ketik pertanyaan untuk Tanya Homyx"
              className="flex-1 min-w-0 min-h-[44px] px-3.5 py-2 text-xs sm:text-sm bg-slate-50 border border-slate-300 text-slate-900 placeholder:text-slate-400 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-700/20 focus:border-emerald-700"
            />
            <button
              type="submit"
              disabled={!draft.trim()}
              aria-label="Kirim pertanyaan"
              className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-xl bg-[#071A15] hover:bg-[#0C2B22] text-[#E5C98B] disabled:opacity-40 transition-colors cursor-pointer shrink-0"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </section>
      )}

      {/* Executive Deep Emerald Floating Launcher Button */}
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        aria-expanded={isOpen}
        aria-label={isOpen ? 'Tutup chat Tanya Homyx' : 'Buka chat Tanya Homyx'}
        className="min-h-[48px] px-4 py-2.5 inline-flex items-center gap-2.5 rounded-2xl bg-[#071A15] hover:bg-[#0C2B22] text-white border border-[#E5C98B]/50 shadow-xl hover:shadow-2xl transition-all cursor-pointer"
      >
        <span className="w-7 h-7 rounded-xl bg-[#E5C98B]/15 border border-[#E5C98B]/40 inline-flex items-center justify-center shrink-0">
          {isOpen ? (
            <X className="w-4 h-4 text-[#E5C98B]" />
          ) : (
            <MessageCircle className="w-4 h-4 text-[#E5C98B]" />
          )}
        </span>
        <span className="text-xs sm:text-sm font-semibold tracking-tight text-white">
          Tanya Homyx
        </span>
      </button>
    </div>
  );
}
