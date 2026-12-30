'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

export default function Navbar() {
  const pathname = usePathname();

  const getHref = (hash) => {
    return pathname === '/' ? hash : `/${hash}`;
  };

  return (
    <nav className="hidden xl:flex items-center gap-0.5 2xl:gap-2.5 text-[11px] xl:text-xs 2xl:text-[13px] font-semibold text-white/90 tracking-wide shrink-0">
      {/* 1. Popular Routes */}
      <Link
        className="hover:text-white transition-colors duration-200 py-1 px-1.5 2xl:px-2 flex items-center gap-1 drop-shadow-sm whitespace-nowrap rounded-lg hover:bg-white/10"
        href={getHref('#popularRoutesSection')}
      >
        <span>Popular Routes</span>
      </Link>

      {/* 2. Curated Packages */}
      <Link
        className={`hover:text-white transition-colors duration-200 py-1 px-1.5 2xl:px-2 flex items-center gap-1 drop-shadow-sm whitespace-nowrap rounded-lg hover:bg-white/10 ${
          pathname.startsWith('/packages') ? 'text-brand-scarlet font-bold' : ''
        }`}
        href="/packages"
      >
        <span>Curated Packages</span>
      </Link>

      {/* 3. Bus Gallery */}
      <Link
        className={`hover:text-white transition-colors duration-200 py-1 px-1.5 2xl:px-2 flex items-center gap-1 drop-shadow-sm whitespace-nowrap rounded-lg hover:bg-white/10 ${
          pathname === '/gallery' ? 'text-brand-scarlet font-bold' : ''
        }`}
        href="/gallery"
      >
        <span>Fleet Gallery</span>
      </Link>

      {/* 4. About Us */}
      <Link
        className={`hover:text-white transition-colors duration-200 py-1 px-1.5 2xl:px-2 flex items-center gap-1 drop-shadow-sm whitespace-nowrap rounded-lg hover:bg-white/10 ${
          pathname === '/about' ? 'text-brand-scarlet font-bold' : ''
        }`}
        href="/about"
      >
        <span>About Us</span>
      </Link>

      {/* 4. FAQs */}
      <Link
        className="hover:text-white transition-colors duration-200 py-1 px-1.5 2xl:px-2 flex items-center gap-1 drop-shadow-sm whitespace-nowrap rounded-lg hover:bg-white/10"
        href={getHref('#faqSection')}
      >
        <span>FAQs</span>
      </Link>

      {/* 5. Contact Us */}
      <Link
        className={`hover:text-white transition-colors duration-200 py-1 px-1.5 2xl:px-2 flex items-center gap-1 drop-shadow-sm whitespace-nowrap rounded-lg hover:bg-white/10 ${
          pathname === '/contact' ? 'text-brand-scarlet font-bold' : ''
        }`}
        href="/contact"
      >
        <span>Contact Us</span>
      </Link>
    </nav>
  );
}
