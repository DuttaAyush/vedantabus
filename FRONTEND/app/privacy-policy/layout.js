import { buildPageMetadata } from '@/lib/seo';

export const metadata = buildPageMetadata({
  title: 'Privacy Policy',
  description:
    'Read the VedantaBus privacy policy detailing how we collect, protect, and use passenger and booking information.',
  path: '/privacy-policy',
});

export default function PrivacyPolicyLayout({ children }) {
  return children;
}
