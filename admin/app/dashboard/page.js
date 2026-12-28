"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import AdminShell from "@/components/layout/AdminShell";
import { adminFetch } from "@/lib/api";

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

function RevenueChart({ data }) {
  const [hoverIndex, setHoverIndex] = useState(null);

  if (!Array.isArray(data) || data.length === 0) {
    return (
      <div style={{ height: 200, display: "flex", alignItems: "center", justifyContent: "center", color: "#94A3B8", fontSize: "0.8125rem" }}>
        No confirmed revenue data for this period.
      </div>
    );
  }

  const VW = 560, VH = 220;
  const pl = 50, pr = 16, pt = 42, pb = 36;
  const cw = VW - pl - pr, ch = VH - pt - pb;
  const maxVal = Math.max(...data.map((d) => d.value), 1000);
  const MAX = Math.ceil(maxVal / 1000) * 1000;

  const x = (i) => (data.length === 1 ? pl + cw / 2 : pl + (i / (data.length - 1)) * cw);
  const y = (v) => pt + ch - (v / MAX) * ch;

  const lineD = data.map((d, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(d.value).toFixed(1)}`).join(" ");
  const areaD = data.length === 1
    ? `${lineD} L${x(0).toFixed(1)},${(pt + ch).toFixed(1)} Z`
    : `${lineD} L${x(data.length - 1).toFixed(1)},${(pt + ch).toFixed(1)} L${x(0).toFixed(1)},${(pt + ch).toFixed(1)} Z`;

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((r) => Math.round(MAX * r));
  const activeItem = hoverIndex !== null && data[hoverIndex] ? data[hoverIndex] : null;

  return (
    <div style={{ position: "relative", width: "100%" }}>
      <svg width="100%" viewBox={`0 0 ${VW} ${VH}`} style={{ overflow: "visible" }}>
        <defs>
          <linearGradient id="rev-area" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#B91C1C" stopOpacity="0.2" />
            <stop offset="100%" stopColor="#B91C1C" stopOpacity="0.02" />
          </linearGradient>
        </defs>

        {/* Gridlines + Y labels */}
        {yTicks.map((v) => (
          <g key={v}>
            <line x1={pl} y1={y(v).toFixed(1)} x2={VW - pr} y2={y(v).toFixed(1)} stroke="#F1F5F9" strokeWidth="1.5" />
            <text x={pl - 6} y={y(v).toFixed(1)} textAnchor="end" dominantBaseline="middle" fontSize="10" fill="#94A3B8">
              {v === 0 ? "₹0" : `₹${v / 100000}L`}
            </text>
          </g>
        ))}

        {/* X labels */}
        {data.map((d, i) => (
          <text key={i} x={x(i).toFixed(1)} y={VH - 8} textAnchor="middle" fontSize="9.5" fill="#94A3B8">{d.label}</text>
        ))}

        {/* Area */}
        <path d={areaD} fill="url(#rev-area)" />

        {/* Line */}
        <path d={lineD} fill="none" stroke="#B91C1C" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />

        {/* Dots & Hover Columns */}
        {data.map((d, i) => (
          <g key={i}>
            <circle
              cx={x(i).toFixed(1)}
              cy={y(d.value).toFixed(1)}
              r={hoverIndex === i ? 5.5 : 3.5}
              fill="#B91C1C"
              stroke="#fff"
              strokeWidth={hoverIndex === i ? 2 : 1.5}
            />
            <rect
              x={x(i) - (cw / data.length) / 2}
              y={pt}
              width={cw / data.length}
              height={ch}
              fill="transparent"
              style={{ cursor: "pointer" }}
              onMouseEnter={() => setHoverIndex(i)}
            />
          </g>
        ))}

        {/* Hover dashed vertical line */}
        {hoverIndex !== null && (
          <line
            x1={x(hoverIndex).toFixed(1)} y1={pt}
            x2={x(hoverIndex).toFixed(1)} y2={pt + ch}
            stroke="#94A3B8" strokeWidth="1" strokeDasharray="4,3"
          />
        )}

        {/* Hover Tooltip Box on SVG */}
        {hoverIndex !== null && activeItem && (
          <g>
            <rect
              x={(x(hoverIndex) - 45).toFixed(1)}
              y={(Math.max(pt - 25, y(activeItem.value) - 44)).toFixed(1)}
              width="90"
              height="36"
              rx="6"
              fill="#0F172A"
              filter="drop-shadow(0 2px 4px rgba(0,0,0,0.15))"
            />
            <text
              x={x(hoverIndex).toFixed(1)}
              y={(Math.max(pt - 25, y(activeItem.value) - 44) + 16).toFixed(1)}
              textAnchor="middle"
              fontSize="11"
              fill="#FFFFFF"
              fontWeight="700"
            >
              ₹{activeItem.value.toLocaleString('en-IN')}
            </text>
            <text
              x={x(hoverIndex).toFixed(1)}
              y={(Math.max(pt - 25, y(activeItem.value) - 44) + 29).toFixed(1)}
              textAnchor="middle"
              fontSize="9"
              fill="#94A3B8"
            >
              {activeItem.label}
            </text>
          </g>
        )}
      </svg>
    </div>
  );
}

// -- Booking Volume Chart -------------------------------------------------------

function BookingVolumeChart({ data, channelMode = "combined" }) {
  const [hoverIdx, setHoverIdx] = useState(null);

  if (!Array.isArray(data) || data.length === 0) {
    return (
      <div style={{ height: 200, display: "flex", alignItems: "center", justifyContent: "center", color: "#94A3B8", fontSize: "0.8125rem" }}>
        No booking volume data for this period.
      </div>
    );
  }

  const VW = 500, VH = 210;
  const pl = 34, pr = 10, pt = 16, pb = 34;
  const cw = VW - pl - pr, ch = VH - pt - pb;
  const maxCount = Math.max(...data.flatMap((d) => [d.bus, d.pkg]), 4);
  const MAX = Math.ceil(maxCount / 4) * 4;
  const n = data.length;
  const groupW = cw / n;
  const barW = Math.min(18, groupW * 0.3);

  const yS = (v) => pt + ch - (v / MAX) * ch;
  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((r) => Math.round(MAX * r));

  return (
    <div style={{ position: "relative", width: "100%" }}>
      <svg width="100%" viewBox={`0 0 ${VW} ${VH}`}>
        {/* Gridlines + Y labels */}
        {yTicks.map((v) => (
          <g key={v}>
            <line x1={pl} y1={yS(v).toFixed(1)} x2={VW - pr} y2={yS(v).toFixed(1)} stroke="#F1F5F9" strokeWidth="1.5" />
            <text x={pl - 4} y={yS(v).toFixed(1)} textAnchor="end" dominantBaseline="middle" fontSize="9.5" fill="#94A3B8">{v}</text>
          </g>
        ))}

        {/* Bars */}
        {data.map((d, i) => {
          const cx = pl + i * groupW + groupW / 2;
          const bx = channelMode === "combined" ? cx - barW - 1 : cx - barW / 2;
          const px = channelMode === "combined" ? cx + 1 : cx - barW / 2;
          const busH = (d.bus / MAX) * ch;
          const pkgH = (d.pkg / MAX) * ch;
          const isHovered = hoverIdx === i;

          return (
            <g
              key={i}
              onMouseEnter={() => setHoverIdx(i)}
              onMouseLeave={() => setHoverIdx(null)}
              style={{ cursor: "pointer" }}
            >
              {(channelMode === "combined" || channelMode === "bus") && (
                <rect
                  x={bx.toFixed(1)}
                  y={yS(d.bus).toFixed(1)}
                  width={barW.toFixed(1)}
                  height={busH.toFixed(1)}
                  fill={isHovered ? "#DC2626" : "#B91C1C"}
                  rx="2"
                  opacity={isHovered ? 1 : 0.9}
                />
              )}
              {(channelMode === "combined" || channelMode === "package") && (
                <rect
                  x={px.toFixed(1)}
                  y={yS(d.pkg).toFixed(1)}
                  width={barW.toFixed(1)}
                  height={pkgH.toFixed(1)}
                  fill={isHovered ? "#0F766E" : "#0D9488"}
                  rx="2"
                  opacity={isHovered ? 1 : 0.9}
                />
              )}
              <text x={cx.toFixed(1)} y={VH - 6} textAnchor="middle" fontSize="8.5" fill="#94A3B8">{d.label}</text>

              {/* Hover catcher */}
              <rect
                x={cx - groupW / 2}
                y={pt}
                width={groupW}
                height={ch}
                fill="transparent"
              />
            </g>
          );
        })}
      </svg>

      {/* Floating tooltip */}
      {hoverIdx !== null && (
        <div style={{
          position: "absolute",
          top: -10,
          left: `${((hoverIdx * groupW + pl + groupW / 2) / VW) * 100}%`,
          transform: "translateX(-50%)",
          backgroundColor: "#0F172A",
          color: "#fff",
          borderRadius: 6,
          padding: "0.3rem 0.55rem",
          fontSize: "0.6875rem",
          pointerEvents: "none",
          whiteSpace: "nowrap",
          zIndex: 10,
          boxShadow: "0 4px 6px rgba(0,0,0,0.15)"
        }}>
          <div><strong>{data[hoverIdx].label}</strong></div>
          {(channelMode === "combined" || channelMode === "bus") && (
            <div style={{ color: "#FCA5A5" }}>Bus: {data[hoverIdx].bus}</div>
          )}
          {(channelMode === "combined" || channelMode === "package") && (
            <div style={{ color: "#5EEAD4" }}>Packages: {data[hoverIdx].pkg}</div>
          )}
        </div>
      )}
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
  const [rawStats, setRawStats] = useState(null);
  const [recentBookings, setRecentBookings] = useState([]);
  const [rawRevenuePoints, setRawRevenuePoints] = useState([]);
  const [revenueDays, setRevenueDays] = useState(30);
  const [volumeChartData, setVolumeChartData] = useState([]);
  const [topRoutes, setTopRoutes] = useState([]);
  const [routeSort, setRouteSort] = useState("bookings");
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState("");

  const handleRevenueRangeChange = async (days) => {
    setRevenueDays(days);
    try {
      const res = await adminFetch(`/api/admin/analytics/revenue?days=${days}`);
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

  const loadDashboardData = async () => {
    setIsLoading(true);
    setLoadError("");
    try {
      const [statsRes, revRes, routesRes] = await Promise.all([
        adminFetch('/api/admin/dashboard/stats'),
        adminFetch(`/api/admin/analytics/revenue?days=${revenueDays}`),
        adminFetch('/api/admin/analytics/routes'),
      ]);

      const [data, revData, routesData] = await Promise.all([
        statsRes.json(),
        revRes.json().catch(() => ({})),
        routesRes.json().catch(() => ({})),
      ]);

      if (!statsRes.ok || !data?.success) {
        throw new Error(data?.message || 'Failed to load dashboard stats.');
      }

      const payload = data.data || data;
      setRawStats(payload.stats || null);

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

      if (routesRes.ok && Array.isArray(routesData?.data)) {
        setTopRoutes(routesData.data);
      }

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

      // Build Booking Volume chart from recent bookings grouped by date
      const volMap = {};
      for (const b of rec) {
        const raw = b.rawDate || b.date || b.bookingDate;
        const label = raw
          ? new Date(raw).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })
          : 'Recent';
        if (!volMap[label]) volMap[label] = { label, bus: 0, pkg: 0 };
        if (b.type === 'Package') volMap[label].pkg += 1;
        else volMap[label].bus += 1;
      }
      setVolumeChartData(Object.values(volMap).reverse());
    } catch (err) {
      console.error('[Dashboard] Error fetching stats:', err);
      setLoadError(err?.message || 'Unable to load dashboard data from server.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadDashboardData();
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

  const sparkVals = revenueChartData.length >= 2
    ? revenueChartData.map((p) => p.value)
    : [0, Number(displayedRevenue || 0)];

  const kpis = INITIAL_KPIS.map((k) => {
    if (!rawStats) return k;
    if (k.id === "revenue") {
      return {
        ...k,
        value: `₹${Number(displayedRevenue || 0).toLocaleString("en-IN")}`,
        comparison: channelMode === "bus" ? "bus bookings" : channelMode === "package" ? "package bookings" : "confirmed bookings",
        sparkData: sparkVals,
      };
    }
    if (k.id === "bookings") {
      return {
        ...k,
        value: Number(displayedBookings || 0).toLocaleString("en-IN"),
        comparison: channelMode === "bus" ? "bus only" : channelMode === "package" ? "packages only" : "bus + packages",
        sparkData: [0, rawStats.busBookings || 0, rawStats.packageBookings || 0, rawStats.totalBookings || 0],
      };
    }
    if (k.id === "trips") return { ...k, value: String(rawStats.activeTrips || 0), sparkData: [0, rawStats.activeTrips || 0] };
    if (k.id === "users") return { ...k, value: Number(rawStats.totalUsers || 0).toLocaleString("en-IN"), sparkData: [0, rawStats.totalUsers || 0] };
    return k;
  });

  const filteredRecentBookings = recentBookings.filter((b) => {
    if (channelMode === "bus") return b.type === "Bus";
    if (channelMode === "package") return b.type === "Package";
    return true;
  });

  const sortedRoutes = [...topRoutes]
    .sort((a, b) => (routeSort === "revenue" ? b.revenue - a.revenue : b.bookings - a.bookings))
    .slice(0, 5);
  const totalRouteMetric = sortedRoutes.reduce((s, r) => s + (routeSort === "revenue" ? r.revenue : r.bookings), 0) || 1;
  const formattedRoutes = sortedRoutes.map((r, idx) => ({
    rank: idx + 1,
    route: r.name,
    bookings: r.bookings,
    revenue: r.revenue,
    percentage: Math.round(((routeSort === "revenue" ? r.revenue : r.bookings) / totalRouteMetric) * 100),
  }));

  return (
    <AdminShell>
      {/* -- Greeting row -- */}
      <div className="dashboard-header-row" style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", marginBottom: "1.25rem", gap: "0.75rem" }}>
        <div className="dashboard-greeting-text">
          <p className="dashboard-greeting-sub" style={{ fontSize: "0.875rem", color: "#64748B", marginBottom: 2 }}>{greeting}</p>
          <h1 className="dashboard-title" style={{ fontFamily: "var(--font-inter, 'Inter', sans-serif)", fontSize: "1.875rem", fontWeight: 700, color: "#0F172A", lineHeight: 1.15, margin: "0 0 0.25rem" }}>
            Welcome back, Admin!
          </h1>
          <p className="dashboard-subtitle" style={{ fontSize: "0.875rem", color: "#94A3B8" }}>Here&apos;s what&apos;s happening with your operations today.</p>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: "0.625rem", flexWrap: "wrap", justifyContent: "flex-end" }}>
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
            <option value="combined">Combined (Bus + Packages)</option>
            <option value="bus">Bus Bookings</option>
            <option value="package">Package Bookings</option>
          </select>
          <div className="dashboard-date-badge">
            <span className="material-symbols-outlined dashboard-date-icon">calendar_today</span>
            <div className="dashboard-date-content">
              <div className="dashboard-date-text">{dateStr}</div>
              <div className="dashboard-date-sub">Have a productive day!</div>
            </div>
          </div>
        </div>
      </div>

      {loadError && (
        <div style={{ padding: "0.875rem 1rem", marginBottom: "1rem", borderRadius: 10, backgroundColor: "#FEF2F2", border: "1px solid #FECACA", color: "#B91C1C", fontSize: "0.8125rem", fontWeight: 600 }}>
          {loadError}
        </div>
      )}

      {isLoading && (
        <div style={{ padding: "0.75rem 1rem", marginBottom: "1rem", borderRadius: 10, backgroundColor: "#F8FAFC", border: "1px solid #E2E8F0", color: "#475569", fontSize: "0.8125rem", fontWeight: 600 }}>
          Loading live dashboard metrics...
        </div>
      )}

      {/* -- KPI Cards -- */}
      <div className="dashboard-kpi-grid" style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: "1rem", marginBottom: "1.25rem" }}>
        {kpis.map((k) => (
          <div key={k.id} className="dashboard-kpi-card" style={{
            background: "#fff", borderRadius: 12,
            padding: "1.125rem 1.25rem",
            boxShadow: "0 1px 4px rgba(0,0,0,0.07)",
            border: "1px solid #F1F5F9",
          }}>
            <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "0.35rem" }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                {/* Icon */}
                <div className="kpi-icon-wrap" style={{
                  width: 38, height: 38, borderRadius: "50%",
                  backgroundColor: k.iconBg,
                  display: "flex", alignItems: "center", justifyContent: "center",
                  marginBottom: "0.625rem",
                }}>
                  <span className="material-symbols-outlined" style={{ fontSize: 20, color: k.iconColor }}>{k.icon}</span>
                </div>
                <div className="kpi-label" style={{ fontSize: "0.75rem", color: "#94A3B8", fontWeight: 500, marginBottom: "0.25rem", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{k.label}</div>
                <div className="kpi-value" style={{ fontSize: "1.4375rem", fontWeight: 700, color: "#0F172A", lineHeight: 1, letterSpacing: "-0.02em" }}>{k.value}</div>
              </div>
              {/* Sparkline */}
              <div className="kpi-sparkline" style={{ paddingTop: "0.125rem", flexShrink: 0 }}>
                <Sparkline data={k.sparkData} color={k.sparkColor} id={k.id} />
              </div>
            </div>
            {/* Trend */}
            <div className="kpi-trend" style={{ marginTop: "0.625rem", display: "flex", alignItems: "center", gap: "0.2rem", flexWrap: "wrap" }}>
              <span className="material-symbols-outlined" style={{ fontSize: 14, color: k.up ? "#16A34A" : "#DC2626" }}>
                {k.up ? "trending_up" : "trending_down"}
              </span>
              <span style={{ fontSize: "0.75rem", fontWeight: 700, color: k.up ? "#16A34A" : "#DC2626" }}>{k.change}</span>
              <span className="kpi-comparison" style={{ fontSize: "0.75rem", color: "#94A3B8", marginLeft: 2 }}>{k.comparison}</span>
            </div>
          </div>
        ))}
      </div>

      {/* -- Charts Row -- */}
      <div className="dashboard-charts-grid" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "1rem", marginBottom: "1.25rem" }}>
        {/* Revenue Overview */}
        <div className="dashboard-chart-card" style={{ background: "#fff", borderRadius: 12, padding: "1.25rem", boxShadow: "0 1px 4px rgba(0,0,0,0.07)", border: "1px solid #F1F5F9" }}>
          <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", marginBottom: "0.75rem", gap: "0.25rem" }}>
            <div>
              <div style={{ display: "flex", alignItems: "center", gap: "0.375rem" }}>
                <span className="material-symbols-outlined" style={{ fontSize: 18, color: "#B91C1C" }}>show_chart</span>
                <span className="chart-title" style={{ fontWeight: 600, fontSize: "0.9375rem", color: "#0F172A" }}>Revenue Overview</span>
              </div>
              <p className="chart-sub" style={{ fontSize: "0.75rem", color: "#94A3B8", marginTop: 2 }}>Total revenue from bus bookings and package bookings</p>
            </div>
            <select
              className="chart-select"
              value={revenueDays}
              onChange={(e) => handleRevenueRangeChange(Number(e.target.value))}
              style={{
                fontSize: "0.75rem", color: "#475569",
                border: "1px solid #E2E8F0", borderRadius: 6,
                padding: "0.25rem 0.5rem", background: "#fff", cursor: "pointer",
                outline: "none",
              }}
            >
              <option value={30}>Last 30 Days</option>
              <option value={7}>Last 7 Days</option>
              <option value={90}>Last 90 Days</option>
            </select>
          </div>
          <RevenueChart data={revenueChartData} />
        </div>

        {/* Booking Volume */}
        <div className="dashboard-chart-card" style={{ background: "#fff", borderRadius: 12, padding: "1.25rem", boxShadow: "0 1px 4px rgba(0,0,0,0.07)", border: "1px solid #F1F5F9" }}>
          <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", marginBottom: "0.75rem", gap: "0.25rem" }}>
            <div>
              <div style={{ display: "flex", alignItems: "center", gap: "0.375rem" }}>
                <span className="material-symbols-outlined" style={{ fontSize: 18, color: "#B91C1C" }}>bar_chart</span>
                <span className="chart-title" style={{ fontWeight: 600, fontSize: "0.9375rem", color: "#0F172A" }}>Booking Volume</span>
              </div>
              <p className="chart-sub" style={{ fontSize: "0.75rem", color: "#94A3B8", marginTop: 2 }}>Bus vs Package bookings</p>
            </div>
            <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: "0.375rem" }}>
              <select className="chart-select" style={{
                fontSize: "0.75rem", color: "#475569",
                border: "1px solid #E2E8F0", borderRadius: 6,
                padding: "0.25rem 0.5rem", background: "#fff", cursor: "pointer",
                outline: "none",
              }}>
                <option>Last 30 Days</option>
              </select>
              <div className="chart-legend" style={{ display: "flex", gap: "0.75rem" }}>
                <div style={{ display: "flex", alignItems: "center", gap: "0.3rem" }}>
                  <span style={{ width: 8, height: 8, borderRadius: "50%", backgroundColor: "#B91C1C", display: "inline-block", flexShrink: 0 }} />
                  <span style={{ fontSize: "0.7rem", color: "#64748B" }}>Bus</span>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: "0.3rem" }}>
                  <span style={{ width: 8, height: 8, borderRadius: "50%", backgroundColor: "#0D9488", display: "inline-block", flexShrink: 0 }} />
                  <span style={{ fontSize: "0.7rem", color: "#64748B" }}>Package</span>
                </div>
              </div>
            </div>
          </div>
          <BookingVolumeChart data={volumeChartData} channelMode={channelMode} />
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
              onClick={loadDashboardData}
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
      {/* -- Popular Routes (Top 5) -- */}
      <div style={{ background: "#fff", borderRadius: 12, boxShadow: "0 1px 4px rgba(0,0,0,0.07)", border: "1px solid #F1F5F9", padding: "1.25rem", marginTop: "1.25rem" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "1rem", flexWrap: "wrap", gap: "0.75rem" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
            <div style={{ width: 36, height: 36, borderRadius: "50%", backgroundColor: "#ECFDF5", display: "flex", alignItems: "center", justifyContent: "center" }}>
              <span className="material-symbols-outlined" style={{ fontSize: 20, color: "#059669" }}>location_on</span>
            </div>
            <div>
              <h3 style={{ margin: 0, fontSize: "0.9375rem", fontWeight: 700, color: "#0F172A" }}>Popular Routes (Top 5)</h3>
              <div style={{ fontSize: "0.75rem", color: "#94A3B8" }}>Most booked bus routes based on confirmed bookings.</div>
            </div>
          </div>

          <select
            value={routeSort}
            onChange={(e) => setRouteSort(e.target.value)}
            style={{
              padding: "0.4rem 0.75rem", border: "1px solid #E2E8F0", borderRadius: 8,
              fontSize: "0.8125rem", color: "#475569", backgroundColor: "#fff", outline: "none", cursor: "pointer"
            }}
          >
            <option value="bookings">By Booking Count</option>
            <option value="revenue">By Revenue</option>
          </select>
        </div>

        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead>
              <tr style={{ borderBottom: "1px solid #F1F5F9", textAlign: "left", fontSize: "0.6875rem", color: "#94A3B8", textTransform: "uppercase" }}>
                <th style={{ padding: "0.5rem 0.75rem", width: 40 }}>#</th>
                <th style={{ padding: "0.5rem 0.75rem" }}>Route</th>
                <th style={{ padding: "0.5rem 0.75rem" }}>{routeSort === "revenue" ? "Revenue" : "Bookings"}</th>
                <th style={{ padding: "0.5rem 0.75rem", width: "45%" }}>Share</th>
              </tr>
            </thead>
            <tbody>
              {formattedRoutes.length === 0 ? (
                <tr>
                  <td colSpan={4} style={{ padding: "1.25rem", textAlign: "center", color: "#94A3B8", fontSize: "0.8125rem" }}>
                    No route booking data available yet.
                  </td>
                </tr>
              ) : (
                formattedRoutes.map((r, i) => (
                  <tr key={r.rank} style={{ borderBottom: i < formattedRoutes.length - 1 ? "1px solid #F8FAFC" : "none" }}>
                    <td style={{ padding: "0.75rem", fontSize: "0.8125rem", color: "#64748B", fontWeight: 600 }}>{r.rank}</td>
                    <td style={{ padding: "0.75rem", fontSize: "0.875rem", color: "#0F172A", fontWeight: 600 }}>
                      {r.route.split("→")[0]} <span style={{ color: "#B91C1C" }}>→</span> {r.route.split("→")[1]}
                    </td>
                    <td style={{ padding: "0.75rem", fontSize: "0.875rem", color: "#0F172A", fontWeight: 700 }}>
                      {routeSort === "revenue" ? `₹${Number(r.revenue || 0).toLocaleString("en-IN")}` : r.bookings}
                    </td>
                    <td style={{ padding: "0.75rem" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
                        <div style={{ flex: 1, height: 8, backgroundColor: "#F1F5F9", borderRadius: 4, overflow: "hidden" }}>
                          <div style={{ width: `${Math.min(100, r.percentage)}%`, height: "100%", backgroundColor: "#EF4444", borderRadius: 4 }} />
                        </div>
                        <span style={{ fontSize: "0.75rem", color: "#64748B", fontWeight: 600, minWidth: 32 }}>{r.percentage}%</span>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {formattedRoutes.length > 0 && (
          <div style={{
            marginTop: "1rem", padding: "0.875rem 1.25rem", backgroundColor: "#FFF5F5",
            borderRadius: 10, border: "1px solid #FEE2E2", display: "flex",
            alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "0.75rem"
          }}>
            <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
              <span className="material-symbols-outlined" style={{ fontSize: 24, color: "#DC2626" }}>military_tech</span>
              <div>
                <div style={{ fontSize: "0.875rem", fontWeight: 700, color: "#B91C1C" }}>{formattedRoutes[0].route}</div>
                <div style={{ fontSize: "0.75rem", color: "#64748B" }}>
                  Top route with {formattedRoutes[0].bookings} bookings ({formattedRoutes[0].percentage}% of top routes).
                </div>
              </div>
            </div>
            <Link
              href="/routes"
              style={{
                fontSize: "0.75rem", fontWeight: 700, color: "#DC2626", textDecoration: "none",
                display: "inline-flex", alignItems: "center", gap: "0.25rem",
                padding: "0.4rem 0.875rem", backgroundColor: "#FEE2E2", borderRadius: 6
              }}
            >
              View All Routes <span className="material-symbols-outlined" style={{ fontSize: 14 }}>arrow_forward</span>
            </Link>
          </div>
        )}
      </div>
    </AdminShell>
  );
}
