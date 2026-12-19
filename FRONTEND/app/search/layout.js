import { buildPageMetadata } from '@/lib/seo';

export const metadata = buildPageMetadata({
  title: 'Search Buses',
  description: 'Search available VedantaBus sleeper coaches and departure times.',
  path: '/search',
  noIndex: true,
});

export default function SearchLayout({ children }) {
  return children;
}
