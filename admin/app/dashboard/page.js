"use client";

import { useState, useEffect, useRef } from "react";
import Link from "next/link";
import AdminShell from "@/components/layout/AdminShell";
import { adminFetch } from "@/lib/api";
import { showAdminToast } from "@/lib/toast";

function computeSeriesTrend(values) {
  if (!Array.isArray(values) || values.length < 2) return null;
  const mid = Math.floor(values.length / 2);
  const firstHalf = values.slice(0, mid).reduce((s, v) => s + Number(v || 0), 0);
  const secondHalf = values.slice(mid).reduce((s, v) => s + Number(v || 0), 0);
  if (firstHalf === 0 && secondHalf === 0) return { label: "0%", up: true };
  if (firstHalf === 0) return { label: "+100%", up: true };
  const pct = Math.round(((secondHalf - firstHalf) / firstHalf) * 100);
  return { label: `${pct >= 0 ? "+" : ""}${pct}%`, up: pct >= 0 };
}

function formatRelativeTime(isoString) {
  if (!isoString) return "";
  const diffMs = Date.now() - new Date(isoString).getTime();
  if (diffMs < 60000) return "Just now";
  const mins = Math.floor(diffMs / 60000);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

// -- KPI Card Definitions (values populated dynamically from /api/admin/dashboard/stats) --

const INITIAL_KPIS = [
  {
    id: "revenue",
    label: "Total Revenue",
    value: "—",
    change: "Live",
    comparison: "confirmed bookings",
    up: true,
    icon: "payments",
    iconBg: "#FFF7ED",
    iconColor: "#EA580C",
    sparkColor: "#B91C1C",
    sparkData: [0, 0, 0, 0],
  },
  {
    id: "bookings",
    label: "Total Bookings",
    value: "—",
    change: "Live",
    comparison: "bus + packages",
    up: true,
    icon: "confirmation_number",
    iconBg: "#ECFDF5",
    iconColor: "#059669",
    sparkColor: "#0D9488",
    sparkData: [0, 0, 0, 0],
  },
  {
    id: "trips",
    label: "Active Trips",
    value: "—",
    change: "Live",
    comparison: "scheduled / on-time",
    up: true,
    icon: "directions_bus",
    iconBg: "#F0FDF4",
    iconColor: "#15803D",
    sparkColor: "#22C55E",
    sparkData: [0, 0, 0, 0],
  },
  {
    id: "users",
    label: "Registered Users",
    value: "—",
    change: "Live",
    comparison: "customer accounts",
    up: true,
    icon: "group",
    iconBg: "#F5F3FF",
    iconColor: "#7C3AED",
    sparkColor: "#8B5CF6",
    sparkData: [0, 0, 0, 0],
  },
];

// -- Sparkline -----------------------------------------------------------------

function Sparkline({ data, color, id }) {
  const W = 110, H = 38;
  const max = Math.max(...data);
  const min = Math.min(...data);
  const range = max - min || 1;
  const pts = data.map((v, i) => {
    const x = (i / (data.length - 1)) * W;
    const y = H - 2 - ((v - min) / range) * (H - 4);
    return [x.toFixed(1), y.toFixed(1)];
  });
  const lineD = pts.map((p, i) => `${i === 0 ? "M" : "L"}${p[0]},${p[1]}`).join(" ");
  const areaD = `${lineD} L${W},${H} L0,${H} Z`;
  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`}>
      <defs>
        <linearGradient id={`sg-${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.3" />
          <stop offset="100%" stopColor={color} stopOpacity="0.02" />
        </linearGradient>
      </defs>
      <path d={areaD} fill={`url(#sg-${id})`} />
      <path d={lineD} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

// -- Revenue Chart -------------------------------------------------------------

function formatShortDate(iso) {
  if (!iso) return "";
  const [y, m, d] = String(iso).split("-");
  return y && m && d ? `${d}/${m}/${y}` : iso;
}

function shouldShowXAxisLabel(index, total) {
  if (total <= 7) return true;
  if (index === 0 || index === total - 1) return true;
  const step = Math.ceil(total / 5);
  return index % step === 0;
}

function buildSmoothPath(pts) {
  if (!pts.length) return "";
  if (pts.length === 1) return `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)}`;
  let d = `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, y0] = pts[i];
    const [x1, y1] = pts[i + 1];
    const cx = ((x0 + x1) / 2).toFixed(1);
    d += ` C${cx},${y0.toFixed(1)} ${cx},${y1.toFixed(1)} ${x1.toFixed(1)},${y1.toFixed(1)}`;
  }
  return d;
}

function CombinedOverviewChart({ revenuePoints, volumePoints, tab = "revenue", channelMode = "combined" }) {
  const [hoverIdx, setHoverIdx] = useState(null);

  const isCount = tab === "count";
  const isPkgOnly = tab === "packages";
  const source = isCount ? volumePoints : revenuePoints;

  const data = (Array.isArray(source) ? source : []).map((d) => ({
    label: d.label,
    bus: Number(d.bus || 0),
    pkg: Number(d.pkg || 0),
  }));

  if (data.length === 0) {
    return (
      <div style={{ height: 220, display: "flex", alignItems: "center", justifyContent: "center", color: "#94A3B8", fontSize: "0.8125rem" }}>
        No data for this period.
      </div>
    );
  }

  const showBus = !isPkgOnly && (channelMode === "combined" || channelMode === "bus");
  const showPkg = isPkgOnly || channelMode === "combined" || channelMode === "package";

  const VW = 640, VH = 230;
  const pl = 70, pr = 18, pt = 34, pb = 32;
  const cw = VW - pl - pr, ch = VH - pt - pb;

  const rawMax = Math.max(
    ...data.flatMap((d) => [showBus ? d.bus : 0, showPkg ? d.pkg : 0]),
    isCount ? 4 : 1000
  );
  const MAX = isCount ? Math.ceil(rawMax / 4) * 4 : Math.ceil(rawMax / 1000) * 1000;

  const xPos = (i) => (data.length === 1 ? pl + cw / 2 : pl + (i / (data.length - 1)) * cw);
  const useCompressedScale = !isCount && MAX >= 100000;
  const yTicks = useCompressedScale
    ? [
        0,
        25000,
        Math.max(50000, Math.round((MAX * 0.25) / 5000) * 5000),
        Math.max(100000, Math.round((MAX * 0.6) / 5000) * 5000),
        MAX,
      ]
    : [0, 0.25, 0.5, 0.75, 1].map((r) => Math.round(MAX * r));

  const scaleRatio = (v) => {
    const val = Math.max(0, Math.min(MAX, v));
    if (!useCompressedScale) return val / MAX;
    for (let i = 0; i < yTicks.length - 1; i++) {
      const lo = yTicks[i];
      const hi = yTicks[i + 1];
      if (val <= hi || i === yTicks.length - 2) {
        const segFrac = hi > lo ? (val - lo) / (hi - lo) : 0;
        return (i + segFrac) / (yTicks.length - 1);
      }
    }
    return 1;
  };
  const yPos = (v) => pt + ch - scaleRatio(v) * ch;

  const busPts = data.map((d, i) => [xPos(i), yPos(d.bus)]);
  const pkgPts = data.map((d, i) => [xPos(i), yPos(d.pkg)]);

  const busLineD = buildSmoothPath(busPts);
  const pkgLineD = buildSmoothPath(pkgPts);
  const busAreaD = busPts.length > 1
    ? `${busLineD} L${busPts[busPts.length - 1][0].toFixed(1)},${(pt + ch).toFixed(1)} L${busPts[0][0].toFixed(1)},${(pt + ch).toFixed(1)} Z`
    : "";
  const pkgAreaD = pkgPts.length > 1
    ? `${pkgLineD} L${pkgPts[pkgPts.length - 1][0].toFixed(1)},${(pt + ch).toFixed(1)} L${pkgPts[0][0].toFixed(1)},${(pt + ch).toFixed(1)} Z`
    : "";
  const activeItem = hoverIdx !== null && data[hoverIdx] ? data[hoverIdx] : null;

  const formatY = (v) => {
    if (isCount) return String(v);
    if (v === 0) return "₹0";
    return `₹${Number(v).toLocaleString("en-IN")}`;
  };

  return (
    <div style={{ position: "relative", width: "100%" }}>
      <svg
        width="100%"
        viewBox={`0 0 ${VW} ${VH}`}
        style={{ overflow: "visible" }}
        onMouseLeave={() => setHoverIdx(null)}
      >
        <defs>
          <linearGradient id="overview-bus-grad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#B91C1C" stopOpacity="0.16" />
            <stop offset="100%" stopColor="#B91C1C" stopOpacity="0.01" />
          </linearGradient>
          <linearGradient id="overview-pkg-grad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#D97706" stopOpacity="0.18" />
            <stop offset="100%" stopColor="#D97706" stopOpacity="0.01" />
          </linearGradient>
        </defs>

        {yTicks.map((v) => (
          <g key={v}>
            <line x1={pl} y1={yPos(v).toFixed(1)} x2={VW - pr} y2={yPos(v).toFixed(1)} stroke="#F1F5F9" strokeWidth="1.25" strokeDasharray="3,3" />
            <text x={pl - 8} y={yPos(v).toFixed(1)} textAnchor="end" dominantBaseline="middle" fontSize="10" fill="#94A3B8">
              {formatY(v)}
            </text>
          </g>
        ))}

        {data.map((d, i) =>
          shouldShowXAxisLabel(i, data.length) ? (
            <text key={i} x={xPos(i).toFixed(1)} y={VH - 8} textAnchor="middle" fontSize="9.5" fill="#94A3B8">{d.label}</text>
          ) : null
        )}

        {showBus && busAreaD && <path d={busAreaD} fill="url(#overview-bus-grad)" />}
        {showPkg && pkgAreaD && <path d={pkgAreaD} fill="url(#overview-pkg-grad)" />}

        {showBus && <path d={busLineD} fill="none" stroke="#B91C1C" strokeWidth="2.25" strokeLinecap="round" />}
        {showPkg && <path d={pkgLineD} fill="none" stroke="#D97706" strokeWidth="2.25" strokeLinecap="round" />}

        {hoverIdx !== null && (
          <line
            x1={xPos(hoverIdx).toFixed(1)} y1={pt}
            x2={xPos(hoverIdx).toFixed(1)} y2={pt + ch}
            stroke="#CBD5E1" strokeWidth="1"
          />
        )}

        {data.map((d, i) => (
          <g key={i}>
            {showBus && (
              <circle
                cx={xPos(i).toFixed(1)}
                cy={yPos(d.bus).toFixed(1)}
                r={hoverIdx === i ? 5 : 3}
                fill="#B91C1C"
                stroke="#fff"
                strokeWidth="1.5"
              />
            )}
            {showPkg && (
              <circle
                cx={xPos(i).toFixed(1)}
                cy={yPos(d.pkg).toFixed(1)}
                r={hoverIdx === i ? 5 : 3}
                fill="#D97706"
                stroke="#fff"
                strokeWidth="1.5"
              />
            )}
            <rect
              x={xPos(i) - (cw / data.length) / 2}
              y={pt}
              width={cw / data.length}
              height={ch}
              fill="transparent"
              style={{ cursor: "pointer" }}
              onMouseEnter={() => setHoverIdx(i)}
            />
          </g>
        ))}
      </svg>

      {hoverIdx !== null && activeItem && (
        <div style={{
          position: "absolute",
          top: 4,
          left: `${Math.min(82, Math.max(18, (xPos(hoverIdx) / VW) * 100))}%`,
          transform: "translateX(-50%)",
          backgroundColor: "#FFFFFF",
          border: "1px solid #E2E8F0",
          borderRadius: 8,
          padding: "0.4rem 0.65rem",
          boxShadow: "0 8px 20px rgba(15,23,42,0.1)",
          pointerEvents: "none",
          whiteSpace: "nowrap",
          zIndex: 10,
        }}>
          <div style={{ fontSize: "0.75rem", fontWeight: 700, color: "#0F172A", marginBottom: 2 }}>
            {activeItem.label}
          </div>
          {showBus && (
            <div style={{ fontSize: "0.7rem", color: "#B91C1C", fontWeight: 600 }}>
              Bus: {isCount ? `${activeItem.bus} bookings` : `₹${activeItem.bus.toLocaleString("en-IN")}`}
            </div>
          )}
          {showPkg && (
            <div style={{ fontSize: "0.7rem", color: "#B45309", fontWeight: 600 }}>
              Packages: {isCount ? `${activeItem.pkg} bookings` : `₹${activeItem.pkg.toLocaleString("en-IN")}`}
            </div>
          )}
        </div>
      )}

      <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: "1.25rem", marginTop: "0.25rem" }}>
        {showBus && (
          <div style={{ display: "flex", alignItems: "center", gap: "0.375rem", fontSize: "0.75rem", color: "#475569", fontWeight: 500 }}>
            <span style={{ width: 8, height: 8, borderRadius: "50%", backgroundColor: "#B91C1C", display: "inline-block" }} />
            {isCount ? "Bus Bookings" : "Bus Revenue"}
          </div>
        )}
        {showPkg && (
          <div style={{ display: "flex", alignItems: "center", gap: "0.375rem", fontSize: "0.75rem", color: "#475569", fontWeight: 500 }}>
            <span style={{ width: 8, height: 8, borderRadius: "50%", backgroundColor: "#D97706", display: "inline-block" }} />
            Tour Packages
          </div>
        )}
      </div>
    </div>
  );
}

// -- Status Badge --------------------------------------------------------------

function StatusBadge({ status }) {
  const styles = {
    Confirmed: { bg: "#DCFCE7", color: "#166534" },
    Pending:   { bg: "#FEF9C3", color: "#854D0E" },
    Cancelled: { bg: "#FEE2E2", color: "#991B1B" },
    Refunded:  { bg: "#EDE9FE", color: "#5B21B6" },
  };
  const s = styles[status] || { bg: "#F1F5F9", color: "#475569" };
  return (
    <span style={{
      display: "inline-flex", alignItems: "center",
      padding: "0.2rem 0.625rem",
      borderRadius: 4,
      backgroundColor: s.bg, color: s.color,
      fontSize: "0.75rem", fontWeight: 600,
    }}>{status}</span>
  );
}

// -- Page ----------------------------------------------------------------------

export default function DashboardPage() {
  const now = new Date();
  const h = now.getHours();
  const greeting = h < 12 ? "Good Morning," : h < 17 ? "Good Afternoon," : "Good Evening,";
  const dateStr = now.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", year: "numeric" });

  const [channelMode, setChannelMode] = useState("combined"); // 'combined' | 'bus' | 'package'
  const [kpiRange, setKpiRange] = useState("7d"); // 'lifetime' | '1d' | '7d' | '30d' | '90d' | 'custom'
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");
  const [dateMenuOpen, setDateMenuOpen] = useState(false);
  const dateMenuRef = useRef(null);

  const [rawStats, setRawStats] = useState(null);
  const [funnel, setFunnel] = useState({ confirmed: 0, failed: 0, refunded: 0, failedToday: 0 });
  const [openLeadsCount, setOpenLeadsCount] = useState(0);
  const [next24hDeparturesCount, setNext24hDeparturesCount] = useState(0);
  const [cachedAt, setCachedAt] = useState(null);

  const [recentBookings, setRecentBookings] = useState([]);
  const [recentUpdates, setRecentUpdates] = useState([]);
  const [rawRevenuePoints, setRawRevenuePoints] = useState([]);
  const [revenueDays, setRevenueDays] = useState("30");
  const [volumeDays, setVolumeDays] = useState("30");
  const [volumeChartData, setVolumeChartData] = useState([]);
  const [topRoutes, setTopRoutes] = useState([]);
  const [topPackages, setTopPackages] = useState([]);
  const [topTab, setTopTab] = useState("routes"); // 'routes' | 'packages'
  const [overviewTab, setOverviewTab] = useState("revenue"); // 'revenue' | 'count' | 'packages'
  const [routeSort, setRouteSort] = useState("bookings");
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState("");

  useEffect(() => {
    function handleOutside(e) {
      if (dateMenuRef.current && !dateMenuRef.current.contains(e.target)) {
        setDateMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, []);

  const buildStatsUrl = (rangeVal, fromVal, toVal, forceRefresh = false) => {
    const params = new URLSearchParams();
    params.set("range", rangeVal || "lifetime");
    if (rangeVal === "custom") {
      if (fromVal) params.set("from", fromVal);
      if (toVal) params.set("to", toVal);
    }
    if (forceRefresh) params.set("refresh", "1");
    return `/api/admin/dashboard/stats?${params.toString()}`;
  };

  const handleKpiRangeSelect = async (rangeVal, fromVal = customFrom, toVal = customTo) => {
    setKpiRange(rangeVal);
    if (rangeVal !== "custom") setDateMenuOpen(false);
    try {
      const res = await adminFetch(buildStatsUrl(rangeVal, fromVal, toVal));
      const data = await res.json();
      if (res.ok && data?.success) {
        const payload = data.data || data;
        setRawStats(payload.stats || null);
        if (payload.funnel) setFunnel(payload.funnel);
        if (typeof payload.openLeadsCount === "number") setOpenLeadsCount(payload.openLeadsCount);
        if (typeof payload.next24hDeparturesCount === "number") setNext24hDeparturesCount(payload.next24hDeparturesCount);
        if (payload.cachedAt) setCachedAt(payload.cachedAt);
      }
    } catch {}
  };

  const handleRevenueRangeChange = async (days) => {
    setRevenueDays(days);
    try {
      const res = await adminFetch(`/api/admin/analytics/revenue?days=${encodeURIComponent(days)}`);
      const data = await res.json();
      const chartRaw = Array.isArray(data?.data?.chart) ? data.data.chart : [];
      if (res.ok && chartRaw.length > 0) {
        setRawRevenuePoints(
          chartRaw.map((pt) => ({
            label: new Date(pt.date).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }),
            total: Number(pt.total || pt.amount || 0),
            bus: Number(pt.bus || 0),
            pkg: Number(pt.packages || 0),
          }))
        );
      } else if (res.ok) {
        setRawRevenuePoints([]);
      }
    } catch {}
  };

  const handleVolumeRangeChange = async (days) => {
    setVolumeDays(days);
    try {
      const res = await adminFetch(`/api/admin/analytics/bookings?days=${encodeURIComponent(days)}`);
      const data = await res.json();
      const chartRaw = Array.isArray(data?.data?.chart) ? data.data.chart : [];
      if (res.ok) {
        setVolumeChartData(
          chartRaw.map((pt) => ({
            label: new Date(pt.date).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }),
            bus: Number(pt.bus || 0),
            pkg: Number(pt.pkg || 0),
          }))
        );
      }
    } catch {}
  };

  const loadDashboardData = async (forceRefresh = false) => {
    setIsLoading(true);
    setLoadError("");
    try {
      const refreshSuffix = forceRefresh ? "&refresh=1" : "";

      // Batch 1: Core KPIs, Action Required funnel & Recent Bookings
      const statsRes = await adminFetch(buildStatsUrl(kpiRange, customFrom, customTo, forceRefresh));
      const data = await statsRes.json();

      if (!statsRes.ok || !data?.success) {
        throw new Error(data?.message || 'Failed to load dashboard stats.');
      }

      const payload = data.data || data;
      setRawStats(payload.stats || null);
      if (payload.funnel) setFunnel(payload.funnel);
      if (typeof payload.openLeadsCount === "number") setOpenLeadsCount(payload.openLeadsCount);
      if (typeof payload.next24hDeparturesCount === "number") setNext24hDeparturesCount(payload.next24hDeparturesCount);
      if (payload.cachedAt) setCachedAt(payload.cachedAt);

      const rec = Array.isArray(payload.recentBookings) ? payload.recentBookings : [];
      const shapedRecent = rec.map(b => ({
        id: b.id,
        type: b.type || (b.package ? "Package" : "Bus"),
        customer: b.customer || b.user?.name || "Passenger",
        email: b.email || b.user?.email || "",
        route: b.route || (b.trip?.route ? `${b.trip.route.originCity} → ${b.trip.route.destinationCity}` : (b.package?.title || "Intercity Route")),
        date: b.date ? new Date(b.date).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : (b.bookingDate ? new Date(b.bookingDate).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : "Today"),
        amount: typeof b.amount === 'string' && b.amount.startsWith('₹') ? b.amount : `₹${Number(b.amount || b.totalAmount || 0).toLocaleString('en-IN')}`,
        status: b.status,
      }));
      setRecentBookings(shapedRecent);

      // Batch 2: Revenue & Booking Volume overview chart series (2 calls)
      const [revRes, volRes] = await Promise.all([
        adminFetch(`/api/admin/analytics/revenue?days=${encodeURIComponent(revenueDays)}${refreshSuffix}`),
        adminFetch(`/api/admin/analytics/bookings?days=${encodeURIComponent(volumeDays)}${refreshSuffix}`),
      ]);
      const [revData, volData] = await Promise.all([
        revRes.json().catch(() => ({})),
        volRes.json().catch(() => ({})),
      ]);

      const analyticsChart = Array.isArray(revData?.data?.chart) ? revData.data.chart : null;
      const revChartRaw = analyticsChart || (Array.isArray(payload.revenueChart) ? payload.revenueChart : []);
      setRawRevenuePoints(
        revChartRaw.map((pt) => ({
          label: new Date(pt.date).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }),
          total: Number(pt.total ?? pt.amount ?? 0),
          bus: Number(pt.bus ?? pt.amount ?? 0),
          pkg: Number(pt.packages ?? 0),
        }))
      );

      const volChartRaw = Array.isArray(volData?.data?.chart) ? volData.data.chart : [];
      setVolumeChartData(
        volChartRaw.map((pt) => ({
          label: new Date(pt.date).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }),
          bus: Number(pt.bus || 0),
          pkg: Number(pt.pkg || 0),
        }))
      );

      // Batch 3: Recent Updates feed (1 call)
      const updatesRes = await adminFetch('/api/admin/dashboard/notifications?limit=10');
      const updatesData = await updatesRes.json().catch(() => ({}));
      if (updatesRes.ok && Array.isArray(updatesData?.data)) {
        setRecentUpdates(updatesData.data);
      }
      if (forceRefresh) {
        showAdminToast("Dashboard refreshed successfully", "success");
      }
    } catch (err) {
      console.error('[Dashboard] Error fetching stats:', err);
      const msg = err?.message || 'Unable to load dashboard data from server.';
      setLoadError(msg);
      if (forceRefresh) {
        showAdminToast(msg, "error");
      }
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadDashboardData(false);
  }, []);

  const revenueChartData = rawRevenuePoints.map((pt) => ({
    label: pt.label,
    value: channelMode === "bus" ? pt.bus : channelMode === "package" ? pt.pkg : pt.total,
  }));

  const busRevenueTotal = rawRevenuePoints.reduce((s, p) => s + Number(p.bus || 0), 0);
  const pkgRevenueTotal = rawRevenuePoints.reduce((s, p) => s + Number(p.pkg || 0), 0);

  const displayedRevenue =
    channelMode === "bus"
      ? (rawStats?.busRevenue ?? busRevenueTotal)
      : channelMode === "package"
      ? (rawStats?.packageRevenue ?? pkgRevenueTotal)
      : (rawStats?.totalRevenue ?? (busRevenueTotal + pkgRevenueTotal));

  const displayedBookings =
    channelMode === "bus"
      ? (rawStats?.busBookings ?? 0)
      : channelMode === "package"
      ? (rawStats?.packageBookings ?? 0)
      : (rawStats?.totalBookings ?? 0);

  const avgOrderValue =
    rawStats?.confirmedBookings > 0
      ? Math.round(Number(displayedRevenue || 0) / Number(rawStats.confirmedBookings))
      : 0;

  const revTrend = computeSeriesTrend(revenueChartData.map((p) => p.value));
  const volTrend = computeSeriesTrend(
    volumeChartData.map((v) =>
      channelMode === "bus" ? v.bus : channelMode === "package" ? v.pkg : v.bus + v.pkg
    )
  );

  const sparkVals = revenueChartData.length >= 2
    ? revenueChartData.map((p) => p.value)
    : [0, Number(displayedRevenue || 0)];

  const rangeLabelMap = {
    lifetime: "Lifetime",
    "1d": "Today",
    "7d": "Last 7 Days",
    "30d": "Last 30 Days",
    "90d": "Last 90 Days",
    custom:
      customFrom && customTo
        ? `${formatShortDate(customFrom)} – ${formatShortDate(customTo)}`
        : customFrom
        ? `From ${formatShortDate(customFrom)}`
        : customTo
        ? `Until ${formatShortDate(customTo)}`
        : "Custom Range",
  };

  const kpis = INITIAL_KPIS.map((k) => {
    if (!rawStats) return k;
    if (k.id === "revenue") {
      return {
        ...k,
        value: `₹${Number(displayedRevenue || 0).toLocaleString("en-IN")}`,
        unit: "",
        topRight: avgOrderValue > 0 ? `Avg ₹${avgOrderValue.toLocaleString("en-IN")} / booking` : "",
        change: revTrend ? revTrend.label : "Live",
        up: revTrend ? revTrend.up : true,
        comparison: rangeLabelMap[kpiRange] || "confirmed",
        footer: `Bus: ₹${Number(rawStats.busRevenue || 0).toLocaleString("en-IN")} • Packages: ₹${Number(rawStats.packageRevenue || 0).toLocaleString("en-IN")}`,
        sparkData: sparkVals,
      };
    }
    if (k.id === "bookings") {
      return {
        ...k,
        value: Number(displayedBookings || 0).toLocaleString("en-IN"),
        unit: "Bookings",
        topRight: "",
        change: volTrend ? volTrend.label : "Live",
        up: volTrend ? volTrend.up : true,
        comparison: rangeLabelMap[kpiRange] || "all channels",
        footer: `${rawStats.busBookings || 0} Bus • ${rawStats.packageBookings || 0} Packages`,
        sparkData: [0, rawStats.busBookings || 0, rawStats.packageBookings || 0, rawStats.totalBookings || 0],
      };
    }
    if (k.id === "trips") {
      return {
        ...k,
        value: String(rawStats.activeTrips || 0),
        unit: "Trips Live",
        topRight: "",
        comparison: "Scheduled",
        footer: `${next24hDeparturesCount} departing in 24 hours`,
        sparkData: [0, rawStats.activeTrips || 0],
      };
    }
    if (k.id === "users") {
      return {
        ...k,
        value: Number(rawStats.totalUsers || 0).toLocaleString("en-IN"),
        unit: "Users",
        topRight: "",
        comparison: "registered",
        footer: "Live customer accounts",
        sparkData: [0, rawStats.totalUsers || 0],
      };
    }
    return k;
  });

  const handleExportCsv = () => {
    const rows = [
      ["Metric", "Value", "Range"],
      ["Total Revenue", `INR ${displayedRevenue}`, rangeLabelMap[kpiRange] || kpiRange],
      ["Avg Order Value", `INR ${avgOrderValue}`, rangeLabelMap[kpiRange] || kpiRange],
      ["Total Bookings", displayedBookings, rangeLabelMap[kpiRange] || kpiRange],
      ["Active Trips", rawStats?.activeTrips ?? 0, rangeLabelMap[kpiRange] || kpiRange],
      ["Registered Users", rawStats?.totalUsers ?? 0, rangeLabelMap[kpiRange] || kpiRange],
      ["Confirmed Funnel", funnel.confirmed, rangeLabelMap[kpiRange] || kpiRange],
      ["Failed/Cancelled Funnel", funnel.failed, rangeLabelMap[kpiRange] || kpiRange],
      [],
      ["Date", "Revenue (INR)"],
      ...revenueChartData.map((r) => [r.label, r.value]),
    ];
    const csv = rows.map((r) => r.map((c) => `"${String(c ?? "").replace(/"/g, '""')}"`).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `vedantabus-dashboard-${kpiRange}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const filteredRecentBookings = recentBookings.filter((b) => {
    if (channelMode === "bus") return b.type === "Bus";
    if (channelMode === "package") return b.type === "Package";
    return true;
  });

  const activeTopSource = topTab === "packages" ? topPackages : topRoutes;
  const sortedTop = [...activeTopSource]
    .sort((a, b) => (routeSort === "revenue" ? b.revenue - a.revenue : b.bookings - a.bookings))
    .slice(0, 5);
  const totalTopMetric = sortedTop.reduce((s, r) => s + (routeSort === "revenue" ? r.revenue : r.bookings), 0) || 1;
  const formattedTop = sortedTop.map((r, idx) => ({
    rank: idx + 1,
    name: r.name,
    bookings: r.bookings,
    revenue: r.revenue,
    percentage: Math.round(((routeSort === "revenue" ? r.revenue : r.bookings) / totalTopMetric) * 100),
  }));

  const funnelTotal = funnel.confirmed + funnel.failed + funnel.refunded;
  const funnelSuccessRate = funnelTotal > 0 ? Math.round((funnel.confirmed / funnelTotal) * 100) : 0;

  return (
    <AdminShell>
      {/* -- Greeting row -- */}
      <div className="dashboard-header-row" style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", marginBottom: "1.25rem", gap: "0.75rem", flexWrap: "wrap" }}>
        <div className="dashboard-greeting-text">
          <p className="dashboard-greeting-sub" style={{ fontSize: "0.875rem", color: "#64748B", marginBottom: 2 }}>{greeting}</p>
          <h1 className="dashboard-title" style={{ fontFamily: "var(--font-inter, 'Inter', sans-serif)", fontSize: "1.875rem", fontWeight: 700, color: "#0F172A", lineHeight: 1.15, margin: "0 0 0.25rem" }}>
            Welcome back, Admin!
          </h1>
          <p className="dashboard-subtitle" style={{ fontSize: "0.875rem", color: "#94A3B8" }}>
            Here&apos;s what&apos;s happening with your operations today.
            {cachedAt && <span style={{ marginLeft: 8, fontSize: "0.75rem", color: "#64748B" }}>• Updated {formatRelativeTime(cachedAt)}</span>}
          </p>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap", justifyContent: "flex-end" }}>
          <select
            value={channelMode}
            onChange={(e) => setChannelMode(e.target.value)}
            aria-label="Filter dashboard analytics by channel"
            style={{
              padding: "0.45rem 0.75rem",
              borderRadius: 8,
              border: "1px solid #E2E8F0",
              backgroundColor: "#fff",
              color: "#0F172A",
              fontSize: "0.8125rem",
              fontWeight: 600,
              cursor: "pointer",
              outline: "none",
            }}
          >
            <option value="combined">Bus &amp; Packages</option>
            <option value="bus">Bus Bookings</option>
            <option value="package">Packages</option>
          </select>

          {/* Clickable Date Badge -> Single-line Global KPI Range Popover */}
          <div ref={dateMenuRef} style={{ position: "relative" }}>
            <button
              type="button"
              onClick={() => setDateMenuOpen((prev) => !prev)}
              className="dashboard-date-badge"
              style={{ cursor: "pointer", textAlign: "left", padding: "0.45rem 0.75rem" }}
              title="Click to choose date range"
            >
              <span className="material-symbols-outlined dashboard-date-icon">calendar_today</span>
              <div className="dashboard-date-content">
                <div className="dashboard-date-text" style={{ whiteSpace: "nowrap" }}>
                  {rangeLabelMap[kpiRange] || "Lifetime"}
                </div>
              </div>
            </button>

            {dateMenuOpen && (
              <div style={{
                position: "absolute", top: "calc(100% + 8px)", right: 0, width: 270,
                backgroundColor: "#FFFFFF", borderRadius: 12, padding: "0.75rem",
                boxShadow: "0 15px 30px -5px rgba(0,0,0,0.15), 0 0 0 1px rgba(0,0,0,0.06)",
                border: "1px solid #E2E8F0", zIndex: 40,
              }}>
                <div style={{ fontSize: "0.7rem", fontWeight: 700, color: "#94A3B8", textTransform: "uppercase", marginBottom: 6 }}>
                  Choose Date Range
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.35rem", marginBottom: "0.625rem" }}>
                  {[
                    { id: "lifetime", label: "Lifetime" },
                    { id: "1d", label: "Today (1D)" },
                    { id: "7d", label: "Last 7 Days" },
                    { id: "30d", label: "Last 30 Days" },
                    { id: "90d", label: "Last 90 Days" },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => handleKpiRangeSelect(opt.id)}
                      style={{
                        padding: "0.4rem 0.5rem", borderRadius: 6, fontSize: "0.75rem", fontWeight: 600,
                        border: kpiRange === opt.id ? "1px solid #B91C1C" : "1px solid #E2E8F0",
                        backgroundColor: kpiRange === opt.id ? "#FEF2F2" : "#FFFFFF",
                        color: kpiRange === opt.id ? "#B91C1C" : "#334155",
                        cursor: "pointer",
                      }}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                <div style={{ borderTop: "1px solid #F1F5F9", paddingTop: "0.5rem" }}>
                  <div style={{ fontSize: "0.7rem", fontWeight: 600, color: "#64748B", marginBottom: 4 }}>Custom Range</div>
                  <div style={{ display: "flex", gap: "0.35rem", marginBottom: "0.4rem" }}>
                    <input
                      type="date"
                      value={customFrom}
                      onChange={(e) => setCustomFrom(e.target.value)}
                      style={{ flex: 1, fontSize: "0.7rem", padding: "0.3rem", border: "1px solid #E2E8F0", borderRadius: 6 }}
                    />
                    <input
                      type="date"
                      value={customTo}
                      onChange={(e) => setCustomTo(e.target.value)}
                      style={{ flex: 1, fontSize: "0.7rem", padding: "0.3rem", border: "1px solid #E2E8F0", borderRadius: 6 }}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      handleKpiRangeSelect("custom", customFrom, customTo);
                      setDateMenuOpen(false);
                    }}
                    disabled={!customFrom && !customTo}
                    style={{
                      width: "100%", padding: "0.375rem", borderRadius: 6, border: "none",
                      backgroundColor: "#0F172A", color: "#fff", fontSize: "0.75rem", fontWeight: 600,
                      cursor: customFrom || customTo ? "pointer" : "not-allowed", opacity: customFrom || customTo ? 1 : 0.5,
                    }}
                  >
                    Apply Custom Range
                  </button>
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={handleExportCsv}
            style={{
              display: "inline-flex", alignItems: "center", gap: "0.35rem",
              padding: "0.45rem 0.75rem", borderRadius: 8, fontSize: "0.8125rem", fontWeight: 600,
              backgroundColor: "#FFFFFF", color: "#334155", border: "1px solid #E2E8F0", cursor: "pointer",
            }}
          >
            <span className="material-symbols-outlined" style={{ fontSize: 16 }}>download</span>
            Export CSV
          </button>

          <button
            type="button"
            onClick={() => loadDashboardData(true)}
            disabled={isLoading}
            style={{
              display: "inline-flex", alignItems: "center", gap: "0.35rem",
              padding: "0.45rem 0.75rem", borderRadius: 8, fontSize: "0.8125rem", fontWeight: 600,
              backgroundColor: "#FFFFFF", color: "#334155", border: "1px solid #E2E8F0", cursor: "pointer",
            }}
          >
            {isLoading ? "Refreshing..." : "Refresh"}
            <span
              className="material-symbols-outlined"
              style={{ fontSize: 16, animation: isLoading ? "spin 1s linear infinite" : "none" }}
            >
              refresh
            </span>
          </button>
        </div>
      </div>

      {loadError && (
        <div style={{ padding: "0.875rem 1rem", marginBottom: "1rem", borderRadius: 10, backgroundColor: "#FEF2F2", border: "1px solid #FECACA", color: "#B91C1C", fontSize: "0.8125rem", fontWeight: 600 }}>
          {loadError}
        </div>
      )}

      {isLoading && (
        <div style={{
          padding: "0.75rem 1rem", marginBottom: "1rem", borderRadius: 10,
          backgroundColor: "#F8FAFC", border: "1px solid #E2E8F0", color: "#475569",
          fontSize: "0.8125rem", fontWeight: 600, display: "flex", alignItems: "center", gap: "0.5rem",
        }}>
          <span
            className="material-symbols-outlined"
            style={{ fontSize: 17, color: "#B91C1C", animation: "spin 1s linear infinite" }}
          >
            progress_activity
          </span>
          <span>Loading live dashboard metrics...</span>
        </div>
      )}

      {/* -- KPI Cards (Reference 3 style) -- */}
      <div className="dashboard-kpi-grid" style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: "1rem", marginBottom: "1.25rem" }}>
        {kpis.map((k) => (
          <div key={k.id} className="dashboard-kpi-card" style={{
            background: "#fff", borderRadius: 12,
            padding: "1rem 1.125rem",
            boxShadow: "0 1px 4px rgba(0,0,0,0.07)",
            border: "1px solid #E2E8F0",
            display: "flex", flexDirection: "column", justifyContent: "space-between",
          }}>
            <div>
              {/* Top row: icon + label on left, optional sub-metric on right */}
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.35rem", marginBottom: "0.5rem" }}>
                <div style={{ display: "flex", alignItems: "center", gap: "0.375rem", minWidth: 0 }}>
                  <span className="material-symbols-outlined" style={{ fontSize: 16, color: k.iconColor }}>{k.icon}</span>
                  <span className="kpi-label" style={{ fontSize: "0.75rem", color: "#475569", fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{k.label}</span>
                </div>
                {k.topRight && (
                  <span style={{ fontSize: "0.6875rem", color: "#64748B", fontWeight: 500, whiteSpace: "nowrap" }}>{k.topRight}</span>
                )}
              </div>

              {/* Middle row: value + trend pill on left, sparkline on right */}
              <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: "0.5rem" }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ display: "flex", alignItems: "baseline", gap: "0.3rem", flexWrap: "wrap" }}>
                    <span className="kpi-value" style={{ fontSize: "1.4375rem", fontWeight: 800, color: "#0F172A", lineHeight: 1.1, letterSpacing: "-0.02em" }}>{k.value}</span>
                    {k.unit && <span style={{ fontSize: "0.75rem", fontWeight: 600, color: "#475569" }}>{k.unit}</span>}
                  </div>
                  <div className="kpi-trend" style={{ marginTop: "0.45rem", display: "flex", alignItems: "center", gap: "0.35rem", flexWrap: "wrap" }}>
                    <span style={{
                      display: "inline-flex", alignItems: "center", gap: "0.15rem",
                      padding: "0.15rem 0.45rem", borderRadius: 6, fontSize: "0.6875rem", fontWeight: 700,
                      backgroundColor: k.up ? "#DCFCE7" : "#FEE2E2",
                      color: k.up ? "#166534" : "#991B1B",
                    }}>
                      {k.change} {k.up ? "↑" : "↓"}
                    </span>
                    <span className="kpi-comparison" style={{ fontSize: "0.7rem", color: "#64748B" }}>{k.comparison}</span>
                  </div>
                </div>
                <div className="kpi-sparkline" style={{ flexShrink: 0 }}>
                  <Sparkline data={k.sparkData} color={k.sparkColor} id={k.id} />
                </div>
              </div>
            </div>

            {k.footer && (
              <div style={{ marginTop: "0.625rem", paddingTop: "0.5rem", borderTop: "1px solid #F1F5F9", fontSize: "0.7rem", color: "#64748B", fontWeight: 500 }}>
                {k.footer}
              </div>
            )}
          </div>
        ))}
      </div>

      {/* -- Charts & Action Row (2.5 : 1.5 ratio -> 5fr : 3fr) -- */}
      <div className="dashboard-charts-grid" style={{ display: "grid", gridTemplateColumns: "5fr 3fr", gap: "1rem", marginBottom: "1.25rem", alignItems: "stretch" }}>
        {/* Left (2.5 width): Revenue & Booking Volume Overview (Reference 4) */}
        <div className="dashboard-chart-card" style={{ background: "#fff", borderRadius: 12, padding: "1.125rem 1.25rem", boxShadow: "0 1px 4px rgba(0,0,0,0.07)", border: "1px solid #E2E8F0", minWidth: 0 }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "0.75rem", gap: "0.5rem", flexWrap: "wrap" }}>
            <span className="chart-title" style={{ fontWeight: 700, fontSize: "0.9375rem", color: "#0F172A" }}>
              Revenue &amp; Booking Volume Overview
            </span>
            <div style={{ display: "flex", backgroundColor: "#F1F5F9", padding: 3, borderRadius: 8 }}>
              {[
                { id: "revenue", label: "Revenue (₹)" },
                { id: "count", label: "Booking Count" },
                { id: "packages", label: "Packages" },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setOverviewTab(t.id)}
                  style={{
                    padding: "0.25rem 0.6rem", borderRadius: 6, border: "none", fontSize: "0.72rem", fontWeight: 600, cursor: "pointer",
                    backgroundColor: overviewTab === t.id ? "#FFFFFF" : "transparent",
                    color: overviewTab === t.id ? "#0F172A" : "#64748B",
                    boxShadow: overviewTab === t.id ? "0 1px 2px rgba(0,0,0,0.06)" : "none",
                  }}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>
          <CombinedOverviewChart
            revenuePoints={rawRevenuePoints}
            volumePoints={volumeChartData}
            tab={overviewTab}
            channelMode={channelMode}
          />
        </div>

        {/* Right (1.5 width): Action Required + Payment Funnel */}
        <div className="dashboard-chart-card" style={{ background: "#fff", borderRadius: 12, padding: "1.25rem", boxShadow: "0 1px 4px rgba(0,0,0,0.07)", border: "1px solid #E2E8F0", display: "flex", flexDirection: "column", justifyContent: "space-between", minWidth: 0 }}>
          <div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "0.875rem", gap: "0.5rem" }}>
              <span style={{ fontWeight: 700, fontSize: "1rem", color: "#0F172A" }}>Action Required</span>
              <span style={{
                padding: "0.2rem 0.6rem", borderRadius: 999, fontSize: "0.7rem", fontWeight: 700,
                backgroundColor: funnel.failedToday > 0 ? "#FEE2E2" : "#DCFCE7",
                color: funnel.failedToday > 0 ? "#B91C1C" : "#166534",
                whiteSpace: "nowrap",
              }}>
                {funnel.failedToday > 0 ? `${funnel.failedToday} urgent today` : "All clear"}
              </span>
            </div>

            <div style={{ display: "flex", flexDirection: "column" }}>
              {[
                {
                  count: funnel.failed,
                  color: "#DC2626",
                  bg: "#FEE2E2",
                  title: "Failed or cancelled",
                  sub: `${funnel.failedToday} failed today`,
                  btn: "Follow up →",
                  href: "/payments",
                  highlightBtn: funnel.failedToday > 0,
                },
                {
                  count: openLeadsCount,
                  color: "#D97706",
                  bg: "#FEF3C7",
                  title: "Open leads",
                  sub: "Waiting for a reply",
                  btn: "Open inbox →",
                  href: "/support",
                  highlightBtn: false,
                },
                {
                  count: next24hDeparturesCount,
                  color: "#2563EB",
                  bg: "#DBEAFE",
                  title: "Departures in 24 hours",
                  sub: "Check bus and driver",
                  btn: "View trips →",
                  href: "/trips",
                  highlightBtn: false,
                },
              ].map((item, idx) => (
                <div key={item.title} style={{
                  display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.75rem",
                  padding: "0.875rem 0",
                  borderTop: idx === 0 ? "1px solid #F1F5F9" : "none",
                  borderBottom: idx < 2 ? "1px solid #F1F5F9" : "none",
                }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "0.75rem", minWidth: 0 }}>
                    <div style={{
                      width: 36, height: 36, borderRadius: 10, backgroundColor: item.bg,
                      display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0,
                      fontSize: "1rem", fontWeight: 800, color: item.color,
                    }}>
                      {item.count}
                    </div>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: "0.84rem", fontWeight: 700, color: "#0F172A" }}>{item.title}</div>
                      <div style={{ fontSize: "0.72rem", color: "#64748B", marginTop: 1 }}>{item.sub}</div>
                    </div>
                  </div>
                  <Link href={item.href} style={{
                    padding: "0.35rem 0.7rem", borderRadius: 8,
                    border: item.highlightBtn ? "1px solid #FCA5A5" : "1px solid #E2E8F0",
                    backgroundColor: item.highlightBtn ? "#FEF2F2" : "#FFFFFF",
                    color: item.highlightBtn ? "#B91C1C" : "#334155",
                    fontSize: "0.72rem", fontWeight: 600,
                    textDecoration: "none", whiteSpace: "nowrap", flexShrink: 0,
                  }}>
                    {item.btn}
                  </Link>
                </div>
              ))}
            </div>
          </div>

          {/* Payment Funnel Box */}
          <div style={{
            marginTop: "0.875rem", padding: "0.875rem 1rem",
            backgroundColor: "#F8FAFC", borderRadius: 10, border: "1px solid #F1F5F9",
          }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "0.55rem" }}>
              <span style={{ fontSize: "0.8125rem", fontWeight: 700, color: "#0F172A" }}>Payment Funnel</span>
              <span style={{
                padding: "0.15rem 0.55rem", borderRadius: 999, fontSize: "0.7rem", fontWeight: 700,
                backgroundColor: "#DCFCE7", color: "#166534",
              }}>
                {funnelSuccessRate}% Paid
              </span>
            </div>
            <div style={{ height: 12, backgroundColor: "#FCA5A5", borderRadius: 999, overflow: "hidden", marginBottom: "0.625rem" }}>
              <div style={{ width: `${funnelSuccessRate}%`, height: "100%", backgroundColor: "#10B981", borderRadius: 999 }} />
            </div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: "0.75rem", color: "#475569", gap: "0.5rem", flexWrap: "wrap" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                  <span style={{ width: 7, height: 7, borderRadius: "50%", backgroundColor: "#10B981" }} />
                  <strong>{funnel.confirmed}</strong> Confirmed
                </span>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                  <span style={{ width: 7, height: 7, borderRadius: "50%", backgroundColor: "#F87171" }} />
                  <strong>{funnel.failed}</strong> Failed
                </span>
              </div>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                <span style={{ width: 7, height: 7, borderRadius: "50%", backgroundColor: "#64748B" }} />
                <strong>{funnel.refunded}</strong> Refunded
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* -- Recent Bookings -- */}
      <div style={{ background: "#fff", borderRadius: 12, boxShadow: "0 1px 4px rgba(0,0,0,0.07)", border: "1px solid #F1F5F9", overflow: "hidden" }}>
        {/* Header */}
        <div style={{ padding: "1rem 1.25rem", display: "flex", alignItems: "center", justifyContent: "space-between", borderBottom: "1px solid #F1F5F9" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
            <span className="material-symbols-outlined" style={{ fontSize: 20, color: "#B91C1C" }}>receipt_long</span>
            <div>
              <div style={{ fontWeight: 600, fontSize: "0.9375rem", color: "#0F172A" }}>Recent Bookings</div>
              <div style={{ fontSize: "0.75rem", color: "#94A3B8" }}>Latest bus and package bookings across all channels</div>
            </div>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
            <button
              onClick={() => loadDashboardData(true)}
              disabled={isLoading}
              style={{
                display: "flex", alignItems: "center", gap: "0.3rem",
                padding: "0.35rem 0.65rem", borderRadius: 6,
                border: "1px solid #E2E8F0", background: "#fff",
                color: "#475569", fontSize: "0.75rem", fontWeight: 600,
                cursor: "pointer", transition: "all 150ms"
              }}
              onMouseEnter={e => e.currentTarget.style.backgroundColor = "#F8FAFC"}
              onMouseLeave={e => e.currentTarget.style.backgroundColor = "#fff"}
            >
              <span className="material-symbols-outlined" style={{ fontSize: 15, animation: isLoading ? "spin 1s linear infinite" : "none" }}>refresh</span>
              {isLoading ? "Refreshing..." : "Refresh"}
            </button>
            <Link href="/payments" style={{
              display: "flex", alignItems: "center", gap: "0.25rem",
              fontSize: "0.8125rem", fontWeight: 600, color: "#0F766E",
              textDecoration: "none",
            }}>
              All Payments
              <span className="material-symbols-outlined" style={{ fontSize: 16 }}>payments</span>
            </Link>
            <Link href="/bookings" style={{
              display: "flex", alignItems: "center", gap: "0.25rem",
              fontSize: "0.8125rem", fontWeight: 600, color: "#B91C1C",
              textDecoration: "none",
            }}>
              View Bus Bookings
              <span className="material-symbols-outlined" style={{ fontSize: 16 }}>arrow_forward</span>
            </Link>
          </div>
        </div>

        {/* Table */}
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead>
              <tr style={{ backgroundColor: "#F8FAFC" }}>
                {["BOOKING ID", "TYPE", "CUSTOMER", "ROUTE / PACKAGE", "TRAVEL DATE", "AMOUNT", "STATUS", "ACTIONS"].map((h) => (
                  <th key={h} style={{
                    padding: "0.625rem 1rem", textAlign: "left",
                    fontSize: "0.7rem", fontWeight: 600, letterSpacing: "0.06em",
                    color: "#94A3B8", textTransform: "uppercase",
                    borderBottom: "1px solid #F1F5F9",
                  }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filteredRecentBookings.map((b, idx) => (
                <tr key={`${b.id}-${idx}`} style={{ borderBottom: idx < filteredRecentBookings.length - 1 ? "1px solid #F8FAFC" : "none" }}>
                  <td style={{ padding: "0.875rem 1rem" }}>
                    <Link
                      href={b.type === "Package" ? `/package-bookings?id=${encodeURIComponent(b.id)}` : `/bookings?id=${encodeURIComponent(b.id)}`}
                      prefetch={false}
                      style={{ color: "#B91C1C", fontWeight: 600, fontSize: "0.8125rem", textDecoration: "none" }}
                    >
                      {b.id}
                    </Link>
                  </td>
                  <td style={{ padding: "0.875rem 1rem" }}>
                    {b.type === "Bus" ? (
                      <span style={{ display: "inline-flex", alignItems: "center", gap: "0.25rem", padding: "0.2rem 0.5rem", borderRadius: 4, backgroundColor: "#FEE2E2", color: "#991B1B", fontSize: "0.75rem", fontWeight: 600 }}>
                        <span className="material-symbols-outlined" style={{ fontSize: 12 }}>directions_bus</span>Bus
                      </span>
                    ) : (
                      <span style={{ display: "inline-flex", alignItems: "center", gap: "0.25rem", padding: "0.2rem 0.5rem", borderRadius: 4, backgroundColor: "#CCFBF1", color: "#134E4A", fontSize: "0.75rem", fontWeight: 600 }}>
                        <span className="material-symbols-outlined" style={{ fontSize: 12 }}>luggage</span>Package
                      </span>
                    )}
                  </td>
                  <td style={{ padding: "0.875rem 1rem" }}>
                    <div style={{ fontWeight: 500, fontSize: "0.875rem", color: "#0F172A" }}>{b.customer}</div>
                    <div style={{ fontSize: "0.75rem", color: "#94A3B8" }}>{b.email}</div>
                  </td>
                  <td style={{ padding: "0.875rem 1rem", fontSize: "0.875rem", color: "#475569" }}>{b.route}</td>
                  <td style={{ padding: "0.875rem 1rem", fontSize: "0.875rem", color: "#64748B" }}>{b.date}</td>
                  <td style={{ padding: "0.875rem 1rem", fontSize: "0.875rem", fontWeight: 600, color: "#0F172A" }}>{b.amount}</td>
                  <td style={{ padding: "0.875rem 1rem" }}><StatusBadge status={b.status} /></td>
                  <td style={{ padding: "0.875rem 1rem" }}>
                    <div style={{ display: "flex", gap: "0.25rem" }}>
                      <Link
                        href={b.type === "Package" ? `/package-bookings?id=${encodeURIComponent(b.id)}` : `/bookings?id=${encodeURIComponent(b.id)}`}
                        prefetch={false}
                        title="View booking details"
                        style={{ padding: 4, color: "#64748B", borderRadius: 6, display: "inline-flex", textDecoration: "none" }}
                      >
                        <span className="material-symbols-outlined" style={{ fontSize: 17 }}>visibility</span>
                      </Link>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      {/* -- Recent Updates (5–10 latest events: Bookings, Failed Payments, Leads) -- */}
      <div style={{ background: "#fff", borderRadius: 12, boxShadow: "0 1px 4px rgba(0,0,0,0.07)", border: "1px solid #F1F5F9", padding: "1.125rem 1.25rem", marginTop: "1.25rem" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "0.875rem", flexWrap: "wrap", gap: "0.5rem" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "0.625rem" }}>
            <div style={{ width: 34, height: 34, borderRadius: "50%", backgroundColor: "#FEF2F2", display: "flex", alignItems: "center", justifyContent: "center" }}>
              <span className="material-symbols-outlined" style={{ fontSize: 18, color: "#B91C1C" }}>notifications_active</span>
            </div>
            <div>
              <h3 style={{ margin: 0, fontSize: "0.9375rem", fontWeight: 700, color: "#0F172A" }}>Recent Updates</h3>
              <div style={{ fontSize: "0.75rem", color: "#94A3B8" }}>Latest {recentUpdates.length} platform events across bookings, failed payments &amp; leads</div>
            </div>
          </div>
          <Link href="/payments" style={{ fontSize: "0.75rem", fontWeight: 600, color: "#B91C1C", textDecoration: "none" }}>
            View All Activity →
          </Link>
        </div>

        {recentUpdates.length === 0 ? (
          <div style={{ padding: "1.25rem", textAlign: "center", color: "#94A3B8", fontSize: "0.8125rem" }}>
            No recent updates available yet.
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column" }}>
            {recentUpdates.map((u, idx) => (
              <Link
                key={u.id}
                href={u.href || "/dashboard"}
                style={{
                  display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.75rem",
                  padding: "0.65rem 0.5rem", textDecoration: "none",
                  borderBottom: idx < recentUpdates.length - 1 ? "1px solid #F1F5F9" : "none",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: "0.625rem", minWidth: 0, flex: 1 }}>
                  <div style={{
                    width: 30, height: 30, borderRadius: "50%", flexShrink: 0,
                    backgroundColor: `${u.color}15`, display: "flex", alignItems: "center", justifyContent: "center",
                  }}>
                    <span className="material-symbols-outlined" style={{ fontSize: 16, color: u.color }}>{u.icon}</span>
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: "0.8125rem", fontWeight: 600, color: "#0F172A" }}>{u.title}</div>
                    <div style={{ fontSize: "0.75rem", color: "#64748B", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{u.desc}</div>
                  </div>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: "0.625rem", flexShrink: 0 }}>
                  {typeof u.amount === "number" && (
                    <span style={{ fontSize: "0.8125rem", fontWeight: 700, color: "#0F172A" }}>
                      ₹{u.amount.toLocaleString("en-IN")}
                    </span>
                  )}
                  <StatusBadge status={u.status || "New"} />
                  <span style={{ fontSize: "0.7rem", color: "#94A3B8", minWidth: 48, textAlign: "right" }}>
                    {formatRelativeTime(u.createdAt)}
                  </span>
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>
    </AdminShell>
  );
}
