import "./globals.css";
import JsonLd from "@/components/seo/JsonLd";
import { DEFAULT_OG_IMAGE, SITE_NAME, SITE_URL } from "@/lib/seo";

const defaultTitle = "VedantaBus | Luxury Sleeper Buses & Curated Tour Packages";
const defaultDescription =
  "Book luxury BharatBenz & Volvo sleeper coaches, spiritual yatra packages, international holidays, and curated India travel experiences. Direct fleet operator — 0% convenience markup.";

export const metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: defaultTitle,
    template: `%s | ${SITE_NAME}`,
  },
  description: defaultDescription,
  keywords: [
    "VedantaBus",
    "luxury sleeper bus booking",
    "BharatBenz sleeper coach",
    "Volvo AC sleeper bus",
    "spiritual yatra packages",
    "12 Jyotirlinga tour",
    "domestic holiday packages India",
    "international tour packages",
  ],
  alternates: {
    canonical: "/",
  },
  openGraph: {
    title: defaultTitle,
    description: defaultDescription,
    url: "/",
    siteName: SITE_NAME,
    type: "website",
    locale: "en_IN",
    images: [
      {
        url: DEFAULT_OG_IMAGE,
        alt: defaultTitle,
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: defaultTitle,
    description: defaultDescription,
    images: [DEFAULT_OG_IMAGE],
  },
  robots: {
    index: true,
    follow: true,
  },
};

const organizationJsonLd = {
  "@context": "https://schema.org",
  "@type": "TravelAgency",
  name: SITE_NAME,
  legalName: "Vedanta Group Of Companies",
  url: SITE_URL,
  logo: `${SITE_URL}/images/logo.png`,
  image: `${SITE_URL}${DEFAULT_OG_IMAGE}`,
  description: defaultDescription,
  telephone: "+91-8208024895",
  areaServed: "IN",
  contactPoint: {
    "@type": "ContactPoint",
    telephone: "+91-8208024895",
    contactType: "customer service",
    availableLanguage: ["English", "Hindi", "Marathi"],
  },
};

export default function RootLayout({ children }) {
  return (
    <html
      lang="en"
      data-scroll-behavior="smooth"
      className="scroll-smooth"
      style={{
        "--font-inter": "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
        "--font-playfair": "'Playfair Display', Georgia, serif",
        "--font-spiritual": "'Marcellus', 'Cinzel', serif",
      }}
    >
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Cinzel:wght@500;600;700;800&family=DM+Serif+Display&family=Inter:wght@400;500;600;700;800&family=Marcellus&family=Playfair+Display:ital,wght@0,400..800;1,400..800&family=Material+Symbols+Outlined:wght,FILL@100..700,0..1&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="font-sans text-slate-800 antialiased selection:bg-red-600 selection:text-white overflow-x-clip min-h-screen relative">
        <JsonLd data={organizationJsonLd} />
        {children}
      </body>
    </html>
  );
}
