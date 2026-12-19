import { buildPageMetadata } from '@/lib/seo';

export const metadata = buildPageMetadata({
  title: 'Package Checkout',
  description: 'Complete your VedantaBus tour package booking.',
  path: '/packages/checkout',
  noIndex: true,
});

export default function PackageCheckoutLayout({ children }) {
  return children;
}
