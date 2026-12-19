import { buildPageMetadata } from '@/lib/seo';

export const metadata = buildPageMetadata({
  title: 'Return & Refund Policy',
  description:
    'Review VedantaBus ticket cancellation, date modification, and tour package refund policies.',
  path: '/refund-policy',
});

export default function RefundPolicyLayout({ children }) {
  return children;
}
