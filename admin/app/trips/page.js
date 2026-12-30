"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import AdminShell from "@/components/layout/AdminShell";
import TripEditModal from "@/components/modals/TripEditModal";
import TripSeatsModal from "@/components/modals/TripSeatsModal";
import { adminFetch } from "@/lib/api";

// -- Live API Data Only -------------------------------------------------------

const STATUS_MAP = {
  "Ongoing":      { bg: "#F0FDF4", color: "#166534", dot: "#22C55E" },
  "Filling Fast": { bg: "#FFFBEB", color: "#92400E", dot: "#F59E0B" },
  "Scheduled":    { bg: "#EFF6FF", color: "#1D4ED8", dot: "#3B82F6" },
  "Completed":    { bg: "#F1F5F9", color: "#475569", dot: "#64748B" },
  "Cancelled":    { bg: "#FEF2F2", color: "#991B1B", dot: "#EF4444" },
};

// -- Sub-components ------------------------------------------------------------

function SeatBar({ avail, total, disabled }) {
  const pct = total > 0 ? (avail / total) * 100 : 0;
  const barColor = disabled ? "#E2E8F0" : pct > 40 ? "#22C55E" : pct > 15 ? "#F59E0B" : "#EF4444";
  return (
    <div style={{ minWidth: 110 }}>
      <div style={{ width: "100%", height: 6, backgroundColor: "#F1F5F9", borderRadius: 3, overflow: "hidden", marginBottom: "0.3rem" }}>
        <div style={{ width: `${pct}%`, height: "100%", backgroundColor: barColor, borderRadius: 3, transition: "width 300ms" }} />
      </div>
      <div style={{ fontSize: "0.75rem", color: disabled ? "#CBD5E1" : "#64748B", fontWeight: 500 }}>
        {avail} / {total}
      </div>
    </div>
  );
}

function StatusBadge({ status }) {
  const s = STATUS_MAP[status] || { bg: "#F1F5F9", color: "#475569", dot: "#94A3B8" };
  return (
    <span style={{
      display: "inline-flex", alignItems: "center", gap: "0.35rem",
      padding: "0.25rem 0.625rem", borderRadius: 5, whiteSpace: "nowrap",
      backgroundColor: s.bg, color: s.color, fontSize: "0.75rem", fontWeight: 600,
    }}>
      <span style={{ width: 7, height: 7, borderRadius: "50%", backgroundColor: s.dot, display: "inline-block", flexShrink: 0 }} />
      {status}
    </span>
  );
}

function BusThumbnail({ style: busStyle }) {
  const isRed = busStyle === "red";
  return (
    <div style={{
      width: 44, height: 30, borderRadius: 5, flexShrink: 0,
      backgroundColor: isRed ? "#FEF2F2" : "#F8FAFC",
      border: `1px solid ${isRed ? "#FEE2E2" : "#E2E8F0"}`,
      display: "flex", alignItems: "center", justifyContent: "center",
    }}>
      <span className="material-symbols-outlined" style={{ fontSize: 18, color: isRed ? "#B91C1C" : "#94A3B8" }}>directions_bus</span>
    </div>
  );
}

function ActionBtn({ icon, label, variant, disabled, href, onClick }) {
  const styles = {
    default: { color: "#475569", border: "1px solid #E2E8F0", bg: "#fff" },
    primary: { color: "#1D4ED8", border: "1px solid #DBEAFE", bg: "#EFF6FF" },
    danger:  { color: "#B91C1C", border: "1px solid #FEE2E2", bg: "#FFF5F5" },
  };
  const s = disabled ? { color: "#CBD5E1", border: "1px solid #F1F5F9", bg: "#FAFAFA" } : (styles[variant] || styles.default);
  const shared = {
    display: "inline-flex", alignItems: "center", gap: "0.2rem",
    padding: "0.28rem 0.5rem", borderRadius: 6,
    border: s.border, backgroundColor: s.bg, color: s.color,
    fontSize: "0.72rem", fontWeight: 500,
    cursor: disabled ? "not-allowed" : "pointer",
    textDecoration: "none", opacity: disabled ? 0.5 : 1,
    whiteSpace: "nowrap",
  };
  if (href && !disabled) {
    return <Link href={href} prefetch={false} style={shared}><span className="material-symbols-outlined" style={{ fontSize: 13 }}>{icon}</span>{label}</Link>;
  }
  return <button disabled={disabled} onClick={onClick} style={shared}><span className="material-symbols-outlined" style={{ fontSize: 13 }}>{icon}</span>{label}</button>;
}

const TH = {
  padding: "0.5rem 0.875rem",
  textAlign: "left", fontSize: "0.68rem", fontWeight: 600,
  letterSpacing: "0.06em", color: "#94A3B8",
  textTransform: "uppercase", backgroundColor: "#F8FAFC",
  borderBottom: "1px solid #E2E8F0", whiteSpace: "nowrap",
  position: "sticky",
  top: 0,
  zIndex: 10,
};

// -- Page ----------------------------------------------------------------------

export default function TripsPage() {
  const [editingTripId, setEditingTripId] = useState(null);
  const [seatsTripId, setSeatsTripId] = useState(null);
  const [trips, setTrips] = useState([]);
  const [loadingTrips, setLoadingTrips] = useState(true);
  const [viewMode, setViewMode] = useState("table"); // 'table' | 'operations' | 'completed'
  const [opTimeframe, setOpTimeframe] = useState("day"); // 'day' | 'week'
  const [manifestTrip, setManifestTrip] = useState(null);
  const [manifestRows, setManifestRows] = useState([]);
  const [manifestDriver, setManifestDriver] = useState({ name: "Assigned on departure", phone: "" });
  const [manifestLoading, setManifestLoading] = useState(false);
  const [openMenuTripId, setOpenMenuTripId] = useState(null);

  const [dateFrom,     setDateFrom]     = useState("");
  const [dateTo,       setDateTo]       = useState("");
  const [routeFilter,  setRouteFilter]  = useState("All Routes");
  const [busFilter,    setBusFilter]    = useState("All Buses");
  const [statusFilter, setStatusFilter] = useState("All Status");
  const [currentPage,  setCurrentPage]  = useState(1);
  const [pageSize,     setPageSize]     = useState(20);
  const [paginationMeta, setPaginationMeta] = useState({ total: 0, totalPages: 1 });
  const [summaryCounts, setSummaryCounts] = useState({ total: 0, upcoming: 0, completed: 0 });
  const [routeOptions, setRouteOptions] = useState([]);
  const [busOptions, setBusOptions] = useState([]);
  const [refreshTick, setRefreshTick] = useState(0);

  const now = new Date();
  const startOfTodayMs = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0).getTime();
  const formatLocalYmd = (d) => {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  };
  const todayYmd = formatLocalYmd(now);
  const weekEndDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 6, 23, 59, 59, 999);
  const weekEndYmd = formatLocalYmd(weekEndDate);
  const todayLabel = now.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
  const weekRangeLabel = `${now.toLocaleDateString("en-GB", { day: "2-digit", month: "short" })} – ${weekEndDate.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })}`;

  useEffect(() => {
    const closeMenu = () => setOpenMenuTripId(null);
    window.addEventListener("click", closeMenu);
    return () => window.removeEventListener("click", closeMenu);
  }, []);

  useEffect(() => {
    setLoadingTrips(true);
    const params = new URLSearchParams();
    if (viewMode === "operations") {
      params.set("page", "1");
      params.set("limit", "200");
      params.set("dateFrom", todayYmd);
      params.set("dateTo", opTimeframe === "day" ? todayYmd : weekEndYmd);
    } else {
      params.set("scope", viewMode === "completed" ? "completed" : "active");
      params.set("page", String(currentPage));
      params.set("limit", String(pageSize));
      if (statusFilter !== "All Status") params.set("status", statusFilter);
      if (routeFilter !== "All Routes") params.set("route", routeFilter);
      if (busFilter !== "All Buses") params.set("bus", busFilter);
      if (dateFrom) params.set("dateFrom", dateFrom);
      if (dateTo) params.set("dateTo", dateTo);
    }

    adminFetch(`/api/admin/trips?${params.toString()}`)
      .then(res => res.json())
      .then(data => {
        const payload = data?.data || data || {};
        const list = Array.isArray(data) ? data : payload.trips;
        if (Array.isArray(list)) {
          const mapped = list.map((t, i) => {
            const rawDep = t.departureDatetime || t.departureTime || null;
            const depDate = rawDep ? new Date(rawDep) : null;
            const validDep = depDate && !Number.isNaN(depDate.getTime()) ? depDate : null;
            const isPast = validDep ? validDep.getTime() < startOfTodayMs : false;
            const normalizedStatus =
              t.status === "CANCELLED" || t.status === "Cancelled"
                ? "Cancelled"
                : t.status === "COMPLETED" || t.status === "Completed" || (isPast && t.status !== "Cancelled")
                ? "Completed"
                : t.status === "Filling Fast"
                ? "Filling Fast"
                : "Scheduled";
            return {
              id: t.id.length > 8 ? t.id.slice(0, 8).toUpperCase() : t.id,
              realId: t.id,
              routeId: t.routeId || t.route?.id || "",
              from: t.route?.originCity || "Origin",
              to: t.route?.destinationCity || "Destination",
              via: t.route?.distanceKm ? `${t.route.distanceKm} km Express` : "Express Route",
              plate: t.bus?.plateNumber || "MH 31 AB 1234",
              busType: t.bus?.type || "Luxury AC Sleeper",
              rawDate: rawDep,
              departureMs: validDep ? validDep.getTime() : 0,
              date: validDep ? validDep.toLocaleDateString("en-GB", { day: '2-digit', month: 'short', year: 'numeric' }) : "Upcoming",
              day: validDep ? validDep.toLocaleDateString("en-US", { weekday: 'short' }) : "Mon",
              time: validDep ? validDep.toLocaleTimeString("en-US", { hour: '2-digit', minute: '2-digit', hour12: true }) : "08:00 AM",
              avail: typeof t.seatsLeft === 'number' ? t.seatsLeft : (t.bus?.totalSeats || 40),
              total: t.bus?.totalSeats || 40,
              status: normalizedStatus,
              busStyle: i % 2 === 0 ? "silver" : "red"
            };
          });
          setTrips(mapped);
        }
        if (payload.pagination) {
          setPaginationMeta({
            total: Number(payload.pagination.total || 0),
            totalPages: Math.max(1, Number(payload.pagination.totalPages || 1)),
          });
        }
        if (payload.summary) {
          setSummaryCounts(payload.summary);
        }
        if (payload.filterOptions) {
          setRouteOptions(payload.filterOptions.routes || []);
          setBusOptions(payload.filterOptions.buses || []);
        }
      })
      .catch(() => {})
      .finally(() => setLoadingTrips(false));
  }, [viewMode, opTimeframe, currentPage, pageSize, statusFilter, routeFilter, busFilter, dateFrom, dateTo, refreshTick, todayYmd, weekEndYmd]);

  const openManifest = async (trip) => {
    setOpenMenuTripId(null);
    setManifestTrip(trip);
    setManifestRows([]);
    setManifestDriver({ name: "Assigned on departure", phone: "" });
    setManifestLoading(true);
    try {
      const res = await adminFetch(`/api/admin/trips/${encodeURIComponent(trip.realId || trip.id)}`);
      const json = await res.json();
      const detail = json?.data || json;
      if (detail?.bus) {
        setManifestDriver({
          name: detail.bus.driverName || "Assigned on departure",
          phone: detail.bus.driverPhone || "",
        });
      }
      const bookings = Array.isArray(detail?.bookings) ? detail.bookings : [];
      const rows = [];
      for (const b of bookings) {
        if (String(b.status || "").toLowerCase() === "cancelled") continue;
        const seats = Array.isArray(b.seatNumbers) ? b.seatNumbers : [];
        const pDetails = Array.isArray(b.passengerDetails) ? b.passengerDetails : [];
        const count = Math.max(seats.length, pDetails.length);
        for (let idx = 0; idx < count; idx++) {
          const p = pDetails[idx] || {};
          const seatLabel = p.seat || seats[idx] || `S${idx + 1}`;
          const g = p.gender ? String(p.gender).charAt(0).toUpperCase() : "—";
          const age = p.age ? `${p.age}` : "—";
          rows.push({
            key: `${b.id}-${seatLabel}-${idx}`,
            seat: seatLabel,
            name: p.name || b.user?.name || "Passenger",
            genderAge: `${g} / ${age}`,
            stop: `${trip.from} Main Terminal`,
            phone: b.user?.phone || b.user?.email || "—",
          });
        }
      }
      setManifestRows(rows);
    } catch {
      setManifestRows([]);
    } finally {
      setManifestLoading(false);
    }
  };

  const handleCancelTrip = async (trip) => {
    setOpenMenuTripId(null);
    if (!window.confirm(`Cancel trip ${trip.id} (${trip.from} → ${trip.to})?`)) return;
    try {
      const res = await adminFetch(`/api/admin/trips/${encodeURIComponent(trip.realId || trip.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "Cancelled" }),
      });
      if (res.ok) {
        setRefreshTick((t) => t + 1);
      } else {
        const data = await res.json().catch(() => null);
        window.alert(data?.message || data?.error || "Failed to cancel trip.");
      }
    } catch {
      window.alert("Network error while cancelling trip.");
    }
  };

  const handleDeleteTrip = async (trip) => {
    setOpenMenuTripId(null);
    if (!window.confirm(`Permanently delete trip ${trip.id} (${trip.from} → ${trip.to})? This cannot be undone.`)) return;
    try {
      const res = await adminFetch(`/api/admin/trips/${encodeURIComponent(trip.realId || trip.id)}`, {
        method: "DELETE",
      });
      if (res.ok) {
        setRefreshTick((t) => t + 1);
      } else {
        const data = await res.json().catch(() => null);
        window.alert(data?.message || data?.error || "Failed to delete trip.");
      }
    } catch {
      window.alert("Network error while deleting trip.");
    }
  };

  const clearFilters = () => {
    setDateFrom("");
    setDateTo("");
    setRouteFilter("All Routes");
    setBusFilter("All Buses");
    setStatusFilter("All Status");
    setCurrentPage(1);
  };

  const handleStatusFilterChange = (val) => {
    setStatusFilter(val);
    setCurrentPage(1);
  };

  const handleRouteFilterChange = (val) => {
    setRouteFilter(val);
    setCurrentPage(1);
  };

  const handleBusFilterChange = (val) => {
    setBusFilter(val);
    setCurrentPage(1);
  };

  const filtered = trips;
  const opTrips = trips;
  const activeOpTripsCount = opTrips.filter(t => t.status !== "Cancelled").length;

  const totalPages = paginationMeta.totalPages;
  const safeCurrentPage = Math.min(currentPage, totalPages);
  const startIndex = (safeCurrentPage - 1) * pageSize;
  const endIndex = Math.min(startIndex + trips.length, paginationMeta.total);
  const paginatedTrips = trips;

  const getPageNumbers = () => {
    if (totalPages <= 5) return Array.from({ length: totalPages }, (_, i) => i + 1);
    if (safeCurrentPage <= 3) return [1, 2, 3, 4, "...", totalPages];
    if (safeCurrentPage >= totalPages - 2) return [1, "...", totalPages - 3, totalPages - 2, totalPages - 1, totalPages];
    return [1, "...", safeCurrentPage - 1, safeCurrentPage, safeCurrentPage + 1, "...", totalPages];
  };
  const pageNumbers = getPageNumbers();

  const tripStats = [
    { label: "Total Trips",     value: String(summaryCounts.total), icon: "directions_bus", bg: "#EFF6FF", color: "#2563EB" },
    { label: "Upcoming Trips",  value: String(summaryCounts.upcoming),  icon: "play_circle",    bg: "#ECFDF5", color: "#059669" },
    { label: "Completed Trips", value: String(summaryCounts.completed),  icon: "history",        bg: "#FEF2F2", color: "#B91C1C" },
  ];

  return (
    <AdminShell noScroll={viewMode === "table"}>
      <div className="trips-page-root" style={{ display: "flex", flexDirection: "column", height: "100%", minHeight: 0, overflow: viewMode === "operations" ? "auto" : "hidden" }}>
        {/* Breadcrumb */}
        <div style={{ flexShrink: 0, display: "flex", alignItems: "center", gap: "0.375rem", marginBottom: "0.5rem", fontSize: "0.8125rem" }}>
          <Link href="/dashboard" style={{ color: "#64748B", textDecoration: "none" }}>Dashboard</Link>
          <span className="material-symbols-outlined" style={{ fontSize: 14, color: "#94A3B8" }}>chevron_right</span>
          <span style={{ color: "#0F172A", fontWeight: 500 }}>Trips</span>
        </div>

        {/* Header with View Switcher */}
        <div style={{ flexShrink: 0, display: "flex", alignItems: "flex-start", justifyContent: "space-between", marginBottom: "0.75rem", flexWrap: "wrap", gap: "1rem" }}>
          <div>
            <h1 style={{ fontFamily: "var(--font-inter, 'Inter', sans-serif)", fontSize: "1.75rem", fontWeight: 700, color: "#0F172A", lineHeight: 1.2, margin: 0 }}>
              Trips & Operations
            </h1>
            <p style={{ fontSize: "0.8125rem", color: "#64748B", marginTop: "0.25rem", marginBottom: 0 }}>
              Manage bus trips, view seat availability, print manifests and track live dispatch.
            </p>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
            {/* Table vs Live Operations vs Completed Switcher */}
            <div style={{ display: "flex", backgroundColor: "#fff", border: "1px solid #E2E8F0", borderRadius: 8, padding: 3 }}>
              <button
                type="button"
                onClick={() => { setViewMode("table"); setCurrentPage(1); }}
                style={{
                  display: "flex", alignItems: "center", gap: "0.35rem",
                  padding: "0.45rem 0.875rem", borderRadius: 6, border: "none",
                  backgroundColor: viewMode === "table" ? "#B91C1C" : "transparent",
                  color: viewMode === "table" ? "#fff" : "#475569",
                  fontSize: "0.8125rem", fontWeight: 600, cursor: "pointer"
                }}
              >
                <span className="material-symbols-outlined" style={{ fontSize: 16 }}>table_chart</span>
                Trips Table
              </button>
              <button
                type="button"
                onClick={() => setViewMode("operations")}
                style={{
                  display: "flex", alignItems: "center", gap: "0.35rem",
                  padding: "0.45rem 0.875rem", borderRadius: 6, border: "none",
                  backgroundColor: viewMode === "operations" ? "#B91C1C" : "transparent",
                  color: viewMode === "operations" ? "#fff" : "#475569",
                  fontSize: "0.8125rem", fontWeight: 600, cursor: "pointer"
                }}
              >
                <span className="material-symbols-outlined" style={{ fontSize: 16 }}>calendar_view_week</span>
                Live Operations
              </button>
              <button
                type="button"
                onClick={() => { setViewMode("completed"); setCurrentPage(1); }}
                style={{
                  display: "flex", alignItems: "center", gap: "0.35rem",
                  padding: "0.45rem 0.875rem", borderRadius: 6, border: "none",
                  backgroundColor: viewMode === "completed" ? "#B91C1C" : "transparent",
                  color: viewMode === "completed" ? "#fff" : "#475569",
                  fontSize: "0.8125rem", fontWeight: 600, cursor: "pointer"
                }}
              >
                <span className="material-symbols-outlined" style={{ fontSize: 16 }}>history</span>
                Completed Trips
              </button>
            </div>

            <Link href="/trips/new" style={{
              display: "inline-flex", alignItems: "center", gap: "0.375rem",
              padding: "0.5rem 1rem",
              backgroundColor: "#B91C1C", color: "#fff",
              border: "none", borderRadius: 8,
              fontSize: "0.8125rem", fontWeight: 600, textDecoration: "none",
            }}>
              <span className="material-symbols-outlined" style={{ fontSize: 17 }}>add</span>
              Create New Trip
            </Link>
          </div>
        </div>

        {/* Stats */}
        <div className="trips-stats-grid" style={{ flexShrink: 0, display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: "0.875rem", marginBottom: "0.875rem" }}>
          {tripStats.map(s => (
            <div key={s.label} className="trips-stat-card" style={{ background: "#fff", borderRadius: 10, padding: "0.75rem 1rem", boxShadow: "0 1px 3px rgba(0,0,0,0.05)", border: "1px solid #F1F5F9", display: "flex", alignItems: "center", gap: "0.75rem", minWidth: 0 }}>
              <div style={{ width: 38, height: 38, borderRadius: "50%", backgroundColor: s.bg, flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center" }}>
                <span className="material-symbols-outlined" style={{ fontSize: 20, color: s.color }}>{s.icon}</span>
              </div>
              <div>
                <div style={{ fontSize: "0.7rem", color: "#94A3B8", fontWeight: 500, marginBottom: "0.1rem" }}>{s.label}</div>
                <div style={{ fontSize: "1.25rem", fontWeight: 700, color: "#0F172A", lineHeight: 1.1, letterSpacing: "-0.02em" }}>{s.value}</div>
                {s.change && (
                  <div style={{ display: "flex", alignItems: "center", gap: "0.2rem", marginTop: "0.2rem" }}>
                    <span className="material-symbols-outlined" style={{ fontSize: 11, color: "#16A34A" }}>arrow_upward</span>
                    <span style={{ fontSize: "0.65rem", fontWeight: 700, color: "#16A34A" }}>{s.change}</span>
                    <span style={{ fontSize: "0.65rem", color: "#94A3B8" }}>{s.comp}</span>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>

        {/* Table card */}
        {(viewMode === "table" || viewMode === "completed") && (
        <div className="trips-table-card" style={{ flex: 1, display: "flex", flexDirection: "column", minHeight: 0, background: "#fff", borderRadius: 12, boxShadow: "0 1px 4px rgba(0,0,0,0.07)", border: "1px solid #F1F5F9", overflow: "hidden" }}>
          {/* Filter toolbar */}
          <div style={{ flexShrink: 0, padding: "0.75rem 1.25rem", display: "flex", alignItems: "flex-end", gap: "0.75rem", borderBottom: "1px solid #F1F5F9", flexWrap: "wrap" }}>
          {/* Date Range Inputs */}
          <div>
            <div style={{ fontSize: "0.72rem", fontWeight: 500, color: "#94A3B8", marginBottom: "0.3rem" }}>Select Date Range</div>
            <div style={{ display: "flex", alignItems: "center", gap: "0.375rem" }}>
              <input
                type="date"
                value={dateFrom}
                onChange={e => { setDateFrom(e.target.value); setCurrentPage(1); }}
                style={{ padding: "0.4rem 0.6rem", border: "1px solid #E2E8F0", borderRadius: 8, fontSize: "0.8rem", color: "#475569", backgroundColor: "#fff", outline: "none" }}
              />
              <span style={{ fontSize: "0.75rem", color: "#94A3B8" }}>to</span>
              <input
                type="date"
                value={dateTo}
                onChange={e => { setDateTo(e.target.value); setCurrentPage(1); }}
                style={{ padding: "0.4rem 0.6rem", border: "1px solid #E2E8F0", borderRadius: 8, fontSize: "0.8rem", color: "#475569", backgroundColor: "#fff", outline: "none" }}
              />
            </div>
          </div>

          {/* Route */}
          <div>
            <div style={{ fontSize: "0.72rem", fontWeight: 500, color: "#94A3B8", marginBottom: "0.3rem" }}>Route</div>
            <select value={routeFilter} onChange={e => handleRouteFilterChange(e.target.value)} style={{ padding: "0.4375rem 0.75rem", border: "1px solid #E2E8F0", borderRadius: 8, fontSize: "0.8125rem", color: "#475569", backgroundColor: "#fff", cursor: "pointer", outline: "none" }}>
              <option>All Routes</option>
              {routeOptions.map(r => (
                <option key={r} value={r}>{r}</option>
              ))}
            </select>
          </div>

          {/* Bus */}
          <div>
            <div style={{ fontSize: "0.72rem", fontWeight: 500, color: "#94A3B8", marginBottom: "0.3rem" }}>Bus</div>
            <select value={busFilter} onChange={e => handleBusFilterChange(e.target.value)} style={{ padding: "0.4375rem 0.75rem", border: "1px solid #E2E8F0", borderRadius: 8, fontSize: "0.8125rem", color: "#475569", backgroundColor: "#fff", cursor: "pointer", outline: "none" }}>
              <option>All Buses</option>
              {busOptions.map(b => (
                <option key={b} value={b}>{b}</option>
              ))}
            </select>
          </div>

          {/* Status */}
          <div>
            <div style={{ fontSize: "0.72rem", fontWeight: 500, color: "#94A3B8", marginBottom: "0.3rem" }}>Status</div>
            <select value={statusFilter} onChange={e => handleStatusFilterChange(e.target.value)} style={{ padding: "0.4375rem 0.75rem", border: "1px solid #E2E8F0", borderRadius: 8, fontSize: "0.8125rem", color: "#475569", backgroundColor: "#fff", cursor: "pointer", outline: "none" }}>
              <option>All Status</option>
              <option>Scheduled</option>
              <option>Filling Fast</option>
              <option>Completed</option>
              <option>Cancelled</option>
            </select>
          </div>

          {/* Clear Filters */}
          <button onClick={clearFilters} style={{ display: "flex", alignItems: "center", gap: "0.3rem", padding: "0.4375rem 0.875rem", border: "1px solid #E2E8F0", borderRadius: 8, backgroundColor: "#fff", color: "#475569", fontSize: "0.8125rem", cursor: "pointer", marginLeft: "auto", whiteSpace: "nowrap" }}>
            <span className="material-symbols-outlined" style={{ fontSize: 15 }}>refresh</span>
            Clear Filters
          </button>
        </div>

        {/* Scrollable Data Table Container */}
        <div style={{
          flex: 1,
          minHeight: 0,
          overflowX: "auto",
          overflowY: "auto",
          position: "relative",
          WebkitOverflowScrolling: "touch",
        }}>
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead style={{ position: "sticky", top: 0, zIndex: 10 }}>
              <tr>
                <th style={TH}>Trip ID</th>
                <th style={TH}>Route</th>
                <th style={TH}>Bus</th>
                <th style={TH}>Date</th>
                <th style={TH}>Departure Time</th>
                <th style={TH}>Seats (Avail / Total)</th>
                <th style={TH}>Status</th>
                <th style={TH}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {loadingTrips ? (
                <tr>
                  <td colSpan={8} style={{ padding: "3rem 1rem", textAlign: "center", color: "#94A3B8" }}>
                    Loading trips...
                  </td>
                </tr>
              ) : paginatedTrips.length === 0 ? (
                <tr>
                  <td colSpan={8} style={{ padding: "3rem 1rem", textAlign: "center", color: "#94A3B8" }}>
                    No trips found matching the selected filters.
                  </td>
                </tr>
              ) : (
                paginatedTrips.map((t, idx) => {
                  const cancelled = t.status === "Cancelled";
                  return (
                    <tr
                      key={t.id}
                      onClick={() => setEditingTripId(t.realId || t.id)}
                      style={{ borderBottom: idx < paginatedTrips.length - 1 ? "1px solid #F8FAFC" : "none", cursor: "pointer" }}
                      onMouseEnter={e => e.currentTarget.style.backgroundColor = "#FAFAFA"}
                      onMouseLeave={e => e.currentTarget.style.backgroundColor = "transparent"}
                    >
                      {/* Trip ID */}
                      <td style={{ padding: "0.75rem 0.875rem", fontSize: "0.8125rem", fontWeight: 700, color: cancelled ? "#94A3B8" : "#0F172A", whiteSpace: "nowrap" }}>
                        <button type="button" onClick={(e) => { e.stopPropagation(); setEditingTripId(t.realId || t.id); }} style={{ color: cancelled ? "#94A3B8" : "#B91C1C", background: "none", border: "none", padding: 0, font: "inherit", cursor: "pointer" }}>
                          {t.id}
                        </button>
                      </td>

                      {/* Route */}
                      <td style={{ padding: "0.75rem 0.875rem" }} onClick={(e) => e.stopPropagation()}>
                        <Link href={t.routeId ? `/routes?edit=${encodeURIComponent(t.routeId)}` : "/routes"} prefetch={false} style={{ textDecoration: "none", color: "inherit" }}>
                          <div style={{ fontSize: "0.8125rem", fontWeight: 600, color: cancelled ? "#94A3B8" : "#0F172A", whiteSpace: "nowrap" }}>
                            {t.from} <span style={{ color: "#B91C1C" }}>→</span> {t.to}
                          </div>
                          <div style={{ fontSize: "0.7rem", color: "#94A3B8", marginTop: 2 }}>Via {t.via}</div>
                        </Link>
                      </td>

                      {/* Bus */}
                      <td style={{ padding: "0.75rem 0.875rem", maxWidth: 220 }} onClick={(e) => e.stopPropagation()}>
                        <Link href={`/buses?edit=${encodeURIComponent(t.plate)}`} prefetch={false} style={{ display: "flex", alignItems: "center", gap: "0.5rem", textDecoration: "none", color: "inherit" }}>
                          <BusThumbnail style={t.busStyle} />
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontSize: "0.8125rem", fontWeight: 600, color: cancelled ? "#94A3B8" : "#0F172A", whiteSpace: "nowrap" }}>{t.plate}</div>
                            <div title={t.busType} style={{ fontSize: "0.7rem", color: "#94A3B8", marginTop: 1, maxWidth: 155, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{t.busType}</div>
                          </div>
                        </Link>
                      </td>

                      {/* Date */}
                      <td style={{ padding: "0.75rem 0.875rem", whiteSpace: "nowrap" }}>
                        <div style={{ fontSize: "0.8125rem", color: cancelled ? "#94A3B8" : "#475569" }}>{t.date}</div>
                        <div style={{ display: "inline-block", marginTop: 2, fontSize: "0.68rem", color: "#94A3B8", backgroundColor: "#F8FAFC", padding: "0.1rem 0.375rem", borderRadius: 3, border: "1px solid #F1F5F9" }}>{t.day}</div>
                      </td>

                      {/* Departure Time */}
                      <td style={{ padding: "0.75rem 0.875rem", fontSize: "0.875rem", fontWeight: 500, color: cancelled ? "#94A3B8" : "#0F172A", whiteSpace: "nowrap" }}>{t.time}</td>

                      {/* Seats */}
                      <td style={{ padding: "0.75rem 0.875rem" }}>
                        <SeatBar avail={t.avail} total={t.total} disabled={cancelled} />
                      </td>

                      {/* Status */}
                      <td style={{ padding: "0.75rem 0.875rem" }}>
                        <StatusBadge status={t.status} />
                      </td>

                      {/* Actions */}
                      <td style={{ padding: "0.75rem 0.875rem", position: "relative" }} onClick={(e) => e.stopPropagation()}>
                        <div style={{ display: "flex", alignItems: "center", gap: "0.375rem" }}>
                          <ActionBtn icon="event_seat" label="View Seats" variant="primary" disabled={cancelled} onClick={() => setSeatsTripId(t.realId || t.id)} />
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setOpenMenuTripId(openMenuTripId === t.realId ? null : t.realId);
                            }}
                            title="More actions"
                            style={{
                              width: 30,
                              height: 30,
                              borderRadius: 6,
                              border: "1px solid #E2E8F0",
                              backgroundColor: openMenuTripId === t.realId ? "#F1F5F9" : "#fff",
                              color: "#475569",
                              display: "inline-flex",
                              alignItems: "center",
                              justifyContent: "center",
                              cursor: "pointer",
                            }}
                          >
                            <span className="material-symbols-outlined" style={{ fontSize: 18 }}>more_vert</span>
                          </button>
                        </div>

                        {openMenuTripId === t.realId && (
                          <div
                            onClick={(e) => e.stopPropagation()}
                            style={{
                              position: "absolute",
                              right: 14,
                              top: "calc(100% - 6px)",
                              zIndex: 30,
                              minWidth: 155,
                              backgroundColor: "#fff",
                              border: "1px solid #E2E8F0",
                              borderRadius: 8,
                              boxShadow: "0 10px 25px rgba(15,23,42,0.14)",
                              padding: "0.35rem",
                              display: "flex",
                              flexDirection: "column",
                              gap: "0.15rem",
                            }}
                          >
                            <button
                              type="button"
                              onClick={() => openManifest(t)}
                              style={{
                                display: "flex", alignItems: "center", gap: "0.45rem",
                                padding: "0.45rem 0.625rem", borderRadius: 6, border: "none",
                                backgroundColor: "transparent", color: "#0F172A",
                                fontSize: "0.78rem", fontWeight: 600, cursor: "pointer", textAlign: "left",
                              }}
                              onMouseEnter={e => e.currentTarget.style.backgroundColor = "#F8FAFC"}
                              onMouseLeave={e => e.currentTarget.style.backgroundColor = "transparent"}
                            >
                              <span className="material-symbols-outlined" style={{ fontSize: 16, color: "#475569" }}>description</span>
                              Manifest
                            </button>
                            <button
                              type="button"
                              disabled={cancelled}
                              onClick={() => { setOpenMenuTripId(null); setEditingTripId(t.realId || t.id); }}
                              style={{
                                display: "flex", alignItems: "center", gap: "0.45rem",
                                padding: "0.45rem 0.625rem", borderRadius: 6, border: "none",
                                backgroundColor: "transparent", color: cancelled ? "#94A3B8" : "#0F172A",
                                fontSize: "0.78rem", fontWeight: 600, cursor: cancelled ? "not-allowed" : "pointer", textAlign: "left",
                              }}
                              onMouseEnter={e => { if (!cancelled) e.currentTarget.style.backgroundColor = "#F8FAFC"; }}
                              onMouseLeave={e => e.currentTarget.style.backgroundColor = "transparent"}
                            >
                              <span className="material-symbols-outlined" style={{ fontSize: 16, color: "#2563EB" }}>edit</span>
                              Edit
                            </button>
                            <button
                              type="button"
                              disabled={cancelled}
                              onClick={() => handleCancelTrip(t)}
                              style={{
                                display: "flex", alignItems: "center", gap: "0.45rem",
                                padding: "0.45rem 0.625rem", borderRadius: 6, border: "none",
                                backgroundColor: "transparent", color: cancelled ? "#94A3B8" : "#DC2626",
                                fontSize: "0.78rem", fontWeight: 600, cursor: cancelled ? "not-allowed" : "pointer", textAlign: "left",
                              }}
                              onMouseEnter={e => { if (!cancelled) e.currentTarget.style.backgroundColor = "#FEF2F2"; }}
                              onMouseLeave={e => e.currentTarget.style.backgroundColor = "transparent"}
                            >
                              <span className="material-symbols-outlined" style={{ fontSize: 16 }}>cancel</span>
                              Cancel Trip
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteTrip(t)}
                              style={{
                                display: "flex", alignItems: "center", gap: "0.45rem",
                                padding: "0.45rem 0.625rem", borderRadius: 6, border: "none",
                                backgroundColor: "transparent", color: "#991B1B",
                                fontSize: "0.78rem", fontWeight: 600, cursor: "pointer", textAlign: "left",
                              }}
                              onMouseEnter={e => { e.currentTarget.style.backgroundColor = "#FEF2F2"; }}
                              onMouseLeave={e => e.currentTarget.style.backgroundColor = "transparent"}
                            >
                              <span className="material-symbols-outlined" style={{ fontSize: 16 }}>delete</span>
                              Delete Trip
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div style={{ flexShrink: 0, backgroundColor: "#fff", padding: "0.875rem 1.25rem", display: "flex", alignItems: "center", justifyContent: "space-between", borderTop: "1px solid #F1F5F9", flexWrap: "wrap", gap: "0.75rem" }}>
          <span style={{ fontSize: "0.8125rem", color: "#64748B" }}>
            Showing {paginationMeta.total === 0 ? 0 : startIndex + 1} to {endIndex} of {paginationMeta.total} trips
          </span>
          <div style={{ display: "flex", gap: "0.375rem", alignItems: "center" }}>
            <button
              onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
              disabled={safeCurrentPage === 1}
              title="Previous Page"
              style={{
                width: 30, height: 30, borderRadius: 6,
                border: "1px solid #E2E8F0",
                background: safeCurrentPage === 1 ? "#F8FAFC" : "#fff",
                cursor: safeCurrentPage === 1 ? "not-allowed" : "pointer",
                display: "flex", alignItems: "center", justifyContent: "center",
                color: safeCurrentPage === 1 ? "#CBD5E1" : "#64748B",
              }}
            >
              <span className="material-symbols-outlined" style={{ fontSize: 16 }}>chevron_left</span>
            </button>
            {pageNumbers.map((n, idx) => {
              if (n === "...") {
                return (
                  <span key={`dots-${idx}`} style={{ color: "#94A3B8", fontSize: "0.875rem", padding: "0 0.25rem" }}>
                    ...
                  </span>
                );
              }
              const isSelected = safeCurrentPage === n;
              return (
                <button
                  key={n}
                  onClick={() => setCurrentPage(n)}
                  style={{
                    width: 30, height: 30, borderRadius: 6,
                    border: isSelected ? "none" : "1px solid #E2E8F0",
                    backgroundColor: isSelected ? "#B91C1C" : "#fff",
                    color: isSelected ? "#fff" : "#475569",
                    fontSize: "0.8125rem", fontWeight: isSelected ? 700 : 400,
                    cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center",
                    transition: "all 150ms ease",
                  }}
                >
                  {n}
                </button>
              );
            })}
            <button
              onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
              disabled={safeCurrentPage === totalPages}
              title="Next Page"
              style={{
                width: 30, height: 30, borderRadius: 6,
                border: "1px solid #E2E8F0",
                background: safeCurrentPage === totalPages ? "#F8FAFC" : "#fff",
                cursor: safeCurrentPage === totalPages ? "not-allowed" : "pointer",
                display: "flex", alignItems: "center", justifyContent: "center",
                color: safeCurrentPage === totalPages ? "#CBD5E1" : "#64748B",
              }}
            >
              <span className="material-symbols-outlined" style={{ fontSize: 16 }}>chevron_right</span>
            </button>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
            <span style={{ fontSize: "0.8125rem", color: "#64748B" }}>Rows per page</span>
            <select
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setCurrentPage(1);
              }}
              style={{
                padding: "0.25rem 0.5rem", border: "1px solid #E2E8F0",
                borderRadius: 6, fontSize: "0.8125rem", color: "#475569",
                backgroundColor: "#fff", cursor: "pointer", outline: "none",
              }}
            >
              <option value={10}>10</option>
              <option value={20}>20</option>
              <option value={50}>50</option>
            </select>
          </div>
        </div>
      </div>
      )}

      {/* -- LIVE OPERATIONS / TIMELINE CALENDAR VIEW -- */}
      {viewMode === "operations" && (
        <div style={{ background: "#fff", borderRadius: 12, border: "1px solid #F1F5F9", boxShadow: "0 1px 4px rgba(0,0,0,0.06)", padding: "1.25rem" }}>
          
          {/* Operations Toolbar */}
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "1.25rem", flexWrap: "wrap", gap: "0.75rem" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
              <span style={{ fontSize: "1rem", fontWeight: 700, color: "#0F172A" }}>
                {opTimeframe === "day" ? `Today's Schedule — ${todayLabel}` : `Weekly Dispatch Board (${weekRangeLabel})`}
              </span>
              <span style={{ padding: "0.2rem 0.5rem", borderRadius: 4, backgroundColor: "#DCFCE7", color: "#166534", fontSize: "0.72rem", fontWeight: 700 }}>
                {activeOpTripsCount} Active {activeOpTripsCount === 1 ? "Trip" : "Trips"}
              </span>
            </div>

            <div style={{ display: "flex", gap: "0.5rem" }}>
              <div style={{ display: "flex", border: "1px solid #E2E8F0", borderRadius: 6, overflow: "hidden" }}>
                <button
                  type="button"
                  onClick={() => setOpTimeframe("day")}
                  style={{
                    padding: "0.35rem 0.75rem", border: "none", cursor: "pointer",
                    backgroundColor: opTimeframe === "day" ? "#0F172A" : "#fff",
                    color: opTimeframe === "day" ? "#fff" : "#475569",
                    fontSize: "0.75rem", fontWeight: 600
                  }}
                >
                  Day View
                </button>
                <button
                  type="button"
                  onClick={() => setOpTimeframe("week")}
                  style={{
                    padding: "0.35rem 0.75rem", border: "none", cursor: "pointer",
                    backgroundColor: opTimeframe === "week" ? "#0F172A" : "#fff",
                    color: opTimeframe === "week" ? "#fff" : "#475569",
                    fontSize: "0.75rem", fontWeight: 600
                  }}
                >
                  Week View
                </button>
              </div>
            </div>
          </div>

          {/* Timeline Cards Grid */}
          {opTrips.length === 0 ? (
            <div style={{
              padding: "2.5rem 1rem",
              textAlign: "center",
              border: "1px dashed #CBD5E1",
              borderRadius: 10,
              backgroundColor: "#F8FAFC",
              color: "#64748B",
              fontSize: "0.875rem",
              fontWeight: 500,
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              gap: "0.75rem",
            }}>
              <span>
                {opTimeframe === "day"
                  ? `No trips scheduled for today (${todayLabel}).`
                  : `No trips scheduled for ${weekRangeLabel}.`}
              </span>
              {opTimeframe === "day" && filtered.length > 0 && (
                <button
                  type="button"
                  onClick={() => setOpTimeframe("week")}
                  style={{
                    padding: "0.45rem 0.9rem",
                    borderRadius: 6,
                    border: "1px solid #CBD5E1",
                    backgroundColor: "#fff",
                    color: "#0F172A",
                    fontSize: "0.78rem",
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                >
                  Switch to Week View
                </button>
              )}
            </div>
          ) : (
          <div style={{ display: "grid", gridTemplateColumns: opTimeframe === "day" ? "repeat(2, 1fr)" : "repeat(3, 1fr)", gap: "1rem" }}>
            {opTrips.map(trip => (
              <div
                key={trip.id}
                style={{
                  border: "1px solid #E2E8F0", borderRadius: 10, padding: "1rem",
                  backgroundColor: trip.status === "Cancelled" ? "#FAFAFA" : "#fff",
                  display: "flex", flexDirection: "column", gap: "0.75rem",
                  boxShadow: "0 1px 3px rgba(0,0,0,0.03)"
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                    <span style={{ fontSize: "0.875rem", fontWeight: 800, color: "#B91C1C" }}>{trip.time}</span>
                    <span style={{ fontSize: "0.72rem", color: "#94A3B8" }}>• {trip.day}, {trip.date}</span>
                  </div>
                  <StatusBadge status={trip.status} />
                </div>

                <div>
                  <div style={{ fontSize: "0.9375rem", fontWeight: 700, color: "#0F172A" }}>
                    {trip.from} <span style={{ color: "#B91C1C" }}>➔</span> {trip.to}
                  </div>
                  <div style={{ fontSize: "0.72rem", color: "#64748B", marginTop: 2 }}>{trip.via}</div>
                </div>

                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: "0.78rem", backgroundColor: "#F8FAFC", padding: "0.5rem 0.75rem", borderRadius: 6 }}>
                  <div>
                    <div style={{ fontWeight: 600, color: "#0F172A" }}>{trip.plate}</div>
                    <div style={{ fontSize: "0.6875rem", color: "#94A3B8" }}>{trip.busType}</div>
                  </div>
                  <div style={{ textAlign: "right" }}>
                    <div style={{ fontWeight: 700, color: "#166534" }}>{trip.avail} seats open</div>
                    <div style={{ fontSize: "0.6875rem", color: "#64748B" }}>Total {trip.total}</div>
                  </div>
                </div>

                <div style={{ display: "flex", gap: "0.5rem", marginTop: "auto" }}>
                  <button
                    type="button"
                    onClick={() => openManifest(trip)}
                    style={{
                      flex: 1, padding: "0.35rem", borderRadius: 6, border: "1px solid #E2E8F0",
                      backgroundColor: "#fff", fontSize: "0.72rem", fontWeight: 600, color: "#0F172A",
                      cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: "0.25rem"
                    }}
                  >
                    <span className="material-symbols-outlined" style={{ fontSize: 14 }}>description</span>
                    Manifest
                  </button>
                  <button
                    type="button"
                    onClick={() => setSeatsTripId(trip.realId || trip.id)}
                    style={{
                      flex: 1, padding: "0.35rem", borderRadius: 6, border: "none",
                      backgroundColor: "#EFF6FF", color: "#1D4ED8", fontSize: "0.72rem", fontWeight: 600,
                      cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: "0.25rem"
                    }}
                  >
                    <span className="material-symbols-outlined" style={{ fontSize: 14 }}>event_seat</span>
                    Seat Map
                  </button>
                </div>
              </div>
            ))}
          </div>
          )}

        </div>
      )}
      </div>

      {/* -- PRINTABLE PASSENGER MANIFEST MODAL -- */}
      {manifestTrip && (
        <div style={{
          position: "fixed", inset: 0, backgroundColor: "rgba(0,0,0,0.6)",
          display: "flex", alignItems: "center", justifyContent: "center", zIndex: 100, padding: "1rem"
        }}>
          <div style={{
            backgroundColor: "#fff", borderRadius: 12, maxWidth: 680, width: "100%",
            maxHeight: "90vh", overflowY: "auto", padding: "1.5rem",
            boxShadow: "0 20px 25px -5px rgba(0,0,0,0.2)"
          }}>
            {/* Modal Header */}
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", borderBottom: "2px solid #0F172A", paddingBottom: "1rem", marginBottom: "1rem" }}>
              <div>
                <div style={{ fontSize: "1.25rem", fontWeight: 800, color: "#0F172A", letterSpacing: "-0.01em" }}>
                  <span style={{ color: "#B91C1C" }}>OFFICIAL</span> PASSENGER MANIFEST
                </div>
                <div style={{ fontSize: "0.75rem", color: "#64748B", marginTop: 2 }}>
                  Official Boarding & Conductor Passenger Roll
                </div>
              </div>
              <button
                type="button"
                onClick={() => setManifestTrip(null)}
                style={{ background: "none", border: "none", cursor: "pointer", color: "#94A3B8" }}
              >
                <span className="material-symbols-outlined" style={{ fontSize: 22 }}>close</span>
              </button>
            </div>

            {/* Trip Meta Grid */}
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "0.75rem", backgroundColor: "#F8FAFC", padding: "0.875rem", borderRadius: 8, marginBottom: "1.25rem", fontSize: "0.78rem" }}>
              <div>
                <div style={{ color: "#94A3B8", fontSize: "0.68rem" }}>TRIP & ROUTE</div>
                <div style={{ fontWeight: 700, color: "#0F172A" }}>{manifestTrip.id}</div>
                <div>{manifestTrip.from} → {manifestTrip.to}</div>
              </div>
              <div>
                <div style={{ color: "#94A3B8", fontSize: "0.68rem" }}>BUS & DRIVER</div>
                <div style={{ fontWeight: 700, color: "#0F172A" }}>{manifestTrip.plate}</div>
                <div>Driver: {manifestDriver.name}{manifestDriver.phone ? ` (${manifestDriver.phone})` : ""}</div>
              </div>
              <div>
                <div style={{ color: "#94A3B8", fontSize: "0.68rem" }}>DEPARTURE</div>
                <div style={{ fontWeight: 700, color: "#0F172A" }}>{manifestTrip.date}</div>
                <div>{manifestTrip.time}</div>
              </div>
            </div>

            {/* Passenger Manifest Roll */}
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.78rem", marginBottom: "1.25rem" }}>
              <thead>
                <tr style={{ backgroundColor: "#0F172A", color: "#fff", textAlign: "left" }}>
                  <th style={{ padding: "0.5rem 0.75rem" }}>Seat</th>
                  <th style={{ padding: "0.5rem 0.75rem" }}>Passenger Name</th>
                  <th style={{ padding: "0.5rem 0.75rem" }}>Gender / Age</th>
                  <th style={{ padding: "0.5rem 0.75rem" }}>Pickup Point</th>
                  <th style={{ padding: "0.5rem 0.75rem" }}>Phone</th>
                  <th style={{ padding: "0.5rem 0.75rem", textAlign: "center" }}>Check-in</th>
                </tr>
              </thead>
              <tbody>
                {manifestLoading ? (
                  <tr>
                    <td colSpan={6} style={{ padding: "1.5rem", textAlign: "center", color: "#64748B" }}>
                      Loading passenger manifest...
                    </td>
                  </tr>
                ) : manifestRows.length === 0 ? (
                  <tr>
                    <td colSpan={6} style={{ padding: "1.5rem", textAlign: "center", color: "#94A3B8" }}>
                      No confirmed or pending passengers booked on this trip yet.
                    </td>
                  </tr>
                ) : (
                  manifestRows.map((row) => (
                    <tr key={row.key} style={{ borderBottom: "1px solid #E2E8F0" }}>
                      <td style={{ padding: "0.5rem 0.75rem", fontWeight: 700, color: "#B91C1C" }}>{row.seat}</td>
                      <td style={{ padding: "0.5rem 0.75rem", fontWeight: 600, color: "#0F172A" }}>{row.name}</td>
                      <td style={{ padding: "0.5rem 0.75rem", color: "#475569" }}>{row.genderAge}</td>
                      <td style={{ padding: "0.5rem 0.75rem", color: "#475569" }}>{row.stop}</td>
                      <td style={{ padding: "0.5rem 0.75rem", color: "#475569" }}>{row.phone}</td>
                      <td style={{ padding: "0.5rem 0.75rem", textAlign: "center" }}>
                        <input type="checkbox" style={{ accentColor: "#B91C1C", width: 16, height: 16, cursor: "pointer" }} />
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>

            {/* Actions footer */}
            <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.75rem" }}>
              <button
                type="button"
                onClick={() => setManifestTrip(null)}
                style={{ padding: "0.5rem 1rem", border: "1px solid #E2E8F0", borderRadius: 6, backgroundColor: "#fff", cursor: "pointer", fontSize: "0.8125rem" }}
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                style={{
                  padding: "0.5rem 1.25rem", border: "none", borderRadius: 6,
                  backgroundColor: "#0F172A", color: "#fff", fontWeight: 700,
                  cursor: "pointer", fontSize: "0.8125rem", display: "inline-flex", alignItems: "center", gap: "0.35rem"
                }}
              >
                <span className="material-symbols-outlined" style={{ fontSize: 16 }}>print</span>
                Print Manifest
              </button>
            </div>
          </div>
        </div>
      )}
      <TripEditModal
        isOpen={Boolean(editingTripId)}
        onClose={() => setEditingTripId(null)}
        tripId={editingTripId}
        onOpenSeats={(id) => setSeatsTripId(id)}
      />
      <TripSeatsModal
        isOpen={Boolean(seatsTripId)}
        onClose={() => setSeatsTripId(null)}
        tripId={seatsTripId}
        onEditTrip={(id) => setEditingTripId(id)}
      />
    </AdminShell>
  );
}
