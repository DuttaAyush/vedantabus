import { buildPageMetadata } from '@/lib/seo';

export const metadata = buildPageMetadata({
  title: 'About Us',
  description:
    'Learn about VedantaBus (Vedanta Group Of Companies) — direct BharatBenz & Volvo sleeper fleet operator offering 0% markup bus bookings and curated tours.',
  path: '/about',
});

export default function AboutLayout({ children }) {
  return children;
}
