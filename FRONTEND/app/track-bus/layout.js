import { buildPageMetadata } from '@/lib/seo';

export const metadata = buildPageMetadata({
  title: 'Live Bus Tracking',
  description: 'Track your VedantaBus coach live.',
  path: '/track-bus',
  noIndex: true,
});

export default function TrackBusLayout({ children }) {
  return children;
}
