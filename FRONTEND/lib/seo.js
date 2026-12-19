const rawSiteUrl = process.env.NEXT_PUBLIC_SITE_URL;

export const SITE_URL =
  rawSiteUrl && !rawSiteUrl.includes("localhost")
    ? rawSiteUrl.replace(/\/+$/, "")
    : "https://vedantabus.co.in";

export const SITE_NAME = "VedantaBus";
export const DEFAULT_OG_IMAGE = "/images/domestic-hero.jpg";

/**
 * Build standardized Next.js metadata for a route.
 */
export function buildPageMetadata({
  title,
  description,
  path = "/",
  keywords,
  noIndex = false,
  ogImage = DEFAULT_OG_IMAGE,
}) {
  const fullTitle = title.includes(SITE_NAME) ? title : `${title} | ${SITE_NAME}`;

  return {
    title,
    description,
    ...(keywords ? { keywords } : {}),
    alternates: {
      canonical: path,
    },
    openGraph: {
      title: fullTitle,
      description,
      url: path,
      siteName: SITE_NAME,
      type: "website",
      locale: "en_IN",
      images: [
        {
          url: ogImage,
          alt: fullTitle,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: fullTitle,
      description,
      images: [ogImage],
    },
    ...(noIndex
      ? {
          robots: {
            index: false,
            follow: false,
          },
        }
      : {}),
  };
}

/**
 * Build FAQPage JSON-LD structured data from { question, answer } items.
 */
export function buildFaqJsonLd(items) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: items.map((item) => ({
      "@type": "Question",
      name: item.question,
      acceptedAnswer: {
        "@type": "Answer",
        text: item.answer,
      },
    })),
  };
}
