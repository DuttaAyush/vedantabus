import { buildPageMetadata } from '@/lib/seo';

export const metadata = buildPageMetadata({
  title: 'Payment Status',
  description: 'Verified payment and reservation status for your VedantaBus booking.',
  path: '/payment/return',
  noIndex: true,
});

export default function PaymentReturnLayout({ children }) {
  return children;
}
