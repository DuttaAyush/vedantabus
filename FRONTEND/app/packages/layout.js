import { buildPageMetadata } from '@/lib/seo';

export const metadata = buildPageMetadata({
  title: 'All Tour & Holiday Packages',
  description:
    'Browse all VedantaBus curated spiritual yatras, domestic India escapes, and international holiday packages with transparent pricing.',
  path: '/packages',
});

export default function PackagesLayout({ children }) {
  return children;
}
