'use client';

import React, { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import Header from '@/components/site/Header';
import Footer from '@/components/site/Footer';
import { apiFetch, generateIdempotencyKey, toUserFriendlyError } from '@/lib/api';
import { launchHdfcCheckout } from '@/lib/hdfcCheckout';
import AuthGuard from '@/components/auth/AuthGuard';
import { getStoredUser } from '@/lib/auth';

import { useRouter } from 'next/navigation';

export default function CheckoutPage() {
  const router = useRouter();
  const [bookingData, setBookingData] = useState(null);
  const [isValidating, setIsValidating] = useState(true);
  const [hasValidBooking, setHasValidBooking] = useState(false);
  const [passengers, setPassengers] = useState([]);

  const [contactEmail, setContactEmail] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [whatsappSync, setWhatsappSync] = useState(true);
  const [includeInsurance, setIncludeInsurance] = useState(true);
  const [includeCabPickup, setIncludeCabPickup] = useState(false);
  const [includeSatvikMeal, setIncludeSatvikMeal] = useState(true);
  const pendingBookingIdRef = useRef(null);
  const paymentIdempotencyKeyRef = useRef(null);
  const isSubmittingRef = useRef(false);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      try {
        const u = getStoredUser();
        if (u) {
          if (u.email) setContactEmail(u.email);
          if (u.phone) setContactPhone(u.phone);
        }

        // Direct URL access check:
        // Must have active checkout flag in sessionStorage initiated from /select-seats
        const activeFlow = sessionStorage.getItem('active_checkout_flow');
        const saved = sessionStorage.getItem('pending_booking') || localStorage.getItem('pending_booking');

        if (!activeFlow || !saved) {
          setHasValidBooking(false);
          setIsValidating(false);
          return;
        }

        const parsed = JSON.parse(saved);
        if (!parsed || !parsed.busId || !parsed.selectedSeats || !Array.isArray(parsed.selectedSeats) || parsed.selectedSeats.length === 0) {
          setHasValidBooking(false);
          setIsValidating(false);
          return;
        }

        setBookingData(parsed);
        setPassengers(
          parsed.selectedSeats.map((s) => {
            const seatGender = s.gender || (parsed.genderPreference === 'female' ? 'female' : 'male');
            return {
              seat: s.name || s.id,
              seatGender,
              name: '',
              age: '',
              gender: seatGender,
            };
          })
        );

        // Load saved passengers
        const passengersKey = u?.id ? `saved_passengers_${u.id}` : (u?.phone ? `saved_passengers_${u.phone}` : 'saved_passengers');
        const storedP = localStorage.getItem(passengersKey);
        const selfPassenger = u?.name ? [
          { id: 'sp1', name: u.name, age: u.age || 30, gender: u.gender || 'Male', relation: 'Self' }
        ] : [];

        if (storedP) {
          try {
            const parsedP = JSON.parse(storedP);
            // Filter out legacy mock family members
            const cleanedP = Array.isArray(parsedP)
              ? parsedP.filter(p => !['Sneha Patel', 'Aarav Patel', 'Suresh Patel'].includes(p.name))
              : [];
            if (cleanedP.length > 0) {
              setSavedPassengersList(cleanedP);
              localStorage.setItem(passengersKey, JSON.stringify(cleanedP));
            } else {
              setSavedPassengersList(selfPassenger);
              if (selfPassenger.length > 0) {
                localStorage.setItem(passengersKey, JSON.stringify(selfPassenger));
              }
            }
          } catch {
            setSavedPassengersList(selfPassenger);
          }
        } else {
          setSavedPassengersList(selfPassenger);
          if (selfPassenger.length > 0) {
            localStorage.setItem(passengersKey, JSON.stringify(selfPassenger));
          }
        }

        setHasValidBooking(true);

        // Sync saved passengers from DB if available
        apiFetch('/api/users/passengers')
          .then((res) => (res.ok ? res.json() : null))
          .then((json) => {
            const dbList = Array.isArray(json?.data) ? json.data : null;
            if (dbList && dbList.length > 0) {
              setSavedPassengersList(dbList);
              try {
                localStorage.setItem(passengersKey, JSON.stringify(dbList));
              } catch {}
            }
          })
          .catch(() => {});
      } catch (err) {
        console.error('Failed to load pending booking:', err);
        setHasValidBooking(false);
      } finally {
        setIsValidating(false);
      }
    }
  }, [router]);

  const [savedPassengersList, setSavedPassengersList] = useState([]);

  // Coupon / Promo Code State
  const [couponCode, setCouponCode] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState(null);
  const [availableOffers, setAvailableOffers] = useState([]);
  const [secondsLeft, setSecondsLeft] = useState(300);

  useEffect(() => {
    apiFetch('/api/offers?type=BUS')
      .then((r) => r.json())
      .then((d) => {
        const list = Array.isArray(d?.data) ? d.data : [];
        setAvailableOffers(list);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (secondsLeft <= 0) return;
    const t = setInterval(() => setSecondsLeft((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(t);
  }, [secondsLeft > 0]);

  useEffect(() => {
    pendingBookingIdRef.current = null;
    paymentIdempotencyKeyRef.current = null;
  }, [includeInsurance, includeCabPickup, includeSatvikMeal, appliedCoupon?.code]);
  const [couponLoading, setCouponLoading] = useState(false);
  const [couponError, setCouponError] = useState('');
  const [couponSuccess, setCouponSuccess] = useState('');

  const baseFare = bookingData?.baseFare || 0;
  const insuranceCost = includeInsurance ? 15 * passengers.length : 0;
  const cabCost = includeCabPickup ? 199 : 0;
  const mealCost = includeSatvikMeal ? 149 * passengers.length : 0;
  const subtotal = baseFare + insuranceCost + cabCost + mealCost;
  
  // Calculate coupon discount (supports percentage or flat rupee discount when discountPercentage === 0, never negative)
  const computeCouponDiscount = (coupon, amount) => {
    if (!coupon) return 0;
    const minReq = Number(coupon.minBookingAmount || 0);
    if (minReq > 0 && amount < minReq) return 0;
    const pct = Number(coupon.discountPercentage || 0);
    const maxCap = Number(coupon.maxDiscountAmount || 0);
    const raw = pct > 0
      ? (maxCap > 0 ? Math.min(Math.round((amount * pct) / 100), maxCap) : Math.round((amount * pct) / 100))
      : maxCap;
    return Math.min(Math.max(0, raw), amount);
  };
  const discountAmount = computeCouponDiscount(appliedCoupon, subtotal);
  const discountedSubtotal = Math.max(0, subtotal - discountAmount);
  const taxes = Math.round(discountedSubtotal * 0.05);
  const grandTotal = discountedSubtotal + taxes;

  const handleApplyCoupon = async (codeToApply) => {
    const code = (codeToApply || couponCode).trim().toUpperCase();
    if (!code) {
      setCouponError('Please enter a coupon code.');
      setCouponSuccess('');
      return;
    }

    setCouponLoading(true);
    setCouponError('');
    setCouponSuccess('');

    try {
      const res = await apiFetch('/api/offers/validate', {
        method: 'POST',
        body: JSON.stringify({ code, bookingType: 'BUS', subtotal }),
      });
      const data = await res.json();

      if (res.ok && data.success && data.data) {
        const saved = computeCouponDiscount(data.data, subtotal);
        setAppliedCoupon({ ...data.data, discountAmount: saved });
        setCouponSuccess(`🎉 Coupon "${data.data.code}" applied! You saved ₹${saved}.`);
        setCouponError('');
        setCouponCode(data.data.code);
      } else {
        setAppliedCoupon(null);
        setCouponError(toUserFriendlyError(res.status, data.message, 'Invalid or expired offer code.', data.code));
        setCouponSuccess('');
      }
    } catch {
      setAppliedCoupon(null);
      setCouponError('Failed to validate coupon code. Please try again.');
      setCouponSuccess('');
    } finally {
      setCouponLoading(false);
    }
  };

  const handleRemoveCoupon = () => {
    setAppliedCoupon(null);
    setCouponCode('');
    setCouponError('');
    setCouponSuccess('');
  };

  const [genderMismatchModal, setGenderMismatchModal] = useState({
    isOpen: false,
    index: -1,
    seat: '',
    seatGender: '',
    newGender: '',
  });

  const confirmSeatGenderChange = () => {
    const { index, newGender } = genderMismatchModal;
    if (index >= 0 && newGender) {
      setPassengers((prev) =>
        prev.map((p, i) => (i === index ? { ...p, gender: newGender, seatGender: newGender } : p))
      );
      if (bookingData && Array.isArray(bookingData.selectedSeats)) {
        const nextBooking = {
          ...bookingData,
          selectedSeats: bookingData.selectedSeats.map((s, i) =>
            i === index ? { ...s, gender: newGender } : s
          ),
        };
        setBookingData(nextBooking);
        if (typeof window !== 'undefined') {
          try {
            sessionStorage.setItem('pending_booking', JSON.stringify(nextBooking));
            localStorage.setItem('pending_booking', JSON.stringify(nextBooking));
          } catch {}
        }
      }
    }
    setGenderMismatchModal({ isOpen: false, index: -1, seat: '', seatGender: '', newGender: '' });
  };

  const keepOriginalSeatGender = () => {
    const { index, seatGender } = genderMismatchModal;
    if (index >= 0 && seatGender) {
      setPassengers((prev) =>
        prev.map((p, i) => (i === index ? { ...p, gender: seatGender } : p))
      );
    }
    setGenderMismatchModal({ isOpen: false, index: -1, seat: '', seatGender: '', newGender: '' });
  };

  const updatePassenger = (index, field, value) => {
    if (field === 'gender') {
      const normalized = String(value || '').toLowerCase();
      const seatGender = passengers[index]?.seatGender;
      if ((normalized === 'male' || normalized === 'female') && seatGender && seatGender !== normalized) {
        setGenderMismatchModal({
          isOpen: true,
          index,
          seat: passengers[index].seat,
          seatGender,
          newGender: normalized,
        });
        return;
      }
    }
    const updated = [...passengers];
    if (field === 'age') {
      const sanitized = value.replace(/\D/g, '').slice(0, 3);
      if (sanitized === '' || Number(sanitized) <= 120) {
        updated[index][field] = sanitized;
      }
    } else {
      updated[index][field] = value;
    }
    setPassengers(updated);
    setFieldErrors((prev) => {
      const key = `p_${index}_${field}`;
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const [isProcessing, setIsProcessing] = useState(false);
  const [bookingError, setBookingError] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [validationPopup, setValidationPopup] = useState({ isOpen: false, message: '' });

  const handlePayNow = async (e) => {
    e.preventDefault();
    if (isSubmittingRef.current) return;
    setBookingError('');

    const missingDetails = [];
    const nextFieldErrors = {};
    let firstErrorId = '';

    if (!String(contactEmail || '').trim()) {
      missingDetails.push('Contact email address');
      nextFieldErrors.contactEmail = true;
      if (!firstErrorId) firstErrorId = 'bus-contact-email';
    }
    const phoneDigits = String(contactPhone || '').replace(/\D/g, '');
    if (phoneDigits.length < 10) {
      missingDetails.push('Valid 10-digit mobile number');
      nextFieldErrors.contactPhone = true;
      if (!firstErrorId) firstErrorId = 'bus-contact-phone';
    }
    passengers.forEach((p, idx) => {
      const seatLabel = p.seat ? `Seat ${p.seat}` : `Passenger ${idx + 1}`;
      const missingFields = [];
      if (!String(p.name || '').trim()) {
        missingFields.push('full name');
        nextFieldErrors[`p_${idx}_name`] = true;
        if (!firstErrorId) firstErrorId = `bus-passenger-${idx}-name`;
      }
      const ageNum = Number(p.age);
      if (!p.age || isNaN(ageNum) || ageNum < 1 || ageNum > 120) {
        missingFields.push('age');
        nextFieldErrors[`p_${idx}_age`] = true;
        if (!firstErrorId) firstErrorId = `bus-passenger-${idx}-age`;
      }
      if (!['male', 'female', 'other'].includes(String(p.gender || '').toLowerCase())) {
        missingFields.push('gender');
        nextFieldErrors[`p_${idx}_gender`] = true;
        if (!firstErrorId) firstErrorId = `bus-passenger-${idx}-gender`;
      }
      if (missingFields.length > 0) {
        missingDetails.push(`Passenger ${idx + 1} (${seatLabel}): ${missingFields.join(', ')}`);
      }
    });

    if (passengers.length === 0 || missingDetails.length > 0) {
      setFieldErrors(nextFieldErrors);
      setBookingError(
        passengers.length === 0
          ? 'Please select at least one seat and enter passenger details.'
          : `Please complete highlighted fields: ${missingDetails.join(' • ')}`
      );
      if (typeof document !== 'undefined' && firstErrorId) {
        const target = document.getElementById(firstErrorId);
        if (target) {
          target.scrollIntoView({ behavior: 'smooth', block: 'center' });
          window.setTimeout(() => target.focus?.({ preventScroll: true }), 250);
        }
      }
      return;
    }
    setFieldErrors({});

    isSubmittingRef.current = true;
    setIsProcessing(true);
    
    let finalTicketId = pendingBookingIdRef.current;

    // Call our Express backend API
    try {
      if (!finalTicketId) {
        const response = await apiFetch('/api/bookings', {
          method: 'POST',
          body: JSON.stringify({
            tripId: bookingData?.tripId || null,
            busId: bookingData?.busId || bookingData?.bus?.id || null,
            date: bookingData?.date || new Date().toISOString(),
            selectedSeats: passengers.map(p => ({
              id: p.seat,
              name: p.seat,
              passengerName: p.name,
              age: p.age,
              gender: p.gender || 'male',
            })),
            lockHolderId: bookingData?.lockHolderId,
            offerCode: appliedCoupon?.code || null,
            couponCode: appliedCoupon?.code || null,
            includeInsurance,
            includeCabPickup,
            includeSatvikMeal,
            includeTaxes: true,
          })
        });
        const data = await response.json();
        
        if (!response.ok || !data.success) {
          setBookingError(
            toUserFriendlyError(
              response.status,
              data.message,
              'Booking could not be confirmed. One or more selected seats may be locked or unavailable.'
            )
          );
          isSubmittingRef.current = false;
          setIsProcessing(false);
          return;
        }

        finalTicketId = data.booking?.id || data.data?.booking?.id;
        pendingBookingIdRef.current = finalTicketId;
        paymentIdempotencyKeyRef.current = generateIdempotencyKey();
      }

      const paymentIdempotencyKey = paymentIdempotencyKeyRef.current || generateIdempotencyKey();
      paymentIdempotencyKeyRef.current = paymentIdempotencyKey;
      const paymentResponse = await apiFetch('/api/payments/sessions', {
        method: 'POST',
        headers: { 'Idempotency-Key': paymentIdempotencyKey },
        body: JSON.stringify({
          bookingType: 'BUS',
          bookingId: finalTicketId,
          idempotencyKey: paymentIdempotencyKey,
        }),
      });
      const paymentData = await paymentResponse.json();
      if (!paymentResponse.ok || !paymentData.success) {
        if (paymentResponse.status === 404 || paymentResponse.status === 409) {
          pendingBookingIdRef.current = null;
        }
        paymentIdempotencyKeyRef.current = generateIdempotencyKey();
        setBookingError(
          toUserFriendlyError(
            paymentResponse.status,
            paymentData.message,
            'Something went wrong while starting the payment. Please try again.'
          )
        );
        isSubmittingRef.current = false;
        setIsProcessing(false);
        return;
      }
      launchHdfcCheckout(paymentData.checkout, paymentData.payment?.id);
      return;
    } catch (err) {
      console.error("Failed to call backend:", err);
      paymentIdempotencyKeyRef.current = generateIdempotencyKey();
      setBookingError('Something went wrong while confirming your booking. Please check your connection and try again.');
      isSubmittingRef.current = false;
      setIsProcessing(false);
      return;
    }
  };

  if (isValidating) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="text-center space-y-3 p-8 bg-white rounded-3xl border border-slate-200 shadow-sm max-w-md mx-4">
          <div className="w-10 h-10 border-4 border-brand-scarlet border-t-transparent rounded-full animate-spin mx-auto"></div>
          <h2 className="text-base font-bold text-slate-800 font-serif">Validating Booking Flow...</h2>
          <p className="text-xs text-slate-500">Checking seat reservation status...</p>
        </div>
      </div>
    );
  }

  if (!hasValidBooking || !bookingData || passengers.length === 0) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col">
        <Header />
        <div className="flex-1 flex items-center justify-center p-6">
          <div className="text-center space-y-4 p-8 bg-white rounded-3xl border border-slate-200 shadow-sm max-w-md mx-4">
            <div className="w-14 h-14 rounded-2xl bg-red-50 text-red-600 flex items-center justify-center mx-auto border border-red-200">
              <span className="material-symbols-outlined text-[32px]">block</span>
            </div>
            <div className="space-y-1">
              <h2 className="text-lg font-bold text-slate-900 font-serif">Direct Access Blocked</h2>
              <p className="text-xs text-slate-500 leading-relaxed">
                Direct URL access to /checkout is not allowed. Please search for bus routes, choose a bus, and select your seats to initiate checkout.
              </p>
            </div>
            <Link
              href="/search"
              className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-brand-scarlet text-white font-bold text-xs uppercase tracking-wider shadow-md hover:bg-brand-hover transition-all"
            >
              <span className="material-symbols-outlined text-[16px]">search</span>
              <span>Go to Bus Search</span>
            </Link>
          </div>
        </div>
        <Footer />
      </div>
    );
  }

  return (
    <AuthGuard
      title="Login to Complete Booking"
      subtitle="Please log in or create an account to proceed with seat reservation and instant ticket confirmation."
      redirectTo="/search"
    >
      <div className="min-h-screen flex flex-col bg-slate-50 text-slate-800 font-sans antialiased">
        <Header />

      {/* TOP STEPPER HEADER */}
      <div className="bg-white border-b border-slate-200/90 shadow-sm py-4 px-4 sm:px-6 lg:px-8 sticky top-16 sm:top-18 lg:top-20 z-30">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Link
              href={`/select-seats?busId=${encodeURIComponent(bookingData?.tripId || bookingData?.busId || '')}&tripId=${encodeURIComponent(bookingData?.tripId || bookingData?.busId || '')}&from=${encodeURIComponent(bookingData?.from || '')}&to=${encodeURIComponent(bookingData?.to || '')}&date=${encodeURIComponent(bookingData?.date || '')}&passengers=${encodeURIComponent(passengers.length || 1)}`}
              className="w-9 h-9 rounded-xl bg-slate-100 hover:bg-red-50 text-slate-700 hover:text-brand-scarlet border border-slate-200 flex items-center justify-center transition-all shadow-sm"
              title="Back to Seat Picker"
            >
              <span className="material-symbols-outlined text-[18px]">arrow_back</span>
            </Link>
            <div>
              <h1 className="text-lg font-serif font-bold text-slate-900">Checkout &amp; Booking Confirmation</h1>
              <p className="text-xs text-slate-500">
                {bookingData?.from} ➔ {bookingData?.to} • {bookingData?.busType} ({bookingData?.busPlate})
              </p>
            </div>
          </div>

          {/* Stepper Pills + 5-min hold timer */}
          <div className="flex items-center gap-2 text-xs font-extrabold flex-wrap">
            <span className={`px-3 py-1 rounded-full border flex items-center gap-1 font-mono ${secondsLeft <= 60 ? 'bg-red-50 text-red-700 border-red-300' : 'bg-amber-50 text-amber-900 border-amber-300'}`}>
              <span className="material-symbols-outlined text-[14px]">schedule</span>
              Hold: {String(Math.floor(secondsLeft / 60)).padStart(2, '0')}:{String(secondsLeft % 60).padStart(2, '0')}
            </span>
            <span className="px-3 py-1 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-300 flex items-center gap-1">
              ✓ Seats Selected ({passengers.map(p => p.seat).join(', ')})
            </span>
            <span className="text-slate-300">➔</span>
            <span className="px-3 py-1 rounded-full bg-brand-scarlet text-white shadow-sm">
              Passenger &amp; Payment
            </span>
          </div>
        </div>
      </div>

      {/* MAIN CHECKOUT ARENA */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8 pb-24 lg:pb-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        
        {/* LEFT COLUMN: PASSENGER FORM, ADDONS, PAYMENT */}
        <div className="lg:col-span-8 space-y-6">
          
          {/* JOURNEY SNAPSHOT BANNER */}
          <div className="bg-white rounded-3xl p-6 border border-slate-200/90 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 mb-1">
                <span className="text-sm font-extrabold text-brand-scarlet uppercase tracking-wider">
                  {bookingData?.operator || 'Verified Fleet'}
                </span>
                <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[11px] font-mono font-bold">
                  {bookingData?.busPlate}
                </span>
              </div>
              <div className="text-base font-serif font-bold text-slate-900">
                {bookingData?.from} ({bookingData?.depTime || 'Scheduled'}{bookingData?.boardingPoint?.location ? `, ${bookingData.boardingPoint.location}` : ''}) ➔ {bookingData?.to} ({bookingData?.arrTime || 'Scheduled'}{bookingData?.droppingPoint?.location ? `, ${bookingData.droppingPoint.location}` : ''})
              </div>
              
              {/* HORIZONTAL SEATS SUMMARY BADGES */}
              <div className="flex flex-wrap items-center gap-2 mt-2">
                <span className="text-xs font-bold text-slate-500">Reserved Seats:</span>
                {passengers.map((p, idx) => (
                  <span
                    key={idx}
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-emerald-50 text-emerald-900 border border-emerald-300 font-extrabold text-xs shadow-xs"
                  >
                    <span className="w-2 h-2 rounded-full bg-emerald-500 inline-block animate-pulse"></span>
                    <span>Seat {p.seat}</span>
                  </span>
                ))}
                <span className="text-xs text-slate-400">• {bookingData?.date}</span>
              </div>
            </div>

            <div className="p-3 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-bold shrink-0 flex items-center gap-2">
              <span className="material-symbols-outlined text-[18px] text-emerald-600">verified</span>
              <span>0% Aggregator Markup Guarantee</span>
            </div>
          </div>

          {/* HORIZONTALLY VISIBLE SELECTED SEATS CARD WITH MINI-CHASSIS BLUEPRINT */}
          <div className="bg-white rounded-3xl p-6 border border-slate-200/90 shadow-sm space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-[20px] text-emerald-600">airline_seat_recline_extra</span>
                <h3 className="text-base font-serif font-bold text-slate-900">
                  Your Reserved Seats ({passengers.length})
                </h3>
              </div>
              <span className="text-xs font-bold text-slate-500">
                Bus Coach: {bookingData?.busPlate || 'MH-12-QZ-8812'}
              </span>
            </div>

            {/* Horizontal Seat Chips (Side-by-Side) */}
            <div className="flex items-center gap-3 overflow-x-auto pb-2 custom-scrollbar">
              {passengers.map((p, idx) => (
                <div
                  key={idx}
                  className="flex items-center gap-3.5 p-3.5 bg-gradient-to-r from-emerald-50 to-teal-50/40 rounded-2xl border-2 border-emerald-200 min-w-[210px] shrink-0 shadow-xs hover:shadow-sm transition-all"
                >
                  {/* Seat Graphic Cushion Icon */}
                  <div className="w-12 h-12 rounded-xl bg-emerald-500 text-white flex flex-col items-center justify-center font-bold shadow-md shadow-emerald-500/20 shrink-0">
                    <span className="text-[9px] uppercase font-mono tracking-tighter opacity-80 leading-none">SEAT</span>
                    <span className="text-base font-extrabold leading-none mt-0.5">{p.seat}</span>
                  </div>

                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-extrabold text-slate-900">Seat {p.seat}</span>
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800">
                        {idx === 0 ? 'Primary' : `Co-Pax ${idx}`}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-600 font-semibold truncate mt-0.5">
                      {p.name || `Traveler ${idx + 1}`}
                    </p>
                    <span className="text-[11px] font-extrabold text-emerald-700">
                      ₹{Math.round(baseFare / (passengers.length || 1))} / seat
                    </span>
                  </div>
                </div>
              ))}
            </div>

            {/* Horizontal Bus Cabin Visualizer */}
            <div className="pt-2 border-t border-slate-100">
              <div className="flex items-center justify-between text-[11px] font-bold text-slate-500 mb-2">
                <span className="flex items-center gap-1.5">
                  <span className="material-symbols-outlined text-[15px] text-slate-400">directions_bus</span>
                  <span>Bus Cabin Layout (Horizontal Seat Map)</span>
                </span>
                <span className="text-emerald-700 font-extrabold flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-emerald-500 inline-block animate-pulse"></span>
                  <span>Green = Your Selected Seats</span>
                </span>
              </div>

              {/* Mobile Swipe Hint */}
              <div className="text-[10px] text-slate-500 font-medium mb-1.5 flex items-center gap-1 sm:hidden">
                <span>⇄ Swipe to view coach layout</span>
              </div>

              {/* Compact Horizontal Bus Frame (Lower & Upper Decks matching 36-Berth Sleeper) */}
              <div className="w-full overflow-x-auto pb-1 custom-scrollbar">
                <div className="min-w-[660px] space-y-2">
                  {[
                    {
                      label: 'LOWER DECK',
                      topRows: [
                        ['L2', 'L5', 'L8', 'L11', 'L14', 'L17'],
                        ['L1', 'L4', 'L7', 'L10', 'L13', 'L16'],
                      ],
                      bottomRow: [null, 'L3', 'L6', 'L9', 'L12', 'L15'],
                      extraRear: 'L18',
                    },
                    {
                      label: 'UPPER DECK',
                      topRows: [
                        ['U3', 'U6', 'U9', 'U12', 'U15', 'U18'],
                        ['U2', 'U5', 'U8', 'U11', 'U14', 'U17'],
                      ],
                      bottomRow: ['U1', 'U4', 'U7', 'U10', 'U13', 'U16'],
                      extraRear: null,
                    },
                  ].map((deck) => (
                    <div key={deck.label} className="bg-slate-100/90 rounded-2xl border-2 border-slate-300 p-2.5 flex items-center gap-3">
                      {/* Front / Driver Area */}
                      <div className="w-16 flex-shrink-0 flex flex-col items-center justify-center border-r border-slate-300 pr-2">
                        {deck.label === 'LOWER DECK' ? (
                          <div className="w-6 h-6 rounded-full border border-slate-700 flex items-center justify-center bg-white shadow-xs">
                            <div className="w-1.5 h-1.5 rounded-full bg-slate-800"></div>
                          </div>
                        ) : (
                          <span className="material-symbols-outlined text-[18px] text-slate-600">bed</span>
                        )}
                        <span className="text-[8px] font-extrabold text-slate-600 uppercase tracking-wider mt-1 text-center leading-tight">
                          {deck.label}
                        </span>
                      </div>

                      {/* 2+1 Horizontal Sleeper Rows */}
                      <div className="flex-1 flex flex-col gap-1">
                        {deck.topRows.map((rowSeats, rIdx) => (
                          <div key={rIdx} className="grid grid-cols-6 gap-1.5">
                            {rowSeats.map((seatId) => {
                              const isSelected = passengers.some((p) => String(p.seat).toUpperCase() === seatId);
                              return (
                                <div
                                  key={seatId}
                                  className={`h-7 rounded-md flex items-center justify-center text-[10px] font-extrabold transition-all border ${
                                    isSelected
                                      ? 'bg-emerald-500 text-white border-emerald-600 shadow-sm ring-2 ring-emerald-300 scale-105 z-10'
                                      : 'bg-white text-slate-400 border-slate-200'
                                  }`}
                                  title={`Seat ${seatId} ${isSelected ? '(Your Selected Seat)' : ''}`}
                                >
                                  {isSelected ? `✓ ${seatId}` : seatId}
                                </div>
                              );
                            })}
                          </div>
                        ))}

                        {/* Aisle */}
                        <div className="text-center text-[8px] font-extrabold text-slate-400 tracking-[0.4em] uppercase py-0.5">
                          AISLE
                        </div>

                        {/* Single Window Row */}
                        <div className="grid grid-cols-6 gap-1.5">
                          {deck.bottomRow.map((seatId, idx) => {
                            if (!seatId) {
                              return (
                                <div
                                  key={`empty-${idx}`}
                                  className="h-7 rounded-md bg-slate-200/50 border border-dashed border-slate-300 flex items-center justify-center text-[8px] font-bold text-slate-400"
                                >
                                  DRIVER
                                </div>
                              );
                            }
                            const isSelected = passengers.some((p) => String(p.seat).toUpperCase() === seatId);
                            return (
                              <div
                                key={seatId}
                                className={`h-7 rounded-md flex items-center justify-center text-[10px] font-extrabold transition-all border ${
                                  isSelected
                                    ? 'bg-emerald-500 text-white border-emerald-600 shadow-sm ring-2 ring-emerald-300 scale-105 z-10'
                                    : 'bg-white text-slate-400 border-slate-200'
                                }`}
                                title={`Seat ${seatId} ${isSelected ? '(Your Selected Seat)' : ''}`}
                              >
                                {isSelected ? `✓ ${seatId}` : seatId}
                              </div>
                            );
                          })}
                        </div>
                      </div>

                      {/* Rear Exit / L18 */}
                      <div className="w-14 flex-shrink-0 flex flex-col items-center justify-center border-l border-slate-300 pl-2 gap-1">
                        {deck.extraRear ? (
                          (() => {
                            const isSelected = passengers.some((p) => String(p.seat).toUpperCase() === deck.extraRear);
                            return (
                              <div
                                className={`w-full h-7 rounded-md flex items-center justify-center text-[10px] font-extrabold transition-all border ${
                                  isSelected
                                    ? 'bg-emerald-500 text-white border-emerald-600 shadow-sm ring-2 ring-emerald-300 scale-105 z-10'
                                    : 'bg-white text-slate-400 border-slate-200'
                                }`}
                                title={`Seat ${deck.extraRear} ${isSelected ? '(Your Selected Seat)' : ''}`}
                              >
                                {isSelected ? `✓ ${deck.extraRear}` : deck.extraRear}
                              </div>
                            );
                          })()
                        ) : (
                          <>
                            <span className="material-symbols-outlined text-[16px] text-slate-400">door_open</span>
                            <span className="text-[8px] font-extrabold text-slate-500 uppercase tracking-widest mt-0.5">EXIT</span>
                          </>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* CONTACT INFORMATION */}
          <div className="bg-white rounded-3xl p-6 border border-slate-200/90 shadow-sm space-y-4">
            <h3 className="text-base font-serif font-bold text-slate-900 flex items-center gap-2">
              <span className="material-symbols-outlined text-[20px] text-brand-scarlet">contact_mail</span>
              <span>Contact Information (For Ticket &amp; WhatsApp Sync)</span>
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-xs font-extrabold uppercase tracking-wider text-slate-500">Email Address</label>
                <input
                  id="bus-contact-email"
                  type="email"
                  value={contactEmail}
                  onChange={(e) => {
                    setContactEmail(e.target.value);
                    if (fieldErrors.contactEmail) setFieldErrors((prev) => ({ ...prev, contactEmail: false }));
                  }}
                  className={`w-full text-slate-900 rounded-xl px-3.5 py-2.5 border text-xs font-bold focus:border-brand-scarlet outline-none transition-all ${
                    fieldErrors.contactEmail
                      ? 'border-red-500 ring-2 ring-red-500/30 bg-red-50/40'
                      : 'bg-slate-50 border-slate-200'
                  }`}
                  placeholder="your.name@gmail.com"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-extrabold uppercase tracking-wider text-slate-500">Mobile Number (WhatsApp)</label>
                <div
                  className={`flex items-center rounded-xl border focus-within:border-brand-scarlet focus-within:bg-white overflow-hidden transition-all ${
                    fieldErrors.contactPhone
                      ? 'border-red-500 ring-2 ring-red-500/30 bg-red-50/40'
                      : 'bg-slate-50 border-slate-200'
                  }`}
                >
                  <span className="px-3.5 py-2.5 bg-slate-100 border-r border-slate-200 text-xs font-bold text-slate-600 select-none">
                    +91
                  </span>
                  <input
                    id="bus-contact-phone"
                    type="tel"
                    maxLength={10}
                    value={contactPhone.replace(/^\+91/, '').trim()}
                    onChange={(e) => {
                      const digits = e.target.value.replace(/\D/g, '').slice(0, 10);
                      setContactPhone(digits);
                      if (fieldErrors.contactPhone) setFieldErrors((prev) => ({ ...prev, contactPhone: false }));
                    }}
                    className="w-full bg-transparent text-slate-900 px-3.5 py-2.5 text-xs font-bold outline-none"
                    placeholder="98765 43210"
                  />
                </div>
              </div>
            </div>

            <label className="flex items-center gap-2 pt-2 text-xs font-semibold text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={whatsappSync}
                onChange={(e) => setWhatsappSync(e.target.checked)}
                className="w-4 h-4 rounded text-brand-scarlet focus:ring-brand-scarlet"
              />
              <span>Send instant WhatsApp PDF ticket &amp; .ics calendar invite to this mobile number</span>
            </label>
          </div>

          {/* PASSENGER DETAILS FORM (Horizontal Multi-Column Grid) */}
          <div className="bg-white rounded-3xl p-6 border border-slate-200/90 shadow-sm space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="text-base font-serif font-bold text-slate-900 flex items-center gap-2">
                <span className="material-symbols-outlined text-[20px] text-brand-scarlet">group</span>
                <span>Passenger Details</span>
              </h3>
            </div>

            {/* HORIZONTAL GRID FOR PASSENGER FORMS */}
            <div className={`grid gap-4 ${passengers.length > 1 ? 'grid-cols-1 md:grid-cols-2' : 'grid-cols-1'}`}>
              {passengers.map((p, idx) => (
                <div key={idx} className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-extrabold text-brand-scarlet bg-red-50 px-2.5 py-0.5 rounded-full border border-red-200">
                      Passenger {idx + 1} — Seat {p.seat}
                    </span>
                    <span className="text-[11px] text-slate-500 font-semibold">
                      {idx === 0 ? 'Primary Traveler' : 'Co-Traveler'}
                    </span>
                  </div>

                  {/* QUICK SELECT FROM SAVED PASSENGERS DROPDOWN */}
                  {savedPassengersList.length > 0 && (
                    <div className="space-y-1">
                      <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">
                        <span>Select from Saved Profile</span>
                      </label>
                      <select
                        onChange={(e) => {
                          const selectedProfile = savedPassengersList.find(sp => sp.id === e.target.value);
                          if (selectedProfile) {
                            const profileGender = selectedProfile.gender?.toLowerCase() || 'male';
                            const seatGender = passengers[idx]?.seatGender;
                            const updated = [...passengers];
                            updated[idx].name = selectedProfile.name;
                            updated[idx].age = String(selectedProfile.age);
                            if ((profileGender === 'male' || profileGender === 'female') && seatGender && seatGender !== profileGender) {
                              updated[idx].gender = seatGender;
                              setPassengers(updated);
                              setGenderMismatchModal({
                                isOpen: true,
                                index: idx,
                                seat: passengers[idx].seat,
                                seatGender,
                                newGender: profileGender,
                              });
                            } else {
                              updated[idx].gender = profileGender;
                              setPassengers(updated);
                            }
                            setFieldErrors((prev) => {
                              const next = { ...prev };
                              delete next[`p_${idx}_name`];
                              delete next[`p_${idx}_age`];
                              delete next[`p_${idx}_gender`];
                              return next;
                            });
                          }
                        }}
                        defaultValue=""
                        className="w-full bg-white text-slate-900 rounded-xl px-3 py-2 border border-slate-300 text-xs font-bold outline-none hover:border-brand-scarlet transition-colors shadow-2xs"
                      >
                        <option value="" disabled>-- Choose Saved Co-Passenger --</option>
                        {savedPassengersList.map((sp) => (
                          <option key={sp.id} value={sp.id}>
                            {sp.name} ({sp.gender}, Age {sp.age}) — {sp.relation || 'Saved'}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div className="grid grid-cols-12 gap-3 items-center">
                    <div className="col-span-12 sm:col-span-6 space-y-1">
                      <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Full Name</label>
                      <input
                        id={`bus-passenger-${idx}-name`}
                        type="text"
                        value={p.name}
                        onChange={(e) => updatePassenger(idx, 'name', e.target.value)}
                        placeholder="Enter full name"
                        className={`w-full text-slate-900 rounded-xl px-3 py-2 border text-xs font-bold outline-none focus:border-brand-scarlet transition-all ${
                          fieldErrors[`p_${idx}_name`]
                            ? 'border-red-500 ring-2 ring-red-500/30 bg-red-50/40'
                            : 'bg-white border-slate-200'
                        }`}
                      />
                    </div>

                    <div className="col-span-6 sm:col-span-3 space-y-1">
                      <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Age</label>
                      <input
                        id={`bus-passenger-${idx}-age`}
                        type="number"
                        min="1"
                        max="110"
                        value={p.age}
                        onChange={(e) => updatePassenger(idx, 'age', e.target.value)}
                        onKeyDown={(e) => {
                          if (['e', 'E', '+', '-', '.'].includes(e.key)) e.preventDefault();
                        }}
                        placeholder="Age"
                        className={`w-full text-slate-900 rounded-xl px-3 py-2 border text-xs font-bold outline-none focus:border-brand-scarlet transition-all ${
                          fieldErrors[`p_${idx}_age`]
                            ? 'border-red-500 ring-2 ring-red-500/30 bg-red-50/40'
                            : 'bg-white border-slate-200'
                        }`}
                      />
                    </div>

                    <div className="col-span-6 sm:col-span-3 space-y-1">
                      <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Gender</label>
                      <select
                        id={`bus-passenger-${idx}-gender`}
                        value={p.gender}
                        onChange={(e) => updatePassenger(idx, 'gender', e.target.value)}
                        className={`w-full text-slate-900 rounded-xl px-3 py-2 border text-xs font-bold outline-none focus:border-brand-scarlet transition-all ${
                          fieldErrors[`p_${idx}_gender`]
                            ? 'border-red-500 ring-2 ring-red-500/30 bg-red-50/40'
                            : 'bg-white border-slate-200'
                        }`}
                      >
                        <option value="" disabled>Select</option>
                        <option value="male">Male</option>
                        <option value="female">Female</option>
                        <option value="other">Other</option>
                      </select>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* ADD-ON SERVICES SELECTION */}
          <div className="bg-white rounded-3xl p-6 border border-slate-200/90 shadow-sm space-y-4">
            <h3 className="text-base font-serif font-bold text-slate-900 flex items-center gap-2">
              <span className="material-symbols-outlined text-[20px] text-brand-scarlet">extension</span>
              <span>Enhance Your Journey (Add-ons)</span>
            </h3>

            <div className="space-y-3">
              {/* Insurance */}
              <label className="flex items-start gap-3 p-3.5 rounded-2xl bg-slate-50 border border-slate-200 hover:border-brand-scarlet transition-all cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeInsurance}
                  onChange={(e) => setIncludeInsurance(e.target.checked)}
                  className="mt-1 w-4 h-4 rounded text-brand-scarlet focus:ring-brand-scarlet"
                />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-extrabold text-slate-900">🛡️ Travel Insurance Protection</span>
                    <span className="text-xs font-bold text-brand-scarlet">+₹15 / person</span>
                  </div>
                  <p className="text-[11px] text-slate-500 leading-relaxed mt-0.5">
                    Covers accidental medical expenses up to ₹5,00,000 &amp; lost baggage assistance during journey.
                  </p>
                </div>
              </label>

              {/* Satvik Meal Box */}
              <label className="flex items-start gap-3 p-3.5 rounded-2xl bg-slate-50 border border-slate-200 hover:border-brand-scarlet transition-all cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeSatvikMeal}
                  onChange={(e) => setIncludeSatvikMeal(e.target.checked)}
                  className="mt-1 w-4 h-4 rounded text-brand-scarlet focus:ring-brand-scarlet"
                />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-extrabold text-slate-900">🍱 Hot Pure Satvik Dinner Box</span>
                    <span className="text-xs font-bold text-brand-scarlet">+₹149 / meal</span>
                  </div>
                  <p className="text-[11px] text-slate-500 leading-relaxed mt-0.5">
                    Fresh 100% Satvik veg dinner (paneer sabzi, roti, rice, sweet) delivered at bus boarding gate.
                  </p>
                </div>
              </label>

              {/* Hotel Pickup Cab */}
              <label className="flex items-start gap-3 p-3.5 rounded-2xl bg-slate-50 border border-slate-200 hover:border-brand-scarlet transition-all cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeCabPickup}
                  onChange={(e) => setIncludeCabPickup(e.target.checked)}
                  className="mt-1 w-4 h-4 rounded text-brand-scarlet focus:ring-brand-scarlet"
                />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-extrabold text-slate-900">🚕 Doorstep Cab Pickup (Nagpur)</span>
                    <span className="text-xs font-bold text-brand-scarlet">+₹199 total</span>
                  </div>
                  <p className="text-[11px] text-slate-500 leading-relaxed mt-0.5">
                    Private AC Sedan pick-up from your doorstep in Nagpur directly to Dharampeth boarding terminal.
                  </p>
                </div>
              </label>
            </div>
          </div>

          {/* HOSTED HDFC SMARTGATEWAY CHECKOUT */}
          <div className="bg-white rounded-3xl p-6 border border-slate-200/90 shadow-sm space-y-3">
            <h3 className="text-base font-serif font-bold text-slate-900 flex items-center gap-2">
              <span className="material-symbols-outlined text-[20px] text-brand-scarlet">payments</span>
              <span>HDFC SmartGateway Secure Payment</span>
            </h3>
            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 flex items-start gap-3">
              <span className="material-symbols-outlined text-[22px] text-emerald-600 mt-0.5">verified_user</span>
              <div className="space-y-1">
                <p className="text-xs font-bold text-slate-900">
                  Pay securely via UPI, Cards, NetBanking, or Wallets on HDFC&apos;s hosted checkout
                </p>
                <p className="text-[11px] text-slate-500 leading-relaxed">
                  Click &ldquo;Proceed to Pay&rdquo; to reserve your seats for 5 minutes and complete payment on HDFC Bank&apos;s encrypted payment page.
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* RIGHT SIDEBAR: FINAL FARE BREAKDOWN & PAY BUTTON */}
        <div className="lg:col-span-4 space-y-6">

          {/* COUPON / PROMO CODE CARD */}
          <div className="bg-white rounded-3xl p-6 border border-slate-200/90 shadow-sm space-y-3">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <h3 className="text-sm font-serif font-bold text-slate-900 flex items-center gap-1.5">
                <span className="material-symbols-outlined text-[18px] text-amber-600">sell</span>
                <span>Apply Coupon / Offer</span>
              </h3>
              {appliedCoupon && (
                <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-extrabold border border-emerald-200">
                  APPLIED
                </span>
              )}
            </div>

            {appliedCoupon ? (
              <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="material-symbols-outlined text-emerald-600 text-[20px]">check_circle</span>
                  <div>
                    <span className="text-xs font-mono font-extrabold text-emerald-900">{appliedCoupon.code}</span>
                    <p className="text-[11px] text-emerald-700 font-semibold">
                      {appliedCoupon.discountPercentage > 0
                        ? `${appliedCoupon.discountPercentage}% OFF (Saved ₹${discountAmount})`
                        : `Flat ₹${Number(appliedCoupon.maxDiscountAmount).toLocaleString('en-IN')} OFF (Saved ₹${discountAmount})`}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleRemoveCoupon}
                  className="text-xs font-bold text-red-600 hover:text-red-800 hover:underline cursor-pointer px-2 py-1"
                >
                  Remove
                </button>
              </div>
            ) : (
              <div className="space-y-2">
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={couponCode}
                    onChange={(e) => {
                      setCouponCode(e.target.value.toUpperCase());
                      if (couponError) setCouponError('');
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleApplyCoupon();
                      }
                    }}
                    placeholder="ENTER COUPON CODE"
                    className="flex-1 bg-slate-50 text-slate-900 uppercase font-mono font-bold text-xs px-3.5 py-2.5 rounded-xl border border-slate-200 focus:border-brand-scarlet outline-none"
                  />
                  <button
                    type="button"
                    disabled={couponLoading || !couponCode.trim()}
                    onClick={() => handleApplyCoupon()}
                    className={`px-4 py-2.5 rounded-xl font-bold text-xs uppercase tracking-wider transition-all flex items-center gap-1 cursor-pointer ${
                      couponCode.trim()
                        ? 'bg-slate-900 hover:bg-slate-800 text-white shadow-sm'
                        : 'bg-slate-100 text-slate-400 cursor-not-allowed'
                    }`}
                  >
                    {couponLoading ? (
                      <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    ) : (
                      'Apply'
                    )}
                  </button>
                </div>

                {/* Warning message below input when coupon is invalid */}
                {couponError && (
                  <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-semibold flex items-center gap-1.5 animate-fadeIn">
                    <span className="material-symbols-outlined text-[16px] text-red-600 shrink-0">error</span>
                    <span>{couponError}</span>
                  </div>
                )}

                {/* Active coupons fetched from backend */}
                {availableOffers.length > 0 && (
                  <div className="pt-2 space-y-2">
                    <div className="text-[11px] font-bold text-slate-500">Available Coupons</div>
                    <div className="grid grid-cols-1 gap-2">
                      {availableOffers.map((offer) => (
                        <button
                          key={offer.id || offer.code}
                          type="button"
                          onClick={() => {
                            setCouponCode(offer.code);
                            handleApplyCoupon(offer.code);
                          }}
                          className="text-left p-2.5 rounded-xl bg-amber-50/70 hover:bg-amber-100/80 border border-amber-200 transition-all cursor-pointer"
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-mono text-xs font-extrabold text-amber-900">{offer.code}</span>
                            <span className="text-[10px] font-bold text-brand-scarlet uppercase">Apply</span>
                          </div>
                          <p className="text-[10px] text-slate-700 leading-snug mt-0.5">
                            {offer.description
                              ? offer.description
                              : offer.discountPercentage > 0
                              ? Number(offer.maxDiscountAmount || 0) > 0
                                ? `Special offer ${offer.discountPercentage}% off up to ₹${Number(offer.maxDiscountAmount).toLocaleString('en-IN')}`
                                : `Special offer ${offer.discountPercentage}% off`
                              : `Flat ₹${Number(offer.maxDiscountAmount).toLocaleString('en-IN')} off`}
                            {Number(offer.minBookingAmount || 0) > 0
                              ? ` • Min ₹${Number(offer.minBookingAmount).toLocaleString('en-IN')}`
                              : ''}
                          </p>
                          <p className="text-[10px] text-slate-500 leading-snug">
                            Applicable on {offer.applicableOn === 'BUS' ? 'bus bookings' : offer.applicableOn === 'PACKAGE' ? 'package bookings' : 'all bookings'}
                          </p>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {couponSuccess && !couponError && (
              <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold flex items-center gap-1.5 animate-fadeIn">
                <span className="material-symbols-outlined text-[16px] text-emerald-600 shrink-0">verified</span>
                <span>{couponSuccess}</span>
              </div>
            )}
          </div>

          {/* FARE BREAKDOWN CARD */}
          <div className="bg-white rounded-3xl p-6 border border-slate-200/90 shadow-sm space-y-4 sticky top-36">
            <h3 className="text-base font-serif font-bold text-slate-900 pb-3 border-b border-slate-100">
              Fare Breakdown
            </h3>

            <div className="space-y-2.5 text-xs text-slate-600">
              <div className="flex justify-between">
                <span>Base Seats Fare ({passengers.length} {passengers.length === 1 ? 'Seat' : 'Seats'})</span>
                <span className="font-bold text-slate-900">₹{baseFare}</span>
              </div>

              {includeInsurance && (
                <div className="flex justify-between">
                  <span>Travel Insurance ({passengers.length}x ₹15)</span>
                  <span className="font-bold text-slate-900">₹{insuranceCost}</span>
                </div>
              )}

              {includeSatvikMeal && (
                <div className="flex justify-between">
                  <span>Pure Satvik Dinner Box ({passengers.length}x ₹149)</span>
                  <span className="font-bold text-slate-900">₹{mealCost}</span>
                </div>
              )}

              {includeCabPickup && (
                <div className="flex justify-between">
                  <span>Doorstep Cab Pickup</span>
                  <span className="font-bold text-slate-900">₹{cabCost}</span>
                </div>
              )}

              {appliedCoupon && discountAmount > 0 && (
                <div className="flex justify-between text-emerald-700 font-bold bg-emerald-50 px-2.5 py-1.5 rounded-xl border border-emerald-200">
                  <span className="flex items-center gap-1">
                    <span>🏷️ Coupon Discount ({appliedCoupon.code})</span>
                  </span>
                  <span>-₹{discountAmount}</span>
                </div>
              )}

              <div className="flex justify-between">
                <span>GST (5%)</span>
                <span className="font-bold text-slate-900">₹{taxes}</span>
              </div>

              <div className="flex justify-between text-emerald-700 font-bold">
                <span>Aggregator Markup</span>
                <span>₹0 (FREE)</span>
              </div>

              <div className="pt-3 border-t border-slate-100 flex justify-between text-xl font-extrabold text-slate-900">
                <span>Total Amount</span>
                <span className="text-brand-scarlet">₹{grandTotal}</span>
              </div>
            </div>

            {bookingError && (
              <div className="p-3 mb-2 bg-red-50 border border-red-200 rounded-xl text-red-700 text-xs font-bold flex items-center gap-2">
                <span className="material-symbols-outlined text-[18px]">error</span>
                <span>{bookingError}</span>
              </div>
            )}

            {/* CONFIRMATION PAY BUTTON */}
            <button
              onClick={handlePayNow}
              disabled={isProcessing}
              className={`w-full py-4 rounded-2xl bg-brand-scarlet hover:bg-brand-hover text-white font-bold text-xs uppercase tracking-wider transition-all shadow-lg shadow-red-600/30 flex items-center justify-center gap-2 cursor-pointer active:scale-[0.99] ${isProcessing ? 'opacity-75 cursor-not-allowed' : ''}`}
            >
              {isProcessing ? (
                <>
                  <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  <span>REDIRECTING TO HDFC...</span>
                </>
              ) : (
                <>
                  <span className="material-symbols-outlined text-[18px]">lock</span>
                  <span>Proceed to Pay ₹{grandTotal}</span>
                </>
              )}
            </button>

            <div className="text-[11px] text-slate-400 text-center leading-relaxed">
              🔒 256-bit SSL Encrypted Transaction. Instant WhatsApp PDF ticket dispatch.
            </div>
          </div>
        </div>
      </main>

      {/* MOBILE STICKY BOTTOM ACTION BAR */}
      <div className="fixed bottom-0 left-0 right-0 z-40 lg:hidden p-3 bg-white/95 backdrop-blur-md border-t border-slate-200 shadow-2xl flex items-center justify-between">
        <div>
          <div className="text-[10px] uppercase font-bold tracking-wider text-slate-500">Total</div>
          <div className="text-lg font-black text-brand-scarlet">₹{grandTotal}</div>
        </div>
        <button
          type="button"
          onClick={handlePayNow}
          disabled={isProcessing}
          className={`py-2.5 px-5 rounded-xl bg-brand-scarlet hover:bg-brand-hover text-white font-bold text-xs uppercase tracking-wider transition-all shadow-md flex items-center gap-1.5 cursor-pointer active:scale-95 ${isProcessing ? 'opacity-75 cursor-not-allowed' : ''}`}
        >
          <span className="material-symbols-outlined text-[16px]">lock</span>
          <span>{isProcessing ? 'REDIRECTING...' : 'Proceed to Pay'}</span>
        </button>
      </div>

      {/* SEAT GENDER MISMATCH PROMPT MODAL */}
      {genderMismatchModal.isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 border border-amber-200 shadow-2xl space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                <span className="material-symbols-outlined text-[24px]">wc</span>
              </div>
              <div>
                <h3 className="text-base font-serif font-bold text-slate-900">Change Seat Gender?</h3>
                <p className="text-xs text-slate-500">Seat {genderMismatchModal.seat} selection mismatch</p>
              </div>
            </div>
            <p className="text-xs text-slate-700 bg-amber-50/70 border border-amber-100 rounded-2xl p-3.5 leading-relaxed">
              You selected <strong>Seat {genderMismatchModal.seat}</strong> as{' '}
              <strong className="capitalize">{genderMismatchModal.seatGender}</strong>, would you like to change it to{' '}
              <strong className="capitalize">{genderMismatchModal.newGender}</strong>?
            </p>
            <div className="flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={keepOriginalSeatGender}
                className="px-4 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold cursor-pointer"
              >
                Keep as {genderMismatchModal.seatGender === 'female' ? 'Female' : 'Male'}
              </button>
              <button
                type="button"
                onClick={confirmSeatGenderChange}
                className="px-5 py-2.5 rounded-xl bg-brand-scarlet hover:bg-brand-hover text-white text-xs font-bold cursor-pointer"
              >
                Yes, Change to {genderMismatchModal.newGender === 'female' ? 'Female' : 'Male'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* VALIDATION POPUP MODAL */}
      {validationPopup.isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 border border-red-200 shadow-2xl space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-red-100 text-red-600 flex items-center justify-center shrink-0">
                <span className="material-symbols-outlined text-[24px]">warning</span>
              </div>
              <div>
                <h3 className="text-base font-serif font-bold text-slate-900">Please Enter All Details</h3>
                <p className="text-xs text-slate-500">All selected passengers require complete details</p>
              </div>
            </div>
            <p className="text-xs text-slate-700 whitespace-pre-line bg-red-50/70 border border-red-100 rounded-2xl p-3.5 leading-relaxed">
              {validationPopup.message}
            </p>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setValidationPopup({ isOpen: false, message: '' })}
                className="px-5 py-2.5 rounded-xl bg-brand-scarlet hover:bg-brand-hover text-white text-xs font-bold uppercase tracking-wider cursor-pointer"
              >
                OK, Fill Details
              </button>
            </div>
          </div>
        </div>
      )}

        <Footer />
      </div>
    </AuthGuard>
  );
}
