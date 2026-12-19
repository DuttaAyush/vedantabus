import { buildPageMetadata } from '@/lib/seo';

export const metadata = buildPageMetadata({
  title: 'Checkout',
  description: 'Complete your VedantaBus seat reservation.',
  path: '/checkout',
  noIndex: true,
});

export default function CheckoutLayout({ children }) {
  return children;
}
