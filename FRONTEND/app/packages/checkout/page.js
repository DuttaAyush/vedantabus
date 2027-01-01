'use client';

import React, { useState, useEffect, useRef, Suspense } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import Header from '@/components/site/Header';
import Footer from '@/components/site/Footer';
import { apiFetch, generateIdempotencyKey, toUserFriendlyError } from '@/lib/api';
import { launchHdfcCheckout } from '@/lib/hdfcCheckout';
import AuthGuard from '@/components/auth/AuthGuard';
import { getStoredUser } from '@/lib/auth';

function PackageCheckoutContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const packageId = searchParams.get('package');

  useEffect(() => {
    if (!packageId) {
      router.replace('/packages');
    }
  }, [packageId, router]);

  const [customPackageData, setCustomPackageData] = useState(null);
  const [livePkg, setLivePkg] = useState(null);
  const [pkgLoading, setPkgLoading] = useState(true);
  const [pkgError, setPkgError] = useState('');

  const [travelerCount, setTravelerCount] = useState(2);
  const [travelDate, setTravelDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 7);
    return d.toISOString().split('T')[0];
  });
  const [hotelUpgrade, setHotelUpgrade] = useState('4star'); // '3star' | '4star' | '5star'
  const [includeTravelInsurance, setIncludeTravelInsurance] = useState(true);
  const [includeAirportTransfer, setIncludeAirportTransfer] = useState(true);

  const [contactEmail, setContactEmail] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [whatsappSync, setWhatsappSync] = useState(true);

  const [travelers, setTravelers] = useState([
    { name: '', age: '', gender: '', idType: 'Aadhaar / Passport' },
    { name: '', age: '', gender: '', idType: 'Aadhaar / Passport' },
  ]);

  const [bookingError, setBookingError] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [isProcessing, setIsProcessing] = useState(false);
  const [couponCode, setCouponCode] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState(null);
  const [availableOffers, setAvailableOffers] = useState([]);
  const [couponLoading, setCouponLoading] = useState(false);
  const [couponError, setCouponError] = useState('');
  const [couponSuccess, setCouponSuccess] = useState('');
  const [secondsLeft, setSecondsLeft] = useState(300);
  const pendingBookingIdRef = useRef(null);
  const paymentIdempotencyKeyRef = useRef(null);
  const isSubmittingRef = useRef(false);

  useEffect(() => {
    apiFetch('/api/offers?type=PACKAGE')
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
  }, [travelerCount, travelDate, hotelUpgrade, includeTravelInsurance, includeAirportTransfer, appliedCoupon?.code]);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      try {
        const u = getStoredUser();
        if (u) {
          if (u.email) setContactEmail(u.email);
          if (u.phone) setContactPhone(u.phone);
        }

        const stored = localStorage.getItem('pending_package');
        if (stored) {
          const parsed = JSON.parse(stored);
          if (parsed && (parsed.pkgId === packageId || !packageId)) {
            setCustomPackageData(parsed);
            if (parsed.hotelTier) setHotelUpgrade(parsed.hotelTier);
            if (parsed.travelDate || parsed.date) setTravelDate(parsed.travelDate || parsed.date);
            if (parsed.travelerCount) {
              const count = Math.max(1, Math.min(10, Number(parsed.travelerCount) || 2));
              setTravelerCount(count);
              const newTravelers = Array.from({ length: count }, () => ({
                name: '',
                age: '',
                gender: '',
                idType: 'Aadhaar / Passport',
              }));
              setTravelers(newTravelers);
            }
          }
        }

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
        console.error('Failed to load pending package from localStorage:', err);
      }
    }
  }, [packageId]);

  useEffect(() => {
    if (!packageId) {
      setPkgLoading(false);
      return;
    }
    setPkgLoading(true);
    setPkgError('');
    apiFetch(`/api/packages/${encodeURIComponent(packageId)}`)
      .then(async (res) => {
        if (!res.ok) {
          throw new Error(res.status === 404 ? 'Tour package not found.' : 'Failed to load tour package.');
        }
        return res.json();
      })
      .then((data) => {
        const fetched = data?.data || data;
        if (!fetched || !fetched.title) {
          throw new Error('Invalid package details.');
        }
        setLivePkg(fetched);
      })
      .catch(() => {
        setLivePkg(null);
        setPkgError('Unable to load tour package right now. Please try again.');
      })
      .finally(() => {
        setPkgLoading(false);
      });
  }, [packageId]);

  const [savedPassengersList, setSavedPassengersList] = useState([]);

  const basePkg = livePkg || customPackageData || {};
  const pkg = {
    ...basePkg,
    title: customPackageData?.title || basePkg.title || '',
    subtitle: customPackageData?.subtitle || basePkg.subtitle || basePkg.destinations || '',
    destinations: customPackageData?.subtitle || basePkg.subtitle || basePkg.destinations || '',
    duration: customPackageData?.duration || basePkg.duration || `${basePkg.durationDays || 5} Days`,
    category: customPackageData?.category || basePkg.category || 'Domestic',
    image: customPackageData?.image || basePkg.image || '/images/yatra_international_holiday_travel_packages_1.jpg',
    badge: customPackageData?.badge || basePkg.badge || 'Curated Package',
    badgeColor: customPackageData?.badgeColor || basePkg.badgeColor || 'bg-teal-600 text-white',
    inclusions: (customPackageData?.inclusions && customPackageData.inclusions.length > 0)
      ? customPackageData.inclusions
      : (basePkg.highlights || basePkg.inclusions || []),
    price: Number(basePkg.pricePerPerson || customPackageData?.basePrice || basePkg.basePrice || 0),
  };

  // Price calculations
  const getHotelUpgradeCost = () => {
    if (hotelUpgrade === '5star') return 9500;
    if (hotelUpgrade === '4star') return 4500;
    return 0; // 3star base
  };

  const selectedAddons = customPackageData?.selectedAddons || [];
  const addonsTotalPerPerson = selectedAddons.reduce((sum, a) => sum + (a.price || 0), 0);
  const transportMode = customPackageData?.transportMode || 'coach';
  const transportTotal = transportMode === 'private-suv' ? 8000 : transportMode === 'private-sedan' ? 5000 : 0;

  const hotelUpgradeCost = getHotelUpgradeCost();
  const pricePerPerson = pkg.price + hotelUpgradeCost + addonsTotalPerPerson;
  const packageBaseTotal = (pricePerPerson * travelerCount) + transportTotal;
  const insuranceTotal = includeTravelInsurance ? 299 * travelerCount : 0;
  const transferTotal = includeAirportTransfer ? 999 : 0;

  const subtotalBeforeDiscount = packageBaseTotal + insuranceTotal + transferTotal;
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
  const discountAmount = computeCouponDiscount(appliedCoupon, subtotalBeforeDiscount);
  const subtotal = Math.max(0, subtotalBeforeDiscount - discountAmount);
  const taxes = Math.round(subtotal * 0.05);
  const grandTotal = subtotal + taxes;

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
        body: JSON.stringify({ code, bookingType: 'PACKAGE', subtotal: subtotalBeforeDiscount }),
      });
      const data = await res.json();
      if (res.ok && data.success && data.data) {
        const saved = computeCouponDiscount(data.data, subtotalBeforeDiscount);
        setAppliedCoupon({ ...data.data, discountAmount: saved });
        setCouponSuccess(`Coupon "${data.data.code}" applied! You saved ₹${saved}.`);
        setCouponCode(data.data.code);
      } else {
        setAppliedCoupon(null);
        setCouponError(toUserFriendlyError(res.status, data.message, 'Invalid or expired offer code.', data.code));
      }
    } catch {
      setAppliedCoupon(null);
      setCouponError('Failed to validate coupon code. Please try again.');
    } finally {
      setCouponLoading(false);
    }
  };

  const updateTravelerCount = (count) => {
    const newCount = Math.max(1, Math.min(10, count));
    setTravelerCount(newCount);
    const newTravelers = [...travelers];
    if (newCount > travelers.length) {
      for (let i = travelers.length; i < newCount; i++) {
        newTravelers.push({ name: '', age: '', gender: '', idType: 'Aadhaar / Passport' });
      }
    } else {
      newTravelers.length = newCount;
    }
    setTravelers(newTravelers);
  };

  const updateTraveler = (index, field, value) => {
    const updated = [...travelers];
    if (field === 'age') {
      const sanitized = value.replace(/\D/g, '').slice(0, 3);
      if (sanitized === '' || Number(sanitized) <= 120) {
        updated[index][field] = sanitized;
      }
    } else {
      updated[index][field] = value;
    }
    setTravelers(updated);
    setFieldErrors((prev) => {
      const key = `t_${index}_${field}`;
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const handlePayNow = async (e) => {
    e.preventDefault();
    if (isSubmittingRef.current) return;
    setBookingError('');

    const missing = [];
    const nextFieldErrors = {};
    let firstErrorId = '';

    if (!String(contactEmail || '').trim()) {
      missing.push('Contact email address');
      nextFieldErrors.contactEmail = true;
      if (!firstErrorId) firstErrorId = 'pkg-contact-email';
    }
    const phoneDigits = String(contactPhone || '').replace(/\D/g, '');
    if (phoneDigits.length < 10) {
      missing.push('Valid 10-digit mobile number');
      nextFieldErrors.contactPhone = true;
      if (!firstErrorId) firstErrorId = 'pkg-contact-phone';
    }
    const activeTravelers = travelers.slice(0, travelerCount);
    activeTravelers.forEach((t, idx) => {
      const parts = [];
      if (!String(t?.name || '').trim()) {
        parts.push('full name');
        nextFieldErrors[`t_${idx}_name`] = true;
        if (!firstErrorId) firstErrorId = `pkg-traveler-${idx}-name`;
      }
      const ageNum = Number(t?.age);
      if (!t?.age || isNaN(ageNum) || ageNum < 1 || ageNum > 120) {
        parts.push('age');
        nextFieldErrors[`t_${idx}_age`] = true;
        if (!firstErrorId) firstErrorId = `pkg-traveler-${idx}-age`;
      }
      if (!['male', 'female', 'other'].includes(String(t?.gender || '').toLowerCase())) {
        parts.push('gender');
        nextFieldErrors[`t_${idx}_gender`] = true;
        if (!firstErrorId) firstErrorId = `pkg-traveler-${idx}-gender`;
      }
      if (parts.length > 0) missing.push(`Traveller ${idx + 1}: ${parts.join(', ')}`);
    });
    if (missing.length > 0) {
      setFieldErrors(nextFieldErrors);
      setBookingError(`Please complete required details: ${missing.join('; ')}`);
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
    let newBookingId = pendingBookingIdRef.current;

    try {
      if (!newBookingId) {
        const res = await apiFetch('/api/packages/book', {
          method: 'POST',
          body: JSON.stringify({
            packageId: pkg.id || packageId,
            travelersCount: travelerCount,
            travelDate: new Date(travelDate).toISOString(),
            hotelTier: hotelUpgrade,
            transportMode,
            selectedAddonIds: selectedAddons.map(a => a.id).filter(Boolean),
            includeTravelInsurance,
            includeAirportTransfer,
            includeTaxes: true,
            offerCode: appliedCoupon?.code || null,
            couponCode: appliedCoupon?.code || null,
            travelers: activeTravelers,
          })
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          setBookingError(
            toUserFriendlyError(
              res.status,
              data.message,
              'Something went wrong while creating your booking. Please try again.'
            )
          );
          isSubmittingRef.current = false;
          setIsProcessing(false);
          return;
        }
        newBookingId = data.booking?.id || data.data?.booking?.id;
        pendingBookingIdRef.current = newBookingId;
        paymentIdempotencyKeyRef.current = generateIdempotencyKey();
      }

      const paymentIdempotencyKey = paymentIdempotencyKeyRef.current || generateIdempotencyKey();
      paymentIdempotencyKeyRef.current = paymentIdempotencyKey;
      const paymentRes = await apiFetch('/api/payments/sessions', {
        method: 'POST',
        headers: { 'Idempotency-Key': paymentIdempotencyKey },
        body: JSON.stringify({
          bookingType: 'PACKAGE',
          bookingId: newBookingId,
          idempotencyKey: paymentIdempotencyKey,
        }),
      });
      const paymentData = await paymentRes.json();
      if (!paymentRes.ok || !paymentData.success) {
        if (paymentRes.status === 404 || paymentRes.status === 409) {
          pendingBookingIdRef.current = null;
        }
        paymentIdempotencyKeyRef.current = generateIdempotencyKey();
        setBookingError(
          toUserFriendlyError(
            paymentRes.status,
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
      console.error('Failed to post package booking to API:', err);
      paymentIdempotencyKeyRef.current = generateIdempotencyKey();
      setBookingError('Something went wrong while booking your package. Please check your connection and try again.');
      isSubmittingRef.current = false;
      setIsProcessing(false);
      return;
    }
  };

  if (!packageId) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="text-center space-y-3 p-8 bg-white rounded-3xl border border-slate-200 shadow-sm max-w-md mx-4">
          <div className="w-10 h-10 border-4 border-brand-scarlet border-t-transparent rounded-full animate-spin mx-auto"></div>
          <h2 className="text-base font-bold text-slate-800 font-serif">Redirecting to Packages...</h2>
          <p className="text-xs text-slate-500">Please choose a package from the catalog before proceeding to checkout.</p>
        </div>
      </div>
    );
  }

  if (pkgLoading) {
    return (
      <div className="min-h-screen flex flex-col bg-slate-50 text-slate-800 font-sans antialiased overflow-x-hidden">
        <Header />
        <div className="flex-1 flex items-center justify-center p-8">
          <div className="text-center space-y-3">
            <div className="w-10 h-10 border-3 border-brand-scarlet border-t-transparent rounded-full animate-spin mx-auto" />
            <p className="text-xs font-bold text-slate-600 uppercase tracking-wider">Loading package checkout...</p>
          </div>
        </div>
        <Footer />
      </div>
    );
  }

  if (pkgError && !customPackageData) {
    return (
      <div className="min-h-screen flex flex-col bg-slate-50 text-slate-800 font-sans antialiased overflow-x-hidden">
        <Header />
        <div className="flex-1 flex items-center justify-center p-8">
          <div className="max-w-md w-full bg-white rounded-3xl p-8 border border-slate-200 shadow-lg text-center space-y-4">
            <h2 className="text-xl font-serif font-bold text-slate-900">Package Unavailable</h2>
            <p className="text-xs text-slate-600 font-medium">{pkgError}</p>
            <Link href="/packages" className="inline-flex items-center justify-center px-5 py-2.5 rounded-xl bg-brand-scarlet text-white text-xs font-bold">
              Browse Packages
            </Link>
          </div>
        </div>
        <Footer />
      </div>
    );
  }

  return (
    <AuthGuard
      title="Login to Complete Package Booking"
      subtitle="Please log in or create an account to customize and confirm your holiday package booking."
      redirectTo="/packages"
    >
      <div className="min-h-screen flex flex-col bg-slate-50 text-slate-800 font-sans antialiased overflow-x-hidden">
        <Header />

      {/* TOP ROUTE CONTEXT BAR */}
      <div className="bg-white border-b border-slate-200/90 shadow-sm py-4 px-4 sm:px-6 lg:px-8 sticky top-16 sm:top-18 lg:top-20 z-30">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Link
              href="/packages"
              className="w-9 h-9 rounded-xl bg-slate-100 hover:bg-red-50 text-slate-700 hover:text-brand-scarlet border border-slate-200 flex items-center justify-center transition-all shadow-sm"
              title="Back to Packages"
            >
              <span className="material-symbols-outlined text-[18px]">arrow_back</span>
            </Link>
            <div>
              <h1 className="text-lg font-serif font-bold text-slate-900">Tour Package Checkout</h1>
              <p className="text-xs text-slate-500">{pkg.title} • {pkg.duration}</p>
            </div>
          </div>

          {/* Stepper Badge + 5-min timer */}
          <div className="flex items-center gap-2 text-xs font-extrabold flex-wrap">
            <span className={`px-3 py-1 rounded-full border flex items-center gap-1 font-mono ${secondsLeft <= 60 ? 'bg-red-50 text-red-700 border-red-300' : 'bg-amber-50 text-amber-900 border-amber-300'}`}>
              <span className="material-symbols-outlined text-[14px]">schedule</span>
              Hold: {String(Math.floor(secondsLeft / 60)).padStart(2, '0')}:{String(secondsLeft % 60).padStart(2, '0')}
            </span>
            <span className="px-3 py-1 rounded-full bg-teal-100 text-teal-800 border border-teal-300 flex items-center gap-1">
              ✓ Package Selected ({travelerCount} Travelers)
            </span>
            <span className="text-slate-300">➔</span>
            <span className="px-3 py-1 rounded-full bg-brand-scarlet text-white shadow-sm">
              Confirm &amp; Pay
            </span>
          </div>
        </div>
      </div>

      {/* MAIN CHECKOUT ARENA */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8 pb-24 lg:pb-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        
        {/* LEFT COLUMN: PACKAGE SUMMARY, TRAVELER DETAILS, OPTIONS, PAYMENT */}
        <div className="lg:col-span-8 space-y-6">
          
          {/* PACKAGE SUMMARY CARD */}
          <div className="bg-white rounded-3xl p-6 border border-slate-200/90 shadow-sm flex flex-col md:flex-row gap-6 items-center md:items-start">
            <img
              src={pkg.image}
              alt={pkg.title}
              className="w-full md:w-44 h-36 object-cover rounded-2xl shadow-md border border-slate-200 shrink-0"
            />
            <div className="flex-1 min-w-0 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="px-2.5 py-0.5 rounded-full bg-brand-scarlet/10 text-brand-scarlet text-[11px] font-bold">
                  {pkg.category}
                </span>
                <span className="px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[11px] font-bold">
                  {pkg.duration}
                </span>
                <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold ${pkg.badgeColor}`}>
                  {pkg.badge}
                </span>
              </div>
              <h2 className="text-xl font-serif font-bold text-slate-900 leading-snug">
                {pkg.title}
              </h2>
              <p className="text-xs text-slate-500 font-semibold">
                📍 {pkg.destinations}
              </p>
              
              {/* Key Inclusions Pills */}
              <div className="flex flex-wrap gap-1.5 pt-2">
                {(pkg.inclusions || []).map((inc, i) => (
                  <span key={i} className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 text-[11px] font-bold border border-emerald-200/60 flex items-center gap-1">
                    <span className="material-symbols-outlined text-[13px] text-emerald-600">check_circle</span>
                    {inc}
                  </span>
                ))}
              </div>
            </div>
          </div>

          {/* TRAVELER COUNT & HOTEL SELECTION */}
          <div className="bg-white rounded-3xl p-6 border border-slate-200/90 shadow-sm space-y-4">
            <h3 className="text-base font-serif font-bold text-slate-900 flex items-center gap-2">
              <span className="material-symbols-outlined text-brand-scarlet text-[20px]">group</span>
              Traveler Count &amp; Accommodation Options
            </h3>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {/* Departure Date */}
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 flex flex-col justify-between space-y-3">
                <div>
                  <label className="block text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                    Departure Date
                  </label>
                  <p className="text-sm font-bold text-slate-900 mt-0.5">
                    {new Date(travelDate).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}
                  </p>
                </div>
                <div>
                  <input
                    type="date"
                    value={travelDate}
                    min={new Date().toISOString().split('T')[0]}
                    onChange={(e) => setTravelDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-white border border-slate-300 text-xs font-bold text-slate-900 outline-none cursor-pointer shadow-xs focus:border-brand-scarlet transition-colors"
                  />
                </div>
              </div>

              {/* Number of Travelers */}
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 flex flex-col justify-between space-y-3">
                <div>
                  <label className="block text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                    Travelers
                  </label>
                  <p className="text-sm font-bold text-slate-900 mt-0.5">
                    {travelerCount} {travelerCount === 1 ? 'Person' : 'Person(s)'}
                  </p>
                </div>
                <div className="flex items-center justify-between bg-white px-3 py-1.5 rounded-xl border border-slate-300 shadow-xs">
                  <span className="text-xs font-semibold text-slate-600">Select Count:</span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => updateTravelerCount(travelerCount - 1)}
                      className="w-7 h-7 rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-300 font-bold text-slate-700 transition-all flex items-center justify-center cursor-pointer active:scale-95 text-sm"
                    >
                      -
                    </button>
                    <span className="font-extrabold text-sm w-7 text-center text-slate-900">{travelerCount}</span>
                    <button
                      type="button"
                      onClick={() => updateTravelerCount(travelerCount + 1)}
                      className="w-7 h-7 rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-300 font-bold text-slate-700 transition-all flex items-center justify-center cursor-pointer active:scale-95 text-sm"
                    >
                      +
                    </button>
                  </div>
                </div>
              </div>

              {/* Hotel Tier */}
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 flex flex-col justify-between space-y-3">
                <div>
                  <label className="block text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                    Hotel Category
                  </label>
                  <p className="text-sm font-bold text-slate-900 mt-0.5 truncate">
                    {hotelUpgrade === '5star' ? '5★ Luxury Resort' : hotelUpgrade === '4star' ? '4★ Deluxe Resort' : '3★ Standard Hotel'}
                  </p>
                </div>
                <div>
                  <select
                    value={hotelUpgrade}
                    onChange={(e) => setHotelUpgrade(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-white border border-slate-300 text-xs font-bold text-slate-900 outline-none cursor-pointer shadow-xs focus:border-brand-scarlet transition-colors truncate"
                  >
                    <option value="3star">3★ Stays (Base Included)</option>
                    <option value="4star">4★ Stays (+₹4,500/person)</option>
                    <option value="5star">5★ Stays (+₹9,500/person)</option>
                  </select>
                </div>
              </div>
            </div>
          </div>

          {/* CUSTOMIZED CONFIGURATION CARD */}
          {customPackageData && (
            <div className="bg-white rounded-3xl p-6 border border-amber-200/80 shadow-sm space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-serif font-bold text-slate-900 flex items-center gap-2">
                  <span className="material-symbols-outlined text-amber-600 text-[20px]">tune</span>
                  Customized Add-ons &amp; Travel Preferences
                </h3>
                <Link
                  href={`/customize-package?id=${encodeURIComponent(pkg.id || packageId)}`}
                  className="text-xs font-bold text-brand-scarlet hover:underline flex items-center gap-1"
                >
                  <span>Edit Customization</span>
                  <span className="material-symbols-outlined text-[14px]">edit</span>
                </Link>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="p-3 rounded-2xl bg-amber-50/50 border border-amber-200/60 flex items-center gap-3">
                  <span className="material-symbols-outlined text-amber-700 text-[20px]">directions_bus</span>
                  <div>
                    <span className="text-[10px] uppercase font-bold text-slate-400 block">Transit Vehicle</span>
                    <span className="font-bold text-slate-900">
                      {transportMode === 'private-suv'
                        ? 'Private Innova Crysta SUV (+₹8,000)'
                        : transportMode === 'private-sedan'
                        ? 'Private AC Sedan (+₹5,000)'
                        : 'BharatBenz AC Pushback Coach (Included)'}
                    </span>
                  </div>
                </div>

                <div className="p-3 rounded-2xl bg-amber-50/50 border border-amber-200/60 flex items-center gap-3">
                  <span className="material-symbols-outlined text-amber-700 text-[20px]">restaurant</span>
                  <div>
                    <span className="text-[10px] uppercase font-bold text-slate-400 block">Meal Plan</span>
                    <span className="font-bold text-slate-900">
                      {customPackageData.mealPlan === 'standard'
                        ? 'Regional Gourmet Buffet'
                        : '100% Pure Satvik Dining (No Onion/Garlic)'}
                    </span>
                  </div>
                </div>
              </div>

              {selectedAddons.length > 0 && (
                <div className="pt-2 space-y-2">
                  <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block">
                    Selected Experiences &amp; Passes ({selectedAddons.length})
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {selectedAddons.map(addon => (
                      <div
                        key={addon.id}
                        className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between text-xs"
                      >
                        <div className="flex items-center gap-2">
                          <span className="material-symbols-outlined text-[16px] text-emerald-600">check_circle</span>
                          <span className="font-semibold text-slate-800">{addon.label}</span>
                        </div>
                        <span className="font-extrabold text-brand-scarlet shrink-0">+₹{addon.price}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* CONTACT DETAILS FORM */}
          <div className="bg-white rounded-3xl p-6 border border-slate-200/90 shadow-sm space-y-4">
            <h3 className="text-base font-serif font-bold text-slate-900 flex items-center gap-2">
              <span className="material-symbols-outlined text-brand-scarlet text-[20px]">contact_mail</span>
              Primary Contact Information (For Voucher &amp; WhatsApp Sync)
            </h3>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  Email Address
                </label>
                <input
                  id="pkg-contact-email"
                  type="email"
                  value={contactEmail}
                  onChange={(e) => {
                    setContactEmail(e.target.value);
                    if (fieldErrors.contactEmail) setFieldErrors((prev) => ({ ...prev, contactEmail: false }));
                  }}
                  className={`w-full px-4 py-2.5 rounded-xl border text-sm font-bold text-slate-900 focus:bg-white focus:border-brand-scarlet outline-none transition-all ${
                    fieldErrors.contactEmail
                      ? 'border-red-500 ring-2 ring-red-500/30 bg-red-50/40'
                      : 'bg-slate-50 border-slate-200'
                  }`}
                  placeholder="your.email@gmail.com"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  Mobile Number (WhatsApp)
                </label>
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
                    id="pkg-contact-phone"
                    type="tel"
                    maxLength={10}
                    value={contactPhone.replace(/^\+91/, '').trim()}
                    onChange={(e) => {
                      const digits = e.target.value.replace(/\D/g, '').slice(0, 10);
                      setContactPhone(digits);
                      if (fieldErrors.contactPhone) setFieldErrors((prev) => ({ ...prev, contactPhone: false }));
                    }}
                    className="w-full px-3.5 py-2.5 bg-transparent text-sm font-bold text-slate-900 outline-none"
                    placeholder="98765 43210"
                  />
                </div>
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs font-semibold text-slate-600 cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={whatsappSync}
                onChange={(e) => setWhatsappSync(e.target.checked)}
                className="w-4 h-4 rounded text-brand-scarlet focus:ring-brand-scarlet accent-brand-scarlet"
              />
              <span>Send instant WhatsApp PDF tour voucher &amp; itinerary details to this mobile number</span>
            </label>
          </div>

          {/* TRAVELER DETAILS FORM */}
          <div className="bg-white rounded-3xl p-6 border border-slate-200/90 shadow-sm space-y-6">
            <h3 className="text-base font-serif font-bold text-slate-900 flex items-center gap-2">
              <span className="material-symbols-outlined text-brand-scarlet text-[20px]">badge</span>
              Traveler Information ({travelerCount} Person(s))
            </h3>

            {travelers.map((traveler, index) => (
              <div key={index} className="p-4 rounded-2xl bg-slate-50 border border-slate-200/90 space-y-3.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-extrabold text-slate-700 uppercase tracking-wider">
                    Traveler {index + 1} {index === 0 ? '• Primary Contact' : ''}
                  </span>
                  <span className="text-[11px] font-bold text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                    Verified Passenger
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
                          const updated = [...travelers];
                          updated[index].name = selectedProfile.name;
                          updated[index].age = String(selectedProfile.age);
                          updated[index].gender = selectedProfile.gender?.toLowerCase() || 'male';
                          setTravelers(updated);
                          setFieldErrors((prev) => {
                            const next = { ...prev };
                            delete next[`t_${index}_name`];
                            delete next[`t_${index}_age`];
                            delete next[`t_${index}_gender`];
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

                <div className="grid grid-cols-12 gap-3">
                  <div className="col-span-12 sm:col-span-6">
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Full Name (As per Govt ID)</label>
                    <input
                      id={`pkg-traveler-${index}-name`}
                      type="text"
                      value={traveler.name}
                      onChange={(e) => updateTraveler(index, 'name', e.target.value)}
                      className={`w-full px-3 py-2 rounded-xl border text-xs font-bold text-slate-900 focus:border-brand-scarlet outline-none transition-all ${
                        fieldErrors[`t_${index}_name`]
                          ? 'border-red-500 ring-2 ring-red-500/30 bg-red-50/40'
                          : 'bg-white border-slate-200'
                      }`}
                      placeholder="Enter full name"
                    />
                  </div>

                  <div className="col-span-6 sm:col-span-3">
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Age</label>
                    <input
                      id={`pkg-traveler-${index}-age`}
                      type="number"
                      min="1"
                      max="110"
                      value={traveler.age}
                      onChange={(e) => updateTraveler(index, 'age', e.target.value)}
                      onKeyDown={(e) => {
                        if (['e', 'E', '+', '-', '.'].includes(e.key)) e.preventDefault();
                      }}
                      className={`w-full px-3 py-2 rounded-xl border text-xs font-bold text-slate-900 focus:border-brand-scarlet outline-none transition-all ${
                        fieldErrors[`t_${index}_age`]
                          ? 'border-red-500 ring-2 ring-red-500/30 bg-red-50/40'
                          : 'bg-white border-slate-200'
                      }`}
                      placeholder="Age"
                    />
                  </div>

                  <div className="col-span-6 sm:col-span-3">
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Gender</label>
                    <select
                      id={`pkg-traveler-${index}-gender`}
                      value={traveler.gender}
                      onChange={(e) => updateTraveler(index, 'gender', e.target.value)}
                      className={`w-full px-3 py-2 rounded-xl border text-xs font-bold text-slate-900 focus:border-brand-scarlet outline-none cursor-pointer transition-all ${
                        fieldErrors[`t_${index}_gender`]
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

          {/* ADD-ONS & TRAVEL PROTECTION */}
          <div className="bg-white rounded-3xl p-6 border border-slate-200/90 shadow-sm space-y-4">
            <h3 className="text-base font-serif font-bold text-slate-900 flex items-center gap-2">
              <span className="material-symbols-outlined text-brand-scarlet text-[20px]">verified_user</span>
              Optional Add-ons &amp; Insurance Protection
            </h3>

            <div className="space-y-3">
              <label className="flex items-start justify-between p-4 rounded-2xl bg-slate-50 border border-slate-200 cursor-pointer hover:bg-slate-100/80 transition-all">
                <div className="flex items-start gap-3">
                  <input
                    type="checkbox"
                    checked={includeTravelInsurance}
                    onChange={(e) => setIncludeTravelInsurance(e.target.checked)}
                    className="w-5 h-5 rounded text-brand-scarlet focus:ring-brand-scarlet accent-brand-scarlet mt-0.5"
                  />
                  <div>
                    <span className="text-xs font-bold text-slate-900 block">Complete Comprehensive Travel Insurance</span>
                    <span className="text-[11px] text-slate-500">Covers medical emergencies, baggage loss, trip cancellation up to ₹5,00,000</span>
                  </div>
                </div>
                <span className="text-xs font-bold text-slate-900 shrink-0">₹299 / person</span>
              </label>

              <label className="flex items-start justify-between p-4 rounded-2xl bg-slate-50 border border-slate-200 cursor-pointer hover:bg-slate-100/80 transition-all">
                <div className="flex items-start gap-3">
                  <input
                    type="checkbox"
                    checked={includeAirportTransfer}
                    onChange={(e) => setIncludeAirportTransfer(e.target.checked)}
                    className="w-5 h-5 rounded text-brand-scarlet focus:ring-brand-scarlet accent-brand-scarlet mt-0.5"
                  />
                  <div>
                    <span className="text-xs font-bold text-slate-900 block">Private Airport / Railway Station Cab Transfer</span>
                    <span className="text-[11px] text-slate-500">Doorstep AC sedan pickup &amp; drop to airport or bus terminal</span>
                  </div>
                </div>
                <span className="text-xs font-bold text-slate-900 shrink-0">₹999 total</span>
              </label>
            </div>
          </div>

          {/* HOSTED HDFC SMARTGATEWAY CHECKOUT */}
          <div className="bg-white rounded-3xl p-6 border border-slate-200/90 shadow-sm space-y-3">
            <h3 className="text-base font-serif font-bold text-slate-900 flex items-center gap-2">
              <span className="material-symbols-outlined text-brand-scarlet text-[20px]">payments</span>
              HDFC SmartGateway Secure Payment
            </h3>
            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 flex items-start gap-3">
              <span className="material-symbols-outlined text-[22px] text-emerald-600 mt-0.5">verified_user</span>
              <div className="space-y-1">
                <p className="text-xs font-bold text-slate-900">
                  Pay securely via UPI, Cards, NetBanking, or EMI on HDFC&apos;s hosted checkout
                </p>
                <p className="text-[11px] text-slate-500 leading-relaxed">
                  Click &ldquo;Proceed to Pay&rdquo; to hold your tour reservation for 5 minutes and complete payment on HDFC Bank&apos;s encrypted payment page.
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN: FARE BREAKDOWN & CONFIRMATION */}
        <div className="lg:col-span-4 sticky top-36 space-y-6">
          {/* COUPON / PROMO CODE CARD */}
          <div className="bg-white rounded-3xl p-6 border border-slate-200/90 shadow-sm space-y-3">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <h3 className="text-sm font-serif font-bold text-slate-900 flex items-center gap-1.5">
                <span className="material-symbols-outlined text-[18px] text-amber-600">local_offer</span>
                <span>Promo &amp; Offers</span>
              </h3>
            </div>

            {appliedCoupon ? (
              <div className="p-3 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center justify-between">
                <div>
                  <span className="text-xs font-mono font-extrabold text-emerald-900">{appliedCoupon.code}</span>
                  <div className="text-[11px] font-bold text-emerald-700">Saved ₹{discountAmount.toLocaleString('en-IN')}</div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setAppliedCoupon(null);
                    setCouponCode('');
                    setCouponSuccess('');
                    setCouponError('');
                  }}
                  className="text-xs font-bold text-red-600 hover:underline cursor-pointer"
                >
                  Remove
                </button>
              </div>
            ) : (
              <div className="space-y-2">
                <div className="flex gap-2">
                  <input
                    type="text"
                    placeholder="ENTER COUPON CODE"
                    value={couponCode}
                    onChange={(e) => setCouponCode(e.target.value)}
                    className="flex-1 bg-slate-50 text-slate-900 uppercase font-mono font-bold text-xs px-3 py-2 rounded-xl border border-slate-200 outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => handleApplyCoupon()}
                    disabled={couponLoading}
                    className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer"
                  >
                    {couponLoading ? '...' : 'Apply'}
                  </button>
                </div>
                {couponError && <p className="text-[11px] font-semibold text-red-600">{couponError}</p>}
                {availableOffers.length > 0 && (
                  <div className="space-y-1.5 pt-1">
                    {availableOffers.map((offer) => (
                      <button
                        key={offer.id || offer.code}
                        type="button"
                        onClick={() => {
                          setCouponCode(offer.code);
                          handleApplyCoupon(offer.code);
                        }}
                        className="w-full text-left p-2 rounded-xl bg-amber-50/70 hover:bg-amber-100/80 border border-amber-200 transition-all cursor-pointer"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-mono text-xs font-extrabold text-amber-900">{offer.code}</span>
                          <span className="text-[10px] font-bold text-brand-scarlet uppercase">Apply</span>
                        </div>
                        <p className="text-[10px] text-slate-700">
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
                        <p className="text-[10px] text-slate-500">
                          Applicable on {offer.applicableOn === 'PACKAGE' ? 'package bookings' : 'all bookings'}
                        </p>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
            {couponSuccess && !couponError && (
              <p className="text-[11px] font-bold text-emerald-700">{couponSuccess}</p>
            )}
          </div>

          <div className="bg-white rounded-3xl p-6 border border-slate-200/90 shadow-xl space-y-6">
            <h3 className="text-lg font-serif font-bold text-slate-900 border-b border-slate-100 pb-3">
              Package Fare Breakdown
            </h3>

            <div className="space-y-3 text-xs">
              <div className="flex justify-between items-center text-slate-600">
                <span>Base Package Price ({travelerCount}x ₹{pkg.price.toLocaleString('en-IN')})</span>
                <span className="font-bold text-slate-900">₹{(pkg.price * travelerCount).toLocaleString('en-IN')}</span>
              </div>

              {hotelUpgradeCost !== 0 && (
                <div className="flex justify-between items-center text-slate-600">
                  <span>Hotel Stay Upgrade ({travelerCount}x ₹{hotelUpgradeCost.toLocaleString('en-IN')})</span>
                  <span className="font-bold text-slate-900">
                    +₹{(hotelUpgradeCost * travelerCount).toLocaleString('en-IN')}
                  </span>
                </div>
              )}

              {transportTotal > 0 && (
                <div className="flex justify-between items-center text-slate-600">
                  <span>Private Transport Upgrade</span>
                  <span className="font-bold text-slate-900">+₹{transportTotal.toLocaleString('en-IN')}</span>
                </div>
              )}

              {addonsTotalPerPerson > 0 && (
                <div className="flex justify-between items-center text-slate-600">
                  <span>Activity &amp; Pass Add-ons ({travelerCount}x ₹{addonsTotalPerPerson.toLocaleString('en-IN')})</span>
                  <span className="font-bold text-slate-900">+₹{(addonsTotalPerPerson * travelerCount).toLocaleString('en-IN')}</span>
                </div>
              )}

              {includeTravelInsurance && (
                <div className="flex justify-between items-center text-slate-600">
                  <span>Comprehensive Travel Protection ({travelerCount}x ₹299)</span>
                  <span className="font-bold text-slate-900">₹{insuranceTotal.toLocaleString('en-IN')}</span>
                </div>
              )}

              {includeAirportTransfer && (
                <div className="flex justify-between items-center text-slate-600">
                  <span>Doorstep Airport/Terminal Cab Transfer</span>
                  <span className="font-bold text-slate-900">₹{transferTotal.toLocaleString('en-IN')}</span>
                </div>
              )}

              {appliedCoupon && discountAmount > 0 && (
                <div className="flex justify-between items-center text-emerald-700 font-bold">
                  <span>Coupon Discount ({appliedCoupon.code})</span>
                  <span>-₹{discountAmount.toLocaleString('en-IN')}</span>
                </div>
              )}

              <div className="flex justify-between items-center text-slate-600">
                <span>GST (5% Statutory Tax)</span>
                <span className="font-bold text-slate-900">₹{taxes.toLocaleString('en-IN')}</span>
              </div>

              <div className="flex justify-between items-center text-emerald-700 font-bold pt-1 border-t border-slate-100">
                <span>Platform Booking Fee</span>
                <span className="bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200 text-emerald-800">₹0 (FREE)</span>
              </div>
            </div>

            <div className="pt-4 border-t border-slate-200 flex items-baseline justify-between">
              <div>
                <span className="block text-[11px] font-bold text-slate-400 uppercase tracking-wider">Total Amount payable</span>
                <span className="text-2xl font-black text-slate-900">₹{grandTotal.toLocaleString('en-IN')}</span>
              </div>
              <span className="text-[10px] text-emerald-600 font-bold bg-emerald-50 px-2 py-1 rounded-full border border-emerald-200">
                All Inclusive
              </span>
            </div>

            {bookingError && (
              <div className="p-3.5 rounded-2xl bg-red-50 border border-red-200 text-red-700 text-xs font-bold flex items-center gap-2">
                <span className="material-symbols-outlined text-[18px] text-red-500">error</span>
                <span>{bookingError}</span>
              </div>
            )}

            <button
              type="button"
              onClick={handlePayNow}
              disabled={isProcessing}
              className={`w-full py-4 rounded-2xl bg-brand-scarlet hover:bg-brand-hover text-white font-bold text-sm uppercase tracking-wider shadow-lg shadow-red-600/30 transition-all active:scale-95 flex items-center justify-center gap-2 cursor-pointer ${
                isProcessing ? 'opacity-70 cursor-not-allowed' : ''
              }`}
            >
              {isProcessing ? (
                <>
                  <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                  <span>Redirecting to HDFC...</span>
                </>
              ) : (
                <>
                  <span className="material-symbols-outlined text-[18px]">lock</span>
                  <span>Proceed to Pay ₹{grandTotal.toLocaleString('en-IN')}</span>
                </>
              )}
            </button>

            <div className="text-[11px] text-slate-500 text-center flex items-center justify-center gap-1.5 pt-1">
              <span className="material-symbols-outlined text-[15px] text-emerald-600">verified_user</span>
              <span>256-Bit SSL Encrypted. Guaranteed Instant Voucher</span>
            </div>
          </div>
        </div>
      </main>

      {/* MOBILE STICKY BOTTOM ACTION BAR */}
      <div className="fixed bottom-0 left-0 right-0 z-40 lg:hidden p-3 bg-white/95 backdrop-blur-md border-t border-slate-200 shadow-2xl flex items-center justify-between">
        <div>
          <div className="text-[10px] uppercase font-bold tracking-wider text-slate-500">Total Payable</div>
          <div className="text-lg font-black text-brand-scarlet">₹{grandTotal.toLocaleString('en-IN')}</div>
        </div>
        <button
          type="button"
          onClick={handlePayNow}
          disabled={isProcessing}
          className={`py-2.5 px-5 rounded-xl bg-brand-scarlet hover:bg-brand-hover text-white font-bold text-xs uppercase tracking-wider transition-all shadow-md flex items-center gap-1.5 cursor-pointer active:scale-95 ${
            isProcessing ? 'opacity-70 cursor-not-allowed' : ''
          }`}
        >
          {isProcessing ? (
            <>
              <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
              <span>Redirecting...</span>
            </>
          ) : (
            <>
              <span className="material-symbols-outlined text-[16px]">lock</span>
              <span>Proceed to Pay</span>
            </>
          )}
        </button>
      </div>

        <Footer />
      </div>
    </AuthGuard>
  );
}

export default function PackageCheckoutPage() {
  return (
    <Suspense fallback={
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="w-10 h-10 border-4 border-brand-scarlet border-t-transparent rounded-full animate-spin"></div>
      </div>
    }>
      <PackageCheckoutContent />
    </Suspense>
  );
}
