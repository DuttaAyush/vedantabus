'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import Header from '@/components/site/Header';
import Footer from '@/components/site/Footer';
import { apiFetch, API_BASE_URL, toUserFriendlyError } from '@/lib/api';

const resolvePackageImageUrl = (raw) => {
  if (!raw || typeof raw !== 'string') return '/images/yatra_all_india_spiritual_darshan_bus_tickets_holiday_packages_9.jpg';
  if (raw.startsWith('/uploads/')) {
    return `${API_BASE_URL.replace(/\/+$/, '')}${raw}`;
  }
  return raw;
};
import AuthGuard from '@/components/auth/AuthGuard';
import { getStoredUser, getUserAvatar } from '@/lib/auth';
import PrintableBoardingPassModal from '@/components/site/PrintableBoardingPassModal';

const resolveBookingDisplayStatus = (booking) => {
  const rawStatus = booking?.status || 'Confirmed';
  const latestPaymentStatus = booking?.payments?.[0]?.status || null;
  const expired =
    rawStatus === 'Pending' &&
    booking?.paymentExpiresAt &&
    new Date(booking.paymentExpiresAt) <= new Date();

  if (latestPaymentStatus === 'REFUND_PENDING' && rawStatus !== 'Refunded') return 'Refund Pending';
  if (rawStatus === 'Refunded' || latestPaymentStatus === 'REFUNDED') return 'Refunded';
  if (rawStatus === 'Confirmed') return 'Confirmed';
  if (rawStatus === 'Cancelled') {
    if (latestPaymentStatus === 'FAILED') return 'Payment Failed';
    if (latestPaymentStatus === 'CANCELLED') return 'Payment Cancelled';
    if (latestPaymentStatus === 'EXPIRED') return 'Payment Expired';
    return 'Cancelled';
  }
  if (latestPaymentStatus === 'FAILED') return 'Payment Failed';
  if (latestPaymentStatus === 'CANCELLED') return 'Payment Cancelled';
  if (latestPaymentStatus === 'EXPIRED' || expired) return 'Payment Expired';
  return 'Payment Pending';
};

const getStatusBadgeMeta = (trip) => {
  const label = trip?.displayStatus || (trip?.status === 'Pending' ? 'Payment Pending' : trip?.status || 'Confirmed');
  if (label === 'Confirmed') {
    return { label, tone: 'emerald', icon: 'check_circle', ticketLabel: 'CONFIRMED TICKET', pkgLabel: 'Voucher Active', paidLabel: 'Fully Paid' };
  }
  if (label === 'Refunded') {
    return { label, tone: 'purple', icon: 'currency_exchange', ticketLabel: 'REFUNDED TICKET', pkgLabel: 'Refunded', paidLabel: 'Refunded' };
  }
  if (label === 'Refund Pending') {
    return { label, tone: 'purple', icon: 'schedule', ticketLabel: 'REFUND PENDING', pkgLabel: 'Refund Pending', paidLabel: 'Manual Refund Review' };
  }
  if (label === 'Payment Pending') {
    return { label, tone: 'amber', icon: 'schedule', ticketLabel: 'PAYMENT PENDING', pkgLabel: 'Payment Pending', paidLabel: 'Awaiting Payment' };
  }
  return {
    label,
    tone: 'red',
    icon: label === 'Payment Failed' ? 'error' : label === 'Payment Expired' ? 'timer_off' : 'cancel',
    ticketLabel: label.toUpperCase(),
    pkgLabel: label,
    paidLabel: label,
  };
};

const FAILED_DISPLAY_STATUSES = new Set([
  'Payment Failed',
  'Payment Expired',
  'Payment Cancelled',
  'Cancelled',
]);

const getTripDisplayLabel = (trip) =>
  trip?.displayStatus || (trip?.status === 'Pending' ? 'Payment Pending' : trip?.status || 'Confirmed');

const isSuccessfulTrip = (trip) => getTripDisplayLabel(trip) === 'Confirmed';

const isFailedTrip = (trip) => FAILED_DISPLAY_STATUSES.has(getTripDisplayLabel(trip));

const getPaymentStatusMeta = (payment) => {
  const status = String(payment?.status || '').toUpperCase();
  if (status === 'SUCCESS') return { label: 'Payment Successful', tone: 'emerald', icon: 'check_circle' };
  if (status === 'REFUNDED') return { label: 'Refunded', tone: 'purple', icon: 'currency_exchange' };
  if (status === 'REFUND_PENDING') return { label: 'Refund Pending', tone: 'purple', icon: 'schedule' };
  if (status === 'PENDING' || status === 'CREATED') return { label: 'Pending Verification', tone: 'amber', icon: 'schedule' };
  if (status === 'FAILED') return { label: 'Payment Failed', tone: 'red', icon: 'error' };
  if (status === 'CANCELLED') return { label: 'Payment Cancelled', tone: 'red', icon: 'cancel' };
  if (status === 'EXPIRED') return { label: 'Payment Expired', tone: 'red', icon: 'timer_off' };
  return { label: status || 'Unknown', tone: 'slate', icon: 'receipt_long' };
};

const extractPackageCustomization = (fareBreakdown) => {
  const addons = Array.isArray(fareBreakdown?.addons) ? fareBreakdown.addons : [];
  let hotelTier = '';
  let transportMode = '';
  for (const addon of addons) {
    const label = String(addon?.label || '');
    const hotelMatch = label.match(/Hotel Upgrade \((3star|4star|5star)\)/i);
    if (hotelMatch) hotelTier = hotelMatch[1].toLowerCase();
    const transportMatch = label.match(/Private Transport \((private-suv|private-sedan|coach)\)/i);
    if (transportMatch) transportMode = transportMatch[1].toLowerCase();
  }
  return { hotelTier, transportMode };
};

const getTripSortTime = (trip) => {
  const candidate =
    trip?.bookedAt ||
    trip?.paidAt ||
    trip?.bookingDate ||
    trip?.paymentCreatedAt ||
    trip?.rawDepDate;
  if (!candidate) return 0;
  const ms = new Date(candidate).getTime();
  return Number.isNaN(ms) ? 0 : ms;
};

const formatTripTransactionTime = (trip) => {
  const candidate = trip?.paidAt || trip?.paymentCreatedAt || trip?.bookingDate || trip?.bookedAt;
  if (!candidate) return null;
  const d = new Date(candidate);
  if (Number.isNaN(d.getTime())) return null;
  const formatted = d.toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
  const isFailed = isFailedTrip(trip);
  const label = isFailed ? 'Failed at' : trip?.paidAt ? 'Paid at' : 'Booked at';
  return { label, formatted, isFailed };
};

export default function CustomerProfilePage() {
  const [activeTab, setActiveTab] = useState('upcoming'); // 'upcoming' | 'past' | 'wallet' | 'passengers'
  const [upcomingFilter, setUpcomingFilter] = useState('successful'); // 'all' | 'successful' | 'failed'
  const [upcomingTypeFilter, setUpcomingTypeFilter] = useState('all'); // 'all' | 'package' | 'bus'
  const [pastFilter, setPastFilter] = useState('all'); // 'all' | 'successful' | 'failed'
  const [pastTypeFilter, setPastTypeFilter] = useState('all'); // 'all' | 'package' | 'bus'
  const [myPayments, setMyPayments] = useState([]);
  const [paymentsLoading, setPaymentsLoading] = useState(true);
  const [paymentsStatusFilter, setPaymentsStatusFilter] = useState('all');
  const [paymentsTypeFilter, setPaymentsTypeFilter] = useState('all');
  const [selectedTrackBus, setSelectedTrackBus] = useState(null);
  const [isGpsModalOpen, setIsGpsModalOpen] = useState(false);
  const [upcomingTrips, setUpcomingTrips] = useState([]);
  const [pastTrips, setPastTrips] = useState([]);
  const [userProfile, setUserProfile] = useState(null);
  const [shareToast, setShareToast] = useState('');
  const [isBoardingPassModalOpen, setIsBoardingPassModalOpen] = useState(false);
  const [selectedBoardingPassTrip, setSelectedBoardingPassTrip] = useState(null);

  // Cancellation Modal State
  const [cancelModalTrip, setCancelModalTrip] = useState(null);
  const [isCancelModalOpen, setIsCancelModalOpen] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);
  const [cancelReason, setCancelReason] = useState('Change of travel plans');
  const [cancelError, setCancelError] = useState('');

  const openCancelModal = (trip) => {
    setCancelModalTrip(trip);
    setCancelReason('Change of travel plans');
    setCancelError('');
    setIsCancelModalOpen(true);
  };

  const openBoardingPassModal = (trip) => {
    const fallbackPassengers =
      (trip.passengers && trip.passengers.length > 0 && trip.passengers) ||
      (trip.travelers && trip.travelers.length > 0 && trip.travelers) ||
      [{
        name: userProfile?.name || 'Primary Traveller',
        seat: trip.isPackage ? `${trip.travelerCount || 1} Traveller(s)` : (Array.isArray(trip.seats) ? trip.seats.join(', ') : (trip.seats || 'Assigned')),
        age: '',
        gender: '',
      }];

    setSelectedBoardingPassTrip({
      id: trip.bookingId || trip.id,
      bookingId: trip.bookingId || trip.id,
      status: trip.displayStatus || trip.status || 'Confirmed',
      operator: trip.operator || (trip.isPackage ? 'VedantaBus Tours' : 'Luxury Gold Express'),
      busType: trip.busType || (trip.isPackage ? (trip.transportMode === 'private-suv' ? 'Innova Crysta SUV' : trip.transportMode === 'private-sedan' ? 'Private AC Sedan' : 'BharatBenz Luxury Coach') : 'Volvo 9600 AC Sleeper'),
      busPlate: trip.busPlate || 'MH-12-QZ-8812',
      from: trip.from || (trip.isPackage ? (trip.route?.split('➔')[0]?.trim() || 'Nagpur') : 'Nagpur'),
      fromStation: trip.fromStation || `${trip.from || 'Nagpur'} Central Terminal`,
      to: trip.to || (trip.isPackage ? (trip.route?.split('➔')[1]?.trim() || trip.title) : 'Pune'),
      toStation: trip.toStation || `${trip.to || 'Pune'} Terminal Lounge`,
      depTime: trip.depTime || '20:30',
      depDate: trip.depDate || trip.date || trip.departureDate || 'Scheduled Journey',
      arrTime: trip.arrTime || '07:00',
      arrDate: trip.arrDate || 'Next Morning',
      duration: trip.duration || '10h 30m',
      seats: Array.isArray(trip.seats) ? trip.seats : (trip.seatNumbers ? trip.seatNumbers : [trip.seats || 'L1']),
      passengers: fallbackPassengers,
      totalFare: trip.totalFare || trip.totalAmount || trip.paidAmount || 850,
      driverName: trip.driverName || 'Assigned Fleet Captain',
      driverPhone: trip.driverPhone || 'Shared on departure',
      reportingTime: '30 mins before scheduled departure',
      isPackage: !!trip.isPackage,
      packageTitle: trip.title || '',
      category: trip.category || '',
      hotelTier: trip.hotelTier || '',
      transportMode: trip.transportMode || '',
      travelerCount: trip.travelerCount || trip.passengerCount || 1,
      selectedAddons: trip.selectedAddons || [],
      itinerary: trip.itinerary || null,
      fareBreakdown: trip.fareBreakdown || null,
      merchantOrderId: trip.merchantOrderId || null,
      providerTransactionId: trip.providerTransactionId || null,
      paymentMethod: trip.paymentMethod || null,
      paidAt: trip.paidAt || null,
      isReceipt: false,
      paymentStatus: trip.paymentStatus || '',
      rawPaymentStatus: trip.paymentStatus || '',
      paymentErrorMessage: '',
    });
    setIsBoardingPassModalOpen(true);
  };

  const openReceiptModal = (payment) => {
    if (!payment) return;
    const isPackage = payment.bookingType === 'PACKAGE';
    const b = payment.busBooking;
    const pb = payment.packageBooking;
    const statusMeta = getPaymentStatusMeta(payment);
    const { hotelTier, transportMode } = extractPackageCustomization(pb?.fareBreakdown);
    const trip = b?.trip;
    const pkg = pb?.package;

    const passengers = isPackage
      ? (Array.isArray(pb?.passengerDetails) && pb.passengerDetails.length > 0
          ? pb.passengerDetails
          : [{ name: userProfile?.name || 'Primary Traveller', seat: `${pb?.travelersCount || 1} Traveller(s)`, age: '', gender: '' }])
      : (Array.isArray(b?.passengerDetails) && b.passengerDetails.length > 0
          ? b.passengerDetails
          : (b?.seatNumbers || ['L1']).map((seat, idx) => ({
              name: idx === 0 ? userProfile?.name || 'Primary Passenger' : `Passenger ${idx + 1}`,
              seat,
              age: '',
              gender: '',
            })));

    setSelectedBoardingPassTrip({
      id: (isPackage ? payment.packageBookingId : payment.busBookingId) || payment.id,
      bookingId: (isPackage ? payment.packageBookingId : payment.busBookingId) || payment.merchantOrderId,
      status: (isPackage ? pb?.status : b?.status) || statusMeta.label,
      paymentStatus: statusMeta.label,
      rawPaymentStatus: payment.status || '',
      paymentErrorMessage: '',
      isReceipt: true,
      operator: isPackage ? 'VedantaBus Tours' : trip?.bus?.busStyle === 'sleeper' ? 'Luxury Gold Express' : 'Express Fleet',
      busType: trip?.bus?.type || 'Volvo 9600 AC Sleeper',
      busPlate: trip?.bus?.plateNumber || 'Assigned Coach',
      from: trip?.route?.originCity || 'Origin',
      fromStation: `${trip?.route?.originCity || 'Origin'} Terminal`,
      to: trip?.route?.destinationCity || (pkg?.title || 'Destination'),
      toStation: `${trip?.route?.destinationCity || 'Destination'} Terminal`,
      depTime: trip?.departureDatetime ? new Date(trip.departureDatetime).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Kolkata' }) : '—',
      depDate: isPackage
        ? (pb?.travelDate ? new Date(pb.travelDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : 'Scheduled')
        : (trip?.departureDatetime ? new Date(trip.departureDatetime).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }) : 'Scheduled'),
      arrTime: trip?.arrivalDatetime ? new Date(trip.arrivalDatetime).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Kolkata' }) : '—',
      arrDate: trip?.arrivalDatetime ? new Date(trip.arrivalDatetime).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }) : '—',
      duration: isPackage ? `${pkg?.durationDays || 5} Days` : 'Intercity',
      seats: Array.isArray(b?.seatNumbers) ? b.seatNumbers : ['Included'],
      passengers,
      totalFare: Number(payment.amount || (isPackage ? pb?.totalAmount : b?.totalAmount) || 0),
      isPackage,
      packageTitle: pkg?.title || '',
      category: pkg?.category || '',
      hotelTier,
      transportMode,
      travelerCount: pb?.travelersCount || passengers.length || 1,
      selectedAddons: [],
      itinerary: pkg?.itinerary || null,
      fareBreakdown: (isPackage ? pb?.fareBreakdown : b?.fareBreakdown) || null,
      merchantOrderId: payment.merchantOrderId || null,
      providerTransactionId: payment.providerTransactionId || payment.providerOrderId || null,
      paymentMethod: payment.paymentMethod || null,
      paidAt: payment.paidAt || payment.createdAt || null,
    });
    setIsBoardingPassModalOpen(true);
  };

  const confirmCancelBooking = async () => {
    if (!cancelModalTrip) return;
    setIsCancelling(true);
    setCancelError('');
    try {
      const payloadBody = JSON.stringify({ reason: cancelReason });
      const res = !cancelModalTrip.isPackage
        ? await apiFetch(`/api/bookings/${cancelModalTrip.id}`, { method: 'DELETE', body: payloadBody })
        : await apiFetch(`/api/packages/cancel/${cancelModalTrip.id || cancelModalTrip.bookingId}`, {
            method: 'POST',
            body: payloadBody,
          });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data?.success === false) {
        setCancelError(data?.message || 'Unable to cancel this booking right now. Please try again.');
        return;
      }

      setUpcomingTrips((prev) =>
        prev.map((t) =>
          t.id === cancelModalTrip.id
            ? { ...t, status: 'Cancelled', displayStatus: 'Cancelled' }
            : t
        )
      );

      if (data?.data?.refundRequested || data?.refundRequested) {
        setShareToast('Booking cancelled. Admin/support has been notified about your refund request.');
        setTimeout(() => setShareToast(''), 5000);
      }

      if (typeof window !== 'undefined') {
        const localUser = getStoredUser();
        const userTripsKey = localUser?.id ? `user_trips_${localUser.id}` : (localUser?.phone ? `user_trips_${localUser.phone}` : 'user_trips');
        const stored = localStorage.getItem(userTripsKey);
        if (stored) {
          try {
            const parsed = JSON.parse(stored);
            const updated = parsed.map((t) =>
              t.id === cancelModalTrip.id ? { ...t, status: 'Cancelled', displayStatus: 'Cancelled' } : t
            );
            localStorage.setItem(userTripsKey, JSON.stringify(updated));
          } catch {}
        }
      }
      setIsCancelModalOpen(false);
      setCancelModalTrip(null);
      setCancelError('');
    } catch (err) {
      console.error('Failed to cancel booking:', err);
      setCancelError('Network error while cancelling booking. Please check your connection and try again.');
    } finally {
      setIsCancelling(false);
    }
  };

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const tabParam = new URLSearchParams(window.location.search).get('tab');
      if (tabParam === 'payments' || tabParam === 'wallet') {
        setActiveTab('wallet');
      } else if (tabParam && ['upcoming', 'past', 'passengers'].includes(tabParam)) {
        setActiveTab(tabParam);
      }
    }

    const localUser = getStoredUser();
    if (localUser) {
      setUserProfile(localUser);
    }

    const getIstDateKey = (value) => {
      if (!value) return null;
      const d = new Date(value);
      if (isNaN(d.getTime())) return null;
      return d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
    };

    const isPastTrip = (t) => {
      if (t.status === 'Pending' || t.displayStatus === 'Payment Pending') return false;
      if (t.status === 'Completed') return true;
      const todayKey = getIstDateKey(new Date());
      const depKey = getIstDateKey(t.rawDepDate);
      if (depKey && todayKey && depKey < todayKey) return true;
      if (t.isPackage && t.rawDepDate) {
        const d = new Date(t.rawDepDate);
        if (!isNaN(d.getTime()) && d.getTime() + 24 * 60 * 60 * 1000 < Date.now()) return true;
        return false;
      }
      const cutoffDate = t.rawArrDate || t.rawDepDate;
      if (cutoffDate) {
        const d = new Date(cutoffDate);
        if (!isNaN(d.getTime()) && d.getTime() < Date.now()) return true;
      }
      const dateStr = t.date || t.depDate;
      if (dateStr && typeof dateStr === 'string') {
        const cleaned = dateStr.replace(/^(Today|Tomorrow),\s*/i, '').trim();
        const withYear = /\d{4}/.test(cleaned) ? cleaned : `${cleaned} ${new Date().getFullYear()}`;
        const d = new Date(withYear);
        if (!isNaN(d.getTime()) && d.getFullYear() > 2020) {
          const parsedKey = getIstDateKey(d);
          if (parsedKey && todayKey && parsedKey < todayKey) return true;
          if (d.getTime() < Date.now()) return true;
        }
      }
      return false;
    };

    const userTripsKey = localUser?.id ? `user_trips_${localUser.id}` : (localUser?.phone ? `user_trips_${localUser.phone}` : 'user_trips');
    if (typeof window !== 'undefined') {
      try {
        const stored = localStorage.getItem(userTripsKey);
        if (stored) {
          const parsed = JSON.parse(stored);
          if (Array.isArray(parsed)) {
            const sortedParsed = [...parsed].sort((a, b) => getTripSortTime(b) - getTripSortTime(a));
            setUpcomingTrips(sortedParsed.filter(t => !isPastTrip(t)));
            setPastTrips(sortedParsed.filter(t => isPastTrip(t)));
          }
        } else {
          setUpcomingTrips([]);
          setPastTrips([]);
        }
      } catch (err) {
        console.error('Failed to load trips from localStorage:', err);
      }
    } else {
      setUpcomingTrips([]);
      setPastTrips([]);
    }

    // Load user saved passengers
    const passengersKey = localUser?.id ? `saved_passengers_${localUser.id}` : (localUser?.phone ? `saved_passengers_${localUser.phone}` : 'saved_passengers');
    if (typeof window !== 'undefined') {
      try {
        const storedP = localStorage.getItem(passengersKey) || localStorage.getItem('saved_passengers');
        const selfPassenger = localUser?.name ? [
          { id: 'sp1', name: localUser.name, age: localUser.age || 30, gender: localUser.gender || 'Male', relation: 'Self' }
        ] : [];

        if (storedP) {
          const parsedP = JSON.parse(storedP);
          // Filter out legacy mock family members
          const cleanedP = Array.isArray(parsedP)
            ? parsedP.filter(p => !['Sneha Patel', 'Aarav Patel', 'Suresh Patel'].includes(p.name))
            : [];
          if (cleanedP.length > 0) {
            setSavedPassengers(cleanedP);
            localStorage.setItem(passengersKey, JSON.stringify(cleanedP));
          } else {
            setSavedPassengers(selfPassenger);
            if (selfPassenger.length > 0) {
              localStorage.setItem(passengersKey, JSON.stringify(selfPassenger));
            }
          }
        } else {
          setSavedPassengers(selfPassenger);
          if (selfPassenger.length > 0) {
            localStorage.setItem(passengersKey, JSON.stringify(selfPassenger));
          }
        }
      } catch {}
    }

    // Fetch user saved passengers from DB (syncing with localStorage cache)
    apiFetch('/api/users/passengers')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        const dbList = Array.isArray(data?.data) ? data.data : null;
        if (dbList && dbList.length > 0) {
          setSavedPassengers(dbList);
          try {
            localStorage.setItem(passengersKey, JSON.stringify(dbList));
          } catch {}
        }
      })
      .catch(() => {});

    // Fetch user profile from DB
    apiFetch('/api/users/profile')
      .then(res => res.ok ? res.json() : null)
      .then(data => {
        if (data && (data.data || data.name)) {
          setUserProfile(data.data || data);
        }
      })
      .catch(() => {});

    // Fetch user bookings from DB
    apiFetch('/api/users/my-bookings')
      .then(res => res.ok ? res.json() : null)
      .then(data => {
        if (!data) return; // API failed — keep whatever is in localStorage

        const busBookings = data?.data?.busBookings || data?.busBookings || [];
        const packageBookings = data?.data?.packageBookings || data?.packageBookings || [];
        
        const mappedBus = busBookings.map(b => ({
          id: b.id,
          operator: b.trip?.bus?.busStyle === 'sleeper' ? 'Luxury Gold Express' : 'Express Fleet',
          busType: b.trip?.bus?.type || 'Volvo Multi-Axle AC Sleeper',
          busPlate: b.trip?.bus?.plateNumber || 'MH-12-QZ-8812',
          from: b.trip?.route?.originCity || 'Nagpur',
          fromStation: `${b.trip?.route?.originCity || 'Nagpur'} Terminal`,
          depTime: b.trip?.departureDatetime ? new Date(b.trip.departureDatetime).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' }) : '08:30 PM',
          depDate: (b.trip?.departureDatetime || b.bookingDate || b.payments?.[0]?.paidAt || b.payments?.[0]?.createdAt)
            ? new Date(b.trip?.departureDatetime || b.bookingDate || b.payments?.[0]?.paidAt || b.payments?.[0]?.createdAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })
            : 'Past Trip',
          rawDepDate: b.trip?.departureDatetime || b.bookingDate || null,
          to: b.trip?.route?.destinationCity || 'Pune',
          toStation: `${b.trip?.route?.destinationCity || 'Pune'} Terminal`,
          arrTime: b.trip?.arrivalDatetime ? new Date(b.trip.arrivalDatetime).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' }) : '07:00 AM',
          arrDate: (b.trip?.arrivalDatetime || b.trip?.departureDatetime || b.bookingDate)
            ? new Date(b.trip?.arrivalDatetime || b.trip?.departureDatetime || b.bookingDate).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })
            : 'Past Trip',
          rawArrDate: b.trip?.arrivalDatetime || null,
          seats: b.seatNumbers || ['L1'],
          passengerCount: b.seatNumbers?.length || 1,
          passengers: Array.isArray(b.passengerDetails) && b.passengerDetails.length > 0 ? b.passengerDetails : undefined,
          fareBreakdown: b.fareBreakdown || null,
          totalFare: Number(b.totalAmount || 850),
          status: b.status || 'Confirmed',
          displayStatus: resolveBookingDisplayStatus(b),
          paymentStatus: b.payments?.[0]?.status || null,
          paymentId: b.payments?.[0]?.id || null,
          merchantOrderId: b.payments?.[0]?.merchantOrderId || null,
          providerTransactionId: b.payments?.[0]?.providerTransactionId || null,
          paymentMethod: b.payments?.[0]?.paymentMethod || null,
          paidAt: b.payments?.[0]?.paidAt || null,
          paymentCreatedAt: b.payments?.[0]?.createdAt || null,
          bookingDate: b.bookingDate || null,
          bookedAt: b.bookingDate || b.payments?.[0]?.paidAt || b.payments?.[0]?.createdAt || b.trip?.departureDatetime || null,
          driverName: 'Assigned Driver',
          driverPhone: 'Shared on departure',
          currentLocation: 'Terminal Bay (Scheduled)',
          speed: '0 km/h',
          nextStop: 'Departure Scheduled',
        }));

        const mappedPkg = packageBookings.map(pb => {
          const { hotelTier, transportMode } = extractPackageCustomization(pb.fareBreakdown);
          return {
            id: pb.id,
            bookingId: pb.id,
            isPackage: true,
            pkgId: pb.packageId,
            title: pb.package?.title || 'Tour Package',
            subtitle: pb.package?.category || 'Holiday',
            category: pb.package?.category || 'Spiritual',
            duration: `${pb.package?.durationDays || 5} Days`,
            image: resolvePackageImageUrl(pb.package?.itinerary?.image),
            itinerary: pb.package?.itinerary || null,
            route: pb.package?.itinerary?.route || '',
            date: new Date(pb.travelDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }),
            rawDepDate: pb.travelDate || null,
            travelerCount: pb.travelersCount,
            passengers: Array.isArray(pb.passengerDetails) && pb.passengerDetails.length > 0 ? pb.passengerDetails : undefined,
            fareBreakdown: pb.fareBreakdown || null,
            hotelTier,
            transportMode,
            totalAmount: Number(pb.totalAmount),
            status: pb.status,
            displayStatus: resolveBookingDisplayStatus(pb),
            paymentStatus: pb.payments?.[0]?.status || null,
            paymentId: pb.payments?.[0]?.id || null,
            merchantOrderId: pb.payments?.[0]?.merchantOrderId || null,
            providerTransactionId: pb.payments?.[0]?.providerTransactionId || null,
            paymentMethod: pb.payments?.[0]?.paymentMethod || null,
            paidAt: pb.payments?.[0]?.paidAt || null,
            paymentCreatedAt: pb.payments?.[0]?.createdAt || null,
            bookedAt: pb.payments?.[0]?.paidAt || pb.payments?.[0]?.createdAt || pb.travelDate || null,
          };
        });

        const dbMapped = [...mappedBus, ...mappedPkg].sort((a, b) => getTripSortTime(b) - getTripSortTime(a));

        // Merge: DB records take priority over localStorage records (by id)
        // but keep any localStorage records that aren't in the DB yet (just booked, not yet synced)
        const dbIds = new Set(dbMapped.map(t => t.id));
        let localExisting = [];
        if (typeof window !== 'undefined' && userTripsKey) {
          try {
            const rawStored = localStorage.getItem(userTripsKey);
            if (rawStored) localExisting = JSON.parse(rawStored) || [];
          } catch {}
        }
        const localOnlyTrips = Array.isArray(localExisting) ? localExisting.filter(t => !dbIds.has(t.id)) : [];
        const merged = [...dbMapped, ...localOnlyTrips].sort((a, b) => getTripSortTime(b) - getTripSortTime(a));

        if (userTripsKey && typeof window !== 'undefined') {
          try {
            localStorage.setItem(userTripsKey, JSON.stringify(merged));
          } catch {}
        }

        setUpcomingTrips(merged.filter(t => !isPastTrip(t)));
        setPastTrips(merged.filter(t => isPastTrip(t)));
      })
      .catch(() => {}); // Network error — silently keep localStorage data

    apiFetch('/api/users/my-payments')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        const list = data?.data?.payments || data?.payments || [];
        if (Array.isArray(list)) {
          setMyPayments(list);
        }
      })
      .catch(() => {})
      .finally(() => setPaymentsLoading(false));
  }, []);

  const [savedPassengers, setSavedPassengers] = useState([]);

  const [selectedPassengerIds, setSelectedPassengerIds] = useState([]);
  const [isPassengerModalOpen, setIsPassengerModalOpen] = useState(false);
  const [editingPassenger, setEditingPassenger] = useState(null);
  const [passengerFormData, setPassengerFormData] = useState({
    name: '',
    age: '',
    gender: 'Male',
    relation: 'Family',
  });

  // Manage Account Modal State
  const [isAccountModalOpen, setIsAccountModalOpen] = useState(false);
  const [accountFormData, setAccountFormData] = useState({
    name: '',
    email: '',
    phone: '',
    password: '',
  });
  const [showAccountPassword, setShowAccountPassword] = useState(false);
  const [isEditingPassword, setIsEditingPassword] = useState(false);
  const [accountLoading, setAccountLoading] = useState(false);
  const [accountError, setAccountError] = useState('');
  const [accountSuccess, setAccountSuccess] = useState('');

  const openManageAccountModal = () => {
    const localUser = getStoredUser();
    setAccountFormData({
      name: userProfile?.name || localUser?.name || '',
      email: userProfile?.email || localUser?.email || '',
      phone: userProfile?.phone || localUser?.phone || '',
      password: '',
    });
    setAccountError('');
    setAccountSuccess('');
    setShowAccountPassword(false);
    setIsEditingPassword(false);
    setIsAccountModalOpen(true);
  };

  const handleSaveAccount = async (e) => {
    e.preventDefault();
    setAccountError('');
    setAccountSuccess('');
    setAccountLoading(true);

    try {
      const payload = {
        name: accountFormData.name.trim(),
        email: accountFormData.email.trim(),
        phone: accountFormData.phone.trim(),
      };
      if (accountFormData.password && accountFormData.password.trim()) {
        payload.password = accountFormData.password.trim();
      }

      const res = await apiFetch('/api/users/profile', {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      const data = await res.json();

      if (res.ok && data.success && data.data) {
        const updated = data.data;
        setUserProfile(prev => ({ ...prev, ...updated }));
        
        if (typeof window !== 'undefined') {
          const storedUser = getStoredUser() || {};
          const merged = { ...storedUser, ...updated };
          localStorage.setItem('auth_user', JSON.stringify(merged));
          localStorage.setItem('user', JSON.stringify(merged));
          window.dispatchEvent(new Event('auth-change'));
          window.dispatchEvent(new Event('storage'));
        }

        setAccountSuccess('Account updated successfully!');
        setTimeout(() => {
          setIsAccountModalOpen(false);
          setAccountSuccess('');
        }, 1200);
      } else {
        setAccountError(
          toUserFriendlyError(res.status, data.message, 'Failed to update account. Please try again.', data.code)
        );
      }
    } catch {
      setAccountError('Network error. Could not connect to server.');
    } finally {
      setAccountLoading(false);
    }
  };

  const toggleSelectPassenger = (id) => {
    if (selectedPassengerIds.includes(id)) {
      setSelectedPassengerIds(selectedPassengerIds.filter((pId) => pId !== id));
    } else {
      setSelectedPassengerIds([...selectedPassengerIds, id]);
    }
  };

  const handleSelectAllPassengers = () => {
    if (selectedPassengerIds.length === savedPassengers.length && savedPassengers.length > 0) {
      setSelectedPassengerIds([]);
    } else {
      setSelectedPassengerIds(savedPassengers.map((p) => p.id));
    }
  };

  const openAddPassengerModal = () => {
    setEditingPassenger(null);
    setPassengerFormData({ name: '', age: '', gender: 'Male', relation: 'Family' });
    setIsPassengerModalOpen(true);
  };

  const openEditPassengerModal = (passenger) => {
    setEditingPassenger(passenger);
    setPassengerFormData({
      name: passenger.name,
      age: passenger.age.toString(),
      gender: passenger.gender,
      relation: passenger.relation,
    });
    setIsPassengerModalOpen(true);
  };

  const openEditSelectedPassengerModal = () => {
    const selectedId = selectedPassengerIds[0];
    const passenger = savedPassengers.find((p) => p.id === selectedId) || savedPassengers[0];
    if (passenger) {
      openEditPassengerModal(passenger);
    }
  };

  const handleDeleteSelectedPassenger = async () => {
    if (selectedPassengerIds.length === 0) return;
    const toDelete = [...selectedPassengerIds];
    const updated = savedPassengers.filter((p) => !toDelete.includes(p.id));
    setSavedPassengers(updated);
    setSelectedPassengerIds([]);
    const localUser = getStoredUser();
    const passengersKey = localUser?.id ? `saved_passengers_${localUser.id}` : (localUser?.phone ? `saved_passengers_${localUser.phone}` : 'saved_passengers');
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(passengersKey, JSON.stringify(updated));
      } catch {}
    }
    await Promise.all(
      toDelete
        .filter((pid) => typeof pid === 'string' && pid.includes('-'))
        .map((pid) => apiFetch(`/api/users/passengers/${encodeURIComponent(pid)}`, { method: 'DELETE' }).catch(() => {}))
    );
  };

  const handleDeletePassenger = async (id) => {
    const updated = savedPassengers.filter((p) => p.id !== id);
    setSavedPassengers(updated);
    setSelectedPassengerIds(selectedPassengerIds.filter((pId) => pId !== id));
    const localUser = getStoredUser();
    const passengersKey = localUser?.id ? `saved_passengers_${localUser.id}` : (localUser?.phone ? `saved_passengers_${localUser.phone}` : 'saved_passengers');
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(passengersKey, JSON.stringify(updated));
      } catch {}
    }
    if (typeof id === 'string' && id.includes('-')) {
      apiFetch(`/api/users/passengers/${encodeURIComponent(id)}`, { method: 'DELETE' }).catch(() => {});
    }
  };

  const handleSavePassenger = async (e) => {
    e.preventDefault();
    if (!passengerFormData.name.trim() || !passengerFormData.age) return;

    const payload = {
      name: passengerFormData.name.trim(),
      age: parseInt(passengerFormData.age, 10),
      gender: passengerFormData.gender,
      relation: passengerFormData.relation.trim() || 'Traveler',
    };

    let updated = [];
    if (editingPassenger) {
      const isDbId = typeof editingPassenger.id === 'string' && editingPassenger.id.includes('-');
      let savedRecord = null;
      try {
        const res = await apiFetch(
          isDbId ? `/api/users/passengers/${encodeURIComponent(editingPassenger.id)}` : '/api/users/passengers',
          { method: isDbId ? 'PUT' : 'POST', body: JSON.stringify(payload) }
        );
        if (res.ok) {
          const json = await res.json();
          savedRecord = json?.data || null;
        }
      } catch {}

      updated = savedPassengers.map((p) =>
        p.id === editingPassenger.id
          ? (savedRecord || { ...p, ...payload })
          : p
      );
      setSavedPassengers(updated);
    } else {
      let savedRecord = null;
      try {
        const res = await apiFetch('/api/users/passengers', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        if (res.ok) {
          const json = await res.json();
          savedRecord = json?.data || null;
        }
      } catch {}

      const newPassenger = savedRecord || { id: Date.now(), ...payload };
      updated = [...savedPassengers, newPassenger];
      setSavedPassengers(updated);
      setSelectedPassengerIds([...selectedPassengerIds, newPassenger.id]);
    }
    const localUser = getStoredUser();
    const passengersKey = localUser?.id ? `saved_passengers_${localUser.id}` : (localUser?.phone ? `saved_passengers_${localUser.phone}` : 'saved_passengers');
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(passengersKey, JSON.stringify(updated));
      } catch {}
    }
    setIsPassengerModalOpen(false);
  };

  const openGpsTracker = () => {
    setShareToast('Track Bus is coming soon!');
    setTimeout(() => setShareToast(''), 3000);
  };

  const successfulUpcomingCount = upcomingTrips.filter(isSuccessfulTrip).length;

  const filteredUpcomingTrips = upcomingTrips.filter((trip) => {
    const matchesStatus =
      upcomingFilter === 'successful'
        ? isSuccessfulTrip(trip)
        : upcomingFilter === 'failed'
        ? isFailedTrip(trip)
        : true;
    const matchesType =
      upcomingTypeFilter === 'package'
        ? Boolean(trip.isPackage)
        : upcomingTypeFilter === 'bus'
        ? !trip.isPackage
        : true;
    return matchesStatus && matchesType;
  });

  const filteredPastTrips = pastTrips.filter((trip) => {
    const matchesStatus =
      pastFilter === 'successful'
        ? isSuccessfulTrip(trip) || trip.status === 'Completed'
        : pastFilter === 'failed'
        ? isFailedTrip(trip)
        : true;
    const matchesType =
      pastTypeFilter === 'package'
        ? Boolean(trip.isPackage)
        : pastTypeFilter === 'bus'
        ? !trip.isPackage
        : true;
    return matchesStatus && matchesType;
  });

  const filteredMyPayments = myPayments.filter((p) => {
    const st = String(p?.status || '').toUpperCase();
    const matchesStatus =
      paymentsStatusFilter === 'all'
        ? true
        : paymentsStatusFilter === 'SUCCESS'
        ? st === 'SUCCESS'
        : paymentsStatusFilter === 'PENDING'
        ? st === 'PENDING' || st === 'CREATED'
        : paymentsStatusFilter === 'FAILED'
        ? st === 'FAILED' || st === 'CANCELLED' || st === 'EXPIRED'
        : paymentsStatusFilter === 'REFUND'
        ? st === 'REFUND_PENDING' || st === 'REFUNDED'
        : true;

    const category = p?.packageBooking?.package?.category || '';
    const matchesType =
      paymentsTypeFilter === 'all'
        ? true
        : paymentsTypeFilter === 'BUS'
        ? p?.bookingType === 'BUS'
        : p?.bookingType === 'PACKAGE' && category === paymentsTypeFilter;

    return matchesStatus && matchesType;
  });

  return (
    <AuthGuard
      title="Login to View Profile & Bookings"
      subtitle="Please log in or create an account to view your confirmed tickets, bus plates, and saved passenger details."
    >
      <div className="min-h-screen flex flex-col bg-slate-50 text-slate-800 font-sans antialiased">
        <Header />

        {/* USER PROFILE HEADER BANNER WITH COMPACT CROPPED PROFILE BG */}
        <div className="relative bg-slate-900 text-slate-900 overflow-hidden shadow-sm">
          {/* BACKGROUND IMAGE */}
          <div className="absolute inset-0 z-0">
            <img
              src="/images/profile_bg.webp"
              alt="Profile Background"
              className="w-full h-full object-cover object-center"
            />
            <div className="absolute inset-0 bg-gradient-to-r from-white/75 via-white/45 to-transparent pointer-events-none" />
          </div>

          {/* MAIN BANNER CONTAINER - REDUCED HEIGHT & PADDING */}
          <div className="max-w-[1600px] mx-auto px-4 sm:px-10 lg:px-14 xl:px-16 py-5 sm:py-6 lg:py-7 relative z-10 flex flex-col xl:flex-row xl:items-center justify-between gap-4">
            
            {/* LEFT COLUMN: AVATAR & USER DETAILS */}
            <div className="flex items-center gap-3 sm:gap-5 sm:pl-2 lg:pl-4 min-w-0">
              <div className="relative shrink-0">
                <img
                  src={getUserAvatar(userProfile)}
                  alt="Profile Avatar"
                  className="w-16 h-16 sm:w-20 sm:h-20 lg:w-22 lg:h-22 rounded-full object-cover ring-4 ring-white shadow-lg"
                />
              </div>

              <div className="space-y-0.5 sm:space-y-1 min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <h1 className="text-xl sm:text-2xl lg:text-3xl font-serif font-extrabold text-slate-950 tracking-tight">
                    {userProfile?.name && userProfile.name.trim().toLowerCase() !== 'traveller'
                      ? `Hey, ${userProfile.name}`
                      : 'Hey Traveller'}
                  </h1>
                  {userProfile?.isVip || (upcomingTrips.length + pastTrips.length >= 5) ? (
                    <span className="px-2.5 py-0.5 rounded-full bg-amber-200/90 text-amber-950 font-extrabold text-[11px] border border-amber-300 shadow-sm flex items-center gap-1 whitespace-nowrap">
                      ⭐ VIP Club Member
                    </span>
                  ) : (upcomingTrips.length + pastTrips.length >= 1) ? (
                    <span className="px-2.5 py-0.5 rounded-full bg-sky-100 text-sky-900 font-extrabold text-[11px] border border-sky-300 shadow-sm flex items-center gap-1.5 whitespace-nowrap">
                      <span className="material-symbols-outlined text-[13px] text-sky-700">explore</span>
                      <span>Frequent Voyager</span>
                    </span>
                  ) : (
                    <span className="px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-900 font-extrabold text-[11px] border border-emerald-300 shadow-sm flex items-center gap-1 whitespace-nowrap">
                      <span className="material-symbols-outlined text-[13px] text-emerald-700">verified</span>
                      <span>Verified Traveller</span>
                    </span>
                  )}
                </div>

                <p className="text-xs font-semibold text-slate-700 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 min-w-0">
                  <span className="break-all">{userProfile?.email || 'traveller@vedantabus.in'}</span>
                  {userProfile?.phone && (
                    <>
                      <span className="hidden sm:inline font-normal text-slate-400">|</span>
                      <span className="whitespace-nowrap">{userProfile.phone}</span>
                    </>
                  )}
                </p>

                <div className="flex items-center gap-1 text-[11px] font-bold text-emerald-700 pt-0.5">
                  <span className="material-symbols-outlined text-[16px] text-emerald-600 fill-1">verified</span>
                  <span>Verified Account (Assigned Plate Priority)</span>
                </div>

                <div className="pt-1">
                  <button
                    type="button"
                    onClick={openManageAccountModal}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-white hover:bg-slate-50 text-slate-800 font-bold text-xs shadow-sm border border-slate-200 transition-all cursor-pointer active:scale-95"
                  >
                    <span className="material-symbols-outlined text-[15px] text-slate-600">manage_accounts</span>
                    <span>Manage Account</span>
                  </button>
                </div>
              </div>
            </div>

          {/* CENTER COLUMN: SMALLER SLOGAN WITH RED UNDERLINE */}
          <div className="hidden xl:flex flex-col items-center justify-center text-center px-2">
            <span className="text-base sm:text-lg lg:text-xl font-bold text-slate-800 leading-snug drop-shadow-sm">
              New Destinations<br />Same You<br />
              <span className="relative inline-block text-slate-900 font-extrabold">
                Just Happier
                <svg className="absolute -bottom-1 left-0 w-full h-1.5 text-red-600" viewBox="0 0 100 20" preserveAspectRatio="none">
                  <path d="M0 10 Q 50 20 100 5" stroke="currentColor" strokeWidth="4" fill="transparent" strokeLinecap="round" />
                </svg>
              </span>
            </span>
          </div>

          {/* RIGHT COLUMN: 2 COMPACT FROSTED STATS CARDS */}
          <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
            {/* Card 1: Upcoming Trips */}
            <button
              type="button"
              onClick={() => setActiveTab('upcoming')}
              className="flex items-center gap-2.5 sm:gap-3 p-2.5 sm:p-3 rounded-2xl bg-white/95 backdrop-blur-md border border-white/80 shadow-md hover:shadow-lg transition-all cursor-pointer text-left group"
            >
              <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-blue-100 text-blue-600 flex items-center justify-center shrink-0">
                <span className="material-symbols-outlined text-[18px] sm:text-[20px]">confirmation_number</span>
              </div>
              <div>
                <span className="text-[9px] font-extrabold uppercase tracking-wider text-slate-500 block">
                  UPCOMING TRIPS
                </span>
                <span className="text-xs sm:text-sm font-black text-slate-900 block leading-tight">
                  {successfulUpcomingCount} {successfulUpcomingCount === 1 ? 'Booking' : 'Bookings'}
                </span>
              </div>
              <span className="material-symbols-outlined text-red-500 text-sm group-hover:translate-x-0.5 transition-transform ml-0.5">
                chevron_right
              </span>
            </button>

            {/* Card 2: Wallet & Payments */}
            <button
              type="button"
              onClick={() => setActiveTab('wallet')}
              className="flex items-center gap-2.5 sm:gap-3 p-2.5 sm:p-3 rounded-2xl bg-white/95 backdrop-blur-md border border-white/80 shadow-md hover:shadow-lg transition-all cursor-pointer text-left group"
            >
              <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-red-100 text-red-600 flex items-center justify-center shrink-0">
                <span className="material-symbols-outlined text-[18px] sm:text-[20px]">account_balance_wallet</span>
              </div>
              <div>
                <span className="text-[9px] font-extrabold uppercase tracking-wider text-slate-500 block">
                  WALLET &amp; PAYMENTS
                </span>
                <span className="text-xs sm:text-sm font-black text-red-600 block leading-tight">
                  ₹{userProfile?.walletBalance || 0} <span className="text-[10px] font-bold text-slate-500">({myPayments.length} Txns)</span>
                </span>
              </div>
              <span className="material-symbols-outlined text-red-500 text-sm group-hover:translate-x-0.5 transition-transform ml-0.5">
                chevron_right
              </span>
            </button>
          </div>

        </div>

        {/* BOTTOM OVERLAPPING TAB SWITCHER CAPSULE SHEET */}
        <div className="w-full max-w-[1600px] mx-auto px-4 sm:px-10 lg:px-14 xl:px-16 relative z-20 pb-2">
          <div className="bg-white/95 backdrop-blur-xl rounded-2xl sm:rounded-full p-1.5 border border-slate-200/80 shadow-lg flex items-center justify-start sm:justify-between overflow-x-auto no-scrollbar touch-pan-x overscroll-x-contain gap-1 sm:gap-2">
            {[
              { label: `Upcoming Trips (${successfulUpcomingCount})`, key: 'upcoming', icon: 'confirmation_number' },
              { label: `Past Journeys (${pastTrips.length})`, key: 'past', icon: 'history' },
              { label: `Wallet & Payments`, key: 'wallet', icon: 'account_balance_wallet' },
              { label: `Saved Passengers (${savedPassengers.length})`, key: 'passengers', icon: 'group' },
            ].map((tab) => (
              <button
                key={tab.key}
                onClick={() => setActiveTab(tab.key)}
                className={`shrink-0 sm:flex-1 min-w-max sm:min-w-0 py-2 sm:py-2.5 px-3.5 sm:px-5 rounded-xl sm:rounded-full font-bold text-xs transition-all flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer ${
                  activeTab === tab.key
                    ? 'bg-brand-scarlet text-white shadow-md shadow-red-600/30'
                    : 'text-slate-700 hover:text-slate-900 hover:bg-slate-100/80'
                }`}
              >
                <span className="material-symbols-outlined text-[16px] sm:text-[18px]">{tab.icon}</span>
                <span>{tab.label}</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* MAIN DASHBOARD CONTENT AREA */}
      <main className="flex-1 max-w-[1600px] w-full mx-auto px-6 sm:px-10 lg:px-14 xl:px-16 py-8">
        
        {/* TAB 1: UPCOMING TRIPS WITH ASSIGNED BUS PLATE & LIVE GPS TRACKING */}
        {activeTab === 'upcoming' && (
          <div className="space-y-6">
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3">
                <h2 className="text-xl font-serif font-bold text-slate-900 shrink-0">All Upcoming Bookings</h2>

                <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
                  {[
                    {
                      key: 'all',
                      label: 'All Transactions',
                      activeClass: 'bg-slate-900 text-white border-slate-900 shadow-sm',
                      inactiveClass: 'bg-white text-slate-700 border-slate-200 hover:border-slate-400 hover:text-slate-900',
                      icon: 'receipt_long',
                    },
                    {
                      key: 'successful',
                      label: 'Successful Transactions',
                      activeClass: 'bg-emerald-600 text-white border-emerald-600 shadow-sm',
                      inactiveClass: 'bg-white text-slate-700 border-slate-200 hover:border-emerald-300 hover:text-emerald-700',
                      icon: 'check_circle',
                    },
                    {
                      key: 'failed',
                      label: 'Failed Transactions',
                      activeClass: 'bg-red-600 text-white border-red-600 shadow-sm',
                      inactiveClass: 'bg-white text-slate-700 border-slate-200 hover:border-red-300 hover:text-red-700',
                      icon: 'cancel',
                    },
                  ].map((opt) => (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => setUpcomingFilter(opt.key)}
                      className={`shrink-0 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                        upcomingFilter === opt.key ? opt.activeClass : opt.inactiveClass
                      }`}
                    >
                      <span className="material-symbols-outlined text-[15px]">{opt.icon}</span>
                      <span>{opt.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              <select
                aria-label="Filter upcoming bookings by type"
                value={upcomingTypeFilter}
                onChange={(e) => setUpcomingTypeFilter(e.target.value)}
                className="bg-white border border-slate-200 hover:border-slate-400 focus:border-brand-scarlet rounded-full pl-3.5 pr-8 py-1.5 text-xs font-bold text-slate-700 outline-none shadow-xs cursor-pointer transition-colors shrink-0 self-start lg:self-auto"
              >
                <option value="all">All</option>
                <option value="package">Package</option>
                <option value="bus">Bus</option>
              </select>
            </div>

            {upcomingTrips.length === 0 ? (
              <div className="bg-white rounded-3xl p-10 sm:p-14 border border-slate-200/90 shadow-sm text-center flex flex-col items-center justify-center space-y-4">
                <div className="w-16 h-16 rounded-2xl bg-red-50 text-brand-scarlet flex items-center justify-center border border-red-200">
                  <span className="material-symbols-outlined text-[32px]">confirmation_number</span>
                </div>
                <div className="max-w-md space-y-1">
                  <h3 className="text-lg font-serif font-bold text-slate-900">No Upcoming Trips Booked</h3>
                  <p className="text-xs text-slate-500 leading-relaxed">
                    You don&apos;t have any active bus or package bookings right now. Search your preferred route or explore our spiritual packages to begin your yatra.
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                  <Link
                    href="/"
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-brand-scarlet text-white font-bold text-xs shadow-md shadow-red-600/20 hover:bg-brand-hover transition-all"
                  >
                    <span className="material-symbols-outlined text-[16px]">directions_bus</span>
                    <span>Book Bus Tickets</span>
                  </Link>
                  <Link
                    href="/packages"
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-slate-900 text-white font-bold text-xs shadow-md hover:bg-slate-800 transition-all"
                  >
                    <span className="material-symbols-outlined text-[16px]">luggage</span>
                    <span>Browse Tour Packages</span>
                  </Link>
                </div>
              </div>
            ) : filteredUpcomingTrips.length === 0 ? (
              <div className="bg-white rounded-3xl p-10 sm:p-12 border border-slate-200/90 shadow-sm text-center flex flex-col items-center justify-center space-y-3">
                <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-500 flex items-center justify-center">
                  <span className="material-symbols-outlined text-[24px]">
                    {upcomingFilter === 'successful'
                      ? 'check_circle'
                      : upcomingFilter === 'failed'
                      ? 'cancel'
                      : 'filter_alt_off'}
                  </span>
                </div>
                <h3 className="text-base font-serif font-bold text-slate-900">
                  No Matching Bookings Found
                </h3>
                <p className="text-xs text-slate-500 max-w-sm">
                  {`No upcoming ${
                    upcomingTypeFilter === 'package'
                      ? 'package '
                      : upcomingTypeFilter === 'bus'
                      ? 'bus '
                      : ''
                  }${
                    upcomingFilter === 'successful'
                      ? 'successful transactions'
                      : upcomingFilter === 'failed'
                      ? 'failed transactions'
                      : 'bookings'
                  } match your selected filters.`}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setUpcomingFilter('all');
                    setUpcomingTypeFilter('all');
                  }}
                  className="mt-1 inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition-colors cursor-pointer"
                >
                  <span>Reset Filters</span>
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-6">
              {filteredUpcomingTrips.map((trip) => {
                if (trip.isPackage) {
                  const isSpiritual = trip.category?.toLowerCase().includes('spiritual') || trip.category?.toLowerCase().includes('pilgrimage');
                  const badge = getStatusBadgeMeta(trip);
                  const toneCls =
                    badge.tone === 'emerald'
                      ? 'text-emerald-700 bg-emerald-50 border-emerald-200'
                      : badge.tone === 'amber'
                      ? 'text-amber-700 bg-amber-50 border-amber-200'
                      : badge.tone === 'purple'
                      ? 'text-purple-700 bg-purple-50 border-purple-200'
                      : 'text-red-700 bg-red-50 border-red-200';
                  const txn = formatTripTransactionTime(trip);
                  const guestsCount = trip.travelerCount || (trip.travelers && trip.travelers.length) || 1;
                  const hotelText = trip.hotelTier === '5star' ? '5★ Luxury Resort' : trip.hotelTier === '4star' ? '4★ Deluxe Resort' : '3★ Standard Hotel';
                  const vehicleText = trip.transportMode === 'private-suv' ? 'Private Innova Crysta SUV' : trip.transportMode === 'private-sedan' ? 'Private AC Sedan' : 'BharatBenz AC Pushback Coach';

                  return (
                    <div
                      key={trip.id}
                      className="bg-white rounded-3xl border border-slate-200/90 shadow-[0_2px_12px_rgba(0,0,0,0.04)] overflow-hidden transition-all hover:shadow-md"
                    >
                      <div className="p-5 sm:p-6 flex flex-col sm:flex-row sm:items-stretch gap-5">
                        {/* LEFT IMAGE WITH DURATION OVERLAY */}
                        <div className="relative w-full sm:w-48 h-48 sm:h-auto sm:min-h-[196px] rounded-2xl overflow-hidden bg-slate-100 border border-slate-200 shrink-0">
                          {trip.image ? (
                            <img
                              src={resolvePackageImageUrl(trip.image)}
                              alt={trip.title}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-slate-400">
                              <span className="material-symbols-outlined text-[40px]">luggage</span>
                            </div>
                          )}
                          <div className="absolute bottom-2.5 left-2.5 px-2.5 py-1 rounded-full bg-slate-900/80 backdrop-blur-sm text-white text-xs font-bold flex items-center gap-1.5 shadow-sm">
                            <span className="material-symbols-outlined text-[14px] text-amber-300">
                              {isSpiritual ? 'temple_hindu' : 'luggage'}
                            </span>
                            <span>{trip.duration}</span>
                          </div>
                        </div>

                        {/* RIGHT CONTENT */}
                        <div className="flex-1 min-w-0 flex flex-col justify-between gap-4">
                          {/* TOP HEADER */}
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2 mb-1.5">
                                <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-extrabold border ${
                                  isSpiritual
                                    ? 'bg-amber-100 text-amber-800 border-amber-300'
                                    : 'bg-teal-50 text-teal-800 border-teal-200'
                                }`}>
                                  {isSpiritual ? '🛕 DEVSTHAN PILGRIMAGE CIRCUIT' : '🏖️ CURATED HOLIDAY PACKAGE'}
                                </span>
                                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 text-slate-700">
                                  {trip.category || trip.subtitle || 'Holiday'}
                                </span>
                                <span className="text-xs font-mono font-bold text-slate-500">#{trip.bookingId || trip.id}</span>
                              </div>
                              <h3 className="text-xl font-serif font-bold text-slate-900 truncate">{trip.title}</h3>
                              {txn && (
                                <p className={`text-xs font-medium mt-1 flex items-center gap-1.5 ${txn.isFailed ? 'text-red-600' : 'text-slate-500'}`}>
                                  <span className="material-symbols-outlined text-[14px]">schedule</span>
                                  <span>{txn.label} {txn.formatted}</span>
                                </p>
                              )}
                            </div>

                            <span className={`inline-flex items-center gap-1 text-xs font-bold px-3 py-1 rounded-full border shrink-0 ${toneCls}`}>
                              <span className="material-symbols-outlined text-[14px]">{badge.icon}</span>
                              <span>{badge.pkgLabel}</span>
                            </span>
                          </div>

                          {/* MIDDLE SOFT STRIP: 4 DETAILS + PRICE */}
                          <div className="rounded-2xl bg-slate-50/90 border border-slate-100 px-4 py-3.5 flex flex-col xl:flex-row xl:items-center justify-between gap-4">
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-5 gap-y-2.5 flex-1">
                              <div>
                                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1">
                                  <span className="material-symbols-outlined text-[13px]">calendar_today</span>
                                  DEPARTURE
                                </span>
                                <span className="text-xs sm:text-sm font-bold text-slate-900 mt-0.5 block">
                                  {trip.date || trip.departureDate || 'Scheduled'}
                                </span>
                              </div>
                              <div>
                                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1">
                                  <span className="material-symbols-outlined text-[13px]">group</span>
                                  TRAVELLERS
                                </span>
                                <span className="text-xs sm:text-sm font-bold text-slate-900 mt-0.5 block">
                                  {guestsCount} Guest{guestsCount > 1 ? 's' : ''}
                                </span>
                              </div>
                              <div>
                                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1">
                                  <span className="material-symbols-outlined text-[13px] text-rose-500">hotel</span>
                                  STAY
                                </span>
                                <span className="text-xs sm:text-sm font-bold text-slate-900 mt-0.5 block truncate">
                                  {hotelText}
                                </span>
                              </div>
                              <div>
                                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1">
                                  <span className="material-symbols-outlined text-[13px] text-rose-500">directions_bus</span>
                                  VEHICLE
                                </span>
                                <span className="text-xs sm:text-sm font-bold text-slate-900 mt-0.5 block truncate">
                                  {vehicleText}
                                </span>
                              </div>
                            </div>

                            <div className="xl:border-l xl:border-slate-200/80 xl:pl-6 text-left xl:text-right shrink-0">
                              <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 block">
                                {badge.tone === 'emerald' ? `TOTAL PAID (${guestsCount} GUEST${guestsCount > 1 ? 'S' : ''})` : `TOTAL (${guestsCount} GUEST${guestsCount > 1 ? 'S' : ''})`}
                              </span>
                              <div className="text-2xl font-black text-slate-900 leading-tight mt-0.5">
                                ₹{(trip.totalAmount || trip.paidAmount || 0).toLocaleString('en-IN')}
                              </div>
                              <span className={`inline-flex items-center gap-1 text-[10px] font-bold px-2.5 py-0.5 rounded-full border mt-1 ${toneCls}`}>
                                <span className="w-1.5 h-1.5 rounded-full bg-current" />
                                {badge.paidLabel}
                              </span>
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* BOTTOM FOOTER BAR */}
                      <div className="bg-slate-50/60 border-t border-slate-100 px-5 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
                        {badge.tone === 'red' || badge.tone === 'purple' ? (
                          <div className="flex items-center gap-2 text-xs text-red-700 font-medium">
                            <span className="material-symbols-outlined text-[16px] text-red-600">warning</span>
                            <span>{badge.label} • Retry payment or book again to confirm your trip</span>
                          </div>
                        ) : (
                          <div className="flex items-center gap-2 text-xs text-slate-600 font-medium">
                            <span className="material-symbols-outlined text-[16px] text-emerald-600">verified_user</span>
                            <span>Instant Confirmation</span>
                          </div>
                        )}

                        <div className="flex flex-wrap items-center gap-2.5">
                          {badge.tone === 'red' || badge.tone === 'purple' ? (
                            <>
                              <Link
                                href="/contact"
                                className="px-3 py-2 rounded-xl text-red-700 hover:bg-red-50 font-bold text-xs transition-colors whitespace-nowrap"
                              >
                                Contact Support
                              </Link>
                              <button
                                type="button"
                                onClick={() => openBoardingPassModal(trip)}
                                className="px-3.5 py-2 rounded-xl border border-slate-200 text-slate-700 bg-white hover:bg-slate-50 font-bold text-xs flex items-center gap-1.5 transition-all shadow-xs cursor-pointer whitespace-nowrap"
                              >
                                <span className="material-symbols-outlined text-[15px] text-slate-600">info</span>
                                <span>View Details</span>
                              </button>
                              <Link
                                href={trip.pkgId ? `/customize-package?id=${trip.pkgId}` : '/packages'}
                                className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs flex items-center gap-1.5 transition-all shadow-xs whitespace-nowrap"
                              >
                                <span>Retry Payment</span>
                                <span className="material-symbols-outlined text-[15px]">arrow_forward</span>
                              </Link>
                            </>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => openCancelModal(trip)}
                                className="px-3 py-2 rounded-xl text-red-600 hover:bg-red-50 font-bold text-xs transition-colors cursor-pointer whitespace-nowrap"
                              >
                                Cancel Package
                              </button>
                              {(trip.displayStatus || trip.status) === 'Confirmed' && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const shareText = `🎉 Confirmed Package #${trip.bookingId || trip.id}\nPackage: ${trip.title}\nDuration: ${trip.duration}\nHotel: ${trip.hotelTier === '5star' ? '5★ Luxury' : trip.hotelTier === '4star' ? '4★ Deluxe' : '3★ Standard'}\nAmount: ₹${(trip.totalAmount || trip.paidAmount || 0).toLocaleString('en-IN')}`;
                                    if (typeof navigator !== 'undefined' && navigator.share) {
                                      navigator.share({
                                        title: `Confirmed Package #${trip.bookingId || trip.id}`,
                                        text: shareText,
                                        url: typeof window !== 'undefined' ? window.location.origin + '/packages' : '',
                                      }).catch(() => {});
                                    } else if (typeof navigator !== 'undefined' && navigator.clipboard) {
                                      navigator.clipboard.writeText(shareText);
                                      setShareToast('Tour package details copied to clipboard!');
                                      setTimeout(() => setShareToast(''), 3000);
                                    } else {
                                      setShareToast('Tour package details copied to clipboard!');
                                      setTimeout(() => setShareToast(''), 3000);
                                    }
                                  }}
                                  className="px-3.5 py-2 rounded-xl border border-slate-200 text-slate-700 bg-white hover:bg-slate-50 font-bold text-xs flex items-center gap-1.5 transition-all shadow-xs cursor-pointer whitespace-nowrap"
                                  title="Share Tour Package"
                                >
                                  <span className="material-symbols-outlined text-[15px] text-slate-600">share</span>
                                  <span>Share</span>
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => openBoardingPassModal(trip)}
                                className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs flex items-center gap-1.5 transition-all shadow-xs cursor-pointer whitespace-nowrap"
                              >
                                <span>View Booking</span>
                                <span className="material-symbols-outlined text-[15px]">arrow_forward</span>
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                }

                return (
                  <div
                    key={trip.id}
                    className="bg-white rounded-3xl border border-slate-200/90 shadow-[0_2px_12px_rgba(0,0,0,0.04)] overflow-hidden transition-all hover:shadow-md"
                  >
                    {/* TOP ROW: BADGE, OPERATOR, AMENITIES, BUS REGISTRATION */}
                    <div className="p-5 sm:px-7 sm:py-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                      {/* Left: Badge + Operator Title + Bus Specs */}
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          {(() => {
                            const badge = getStatusBadgeMeta(trip);
                            const toneCls =
                              badge.tone === 'emerald'
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                : badge.tone === 'amber'
                                ? 'bg-amber-50 text-amber-800 border-amber-200'
                                : badge.tone === 'purple'
                                ? 'bg-purple-50 text-purple-800 border-purple-200'
                                : 'bg-red-50 text-red-700 border-red-200';
                            const iconCls =
                              badge.tone === 'emerald'
                                ? 'text-emerald-600'
                                : badge.tone === 'amber'
                                ? 'text-amber-600'
                                : badge.tone === 'purple'
                                ? 'text-purple-600'
                                : 'text-red-500';
                            return (
                              <span className={`inline-flex items-center gap-1.5 px-3 py-0.5 rounded-full text-[11px] font-bold border ${toneCls}`}>
                                <span className={`material-symbols-outlined text-[14px] ${iconCls}`}>{badge.icon}</span>
                                <span>{badge.ticketLabel}</span>
                              </span>
                            );
                          })()}
                          <span className="text-slate-300 font-normal">|</span>
                          <span className="text-xs font-mono font-semibold text-slate-500">#{trip.id}</span>
                        </div>

                        <h3 className="text-xl sm:text-2xl font-bold font-serif text-slate-900 tracking-tight pt-0.5">
                          {trip.operator}
                        </h3>
                        <p className="text-xs text-slate-500 font-medium">
                          {trip.busType}
                        </p>
                        {(() => {
                          const txn = formatTripTransactionTime(trip);
                          return (
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 pt-0.5">
                              {txn && (
                                <p className={`text-[11px] font-semibold flex items-center gap-1 ${txn.isFailed ? 'text-red-600' : 'text-slate-500'}`}>
                                  <span className="material-symbols-outlined text-[13px]">schedule</span>
                                  <span>{txn.label} {txn.formatted}</span>
                                </p>
                              )}
                              {trip.depDate && (
                                <p className="text-[11px] font-semibold text-slate-700 flex items-center gap-1">
                                  <span className="material-symbols-outlined text-[13px] text-brand-scarlet">event</span>
                                  <span>Boarding: {trip.depDate}{trip.depTime ? ` at ${trip.depTime}` : ''}</span>
                                </p>
                              )}
                            </div>
                          );
                        })()}
                      </div>

                      {/* Middle: Horizontal Amenities */}
                      <div className="hidden xl:flex items-center gap-6 text-slate-700">
                        {/* AC */}
                        <div className="flex items-center gap-2">
                          <span className="material-symbols-outlined text-[20px] text-slate-400">ac_unit</span>
                          <div>
                            <span className="text-[11px] font-bold text-slate-800 block leading-tight">
                              {trip.category === 'sleeper' ? 'AC Sleeper' : 'AC Seater'}
                            </span>
                            <span className="text-[10px] text-slate-400 leading-tight">
                              {trip.category === 'sleeper' ? '2+1 Layout' : '2+2 Layout'}
                            </span>
                          </div>
                        </div>

                        {/* Free WiFi */}
                        <div className="flex items-center gap-2">
                          <span className="material-symbols-outlined text-[20px] text-slate-400">wifi</span>
                          <div>
                            <span className="text-[11px] font-bold text-slate-800 block leading-tight">Free WiFi</span>
                            <span className="text-[10px] text-slate-400 leading-tight">On Board</span>
                          </div>
                        </div>

                        {/* Charging */}
                        <div className="flex items-center gap-2">
                          <span className="material-symbols-outlined text-[20px] text-slate-400">power</span>
                          <div>
                            <span className="text-[11px] font-bold text-slate-800 block leading-tight">Charging</span>
                            <span className="text-[10px] text-slate-400 leading-tight">USB Ports</span>
                          </div>
                        </div>

                        {/* Reclining Seats */}
                        <div className="flex items-center gap-2">
                          <span className="material-symbols-outlined text-[20px] text-slate-400">
                            {trip.category === 'sleeper' ? 'hotel' : 'airline_seat_recline_extra'}
                          </span>
                          <div>
                            <span className="text-[11px] font-bold text-slate-800 block leading-tight">
                              {trip.category === 'sleeper' ? 'Comfort Berth' : 'Reclining Seats'}
                            </span>
                            <span className="text-[10px] text-slate-400 leading-tight">
                              {trip.category === 'sleeper' ? 'Clean Linen' : 'Extra Legroom'}
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Right: Assigned Bus Registration Badge */}
                      <div className="bg-[#0B1527] rounded-2xl px-4 py-2.5 flex items-center gap-3 text-white shrink-0 shadow-sm self-start lg:self-auto">
                        <span className="material-symbols-outlined text-[24px] text-amber-400">directions_bus</span>
                        <div>
                          <span className="text-[9px] uppercase font-bold tracking-wider text-slate-400 block">
                            ASSIGNED BUS REGISTRATION
                          </span>
                          <span className="text-base font-mono font-bold text-amber-300">
                            {trip.busPlate}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* MIDDLE ROW: BOARDING, TIMELINE WITH SEATS, DROPPING */}
                    <div className="px-5 sm:px-7 py-3 sm:py-4 border-t border-slate-100 grid grid-cols-1 md:grid-cols-12 gap-4 items-center">
                      {/* Boarding Info */}
                      <div className="md:col-span-4 flex items-start gap-4">
                        <div>
                          <span className="text-[10px] uppercase font-extrabold text-slate-400 tracking-wider block">
                            BOARDING
                          </span>
                          <div className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight leading-tight mt-0.5">
                            {trip.depTime}
                          </div>
                        </div>
                        <div className="space-y-0.5 pt-0.5">
                          <div className="text-sm font-bold text-slate-900">{trip.from}</div>
                          <div className="text-xs text-slate-500 truncate max-w-[200px]" title={trip.fromStation}>
                            {trip.fromStation}
                          </div>
                          <div className="text-xs font-bold text-brand-scarlet flex items-center gap-1 pt-0.5">
                            <span className="material-symbols-outlined text-[13px]">calendar_today</span>
                            <span>Travel Date: {trip.depDate || trip.date || trip.departureDate || 'Scheduled'}</span>
                          </div>
                        </div>
                      </div>

                      {/* Center Timeline */}
                      <div className="md:col-span-4 flex flex-col items-center justify-center text-center">
                        <span className="text-[10px] uppercase font-bold text-slate-400 tracking-wider block mb-1">
                          ASSIGNED SEATS
                        </span>
                        <div className="inline-block px-3.5 py-0.5 rounded-full bg-red-50 text-brand-scarlet border border-red-200/90 font-bold text-xs">
                          Seats {trip.seats.join(', ')}
                        </div>

                        <div className="w-full flex items-center justify-center gap-2 text-slate-300 my-1.5 px-2">
                          <span className="text-xs font-mono font-bold tracking-widest text-slate-400 select-none">&gt;&gt;&gt;</span>
                          <div className="flex-1 border-t-2 border-dashed border-slate-200"></div>
                          <span className="material-symbols-outlined text-[18px] text-brand-scarlet bg-white px-1">
                            directions_bus
                          </span>
                          <div className="flex-1 border-t-2 border-dashed border-slate-200"></div>
                          <span className="text-xs font-mono font-bold tracking-widest text-slate-400 select-none">&lt;&lt;&lt;</span>
                        </div>

                        <span className="text-[11px] text-slate-500 font-semibold">
                          {trip.distanceKm ? `${trip.distanceKm} km` : '394 km'} • {trip.duration || '9h 45m'}
                        </span>
                      </div>

                      {/* Dropping Info */}
                      <div className="md:col-span-4 flex items-start justify-start md:justify-end gap-4 text-left">
                        <div>
                          <span className="text-[10px] uppercase font-extrabold text-slate-400 tracking-wider block">
                            DROPPING
                          </span>
                          <div className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight leading-tight mt-0.5">
                            {trip.arrTime}
                          </div>
                        </div>
                        <div className="space-y-0.5 pt-0.5">
                          <div className="text-sm font-bold text-slate-900">{trip.to}</div>
                          <div className="text-xs text-slate-500 truncate max-w-[200px]" title={trip.toStation}>
                            {trip.toStation}
                          </div>
                          <div className="text-xs font-semibold text-slate-600">
                            {trip.arrDate || 'Next Day'}
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* BOTTOM ROW: DRIVER + ACTION BUTTONS */}
                    <div className="bg-slate-50/70 border-t border-slate-100 px-5 sm:px-7 py-3 flex flex-wrap items-center justify-between gap-3">
                      {/* Driver Info */}
                      <div className="flex items-center gap-2.5">
                        <div className="w-7 h-7 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                          <span className="material-symbols-outlined text-[16px]">person</span>
                        </div>
                        <span className="text-xs font-semibold text-slate-700">
                          Driver: <strong className="text-slate-900">{trip.driverName || 'Assigned Fleet Captain'}</strong>
                          <span className="text-slate-300 mx-1.5">|</span>
                          <span className="text-slate-600">{trip.driverPhone || 'Shared on departure'}</span>
                        </span>
                      </div>

                      {/* Action Buttons */}
                      <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 w-full sm:w-auto">
                        {(() => {
                          const badge = getStatusBadgeMeta(trip);
                          if (badge.tone === 'red' || badge.tone === 'purple') {
                            return (
                              <>
                                <span className="justify-center px-2.5 sm:px-4 py-2 rounded-full bg-red-100 text-red-700 font-bold text-[11px] sm:text-xs border border-red-200 flex items-center gap-1 sm:gap-1.5 whitespace-nowrap">
                                  <span className="material-symbols-outlined text-[15px] shrink-0">{badge.icon}</span>
                                  <span className="truncate">{badge.label === 'Cancelled' ? 'Ticket Cancelled' : badge.label}</span>
                                </span>
                                <Link
                                  href={`/search?from=${encodeURIComponent(trip.from || 'Nagpur')}&to=${encodeURIComponent(trip.to || 'Pune')}`}
                                  className="justify-center px-2.5 sm:px-4 py-2 rounded-full bg-brand-scarlet hover:bg-brand-hover text-white font-bold text-[11px] sm:text-xs flex items-center gap-1 sm:gap-1.5 transition-all shadow-sm whitespace-nowrap"
                                >
                                  <span className="material-symbols-outlined text-[15px] shrink-0">refresh</span>
                                  <span>Book Again</span>
                                </Link>
                              </>
                            );
                          }
                          const isConfirmed = (trip.displayStatus || trip.status) === 'Confirmed';
                          return (
                            <>
                              {badge.tone === 'emerald' && (
                                <button
                                  type="button"
                                  onClick={() => openBoardingPassModal(trip)}
                                  className="justify-center px-2 sm:px-4 py-2 rounded-full border border-slate-200 text-slate-700 bg-white hover:bg-slate-50 font-bold text-[11px] sm:text-xs flex items-center gap-1 sm:gap-1.5 transition-all shadow-sm cursor-pointer active:scale-95 whitespace-nowrap"
                                >
                                  <span className="material-symbols-outlined text-[15px] sm:text-[16px] text-brand-scarlet shrink-0">print</span>
                                  <span className="truncate">Boarding Pass / PDF</span>
                                </button>
                              )}
                              {isConfirmed && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const shareText = `🎟️ Confirmed Ticket #${trip.id}\nRoute: ${trip.from} ➔ ${trip.to}\nDate: ${trip.depDate}\nSeats: ${trip.seats.join(', ')}\nBus Plate: ${trip.busPlate}`;
                                    const shareUrl = typeof window !== 'undefined' ? `${window.location.origin}/track-bus?id=${trip.id}` : '';
                                    if (typeof navigator !== 'undefined' && navigator.share) {
                                      navigator.share({
                                        title: `Confirmed Ticket #${trip.id}`,
                                        text: shareText,
                                        url: shareUrl,
                                      }).catch(() => {});
                                    } else if (typeof navigator !== 'undefined' && navigator.clipboard) {
                                      navigator.clipboard.writeText(`${shareText}\nTrack: ${shareUrl}`);
                                      setShareToast('Ticket details copied to clipboard!');
                                      setTimeout(() => setShareToast(''), 3000);
                                    } else {
                                      setShareToast('Ticket details copied to clipboard!');
                                      setTimeout(() => setShareToast(''), 3000);
                                    }
                                  }}
                                  className="justify-center px-2 sm:px-4 py-2 rounded-full border border-slate-200 text-slate-700 bg-white hover:bg-slate-50 font-bold text-[11px] sm:text-xs flex items-center gap-1 sm:gap-1.5 transition-all shadow-sm cursor-pointer active:scale-95 whitespace-nowrap"
                                >
                                  <span className="material-symbols-outlined text-[15px] sm:text-[16px] text-slate-600 shrink-0">share</span>
                                  <span>Share</span>
                                </button>
                              )}
                              {badge.tone === 'emerald' && (
                                <Link
                                  href={`/track-bus?id=${trip.id}`}
                                  onClick={(e) => {
                                    e.preventDefault();
                                    openGpsTracker();
                                  }}
                                  className="justify-center px-2 sm:px-4 py-2 rounded-full bg-[#0B1527] hover:bg-slate-800 text-white font-bold text-[11px] sm:text-xs flex items-center gap-1 sm:gap-1.5 transition-all shadow-sm cursor-pointer active:scale-95 whitespace-nowrap"
                                >
                                  <span className="material-symbols-outlined text-[15px] sm:text-[16px] text-emerald-400 shrink-0">my_location</span>
                                  <span className="sm:hidden truncate">Track Bus</span>
                                  <span className="hidden sm:inline">Live Bus Tracking</span>
                                </Link>
                              )}
                              <button
                                type="button"
                                onClick={() => openCancelModal(trip)}
                                className="justify-center px-2 sm:px-4 py-2 rounded-full border border-red-300 text-red-600 bg-white hover:bg-red-50 font-bold text-[11px] sm:text-xs flex items-center gap-1 sm:gap-1.5 transition-all shadow-sm cursor-pointer active:scale-95 whitespace-nowrap"
                              >
                                <span className="material-symbols-outlined text-[15px] sm:text-[16px] text-red-500 shrink-0">cancel</span>
                                <span>Cancel Ticket</span>
                              </button>
                            </>
                          );
                        })()}
                      </div>
                    </div>
                  </div>
                );
              })}
              </div>
            )}
          </div>
        )}

        {/* TAB 2: PAST JOURNEYS */}
        {activeTab === 'past' && (
          <div className="space-y-6">
            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <h2 className="text-xl font-serif font-bold text-slate-900">Past Journeys &amp; Booking History</h2>
              </div>

              {pastTrips.length > 0 && (
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
                  <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
                    {[
                      {
                        key: 'all',
                        label: 'All Past',
                        activeClass: 'bg-slate-900 text-white border-slate-900 shadow-sm',
                        inactiveClass: 'bg-white text-slate-700 border-slate-200 hover:border-slate-400 hover:text-slate-900',
                        icon: 'receipt_long',
                      },
                      {
                        key: 'successful',
                        label: 'Completed / Confirmed',
                        activeClass: 'bg-emerald-600 text-white border-emerald-600 shadow-sm',
                        inactiveClass: 'bg-white text-slate-700 border-slate-200 hover:border-emerald-300 hover:text-emerald-700',
                        icon: 'check_circle',
                      },
                      {
                        key: 'failed',
                        label: 'Cancelled & Failed',
                        activeClass: 'bg-red-600 text-white border-red-600 shadow-sm',
                        inactiveClass: 'bg-white text-slate-700 border-slate-200 hover:border-red-300 hover:text-red-700',
                        icon: 'cancel',
                      },
                    ].map((opt) => (
                      <button
                        key={opt.key}
                        type="button"
                        onClick={() => setPastFilter(opt.key)}
                        className={`shrink-0 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                          pastFilter === opt.key ? opt.activeClass : opt.inactiveClass
                        }`}
                      >
                        <span className="material-symbols-outlined text-[15px]">{opt.icon}</span>
                        <span>{opt.label}</span>
                      </button>
                    ))}
                  </div>

                  <select
                    aria-label="Filter past journeys by type"
                    value={pastTypeFilter}
                    onChange={(e) => setPastTypeFilter(e.target.value)}
                    className="bg-white border border-slate-200 hover:border-slate-400 focus:border-brand-scarlet rounded-full pl-3.5 pr-8 py-1.5 text-xs font-bold text-slate-700 outline-none shadow-xs cursor-pointer transition-colors shrink-0 self-start sm:self-auto"
                  >
                    <option value="all">All</option>
                    <option value="package">Package</option>
                    <option value="bus">Bus</option>
                  </select>
                </div>
              )}
            </div>

            {pastTrips.length === 0 ? (
              <div className="bg-white rounded-3xl p-10 sm:p-14 border border-slate-200/90 shadow-sm text-center flex flex-col items-center justify-center space-y-4">
                <div className="w-16 h-16 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center border border-amber-200">
                  <span className="material-symbols-outlined text-[32px]">history_edu</span>
                </div>
                <div className="max-w-md space-y-1">
                  <h3 className="text-lg font-serif font-bold text-slate-900">No Past Journeys Yet</h3>
                  <p className="text-xs text-slate-500 leading-relaxed">
                    Once your scheduled bus journeys or Devsthan tour dates are completed, your travel history and ticket archives will appear here.
                  </p>
                </div>
                <Link
                  href="/search"
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-brand-scarlet text-white font-bold text-xs shadow-md shadow-red-600/20 hover:bg-brand-hover transition-all"
                >
                  <span className="material-symbols-outlined text-[16px]">search</span>
                  <span>Explore &amp; Book Routes</span>
                </Link>
              </div>
            ) : filteredPastTrips.length === 0 ? (
              <div className="bg-white rounded-3xl p-10 sm:p-12 border border-slate-200/90 shadow-sm text-center flex flex-col items-center justify-center space-y-3">
                <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-500 flex items-center justify-center">
                  <span className="material-symbols-outlined text-[24px]">filter_alt_off</span>
                </div>
                <h3 className="text-base font-serif font-bold text-slate-900">No Matching Past Journeys Found</h3>
                <p className="text-xs text-slate-500 max-w-sm">
                  No past bookings match the selected status or booking type filters.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setPastFilter('all');
                    setPastTypeFilter('all');
                  }}
                  className="mt-1 inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition-colors cursor-pointer"
                >
                  <span>Reset Filters</span>
                </button>
              </div>
            ) : (
              <div className="space-y-3.5">
                {filteredPastTrips.map((trip) => {
                  const badge = getStatusBadgeMeta(trip);
                  const displayLabel = badge.label === 'Confirmed' ? 'Completed' : badge.label;
                  const toneCls =
                    badge.tone === 'emerald'
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : badge.tone === 'amber'
                      ? 'bg-amber-50 text-amber-700 border-amber-200'
                      : badge.tone === 'purple'
                      ? 'bg-purple-50 text-purple-700 border-purple-200'
                      : 'bg-red-50 text-red-700 border-red-200';
                  const isUnpaid = badge.tone === 'red';
                  const pkgCategory = trip.category || 'Tour';
                  const hotelLabel =
                    trip.hotelTier === '5star'
                      ? '5★ Luxury'
                      : trip.hotelTier === '4star'
                      ? '4★ Deluxe'
                      : '3★ Standard';

                  const format12h = (t, fallback) => {
                    if (!t) return fallback;
                    if (/[ap]m/i.test(t)) return t;
                    const m = String(t).match(/^(\d{1,2}):(\d{2})/);
                    if (!m) return t;
                    let hr = parseInt(m[1], 10);
                    const min = m[2];
                    const ampm = hr >= 12 ? 'PM' : 'AM';
                    hr = hr % 12 || 12;
                    return `${String(hr).padStart(2, '0')}:${min} ${ampm}`;
                  };

                  const resolvedTravelDate =
                    trip.depDate && trip.depDate !== 'Scheduled'
                      ? trip.depDate
                      : trip.date && trip.date !== 'Scheduled'
                      ? trip.date
                      : trip.departureDate && trip.departureDate !== 'Scheduled'
                      ? trip.departureDate
                      : trip.rawDepDate || trip.bookingDate || trip.bookedAt
                      ? new Date(trip.rawDepDate || trip.bookingDate || trip.bookedAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })
                      : 'Past Date';

                  return (
                    <div
                      key={trip.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => openBoardingPassModal(trip)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          openBoardingPassModal(trip);
                        }
                      }}
                      className="rounded-2xl border border-slate-200/90 bg-white p-4 sm:p-5 shadow-xs hover:shadow-md hover:border-slate-300 transition-all cursor-pointer grid grid-cols-1 lg:grid-cols-12 items-center gap-4"
                    >
                      {/* LEFT: Badges + Route/Title */}
                      <div className="lg:col-span-3 min-w-0">
                        <div className="flex flex-wrap items-center gap-2 mb-1.5">
                          <span
                            className={`px-2.5 py-0.5 rounded-full text-[11px] font-extrabold border ${
                              trip.isPackage
                                ? pkgCategory.toLowerCase().includes('spiritual')
                                  ? 'bg-amber-50 text-amber-800 border-amber-200'
                                  : pkgCategory.toLowerCase().includes('international')
                                  ? 'bg-indigo-50 text-indigo-800 border-indigo-200'
                                  : 'bg-teal-50 text-teal-800 border-teal-200'
                                : 'bg-rose-50 text-rose-800 border-rose-200'
                            }`}
                          >
                            {trip.isPackage ? `${pkgCategory} Package` : 'Bus Ticket'}
                          </span>
                          <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${toneCls}`}>
                            <span className="material-symbols-outlined text-[13px]">{badge.icon}</span>
                            <span>{displayLabel}</span>
                          </span>
                          <span className="text-xs font-mono font-bold text-slate-500">#{trip.bookingId || trip.id}</span>
                        </div>
                        <h3 className="text-base sm:text-lg font-serif font-bold text-slate-900 truncate">
                          {trip.isPackage ? trip.title || 'Tour Package' : `${trip.from} → ${trip.to}`}
                        </h3>
                        <p className="text-xs text-slate-500 truncate mt-0.5">
                          {trip.isPackage
                            ? `${trip.subtitle || pkgCategory} • ${resolvedTravelDate}`
                            : `${trip.busType || trip.operator || 'Vedanta Express Fleet'} • ${resolvedTravelDate}`}
                        </p>
                      </div>

                      {/* MIDDLE: CLEAN ONE-LINE JOURNEY DETAILS BETWEEN ROUTE AND PRICE/ACTIONS */}
                      <div className="lg:col-span-6 grid grid-cols-2 sm:grid-cols-[1fr_1.55fr_0.85fr_1fr] gap-x-4 gap-y-2 px-1 text-sm text-slate-600">
                        {trip.isPackage ? (
                          <>
                            <div>
                              <span className="text-[11px] uppercase font-bold text-slate-400 block">Travel Date</span>
                              <span className="font-semibold text-slate-800 whitespace-nowrap">{resolvedTravelDate}</span>
                            </div>
                            <div>
                              <span className="text-[11px] uppercase font-bold text-slate-400 block">Duration</span>
                              <span className="font-semibold text-slate-800 whitespace-nowrap">{trip.duration || '5 Days'}</span>
                            </div>
                            <div>
                              <span className="text-[11px] uppercase font-bold text-slate-400 block">Travellers</span>
                              <span className="font-semibold text-slate-800 whitespace-nowrap">{trip.travelerCount || 1} Guest{(trip.travelerCount || 1) > 1 ? 's' : ''}</span>
                            </div>
                            <div>
                              <span className="text-[11px] uppercase font-bold text-slate-400 block">Vehicle &amp; Stay</span>
                              <span className="font-semibold text-slate-800 truncate block">
                                {hotelLabel} • {trip.transportMode === 'private-suv' ? 'SUV' : trip.transportMode === 'private-sedan' ? 'Sedan' : 'AC Coach'}
                              </span>
                            </div>
                          </>
                        ) : (
                          <>
                            <div>
                              <span className="text-[11px] uppercase font-bold text-slate-400 block">Travel Date</span>
                              <span className="font-semibold text-slate-800 whitespace-nowrap">{resolvedTravelDate}</span>
                            </div>
                            <div>
                              <span className="text-[11px] uppercase font-bold text-slate-400 block">Timing</span>
                              <span className="font-semibold text-slate-800 whitespace-nowrap">
                                {format12h(trip.depTime, '08:30 PM')} → {format12h(trip.arrTime, '07:00 AM')}
                              </span>
                            </div>
                            <div>
                              <span className="text-[11px] uppercase font-bold text-slate-400 block">Seats</span>
                              <span className="font-semibold text-slate-800">
                                {Array.isArray(trip.seats) ? trip.seats.join(', ') : (trip.seats || 'L1')}
                              </span>
                            </div>
                            <div>
                              <span className="text-[11px] uppercase font-bold text-slate-400 block">Bus Plate</span>
                              <span className="font-mono font-semibold text-slate-800 whitespace-nowrap">{trip.busPlate || 'Assigned'}</span>
                            </div>
                          </>
                        )}
                      </div>

                      {/* RIGHT: PRICE + VIEW BOOKING + BOOK AGAIN */}
                      <div className="lg:col-span-3 flex flex-wrap lg:flex-col items-center lg:items-end justify-between gap-2.5">
                        <div className="lg:text-right">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                            {trip.paymentMethod ? `Via ${trip.paymentMethod}` : 'Total Amount'}
                          </span>
                          <span className="text-xl font-black text-slate-900">
                            ₹{(trip.totalAmount || trip.totalFare || trip.paidAmount || 0).toLocaleString('en-IN')}
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openBoardingPassModal(trip);
                            }}
                            className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 font-bold text-xs flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                          >
                            <span className="material-symbols-outlined text-[15px] text-brand-scarlet">
                              {isUnpaid ? 'info' : 'visibility'}
                            </span>
                            <span>{isUnpaid ? 'View Details' : 'View Booking'}</span>
                          </button>

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              if (trip.isPackage) {
                                window.location.href = `/customize-package?id=${trip.pkgId || 'chardham'}`;
                              } else {
                                window.location.href = `/search?from=${encodeURIComponent(trip.from || 'Nagpur')}&to=${encodeURIComponent(trip.to || 'Pune')}`;
                              }
                            }}
                            className="px-3.5 py-2 rounded-xl bg-brand-scarlet text-white font-bold text-xs shadow-xs hover:bg-brand-hover transition-all cursor-pointer whitespace-nowrap"
                          >
                            Book Again
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* TAB 3: WALLET & PAYMENTS */}
        {activeTab === 'wallet' && (
          <div className="space-y-6">
            <div className="p-6 rounded-3xl bg-slate-900 text-white flex flex-col sm:flex-row justify-between sm:items-center gap-4 shadow-lg">
              <div>
                <span className="text-xs font-bold uppercase tracking-widest text-slate-400 block">Available Wallet Balance</span>
                <span className="text-3xl font-extrabold text-amber-400">₹{userProfile?.walletBalance || 0}</span>
                <p className="text-xs text-slate-300 mt-1">Use 100% wallet balance on any bus ticket or Devsthan package booking.</p>
              </div>
              <button
                onClick={() => {
                  setShareToast('Add Money functionality coming soon!');
                  setTimeout(() => setShareToast(''), 3000);
                }}
                className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs uppercase tracking-wider transition-all shadow-md cursor-pointer self-start sm:self-auto"
              >
                + Add Money
              </button>
            </div>

            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div>
                  <h2 className="text-xl font-serif font-bold text-slate-900">Payments &amp; Transactions</h2>
                  <p className="text-xs text-slate-500">All HDFC SmartGateway transactions across Bus tickets and Spiritual, Domestic &amp; International packages.</p>
                </div>
                <span className="text-xs font-bold text-slate-600 bg-white px-3 py-1.5 rounded-full border border-slate-200">
                  {myPayments.filter((p) => p.status === 'SUCCESS').length} Paid • ₹
                  {myPayments
                    .filter((p) => p.status === 'SUCCESS')
                    .reduce((sum, p) => sum + Number(p.amount || 0), 0)
                    .toLocaleString('en-IN')} Total
                </span>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
                <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
                  {[
                    { key: 'all', label: 'All Transactions', icon: 'receipt_long' },
                    { key: 'SUCCESS', label: 'Successful', icon: 'check_circle' },
                    { key: 'PENDING', label: 'Pending', icon: 'schedule' },
                    { key: 'FAILED', label: 'Failed / Cancelled', icon: 'cancel' },
                    { key: 'REFUND', label: 'Refunds', icon: 'currency_exchange' },
                  ].map((opt) => (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => setPaymentsStatusFilter(opt.key)}
                      className={`shrink-0 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                        paymentsStatusFilter === opt.key
                          ? 'bg-slate-900 text-white border-slate-900 shadow-sm'
                          : 'bg-white text-slate-700 border-slate-200 hover:border-slate-400'
                      }`}
                    >
                      <span className="material-symbols-outlined text-[15px]">{opt.icon}</span>
                      <span>{opt.label}</span>
                    </button>
                  ))}
                </div>

                <div className="relative shrink-0 self-start sm:self-auto">
                  <select
                    aria-label="Filter payments by category"
                    value={paymentsTypeFilter}
                    onChange={(e) => setPaymentsTypeFilter(e.target.value)}
                    className="appearance-none bg-white border border-slate-200 hover:border-slate-400 focus:border-brand-scarlet rounded-full pl-3.5 pr-8 py-1.5 text-xs font-bold text-slate-700 outline-none shadow-xs cursor-pointer transition-colors"
                  >
                    <option value="all">All Bookings</option>
                    <option value="BUS">Bus Tickets</option>
                    <option value="Spiritual">Spiritual Packages</option>
                    <option value="Domestic">Domestic Packages</option>
                    <option value="International">International Packages</option>
                  </select>
                  <span className="material-symbols-outlined text-[16px] text-slate-500 pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2">
                    expand_more
                  </span>
                </div>
              </div>
            </div>

            {paymentsLoading ? (
              <div className="bg-white rounded-3xl p-10 border border-slate-200/90 text-center text-sm text-slate-500">
                Loading your payment records...
              </div>
            ) : filteredMyPayments.length === 0 ? (
              <div className="bg-white rounded-3xl p-10 sm:p-14 border border-slate-200/90 shadow-sm text-center flex flex-col items-center justify-center space-y-3">
                <div className="w-14 h-14 rounded-2xl bg-slate-100 text-slate-500 flex items-center justify-center">
                  <span className="material-symbols-outlined text-[28px]">payments</span>
                </div>
                <h3 className="text-base font-serif font-bold text-slate-900">No Matching Transactions Found</h3>
                <p className="text-xs text-slate-500 max-w-sm">
                  {myPayments.length === 0
                    ? 'You have not initiated any HDFC SmartGateway payments yet.'
                    : 'No payment transactions match the selected status or booking category.'}
                </p>
                {myPayments.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setPaymentsStatusFilter('all');
                      setPaymentsTypeFilter('all');
                    }}
                    className="px-4 py-2 rounded-full bg-slate-900 text-white text-xs font-bold cursor-pointer"
                  >
                    Reset Filters
                  </button>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4">
                {filteredMyPayments.map((payment) => {
                  const meta = getPaymentStatusMeta(payment);
                  const toneClasses =
                    meta.tone === 'emerald'
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : meta.tone === 'amber'
                      ? 'bg-amber-50 text-amber-700 border-amber-200'
                      : meta.tone === 'purple'
                      ? 'bg-purple-50 text-purple-700 border-purple-200'
                      : 'bg-red-50 text-red-700 border-red-200';
                  const isPackage = payment.bookingType === 'PACKAGE';
                  const pkgCategory = payment.packageBooking?.package?.category || 'Package';
                  const bookingRef = isPackage ? payment.packageBookingId : payment.busBookingId;
                  const title = isPackage
                    ? payment.packageBooking?.package?.title || 'Tour Package Booking'
                    : payment.busBooking?.trip?.route
                    ? `${payment.busBooking.trip.route.originCity} → ${payment.busBooking.trip.route.destinationCity}`
                    : 'Bus Ticket Booking';
                  const timestamp = payment.paidAt || payment.createdAt;
                  const formattedTime = timestamp
                    ? new Date(timestamp).toLocaleString('en-IN', {
                        day: '2-digit',
                        month: 'short',
                        year: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })
                    : '—';
                  const scheduledDateRaw = isPackage
                    ? payment.packageBooking?.travelDate
                    : payment.busBooking?.trip?.departureDatetime;
                  const formattedScheduledDate = scheduledDateRaw
                    ? new Date(scheduledDateRaw).toLocaleString('en-IN', {
                        day: '2-digit',
                        month: 'short',
                        year: 'numeric',
                        ...(isPackage ? {} : { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' }),
                      })
                    : null;

                  return (
                    <div
                      key={payment.id}
                      className="bg-white rounded-3xl border border-slate-200/90 shadow-xs p-5 sm:px-7 sm:py-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                    >
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`px-2.5 py-0.5 rounded-full text-[11px] font-extrabold border ${
                              isPackage
                                ? pkgCategory === 'Spiritual'
                                  ? 'bg-amber-50 text-amber-800 border-amber-200'
                                  : pkgCategory === 'International'
                                  ? 'bg-indigo-50 text-indigo-800 border-indigo-200'
                                  : 'bg-teal-50 text-teal-800 border-teal-200'
                                : 'bg-rose-50 text-rose-800 border-rose-200'
                            }`}
                          >
                            {isPackage ? `${pkgCategory} Package` : 'Bus Ticket'}
                          </span>
                          <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${toneClasses}`}>
                            <span className="material-symbols-outlined text-[13px]">{meta.icon}</span>
                            {meta.label}
                          </span>
                          {bookingRef && (
                            <span className="text-xs font-mono font-bold text-slate-500">#{bookingRef}</span>
                          )}
                        </div>

                        <h3 className="text-base sm:text-lg font-serif font-bold text-slate-900 truncate">{title}</h3>

                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
                          <span>Order: <strong className="font-mono text-slate-700">{payment.merchantOrderId}</strong></span>
                          {payment.providerTransactionId && (
                            <span>HDFC Txn: <strong className="font-mono text-slate-700">{payment.providerTransactionId}</strong></span>
                          )}
                          {payment.paymentMethod && (
                            <span>Method: <strong className="text-slate-700">{payment.paymentMethod}</strong></span>
                          )}
                          {formattedScheduledDate && (
                            <span>
                              {isPackage ? 'Travel Date' : 'Boarding'}:{' '}
                              <strong className="text-slate-700">{formattedScheduledDate}</strong>
                            </span>
                          )}
                          <span>{formattedTime}</span>
                        </div>

                        {payment.status && !['SUCCESS', 'PENDING', 'CREATED'].includes(String(payment.status).toUpperCase()) && (
                          <p className="text-xs text-red-600 font-medium">
                            {payment.status === 'CANCELLED'
                              ? 'Payment was cancelled before completion.'
                              : payment.status === 'EXPIRED'
                              ? 'Payment session expired.'
                              : payment.status === 'REFUND_PENDING'
                              ? 'Refund is being processed.'
                              : payment.status === 'REFUNDED'
                              ? 'Amount has been refunded.'
                              : 'Payment could not be completed.'}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center justify-between lg:justify-end gap-4 shrink-0 border-t lg:border-t-0 pt-3 lg:pt-0 border-slate-100">
                        <div className="lg:text-right">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                            Amount ({payment.currency || 'INR'})
                          </span>
                          <span className="text-xl font-black text-slate-900">
                            ₹{Number(payment.amount || 0).toLocaleString('en-IN')}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => openReceiptModal(payment)}
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-slate-900 hover:bg-brand-scarlet text-white text-xs font-bold transition-colors whitespace-nowrap cursor-pointer"
                        >
                          <span className="material-symbols-outlined text-[15px]">
                            {['FAILED', 'CANCELLED', 'EXPIRED'].includes(String(payment.status || '').toUpperCase())
                              ? 'info'
                              : 'receipt_long'}
                          </span>
                          <span>
                            {['FAILED', 'CANCELLED', 'EXPIRED'].includes(String(payment.status || '').toUpperCase())
                              ? 'View Details'
                              : 'View Receipt'}
                          </span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* TAB 4: SAVED PASSENGERS */}
        {activeTab === 'passengers' && (
          <div className="space-y-4 w-full">
            {/* Top Action Header Bar (Full Width matching section above) */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-3 border-b border-slate-200/80 w-full">
              <div>
                <h2 className="text-xl font-serif font-bold text-slate-900">Saved Passenger Profiles</h2>
                <p className="text-xs text-slate-500">Select a traveler to edit or delete details, or add new passenger profiles.</p>
              </div>

              {/* Action Buttons Group */}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleSelectAllPassengers}
                  disabled={savedPassengers.length === 0}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white border border-slate-300 hover:border-slate-400 hover:bg-slate-50 text-slate-700 font-bold text-xs transition-all disabled:opacity-50 disabled:cursor-not-allowed shadow-sm cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[18px]">
                    {selectedPassengerIds.length === savedPassengers.length && savedPassengers.length > 0 ? 'check_box' : 'check_box_outline_blank'}
                  </span>
                  <span>{selectedPassengerIds.length === savedPassengers.length && savedPassengers.length > 0 ? 'Deselect All' : 'Select All'}</span>
                </button>

                <button
                  type="button"
                  onClick={openAddPassengerModal}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-brand-scarlet hover:bg-brand-hover text-white font-bold text-xs transition-all shadow-md shadow-red-600/20 cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[18px]">person_add</span>
                  <span>+ Add New Passenger</span>
                </button>

                <button
                  type="button"
                  onClick={openEditSelectedPassengerModal}
                  disabled={savedPassengers.length === 0}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-white border border-slate-300 hover:border-slate-400 hover:bg-slate-50 text-slate-700 font-bold text-xs transition-all disabled:opacity-50 disabled:cursor-not-allowed shadow-sm cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[18px]">edit</span>
                  <span>Edit Passenger</span>
                </button>

                <button
                  type="button"
                  onClick={handleDeleteSelectedPassenger}
                  disabled={savedPassengers.length === 0}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-white border border-red-200 hover:border-red-300 hover:bg-red-50 text-red-600 font-bold text-xs transition-all disabled:opacity-50 disabled:cursor-not-allowed shadow-sm cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[18px]">delete</span>
                  <span>Delete Passenger</span>
                </button>
              </div>
            </div>

            {/* Adjusted Width Passenger Cards List (Max Width 1090px - ~75% of Edit Passenger button) */}
            <div className="flex flex-col space-y-3 pt-2 max-w-6xl ml-3 sm:ml-4">
              {savedPassengers.length === 0 ? (
                <div className="w-full text-center py-12 bg-white rounded-2xl border border-dashed border-slate-300 text-slate-500 text-sm">
                  No saved passengers found. Click <strong>+ Add New Passenger</strong> to save details.
                </div>
              ) : (
                savedPassengers.map((p) => {
                  const isSelected = selectedPassengerIds.includes(p.id);
                  return (
                    <div
                      key={p.id}
                      onClick={() => toggleSelectPassenger(p.id)}
                      className={`w-full bg-white rounded-2xl p-4 sm:p-5 border transition-all cursor-pointer flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
                        isSelected
                          ? 'border-brand-scarlet ring-2 ring-brand-scarlet/20 shadow-md bg-red-50/10'
                          : 'border-slate-200/90 hover:border-slate-300 shadow-sm hover:shadow'
                      }`}
                    >
                      <div className="flex items-center gap-3.5">
                        {/* Checkbox */}
                        <div
                          className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                            isSelected ? 'border-brand-scarlet bg-brand-scarlet text-white' : 'border-slate-300 bg-slate-50'
                          }`}
                        >
                          {isSelected && <span className="material-symbols-outlined text-[14px]">check</span>}
                        </div>

                        {/* Avatar */}
                        <div className="w-11 h-11 rounded-2xl bg-slate-100 border border-slate-200 flex items-center justify-center shrink-0 text-slate-600">
                          <span className="material-symbols-outlined text-[22px]">
                            {p.gender === 'Female' ? 'woman' : 'man'}
                          </span>
                        </div>

                        {/* Passenger Info */}
                        <div className="space-y-0.5">
                          <div className="flex items-center gap-2 flex-wrap">
                            <h3 className="text-base font-bold text-slate-900">{p.name}</h3>
                            <span className="inline-block px-2.5 py-0.5 rounded-full bg-red-50 text-brand-scarlet text-[10px] font-bold uppercase tracking-wider border border-red-100">
                              {p.relation}
                            </span>
                          </div>
                          <p className="text-xs font-medium text-slate-500">
                            {p.gender} • {p.age} Years Old • ID Verified
                          </p>
                        </div>
                      </div>

                      {/* Right Side Actions: Edit & Delete buttons first, Rightmost "Click to Select" / "Selected" Badge */}
                      <div className="flex items-center gap-2.5 sm:self-center self-end pl-11 sm:pl-0">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openEditPassengerModal(p);
                          }}
                          className="px-3 py-1.5 rounded-xl bg-white border border-slate-300 hover:border-slate-400 hover:bg-slate-100 text-slate-700 font-bold text-xs transition-all flex items-center gap-1 shadow-sm cursor-pointer"
                          title="Edit Passenger"
                        >
                          <span className="material-symbols-outlined text-[15px]">edit</span>
                          <span>Edit</span>
                        </button>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeletePassenger(p.id);
                          }}
                          className="px-3 py-1.5 rounded-xl bg-white border border-red-200 hover:border-red-300 hover:bg-red-50 text-red-600 font-bold text-xs transition-all flex items-center gap-1 shadow-sm cursor-pointer"
                          title="Delete Passenger"
                        >
                          <span className="material-symbols-outlined text-[15px]">delete</span>
                          <span>Delete</span>
                        </button>

                        <span
                          className={`text-xs font-bold px-3.5 py-1.5 rounded-xl transition-all ${
                            isSelected
                              ? 'bg-brand-scarlet text-white shadow-sm'
                              : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {isSelected ? 'Selected' : 'Click to Select'}
                        </span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}
      </main>

      {/* SIMULATED LIVE GPS BUS TRACKING MODAL */}
      {isGpsModalOpen && selectedTrackBus && (
        <div
          onClick={() => setIsGpsModalOpen(false)}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-md animate-fadeIn"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-slate-900 rounded-3xl max-w-2xl w-full p-6 text-white border border-slate-800 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <div>
                <span className="text-xs font-bold text-emerald-400 uppercase tracking-widest block">
                  🟢 LIVE GPS BUS FEED
                </span>
                <h3 className="text-xl font-serif font-bold text-white mt-0.5">
                  {selectedTrackBus.operator} ({selectedTrackBus.busPlate})
                </h3>
              </div>
              <button
                onClick={() => setIsGpsModalOpen(false)}
                className="w-8 h-8 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center"
              >
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            </div>

            {/* SIMULATED GPS RADAR MAP CONTAINER */}
            <div className="relative h-64 w-full rounded-2xl bg-slate-950 border border-slate-800 overflow-hidden flex items-center justify-center">
              {/* Grid Background Lines */}
              <div className="absolute inset-0 bg-[radial-gradient(#1e293b_1px,transparent_1px)] [background-size:16px_16px] opacity-40"></div>

              {/* Highway Path Animation */}
              <div className="w-3/4 h-1 bg-slate-800 relative rounded-full">
                <div className="w-1/2 h-full bg-emerald-500 rounded-full"></div>
                
                {/* Animated Bus Icon Marker */}
                <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-emerald-500 text-slate-950 font-bold flex items-center justify-center shadow-[0_0_20px_rgba(16,185,129,0.8)] animate-pulse">
                  <span className="material-symbols-outlined text-[20px]">directions_bus</span>
                </div>
              </div>

              {/* Status Overlay Box */}
              <div className="absolute bottom-3 left-3 right-3 p-3 rounded-xl bg-slate-900/90 border border-slate-800 backdrop-blur-md flex items-center justify-between text-xs">
                <div>
                  <span className="text-slate-400 block text-[10px]">CURRENT LOCATION</span>
                  <span className="font-bold text-white">{selectedTrackBus.currentLocation}</span>
                </div>
                <div className="text-right">
                  <span className="text-slate-400 block text-[10px]">CURRENT SPEED</span>
                  <span className="font-mono font-bold text-emerald-400">{selectedTrackBus.speed}</span>
                </div>
              </div>
            </div>

            {/* DRIVER CONTACT & NEXT STOP */}
            <div className="p-4 rounded-2xl bg-slate-800/80 border border-slate-700/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
              <div>
                <span className="text-slate-400 block text-[10px]">DRIVER ON DUTY</span>
                <span className="font-bold text-white text-sm">{selectedTrackBus.driverName}</span>
                <span className="text-slate-400 block text-[11px]">{selectedTrackBus.driverPhone}</span>
              </div>
              <div className="flex items-center gap-2">
                <a
                  href={`tel:${selectedTrackBus.driverPhone}`}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs flex items-center gap-1.5 shadow-sm"
                >
                  <span className="material-symbols-outlined text-[16px]">call</span>
                  <span>Call Driver</span>
                </a>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ADD / EDIT PASSENGER MODAL */}
      {isPassengerModalOpen && (
        <div
          onClick={() => setIsPassengerModalOpen(false)}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-md animate-fadeIn"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-3xl max-w-md w-full p-6 text-slate-800 shadow-2xl space-y-5 border border-slate-100"
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="text-xl font-serif font-bold text-slate-900">
                {editingPassenger ? 'Edit Passenger Details' : 'Add New Passenger'}
              </h3>
              <button
                onClick={() => setIsPassengerModalOpen(false)}
                className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center transition-colors"
              >
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            </div>

            <form onSubmit={handleSavePassenger} className="space-y-4">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Full Name *
                </label>
                <input
                  type="text"
                  required
                  value={passengerFormData.name}
                  onChange={(e) => setPassengerFormData({ ...passengerFormData, name: e.target.value })}
                  placeholder="e.g. Ramesh Kumar"
                  className="w-full px-4 py-2.5 rounded-xl border border-slate-300 focus:border-brand-scarlet focus:ring-2 focus:ring-brand-scarlet/20 text-sm font-semibold outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                    Age *
                  </label>
                  <input
                    type="number"
                    required
                    min="1"
                    max="120"
                    value={passengerFormData.age}
                    onChange={(e) => setPassengerFormData({ ...passengerFormData, age: e.target.value })}
                    placeholder="e.g. 35"
                    className="w-full px-4 py-2.5 rounded-xl border border-slate-300 focus:border-brand-scarlet focus:ring-2 focus:ring-brand-scarlet/20 text-sm font-semibold outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                    Gender *
                  </label>
                  <select
                    value={passengerFormData.gender}
                    onChange={(e) => setPassengerFormData({ ...passengerFormData, gender: e.target.value })}
                    className="w-full px-4 py-2.5 rounded-xl border border-slate-300 focus:border-brand-scarlet focus:ring-2 focus:ring-brand-scarlet/20 text-sm font-semibold outline-none bg-white"
                  >
                    <option value="Male">Male</option>
                    <option value="Female">Female</option>
                    <option value="Other">Other</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Relation / Tag *
                </label>
                <input
                  type="text"
                  required
                  value={passengerFormData.relation}
                  onChange={(e) => setPassengerFormData({ ...passengerFormData, relation: e.target.value })}
                  placeholder="e.g. Self, Spouse, Father, Friend"
                  className="w-full px-4 py-2.5 rounded-xl border border-slate-300 focus:border-brand-scarlet focus:ring-2 focus:ring-brand-scarlet/20 text-sm font-semibold outline-none"
                />
              </div>

              <div className="pt-3 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setIsPassengerModalOpen(false)}
                  className="px-4 py-2.5 rounded-xl border border-slate-300 hover:bg-slate-100 text-slate-700 font-bold text-xs transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2.5 rounded-xl bg-brand-scarlet hover:bg-brand-hover text-white font-bold text-xs tracking-wide uppercase transition-all shadow-md shadow-red-600/20"
                >
                  {editingPassenger ? 'Save Changes' : 'Add Passenger'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MANAGE USER ACCOUNT MODAL */}
      {isAccountModalOpen && (
        <div
          className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-md animate-fadeIn overflow-y-auto"
          onClick={() => setIsAccountModalOpen(false)}
        >
          <div
            className="bg-white rounded-3xl max-w-md w-full p-6 text-slate-800 shadow-2xl space-y-5 border border-slate-100 relative my-auto max-h-[90dvh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            
            {/* Header */}
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-red-50 text-brand-scarlet flex items-center justify-center border border-red-200 shadow-xs">
                  <span className="material-symbols-outlined text-[22px]">manage_accounts</span>
                </div>
                <div>
                  <h3 className="text-lg font-serif font-bold text-slate-900 leading-tight">
                    Manage User Account
                  </h3>
                  <p className="text-[11px] text-slate-500 font-medium">
                    Edit credentials &amp; personal information
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsAccountModalOpen(false)}
                className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center transition-colors cursor-pointer"
              >
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            </div>

            {/* Error & Success Feedback Alerts */}
            {accountError && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-semibold flex items-center gap-2 animate-fadeIn">
                <span className="material-symbols-outlined text-[16px] text-red-600 shrink-0">error</span>
                <span>{accountError}</span>
              </div>
            )}

            {accountSuccess && (
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold flex items-center gap-2 animate-fadeIn">
                <span className="material-symbols-outlined text-[16px] text-emerald-600 shrink-0">check_circle</span>
                <span>{accountSuccess}</span>
              </div>
            )}

            {/* Account Edit Form */}
            <form onSubmit={handleSaveAccount} className="space-y-3.5">
              
              {/* Full Name */}
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-700 mb-1">
                  Full Name *
                </label>
                <div className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl border border-slate-300 focus-within:border-brand-scarlet focus-within:ring-2 focus-within:ring-brand-scarlet/20 bg-white transition-all">
                  <span className="material-symbols-outlined text-[18px] text-slate-700 shrink-0 select-none">
                    person
                  </span>
                  <input
                    type="text"
                    required
                    value={accountFormData.name}
                    onChange={(e) => setAccountFormData({ ...accountFormData, name: e.target.value })}
                    placeholder="Your Full Name"
                    className="w-full bg-transparent outline-none border-none text-xs font-bold text-slate-800 placeholder:text-slate-400 p-0"
                  />
                </div>
              </div>

              {/* Email Address */}
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-700 mb-1">
                  Email Address *
                </label>
                <div className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl border border-slate-300 focus-within:border-brand-scarlet focus-within:ring-2 focus-within:ring-brand-scarlet/20 bg-white transition-all">
                  <span className="material-symbols-outlined text-[18px] text-slate-700 shrink-0 select-none">
                    mail
                  </span>
                  <input
                    type="email"
                    required
                    value={accountFormData.email}
                    onChange={(e) => setAccountFormData({ ...accountFormData, email: e.target.value })}
                    placeholder="your.email@example.com"
                    className="w-full bg-transparent outline-none border-none text-xs font-bold text-slate-800 placeholder:text-slate-400 p-0"
                  />
                </div>
              </div>

              {/* Mobile Phone Number */}
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-700 mb-1">
                  Mobile Number *
                </label>
                <div className="flex items-center rounded-xl border border-slate-300 focus-within:border-brand-scarlet focus-within:ring-2 focus-within:ring-brand-scarlet/20 bg-white overflow-hidden transition-all">
                  <span className="px-3 py-2.5 bg-slate-100 border-r border-slate-200 text-xs font-bold text-slate-600 select-none flex items-center gap-1">
                    <span className="material-symbols-outlined text-[15px] text-slate-500">call</span>
                    <span>+91</span>
                  </span>
                  <input
                    type="tel"
                    required
                    maxLength={10}
                    value={(accountFormData.phone || '').replace(/^\+91/, '').trim()}
                    onChange={(e) => {
                      const digits = e.target.value.replace(/\D/g, '').slice(0, 10);
                      setAccountFormData({ ...accountFormData, phone: digits });
                    }}
                    placeholder="98765 43210"
                    className="w-full bg-transparent outline-none border-none text-xs font-bold text-slate-800 placeholder:text-slate-400 px-3 py-2.5"
                  />
                </div>
              </div>

              {/* Password */}
              {!isEditingPassword ? (
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-700 mb-1">
                    Password
                  </label>
                  <div className="flex items-center justify-between px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50/80">
                    <div className="flex items-center gap-2.5">
                      <span className="material-symbols-outlined text-[18px] text-slate-700 shrink-0 select-none">
                        lock
                      </span>
                      <span className="text-base font-black tracking-widest text-slate-700 select-none">
                        ••••••••
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setIsEditingPassword(true);
                        setAccountFormData((prev) => ({ ...prev, password: '' }));
                      }}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold text-brand-scarlet bg-brand-scarlet/10 hover:bg-brand-scarlet hover:text-white transition-all cursor-pointer"
                    >
                      <span className="material-symbols-outlined text-[14px]">edit</span>
                      <span>Edit Password</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-700">
                      New Password
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setIsEditingPassword(false);
                        setAccountFormData((prev) => ({ ...prev, password: '' }));
                      }}
                      className="text-[11px] font-bold text-slate-500 hover:text-slate-800 underline cursor-pointer"
                    >
                      Keep Current Password
                    </button>
                  </div>
                  <div className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl border border-slate-300 focus-within:border-brand-scarlet focus-within:ring-2 focus-within:ring-brand-scarlet/20 bg-white transition-all">
                    <span className="material-symbols-outlined text-[18px] text-slate-700 shrink-0 select-none">
                      lock_reset
                    </span>
                    <input
                      type={showAccountPassword ? 'text' : 'password'}
                      value={accountFormData.password}
                      onChange={(e) => setAccountFormData({ ...accountFormData, password: e.target.value })}
                      placeholder="Enter new password (min. 6 chars)"
                      className="w-full bg-transparent outline-none border-none text-xs font-bold text-slate-800 placeholder:text-slate-400 p-0"
                      autoFocus
                    />
                    <button
                      type="button"
                      onClick={() => setShowAccountPassword(!showAccountPassword)}
                      className="text-slate-600 hover:text-slate-900 cursor-pointer shrink-0 ml-1 p-0.5"
                    >
                      <span className="material-symbols-outlined text-[18px]">
                        {showAccountPassword ? 'visibility_off' : 'visibility'}
                      </span>
                    </button>
                  </div>
                  <p className="text-[10px] text-slate-400 mt-1">
                    Leave empty or click &quot;Keep Current Password&quot; to retain current password.
                  </p>
                </div>
              )}

              {/* Action Buttons */}
              <div className="pt-3 flex items-center justify-end gap-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsAccountModalOpen(false)}
                  className="px-4 py-2.5 rounded-xl border border-slate-300 hover:bg-slate-100 text-slate-700 font-bold text-xs transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={accountLoading}
                  className="px-5 py-2.5 rounded-xl bg-brand-scarlet hover:bg-brand-hover text-white font-bold text-xs tracking-wide uppercase transition-all shadow-md shadow-red-600/20 flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  {accountLoading ? (
                    <>
                      <span className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      <span>Saving...</span>
                    </>
                  ) : (
                    <>
                      <span className="material-symbols-outlined text-[16px]">check</span>
                      <span>Save Changes</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* CANCEL TICKET CONFIRMATION MODAL */}
      {isCancelModalOpen && cancelModalTrip && (
        <div
          onClick={() => setIsCancelModalOpen(false)}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fade-in"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-slate-200 space-y-5 relative"
          >
            <button
              onClick={() => setIsCancelModalOpen(false)}
              className="absolute top-5 right-5 w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-500 flex items-center justify-center transition-all"
            >
              <span className="material-symbols-outlined text-[18px]">close</span>
            </button>

            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-2xl bg-red-100 text-red-600 flex items-center justify-center shrink-0">
                <span className="material-symbols-outlined text-[24px]">confirmation_number</span>
              </div>
              <div>
                <h3 className="text-lg font-serif font-bold text-slate-900">
                  Cancel {cancelModalTrip.isPackage ? 'Package Booking' : 'Bus Ticket'}?
                </h3>
                <p className="text-xs text-slate-500 font-mono">ID: #{cancelModalTrip.bookingId || cancelModalTrip.id}</p>
              </div>
            </div>

            <div className="bg-amber-50 rounded-2xl p-4 border border-amber-200 space-y-2 text-xs">
              <div className="font-bold text-amber-900 flex items-center gap-1.5">
                <span className="material-symbols-outlined text-[16px] text-amber-600">support_agent</span>
                <span>Cancellation &amp; Manual Refund Request</span>
              </div>
              <p className="text-amber-800">
                Cancelling marks your booking as Cancelled and submits a refund request for <strong>₹{(cancelModalTrip.totalFare || cancelModalTrip.totalAmount || 850).toLocaleString('en-IN')}</strong> to our support team for manual processing.
              </p>
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-600">
                Reason for Cancellation
              </label>
              <select
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                className="w-full px-4 py-2.5 rounded-xl border border-slate-300 focus:border-brand-scarlet text-xs font-semibold outline-none bg-white"
              >
                <option value="Change of travel plans">Change of travel plans</option>
                <option value="Found alternative transport">Found alternative transport</option>
                <option value="Personal / Medical emergency">Personal / Medical emergency</option>
                <option value="Booking date mistake">Booking date mistake</option>
                <option value="Other reason">Other reason</option>
              </select>
            </div>

            {cancelError && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-semibold text-red-700">
                {cancelError}
              </div>
            )}

            <div className="pt-2 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setIsCancelModalOpen(false)}
                disabled={isCancelling}
                className="px-4 py-2.5 rounded-xl border border-slate-300 hover:bg-slate-100 text-slate-700 font-bold text-xs transition-colors cursor-pointer"
              >
                Keep Booking
              </button>
              <button
                type="button"
                onClick={confirmCancelBooking}
                disabled={isCancelling}
                className="px-5 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold text-xs tracking-wide uppercase transition-all shadow-md shadow-red-600/30 flex items-center gap-2 cursor-pointer disabled:opacity-50"
              >
                {isCancelling ? (
                  <>
                    <span className="material-symbols-outlined text-[16px] animate-spin">progress_activity</span>
                    <span>Cancelling...</span>
                  </>
                ) : (
                  <span>Confirm Cancellation</span>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TOAST NOTIFICATION */}
      {shareToast && (
        <div className="fixed bottom-6 right-6 z-50 bg-slate-900 text-white px-5 py-3 rounded-2xl shadow-2xl border border-slate-700 flex items-center gap-2.5 animate-fadeIn">
          <span
            className={`material-symbols-outlined text-[20px] ${
              shareToast.toLowerCase().includes('coming soon') ? 'text-amber-400' : 'text-emerald-400'
            }`}
          >
            {shareToast.toLowerCase().includes('coming soon') ? 'schedule' : 'check_circle'}
          </span>
          <span className="text-xs font-bold">{shareToast}</span>
        </div>
      )}

      {/* PRINTABLE BOARDING PASS MODAL */}
      <PrintableBoardingPassModal
        isOpen={isBoardingPassModalOpen}
        onClose={() => {
          setIsBoardingPassModalOpen(false);
          setSelectedBoardingPassTrip(null);
        }}
        ticketData={selectedBoardingPassTrip}
      />

      <Footer />
    </div>
  </AuthGuard>
);
}
