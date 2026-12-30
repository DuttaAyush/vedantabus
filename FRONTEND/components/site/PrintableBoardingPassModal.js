'use client';

import React, { useRef, useState } from 'react';
import FareBreakdownTable from '@/components/site/FareBreakdownTable';
import { apiFetch } from '@/lib/api';

export default function PrintableBoardingPassModal({ isOpen, onClose, ticketData }) {
  const printRef = useRef(null);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [shareCopied, setShareCopied] = useState(false);

  if (!isOpen || !ticketData) return null;

  const {
    id = 'YB-994821',
    bookingId = id,
    status = 'Confirmed',
    operator = 'VedantaBus',
    busType = 'Volvo 9600 Multi-Axle AC Sleeper',
    busPlate = 'MH-12-QZ-8812',
    from = 'Nagpur',
    fromStation = 'Central Hub, Dharampeth',
    to = 'Pune',
    toStation = 'Swargate Lounge, Pune',
    depTime = '20:30',
    depDate = 'Scheduled Journey',
    arrTime = '07:00',
    arrDate = 'Next Morning',
    duration = '10h 30m',
    seats = ['L1'],
    passengers = [],
    totalFare = 850,
    driverName = 'Assigned Fleet Captain',
    driverPhone = 'Shared on departure',
    reportingTime = '30 mins before departure',
    isPackage = false,
    packageTitle = '',
    category = '',
    hotelTier = '',
    transportMode = '',
    travelerCount = 1,
    selectedAddons = [],
    itinerary = null,
    fareBreakdown = null,
    merchantOrderId = null,
    providerTransactionId = null,
    paymentMethod = null,
    paidAt = null,
    isReceipt = false,
    paymentStatus = '',
    rawPaymentStatus = '',
    paymentErrorMessage = '',
  } = ticketData;

  const normalizedPayStatus = String(rawPaymentStatus || '').toUpperCase();
  const isCancelledStatus = normalizedPayStatus === 'CANCELLED' || status === 'Payment Cancelled';
  const isExpiredStatus = normalizedPayStatus === 'EXPIRED' || status === 'Payment Expired';
  const isFailedStatus = normalizedPayStatus === 'FAILED' || status === 'Payment Failed';
  const isUnpaidTerminal = isCancelledStatus || isExpiredStatus || isFailedStatus || status === 'Cancelled';

  const displayPassengers =
    passengers && passengers.length > 0
      ? passengers
      : (Array.isArray(seats) ? seats : [seats]).map((st, idx) => ({
          seat: st,
          name: `Traveller ${idx + 1}`,
          age: '',
          gender: '',
        }));

  const itineraryDays = Array.isArray(itinerary?.days)
    ? itinerary.days
    : Array.isArray(itinerary?.schedule)
    ? itinerary.schedule
    : [];
  const itineraryHighlights = Array.isArray(itinerary?.highlights) ? itinerary.highlights : [];
  const itineraryInclusions = Array.isArray(itinerary?.inclusions) ? itinerary.inclusions : [];

  const hotelLabel =
    hotelTier === '5star'
      ? '5-Star Luxury'
      : hotelTier === '4star'
      ? '4-Star Deluxe'
      : hotelTier === '3star'
      ? '3-Star Standard'
      : 'Standard';

  const vehicleLabel =
    transportMode === 'private-suv'
      ? 'Private Innova Crysta SUV'
      : transportMode === 'private-sedan'
      ? 'Private AC Sedan'
      : busType || 'AC Luxury Coach';

  const fetchPdfBlob = async () => {
    const targetId = String(id || bookingId || '');
    const res = await apiFetch(
      `/api/users/bookings/${encodeURIComponent(targetId)}/pdf?type=${isPackage ? 'package' : 'bus'}`
    );
    if (!res.ok) throw new Error('PDF download failed');
    return res.blob();
  };

  const triggerBlobDownload = (blob, filename) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handlePrint = async () => {
    if (downloadingPdf) return;
    setDownloadingPdf(true);
    try {
      const blob = await fetchPdfBlob();
      const shortId = String(bookingId || id || 'booking').slice(-8);
      triggerBlobDownload(blob, `VedantaBus-${isPackage ? 'Voucher' : 'Ticket'}-${shortId}.pdf`);
    } catch {
      if (typeof window !== 'undefined') window.print();
    } finally {
      setDownloadingPdf(false);
    }
  };

  const handleShare = async () => {
    if (downloadingPdf) return;
    setDownloadingPdf(true);
    try {
      const targetId = String(id || bookingId || '');
      const res = await apiFetch(
        `/api/users/bookings/${encodeURIComponent(targetId)}/share-token?type=${isPackage ? 'package' : 'bus'}`
      );
      const json = res.ok ? await res.json().catch(() => null) : null;
      const sharePath = json?.data?.sharePath;
      if (!sharePath) throw new Error('Share link unavailable');

      const shareUrl = `${window.location.origin}${sharePath}`;
      const shareTitle = isPackage ? `VedantaBus Tour Voucher #${bookingId}` : `VedantaBus Ticket #${bookingId}`;
      const shareText = isPackage
        ? `View & download my VedantaBus package voucher (${packageTitle || to}): ${shareUrl}`
        : `View & download my VedantaBus ticket (${from} → ${to}): ${shareUrl}`;

      if (typeof navigator !== 'undefined' && navigator.share) {
        await navigator.share({ title: shareTitle, text: shareText, url: shareUrl }).catch(() => {});
      } else if (typeof navigator !== 'undefined' && navigator.clipboard) {
        await navigator.clipboard.writeText(shareUrl);
        setShareCopied(true);
        setTimeout(() => setShareCopied(false), 3000);
      }
    } catch {
      // Fallback: download PDF directly if share-token cannot be generated
      await handlePrint();
    } finally {
      setDownloadingPdf(false);
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-slate-900/40 backdrop-blur-xs overflow-x-hidden overflow-y-auto print:p-0 print:bg-white print:static print:overflow-visible"
    >
      <style jsx global>{`
        @media print {
          body * {
            visibility: hidden !important;
          }
          #printable-boarding-pass,
          #printable-boarding-pass * {
            visibility: visible !important;
          }
          #printable-boarding-pass {
            position: absolute !important;
            left: 0 !important;
            top: 0 !important;
            width: 100% !important;
            max-width: 100% !important;
            margin: 0 !important;
            padding: 20px !important;
            box-shadow: none !important;
            border: 1px solid #cbd5e1 !important;
            background: white !important;
            color: black !important;
          }
          .no-print {
            display: none !important;
          }
        }
      `}</style>

      <div
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-3xl my-auto bg-white rounded-2xl shadow-xl border border-slate-200 overflow-hidden flex flex-col max-h-[92vh] print:max-h-none print:border-none print:shadow-none"
      >
        {/* TOP ACTION BAR */}
        <div className="no-print bg-white text-slate-900 px-6 py-3.5 flex items-center justify-between shrink-0 border-b border-slate-200">
          <div className="text-sm font-semibold text-slate-900">
            {isReceipt
              ? `${isUnpaidTerminal ? 'Payment Details' : 'Payment Receipt'} — #${merchantOrderId || bookingId}`
              : `${isPackage ? 'Booking Voucher' : 'Boarding Pass'} — #${bookingId}`}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handlePrint}
              disabled={downloadingPdf}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-brand-scarlet hover:bg-brand-hover text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
            >
              <span className="material-symbols-outlined text-[16px]">download</span>
              <span>{downloadingPdf ? 'Downloading...' : 'Download PDF'}</span>
            </button>

            <button
              type="button"
              onClick={handleShare}
              disabled={downloadingPdf}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold border border-slate-300 cursor-pointer disabled:opacity-60"
            >
              <span className="material-symbols-outlined text-[16px]">{shareCopied ? 'check' : 'share'}</span>
              <span>{shareCopied ? 'Link Copied!' : 'Share'}</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 rounded-full bg-white hover:bg-slate-100 text-slate-600 border border-slate-200 flex items-center justify-center cursor-pointer"
              title="Close"
            >
              <span className="material-symbols-outlined text-[18px]">close</span>
            </button>
          </div>
        </div>

        {/* PLAIN PRINTABLE DOCUMENT */}
        <div className="overflow-y-auto p-5 sm:p-6 space-y-5 bg-white text-slate-900 print:overflow-visible print:p-0">
          <div
            id="printable-boarding-pass"
            ref={printRef}
            className="bg-white rounded-xl border border-slate-300 text-slate-900 text-sm leading-relaxed divide-y divide-slate-200"
          >
            {/* HEADER */}
            <div className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="text-base font-bold text-slate-900">VedantaBus</div>
                <div className="text-xs text-slate-600">{isPackage ? (packageTitle || 'Tour Package Booking') : operator}</div>
              </div>
              <div className="sm:text-right text-xs text-slate-700 space-y-0.5">
                {bookingId && <div>Booking ID: <strong>#{bookingId}</strong></div>}
                {merchantOrderId && <div>Order ID: <strong className="font-mono">{merchantOrderId}</strong></div>}
                <div>Status: <strong>{isReceipt && paymentStatus ? paymentStatus : status}</strong></div>
              </div>
            </div>

            {isUnpaidTerminal && (
              <div className="p-4 bg-red-50 text-red-900 text-xs space-y-1">
                <div className="font-bold text-red-800">
                  {isCancelledStatus
                    ? 'The payment was cancelled.'
                    : isExpiredStatus
                    ? 'The payment was expired.'
                    : isFailedStatus
                    ? 'The payment failed.'
                    : 'This booking was cancelled.'}
                </div>
                <div className="text-red-700">
                  {isCancelledStatus
                    ? 'This payment attempt was cancelled before completion. No booking was confirmed.'
                    : isExpiredStatus
                    ? 'The 5-minute payment session expired before payment completion and any hold was released.'
                    : isFailedStatus
                    ? 'This payment transaction failed before completion. No booking was confirmed.'
                    : 'This booking is cancelled.'}
                </div>
                {paymentErrorMessage && (
                  <div className="text-red-700 font-medium">Details: {paymentErrorMessage}</div>
                )}
              </div>
            )}

            {/* JOURNEY / PACKAGE SUMMARY */}
            {isPackage ? (
              <div className="p-5 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs text-slate-800">
                <div>Package: <strong>{packageTitle || to}</strong></div>
                <div>Category: <strong>{category || 'Tour Package'}</strong></div>
                <div>Travel Date: <strong>{depDate}</strong></div>
                <div>Duration: <strong>{duration}</strong></div>
                <div>Accommodation: <strong>{hotelLabel}</strong></div>
                <div>Transport: <strong>{vehicleLabel}</strong></div>
                <div>Travellers: <strong>{travelerCount}</strong></div>
                <div>Total Amount: <strong>₹{Number(totalFare).toLocaleString('en-IN')}</strong></div>
                {Array.isArray(selectedAddons) && selectedAddons.length > 0 && (
                  <div className="sm:col-span-2">
                    Add-ons: <strong>{selectedAddons.map((a) => a.label || a.name || a).join(', ')}</strong>
                  </div>
                )}
              </div>
            ) : (
              <div className="p-5 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs text-slate-800">
                <div>From: <strong>{from}</strong> ({fromStation})</div>
                <div>To: <strong>{to}</strong> ({toStation})</div>
                <div>Travel Date: <strong>{depDate}</strong></div>
                <div>Duration: <strong>{duration}</strong></div>
                <div>Departure: <strong>{depDate} at {depTime}</strong></div>
                <div>Arrival: <strong>{arrDate} at {arrTime}</strong></div>
                <div>Coach: <strong>{busType}</strong></div>
                <div>Bus Plate: <strong>{busPlate}</strong></div>
                <div>Total Fare: <strong>₹{Number(totalFare).toLocaleString('en-IN')}</strong></div>
              </div>
            )}

            {/* PASSENGER / TRAVELLER DETAILS */}
            <div className="p-5 space-y-3">
              <div className="text-xs font-bold uppercase tracking-wide text-slate-700">
                {isPackage ? 'Traveller Details' : 'Passenger Details'}
              </div>
              <div className="overflow-x-auto border border-slate-200 rounded-lg">
                <table className="w-full text-left text-xs text-slate-800">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <tr>
                      <th className="py-2 px-3">#</th>
                      <th className="py-2 px-3">Name</th>
                      <th className="py-2 px-3">Age / Gender</th>
                      <th className="py-2 px-3">{isPackage ? 'Allocation' : 'Seat'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {displayPassengers.map((p, idx) => {
                      const ageGender =
                        p.age || p.gender
                          ? [p.age ? `${p.age} Yrs` : '', p.gender || ''].filter(Boolean).join(' / ')
                          : '—';
                      return (
                        <tr key={idx}>
                          <td className="py-2 px-3">{idx + 1}</td>
                          <td className="py-2 px-3 font-medium">{p.name || `Traveller ${idx + 1}`}</td>
                          <td className="py-2 px-3">{ageGender}</td>
                          <td className="py-2 px-3">
                            {p.seat || (Array.isArray(seats) ? seats[idx] : seats) || (isPackage ? 'Included' : `Seat ${idx + 1}`)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* TOUR ITINERARY (PACKAGES) OR BOARDING NOTES (BUS) */}
            {isPackage ? (
              <div className="p-5 space-y-3 text-xs text-slate-800">
                <div className="font-bold uppercase tracking-wide text-slate-700">Tour Itinerary</div>
                {itineraryDays.length > 0 ? (
                  <div className="space-y-2">
                    {itineraryDays.map((day, idx) => {
                      const title = typeof day === 'string' ? day : day.title || day.heading || `Day ${day.day || idx + 1}`;
                      const desc = typeof day === 'string' ? '' : day.description || day.details || day.activities || '';
                      return (
                        <div key={idx} className="border-l-2 border-slate-300 pl-3 py-0.5">
                          <div className="font-semibold text-slate-900">
                            {typeof day === 'object' && day.day ? `Day ${day.day}: ` : `Day ${idx + 1}: `}
                            {title}
                          </div>
                          {desc && (
                            <div className="text-slate-700 mt-0.5">
                              {Array.isArray(desc) ? desc.join(' • ') : desc}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ) : itineraryHighlights.length > 0 ? (
                  <ul className="list-disc pl-5 space-y-1 text-slate-700">
                    {itineraryHighlights.map((item, idx) => (
                      <li key={idx}>{item}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-slate-700">
                    Full day-by-day itinerary for {packageTitle || 'this tour package'} ({duration}) will be coordinated by our tour manager prior to departure.
                  </p>
                )}

                {itineraryInclusions.length > 0 && (
                  <div className="pt-2">
                    <div className="font-semibold text-slate-900 mb-1">Inclusions:</div>
                    <p className="text-slate-700">{itineraryInclusions.join(' • ')}</p>
                  </div>
                )}
              </div>
            ) : (
              <div className="p-5 space-y-1.5 text-xs text-slate-700">
                <div>Reporting: Please arrive at <strong>{fromStation}</strong> ({reportingTime}). Carry a valid photo ID.</div>
                <div>Captain: <strong>{driverName}</strong> ({driverPhone}) • Helpline: <a href="tel:+918208024895" className="font-bold underline">+91-8208024895</a></div>
              </div>
            )}

            {/* FARE BREAKDOWN */}
            <div className="p-5 space-y-2.5">
              <FareBreakdownTable
                fareBreakdown={fareBreakdown}
                totalAmount={totalFare}
                seatCount={isPackage ? travelerCount : (Array.isArray(seats) ? seats.length : 1)}
              />
              {(providerTransactionId || merchantOrderId || paymentMethod || paidAt) && (
                <div className="text-[11px] text-slate-500 flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                    {(providerTransactionId || merchantOrderId) && (
                      <span>
                        HDFC Txn: <strong className="font-mono text-slate-700">{providerTransactionId || merchantOrderId}</strong>
                      </span>
                    )}
                    {merchantOrderId && providerTransactionId && (
                      <span>
                        Order: <strong className="font-mono text-slate-700">{merchantOrderId}</strong>
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                    {paymentMethod && (
                      <span>
                        Method: <strong className="text-slate-700">{paymentMethod}</strong>
                      </span>
                    )}
                    {paidAt && (
                      <span>
                        {isUnpaidTerminal ? 'Attempted' : 'Paid'}:{' '}
                        <strong className="text-slate-700">
                          {new Date(paidAt).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
                        </strong>
                      </span>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* FOOTER SUMMARY */}
            <div className="px-5 py-3 bg-white flex flex-wrap items-center justify-between gap-2 text-xs text-slate-700">
              <div>
                Amount: <strong>₹{Number(totalFare).toLocaleString('en-IN')}</strong> ({status})
              </div>
              <div>24x7 Support: <a href="tel:+918208024895" className="font-bold underline">+91-8208024895</a></div>
            </div>
          </div>

          <div className="no-print flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer"
            >
              Close
            </button>
            <button
              type="button"
              onClick={handlePrint}
              className="px-5 py-2 rounded-lg bg-brand-scarlet hover:bg-brand-hover text-white text-xs font-semibold cursor-pointer"
            >
              Print / Save PDF
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
