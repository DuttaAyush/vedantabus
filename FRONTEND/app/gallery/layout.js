import { buildPageMetadata } from '@/lib/seo';

export const metadata = buildPageMetadata({
  title: 'Fleet & Journey Gallery',
  description:
    'Explore photos of our luxury BharatBenz & Volvo AC sleeper coaches, interiors, spiritual yatras, and curated holiday destinations.',
  path: '/gallery',
});

export default function GalleryLayout({ children }) {
  return children;
}
