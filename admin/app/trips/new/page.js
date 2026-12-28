"use client";

import { useState, useEffect, useMemo } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import AdminShell from "@/components/layout/AdminShell";
import { adminFetch } from "@/lib/api";

const TIME_OPTIONS = [
  "06:00 AM", "07:00 AM", "08:30 AM", "09:15 AM", "10:00 AM", "12:30 PM", 
  "01:30 PM", "02:30 PM", "05:00 PM", "06:45 PM", "08:30 PM", "09:30 PM", "10:30 PM", "11:15 PM"
];

const WEEKDAYS = [
  { day: 1, label: "Mon" },
  { day: 2, label: "Tue" },
  { day: 3, label: "Wed" },
  { day: 4, label: "Thu" },
  { day: 5, label: "Fri" },
  { day: 6, label: "Sat" },
  { day: 0, label: "Sun" },
];

function parseTimeTo24h(timeStr) {
  const m = String(timeStr || "").trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (!m) return { hours: 20, minutes: 30 };
  let hours = parseInt(m[1], 10);
  const minutes = parseInt(m[2], 10);
  const ampm = m[3].toUpperCase();
  if (ampm === "PM" && hours !== 12) hours += 12;
  if (ampm === "AM" && hours === 12) hours = 0;
  return { hours, minutes };
}

// 36-Seat Sleeper Definitions (18 Lower + 18 Upper in 1+2 arrangement)
const LOWER_DECK_SEATS = [
  { id: 'L1', name: 'L1', isSingle: true, row: 1 },
  { id: 'L2', name: 'L2', isSingle: false, row: 1 },
  { id: 'L3', name: 'L3', isSingle: false, row: 1 },
  { id: 'L4', name: 'L4', isSingle: true, row: 2 },
  { id: 'L5', name: 'L5', isSingle: false, row: 2 },
  { id: 'L6', name: 'L6', isSingle: false, row: 2 },
  { id: 'L7', name: 'L7', isSingle: true, row: 3 },
  { id: 'L8', name: 'L8', isSingle: false, row: 3 },
  { id: 'L9', name: 'L9', isSingle: false, row: 3 },
  { id: 'L10', name: 'L10', isSingle: true, row: 4 },
  { id: 'L11', name: 'L11', isSingle: false, row: 4 },
  { id: 'L12', name: 'L12', isSingle: false, row: 4 },
  { id: 'L13', name: 'L13', isSingle: true, row: 5 },
  { id: 'L14', name: 'L14', isSingle: false, row: 5 },
  { id: 'L15', name: 'L15', isSingle: false, row: 5 },
  { id: 'L16', name: 'L16', isSingle: true, row: 6 },
  { id: 'L17', name: 'L17', isSingle: false, row: 6 },
  { id: 'L18', name: 'L18', isSingle: false, row: 6 },
];

const UPPER_DECK_SEATS = [
  { id: 'U1', name: 'U1', isSingle: true, row: 1 },
  { id: 'U2', name: 'U2', isSingle: false, row: 1 },
  { id: 'U3', name: 'U3', isSingle: false, row: 1 },
  { id: 'U4', name: 'U4', isSingle: true, row: 2 },
  { id: 'U5', name: 'U5', isSingle: false, row: 2 },
  { id: 'U6', name: 'U6', isSingle: false, row: 2 },
  { id: 'U7', name: 'U7', isSingle: true, row: 3 },
  { id: 'U8', name: 'U8', isSingle: false, row: 3 },
  { id: 'U9', name: 'U9', isSingle: false, row: 3 },
  { id: 'U10', name: 'U10', isSingle: true, row: 4 },
  { id: 'U11', name: 'U11', isSingle: false, row: 4 },
  { id: 'U12', name: 'U12', isSingle: false, row: 4 },
  { id: 'U13', name: 'U13', isSingle: true, row: 5 },
  { id: 'U14', name: 'U14', isSingle: false, row: 5 },
  { id: 'U15', name: 'U15', isSingle: false, row: 5 },
  { id: 'U16', name: 'U16', isSingle: true, row: 6 },
  { id: 'U17', name: 'U17', isSingle: false, row: 6 },
  { id: 'U18', name: 'U18', isSingle: false, row: 6 },
];

export default function ScheduleNewTripPage() {
  const router = useRouter();
  const [routesList, setRoutesList] = useState([]);
  const [busesList, setBusesList] = useState([]);

  const [selectedRouteId, setSelectedRouteId] = useState("");
  const [selectedBusPlate, setSelectedBusPlate] = useState("");
  const [journeyDate, setJourneyDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    return d.toISOString().split('T')[0];
  });
  const [departureTime, setDepartureTime] = useState("08:30 PM");
  const [arrivalTime, setArrivalTime] = useState("06:00 AM");
  const [scheduleMode, setScheduleMode] = useState("single"); // "single" | "recurring"
  const [selectedDays, setSelectedDays] = useState([1, 3, 6]); // Mon, Wed, Sat
  const [recurringWeeks, setRecurringWeeks] = useState(4);
  const [isActive, setIsActive] = useState(true);

  // Seat Pricing Preset Configuration
  const [lowerDeckBaseFare, setLowerDeckBaseFare] = useState(750);
  const [upperDeckBaseFare, setUpperDeckBaseFare] = useState(650);
  const [singleWindowSurcharge, setSingleWindowSurcharge] = useState(50);
  
  // Custom Overrides Per Seat Map
  const [seatPricingConfig, setSeatPricingConfig] = useState({});
  const [seatStatuses, setSeatStatuses] = useState({
    'L4': 'ladies',
    'L5': 'ladies',
  });
  
  const [selectedSeatForEdit, setSelectedSeatForEdit] = useState(null);
  const [customPriceInput, setCustomPriceInput] = useState('');
  
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [feedbackMsg, setFeedbackMsg] = useState('');
  const [feedbackType, setFeedbackType] = useState('success');

  // Fetch real routes & buses from backend
  useEffect(() => {
    let active = true;
    Promise.all([
      adminFetch('/api/admin/routes').then(async (res) => {
        const data = await res.json();
        if (!res.ok || data?.success === false) throw new Error(data?.message || 'Failed to load routes.');
        return data;
      }),
      adminFetch('/api/admin/fleet').then(async (res) => {
        const data = await res.json();
        if (!res.ok || data?.success === false) throw new Error(data?.message || 'Failed to load fleet.');
        return data;
      }),
    ])
      .then(([routesJson, fleetJson]) => {
        if (!active) return;
        const rawRoutes = Array.isArray(routesJson?.data)
          ? routesJson.data
          : routesJson?.data?.routes || [];
        const mappedRoutes = rawRoutes.map(r => ({
          id: r.id,
          name: `${r.originCity} → ${r.destinationCity}`,
          via: r.waypoints && r.waypoints.length > 0 ? `Via ${r.waypoints.join(', ')}` : 'Direct Expressway',
          start: r.originCity,
          dest: r.destinationCity,
          distanceKm: r.distanceKm || 0,
        }));
        setRoutesList(mappedRoutes);
        if (mappedRoutes.length > 0) setSelectedRouteId(mappedRoutes[0].id);

        const rawBuses = Array.isArray(fleetJson?.data)
          ? fleetJson.data
          : fleetJson?.data?.buses || [];
        const mappedBuses = rawBuses.map(b => ({
          id: b.id,
          plate: b.plateNumber,
          type: b.type,
          seats: b.totalSeats || 36,
          style: b.plateNumber.includes('12') ? 'red' : 'silver',
          layout: b.totalSeats === 36 || b.type.toLowerCase().includes('sleeper') ? 'sleeper36' : 'seater49',
        }));
        setBusesList(mappedBuses);
        if (mappedBuses.length > 0) setSelectedBusPlate(mappedBuses[0].plate);
      })
      .catch((err) => {
        if (active) {
          setFeedbackType('error');
          setFeedbackMsg(err?.message || 'Failed to load routes or buses from backend.');
        }
      });

    return () => { active = false; };
  }, []);

  const currentRoute = routesList.find(r => r.id === selectedRouteId) || routesList[0] || null;
  const currentBus = busesList.find(b => b.plate === selectedBusPlate) || busesList[0] || null;

  // Helper to compute effective seat price
  const getSeatPrice = (seat) => {
    if (seatPricingConfig[seat.id]) {
      return Number(seatPricingConfig[seat.id]);
    }
    const isUpper = seat.id.startsWith('U');
    const base = isUpper ? Number(upperDeckBaseFare) : Number(lowerDeckBaseFare);
    const premium = seat.isSingle ? Number(singleWindowSurcharge) : 0;
    return base + premium;
  };

  // Re-calculate full preset map
  const applyPresetToAllSeats = () => {
    const newConfig = {
      _tier_upper: Number(upperDeckBaseFare),
      _tier_lower: Number(lowerDeckBaseFare),
      _tier_single_premium: Number(singleWindowSurcharge),
    };

    [...LOWER_DECK_SEATS, ...UPPER_DECK_SEATS].forEach(seat => {
      const isUpper = seat.id.startsWith('U');
      const base = isUpper ? Number(upperDeckBaseFare) : Number(lowerDeckBaseFare);
      const premium = seat.isSingle ? Number(singleWindowSurcharge) : 0;
      newConfig[seat.id] = base + premium;
    });

    setSeatPricingConfig(newConfig);
    setFeedbackType('success');
    setFeedbackMsg('Applied 36-seat deck pricing presets across Upper & Lower berths.');
    setTimeout(() => setFeedbackMsg(''), 4000);
  };

  // Update specific seat price
  const handleSaveIndividualSeatPrice = () => {
    if (!selectedSeatForEdit) return;
    const priceNum = parseInt(customPriceInput, 10);
    if (isNaN(priceNum) || priceNum < 100) {
      alert('Please enter a valid fare (minimum ₹100)');
      return;
    }

    setSeatPricingConfig(prev => ({
      ...prev,
      [selectedSeatForEdit.id]: priceNum,
    }));
    setSelectedSeatForEdit(null);
    setCustomPriceInput('');
  };

  // Toggle seat status between available, ladies, blocked
  const toggleSeatStatus = (seatId) => {
    setSeatStatuses(prev => {
      const cur = prev[seatId];
      if (!cur) return { ...prev, [seatId]: 'ladies' };
      if (cur === 'ladies') return { ...prev, [seatId]: 'blocked' };
      const copy = { ...prev };
      delete copy[seatId];
      return copy;
    });
  };

  // Compute live potential trip gross revenue
  const totalTripGrossRevenue = useMemo(() => {
    let total = 0;
    [...LOWER_DECK_SEATS, ...UPPER_DECK_SEATS].forEach(st => {
      if (seatStatuses[st.id] !== 'blocked') {
        total += getSeatPrice(st);
      }
    });
    return total;
  }, [seatPricingConfig, lowerDeckBaseFare, upperDeckBaseFare, singleWindowSurcharge, seatStatuses]);

  // Handle Trip Submission
  const handleCreateTrip = async (e) => {
    e?.preventDefault();
    if (!currentBus?.id || !currentRoute?.id) {
      setFeedbackType('error');
      setFeedbackMsg('Please ensure a valid route and bus are loaded from the backend before scheduling.');
      return;
    }
    if (scheduleMode === 'recurring' && selectedDays.length === 0) {
      setFeedbackType('error');
      setFeedbackMsg('Please select at least one day of the week for recurring trips.');
      return;
    }
    setIsSubmitting(true);
    setFeedbackMsg('');

    try {
      const depParsed = parseTimeTo24h(departureTime);
      const arrParsed = parseTimeTo24h(arrivalTime);
      const pad = (n) => String(n).padStart(2, '0');
      const depDateObj = new Date(`${journeyDate}T${pad(depParsed.hours)}:${pad(depParsed.minutes)}:00+05:30`);
      const arrDateObj = new Date(`${journeyDate}T${pad(arrParsed.hours)}:${pad(arrParsed.minutes)}:00+05:30`);
      if (arrDateObj <= depDateObj) {
        arrDateObj.setDate(arrDateObj.getDate() + 1);
      }

      const payload = {
        busId: currentBus.id,
        routeId: currentRoute.id,
        departureDatetime: depDateObj.toISOString(),
        arrivalDatetime: arrDateObj.toISOString(),
        baseFare: Number(lowerDeckBaseFare) || 750,
        seatPricingConfig: {
          ...seatPricingConfig,
          _tier_upper: Number(upperDeckBaseFare),
          _tier_lower: Number(lowerDeckBaseFare),
          _tier_single_premium: Number(singleWindowSurcharge),
        },
        seatStatuses: seatStatuses,
        ...(scheduleMode === 'recurring'
          ? {
              daysOfWeek: selectedDays,
              startDate: journeyDate,
              weeks: Number(recurringWeeks) || 4,
            }
          : {}),
      };

      const res = await adminFetch('/api/admin/trips', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const resData = await res.json().catch(() => ({}));
      if (!res.ok || resData?.success === false) {
        throw new Error(resData?.message || `Failed to schedule trip (${res.status}).`);
      }

      const createdCount = resData?.data?.createdCount;
      setFeedbackType('success');
      setFeedbackMsg(
        createdCount !== undefined
          ? `Scheduled ${createdCount} recurring trip(s) for ${currentRoute.name} (${currentBus.plate})!`
          : `Trip Scheduled Successfully for ${currentRoute.name} (${currentBus.plate})!`
      );
      
      setTimeout(() => {
        router.push('/trips');
      }, 1500);

    } catch (err) {
      console.error('Trip creation error:', err);
      setFeedbackType('error');
      setFeedbackMsg(err?.message || 'Failed to schedule trip. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const CARD_SECTION = {
    background: "#fff",
    borderRadius: 14,
    border: "1px solid #E2E8F0",
    boxShadow: "0 1px 4px rgba(0,0,0,0.04)",
    padding: "1.25rem 1.5rem",
    marginBottom: "1rem",
  };

  return (
    <AdminShell>
      {/* Breadcrumb */}
      <div style={{ display: "flex", alignItems: "center", gap: "0.375rem", marginBottom: "0.625rem", fontSize: "0.8125rem" }}>
        <Link href="/dashboard" style={{ color: "#64748B", textDecoration: "none" }}>Dashboard</Link>
        <span className="material-symbols-outlined" style={{ fontSize: 14, color: "#94A3B8" }}>chevron_right</span>
        <Link href="/trips" style={{ color: "#64748B", textDecoration: "none" }}>Trips</Link>
        <span className="material-symbols-outlined" style={{ fontSize: 14, color: "#94A3B8" }}>chevron_right</span>
        <span style={{ color: "#0F172A", fontWeight: 600 }}>Schedule New 36-Seat Sleeper Trip</span>
      </div>

      {/* Header */}
      <div style={{ marginBottom: "1.25rem", display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "0.75rem" }}>
        <div>
          <h1 style={{ fontFamily: "var(--font-inter, 'Inter', sans-serif)", fontSize: "1.875rem", fontWeight: 700, color: "#0F172A", lineHeight: 1.2, margin: 0 }}>
            Schedule New Trip &amp; 36-Seat Pricing
          </h1>
          <p style={{ fontSize: "0.875rem", color: "#64748B", marginTop: "0.25rem" }}>
            Create a scheduled journey, assign coach registration, and configure RedBus-style Upper/Lower deck berth price tiers.
          </p>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
          <button
            type="button"
            onClick={applyPresetToAllSeats}
            style={{
              padding: "0.5rem 1rem", borderRadius: 8, border: "1px solid #CBD5E1",
              backgroundColor: "#F8FAFC", color: "#334155", fontSize: "0.8125rem",
              fontWeight: 700, display: "flex", alignItems: "center", gap: "0.35rem", cursor: "pointer"
            }}
          >
            <span className="material-symbols-outlined" style={{ fontSize: 16, color: "#B91C1C" }}>auto_fix_high</span>
            Reset to Default Presets
          </button>
        </div>
      </div>

      {feedbackMsg && (
        <div style={{
          padding: "0.875rem 1.25rem", borderRadius: 10, marginBottom: "1.25rem",
          backgroundColor: feedbackType === 'success' ? '#ECFDF5' : '#FEF2F2',
          border: `1px solid ${feedbackType === 'success' ? '#A7F3D0' : '#FECACA'}`,
          color: feedbackType === 'success' ? '#065F46' : '#991B1B',
          fontSize: "0.875rem", fontWeight: 700, display: "flex", alignItems: "center", gap: "0.5rem"
        }}>
          <span className="material-symbols-outlined" style={{ fontSize: 20 }}>
            {feedbackType === 'success' ? 'check_circle' : 'error'}
          </span>
          <span>{feedbackMsg}</span>
        </div>
      )}

      {/* Two Column Layout */}
      <form onSubmit={handleCreateTrip} style={{ display: "grid", gridTemplateColumns: "1fr 380px", gap: "1.5rem", alignItems: "flex-start" }}>
        
        {/* ── LEFT COLUMN (FORM + SEAT PRICING MATRIX) ── */}
        <div>

          {/* 1. Route Selector */}
          <div style={CARD_SECTION}>
            <div style={{ display: "flex", alignItems: "flex-start", gap: "0.75rem", marginBottom: "0.75rem" }}>
              <div style={{ width: 36, height: 36, borderRadius: "50%", backgroundColor: "#FEF2F2", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                <span className="material-symbols-outlined" style={{ fontSize: 18, color: "#B91C1C" }}>location_on</span>
              </div>
              <div>
                <label style={{ display: "block", fontSize: "0.8125rem", fontWeight: 700, color: "#0F172A" }}>
                  Route Destination Circuit <span style={{ color: "#B91C1C" }}>*</span>
                </label>
                <div style={{ fontSize: "0.72rem", color: "#94A3B8" }}>Origin and destination corridor for this journey</div>
              </div>
            </div>

            <div style={{ position: "relative" }}>
              <select
                value={selectedRouteId}
                onChange={e => setSelectedRouteId(e.target.value)}
                style={{
                  width: "100%", padding: "0.75rem 2.25rem 0.75rem 2.5rem",
                  border: "1px solid #E2E8F0", borderRadius: 8, fontSize: "0.875rem",
                  color: "#0F172A", backgroundColor: "#fff", cursor: "pointer", outline: "none",
                  appearance: "none", fontWeight: 600
                }}
              >
                {routesList.map(r => (
                  <option key={r.id} value={r.id}>
                    {r.name} ({r.via}) — {r.distanceKm} km
                  </option>
                ))}
              </select>
              <span className="material-symbols-outlined" style={{ position: "absolute", left: 12, top: "50%", transform: "translateY(-50%)", fontSize: 18, color: "#2563EB", pointerEvents: "none" }}>
                location_on
              </span>
              <span className="material-symbols-outlined" style={{ position: "absolute", right: 12, top: "50%", transform: "translateY(-50%)", fontSize: 18, color: "#94A3B8", pointerEvents: "none" }}>
                expand_more
              </span>
            </div>
          </div>

          {/* 2. Bus Fleet Selector */}
          <div style={CARD_SECTION}>
            <div style={{ display: "flex", alignItems: "flex-start", gap: "0.75rem", marginBottom: "0.75rem" }}>
              <div style={{ width: 36, height: 36, borderRadius: "50%", backgroundColor: "#FEF2F2", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                <span className="material-symbols-outlined" style={{ fontSize: 18, color: "#B91C1C" }}>directions_bus</span>
              </div>
              <div>
                <label style={{ display: "block", fontSize: "0.8125rem", fontWeight: 700, color: "#0F172A" }}>
                  Assigned Luxury Coach &amp; Layout <span style={{ color: "#B91C1C" }}>*</span>
                </label>
                <div style={{ fontSize: "0.72rem", color: "#94A3B8" }}>Selected fleet unit plate and interior seat structure</div>
              </div>
            </div>

            <div style={{ position: "relative" }}>
              <select
                value={selectedBusPlate}
                onChange={e => setSelectedBusPlate(e.target.value)}
                style={{
                  width: "100%", padding: "0.75rem 2.25rem 0.75rem 3.5rem",
                  border: "1px solid #E2E8F0", borderRadius: 8, fontSize: "0.875rem",
                  color: "#0F172A", backgroundColor: "#fff", cursor: "pointer", outline: "none",
                  appearance: "none", fontWeight: 600
                }}
              >
                {busesList.map(b => (
                  <option key={b.plate} value={b.plate}>
                    {b.plate}  —  {b.type} ({b.seats} Seats / Berths)
                  </option>
                ))}
              </select>
              
              <div style={{
                position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)",
                width: 32, height: 26, borderRadius: 6,
                backgroundColor: "#FEF2F2", border: "1px solid #FCA5A5",
                display: "flex", alignItems: "center", justifyContent: "center",
                pointerEvents: "none"
              }}>
                <span className="material-symbols-outlined" style={{ fontSize: 16, color: "#B91C1C" }}>
                  directions_bus
                </span>
              </div>

              <span className="material-symbols-outlined" style={{ position: "absolute", right: 12, top: "50%", transform: "translateY(-50%)", fontSize: 18, color: "#94A3B8", pointerEvents: "none" }}>
                expand_more
              </span>
            </div>
          </div>

          {/* 3. Journey Timing & Date / Recurring Weekly Days */}
          <div style={{ ...CARD_SECTION, marginBottom: "1rem" }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "0.75rem", marginBottom: "0.9rem" }}>
              <div>
                <div style={{ fontSize: "0.875rem", fontWeight: 700, color: "#0F172A" }}>
                  Schedule Mode &amp; Journey Timing
                </div>
                <div style={{ fontSize: "0.72rem", color: "#64748B" }}>
                  Schedule a single date or automatically generate trips for specific days of the week (e.g. Mon, Wed, Sat)
                </div>
              </div>
              <div style={{ display: "inline-flex", backgroundColor: "#F1F5F9", borderRadius: 8, padding: 3, gap: 4 }}>
                <button
                  type="button"
                  onClick={() => setScheduleMode("single")}
                  style={{
                    padding: "0.35rem 0.75rem",
                    borderRadius: 6,
                    border: "none",
                    fontSize: "0.75rem",
                    fontWeight: 700,
                    cursor: "pointer",
                    backgroundColor: scheduleMode === "single" ? "#fff" : "transparent",
                    color: scheduleMode === "single" ? "#0F172A" : "#64748B",
                    boxShadow: scheduleMode === "single" ? "0 1px 2px rgba(0,0,0,0.08)" : "none",
                  }}
                >
                  Single Date
                </button>
                <button
                  type="button"
                  onClick={() => setScheduleMode("recurring")}
                  style={{
                    padding: "0.35rem 0.75rem",
                    borderRadius: 6,
                    border: "none",
                    fontSize: "0.75rem",
                    fontWeight: 700,
                    cursor: "pointer",
                    backgroundColor: scheduleMode === "recurring" ? "#B91C1C" : "transparent",
                    color: scheduleMode === "recurring" ? "#fff" : "#64748B",
                  }}
                >
                  Weekly Days (Mon/Wed/Sat)
                </button>
              </div>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: scheduleMode === "recurring" ? "1.1fr 0.9fr 1fr 1fr" : "1.2fr 1fr 1fr", gap: "0.875rem" }}>
              <div>
                <label style={{ display: "block", fontSize: "0.75rem", fontWeight: 700, color: "#0F172A", marginBottom: "0.35rem" }}>
                  {scheduleMode === "recurring" ? "Start Date" : "Journey Date"} <span style={{ color: "#B91C1C" }}>*</span>
                </label>
                <input
                  type="date"
                  required
                  value={journeyDate}
                  onChange={e => setJourneyDate(e.target.value)}
                  style={{
                    width: "100%", padding: "0.65rem 0.75rem",
                    border: "1px solid #E2E8F0", borderRadius: 8, fontSize: "0.8125rem",
                    color: "#0F172A", backgroundColor: "#fff", cursor: "pointer", outline: "none",
                    fontWeight: 600
                  }}
                />
              </div>

              {scheduleMode === "recurring" && (
                <div>
                  <label style={{ display: "block", fontSize: "0.75rem", fontWeight: 700, color: "#0F172A", marginBottom: "0.35rem" }}>
                    Repeat For (Weeks)
                  </label>
                  <select
                    value={recurringWeeks}
                    onChange={e => setRecurringWeeks(Number(e.target.value))}
                    style={{
                      width: "100%", padding: "0.65rem 0.75rem",
                      border: "1px solid #E2E8F0", borderRadius: 8, fontSize: "0.8125rem",
                      color: "#0F172A", backgroundColor: "#fff", cursor: "pointer", outline: "none",
                      fontWeight: 600
                    }}
                  >
                    {[1, 2, 3, 4, 6, 8, 12].map((w) => (
                      <option key={w} value={w}>{w} {w === 1 ? "Week" : "Weeks"}</option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label style={{ display: "block", fontSize: "0.75rem", fontWeight: 700, color: "#0F172A", marginBottom: "0.35rem" }}>
                  Departure <span style={{ color: "#B91C1C" }}>*</span>
                </label>
                <select
                  value={departureTime}
                  onChange={e => setDepartureTime(e.target.value)}
                  style={{
                    width: "100%", padding: "0.65rem 0.75rem",
                    border: "1px solid #E2E8F0", borderRadius: 8, fontSize: "0.8125rem",
                    color: "#0F172A", backgroundColor: "#fff", cursor: "pointer", outline: "none",
                    fontWeight: 600
                  }}
                >
                  {TIME_OPTIONS.map(t => <option key={t} value={t}>{t}</option>)}
                </select>
              </div>

              <div>
                <label style={{ display: "block", fontSize: "0.75rem", fontWeight: 700, color: "#0F172A", marginBottom: "0.35rem" }}>
                  Arrival <span style={{ color: "#B91C1C" }}>*</span>
                </label>
                <select
                  value={arrivalTime}
                  onChange={e => setArrivalTime(e.target.value)}
                  style={{
                    width: "100%", padding: "0.65rem 0.75rem",
                    border: "1px solid #E2E8F0", borderRadius: 8, fontSize: "0.8125rem",
                    color: "#0F172A", backgroundColor: "#fff", cursor: "pointer", outline: "none",
                    fontWeight: 600
                  }}
                >
                  {TIME_OPTIONS.map(t => <option key={t} value={t}>{t}</option>)}
                </select>
              </div>
            </div>

            {scheduleMode === "recurring" && (
              <div style={{ marginTop: "0.9rem", paddingTop: "0.9rem", borderTop: "1px dashed #E2E8F0" }}>
                <label style={{ display: "block", fontSize: "0.75rem", fontWeight: 700, color: "#0F172A", marginBottom: "0.45rem" }}>
                  Operating Days of the Week
                </label>
                <div style={{ display: "flex", flexWrap: "wrap", gap: "0.45rem" }}>
                  {WEEKDAYS.map((wd) => {
                    const activeDay = selectedDays.includes(wd.day);
                    return (
                      <button
                        key={wd.day}
                        type="button"
                        onClick={() =>
                          setSelectedDays((prev) =>
                            prev.includes(wd.day) ? prev.filter((d) => d !== wd.day) : [...prev, wd.day]
                          )
                        }
                        style={{
                          padding: "0.4rem 0.8rem",
                          borderRadius: 999,
                          border: activeDay ? "1.5px solid #B91C1C" : "1px solid #CBD5E1",
                          backgroundColor: activeDay ? "#FEF2F2" : "#fff",
                          color: activeDay ? "#B91C1C" : "#475569",
                          fontSize: "0.75rem",
                          fontWeight: 700,
                          cursor: "pointer",
                        }}
                      >
                        {wd.label}
                      </button>
                    );
                  })}
                </div>
                <div style={{ fontSize: "0.72rem", color: "#64748B", marginTop: "0.45rem" }}>
                  {selectedDays.length > 0
                    ? `Creates separate scheduled trips for every selected day (${WEEKDAYS.filter((w) => selectedDays.includes(w.day)).map((w) => w.label).join(", ")}) over ${recurringWeeks} week(s).`
                    : "Select at least one day to generate trips."}
                </div>
              </div>
            )}
          </div>

          {/* 4. 36-SEAT SLEEPER PRICING PRESET CONTROLS */}
          <div style={{ ...CARD_SECTION, borderColor: "#FED7AA", backgroundColor: "#FFFBF5" }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "1rem", flexWrap: "wrap", gap: "0.5rem" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                <span className="material-symbols-outlined" style={{ fontSize: 22, color: "#EA580C" }}>payments</span>
                <div>
                  <h3 style={{ margin: 0, fontSize: "0.9375rem", fontWeight: 700, color: "#9A3412" }}>
                    36-Seat Sleeper Deck Pricing Tier Presets
                  </h3>
                  <div style={{ fontSize: "0.72rem", color: "#C2410C" }}>
                    Configure standard base fares for Upper Deck (U1-U18) vs Lower Deck (L1-L18) + Single Window Berth Premium
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={applyPresetToAllSeats}
                style={{
                  padding: "0.45rem 0.85rem", borderRadius: 6, border: "none",
                  backgroundColor: "#EA580C", color: "#fff", fontSize: "0.75rem",
                  fontWeight: 700, display: "flex", alignItems: "center", gap: "0.25rem", cursor: "pointer",
                  boxShadow: "0 1px 3px rgba(234,88,12,0.3)"
                }}
              >
                <span className="material-symbols-outlined" style={{ fontSize: 15 }}>sync</span>
                Apply Preset Fares to All 36 Berths
              </button>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "1rem" }}>
              {/* Lower Deck Base */}
              <div style={{ backgroundColor: "#fff", padding: "0.75rem", borderRadius: 8, border: "1px solid #FED7AA" }}>
                <label style={{ display: "block", fontSize: "0.75rem", fontWeight: 700, color: "#7C2D12", marginBottom: "0.25rem" }}>
                  Lower Deck Fare (₹)
                </label>
                <div style={{ display: "flex", alignItems: "center", gap: "0.25rem" }}>
                  <span style={{ fontSize: "0.875rem", fontWeight: 700, color: "#9A3412" }}>₹</span>
                  <input
                    type="number"
                    min="100"
                    step="50"
                    value={lowerDeckBaseFare}
                    onChange={e => setLowerDeckBaseFare(e.target.value)}
                    style={{
                      width: "100%", padding: "0.4rem 0.5rem", border: "1px solid #CBD5E1",
                      borderRadius: 6, fontSize: "0.875rem", fontWeight: 700, color: "#0F172A", outline: "none"
                    }}
                  />
                </div>
                <span style={{ fontSize: "0.68rem", color: "#9A3412", marginTop: "0.25rem", display: "block" }}>Berths L1 - L18</span>
              </div>

              {/* Upper Deck Base */}
              <div style={{ backgroundColor: "#fff", padding: "0.75rem", borderRadius: 8, border: "1px solid #FED7AA" }}>
                <label style={{ display: "block", fontSize: "0.75rem", fontWeight: 700, color: "#7C2D12", marginBottom: "0.25rem" }}>
                  Upper Deck Fare (₹)
                </label>
                <div style={{ display: "flex", alignItems: "center", gap: "0.25rem" }}>
                  <span style={{ fontSize: "0.875rem", fontWeight: 700, color: "#9A3412" }}>₹</span>
                  <input
                    type="number"
                    min="100"
                    step="50"
                    value={upperDeckBaseFare}
                    onChange={e => setUpperDeckBaseFare(e.target.value)}
                    style={{
                      width: "100%", padding: "0.4rem 0.5rem", border: "1px solid #CBD5E1",
                      borderRadius: 6, fontSize: "0.875rem", fontWeight: 700, color: "#0F172A", outline: "none"
                    }}
                  />
                </div>
                <span style={{ fontSize: "0.68rem", color: "#9A3412", marginTop: "0.25rem", display: "block" }}>Berths U1 - U18</span>
              </div>

              {/* Single Window Premium */}
              <div style={{ backgroundColor: "#fff", padding: "0.75rem", borderRadius: 8, border: "1px solid #FED7AA" }}>
                <label style={{ display: "block", fontSize: "0.75rem", fontWeight: 700, color: "#7C2D12", marginBottom: "0.25rem" }}>
                  Single Berth Premium (₹)
                </label>
                <div style={{ display: "flex", alignItems: "center", gap: "0.25rem" }}>
                  <span style={{ fontSize: "0.875rem", fontWeight: 700, color: "#9A3412" }}>+₹</span>
                  <input
                    type="number"
                    min="0"
                    step="25"
                    value={singleWindowSurcharge}
                    onChange={e => setSingleWindowSurcharge(e.target.value)}
                    style={{
                      width: "100%", padding: "0.4rem 0.5rem", border: "1px solid #CBD5E1",
                      borderRadius: 6, fontSize: "0.875rem", fontWeight: 700, color: "#0F172A", outline: "none"
                    }}
                  />
                </div>
                <span style={{ fontSize: "0.68rem", color: "#9A3412", marginTop: "0.25rem", display: "block" }}>Single Window Side</span>
              </div>
            </div>
          </div>

          {/* 5. INTERACTIVE 36-SEAT VISUAL LAYOUT (LOWER & UPPER DECK) */}
          <div style={CARD_SECTION}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "0.75rem" }}>
              <div>
                <h3 style={{ margin: 0, fontSize: "0.9375rem", fontWeight: 700, color: "#0F172A" }}>
                  Interactive 36-Berth Sleeper Layout (1+2 Arrangement)
                </h3>
                <p style={{ margin: 0, fontSize: "0.72rem", color: "#64748B", marginTop: "0.2rem" }}>
                  Click any berth to edit individual price or toggle reserve status (Ladies / Blocked).
                </p>
              </div>

              <div style={{ display: "flex", alignItems: "center", gap: "0.75rem", fontSize: "0.72rem", fontWeight: 600 }}>
                <span style={{ display: "flex", alignItems: "center", gap: "0.25rem" }}>
                  <span style={{ width: 10, height: 10, borderRadius: 2, backgroundColor: "#16A34A" }} /> Available
                </span>
                <span style={{ display: "flex", alignItems: "center", gap: "0.25rem" }}>
                  <span style={{ width: 10, height: 10, borderRadius: 2, backgroundColor: "#EC4899" }} /> Ladies Reserved
                </span>
                <span style={{ display: "flex", alignItems: "center", gap: "0.25rem" }}>
                  <span style={{ width: 10, height: 10, borderRadius: 2, backgroundColor: "#64748B" }} /> Blocked
                </span>
              </div>
            </div>

            {/* Layout Columns */}
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "1.25rem" }}>
              
              {/* LOWER DECK (18 SEATS) */}
              <div style={{ backgroundColor: "#F8FAFC", borderRadius: 10, padding: "1rem", border: "1px solid #E2E8F0" }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "0.75rem", borderBottom: "1px solid #E2E8F0", paddingBottom: "0.5rem" }}>
                  <span style={{ fontSize: "0.8125rem", fontWeight: 700, color: "#0F172A" }}>🔻 Lower Deck (18 Berths)</span>
                  <span style={{ fontSize: "0.7rem", color: "#64748B" }}>Base: ₹{lowerDeckBaseFare}</span>
                </div>

                <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
                  {[1, 2, 3, 4, 5, 6].map(rowNum => {
                    const rowSeats = LOWER_DECK_SEATS.filter(s => s.row === rowNum);
                    const singleSeat = rowSeats.find(s => s.isSingle);
                    const pairSeats = rowSeats.filter(s => !s.isSingle);

                    return (
                      <div key={rowNum} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.5rem" }}>
                        {/* Single berth (Window side) */}
                        {singleSeat && (
                          <div
                            onClick={() => {
                              setSelectedSeatForEdit(singleSeat);
                              setCustomPriceInput(getSeatPrice(singleSeat));
                            }}
                            style={{
                              width: "30%", height: 38, borderRadius: 6, cursor: "pointer",
                              border: `1.5px solid ${seatStatuses[singleSeat.id] === 'ladies' ? '#EC4899' : seatStatuses[singleSeat.id] === 'blocked' ? '#64748B' : '#16A34A'}`,
                              backgroundColor: seatStatuses[singleSeat.id] === 'ladies' ? '#FDF2F8' : seatStatuses[singleSeat.id] === 'blocked' ? '#F1F5F9' : '#F0FDF4',
                              display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
                              transition: "all 150ms"
                            }}
                            title={`Click to edit ${singleSeat.name}`}
                          >
                            <span style={{ fontSize: "0.7rem", fontWeight: 800, color: "#0F172A" }}>{singleSeat.name}</span>
                            <span style={{ fontSize: "0.62rem", fontWeight: 700, color: "#16A34A" }}>₹{getSeatPrice(singleSeat)}</span>
                          </div>
                        )}

                        {/* Gangway aisle */}
                        <div style={{ fontSize: "0.62rem", color: "#CBD5E1", fontWeight: 600 }}>||</div>

                        {/* Double Sharing berths */}
                        <div style={{ display: "flex", gap: "0.35rem", width: "62%" }}>
                          {pairSeats.map(st => (
                            <div
                              key={st.id}
                              onClick={() => {
                                setSelectedSeatForEdit(st);
                                setCustomPriceInput(getSeatPrice(st));
                              }}
                              style={{
                                flex: 1, height: 38, borderRadius: 6, cursor: "pointer",
                                border: `1.5px solid ${seatStatuses[st.id] === 'ladies' ? '#EC4899' : seatStatuses[st.id] === 'blocked' ? '#64748B' : '#16A34A'}`,
                                backgroundColor: seatStatuses[st.id] === 'ladies' ? '#FDF2F8' : seatStatuses[st.id] === 'blocked' ? '#F1F5F9' : '#F0FDF4',
                                display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
                                transition: "all 150ms"
                              }}
                              title={`Click to edit ${st.name}`}
                            >
                              <span style={{ fontSize: "0.7rem", fontWeight: 800, color: "#0F172A" }}>{st.name}</span>
                              <span style={{ fontSize: "0.62rem", fontWeight: 700, color: "#16A34A" }}>₹{getSeatPrice(st)}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* UPPER DECK (18 SEATS) */}
              <div style={{ backgroundColor: "#F8FAFC", borderRadius: 10, padding: "1rem", border: "1px solid #E2E8F0" }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "0.75rem", borderBottom: "1px solid #E2E8F0", paddingBottom: "0.5rem" }}>
                  <span style={{ fontSize: "0.8125rem", fontWeight: 700, color: "#0F172A" }}>🔺 Upper Deck (18 Berths)</span>
                  <span style={{ fontSize: "0.7rem", color: "#64748B" }}>Base: ₹{upperDeckBaseFare}</span>
                </div>

                <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
                  {[1, 2, 3, 4, 5, 6].map(rowNum => {
                    const rowSeats = UPPER_DECK_SEATS.filter(s => s.row === rowNum);
                    const singleSeat = rowSeats.find(s => s.isSingle);
                    const pairSeats = rowSeats.filter(s => !s.isSingle);

                    return (
                      <div key={rowNum} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.5rem" }}>
                        {/* Single berth */}
                        {singleSeat && (
                          <div
                            onClick={() => {
                              setSelectedSeatForEdit(singleSeat);
                              setCustomPriceInput(getSeatPrice(singleSeat));
                            }}
                            style={{
                              width: "30%", height: 38, borderRadius: 6, cursor: "pointer",
                              border: `1.5px solid ${seatStatuses[singleSeat.id] === 'ladies' ? '#EC4899' : seatStatuses[singleSeat.id] === 'blocked' ? '#64748B' : '#16A34A'}`,
                              backgroundColor: seatStatuses[singleSeat.id] === 'ladies' ? '#FDF2F8' : seatStatuses[singleSeat.id] === 'blocked' ? '#F1F5F9' : '#F0FDF4',
                              display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
                              transition: "all 150ms"
                            }}
                            title={`Click to edit ${singleSeat.name}`}
                          >
                            <span style={{ fontSize: "0.7rem", fontWeight: 800, color: "#0F172A" }}>{singleSeat.name}</span>
                            <span style={{ fontSize: "0.62rem", fontWeight: 700, color: "#16A34A" }}>₹{getSeatPrice(singleSeat)}</span>
                          </div>
                        )}

                        {/* Gangway aisle */}
                        <div style={{ fontSize: "0.62rem", color: "#CBD5E1", fontWeight: 600 }}>||</div>

                        {/* Double Sharing berths */}
                        <div style={{ display: "flex", gap: "0.35rem", width: "62%" }}>
                          {pairSeats.map(st => (
                            <div
                              key={st.id}
                              onClick={() => {
                                setSelectedSeatForEdit(st);
                                setCustomPriceInput(getSeatPrice(st));
                              }}
                              style={{
                                flex: 1, height: 38, borderRadius: 6, cursor: "pointer",
                                border: `1.5px solid ${seatStatuses[st.id] === 'ladies' ? '#EC4899' : seatStatuses[st.id] === 'blocked' ? '#64748B' : '#16A34A'}`,
                                backgroundColor: seatStatuses[st.id] === 'ladies' ? '#FDF2F8' : seatStatuses[st.id] === 'blocked' ? '#F1F5F9' : '#F0FDF4',
                                display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
                                transition: "all 150ms"
                              }}
                              title={`Click to edit ${st.name}`}
                            >
                              <span style={{ fontSize: "0.7rem", fontWeight: 800, color: "#0F172A" }}>{st.name}</span>
                              <span style={{ fontSize: "0.62rem", fontWeight: 700, color: "#16A34A" }}>₹{getSeatPrice(st)}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

            </div>

            {/* QUICK SEAT EDIT DRAWER */}
            {selectedSeatForEdit && (
              <div style={{
                marginTop: "1rem", padding: "0.875rem 1.25rem", backgroundColor: "#EFF6FF",
                borderRadius: 8, border: "1px solid #BFDBFE", display: "flex", alignItems: "center",
                justifyContent: "space-between", flexWrap: "wrap", gap: "0.75rem"
              }}>
                <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                  <span style={{ fontSize: "0.875rem", fontWeight: 800, color: "#1E40AF" }}>
                    Berth {selectedSeatForEdit.name}:
                  </span>
                  <div style={{ display: "flex", alignItems: "center", gap: "0.25rem" }}>
                    <span>₹</span>
                    <input
                      type="number"
                      value={customPriceInput}
                      onChange={e => setCustomPriceInput(e.target.value)}
                      style={{
                        width: 90, padding: "0.35rem 0.5rem", borderRadius: 6, border: "1px solid #93C5FD",
                        fontWeight: 700, fontSize: "0.875rem", color: "#0F172A"
                      }}
                      autoFocus
                    />
                  </div>
                  <button
                    type="button"
                    onClick={handleSaveIndividualSeatPrice}
                    style={{
                      padding: "0.35rem 0.75rem", backgroundColor: "#2563EB", color: "#fff",
                      border: "none", borderRadius: 6, fontSize: "0.75rem", fontWeight: 700, cursor: "pointer"
                    }}
                  >
                    Save Fare
                  </button>
                </div>

                <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                  <button
                    type="button"
                    onClick={() => toggleSeatStatus(selectedSeatForEdit.id)}
                    style={{
                      padding: "0.35rem 0.75rem", backgroundColor: "#fff", color: "#1E3A8A",
                      border: "1px solid #93C5FD", borderRadius: 6, fontSize: "0.75rem", fontWeight: 600, cursor: "pointer"
                    }}
                  >
                    Status: <strong>{seatStatuses[selectedSeatForEdit.id] || 'Available'}</strong> (Click to change)
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedSeatForEdit(null)}
                    style={{
                      padding: "0.35rem 0.5rem", backgroundColor: "transparent", color: "#64748B",
                      border: "none", fontSize: "0.75rem", fontWeight: 600, cursor: "pointer"
                    }}
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            )}
          </div>

        </div>

        {/* ── RIGHT COLUMN (LIVE REVENUE & PREVIEW) ── */}
        <div>

          {/* Gross Revenue & Pricing Metrics Card */}
          <div style={{ ...CARD_SECTION, padding: 0 }}>
            <div style={{ padding: "0.875rem 1.25rem", borderBottom: "1px solid #F1F5F9", backgroundColor: "#0F172A", color: "#fff", borderTopLeftRadius: 13, borderTopRightRadius: 13 }}>
              <div style={{ fontSize: "0.6875rem", color: "#94A3B8", textTransform: "uppercase", fontWeight: 700, letterSpacing: "0.05em" }}>
                Trip Commercials
              </div>
              <div style={{ fontSize: "1.5rem", fontWeight: 800, color: "#FBBF24", marginTop: "0.25rem" }}>
                ₹{totalTripGrossRevenue.toLocaleString('en-IN')}
              </div>
              <div style={{ fontSize: "0.72rem", color: "#94A3B8" }}>
                Estimated Max Gross Revenue (36 Berths)
              </div>
            </div>

            <div style={{ padding: "1.25rem", display: "flex", flexDirection: "column", gap: "0.75rem" }}>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.8125rem" }}>
                <span style={{ color: "#64748B" }}>Total Berths:</span>
                <strong style={{ color: "#0F172A" }}>36 Sleeper Berths</strong>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.8125rem" }}>
                <span style={{ color: "#64748B" }}>Lower Deck Avg:</span>
                <strong style={{ color: "#0F172A" }}>₹{lowerDeckBaseFare}</strong>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.8125rem" }}>
                <span style={{ color: "#64748B" }}>Upper Deck Avg:</span>
                <strong style={{ color: "#0F172A" }}>₹{upperDeckBaseFare}</strong>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.8125rem", paddingTop: "0.5rem", borderTop: "1px solid #F1F5F9" }}>
                <span style={{ color: "#64748B" }}>Assigned Coach:</span>
                <span style={{ color: "#B91C1C", fontWeight: 700, fontFamily: "monospace" }}>{currentBus?.plate || "—"}</span>
              </div>
            </div>
          </div>

          {/* Trip Route Summary Preview */}
          <div style={{ ...CARD_SECTION, padding: 0 }}>
            <div style={{ padding: "0.875rem 1.25rem", borderBottom: "1px solid #F8FAFC", display: "flex", alignItems: "center", gap: "0.5rem" }}>
              <div style={{ width: 28, height: 28, borderRadius: "50%", backgroundColor: "#FEF2F2", display: "flex", alignItems: "center", justifyContent: "center" }}>
                <span className="material-symbols-outlined" style={{ fontSize: 16, color: "#B91C1C" }}>visibility</span>
              </div>
              <div>
                <h3 style={{ margin: 0, fontSize: "0.875rem", fontWeight: 700, color: "#0F172A" }}>Trip Summary</h3>
                <div style={{ fontSize: "0.6875rem", color: "#94A3B8" }}>Preview of trip schedule</div>
              </div>
            </div>

            <div style={{ padding: "1.25rem" }}>
              {/* Route Path visual box */}
              <div style={{
                padding: "0.875rem", backgroundColor: "#FFF5F5", borderRadius: 8,
                border: "1px solid #FEE2E2", marginBottom: "1rem",
                display: "flex", alignItems: "center", justifyContent: "space-between"
              }}>
                <div>
                  <div style={{ fontSize: "0.9375rem", fontWeight: 800, color: "#0F172A" }}>{currentRoute?.start || "—"}</div>
                  <div style={{ fontSize: "0.6875rem", color: "#64748B" }}>{departureTime}</div>
                </div>

                <div style={{ display: "flex", alignItems: "center", gap: "0.25rem", color: "#B91C1C" }}>
                  <span style={{ width: 18, borderTop: "2px dashed #FCA5A5" }} />
                  <span className="material-symbols-outlined" style={{ fontSize: 16 }}>arrow_forward</span>
                  <span style={{ width: 18, borderTop: "2px dashed #FCA5A5" }} />
                </div>

                <div style={{ textAlign: "right" }}>
                  <div style={{ fontSize: "0.9375rem", fontWeight: 800, color: "#0F172A" }}>{currentRoute?.dest || "—"}</div>
                  <div style={{ fontSize: "0.6875rem", color: "#64748B" }}>{arrivalTime}</div>
                </div>
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: "0.65rem", fontSize: "0.8125rem" }}>
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span style={{ color: "#64748B" }}>Journey Date:</span>
                  <strong style={{ color: "#0F172A" }}>{journeyDate}</strong>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span style={{ color: "#64748B" }}>Estimated Distance:</span>
                  <strong style={{ color: "#0F172A" }}>{currentRoute?.distanceKm ?? "—"} km</strong>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span style={{ color: "#64748B" }}>Status:</span>
                  <strong style={{ color: isActive ? "#16A34A" : "#64748B" }}>{isActive ? "Active (Visible)" : "Draft"}</strong>
                </div>
              </div>
            </div>
          </div>

          {/* Submission Action Buttons */}
          <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
            <button
              type="submit"
              disabled={isSubmitting}
              style={{
                width: "100%", padding: "0.875rem 1.5rem", border: "none",
                borderRadius: 10, backgroundColor: "#B91C1C", color: "#fff",
                fontSize: "0.875rem", fontWeight: 700, cursor: "pointer",
                boxShadow: "0 2px 8px rgba(185,28,28,0.35)", display: "flex",
                alignItems: "center", justifyContent: "center", gap: "0.5rem",
                opacity: isSubmitting ? 0.7 : 1
              }}
            >
              <span className="material-symbols-outlined" style={{ fontSize: 18 }}>
                {isSubmitting ? "progress_activity" : "calendar_add_on"}
              </span>
              <span>{isSubmitting ? "CREATING TRIP..." : "SCHEDULE TRIP & PUBLISH"}</span>
            </button>

            <Link
              href="/trips"
              style={{
                width: "100%", padding: "0.65rem 1rem", border: "1px solid #CBD5E1",
                borderRadius: 10, backgroundColor: "#fff", color: "#475569",
                fontSize: "0.8125rem", fontWeight: 600, textDecoration: "none",
                display: "flex", alignItems: "center", justifyContent: "center", gap: "0.35rem"
              }}
            >
              Cancel &amp; Return to Trips
            </Link>
          </div>

        </div>

      </form>
    </AdminShell>
  );
}
