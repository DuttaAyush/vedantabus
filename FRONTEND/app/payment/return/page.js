'use client';

import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { apiFetch, toUserFriendlyError } from '@/lib/api';
import FareBreakdownTable from '@/components/site/FareBreakdownTable';

function getStatusPresentation(payment, fallbackError) {
  const status = payment?.status;
  if (status === 'SUCCESS') {
    return {
      tone: 'success',
      icon: '✓',
      heading: 'Payment confirmed',
      detail: 'Your booking is confirmed and ready to view in your trips.',
      ctaHref: '/profile',
      ctaLabel: 'View my bookings',
    };
  }
  if (status === 'REFUND_PENDING') {
    const isMismatch = /mismatch/i.test(payment?.providerErrorMessage || '');
    if (isMismatch) {
      return {
        tone: 'failed',
        icon: '!',
        heading: 'Payment verification failed',
        detail:
          'The payment amount or order details returned by HDFC did not match your booking. No booking was confirmed and our team has been notified for review.',
        ctaHref: '/profile',
        ctaLabel: 'Check my bookings',
      };
    }
    return {
      tone: 'pending',
      icon: '!',
      heading: 'Booking not confirmed — Refund pending review',
      detail:
        'Your payment was received after the reservation expired or changed, so no booking was confirmed. Our admin team has been notified for manual refund processing.',
      ctaHref: '/profile',
      ctaLabel: 'Check my bookings',
    };
  }
  if (status === 'REFUNDED') {
    return {
      tone: 'failed',
      icon: '↺',
      heading: 'Payment refunded',
      detail: 'This payment has been refunded by our team to your original payment method.',
      ctaHref: '/profile',
      ctaLabel: 'View my bookings',
    };
  }
  if (['CREATED', 'PENDING'].includes(status)) {
    return {
      tone: 'pending',
      icon: '…',
      heading: 'Payment is being verified',
      detail: 'Please do not pay again. We are waiting for HDFC confirmation.',
      ctaHref: '/profile',
      ctaLabel: 'Check my bookings',
    };
  }
  if (status === 'CANCELLED') {
    return {
      tone: 'failed',
      icon: '×',
      heading: 'Payment cancelled',
      detail: 'You cancelled the payment on HDFC. No booking was confirmed.',
      ctaHref:'/profile',
      // ctaHref: payment?.bookingType === 'PACKAGE' ? '/packages' : '/search',
      ctaLabel: 'Return to bookings',
    };
  }
  if (status === 'EXPIRED') {
    return {
      tone: 'failed',
      icon: '⏱',
      heading: 'Payment session expired',
      detail: 'The 5-minute payment window expired and your hold was released. Please start a new booking.',
      ctaHref: '/profile',
      // ctaHref: payment?.bookingType === 'PACKAGE' ? '/packages' : '/search',
      ctaLabel: 'Start a new booking',
    };
  }
  if (!payment) {
    return {
      tone: 'pending',
      icon: '!',
      heading: 'Unable to verify payment right now',
      detail: fallbackError || 'Please check My Bookings to confirm your ticket status.',
      ctaHref: '/profile',
      // ctaHref: payment?.bookingType === 'PACKAGE' ? '/packages' : '/search',
      ctaLabel: 'Check my bookings',
    };
  }
  return {
    tone: 'failed',
    icon: '!',
    heading: status === 'FAILED' ? 'Payment failed' : 'Payment was not completed',
    detail:
      fallbackError ||
      'No booking was confirmed. You can return to checkout and try again.',
    ctaHref: '/profile',
    ctaLabel: 'Return to bookings',
  };
}

function PaymentReturnContent() {
  const searchParams = useSearchParams();
  const queryPaymentId = searchParams.get('payment_id');
  const queryOrderId = searchParams.get('order_id');
  const [lookup, setLookup] = useState({
    type: queryPaymentId ? 'id' : queryOrderId ? 'order' : '',
    value: queryPaymentId || queryOrderId || '',
  });
  const [state, setState] = useState({ loading: true, payment: null, error: '', verificationTimedOut: false });

  useEffect(() => {
    if (queryPaymentId) {
      setLookup({ type: 'id', value: queryPaymentId });
      return;
    }
    if (queryOrderId) {
      setLookup({ type: 'order', value: queryOrderId });
      return;
    }
    if (typeof window !== 'undefined') {
      const storedId = localStorage.getItem('hdfc_last_payment_id') || '';
      if (storedId) {
        setLookup({ type: 'id', value: storedId });
        return;
      }
    }
    setState({ loading: false, payment: null, error: 'Payment reference is missing.', verificationTimedOut: true });
  }, [queryPaymentId, queryOrderId]);

  useEffect(() => {
    if (!lookup.value) return;
    let active = true;
    let timerId = null;
    let retries = 0;
    const MAX_VERIFY_RETRIES = 3; // ~7.5 seconds across 4 total checks (0s, 2.5s, 5s, 7.5s)
    const POLL_INTERVAL_MS = 2500;

    const endpoint =
      lookup.type === 'order'
        ? `/api/payments/by-order/${encodeURIComponent(lookup.value)}`
        : `/api/payments/${encodeURIComponent(lookup.value)}`;

    const syncUrlParams = (payment) => {
      if (typeof window === 'undefined' || !payment?.id) return;
      const params = new URLSearchParams(window.location.search);
      let changed = false;
      if (params.get('payment_id') !== payment.id) {
        params.set('payment_id', payment.id);
        changed = true;
      }
      if (payment.merchantOrderId && params.get('order_id') !== payment.merchantOrderId) {
        params.set('order_id', payment.merchantOrderId);
        changed = true;
      }
      if (changed) {
        window.history.replaceState(null, '', `${window.location.pathname}?${params.toString()}`);
      }
    };

    const clearTerminalStorage = (finalStatus) => {
      if (typeof window === 'undefined') return;
      if (['SUCCESS', 'FAILED', 'CANCELLED', 'EXPIRED', 'REFUND_PENDING', 'REFUNDED'].includes(finalStatus)) {
        localStorage.removeItem('hdfc_last_payment_id');
        localStorage.removeItem('pending_booking');
        localStorage.removeItem('pending_package');
        try {
          sessionStorage.removeItem('pending_booking');
          sessionStorage.removeItem('pending_package');
          sessionStorage.removeItem('active_checkout_flow');
        } catch {}
      }
    };

    const cancelUnverifiedPayment = async (payment) => {
      try {
        const cancelRes = await apiFetch(`/api/payments/${encodeURIComponent(payment.id)}/cancel`, {
          method: 'POST',
          body: JSON.stringify({
            reason: 'Payment cancelled or not completed on HDFC gateway.',
          }),
        });
        const cancelData = await cancelRes.json().catch(() => ({}));
        if (!active) return;
        const resolved = cancelData?.payment || { ...payment, status: 'CANCELLED' };
        clearTerminalStorage(resolved.status);
        setState({
          loading: false,
          payment: resolved,
          error: resolved.status === 'CANCELLED' ? 'Payment was cancelled before completion.' : '',
          verificationTimedOut: true,
        });
      } catch {
        if (!active) return;
        clearTerminalStorage('CANCELLED');
        setState({
          loading: false,
          payment: { ...payment, status: 'CANCELLED' },
          error: 'Payment was cancelled or could not be verified.',
          verificationTimedOut: true,
        });
      }
    };

    const load = async () => {
      try {
        const response = await apiFetch(endpoint);
        const data = await response.json().catch(() => ({}));
        if (!active) return;

        if (response.status === 401 || response.status === 403) {
          setState({
            loading: false,
            payment: null,
            error: 'Please sign in to your VedantaBus account to view and verify this payment status.',
            verificationTimedOut: true,
          });
          return;
        }

        if (!response.ok || !data.success) {
          setState({
            loading: false,
            payment: null,
            error: toUserFriendlyError(response.status, data.message, 'Unable to verify payment status right now.'),
            verificationTimedOut: true,
          });
          return;
        }

        const p = data.payment;
        syncUrlParams(p);

        const status = p?.status;
        if (['CREATED', 'PENDING'].includes(status)) {
          if (retries < MAX_VERIFY_RETRIES) {
            retries += 1;
            setState({ loading: false, payment: p, error: '', verificationTimedOut: false });
            timerId = window.setTimeout(load, POLL_INTERVAL_MS);
            return;
          }
          setState({ loading: false, payment: p, error: '', verificationTimedOut: false });
          await cancelUnverifiedPayment(p);
          return;
        }

        clearTerminalStorage(status);
        setState({ loading: false, payment: p, error: '', verificationTimedOut: false });
      } catch {
        if (!active) return;
        if (retries < MAX_VERIFY_RETRIES) {
          retries += 1;
          timerId = window.setTimeout(load, POLL_INTERVAL_MS);
          return;
        }
        setState({ loading: false, payment: null, error: 'Unable to verify payment status.', verificationTimedOut: true });
      }
    };

    load();
    return () => {
      active = false;
      if (timerId) window.clearTimeout(timerId);
    };
  }, [lookup.type, lookup.value]);

  const status = state.payment?.status;
  const isProcessing = !state.verificationTimedOut && (state.loading || ['CREATED', 'PENDING'].includes(status));

  if (isProcessing) {
    return (
      <main className="relative min-h-screen bg-slate-100 flex items-center justify-center p-4 overflow-hidden">
        {/* Blurred ticket preview in background */}
        <div
          aria-hidden="true"
          className="w-full max-w-xl rounded-3xl bg-white border border-slate-200 shadow-xl p-6 space-y-5 blur-sm opacity-75 pointer-events-none select-none"
        >
          <div className="flex items-center justify-between border-b border-dashed border-slate-200 pb-4">
            <div>
              <div className="text-[10px] font-bold uppercase tracking-widest text-brand-scarlet">VedantaBus Reservation</div>
              <div className="text-lg font-serif font-bold text-slate-900">
                {state.payment?.bookingType === 'PACKAGE' ? 'Tour Package Voucher' : 'E-Ticket & Boarding Pass'}
              </div>
            </div>
            <span className="px-3 py-1 rounded-full bg-amber-50 text-amber-800 text-xs font-bold border border-amber-200">
              Validating
            </span>
          </div>
          <div className="grid grid-cols-2 gap-4 text-xs">
            <div className="p-3 rounded-2xl bg-slate-50">
              <div className="text-slate-400 font-semibold">Order Reference</div>
              <div className="font-mono font-bold text-slate-900 mt-0.5">
                {state.payment?.merchantOrderId || 'VB-CHECKING...'}
              </div>
            </div>
            <div className="p-3 rounded-2xl bg-slate-50">
              <div className="text-slate-400 font-semibold">Amount</div>
              <div className="font-bold text-slate-900 mt-0.5">
                {state.payment?.amount ? `₹${Number(state.payment.amount).toLocaleString('en-IN')}` : '₹ —'}
              </div>
            </div>
          </div>
          <div className="h-16 rounded-2xl bg-slate-50 border border-dashed border-slate-200" />
        </div>

        {/* Simple centered processing popup */}
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/35 backdrop-blur-[2px] p-4">
          <div className="w-full max-w-sm rounded-3xl bg-white border border-slate-200 shadow-2xl p-7 text-center space-y-4">
            <div className="mx-auto w-12 h-12 rounded-full border-4 border-brand-scarlet/20 border-t-brand-scarlet animate-spin" />
            <div className="space-y-1">
              <h1 className="text-lg font-bold text-slate-900">Checking payment details</h1>
              <p className="text-xs text-slate-500">
                Validating payment with HDFC SmartGateway. Please do not refresh or pay again.
              </p>
            </div>
            {state.payment?.merchantOrderId && (
              <p className="text-[11px] font-mono text-slate-400">Order {state.payment.merchantOrderId}</p>
            )}
          </div>
        </div>
      </main>
    );
  }

  const view = getStatusPresentation(state.payment, state.error);

  if (status === 'SUCCESS' && state.payment) {
    const p = state.payment;
    const isPackage = p.bookingType === 'PACKAGE';
    const booking = isPackage ? p.packageBooking : p.busBooking;
    const trip = booking?.trip;
    const pkg = booking?.package;

    const passengers =
      Array.isArray(booking?.passengerDetails) && booking.passengerDetails.length > 0
        ? booking.passengerDetails
        : isPackage
        ? Array.from({ length: booking?.travelersCount || 1 }).map((_, idx) => ({
            name: idx === 0 ? booking?.user?.name || 'Lead Traveller' : `Traveller ${idx + 1}`,
            age: '',
            gender: '',
            seat: 'Included',
          }))
        : (booking?.seatNumbers || []).map((seat, idx) => ({
            name: idx === 0 ? booking?.user?.name || 'Primary Passenger' : `Passenger ${idx + 1}`,
            age: '',
            gender: '',
            seat,
          }));

    const depTime = trip?.departureDatetime
      ? new Date(trip.departureDatetime).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Kolkata' })
      : '—';
    const depDate = trip?.departureDatetime
      ? new Date(trip.departureDatetime).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })
      : '—';
    const arrTime = trip?.arrivalDatetime
      ? new Date(trip.arrivalDatetime).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Kolkata' })
      : '—';
    const arrDate = trip?.arrivalDatetime
      ? new Date(trip.arrivalDatetime).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })
      : '—';

    return (
      <main className="min-h-screen bg-slate-50 py-8 px-4">
        <div className="max-w-2xl mx-auto space-y-5">
          {/* Confirmation Banner */}
          <div className="rounded-3xl bg-white border border-emerald-200 shadow-sm p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-3.5">
                <div className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-emerald-100 text-emerald-700 text-xl font-bold">
                  ✓
                </div>
                <div>
                  <h1 className="text-xl font-serif font-bold text-slate-900">Payment Successful — Booking Confirmed!</h1>
                  <p className="text-xs text-slate-600 mt-0.5">
                    Payment verified by HDFC SmartGateway
                  </p>
                </div>
              </div>
              <div className="text-left sm:text-right text-xs">
                <div className="text-slate-400 font-semibold">Booking ID</div>
                <div className="font-mono font-bold text-slate-900 text-sm">#{booking?.id || p.id.slice(0, 8)}</div>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-3 border-t border-slate-100 text-xs">
              <div className="rounded-2xl bg-slate-50 px-4 py-2.5">
                <div className="text-slate-400 font-semibold">Order Number</div>
                <div className="font-mono font-bold text-slate-900 mt-0.5">{p.merchantOrderId}</div>
              </div>
              <div className="rounded-2xl bg-slate-50 px-4 py-2.5">
                <div className="text-slate-400 font-semibold">Amount Paid ({p.currency || 'INR'})</div>
                <div className="font-black text-emerald-700 text-sm mt-0.5">
                  ₹{Number(booking?.totalAmount ?? p.amount ?? 0).toLocaleString('en-IN')}
                </div>
              </div>
              <div className="rounded-2xl bg-slate-50 px-4 py-2.5">
                <div className="text-slate-400 font-semibold">HDFC Transaction ID</div>
                <div className="font-mono font-bold text-slate-900 mt-0.5 truncate" title={p.providerTransactionId || p.providerOrderId || p.merchantOrderId}>
                  {p.providerTransactionId || p.providerOrderId || p.merchantOrderId}
                </div>
              </div>
            </div>
          </div>

          {/* Complete Ticket / Voucher */}
          <section className="rounded-3xl bg-white border border-slate-200 shadow-sm overflow-hidden divide-y divide-slate-200">
            <div className="p-6 flex flex-wrap items-center justify-between gap-3 bg-slate-900 text-white">
              <div>
                <div className="text-[10px] font-bold uppercase tracking-widest text-amber-300">
                  VedantaBus Official {isPackage ? 'Tour Voucher' : 'E-Ticket'}
                </div>
                <h2 className="text-lg font-serif font-bold mt-0.5">
                  {isPackage
                    ? pkg?.title || 'Curated Tour Package'
                    : `${trip?.route?.originCity || 'Origin'} → ${trip?.route?.destinationCity || 'Destination'}`}
                </h2>
              </div>
              <span className="px-3 py-1 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 text-xs font-bold">
                CONFIRMED
              </span>
            </div>

            {isPackage ? (
              <div className="p-6 grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
                <div>
                  <div className="text-slate-400 font-semibold">Category</div>
                  <div className="font-bold text-slate-900 mt-0.5">{pkg?.category || 'Tour'}</div>
                </div>
                <div>
                  <div className="text-slate-400 font-semibold">Travel Date</div>
                  <div className="font-bold text-slate-900 mt-0.5">
                    {booking?.travelDate ? new Date(booking.travelDate).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—'}
                  </div>
                </div>
                <div>
                  <div className="text-slate-400 font-semibold">Duration</div>
                  <div className="font-bold text-slate-900 mt-0.5">{pkg?.durationDays ? `${pkg.durationDays} Days` : '—'}</div>
                </div>
                <div>
                  <div className="text-slate-400 font-semibold">Travellers</div>
                  <div className="font-bold text-slate-900 mt-0.5">{booking?.travelersCount || passengers.length}</div>
                </div>
              </div>
            ) : (
              <div className="p-6 grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
                <div>
                  <div className="text-slate-400 font-semibold">Departure</div>
                  <div className="text-lg font-black text-slate-900">{depTime}</div>
                  <div className="font-bold text-slate-800">{trip?.route?.originCity || '—'}</div>
                  <div className="text-brand-scarlet font-semibold">{depDate}</div>
                </div>
                <div>
                  <div className="text-slate-400 font-semibold">Arrival</div>
                  <div className="text-lg font-black text-slate-900">{arrTime}</div>
                  <div className="font-bold text-slate-800">{trip?.route?.destinationCity || '—'}</div>
                  <div className="text-slate-600 font-semibold">{arrDate}</div>
                </div>
                <div>
                  <div className="text-slate-400 font-semibold">Coach &amp; Seats</div>
                  <div className="font-bold text-slate-900 mt-0.5">{trip?.bus?.type || 'AC Coach'}</div>
                  <div className="font-mono text-slate-600">{trip?.bus?.plateNumber || '—'}</div>
                  <div className="font-bold text-emerald-700 mt-1">
                    Seats: {(booking?.seatNumbers || []).join(', ') || '—'}
                  </div>
                </div>
              </div>
            )}

            {/* Complete Passenger / Traveller Table */}
            <div className="p-6 space-y-3">
              <div className="text-xs font-bold uppercase tracking-wider text-slate-700">
                {isPackage ? 'Traveller Details' : 'Passenger Details'} ({passengers.length})
              </div>
              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-left text-xs text-slate-800">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <tr>
                      <th className="py-2.5 px-3">#</th>
                      <th className="py-2.5 px-3">Name</th>
                      <th className="py-2.5 px-3">Age / Gender</th>
                      <th className="py-2.5 px-3">{isPackage ? 'Allocation' : 'Seat'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {passengers.map((pax, idx) => (
                      <tr key={idx}>
                        <td className="py-2.5 px-3">{idx + 1}</td>
                        <td className="py-2.5 px-3 font-semibold">{pax.name || `Passenger ${idx + 1}`}</td>
                        <td className="py-2.5 px-3">
                          {[pax.age ? `${pax.age} Yrs` : '', pax.gender || ''].filter(Boolean).join(' / ') || '—'}
                        </td>
                        <td className="py-2.5 px-3 font-mono font-bold">{pax.seat || 'Included'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* IRCTC-Style Fare Breakdown */}
            <div className="p-6 space-y-3">
              <FareBreakdownTable
                fareBreakdown={booking?.fareBreakdown}
                totalAmount={booking?.totalAmount ?? p.amount}
                seatCount={isPackage ? (booking?.travelersCount || passengers.length) : (booking?.seatNumbers?.length || passengers.length)}
              />
              <div className="text-[11px] text-slate-500 flex flex-wrap justify-between gap-2 pt-1">
                <span>HDFC Txn: <strong className="font-mono">{p.providerTransactionId || p.providerOrderId || p.merchantOrderId}</strong></span>
                {p.paymentMethod && <span>Method: <strong>{p.paymentMethod}</strong></span>}
              </div>
            </div>
          </section>

          <div className="flex flex-wrap items-center justify-center gap-3 print:hidden">
            <button
              type="button"
              onClick={() => window.print()}
              className="px-5 py-3 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold uppercase tracking-wide text-slate-800 cursor-pointer"
            >
              Print / Save Ticket
            </button>
            <Link
              href="/profile"
              className="inline-flex rounded-xl bg-brand-scarlet hover:bg-brand-hover px-5 py-3 text-xs font-bold uppercase tracking-wide text-white"
            >
              View my bookings
            </Link>
          </div>
        </div>
      </main>
    );
  }
  const badgeStyle =
    view.tone === 'success'
      ? 'bg-emerald-100 text-emerald-700'
      : view.tone === 'pending'
      ? 'bg-amber-100 text-amber-700'
      : 'bg-red-100 text-red-700';

  return (
    <main className="min-h-screen bg-slate-50 grid place-items-center p-6">
      <section className="max-w-md w-full rounded-3xl border border-slate-200 bg-white p-8 text-center shadow-sm space-y-4">
        <div className={`mx-auto grid h-14 w-14 place-items-center rounded-full text-2xl ${badgeStyle}`}>{view.icon}</div>
        <h1 className="text-2xl font-bold text-slate-900">{view.heading}</h1>
        <p className="text-sm leading-6 text-slate-600">{view.detail}</p>
        {state.payment && (
          <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 text-left text-xs space-y-2">
            {state.payment.merchantOrderId && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500 font-semibold">Order Number</span>
                <span className="font-mono font-bold text-slate-900">{state.payment.merchantOrderId}</span>
              </div>
            )}
            {state.payment.amount != null && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500 font-semibold">Amount ({state.payment.currency || 'INR'})</span>
                <span className="font-bold text-slate-900">₹{Number(state.payment.amount).toLocaleString('en-IN')}</span>
              </div>
            )}
            {state.payment.providerTransactionId && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500 font-semibold">HDFC Transaction ID</span>
                <span className="font-mono font-bold text-slate-900">{state.payment.providerTransactionId}</span>
              </div>
            )}
            <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-200/80">
              <span className="text-slate-400 font-semibold">Payment Ref</span>
              <span className="font-mono text-slate-500">{state.payment.id}</span>
            </div>
          </div>
        )}
        <Link href={view.ctaHref} className="inline-flex rounded-xl bg-brand-scarlet px-5 py-3 text-xs font-bold uppercase tracking-wide text-white">
          {view.ctaLabel}
        </Link>
      </section>
    </main>
  );
}

export default function PaymentReturnPage() {
  return <Suspense fallback={<main className="min-h-screen grid place-items-center bg-slate-50 p-6"><p className="text-sm font-semibold text-slate-700">Preparing payment verification…</p></main>}><PaymentReturnContent /></Suspense>;
}
