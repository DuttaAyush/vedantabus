import { buildPageMetadata } from '@/lib/seo';

export const metadata = buildPageMetadata({
  title: 'My Profile & Bookings',
  description: 'Manage your VedantaBus bookings and traveller profile.',
  path: '/profile',
  noIndex: true,
});

export default function ProfileLayout({ children }) {
  return children;
}
