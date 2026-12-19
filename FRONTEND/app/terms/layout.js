import { buildPageMetadata } from '@/lib/seo';

export const metadata = buildPageMetadata({
  title: 'Terms & Conditions',
  description:
    'Read the terms and conditions governing VedantaBus sleeper coach bookings, boarding rules, and curated tour packages.',
  path: '/terms',
});

export default function TermsLayout({ children }) {
  return children;
}
