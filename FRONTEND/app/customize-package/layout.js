import { buildPageMetadata } from '@/lib/seo';

export const metadata = buildPageMetadata({
  title: 'Customize Package',
  description: 'Customize your VedantaBus tour package itinerary.',
  path: '/customize-package',
  noIndex: true,
});

export default function CustomizePackageLayout({ children }) {
  return children;
}
