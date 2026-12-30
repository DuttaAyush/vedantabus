'use client';

import React, { useEffect, useState, Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { API_BASE_URL } from '@/lib/api';

function SharedTicketContent() {
  const searchParams = useSearchParams();
  const id = searchParams.get('id') || '';
  const token = searchParams.get('token') || '';

  const [status, setStatus] = useState('downloading'); // 'downloading' | 'ready' | 'error'
  const [errorMsg, setErrorMsg] = useState('');

  const downloadUrl =
    id && token
      ? `${API_BASE_URL}/api/bookings/shared/${encodeURIComponent(id)}/pdf?token=${encodeURIComponent(token)}`
      : '';

  const triggerDownload = async () => {
    if (!downloadUrl) {
      setStatus('error');
      setErrorMsg('Invalid or missing ticket share link.');
      return;
    }
    setStatus('downloading');
    setErrorMsg('');
    try {
      const res = await fetch(downloadUrl);
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data?.message || 'This ticket link is invalid or has expired.');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `VedantaBus-Booking-${id.slice(-8)}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setStatus('ready');
    } catch (err) {
      setStatus('error');
      setErrorMsg(err?.message || 'Unable to download ticket PDF.');
    }
  };

  useEffect(() => {
    triggerDownload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, token]);

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
      <div className="max-w-md w-full bg-white rounded-3xl border border-slate-200 shadow-lg p-7 text-center space-y-5">
        <div className="w-14 h-14 mx-auto rounded-2xl bg-red-50 text-brand-scarlet flex items-center justify-center border border-red-100">
          <span className="material-symbols-outlined text-[30px]">
            {status === 'error' ? 'error' : status === 'ready' ? 'check_circle' : 'downloading'}
          </span>
        </div>

        <div className="space-y-1.5">
          <p className="text-[11px] font-extrabold uppercase tracking-widest text-slate-400">
            VedantaBus E-Ticket &amp; Voucher
          </p>
          <h1 className="text-xl font-serif font-bold text-slate-900">
            {status === 'error'
              ? 'Ticket Link Unavailable'
              : status === 'ready'
              ? 'Your Booking PDF is Ready'
              : 'Preparing Your Booking PDF...'}
          </h1>
          <p className="text-xs text-slate-500">
            {status === 'error'
              ? errorMsg
              : status === 'ready'
              ? `Booking #${id.slice(-8).toUpperCase()} has been downloaded to your device.`
              : 'Your ticket PDF download will start automatically in a moment.'}
          </p>
        </div>

        {status !== 'error' && (
          <button
            type="button"
            onClick={triggerDownload}
            disabled={status === 'downloading'}
            className="w-full py-3 px-4 rounded-xl bg-brand-scarlet hover:bg-brand-hover text-white font-bold text-sm flex items-center justify-center gap-2 shadow-sm cursor-pointer disabled:opacity-60"
          >
            <span className="material-symbols-outlined text-[18px]">download</span>
            <span>{status === 'downloading' ? 'Downloading PDF...' : 'Download Ticket PDF Again'}</span>
          </button>
        )}

        <Link
          href="/"
          className="inline-flex items-center justify-center gap-1.5 text-xs font-bold text-slate-600 hover:text-slate-900 pt-1"
        >
          <span className="material-symbols-outlined text-[15px]">arrow_back</span>
          <span>Visit VedantaBus Home</span>
        </Link>
      </div>
    </div>
  );
}

export default function SharedTicketPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-slate-50 flex items-center justify-center text-sm text-slate-500">
          Loading ticket...
        </div>
      }
    >
      <SharedTicketContent />
    </Suspense>
  );
}
