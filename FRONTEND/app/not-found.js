import Link from 'next/link';
import Header from '@/components/site/Header';
import Footer from '@/components/site/Footer';

export const metadata = {
  title: 'Page Not Found',
  description: 'The requested page could not be found on VedantaBus.',
  robots: { index: false, follow: false },
};

export default function NotFound() {
  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      <Header />
      <main className="flex-1 flex items-center justify-center px-4 py-16">
        <div className="max-w-lg w-full bg-white rounded-3xl border border-slate-200 shadow-sm p-8 sm:p-10 text-center space-y-5">
          <div className="mx-auto w-16 h-16 rounded-2xl bg-red-50 border border-red-200 text-brand-scarlet flex items-center justify-center">
            <span className="material-symbols-outlined text-[34px]">wrong_location</span>
          </div>
          <div className="space-y-2">
            <p className="text-xs font-extrabold uppercase tracking-widest text-brand-scarlet">404 • Route Not Found</p>
            <h1 className="text-2xl sm:text-3xl font-serif font-bold text-slate-900">
              We couldn&apos;t find this stop
            </h1>
            <p className="text-sm text-slate-600">
              The page or link you followed may have moved or is no longer available. Let&apos;s get you back on track.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <Link
              href="/"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-brand-scarlet hover:bg-brand-hover text-white text-xs font-bold uppercase tracking-wider transition-colors"
            >
              <span className="material-symbols-outlined text-[16px]">home</span>
              <span>Back to Home</span>
            </Link>
            <Link
              href="/packages"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold uppercase tracking-wider transition-colors"
            >
              <span className="material-symbols-outlined text-[16px]">luggage</span>
              <span>Browse Packages</span>
            </Link>
            <Link
              href="/contact"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold uppercase tracking-wider transition-colors"
            >
              <span className="material-symbols-outlined text-[16px]">support_agent</span>
              <span>Contact Support</span>
            </Link>
          </div>
        </div>
      </main>
      <Footer />
    </div>
  );
}
