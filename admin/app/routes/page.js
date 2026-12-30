"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import AdminShell from "@/components/layout/AdminShell";
import { adminFetch } from "@/lib/api";

// ── Sub-components ────────────────────────────────────────────────────────────

function Toggle({ active, onToggle }) {
  return (
    <div
      onClick={onToggle}
      style={{
        width: 38, height: 20, borderRadius: 10,
        backgroundColor: active ? "#22C55E" : "#EF4444",
        position: "relative", cursor: "pointer",
        transition: "background-color 200ms ease",
        flexShrink: 0,
      }}
    >
      <div style={{
        position: "absolute",
        top: 2,
        left: active ? 19 : 2,
        width: 16, height: 16, borderRadius: "50%",
        backgroundColor: "#fff",
        transition: "left 200ms ease",
        boxShadow: "0 1px 3px rgba(0,0,0,0.25)",
      }} />
    </div>
  );
}

const TH = {
  padding: "0.625rem 1rem",
  textAlign: "left",
  fontSize: "0.7rem",
  fontWeight: 600,
  letterSpacing: "0.06em",
  color: "#94A3B8",
  textTransform: "uppercase",
  backgroundColor: "#F8FAFC",
  borderBottom: "1px solid #E2E8F0",
  whiteSpace: "nowrap",
  position: "sticky",
  top: 0,
  zIndex: 10,
};

// ── Page ──────────────────────────────────────────────────────────────────────

export default function RoutesPage() {
  const [routes, setRoutes] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("All Status");
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [editingRoute, setEditingRoute] = useState(null);
  const [editForm, setEditForm] = useState({ originCity: "", destinationCity: "", distanceKm: "", waypoints: [], fareRange: "", description: "" });
  const [editStopInput, setEditStopInput] = useState("");
  const [editTrips, setEditTrips] = useState([]);
  const [editLoading, setEditLoading] = useState(false);
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState("");

  const loadRoutes = () => {
    setIsLoading(true);
    adminFetch("/api/admin/routes")
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok || data?.success === false) {
          throw new Error(data?.message || "Failed to fetch routes.");
        }
        return data;
      })
      .then((data) => {
        const list = Array.isArray(data) ? data : data.data || [];
        const mapped = list.map((r, idx) => ({
          id: r.id,
          code: `RT-${String(idx + 1).padStart(3, "0")}`,
          from: r.originCity,
          to: r.destinationCity,
          waypoints: Array.isArray(r.waypoints) ? r.waypoints : [],
          fareRange: r.fareRange || "",
          description: r.description || "",
          stops: Array.isArray(r.waypoints) ? r.waypoints.length : 0,
          distance: r.distanceKm,
          duration: `${Math.max(1, Math.round(r.distanceKm / 65))}h ${Math.round((r.distanceKm % 65) * 0.9)}m`,
          active: true,
          tripsCount: r._count?.trips || 0,
        }));
        setRoutes(mapped);
        setIsLoading(false);
        if (typeof window !== "undefined") {
          const editId = new URLSearchParams(window.location.search).get("edit");
          if (editId) {
            const match = mapped.find((r) => r.id === editId);
            if (match) openRouteModal(match);
          }
        }
      })
      .catch((err) => {
        console.error("Failed to fetch routes:", err);
        setRoutes([]);
        setIsLoading(false);
      });
  };

  useEffect(() => {
    loadRoutes();
  }, []);

  const openRouteModal = async (route) => {
    setEditingRoute(route);
    setEditForm({
      originCity: route.from || "",
      destinationCity: route.to || "",
      distanceKm: String(route.distance || ""),
      waypoints: Array.isArray(route.waypoints) ? [...route.waypoints] : [],
      fareRange: route.fareRange || "",
      description: route.description || "",
    });
    setEditStopInput("");
    setEditTrips([]);
    setEditError("");
    setEditLoading(true);
    try {
      const res = await adminFetch(`/api/admin/routes/${encodeURIComponent(route.id)}`);
      const json = await res.json();
      const detail = json?.data || json;
      if (detail) {
        setEditForm({
          originCity: detail.originCity || route.from || "",
          destinationCity: detail.destinationCity || route.to || "",
          distanceKm: String(detail.distanceKm || route.distance || ""),
          waypoints: Array.isArray(detail.waypoints) ? [...detail.waypoints] : [],
          fareRange: detail.fareRange ?? route.fareRange ?? "",
          description: detail.description ?? route.description ?? "",
        });
        setEditTrips(Array.isArray(detail.trips) ? detail.trips : []);
      }
    } catch {
      // Keep list fallback
    } finally {
      setEditLoading(false);
    }
  };

  const handleSaveRouteEdit = async (e) => {
    e.preventDefault();
    if (!editingRoute) return;
    setEditError("");
    const origin = editForm.originCity.trim();
    const dest = editForm.destinationCity.trim();
    const dist = Number(editForm.distanceKm);
    if (!origin || !dest) {
      setEditError("From City and To City are required.");
      return;
    }
    if (origin.toLowerCase() === dest.toLowerCase()) {
      setEditError("Origin and Destination cannot be the same city.");
      return;
    }
    if (!dist || dist <= 0) {
      setEditError("Distance must be a positive number.");
      return;
    }
    setEditSaving(true);
    try {
      const res = await adminFetch(`/api/admin/routes/${encodeURIComponent(editingRoute.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          originCity: origin,
          destinationCity: dest,
          distanceKm: dist,
          waypoints: editForm.waypoints,
          fareRange: editForm.fareRange,
          description: editForm.description,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data?.success === false) {
        setEditError(data?.message || "Failed to update route.");
        return;
      }
      setEditingRoute(null);
      loadRoutes();
    } catch (err) {
      setEditError(err?.message || "Network error while updating route.");
    } finally {
      setEditSaving(false);
    }
  };

  const handleSearchChange = (val) => {
    setSearch(val);
    setCurrentPage(1);
  };

  const handleStatusFilterChange = (val) => {
    setStatusFilter(val);
    setCurrentPage(1);
  };

  const toggleActive = (id) => {
    setRoutes((prev) => prev.map((r) => r.id === id ? { ...r, active: !r.active } : r));
  };

  const handleDelete = async (route) => {
    if (!window.confirm(`Are you sure you want to delete route "${route.from} → ${route.to}"? Associated trips will also be removed.`)) {
      return;
    }
    try {
      const res = await adminFetch(`/api/admin/routes/${route.id}?force=true`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setRoutes((prev) => prev.filter((r) => r.id !== route.id));
      } else {
        alert(data.message || "Failed to delete route");
      }
    } catch (err) {
      alert("Error: " + err.message);
    }
  };

  const filtered = routes.filter((r) => {
    const q = search.toLowerCase();
    const matchSearch = !q || r.code.toLowerCase().includes(q) || r.from.toLowerCase().includes(q) || r.to.toLowerCase().includes(q);
    const matchStatus = statusFilter === "All Status" || (statusFilter === "Active" ? r.active : !r.active);
    return matchSearch && matchStatus;
  });

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safeCurrentPage = Math.min(currentPage, totalPages);
  const startIndex = (safeCurrentPage - 1) * pageSize;
  const endIndex = Math.min(startIndex + pageSize, filtered.length);
  const paginatedRoutes = filtered.slice(startIndex, endIndex);

  const getPageNumbers = () => {
    if (totalPages <= 5) return Array.from({ length: totalPages }, (_, i) => i + 1);
    if (safeCurrentPage <= 3) return [1, 2, 3, 4, "...", totalPages];
    if (safeCurrentPage >= totalPages - 2) return [1, "...", totalPages - 3, totalPages - 2, totalPages - 1, totalPages];
    return [1, "...", safeCurrentPage - 1, safeCurrentPage, safeCurrentPage + 1, "...", totalPages];
  };
  const pageNumbers = getPageNumbers();

  const totalCitiesSet = new Set();
  routes.forEach(r => {
    if (r.from) totalCitiesSet.add(r.from);
    if (r.to) totalCitiesSet.add(r.to);
  });

  const STATS = [
    { label: "Total Routes",    value: String(routes.length), icon: "location_on",  bg: "#FEF2F2", color: "#B91C1C", change: "+12%", comp: "in database", up: true  },
    { label: "Active Routes",   value: String(routes.filter(r => r.active).length), icon: "play_circle",  bg: "#ECFDF5", color: "#059669", change: "+8%",  comp: "operational", up: true  },
    { label: "Inactive Routes", value: String(routes.filter(r => !r.active).length),  icon: "pause_circle", bg: "#F8FAFC", color: "#64748B", change: "0%",  comp: "on hold", up: false },
    { label: "Total Cities",    value: String(totalCitiesSet.size),  icon: "map",          bg: "#F5F3FF", color: "#7C3AED" },
  ];

  return (
    <AdminShell noScroll>
      <div style={{ display: "flex", flexDirection: "column", height: "100%", minHeight: 0, overflow: "hidden" }}>
        {/* Breadcrumb */}
        <div style={{ flexShrink: 0, display: "flex", alignItems: "center", gap: "0.375rem", marginBottom: "0.5rem", fontSize: "0.8125rem" }}>
          <Link href="/dashboard" style={{ color: "#64748B", textDecoration: "none" }}>Dashboard</Link>
          <span className="material-symbols-outlined" style={{ fontSize: 14, color: "#94A3B8" }}>chevron_right</span>
          <span style={{ color: "#0F172A", fontWeight: 500 }}>Routes</span>
        </div>

        {/* Header */}
        <div style={{ flexShrink: 0, display: "flex", alignItems: "flex-start", justifyContent: "space-between", marginBottom: "0.75rem" }}>
          <div>
            <h1 style={{ fontFamily: "var(--font-inter, 'Inter', sans-serif)", fontSize: "1.75rem", fontWeight: 700, color: "#0F172A", lineHeight: 1.2, margin: 0 }}>
              Bus Routes
            </h1>
            <p style={{ fontSize: "0.8125rem", color: "#64748B", marginTop: "0.25rem", marginBottom: 0 }}>
              Manage bus routes, cities, and route information.
            </p>
          </div>
          <Link href="/routes/new" style={{
            display: "inline-flex", alignItems: "center", gap: "0.375rem",
            padding: "0.5rem 1rem",
            backgroundColor: "#B91C1C", color: "#fff",
            border: "none", borderRadius: 8,
            fontSize: "0.8125rem", fontWeight: 600, textDecoration: "none",
          }}>
            <span className="material-symbols-outlined" style={{ fontSize: 17 }}>add</span>
            Add New Route
          </Link>
        </div>

        {/* Stats Row */}
        <div style={{ flexShrink: 0, display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: "0.875rem", marginBottom: "0.875rem" }}>
          {STATS.map((s) => (
            <div key={s.label} style={{
              background: "#fff", borderRadius: 10,
              padding: "0.75rem 1rem",
              boxShadow: "0 1px 3px rgba(0,0,0,0.05)",
              border: "1px solid #F1F5F9",
              display: "flex", alignItems: "center", gap: "0.75rem",
            }}>
              <div style={{
                width: 38, height: 38, borderRadius: "50%",
                backgroundColor: s.bg, flexShrink: 0,
                display: "flex", alignItems: "center", justifyContent: "center",
              }}>
                <span className="material-symbols-outlined" style={{ fontSize: 20, color: s.color }}>{s.icon}</span>
              </div>
              <div>
                <div style={{ fontSize: "0.7rem", color: "#94A3B8", fontWeight: 500, marginBottom: "0.1rem" }}>{s.label}</div>
                <div style={{ fontSize: "1.25rem", fontWeight: 700, color: "#0F172A", lineHeight: 1.1, letterSpacing: "-0.02em" }}>{s.value}</div>
                {s.change && (
                  <div style={{ display: "flex", alignItems: "center", gap: "0.2rem", marginTop: "0.2rem" }}>
                    <span className="material-symbols-outlined" style={{ fontSize: 11, color: s.up ? "#16A34A" : "#DC2626" }}>
                      {s.up ? "arrow_upward" : "arrow_downward"}
                    </span>
                    <span style={{ fontSize: "0.65rem", fontWeight: 700, color: s.up ? "#16A34A" : "#DC2626" }}>{s.change}</span>
                    <span style={{ fontSize: "0.65rem", color: "#94A3B8" }}>{s.comp}</span>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>

        {/* Table card */}
        <div style={{ flex: 1, display: "flex", flexDirection: "column", minHeight: 0, background: "#fff", borderRadius: 12, boxShadow: "0 1px 4px rgba(0,0,0,0.07)", border: "1px solid #F1F5F9", overflow: "hidden" }}>
          {/* Toolbar */}
          <div style={{ flexShrink: 0, padding: "0.75rem 1.25rem", display: "flex", alignItems: "center", gap: "0.75rem", borderBottom: "1px solid #F1F5F9" }}>
          {/* Search */}
          <div style={{ position: "relative", flex: 1, maxWidth: 380 }}>
            <span className="material-symbols-outlined" style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", fontSize: 17, color: "#94A3B8", pointerEvents: "none" }}>search</span>
            <input
              type="text"
              value={search}
              onChange={(e) => handleSearchChange(e.target.value)}
              placeholder="Search by route ID, city name..."
              style={{
                width: "100%", paddingLeft: 34, paddingRight: 12, paddingTop: 8, paddingBottom: 8,
                border: "1px solid #E2E8F0", borderRadius: 8,
                fontSize: "0.8125rem", color: "#0F172A",
                backgroundColor: "#F8FAFC", outline: "none",
              }}
            />
          </div>

          {/* Spacer */}
          <div style={{ flex: 1 }} />

          {/* Status filter */}
          <select
            value={statusFilter}
            onChange={(e) => handleStatusFilterChange(e.target.value)}
            style={{
              padding: "0.4375rem 0.75rem",
              border: "1px solid #E2E8F0", borderRadius: 8,
              fontSize: "0.8125rem", color: "#475569",
              backgroundColor: "#fff", cursor: "pointer", outline: "none",
            }}
          >
            <option>All Status</option>
            <option>Active</option>
            <option>Inactive</option>
          </select>

          {/* Sort */}
          <select style={{
            padding: "0.4375rem 0.75rem",
            border: "1px solid #E2E8F0", borderRadius: 8,
            fontSize: "0.8125rem", color: "#475569",
            backgroundColor: "#fff", cursor: "pointer", outline: "none",
          }}>
            <option>Sort by: Latest</option>
            <option>Sort by: Oldest</option>
            <option>Sort by: Distance ↑</option>
            <option>Sort by: Distance ↓</option>
          </select>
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
                {["Route ID", "From City", "To City", "Stops", "Distance (KM)", "Duration", "Status", "Actions"].map((h) => (
                  <th key={h} style={TH}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {isLoading ? (
                <tr>
                  <td colSpan={8} style={{ padding: "3rem", textAlign: "center", color: "#64748B" }}>
                    Loading routes from database...
                  </td>
                </tr>
              ) : paginatedRoutes.length === 0 ? (
                <tr>
                  <td colSpan={8} style={{ padding: "3rem", textAlign: "center", color: "#64748B" }}>
                    No routes found. Click &quot;Add New Route&quot; to create one.
                  </td>
                </tr>
              ) : (
                paginatedRoutes.map((r, idx) => (
                  <tr
                    key={r.id}
                    onClick={() => openRouteModal(r)}
                    style={{ borderBottom: idx < paginatedRoutes.length - 1 ? "1px solid #F8FAFC" : "none", cursor: "pointer" }}
                    onMouseEnter={e => e.currentTarget.style.backgroundColor = "#FAFAFA"}
                    onMouseLeave={e => e.currentTarget.style.backgroundColor = "transparent"}
                  >
                    {/* Route ID */}
                    <td style={{ padding: "0.875rem 1rem", fontSize: "0.875rem", fontWeight: 700, color: "#0F172A" }}>
                      <span title={r.id} style={{ color: "#B91C1C", display: "inline-block", cursor: "help" }}>
                        {r.code}
                      </span>
                    </td>

                    {/* From */}
                    <td style={{ padding: "0.875rem 1rem", fontSize: "0.875rem", color: "#475569", fontWeight: 600 }}>
                      {r.from}
                    </td>

                    {/* To */}
                    <td style={{ padding: "0.875rem 1rem", fontSize: "0.875rem", color: "#475569", fontWeight: 600 }}>
                      {r.to}
                    </td>

                    {/* Stops */}
                    <td style={{ padding: "0.875rem 1rem", fontSize: "0.875rem", color: "#64748B", textAlign: "center" }}>{r.stops}</td>

                    {/* Distance */}
                    <td style={{ padding: "0.875rem 1rem", fontSize: "0.875rem", color: "#64748B" }}>{r.distance} km</td>

                    {/* Duration */}
                    <td style={{ padding: "0.875rem 1rem", fontSize: "0.875rem", color: "#64748B", whiteSpace: "nowrap" }}>{r.duration}</td>

                    {/* Status — Toggle + badge */}
                    <td style={{ padding: "0.875rem 1rem" }} onClick={(e) => e.stopPropagation()}>
                      <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                        <Toggle active={r.active} onToggle={() => toggleActive(r.id)} />
                        <span style={{
                          fontSize: "0.75rem", fontWeight: 600,
                          color: r.active ? "#166534" : "#991B1B",
                          backgroundColor: r.active ? "#DCFCE7" : "#FEE2E2",
                          padding: "0.2rem 0.5rem", borderRadius: 4,
                        }}>
                          {r.active ? "Active" : "Inactive"}
                        </span>
                      </div>
                    </td>

                    {/* Actions */}
                    <td style={{ padding: "0.875rem 1rem" }} onClick={(e) => e.stopPropagation()}>
                      <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                        <button
                          type="button"
                          onClick={() => openRouteModal(r)}
                          title="View / Edit route"
                          style={{
                            display: "flex", alignItems: "center", justifyContent: "center",
                            width: 32, height: 32, borderRadius: 6,
                            border: "1px solid #E2E8F0", backgroundColor: "#fff",
                            color: "#475569", cursor: "pointer",
                            transition: "all 150ms",
                          }}
                        >
                          <span className="material-symbols-outlined" style={{ fontSize: 17 }}>edit</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(r)}
                          title="Delete route"
                          style={{
                            display: "flex", alignItems: "center", justifyContent: "center",
                            width: 32, height: 32, borderRadius: 6,
                            border: "1px solid #FEE2E2", backgroundColor: "#FFF5F5",
                            color: "#B91C1C", cursor: "pointer",
                            transition: "all 150ms",
                          }}
                          onMouseEnter={e => { e.currentTarget.style.backgroundColor = "#FEE2E2"; }}
                          onMouseLeave={e => { e.currentTarget.style.backgroundColor = "#FFF5F5"; }}
                        >
                          <span className="material-symbols-outlined" style={{ fontSize: 17 }}>delete</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div style={{
          flexShrink: 0, backgroundColor: "#fff",
          padding: "0.875rem 1.25rem",
          display: "flex", alignItems: "center", justifyContent: "space-between",
          borderTop: "1px solid #F1F5F9", flexWrap: "wrap", gap: "0.75rem",
        }}>
          <span style={{ fontSize: "0.8125rem", color: "#64748B" }}>
            Showing {filtered.length === 0 ? 0 : startIndex + 1} to {endIndex} of {filtered.length} routes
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
                  <span key={`dots-${idx}`} style={{ fontSize: "0.875rem", color: "#94A3B8", padding: "0 0.125rem" }}>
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
    </div>

    {/* Route Details & Edit Modal */}
    {editingRoute && (
      <div
        onClick={() => setEditingRoute(null)}
        style={{
          position: "fixed",
          inset: 0,
          zIndex: 80,
          backgroundColor: "rgba(15,23,42,0.55)",
          backdropFilter: "blur(3px)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: "1rem",
        }}
      >
        <div
          onClick={(e) => e.stopPropagation()}
          style={{
            backgroundColor: "#fff",
            borderRadius: 14,
            maxWidth: 620,
            width: "100%",
            maxHeight: "90vh",
            overflowY: "auto",
            padding: "1.5rem",
            boxShadow: "0 20px 45px rgba(15,23,42,0.25)",
            border: "1px solid #E2E8F0",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "1.25rem", paddingBottom: "0.75rem", borderBottom: "1px solid #F1F5F9" }}>
            <div>
              <span style={{ fontSize: "0.72rem", fontWeight: 700, color: "#B91C1C", letterSpacing: "0.05em" }}>
                {editingRoute.code}
              </span>
              <h3 style={{ margin: "0.15rem 0 0", fontSize: "1.125rem", fontWeight: 700, color: "#0F172A" }}>
                Route Details &amp; Edit
              </h3>
            </div>
            <button
              type="button"
              onClick={() => setEditingRoute(null)}
              style={{ background: "none", border: "none", cursor: "pointer", color: "#64748B" }}
            >
              <span className="material-symbols-outlined" style={{ fontSize: 22 }}>close</span>
            </button>
          </div>

          <form onSubmit={handleSaveRouteEdit} style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 120px", gap: "0.75rem" }}>
              <div>
                <label style={{ display: "block", fontSize: "0.75rem", fontWeight: 600, color: "#475569", marginBottom: "0.3rem" }}>
                  From City *
                </label>
                <input
                  type="text"
                  value={editForm.originCity}
                  onChange={(e) => setEditForm((f) => ({ ...f, originCity: e.target.value }))}
                  placeholder="e.g. Nagpur"
                  style={{ width: "100%", padding: "0.5rem 0.75rem", border: "1px solid #E2E8F0", borderRadius: 8, fontSize: "0.875rem", boxSizing: "border-box" }}
                />
              </div>
              <div>
                <label style={{ display: "block", fontSize: "0.75rem", fontWeight: 600, color: "#475569", marginBottom: "0.3rem" }}>
                  To City *
                </label>
                <input
                  type="text"
                  value={editForm.destinationCity}
                  onChange={(e) => setEditForm((f) => ({ ...f, destinationCity: e.target.value }))}
                  placeholder="e.g. Pune"
                  style={{ width: "100%", padding: "0.5rem 0.75rem", border: "1px solid #E2E8F0", borderRadius: 8, fontSize: "0.875rem", boxSizing: "border-box" }}
                />
              </div>
              <div>
                <label style={{ display: "block", fontSize: "0.75rem", fontWeight: 600, color: "#475569", marginBottom: "0.3rem" }}>
                  Distance (km) *
                </label>
                <input
                  type="number"
                  min="1"
                  value={editForm.distanceKm}
                  onChange={(e) => setEditForm((f) => ({ ...f, distanceKm: e.target.value }))}
                  style={{ width: "100%", padding: "0.5rem 0.75rem", border: "1px solid #E2E8F0", borderRadius: 8, fontSize: "0.875rem", boxSizing: "border-box" }}
                />
              </div>
            </div>

            <div>
              <label style={{ display: "block", fontSize: "0.75rem", fontWeight: 600, color: "#475569", marginBottom: "0.35rem" }}>
                Intermediate Stops ({editForm.waypoints.length})
              </label>
              <div style={{ display: "flex", gap: "0.5rem", marginBottom: "0.5rem" }}>
                <input
                  type="text"
                  value={editStopInput}
                  onChange={(e) => setEditStopInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      const v = editStopInput.trim();
                      if (v && !editForm.waypoints.includes(v)) {
                        setEditForm((f) => ({ ...f, waypoints: [...f.waypoints, v] }));
                        setEditStopInput("");
                      }
                    }
                  }}
                  placeholder="Add intermediate stop..."
                  style={{ flex: 1, padding: "0.45rem 0.75rem", border: "1px solid #E2E8F0", borderRadius: 8, fontSize: "0.8125rem" }}
                />
                <button
                  type="button"
                  onClick={() => {
                    const v = editStopInput.trim();
                    if (v && !editForm.waypoints.includes(v)) {
                      setEditForm((f) => ({ ...f, waypoints: [...f.waypoints, v] }));
                      setEditStopInput("");
                    }
                  }}
                  style={{ padding: "0.45rem 0.875rem", borderRadius: 8, border: "none", backgroundColor: "#0F172A", color: "#fff", fontSize: "0.78rem", fontWeight: 600, cursor: "pointer" }}
                >
                  Add
                </button>
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: "0.4rem" }}>
                {editForm.waypoints.length === 0 ? (
                  <span style={{ fontSize: "0.78rem", color: "#94A3B8" }}>No intermediate stops added (direct route).</span>
                ) : (
                  editForm.waypoints.map((st, i) => (
                    <span key={`${st}-${i}`} style={{ display: "inline-flex", alignItems: "center", gap: "0.35rem", padding: "0.25rem 0.6rem", borderRadius: 20, border: "1px solid #E2E8F0", backgroundColor: "#F8FAFC", fontSize: "0.78rem", color: "#334155" }}>
                      {st}
                      <button
                        type="button"
                        onClick={() => setEditForm((f) => ({ ...f, waypoints: f.waypoints.filter((_, idx) => idx !== i) }))}
                        style={{ background: "none", border: "none", cursor: "pointer", color: "#94A3B8", padding: 0, display: "flex" }}
                      >
                        <span className="material-symbols-outlined" style={{ fontSize: 14 }}>close</span>
                      </button>
                    </span>
                  ))
                )}
              </div>
            </div>

            {/* Recent Scheduled Trips on this Route */}
            <div style={{ backgroundColor: "#F8FAFC", borderRadius: 8, padding: "0.75rem", border: "1px solid #E2E8F0" }}>
              <div style={{ fontSize: "0.72rem", fontWeight: 700, color: "#475569", textTransform: "uppercase", marginBottom: "0.4rem" }}>
                Scheduled Trips on this Route
              </div>
              {editLoading ? (
                <div style={{ fontSize: "0.78rem", color: "#64748B" }}>Loading route trips...</div>
              ) : editTrips.length === 0 ? (
                <div style={{ fontSize: "0.78rem", color: "#94A3B8" }}>No trips scheduled on this route yet.</div>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: "0.35rem", maxHeight: 130, overflowY: "auto" }}>
                  {editTrips.map((t) => (
                    <div key={t.id} style={{ display: "flex", justifyContent: "space-between", fontSize: "0.78rem", color: "#334155" }}>
                      <span>{t.departureDatetime ? new Date(t.departureDatetime).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) : "Scheduled"}</span>
                      <span style={{ fontFamily: "monospace", color: "#64748B" }}>{t.bus?.plateNumber || "Bus"}</span>
                      <span style={{ fontWeight: 600 }}>{t.status}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Fare Range & Description (Editable) */}
            <div style={{ display: "grid", gridTemplateColumns: "1fr 2fr", gap: "0.75rem" }}>
              <div>
                <label style={{ display: "block", fontSize: "0.75rem", fontWeight: 600, color: "#475569", marginBottom: "0.3rem" }}>
                  Fare Range (₹)
                </label>
                <input
                  type="text"
                  value={editForm.fareRange}
                  onChange={(e) => setEditForm((f) => ({ ...f, fareRange: e.target.value }))}
                  placeholder="e.g. ₹800 - ₹1,200"
                  style={{ width: "100%", padding: "0.5rem 0.75rem", border: "1px solid #E2E8F0", borderRadius: 8, fontSize: "0.8125rem", boxSizing: "border-box" }}
                />
              </div>
              <div>
                <label style={{ display: "block", fontSize: "0.75rem", fontWeight: 600, color: "#475569", marginBottom: "0.3rem" }}>
                  Description / Additional Info
                </label>
                <textarea
                  rows={2}
                  value={editForm.description}
                  onChange={(e) => setEditForm((f) => ({ ...f, description: e.target.value }))}
                  placeholder="Boarding points, highway notes, or route description..."
                  style={{ width: "100%", padding: "0.5rem 0.75rem", border: "1px solid #E2E8F0", borderRadius: 8, fontSize: "0.8125rem", boxSizing: "border-box", resize: "vertical", fontFamily: "inherit" }}
                />
              </div>
            </div>

            {editError && (
              <div style={{ padding: "0.6rem 0.75rem", borderRadius: 8, backgroundColor: "#FEF2F2", border: "1px solid #FECACA", color: "#B91C1C", fontSize: "0.8rem", fontWeight: 600 }}>
                {editError}
              </div>
            )}

            <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.625rem", paddingTop: "0.5rem" }}>
              <button
                type="button"
                onClick={() => setEditingRoute(null)}
                style={{ padding: "0.5rem 1rem", borderRadius: 8, border: "1px solid #E2E8F0", backgroundColor: "#fff", color: "#475569", fontSize: "0.8125rem", fontWeight: 600, cursor: "pointer" }}
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={editSaving}
                style={{ padding: "0.5rem 1.25rem", borderRadius: 8, border: "none", backgroundColor: "#B91C1C", color: "#fff", fontSize: "0.8125rem", fontWeight: 600, cursor: editSaving ? "not-allowed" : "pointer", opacity: editSaving ? 0.7 : 1 }}
              >
                {editSaving ? "Saving..." : "Save Changes"}
              </button>
            </div>
          </form>
        </div>
      </div>
    )}
  </AdminShell>
  );
}
