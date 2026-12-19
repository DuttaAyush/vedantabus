import { buildPageMetadata } from '@/lib/seo';

export const metadata = buildPageMetadata({
  title: 'Contact & 24/7 Support',
  description:
    'Reach VedantaBus 24/7 concierge support via phone, WhatsApp, or inquiry form for bus reservations, group charters, and tour packages.',
  path: '/contact',
  ogImage: '/images/contact_concierge_bg.jpg',
});

export default function ContactLayout({ children }) {
  return children;
}
