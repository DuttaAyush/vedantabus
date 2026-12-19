import { buildPageMetadata } from '@/lib/seo';

export const metadata = buildPageMetadata({
  title: 'Select Seats',
  description: 'Choose your preferred sleeper berth or seat.',
  path: '/select-seats',
  noIndex: true,
});

export default function SelectSeatsLayout({ children }) {
  return children;
}
