import { SITE_URL } from "@/lib/seo";

export const dynamic = "force-static";

export default function robots() {
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: [
          "/checkout",
          "/packages/checkout",
          "/payment",
          "/payment/return",
          "/select-seats",
          "/profile",
          "/search",
          "/customize-package",
          "/track-bus",
          "/api",
        ],
      },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
