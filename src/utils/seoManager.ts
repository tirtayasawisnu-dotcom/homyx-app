import { PUBLIC_LANDING_FAQS } from '../data/faqSeedData';
import type { PlatformBillingConfig } from '../types/guyub';

export interface RouteSeoOptions {
  pathname: string;
  isAuthenticatedPortal: boolean;
  billingConfig: PlatformBillingConfig;
}

const DEFAULT_TITLE = 'Homyx Warga — Portal Manajemen Warga & RT/RW';
const DEFAULT_DESCRIPTION =
  'Kelola iuran per KK, laporan kas transparan, surat pengantar PDF, CCTV, dan tombol darurat SOS RT/RW serta perumahan dengan Homyx Warga. Coba gratis 30 hari.';

function upsertMetaTag(attr: 'name' | 'property', key: string, content: string): void {
  let el = document.head.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`);
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function upsertCanonicalLink(href: string): void {
  let el = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!el) {
    el = document.createElement('link');
    el.setAttribute('rel', 'canonical');
    document.head.appendChild(el);
  }
  el.setAttribute('href', href);
}

function upsertDynamicJsonLd(payload: Record<string, unknown> | null): void {
  const existing = document.getElementById('homyx-dynamic-jsonld');
  if (!payload) {
    if (existing) existing.remove();
    return;
  }
  let script = existing as HTMLScriptElement | null;
  if (!script) {
    script = document.createElement('script');
    script.id = 'homyx-dynamic-jsonld';
    script.type = 'application/ld+json';
    document.head.appendChild(script);
  }
  script.textContent = JSON.stringify(payload);
}

/**
 * Updates page title, canonical URL, OpenGraph/Twitter cards, robots directive,
 * and dynamic Schema.org JSON-LD for the active SPA route without altering app flows.
 */
export function applyRouteSeo({
  pathname,
  isAuthenticatedPortal,
  billingConfig,
}: RouteSeoOptions): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  const origin = window.location.origin;
  const normalizedPath = pathname === '/' ? '/' : pathname.replace(/\/+$/, '');
  const canonicalUrl = `${origin}${normalizedPath}`;
  const adminEmail = (billingConfig.email_admin_pusat || '').trim() || 'halo@homyx.id';

  document.documentElement.lang = 'id';
  upsertCanonicalLink(canonicalUrl);
  upsertMetaTag('property', 'og:url', canonicalUrl);

  if (normalizedPath === '/privacy-policy') {
    const title = 'Kebijakan Privasi Homyx Warga — Perlindungan Data UU PDP';
    const desc =
      'Pelajari bagaimana Homyx Warga melindungi dan menjaga data pribadi warga serta pengurus RT/RW sesuai UU PDP No. 27 Tahun 2022.';
    document.title = title;
    upsertMetaTag('name', 'description', desc);
    upsertMetaTag('name', 'robots', 'index, follow');
    upsertMetaTag('property', 'og:title', title);
    upsertMetaTag('property', 'og:description', desc);
    upsertMetaTag('name', 'twitter:title', title);
    upsertMetaTag('name', 'twitter:description', desc);
    upsertDynamicJsonLd({
      '@context': 'https://schema.org',
      '@type': 'WebPage',
      name: title,
      description: desc,
      url: canonicalUrl,
      inLanguage: 'id',
      publisher: {
        '@type': 'Organization',
        name: 'PT Homyx Digital Indonesia',
        logo: `${origin}/homyx-logo.jpg`,
        email: adminEmail,
      },
    });
    return;
  }

  if (normalizedPath === '/terms-of-service') {
    const title = 'Syarat & Ketentuan Layanan Homyx Warga — RT/RW & Perumahan';
    const desc =
      'Ketentuan pendaftaran lingkungan, biaya langganan per No. KK, masa tenggang 7 hari, batasan tanggung jawab iuran, dan etika fitur darurat SOS Homyx Warga.';
    document.title = title;
    upsertMetaTag('name', 'description', desc);
    upsertMetaTag('name', 'robots', 'index, follow');
    upsertMetaTag('property', 'og:title', title);
    upsertMetaTag('property', 'og:description', desc);
    upsertMetaTag('name', 'twitter:title', title);
    upsertMetaTag('name', 'twitter:description', desc);
    upsertDynamicJsonLd({
      '@context': 'https://schema.org',
      '@type': 'WebPage',
      name: title,
      description: desc,
      url: canonicalUrl,
      inLanguage: 'id',
      publisher: {
        '@type': 'Organization',
        name: 'PT Homyx Digital Indonesia',
        logo: `${origin}/homyx-logo.jpg`,
        email: adminEmail,
      },
    });
    return;
  }

  if (normalizedPath === '/hapus-akun' || normalizedPath === '/delete-account') {
    const title = 'Penghapusan Akun & Data Homyx Warga — Kepatuhan Google Play & UU PDP';
    const desc =
      'Panduan dan formulir resmi penghapusan akun serta data pribadi pengguna aplikasi Homyx Warga (Warga, Pengurus RT/RW, dan Satpam).';
    document.title = title;
    upsertMetaTag('name', 'description', desc);
    upsertMetaTag('name', 'robots', 'index, follow');
    upsertMetaTag('property', 'og:title', title);
    upsertMetaTag('property', 'og:description', desc);
    upsertMetaTag('name', 'twitter:title', title);
    upsertMetaTag('name', 'twitter:description', desc);
    upsertDynamicJsonLd({
      '@context': 'https://schema.org',
      '@type': 'WebPage',
      name: title,
      description: desc,
      url: canonicalUrl,
      inLanguage: 'id',
      publisher: {
        '@type': 'Organization',
        name: 'PT Homyx Digital Indonesia',
        logo: `${origin}/homyx-logo.jpg`,
        email: adminEmail,
      },
    });
    return;
  }

  if (isAuthenticatedPortal) {
    const title = 'Portal Lingkungan — Homyx Warga';
    document.title = title;
    upsertMetaTag('name', 'robots', 'noindex, nofollow');
    upsertDynamicJsonLd(null);
    return;
  }

  // Public Landing Page
  const trialDays = billingConfig.durasi_trial_hari || 30;
  const monthlyFee = billingConfig.harga_per_kk_bulanan ?? 500;
  const landingDesc = `Kelola iuran per KK, laporan kas transparan, surat pengantar PDF, CCTV, dan tombol darurat SOS RT/RW serta perumahan dengan Homyx Warga. Coba gratis ${trialDays} hari.`;

  document.title = DEFAULT_TITLE;
  upsertMetaTag('name', 'description', landingDesc || DEFAULT_DESCRIPTION);
  upsertMetaTag('name', 'robots', 'index, follow');
  upsertMetaTag('property', 'og:title', DEFAULT_TITLE);
  upsertMetaTag('property', 'og:description', landingDesc);
  upsertMetaTag('name', 'twitter:title', DEFAULT_TITLE);
  upsertMetaTag('name', 'twitter:description', landingDesc);

  upsertDynamicJsonLd({
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Organization',
        name: 'PT Homyx Digital Indonesia',
        url: origin,
        logo: `${origin}/homyx-logo.jpg`,
        email: adminEmail,
        areaServed: {
          '@type': 'Country',
          name: 'Indonesia',
        },
      },
      {
        '@type': 'SoftwareApplication',
        name: 'Homyx Warga',
        url: origin,
        applicationCategory: 'BusinessApplication',
        operatingSystem: 'Web',
        inLanguage: 'id',
        description: landingDesc,
        offers: [
          {
            '@type': 'Offer',
            name: `Uji Coba Gratis ${trialDays} Hari`,
            price: '0',
            priceCurrency: 'IDR',
          },
          {
            '@type': 'Offer',
            name: 'Paket Bulanan per KK Aktif',
            price: String(monthlyFee),
            priceCurrency: 'IDR',
          },
        ],
      },
      {
        '@type': 'FAQPage',
        mainEntity: PUBLIC_LANDING_FAQS.map((faq) => ({
          '@type': 'Question',
          name: faq.pertanyaan,
          acceptedAnswer: {
            '@type': 'Answer',
            text: faq.jawaban,
          },
        })),
      },
    ],
  });
}
