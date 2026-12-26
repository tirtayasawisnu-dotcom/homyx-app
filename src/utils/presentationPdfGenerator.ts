import { jsPDF } from 'jspdf';

type RGB = [number, number, number];

const COLORS = {
  emeraldDark: [6, 78, 59] as RGB,
  emerald: [4, 120, 87] as RGB,
  emeraldBright: [16, 185, 129] as RGB,
  emeraldSoft: [236, 253, 245] as RGB,
  emeraldBorder: [167, 243, 208] as RGB,
  slate900: [15, 23, 42] as RGB,
  slate700: [51, 65, 85] as RGB,
  slate500: [100, 116, 139] as RGB,
  slate200: [226, 232, 240] as RGB,
  slate100: [241, 245, 249] as RGB,
  slate50: [248, 250, 252] as RGB,
  roseDark: [190, 18, 60] as RGB,
  roseSoft: [255, 241, 242] as RGB,
  roseBorder: [254, 205, 211] as RGB,
  amberDark: [180, 83, 9] as RGB,
  amberSoft: [255, 251, 235] as RGB,
  amberBorder: [253, 230, 138] as RGB,
  blueDark: [29, 78, 216] as RGB,
  blueSoft: [239, 246, 255] as RGB,
  blueBorder: [191, 219, 254] as RGB,
  white: [255, 255, 255] as RGB,
};

const PAGE_W = 297;
const PAGE_H = 167;
const TOTAL_SLIDES = 12;

function setFill(doc: jsPDF, rgb: RGB) {
  doc.setFillColor(rgb[0], rgb[1], rgb[2]);
}

function setStroke(doc: jsPDF, rgb: RGB) {
  doc.setDrawColor(rgb[0], rgb[1], rgb[2]);
}

function setText(doc: jsPDF, rgb: RGB) {
  doc.setTextColor(rgb[0], rgb[1], rgb[2]);
}

function drawRoundedBox(
  doc: jsPDF,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  fill: RGB,
  stroke?: RGB,
  lineWidth = 0.35
) {
  setFill(doc, fill);
  if (stroke) {
    setStroke(doc, stroke);
    doc.setLineWidth(lineWidth);
    doc.roundedRect(x, y, w, h, r, r, 'FD');
  } else {
    doc.roundedRect(x, y, w, h, r, r, 'F');
  }
}

function drawBadge(
  doc: jsPDF,
  x: number,
  y: number,
  label: string,
  bg: RGB,
  fg: RGB,
  border?: RGB
): number {
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  const w = doc.getTextWidth(label) + 9;
  drawRoundedBox(doc, x, y, w, 6.5, 3.25, bg, border, 0.3);
  setText(doc, fg);
  doc.text(label, x + 4.5, y + 4.4);
  return w;
}

function drawBulletList(
  doc: jsPDF,
  items: { title?: string; text: string }[],
  x: number,
  startY: number,
  maxWidth: number,
  bulletColor: RGB,
  fontSize = 9.5,
  lineGap = 4.5,
  itemGap = 3.2
): number {
  let y = startY;
  for (const item of items) {
    setFill(doc, bulletColor);
    doc.circle(x + 1.6, y - 1.1, 1.1, 'F');

    const textX = x + 5.5;
    const textW = maxWidth - 5.5;

    if (item.title) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(fontSize);
      setText(doc, COLORS.slate900);
      const titleLines = doc.splitTextToSize(item.title, textW);
      doc.text(titleLines, textX, y);
      y += titleLines.length * lineGap;

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(fontSize - 0.5);
      setText(doc, COLORS.slate700);
      const bodyLines = doc.splitTextToSize(item.text, textW);
      doc.text(bodyLines, textX, y);
      y += bodyLines.length * (lineGap - 0.3) + itemGap;
    } else {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(fontSize);
      setText(doc, COLORS.slate700);
      const lines = doc.splitTextToSize(item.text, textW);
      doc.text(lines, textX, y);
      y += lines.length * lineGap + itemGap;
    }
  }
  return y;
}

function drawSlideChrome(
  doc: jsPDF,
  slideNumber: number,
  kicker: string,
  title: string,
  subtitle?: string,
  logoDataUrl?: string
) {
  // Clean off-white canvas
  setFill(doc, COLORS.slate50);
  doc.rect(0, 0, PAGE_W, PAGE_H, 'F');

  // Top emerald accent bar
  setFill(doc, COLORS.emerald);
  doc.rect(0, 0, PAGE_W, 3.2, 'F');

  // Subtle decorative top-right block
  setFill(doc, COLORS.emeraldSoft);
  doc.rect(PAGE_W - 62, 3.2, 62, 24, 'F');

  // Brand mark top-right
  if (logoDataUrl) {
    try {
      doc.addImage(logoDataUrl, 'JPEG', PAGE_W - 54, 8.2, 11, 11);
    } catch {
      // Fallback handled below
    }
  } else {
    drawRoundedBox(doc, PAGE_W - 54, 8.2, 11, 11, 2.5, COLORS.emerald);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    setText(doc, COLORS.white);
    doc.text('H', PAGE_W - 50.4, 15.2);
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  setText(doc, COLORS.emeraldDark);
  doc.text('HOMYX WARGA', PAGE_W - 41, 14.3);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.2);
  setText(doc, COLORS.slate500);
  doc.text('warga.homyx.id', PAGE_W - 41, 18.4);

  // Kicker badge + Header title
  drawBadge(doc, 16, 8.5, kicker.toUpperCase(), COLORS.emeraldSoft, COLORS.emerald, COLORS.emeraldBorder);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18.5);
  setText(doc, COLORS.slate900);
  doc.text(title, 16, 23);

  if (subtitle) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    setText(doc, COLORS.slate500);
    doc.text(subtitle, 16, 28.8);
  }

  // Divider line
  setStroke(doc, COLORS.slate200);
  doc.setLineWidth(0.35);
  doc.line(16, 32.5, PAGE_W - 16, 32.5);

  // Footer
  setStroke(doc, COLORS.slate200);
  doc.setLineWidth(0.3);
  doc.line(16, PAGE_H - 11.5, PAGE_W - 16, PAGE_H - 11.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.6);
  setText(doc, COLORS.slate500);
  doc.text(
    'Homyx Warga  |  PT Homyx Digital Indonesia  |  https://warga.homyx.id  |  halo@homyx.id',
    16,
    PAGE_H - 6.2
  );

  doc.setFont('helvetica', 'bold');
  setText(doc, COLORS.emerald);
  doc.text(`Halaman ${slideNumber} / ${TOTAL_SLIDES}`, PAGE_W - 16, PAGE_H - 6.2, { align: 'right' });
}

function drawStepArrow(doc: jsPDF, x: number, y: number) {
  setStroke(doc, COLORS.emeraldBright);
  doc.setLineWidth(0.8);
  doc.line(x, y, x + 5.5, y);
  doc.line(x + 3.5, y - 2, x + 5.5, y);
  doc.line(x + 3.5, y + 2, x + 5.5, y);
}

export function buildHomyxPresentationPdf(logoDataUrl?: string): jsPDF {
  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: [PAGE_W, PAGE_H],
    compress: true,
  });

  doc.setProperties({
    title: 'Presentasi Perkenalan & Panduan Aplikasi Homyx Warga',
    subject: 'Sosialisasi Aplikasi Manajemen Warga, Iuran, Kas, Surat, dan Keamanan RT/RW',
    author: 'PT Homyx Digital Indonesia (warga.homyx.id)',
    creator: 'Homyx Warga',
  });

  // =========================================================================
  // SLIDE 1: COVER
  // =========================================================================
  setFill(doc, COLORS.emeraldDark);
  doc.rect(0, 0, PAGE_W, PAGE_H, 'F');

  // Right geometric light accent panel
  setFill(doc, COLORS.emerald);
  doc.rect(198, 0, 99, PAGE_H, 'F');

  // Subtle decorative circles on right panel
  setFill(doc, [10, 140, 102]);
  doc.circle(265, 36, 44, 'F');
  setFill(doc, [6, 95, 70]);
  doc.circle(232, 138, 38, 'F');

  // Top-left logo + brand
  if (logoDataUrl) {
    drawRoundedBox(doc, 18, 18, 22, 22, 4, COLORS.white);
    try {
      doc.addImage(logoDataUrl, 'JPEG', 20, 20, 18, 18);
    } catch {
      // ignore image error
    }
  } else {
    drawRoundedBox(doc, 18, 18, 20, 20, 4, COLORS.white);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(16);
    setText(doc, COLORS.emeraldDark);
    doc.text('H', 24.8, 31.2);
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(22);
  setText(doc, COLORS.white);
  doc.text('HOMYX WARGA', 44, 29);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  setText(doc, COLORS.emeraldBorder);
  doc.text('Portal Manajemen Warga & RT/RW · PT Homyx Digital Indonesia', 44, 35.5);

  // Main Cover Headline
  drawBadge(doc, 18, 52, 'MATERI SOSIALISASI & PANDUAN LENGKAP', [6, 95, 70], COLORS.emeraldBorder, COLORS.emeraldBright);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(28);
  setText(doc, COLORS.white);
  doc.text('Kelola Lingkungan Lebih', 18, 72);
  doc.text('Transparan, Tertib & Aman', 18, 84);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(11.5);
  setText(doc, COLORS.emeraldSoft);
  const coverDesc = doc.splitTextToSize(
    'Perkenalan aplikasi Homyx Warga, rincian fungsi fitur utama, serta panduan praktis penggunaan bagi Pengurus RT/RW, Warga, dan Petugas Keamanan (Satpam).',
    165
  );
  doc.text(coverDesc, 18, 97);

  // Bottom trust strip on cover
  drawRoundedBox(doc, 18, 122, 170, 29, 3.5, [6, 95, 70], [16, 185, 129], 0.35);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.6);
  setText(doc, COLORS.white);
  doc.text('Akses Web & PWA', 23, 129.5);
  doc.text('Terdaftar Resmi PSE Komdigi', 88, 129.5);
  doc.text('Bebas Iklan & Aman', 142, 129.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.4);
  setText(doc, COLORS.emeraldBorder);
  doc.text('Install langsung dari Chrome/Safari', 23, 135.2);
  doc.text('di HP Android & iPhone', 23, 139.6);
  doc.setFont('helvetica', 'bold');
  doc.text('https://warga.homyx.id', 23, 145);

  doc.setFont('helvetica', 'normal');
  doc.text('No. 120800032157600010001', 88, 135.2);
  doc.text('Dokumen Warga Terjaga Aman', 88, 140.4);
  doc.text('Kontak: halo@homyx.id', 88, 145);

  doc.text('Patuh UU PDP No. 27/2022', 142, 135.2);
  doc.text('Data Khusus Per Lingkungan', 142, 140.4);
  doc.text('Aktivasi Cepat & Otomatis', 142, 145);

  // Right preview card summarizing contents
  drawRoundedBox(doc, 208, 28, 73, 114, 4.5, COLORS.white);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  setText(doc, COLORS.emeraldDark);
  doc.text('Agenda Pemaparan', 216, 41);

  setStroke(doc, COLORS.emeraldBorder);
  doc.setLineWidth(0.5);
  doc.line(216, 44.5, 273, 44.5);

  const agendaItems = [
    ['01', 'Latar Belakang & Manfaat Homyx Warga'],
    ['02', '3 Peran Pengguna & Hak Akses'],
    ['03', '8 Fitur Utama di Dalam Aplikasi'],
    ['04', 'Cara Pakai untuk Warga'],
    ['05', 'Cara Pakai untuk Pengurus RT/RW'],
    ['06', 'Keamanan Data & Transparansi Kas'],
  ];
  let ay = 55;
  for (const [num, label] of agendaItems) {
    drawRoundedBox(doc, 216, ay - 4.8, 8.5, 6.8, 2, COLORS.emeraldSoft);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    setText(doc, COLORS.emerald);
    doc.text(num, 218.2, ay);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    setText(doc, COLORS.slate900);
    const lines = doc.splitTextToSize(label, 46);
    doc.text(lines, 227, ay);
    ay += 14;
  }

  // =========================================================================
  // SLIDE 2: MENGAPA LINGKUNGAN MEMBUTUHKAN HOMYX
  // =========================================================================
  doc.addPage();
  drawSlideChrome(
    doc,
    2,
    'Latar Belakang',
    'Mengapa Lingkungan Kita Membutuhkan Homyx Warga?',
    'Menjawab kendala pencatatan manual agar administrasi warga jauh lebih rapi, transparan, dan cepat.',
    logoDataUrl
  );

  // Left card: Cara Lama (Manual)
  drawRoundedBox(doc, 16, 39, 128, 110, 4, COLORS.white, COLORS.roseBorder, 0.5);
  drawRoundedBox(doc, 16, 39, 128, 13, 4, COLORS.roseSoft);
  doc.rect(16, 48, 128, 4, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  setText(doc, COLORS.roseDark);
  doc.text('Kendala Cara Manual (Sebelumnya)', 23, 47.5);

  drawBulletList(
    doc,
    [
      {
        title: 'Bukti Transfer Mudah Tenggelam di Grup WA',
        text: 'Bendahara harus menyisir ratusan chat untuk mencocokkan siapa yang sudah atau belum membayar iuran bulanan.',
      },
      {
        title: 'Laporan Kas Sulit Dipantau Secara Berkala',
        text: 'Rekap pemasukan & pengeluaran sering terlambat dibagikan sehingga memicu pertanyaan transparansi dari warga.',
      },
      {
        title: 'Pengurusan Surat Pengantar Memakan Waktu',
        text: 'Warga harus mencari pengurus ke rumah, menunggu pengetikan manual, dan menanyakan format berkas berulang kali.',
      },
      {
        title: 'Koordinasi Kondisi Darurat Masih Lambat',
        text: 'Saat terjadi bahaya (keamanan, kebakaran, medis), warga bingung menghubungi pos satpam atau pengurus secara serentak.',
      },
    ],
    22,
    62,
    115,
    COLORS.roseDark,
    9.2,
    4.3,
    4.2
  );

  // Right card: Solusi Homyx
  drawRoundedBox(doc, 153, 39, 128, 110, 4, COLORS.white, COLORS.emeraldBorder, 0.6);
  drawRoundedBox(doc, 153, 39, 128, 13, 4, COLORS.emeraldSoft);
  doc.rect(153, 48, 128, 4, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  setText(doc, COLORS.emeraldDark);
  doc.text('Solusi Digital Bersama Homyx Warga', 160, 47.5);

  drawBulletList(
    doc,
    [
      {
        title: 'Tagihan & Bukti Bayar Tersusun Per No. KK',
        text: 'Warga unggah bukti transfer di aplikasi, pengurus verifikasi dalam 1 klik, dan riwayat lunas tercatat permanen.',
      },
      {
        title: 'Buku Kas RT/RW Transparan Real-Time',
        text: 'Pemasukan iuran, pengeluaran operasional beserta foto nota, dan saldo kas akhir dapat dilihat warga kapan saja.',
      },
      {
        title: 'Ajukan Surat Pengantar Langsung dari HP',
        text: 'Warga mengajukan surat secara online; pengurus menyetujui dan mencetak surat resmi dengan kop & nomor otomatis.',
      },
      {
        title: 'Tombol Darurat SOS & Akses CCTV Lingkungan',
        text: 'Satu sentuhan SOS langsung mengirim sinyal bahaya lengkap dengan blok & nomor rumah ke Pengurus dan Satpam.',
      },
    ],
    159,
    62,
    115,
    COLORS.emerald,
    9.2,
    4.3,
    4.2
  );

  // =========================================================================
  // SLIDE 3: 3 PERAN PENGGUNA & HAK AKSES
  // =========================================================================
  doc.addPage();
  drawSlideChrome(
    doc,
    3,
    'Struktur Akses',
    'Satu Aplikasi dengan 3 Peran Pengguna yang Terjaga',
    'Setiap peran hanya melihat data sesuai kewenangannya demi keamanan dan privasi seluruh warga.',
    logoDataUrl
  );

  const roles = [
    {
      badge: 'PERAN 1',
      title: 'Pengurus RT / RW',
      subtitle: 'Ketua, Sekretaris, Bendahara, Admin Cluster',
      accent: COLORS.emerald,
      soft: COLORS.emeraldSoft,
      border: COLORS.emeraldBorder,
      points: [
        'Mengelola data kependudukan warga & impor Excel massal.',
        'Menerbitkan tagihan iuran bulanan/insidental per No. KK.',
        'Memverifikasi bukti transfer & mencatat buku kas lingkungan.',
        'Menyetujui & mencetak surat pengantar warga.',
        'Menerbitkan pengumuman, atur CCTV, & reset PIN/kontak warga.',
      ],
    },
    {
      badge: 'PERAN 2',
      title: 'Warga Lingkungan',
      subtitle: 'Kepala Keluarga & Anggota Keluarga Terdaftar',
      accent: COLORS.blueDark,
      soft: COLORS.blueSoft,
      border: COLORS.blueBorder,
      points: [
        'Melihat tagihan iuran milik No. KK sendiri & unggah bukti transfer.',
        'Memantau transparansi buku kas pemasukan & pengeluaran RT.',
        'Mengajukan surat pengantar digital & melacak status persetujuan.',
        'Membaca pengumuman resmi & mengakses CCTV lingkungan.',
        'Mengaktifkan tombol Darurat SOS & mengganti PIN pribadi.',
      ],
    },
    {
      badge: 'PERAN 3',
      title: 'Satpam / Keamanan',
      subtitle: 'Petugas Pos Keamanan & Patroli Lingkungan',
      accent: COLORS.amberDark,
      soft: COLORS.amberSoft,
      border: COLORS.amberBorder,
      points: [
        'Melihat direktori Nama & Nomor/Blok Rumah warga untuk verifikasi tamu.',
        'Menerima peringatan Darurat SOS secara langsung lengkap dengan lokasi rumah.',
        'Memantau siaran kamera CCTV lingkungan melalui menu CCTV.',
        'Privasi ketat: TIDAK memiliki akses ke NIK, No. KK, maupun laporan keuangan kas.',
      ],
    },
  ];

  roles.forEach((role, idx) => {
    const x = 16 + idx * 90;
    const w = 85;
    drawRoundedBox(doc, x, 39, w, 108, 4, COLORS.white, role.border, 0.55);
    drawRoundedBox(doc, x, 39, w, 25, 4, role.soft);
    doc.rect(x, 59, w, 5, 'F');

    drawBadge(doc, x + 5.5, 43.5, role.badge, role.accent, COLORS.white);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12.5);
    setText(doc, COLORS.slate900);
    doc.text(role.title, x + 5.5, 55.8);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    setText(doc, COLORS.slate500);
    doc.text(role.subtitle, x + 5.5, 61);

    drawBulletList(
      doc,
      role.points.map((p) => ({ text: p })),
      x + 5,
      72,
      w - 10,
      role.accent,
      8.7,
      4.1,
      3.5
    );
  });

  // =========================================================================
  // SLIDE 4: RINGKASAN 8 FITUR UTAMA
  // =========================================================================
  doc.addPage();
  drawSlideChrome(
    doc,
    4,
    'Fungsi Fitur Aplikasi',
    '8 Fitur Utama Homyx Warga untuk Operasional Lingkungan',
    'Seluruh kebutuhan administrasi, keuangan, persuratan, dan keamanan warga terintegrasi dalam satu portal.',
    logoDataUrl
  );

  const features = [
    {
      num: '01',
      name: 'Beranda & Pengumuman',
      desc: 'Papan informasi digital RT/RW, pengumuman kerja bakti/rapat, jadwal kegiatan, dan nomor kontak darurat lingkungan.',
    },
    {
      num: '02',
      name: 'Iuran & Tagihan Per KK',
      desc: 'Pembuatan tagihan rutin atau insidental per No. KK, unggah bukti transfer warga, dan status lunas yang rapi.',
    },
    {
      num: '03',
      name: 'Kas Transparan RT/RW',
      desc: 'Pencatatan otomatis pemasukan iuran, input pengeluaran beserta foto nota, serta saldo akhir terbuka bagi warga.',
    },
    {
      num: '04',
      name: 'Surat Pengantar Digital',
      desc: 'Pengajuan surat domisili, KTP, SKCK, atau usaha langsung dari HP dengan nomor surat & kop resmi RT/RW.',
    },
    {
      num: '05',
      name: 'Data Warga & Impor Excel',
      desc: 'Database kependudukan lengkap per blok rumah & No. KK, dilengkapi fitur impor Excel agar input awal cepat.',
    },
    {
      num: '06',
      name: 'Tombol Darurat (SOS)',
      desc: 'Sinyal darurat untuk pencurian, kebakaran, atau medis yang langsung menampilkan alamat pelapor ke Pengurus & Satpam.',
    },
    {
      num: '07',
      name: 'Pantauan CCTV Lingkungan',
      desc: 'Menghubungkan tautan kamera CCTV gerbang & jalan lingkungan agar mudah dipantau sesuai hak akses peran.',
    },
    {
      num: '08',
      name: 'Keamanan Akun & Bantuan',
      desc: 'Ganti PIN mandiri, Lupa PIN Email, Reset PIN oleh Pengurus, Pusat Panduan (FAQ), dan kontrol Hapus Akun.',
    },
  ];

  features.forEach((f, idx) => {
    const col = idx % 4;
    const row = Math.floor(idx / 4);
    const x = 16 + col * 67.2;
    const y = 39 + row * 56;
    const w = 63.2;
    const h = 51;

    drawRoundedBox(doc, x, y, w, h, 3.8, COLORS.white, COLORS.slate200, 0.45);
    drawRoundedBox(doc, x + 4.5, y + 5, 10, 7.5, 2, COLORS.emeraldSoft, COLORS.emeraldBorder, 0.3);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    setText(doc, COLORS.emerald);
    doc.text(f.num, x + 7.2, y + 10.1);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    setText(doc, COLORS.slate900);
    const titleLines = doc.splitTextToSize(f.name, w - 9);
    doc.text(titleLines, x + 4.5, y + 19);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.3);
    setText(doc, COLORS.slate700);
    const descLines = doc.splitTextToSize(f.desc, w - 9);
    doc.text(descLines, x + 4.5, y + 26 + (titleLines.length > 1 ? 4 : 0));
  });

  // =========================================================================
  // SLIDE 5: CARA PAKAI WARGA - LOGIN & AWAL
  // =========================================================================
  doc.addPage();
  drawSlideChrome(
    doc,
    5,
    'Panduan Warga (Bagian 1)',
    'Cara Masuk & Pengaturan Awal bagi Warga',
    'Warga dapat langsung masuk menggunakan Nomor HP atau Email yang telah didaftarkan oleh Pengurus RT/RW.',
    logoDataUrl
  );

  const wargaSteps = [
    {
      step: 'LANGKAH 1',
      title: 'Buka Web & Pasang PWA',
      body: 'Buka https://warga.homyx.id di browser Chrome/Safari HP. Pasang langsung sebagai aplikasi web (PWA) lewat menu "Tambahkan ke Layar Utama / Install App", lalu klik Masuk.',
    },
    {
      step: 'LANGKAH 2',
      title: 'Masuk dengan HP / Email',
      body: 'Pilih tab Nomor HP atau Email. Masukkan Nomor HP aktif (misal 0812xxxx) beserta PIN awal default: 123456, atau masuk memakai Akun Google terdaftar.',
    },
    {
      step: 'LANGKAH 3',
      title: 'Segera Ganti PIN Pribadi',
      body: 'Demi keamanan akun, klik ikon Profil di pojok kanan atas layar, pilih menu Ganti PIN, lalu buat PIN 6 digit baru yang hanya Anda ketahui.',
    },
    {
      step: 'LANGKAH 4',
      title: 'Jelajahi Menu Aplikasi',
      body: 'Gunakan tombol Menu di pojok kiri atas (pada HP) atau bilah samping kiri (pada komputer) untuk membuka Beranda, Iuran, Kas, Surat, dan CCTV.',
    },
  ];

  wargaSteps.forEach((s, idx) => {
    const x = 16 + idx * 67.5;
    const w = 60.5;
    drawRoundedBox(doc, x, 41, w, 74, 4, COLORS.white, COLORS.emeraldBorder, 0.5);
    drawBadge(doc, x + 5, 46.5, s.step, COLORS.emerald, COLORS.white);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    setText(doc, COLORS.slate900);
    const tLines = doc.splitTextToSize(s.title, w - 10);
    doc.text(tLines, x + 5, 60.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.8);
    setText(doc, COLORS.slate700);
    const bLines = doc.splitTextToSize(s.body, w - 10);
    doc.text(bLines, x + 5, 72);

    if (idx < wargaSteps.length - 1) {
      drawStepArrow(doc, x + w + 0.8, 77);
    }
  });

  // Info callout bottom: Lupa PIN
  drawRoundedBox(doc, 16, 122, 265, 26, 4, COLORS.emeraldSoft, COLORS.emeraldBorder, 0.5);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  setText(doc, COLORS.emeraldDark);
  doc.text('Bagaimana Jika Warga Lupa PIN atau Ganti Nomor HP?', 23, 130.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.9);
  setText(doc, COLORS.slate700);
  const lupaLines = doc.splitTextToSize(
    '1) Untuk akun Email: klik tautan "Lupa PIN?" di halaman masuk, lalu buka email untuk membuat PIN baru secara mandiri.   2) Untuk akun Nomor HP: hubungi Pengurus RT/RW setempat untuk dilakukan Reset PIN atau Pembaruan Kontak — PIN lama otomatis nonaktif dan seluruh riwayat iuran keluarga tetap aman.',
    250
  );
  doc.text(lupaLines, 23, 137);

  // =========================================================================
  // SLIDE 6: CARA PAKAI WARGA - IURAN, KAS & SURAT
  // =========================================================================
  doc.addPage();
  drawSlideChrome(
    doc,
    6,
    'Panduan Warga (Bagian 2)',
    'Cara Bayar Iuran, Cek Kas & Ajukan Surat Pengantar',
    'Tiga aktivitas paling sering dilakukan warga kini selesai dalam hitungan menit dari ponsel.',
    logoDataUrl
  );

  const wargaWorkflows = [
    {
      tag: 'MENU IURAN',
      title: 'Bayar & Unggah Bukti Iuran',
      accent: COLORS.emerald,
      soft: COLORS.emeraldSoft,
      border: COLORS.emeraldBorder,
      steps: [
        'Buka menu Iuran untuk melihat daftar tagihan bulanan atau insidental milik No. KK Anda.',
        'Salin nomor rekening bank atau scan QRIS resmi milik RT/RW yang tampil di layar.',
        'Lakukan transfer seperti biasa lewat m-Banking atau e-Wallet Anda.',
        'Klik tombol Unggah Bukti Bayar, pilih foto struk transfer, lalu kirim.',
        'Status berubah menjadi Menunggu Verifikasi, lalu otomatis Lunas setelah dicek Bendahara.',
      ],
    },
    {
      tag: 'MENU KAS RT/RW',
      title: 'Pantau Laporan Kas Transparan',
      accent: COLORS.blueDark,
      soft: COLORS.blueSoft,
      border: COLORS.blueBorder,
      steps: [
        'Buka menu Kas RT/RW kapan saja untuk memantau kondisi keuangan lingkungan.',
        'Lihat ringkasan Total Pemasukan, Total Pengeluaran, dan Saldo Akhir kas lingkungan.',
        'Telusuri riwayat transaksi lengkap dengan tanggal, kategori, keterangan, dan foto nota belanja.',
        'Gunakan filter bulan/periode untuk meninjau laporan keuangan secara terbuka bersama warga.',
      ],
    },
    {
      tag: 'MENU SURAT',
      title: 'Ajukan Surat Pengantar Online',
      accent: COLORS.amberDark,
      soft: COLORS.amberSoft,
      border: COLORS.amberBorder,
      steps: [
        'Buka menu Surat Pengantar lalu klik tombol Ajukan Surat Baru.',
        'Pilih jenis keperluan (Domisili, Pengantar KTP/KK, SKCK, Usaha, Nikah, atau lainnya).',
        'Isi catatan tambahan dan unggah foto dokumen pendukung jika diminta.',
        'Pantau status permohonan secara langsung. Setelah disetujui Ketua RT, surat siap dicetak atau disimpan.',
      ],
    },
  ];

  wargaWorkflows.forEach((wf, idx) => {
    const x = 16 + idx * 90;
    const w = 85;
    drawRoundedBox(doc, x, 39, w, 108, 4, COLORS.white, wf.border, 0.55);
    drawRoundedBox(doc, x, 39, w, 21, 4, wf.soft);
    doc.rect(x, 56, w, 4, 'F');

    drawBadge(doc, x + 5, 43, wf.tag, wf.accent, COLORS.white);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    setText(doc, COLORS.slate900);
    doc.text(wf.title, x + 5, 55.8);

    let sy = 67.5;
    wf.steps.forEach((st, sIdx) => {
      drawRoundedBox(doc, x + 5, sy - 3.6, 5.4, 5.2, 1.5, wf.soft);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.8);
      setText(doc, wf.accent);
      doc.text(String(sIdx + 1), x + 6.8, sy + 0.1);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.4);
      setText(doc, COLORS.slate700);
      const lines = doc.splitTextToSize(st, w - 16.5);
      doc.text(lines, x + 12.2, sy);
      sy += lines.length * 3.9 + 2.8;
    });
  });

  // =========================================================================
  // SLIDE 7: CARA PAKAI WARGA - KEAMANAN SOS, CCTV & PRIVASI
  // =========================================================================
  doc.addPage();
  drawSlideChrome(
    doc,
    7,
    'Panduan Warga (Bagian 3)',
    'Fitur Keamanan Lingkungan (SOS & CCTV) serta Privasi Data',
    'Perlindungan lingkungan lebih sigap dengan tetap menjaga kerahasiaan data pribadi setiap keluarga.',
    logoDataUrl
  );

  // Left card: SOS & CCTV
  drawRoundedBox(doc, 16, 39, 130, 108, 4, COLORS.white, COLORS.roseBorder, 0.55);
  drawBadge(doc, 22, 45, 'DARURAT & KEAMANAN', COLORS.roseDark, COLORS.white);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  setText(doc, COLORS.slate900);
  doc.text('Tombol Darurat SOS & CCTV', 22, 58.5);

  drawBulletList(
    doc,
    [
      {
        title: 'Cara Mengaktifkan Darurat SOS',
        text: 'Tekan tombol merah SOS yang selalu tersedia di layar aplikasi, pilih kategori darurat (Keamanan/Pencurian, Kebakaran, Medis/Ambulans, atau Bencana), lalu konfirmasi kirim.',
      },
      {
        title: 'Respon Cepat Pengurus & Satpam',
        text: 'Sinyal langsung memunculkan notifikasi darurat berisi Nama Pelapor, Blok/Nomor Rumah, dan Kategori Bahaya di dashboard Pengurus dan Pos Satpam.',
      },
      {
        title: 'Etika Penting Penggunaan SOS',
        text: 'Gunakan tombol SOS HANYA untuk kondisi darurat nyata. Dilarang menekan SOS untuk uji coba berulang atau candaan (prank).',
      },
      {
        title: 'Pantauan CCTV Lingkungan',
        text: 'Buka menu CCTV untuk memantau titik kamera umum yang disediakan pengurus. Dilarang merekam atau menyebarkan cuplikan CCTV ke luar lingkungan.',
      },
    ],
    22,
    67.5,
    118,
    COLORS.roseDark,
    8.9,
    4.1,
    3.5
  );

  // Right card: Privasi & Hak Warga
  drawRoundedBox(doc, 152, 39, 129, 108, 4, COLORS.white, COLORS.emeraldBorder, 0.55);
  drawBadge(doc, 158, 45, 'PERLINDUNGAN DATA', COLORS.emerald, COLORS.white);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  setText(doc, COLORS.slate900);
  doc.text('Privasi & Kontrol Penuh di Tangan Warga', 158, 58.5);

  drawBulletList(
    doc,
    [
      {
        title: 'Data Khusus Per Lingkungan',
        text: 'Data warga satu perumahan/RT dipisahkan secara ketat dan tidak dapat dilihat oleh lingkungan lain maupun pihak luar.',
      },
      {
        title: 'Akses Terbatas & Dokumen Privat Aman',
        text: 'Warga hanya melihat NIK, No. KK, & iuran keluarganya sendiri. Lampiran dokumen disimpan di penyimpanan privat yang aman dan dibuka lewat tautan aman khusus akun berwenang.',
      },
      {
        title: 'Bebas Iklan & Pelacak',
        text: 'Homyx Warga tidak menampilkan iklan pihak ketiga dan tidak pernah memperjualbelikan data warga kepada pihak mana pun.',
      },
      {
        title: 'Hak Hapus Akun Mandiri',
        text: 'Jika pindah domisili, warga dapat mengajukan atau melakukan penghapusan akun langsung melalui menu Hapus Akun sesuai UU PDP.',
      },
    ],
    158,
    67.5,
    117,
    COLORS.emerald,
    8.9,
    4.1,
    3.5
  );

  // =========================================================================
  // SLIDE 8: CARA PAKAI PENGURUS - SETUP AWAL
  // =========================================================================
  doc.addPage();
  drawSlideChrome(
    doc,
    8,
    'Panduan Pengurus RT/RW (Bagian 1)',
    'Langkah Persiapan Awal Lingkungan di Homyx Warga',
    'Pengurus dapat menyiapkan lingkungan digital dari nol hingga siap dipakai warga kurang dari 15 menit.',
    logoDataUrl
  );

  const setupSteps = [
    {
      step: 'TAHAP 1',
      title: 'Daftarkan Lingkungan',
      body: 'Buka https://warga.homyx.id, klik Daftar Lingkungan Baru. Isi nama perumahan/RT/RW, alamat, serta akun Pengurus utama (Email/HP & PIN).',
    },
    {
      step: 'TAHAP 2',
      title: 'Lengkapi Pengaturan RT',
      body: 'Masuk menu Pengaturan untuk mengisi kop surat resmi RT/RW, nomor rekening bank/QRIS iuran, nominal iuran rutin, dan nomor telepon darurat.',
    },
    {
      step: 'TAHAP 3',
      title: 'Input / Impor Data Warga',
      body: 'Buka menu Data Warga. Tambah warga satu per satu atau klik Impor Excel menggunakan template tersedia (Nama, No. KK, Blok Rumah, No. HP).',
    },
    {
      step: 'TAHAP 4',
      title: 'Sosialisasi ke Warga',
      body: 'Bagikan tautan https://warga.homyx.id ke grup WA warga. Warga cukup buka di browser lalu pilih "Tambahkan ke Layar Utama / Install App" (PWA) dan login No. HP/Email + PIN awal 123456.',
    },
  ];

  setupSteps.forEach((s, idx) => {
    const x = 16 + idx * 67.5;
    const w = 60.5;
    drawRoundedBox(doc, x, 41, w, 74, 4, COLORS.white, COLORS.emeraldBorder, 0.5);
    drawBadge(doc, x + 5, 46.5, s.step, COLORS.emeraldDark, COLORS.white);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    setText(doc, COLORS.slate900);
    const tLines = doc.splitTextToSize(s.title, w - 10);
    doc.text(tLines, x + 5, 60.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.8);
    setText(doc, COLORS.slate700);
    const bLines = doc.splitTextToSize(s.body, w - 10);
    doc.text(bLines, x + 5, 72);

    if (idx < setupSteps.length - 1) {
      drawStepArrow(doc, x + w + 0.8, 77);
    }
  });

  // Tip box bottom
  drawRoundedBox(doc, 16, 122, 265, 26, 4, COLORS.amberSoft, COLORS.amberBorder, 0.5);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  setText(doc, COLORS.amberDark);
  doc.text('Tips Cepat untuk Pengurus Saat Migrasi Awal', 23, 130.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.9);
  setText(doc, COLORS.slate700);
  const tipLines = doc.splitTextToSize(
    'Gunakan fitur Impor Excel di menu Data Warga agar data puluhan hingga ratusan KK masuk sekaligus dalam beberapa detik. Pastikan kolom No. KK seragam untuk satu rumah agar tagihan iuran dihitung tepat 1 kali per Kepala Keluarga.',
    250
  );
  doc.text(tipLines, 23, 137);

  // =========================================================================
  // SLIDE 9: CARA PAKAI PENGURUS - OPERASIONAL BULANAN
  // =========================================================================
  doc.addPage();
  drawSlideChrome(
    doc,
    9,
    'Panduan Pengurus RT/RW (Bagian 2)',
    'Operasional Bulanan: Iuran, Buku Kas & Persuratan',
    'Alur kerja ringkas bagi Bendahara, Sekretaris, dan Ketua RT dalam melayani warga setiap bulan.',
    logoDataUrl
  );

  const pengurusOps = [
    {
      tag: 'BENDAHARA · IURAN',
      title: 'Kelola Tagihan & Verifikasi',
      accent: COLORS.emerald,
      soft: COLORS.emeraldSoft,
      border: COLORS.emeraldBorder,
      items: [
        { title: 'Terbitkan Tagihan Massal', text: 'Setiap awal bulan, klik buat tagihan massal untuk menerbitkan tagihan rutin otomatis ke seluruh No. KK aktif.' },
        { title: 'Cek & Verifikasi Bukti Bayar', text: 'Buka daftar pembayaran berstatus Menunggu Verifikasi, cocokkan foto transfer dengan mutasi rekening RT, lalu klik Setujui.' },
        { title: 'Pantau Tunggakan Rapi', text: 'Filter warga yang Lunas atau Belum Bayar dengan cepat tanpa perlu rekap ulang di kertas/Excel.' },
      ],
    },
    {
      tag: 'BENDAHARA · KAS',
      title: 'Pembukuan Kas Transparan',
      accent: COLORS.blueDark,
      soft: COLORS.blueSoft,
      border: COLORS.blueBorder,
      items: [
        { title: 'Pemasukan Tercatat Otomatis', text: 'Setiap iuran yang disetujui otomatis menambah pemasukan kas (plus dukungan catat pemasukan lain/donasi).' },
        { title: 'Input Pengeluaran & Nota', text: 'Catat belanja operasional (sampah, listrik pos, gaji satpam, perawatan) lengkap dengan foto kwitansi.' },
        { title: 'Laporan Siap Rapat Warga', text: 'Saldo kas dan rincian mutasi bulanan otomatis terupdate dan siap dipaparkan saat rapat warga.' },
      ],
    },
    {
      tag: 'SEKRETARIS / KETUA RT',
      title: 'Surat Pengantar & Info',
      accent: COLORS.amberDark,
      soft: COLORS.amberSoft,
      border: COLORS.amberBorder,
      items: [
        { title: 'Proses Surat dari HP', text: 'Tinjau permohonan surat masuk, cek identitas warga otomatis dari database, lalu klik Setujui atau Tolak dengan catatan.' },
        { title: 'Cetak Surat Berkop Resmi', text: 'Surat yang disetujui langsung memiliki format resmi, nomor surat urut, dan siap dicetak/disimpan sebagai PDF.' },
        { title: 'Publikasi Pengumuman', text: 'Pasang pengumuman kegiatan, jadwal ronda, atau info penting di Beranda agar tidak tenggelam di grup chat.' },
      ],
    },
  ];

  pengurusOps.forEach((op, idx) => {
    const x = 16 + idx * 90;
    const w = 85;
    drawRoundedBox(doc, x, 39, w, 108, 4, COLORS.white, op.border, 0.55);
    drawRoundedBox(doc, x, 39, w, 21, 4, op.soft);
    doc.rect(x, 56, w, 4, 'F');

    drawBadge(doc, x + 5, 43, op.tag, op.accent, COLORS.white);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.8);
    setText(doc, COLORS.slate900);
    doc.text(op.title, x + 5, 55.8);

    drawBulletList(doc, op.items, x + 4.5, 67, w - 9, op.accent, 8.6, 3.9, 3.4);
  });

  // =========================================================================
  // SLIDE 10: CARA PAKAI PENGURUS - AKUN WARGA & KEAMANAN
  // =========================================================================
  doc.addPage();
  drawSlideChrome(
    doc,
    10,
    'Panduan Pengurus RT/RW (Bagian 3)',
    'Reset PIN Warga, Ganti Kontak & Kontrol Keamanan',
    'Pengurus dibekali alat bantu mandiri untuk menangani kendala login warga serta pengawasan lingkungan.',
    logoDataUrl
  );

  // Left panel: Reset PIN & Ganti Kontak (1 menu)
  drawRoundedBox(doc, 16, 39, 130, 108, 4, COLORS.white, COLORS.emeraldBorder, 0.55);
  drawBadge(doc, 22, 45, 'MENU DATA WARGA', COLORS.emerald, COLORS.white);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12.8);
  setText(doc, COLORS.slate900);
  doc.text('1 Tombol Praktis: Reset PIN / Kontak', 22, 58.2);

  drawRoundedBox(doc, 22, 63.5, 118, 36, 3, COLORS.emeraldSoft, COLORS.emeraldBorder, 0.35);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  setText(doc, COLORS.emeraldDark);
  doc.text('Tab 1: Reset PIN (Warga Lupa PIN)', 26.5, 70.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  setText(doc, COLORS.slate700);
  const tab1 = doc.splitTextToSize(
    'Klik tombol Reset PIN / Kontak pada baris warga, pilih Tab Reset PIN, lalu buat PIN sementara baru. PIN lama otomatis hangus dan warga dapat langsung login ulang tanpa kehilangan riwayat iuran.',
    109
  );
  doc.text(tab1, 26.5, 76.2);

  drawRoundedBox(doc, 22, 104, 118, 37, 3, COLORS.slate50, COLORS.slate200, 0.35);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  setText(doc, COLORS.slate900);
  doc.text('Tab 2: Ganti HP / Email (Migrasi Kontak)', 26.5, 111);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  setText(doc, COLORS.slate700);
  const tab2 = doc.splitTextToSize(
    'Jika warga berganti nomor WhatsApp atau pindah metode login ke Email, pilih Tab Ganti HP / Email. Sistem memperbarui akses login warga sambil mempertahankan data rumah dan catatan KK.',
    109
  );
  doc.text(tab2, 26.5, 116.7);

  // Right panel: Keamanan, Satpam, CCTV, Log Aktivitas
  drawRoundedBox(doc, 152, 39, 129, 108, 4, COLORS.white, COLORS.slate200, 0.55);
  drawBadge(doc, 158, 45, 'KEAMANAN & AUDIT', COLORS.slate900, COLORS.white);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12.8);
  setText(doc, COLORS.slate900);
  doc.text('Pengawasan Lingkungan & Audit Pengurus', 158, 58.2);

  drawBulletList(
    doc,
    [
      {
        title: 'Kelola Akun Satpam / Keamanan',
        text: 'Daftarkan petugas keamanan dengan peran Satpam di Data Warga agar mereka dapat menerima sinyal SOS dan melihat direktori nomor rumah.',
      },
      {
        title: 'Tambahkan Tautan CCTV Lingkungan',
        text: 'Masukkan URL kamera CCTV pos gerbang atau titik strategis di menu CCTV dan tentukan aksesnya bagi warga/satpam.',
      },
      {
        title: 'Respon Cepat Laporan SOS',
        text: 'Saat sinyal SOS aktif, koordinasikan penanganan bersama satpam lalu tandai status Selesai setelah situasi aman terkendali.',
      },
      {
        title: 'Rekam Jejak Log Aktivitas',
        text: 'Seluruh aksi penting pengurus (verifikasi iuran, reset PIN, perubahan data) tercatat di Log Aktivitas untuk transparansi kepengurusan.',
      },
    ],
    158,
    67.5,
    117,
    COLORS.emerald,
    8.7,
    4.0,
    3.4
  );

  // =========================================================================
  // SLIDE 11: KEAMANAN DATA, TRANSPARANSI & SKEMA BIAYA
  // =========================================================================
  doc.addPage();
  drawSlideChrome(
    doc,
    11,
    'Kepercayaan & Transparansi',
    'Keamanan Dana, Legalitas Resmi & Skema Berlangganan',
    'Poin penting untuk menjawab pertanyaan utama warga saat rapat sosialisasi lingkungan.',
    logoDataUrl
  );

  const trustCards = [
    {
      badge: 'KEUANGAN 100% AMAN',
      title: 'Dana Iuran Langsung ke Rekening RT/RW',
      accent: COLORS.emerald,
      soft: COLORS.emeraldSoft,
      border: COLORS.emeraldBorder,
      body: 'Homyx Warga TIDAK pernah menampung, memotong, atau menahan uang iuran warga. Seluruh transfer warga 100% langsung masuk ke rekening bank atau QRIS milik Pengurus Lingkungan setempat tanpa potongan biaya admin per transaksi.',
      footer: 'Rekening/QRIS resmi 100% dikelola pengurus RT/RW.',
    },
    {
      badge: 'LEGALITAS & PRIVASI',
      title: 'Resmi PSE Komdigi & Dokumen Privat Aman',
      accent: COLORS.blueDark,
      soft: COLORS.blueSoft,
      border: COLORS.blueBorder,
      body: 'Terdaftar sebagai PSE Lingkup Privat di Kementerian Komdigi (No. 120800032157600010001). Data terenkripsi aman, khusus terpisah per lingkungan, bebas iklan, dan seluruh dokumen tersimpan di penyimpanan privat yang aman dengan tautan aman khusus akun berwenang.',
      footer: 'Patuh UU PDP · Penyimpanan privat yang aman.',
    },
    {
      badge: 'SKEMA BERLANGGANAN',
      title: 'Gratis 30 Hari · Rp 300/KK/Bln',
      accent: COLORS.amberDark,
      soft: COLORS.amberSoft,
      border: COLORS.amberBorder,
      body: 'Uji coba gratis 30 hari penuh bagi lingkungan baru. Dilanjutkan Rp 300/KK/bulan atau Rp 3.000/KK/tahun (dihitung per No. KK unik aktif, bukan per orang) dengan pembayaran otomatis via DOKU Virtual Account.',
      footer: 'DOKU Virtual Account otomatis · Semua fitur termasuk.',
    },
  ];

  trustCards.forEach((tc, idx) => {
    const x = 16 + idx * 90;
    const w = 85;
    drawRoundedBox(doc, x, 39, w, 108, 4, COLORS.white, tc.border, 0.55);
    drawBadge(doc, x + 5.5, 45.5, tc.badge, tc.accent, COLORS.white);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    setText(doc, COLORS.slate900);
    const tLines = doc.splitTextToSize(tc.title, w - 11);
    doc.text(tLines, x + 5.5, 60.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    setText(doc, COLORS.slate700);
    const bLines = doc.splitTextToSize(tc.body, w - 11);
    doc.text(bLines, x + 5.5, 76);

    drawRoundedBox(doc, x + 5.5, 126, w - 11, 15, 3, tc.soft, tc.border, 0.3);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    setText(doc, tc.accent);
    const fLines = doc.splitTextToSize(tc.footer, w - 17);
    doc.text(fLines, x + 8.5, 132.5);
  });

  // =========================================================================
  // SLIDE 12: PENUTUP & LANGKAH MULAI BERSAMA
  // =========================================================================
  doc.addPage();
  setFill(doc, COLORS.emeraldDark);
  doc.rect(0, 0, PAGE_W, PAGE_H, 'F');

  // Subtle decorative emerald accents
  setFill(doc, COLORS.emerald);
  doc.circle(272, 26, 48, 'F');
  setFill(doc, [6, 95, 70]);
  doc.circle(26, 152, 42, 'F');

  drawBadge(doc, 18, 22, 'MARI MULAI BERSAMA', [6, 95, 70], COLORS.emeraldBorder, COLORS.emeraldBright);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(25);
  setText(doc, COLORS.white);
  doc.text('Wujudkan Lingkungan yang Lebih', 18, 41);
  doc.text('Rapi, Transparan, dan Aman Bersama Homyx Warga', 18, 52.5);

  // 3 Next-step cards
  const nextSteps = [
    {
      num: '1',
      title: 'Pendataan Awal Warga',
      desc: 'Warga menyerahkan atau memverifikasi Nama, No. KK, Blok Rumah, dan Nomor HP aktif ke Pengurus RT/RW.',
    },
    {
      num: '2',
      title: 'Pasang PWA & Ganti PIN',
      desc: 'Buka https://warga.homyx.id di browser HP lalu pasang langsung sebagai aplikasi web (PWA) lewat "Tambahkan ke Layar Utama / Install App". Login No. HP + PIN awal 123456, lalu ubah PIN pribadi.',
    },
    {
      num: '3',
      title: 'Mulai Gunakan Setiap Bulan',
      desc: 'Nikmati kemudahan bayar iuran, pantau kas transparan, ajukan surat pengantar, dan jaga keamanan lingkungan bersama.',
    },
  ];

  nextSteps.forEach((ns, idx) => {
    const x = 18 + idx * 89;
    const w = 83;
    drawRoundedBox(doc, x, 66, w, 54, 4, COLORS.white);
    drawRoundedBox(doc, x + 6, 72, 10, 10, 3, COLORS.emerald);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    setText(doc, COLORS.white);
    doc.text(ns.num, x + 9.7, 79);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    setText(doc, COLORS.slate900);
    doc.text(ns.title, x + 19.5, 78.8);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.8);
    setText(doc, COLORS.slate700);
    const lines = doc.splitTextToSize(ns.desc, w - 12);
    doc.text(lines, x + 6, 90.5);
  });

  // Contact & Brand Footer Card
  drawRoundedBox(doc, 18, 130, 261, 22, 4, [6, 95, 70], COLORS.emeraldBright, 0.35);

  if (logoDataUrl) {
    drawRoundedBox(doc, 24, 134, 14, 14, 2.5, COLORS.white);
    try {
      doc.addImage(logoDataUrl, 'JPEG', 25.2, 135.2, 11.6, 11.6);
    } catch {
      // ignore
    }
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12.5);
  setText(doc, COLORS.white);
  doc.text('Terima Kasih — Sesi Tanya Jawab', 43, 141);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.1);
  setText(doc, COLORS.emeraldBorder);
  doc.text(
    'PT Homyx Digital Indonesia  |  https://warga.homyx.id  |  halo@homyx.id  |  PSE Komdigi: 120800032157600010001',
    43,
    147.2
  );

  return doc;
}

export const PRESENTATION_PDF_FILENAME = 'Presentasi-Homyx-Warga-Pengurus.pdf';

let cachedHomyxLogoDataUrl: string | undefined;

export async function loadHomyxLogoDataUrl(): Promise<string | undefined> {
  if (cachedHomyxLogoDataUrl) return cachedHomyxLogoDataUrl;
  if (typeof window === 'undefined' || typeof fetch === 'undefined') return undefined;

  try {
    const response = await fetch('/homyx-logo.jpg', { cache: 'force-cache' });
    if (!response.ok) return undefined;
    const blob = await response.blob();
    const dataUrl = await new Promise<string | undefined>((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        resolve(typeof reader.result === 'string' ? reader.result : undefined);
      };
      reader.onerror = () => resolve(undefined);
      reader.readAsDataURL(blob);
    });
    if (dataUrl) {
      cachedHomyxLogoDataUrl = dataUrl;
    }
    return dataUrl;
  } catch {
    return undefined;
  }
}

export async function generateHomyxPresentationPdfDoc(): Promise<jsPDF> {
  const logoDataUrl = await loadHomyxLogoDataUrl();
  return buildHomyxPresentationPdf(logoDataUrl);
}

export async function generateHomyxPresentationPdfBlobUrl(): Promise<string> {
  const doc = await generateHomyxPresentationPdfDoc();
  const blob = doc.output('blob');
  return URL.createObjectURL(blob);
}

export async function downloadHomyxPresentationPdf(): Promise<void> {
  const doc = await generateHomyxPresentationPdfDoc();
  doc.save(PRESENTATION_PDF_FILENAME);
}
