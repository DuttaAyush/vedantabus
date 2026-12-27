"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import AdminShell from "@/components/layout/AdminShell";
import PackageEditModal from "@/components/modals/PackageEditModal";
import { adminFetch } from "@/lib/api";
import { getPreviewImageUrl } from "@/lib/packageMedia";

const CATEGORY_STYLES = {
  "Spiritual":     { bg: "rgba(254, 243, 199, 0.95)", color: "#B45309", icon: "temple_hindu" },
  "Domestic":      { bg: "rgba(204, 251, 241, 0.95)", color: "#0F766E", icon: "landscape" },
  "International": { bg: "rgba(224, 231, 255, 0.95)", color: "#4338CA", icon: "public" },
};

const STATUS_MAP = {
  "Active":   { bg: "#DCFCE7", color: "#166534", dot: "#16A34A" },
  "Draft":    { bg: "#FEF3C7", color: "#92400E", dot: "#D97706" },
  "Archived": { bg: "#FEE2E2", color: "#991B1B", dot: "#DC2626" },
};

// ── Component ─────────────────────────────────────────────────────────────────

export default function PackagesPage() {
  const [editingPackage, setEditingPackage] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [actionBusyId, setActionBusyId] = useState(null);
  const [actionFeedback, setActionFeedback] = useState({ type: "", message: "" });
  const [packagesList, setPackagesList] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [activeTab, setActiveTab] = useState("All");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState("Latest First");

  const loadPackages = () => {
    setLoading(true);
    setLoadError("");
    adminFetch('/api/admin/packages')
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok || data?.success === false) {
          throw new Error(data?.message || `Failed to load packages (${res.status})`);
        }
        const list = Array.isArray(data?.data)
          ? data.data
          : Array.isArray(data)
            ? data
            : data?.data?.packages || data?.packages || [];
        const mapped = list.map((p) => {
          const catRaw = (p.category || "Domestic").toString();
          const catFormatted = catRaw.charAt(0).toUpperCase() + catRaw.slice(1).toLowerCase();
          const it = typeof p.itinerary === "object" && p.itinerary ? p.itinerary : {};
          return {
            id: p.id.length > 8 ? p.id.slice(0, 8).toUpperCase() : p.id,
            realId: p.id,
            title: p.title,
            location: it.subtitle || it.route || p.destination || p.location || "India",
            duration: p.durationDays ? `${p.durationDays} Days` : (p.duration || ""),
            durationDays: p.durationDays || 5,
            exCity: p.startingCity ? `Ex: ${p.startingCity}` : (p.exCity || ""),
            price: Number(p.pricePerPerson ?? p.basePrice ?? p.price ?? 0).toLocaleString('en-IN'),
            priceNum: Number(p.pricePerPerson ?? p.basePrice ?? p.price ?? 0),
            image: it.image || p.image || "",
            rawItinerary: it,
            category: CATEGORY_STYLES[catFormatted] ? catFormatted : "Domestic",
            catIcon: catRaw.toUpperCase() === 'SPIRITUAL' ? 'temple_hindu' : catRaw.toUpperCase() === 'INTERNATIONAL' ? 'public' : 'landscape',
            status: p.isActive !== false ? "Active" : "Draft",
            createdAtMs: p.createdAt ? new Date(p.createdAt).getTime() : 0,
            gradient: "linear-gradient(135deg, #475569 0%, #1E293B 100%)",
            icon: catRaw.toUpperCase() === 'SPIRITUAL' ? 'temple_hindu' : catRaw.toUpperCase() === 'INTERNATIONAL' ? 'flight' : 'landscape',
            iconColor: "#F59E0B"
          };
        });
        setPackagesList(mapped);
      })
      .catch((err) => {
        setLoadError(err?.message || "Failed to load packages from backend.");
        setPackagesList([]);
      })
      .finally(() => {
        setLoading(false);
      });
  };

  useEffect(() => {
    loadPackages();
  }, []);

  const handleToggleArchive = async (pkg) => {
    const nextActive = pkg.status !== "Active";
    setActionBusyId(pkg.realId);
    setActionFeedback({ type: "", message: "" });
    try {
      const res = await adminFetch(`/api/admin/packages/${encodeURIComponent(pkg.realId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive: nextActive }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data?.success === false) {
        throw new Error(data?.message || "Failed to update package status.");
      }
      setActionFeedback({
        type: "success",
        message: nextActive ? `"${pkg.title}" restored to Active.` : `"${pkg.title}" archived (moved to Draft).`,
      });
      loadPackages();
    } catch (err) {
      setActionFeedback({ type: "error", message: err?.message || "Failed to update package status." });
    } finally {
      setActionBusyId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setActionBusyId(deleteTarget.realId);
    setActionFeedback({ type: "", message: "" });
    try {
      const res = await adminFetch(`/api/admin/packages/${encodeURIComponent(deleteTarget.realId)}`, {
        method: "DELETE",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data?.success === false) {
        throw new Error(data?.message || "Failed to delete package.");
      }
      setActionFeedback({
        type: "success",
        message: data?.message || `"${deleteTarget.title}" deleted.`,
      });
      setDeleteTarget(null);
      loadPackages();
    } catch (err) {
      setActionFeedback({ type: "error", message: err?.message || "Failed to delete package." });
    } finally {
      setActionBusyId(null);
    }
  };

  const filtered = packagesList
    .filter(p => {
      const matchTab = activeTab === "All" || p.category.toLowerCase() === activeTab.toLowerCase();
      const q = search.toLowerCase();
      const matchSearch = !q || p.title.toLowerCase().includes(q) || p.location.toLowerCase().includes(q);
      return matchTab && matchSearch;
    })
    .sort((a, b) => {
      if (sort === "Price: Low to High") return a.priceNum - b.priceNum;
      if (sort === "Price: High to Low") return b.priceNum - a.priceNum;
      if (sort === "Duration") return a.durationDays - b.durationDays;
      return b.createdAtMs - a.createdAtMs;
    });

  return (
    <AdminShell>
      {/* Breadcrumb */}
      <div style={{ display: "flex", alignItems: "center", gap: "0.375rem", marginBottom: "0.625rem", fontSize: "0.8125rem" }}>
        <Link href="/dashboard" style={{ color: "#64748B", textDecoration: "none" }}>Dashboard</Link>
        <span className="material-symbols-outlined" style={{ fontSize: 14, color: "#94A3B8" }}>chevron_right</span>
        <span style={{ color: "#0F172A", fontWeight: 500 }}>Packages</span>
      </div>

      {/* Header */}
      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", marginBottom: "1.25rem" }}>
        <div>
          <h1 style={{ fontFamily: "var(--font-inter, 'Inter', sans-serif)", fontSize: "1.875rem", fontWeight: 700, color: "#0F172A", lineHeight: 1.2, margin: 0 }}>
            Packages
          </h1>
          <p style={{ fontSize: "0.875rem", color: "#64748B", marginTop: "0.375rem" }}>
            Create, manage and showcase amazing holiday packages for your travellers.
          </p>
        </div>
        <Link href="/packages/new" style={{
          display: "inline-flex", alignItems: "center", gap: "0.375rem",
          padding: "0.5625rem 1.125rem",
          backgroundColor: "#B91C1C", color: "#fff",
          border: "none", borderRadius: 8,
          fontSize: "0.875rem", fontWeight: 600, textDecoration: "none",
          boxShadow: "0 1px 2px rgba(185,28,28,0.2)"
        }}>
          <span className="material-symbols-outlined" style={{ fontSize: 17 }}>add</span>
          Add New Package
        </Link>
      </div>

      {/* Filter Tabs & Toolbar Row */}
      <div style={{
        display: "flex", alignItems: "center", justifyContent: "space-between",
        gap: "1rem", marginBottom: "1.25rem", flexWrap: "wrap"
      }}>
        {/* Category Filter Tabs */}
        <div style={{ display: "flex", gap: "0.5rem" }}>
          {[
            { label: `All (${packagesList.length})`,           key: "All",           icon: null },
            { label: `Spiritual (${packagesList.filter(p => p.category.toLowerCase() === "spiritual").length})`,      key: "Spiritual",     icon: "temple_hindu", color: "#B45309" },
            { label: `Domestic (${packagesList.filter(p => p.category.toLowerCase() === "domestic").length})`,       key: "Domestic",      icon: "landscape",    color: "#0F766E" },
            { label: `International (${packagesList.filter(p => p.category.toLowerCase() === "international").length})`,  key: "International", icon: "public",       color: "#4338CA" },
          ].map(tab => {
            const isSelected = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                onClick={() => setActiveTab(tab.key)}
                style={{
                  display: "inline-flex", alignItems: "center", gap: "0.35rem",
                  padding: "0.4rem 0.875rem", borderRadius: 20,
                  fontSize: "0.78rem", fontWeight: 600, cursor: "pointer",
                  border: isSelected && tab.key === "All" ? "none" : isSelected ? `1.5px solid ${tab.color}` : "1px solid #E2E8F0",
                  backgroundColor: isSelected && tab.key === "All" ? "#B91C1C" : isSelected ? "#F8FAFC" : "#fff",
                  color: isSelected && tab.key === "All" ? "#fff" : isSelected ? "#0F172A" : "#64748B",
                  transition: "all 150ms",
                }}
              >
                {tab.icon && (
                  <span className="material-symbols-outlined" style={{ fontSize: 14, color: tab.color }}>{tab.icon}</span>
                )}
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Search & Sort Controls */}
        <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
          {/* Search box */}
          <div style={{ position: "relative", width: 220 }}>
            <span className="material-symbols-outlined" style={{
              position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)",
              fontSize: 16, color: "#94A3B8", pointerEvents: "none"
            }}>search</span>
            <input
              type="text"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search packages..."
              style={{
                width: "100%", paddingLeft: 32, paddingRight: 10, paddingTop: 7, paddingBottom: 7,
                border: "1px solid #E2E8F0", borderRadius: 8, fontSize: "0.8125rem",
                color: "#0F172A", backgroundColor: "#fff", outline: "none"
              }}
            />
          </div>

          {/* Sort dropdown */}
          <div style={{ position: "relative" }}>
            <select
              value={sort}
              onChange={e => setSort(e.target.value)}
              style={{
                padding: "0.4375rem 1.75rem 0.4375rem 0.75rem",
                border: "1px solid #E2E8F0", borderRadius: 8,
                fontSize: "0.8125rem", color: "#475569",
                backgroundColor: "#fff", cursor: "pointer", outline: "none",
                appearance: "none"
              }}
            >
              <option>Latest First</option>
              <option>Price: Low to High</option>
              <option>Price: High to Low</option>
              <option>Duration</option>
            </select>
            <span className="material-symbols-outlined" style={{
              position: "absolute", right: 8, top: "50%", transform: "translateY(-50%)",
              fontSize: 16, color: "#94A3B8", pointerEvents: "none"
            }}>expand_more</span>
          </div>
        </div>
      </div>

      {loading && (
        <div style={{ padding: "1rem", marginBottom: "1rem", borderRadius: 8, backgroundColor: "#F8FAFC", border: "1px solid #E2E8F0", color: "#64748B", fontSize: "0.875rem" }}>
          Loading packages from backend...
        </div>
      )}

      {loadError && (
        <div style={{ padding: "1rem", marginBottom: "1rem", borderRadius: 8, backgroundColor: "#FEF2F2", border: "1px solid #FECACA", color: "#B91C1C", fontSize: "0.875rem", fontWeight: 600 }}>
          {loadError}
        </div>
      )}

      {!loading && !loadError && filtered.length === 0 && (
        <div style={{ padding: "2rem", textAlign: "center", borderRadius: 12, backgroundColor: "#fff", border: "1px solid #F1F5F9", color: "#64748B", fontSize: "0.875rem" }}>
          No packages found.
        </div>
      )}

      {/* 4-Column Package Cards Grid */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: "1.25rem" }}>
        {filtered.map(pkg => {
          const cat = CATEGORY_STYLES[pkg.category] || CATEGORY_STYLES["Domestic"];
          const st = STATUS_MAP[pkg.status] || STATUS_MAP["Active"];
          return (
            <div
              key={pkg.id}
              style={{
                background: "#fff", borderRadius: 12,
                border: "1px solid #F1F5F9",
                boxShadow: "0 1px 4px rgba(0,0,0,0.06)",
                overflow: "hidden", display: "flex", flexDirection: "column",
                transition: "transform 150ms ease, box-shadow 150ms ease",
              }}
              onMouseEnter={e => {
                e.currentTarget.style.transform = "translateY(-2px)";
                e.currentTarget.style.boxShadow = "0 6px 12px rgba(0,0,0,0.08)";
              }}
              onMouseLeave={e => {
                e.currentTarget.style.transform = "translateY(0)";
                e.currentTarget.style.boxShadow = "0 1px 4px rgba(0,0,0,0.06)";
              }}
            >
              {/* Image / Gradient Banner with Floating Pills */}
              <div style={{
                height: 140, background: pkg.gradient,
                position: "relative", display: "flex",
                alignItems: "center", justifyContent: "center",
                overflow: "hidden"
              }}>
                {/* Background Pattern */}
                <div style={{
                  position: "absolute", inset: 0, opacity: 0.15,
                  backgroundImage: "radial-gradient(#fff 1px, transparent 1px)",
                  backgroundSize: "10px 10px"
                }} />

                {/* Big Center Icon (shown when no cover image or on image error) */}
                <span className="material-symbols-outlined" style={{
                  fontSize: 54, color: pkg.iconColor, opacity: 0.9, position: "relative", zIndex: 1
                }}>
                  {pkg.icon}
                </span>

                {/* Package Cover Image */}
                {pkg.image && (
                  <img
                    src={getPreviewImageUrl(pkg.image)}
                    alt={pkg.title}
                    loading="lazy"
                    onError={(e) => { e.currentTarget.style.display = "none"; }}
                    style={{
                      position: "absolute", inset: 0, width: "100%", height: "100%",
                      objectFit: "cover", zIndex: 1
                    }}
                  />
                )}

                {/* Subtle top scrim for badge readability */}
                {pkg.image && (
                  <div style={{
                    position: "absolute", inset: 0,
                    background: "linear-gradient(180deg, rgba(15,23,42,0.45) 0%, rgba(15,23,42,0.05) 55%, rgba(15,23,42,0.25) 100%)",
                    zIndex: 1, pointerEvents: "none"
                  }} />
                )}

                {/* Category Badge top-left */}
                <span style={{
                  position: "absolute", top: 10, left: 10,
                  display: "inline-flex", alignItems: "center", gap: "0.25rem",
                  padding: "0.2rem 0.55rem", borderRadius: 20,
                  backgroundColor: cat.bg, color: cat.color,
                  fontSize: "0.6875rem", fontWeight: 700,
                  backdropFilter: "blur(4px)", zIndex: 2
                }}>
                  <span className="material-symbols-outlined" style={{ fontSize: 12 }}>{cat.icon}</span>
                  {pkg.category}
                </span>

                {/* Favorite Heart top-right */}
                <button style={{
                  position: "absolute", top: 10, right: 10,
                  width: 28, height: 28, borderRadius: "50%",
                  backgroundColor: "rgba(0,0,0,0.25)", border: "none",
                  display: "flex", alignItems: "center", justifyContent: "center",
                  cursor: "pointer", color: "#fff", zIndex: 2
                }}>
                  <span className="material-symbols-outlined" style={{ fontSize: 16 }}>favorite_border</span>
                </button>
              </div>

              {/* Package Content Info */}
              <div style={{ padding: "1rem", flex: 1, display: "flex", flexDirection: "column" }}>
                <h3 style={{
                  margin: "0 0 0.35rem", fontSize: "0.9375rem", fontWeight: 700,
                  color: "#0F172A", lineHeight: 1.3
                }}>
                  {pkg.title}
                </h3>

                <div style={{ display: "flex", alignItems: "center", gap: "0.25rem", fontSize: "0.72rem", color: "#64748B", marginBottom: "0.625rem" }}>
                  <span className="material-symbols-outlined" style={{ fontSize: 14, color: "#94A3B8" }}>location_on</span>
                  {pkg.location}
                </div>

                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: "0.72rem", color: "#64748B", marginBottom: "0.875rem" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "0.25rem" }}>
                    <span className="material-symbols-outlined" style={{ fontSize: 14, color: "#94A3B8" }}>calendar_today</span>
                    {pkg.duration}
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: "0.25rem" }}>
                    <span className="material-symbols-outlined" style={{ fontSize: 14, color: "#94A3B8" }}>flight_takeoff</span>
                    {pkg.exCity}
                  </div>
                </div>

                {/* Price & Status Row */}
                <div style={{
                  display: "flex", alignItems: "center", justifyContent: "space-between",
                  marginTop: "auto", paddingTop: "0.75rem", borderTop: "1px solid #F1F5F9"
                }}>
                  <div>
                    <div style={{ fontSize: "1.0625rem", fontWeight: 800, color: "#0F172A" }}>
                      ₹ {pkg.price}
                    </div>
                    <div style={{ fontSize: "0.65rem", color: "#94A3B8" }}>per person</div>
                  </div>

                  <span style={{
                    display: "inline-flex", alignItems: "center", gap: "0.3rem",
                    padding: "0.2rem 0.55rem", borderRadius: 4,
                    backgroundColor: st.bg, color: st.color,
                    fontSize: "0.7rem", fontWeight: 600
                  }}>
                    <span style={{ width: 6, height: 6, borderRadius: "50%", backgroundColor: st.dot }} />
                    {pkg.status}
                  </span>
                </div>

                {/* 3 Action Buttons Footer */}
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "0.375rem", marginTop: "0.875rem" }}>
                  <button
                    type="button"
                    onClick={() => setEditingPackage(pkg)}
                    style={{
                      display: "flex", alignItems: "center", justifyContent: "center", gap: "0.2rem",
                      padding: "0.35rem 0", borderRadius: 6,
                      border: "1px solid #E2E8F0", backgroundColor: "#fff",
                      color: "#475569", fontSize: "0.72rem", fontWeight: 500,
                      cursor: "pointer"
                    }}
                  >
                    <span className="material-symbols-outlined" style={{ fontSize: 13 }}>edit</span>
                    Edit
                  </button>

                  <button
                    type="button"
                    disabled={actionBusyId === pkg.realId}
                    onClick={() => handleToggleArchive(pkg)}
                    style={{
                      display: "flex", alignItems: "center", justifyContent: "center", gap: "0.2rem",
                      padding: "0.35rem 0", borderRadius: 6,
                      border: "1px solid #E2E8F0", backgroundColor: "#fff",
                      color: "#475569", fontSize: "0.72rem", fontWeight: 500,
                      cursor: actionBusyId === pkg.realId ? "not-allowed" : "pointer",
                      opacity: actionBusyId === pkg.realId ? 0.6 : 1
                    }}
                  >
                    <span className="material-symbols-outlined" style={{ fontSize: 13 }}>
                      {pkg.status === "Active" ? "archive" : "unarchive"}
                    </span>
                    {pkg.status === "Active" ? "Archive" : "Restore"}
                  </button>

                  <button
                    type="button"
                    disabled={actionBusyId === pkg.realId}
                    onClick={() => setDeleteTarget(pkg)}
                    style={{
                      display: "flex", alignItems: "center", justifyContent: "center", gap: "0.2rem",
                      padding: "0.35rem 0", borderRadius: 6,
                      border: "1px solid #FEE2E2", backgroundColor: "#FFF5F5",
                      color: "#DC2626", fontSize: "0.72rem", fontWeight: 500,
                      cursor: actionBusyId === pkg.realId ? "not-allowed" : "pointer",
                      opacity: actionBusyId === pkg.realId ? 0.6 : 1
                    }}
                  >
                    <span className="material-symbols-outlined" style={{ fontSize: 13 }}>delete</span>
                    Delete
                  </button>
                </div>

              </div>

            </div>
          );
        })}
      </div>

      {actionFeedback.message && (
        <div
          style={{
            position: "fixed",
            bottom: 24,
            right: 24,
            zIndex: 60,
            padding: "0.75rem 1.125rem",
            borderRadius: 10,
            backgroundColor: actionFeedback.type === "error" ? "#FEF2F2" : "#ECFDF5",
            border: actionFeedback.type === "error" ? "1px solid #FECACA" : "1px solid #A7F3D0",
            color: actionFeedback.type === "error" ? "#B91C1C" : "#065F46",
            fontSize: "0.8125rem",
            fontWeight: 600,
            boxShadow: "0 10px 25px rgba(15,23,42,0.12)",
            display: "flex",
            alignItems: "center",
            gap: "0.625rem",
          }}
        >
          <span>{actionFeedback.message}</span>
          <button
            type="button"
            onClick={() => setActionFeedback({ type: "", message: "" })}
            style={{ background: "none", border: "none", cursor: "pointer", fontWeight: 700, color: "inherit" }}
          >
            ✕
          </button>
        </div>
      )}

      {deleteTarget && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 70,
            backgroundColor: "rgba(15,23,42,0.55)",
            backdropFilter: "blur(3px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "1rem",
          }}
        >
          <div
            style={{
              backgroundColor: "#fff",
              borderRadius: 14,
              maxWidth: 420,
              width: "100%",
              padding: "1.5rem",
              boxShadow: "0 20px 40px rgba(15,23,42,0.22)",
              border: "1px solid #E2E8F0",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "0.75rem", marginBottom: "0.75rem" }}>
              <div
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: 10,
                  backgroundColor: "#FEE2E2",
                  color: "#DC2626",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  flexShrink: 0,
                }}
              >
                <span className="material-symbols-outlined" style={{ fontSize: 22 }}>delete_forever</span>
              </div>
              <div>
                <h3 style={{ margin: 0, fontSize: "1.0625rem", fontWeight: 700, color: "#0F172A" }}>
                  Delete Package?
                </h3>
                <div style={{ fontSize: "0.75rem", color: "#64748B" }}>
                  This action cannot be undone.
                </div>
              </div>
            </div>
            <p style={{ margin: "0 0 1.25rem", fontSize: "0.8125rem", color: "#475569", lineHeight: 1.5 }}>
              Are you sure you want to delete <strong>{deleteTarget.title}</strong>? If this package already has customer bookings, it will be deactivated instead to preserve booking records.
            </p>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.625rem" }}>
              <button
                type="button"
                disabled={actionBusyId === deleteTarget.realId}
                onClick={() => setDeleteTarget(null)}
                style={{
                  padding: "0.5rem 1rem",
                  borderRadius: 8,
                  border: "1px solid #E2E8F0",
                  backgroundColor: "#fff",
                  color: "#475569",
                  fontSize: "0.8125rem",
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={actionBusyId === deleteTarget.realId}
                onClick={handleConfirmDelete}
                style={{
                  padding: "0.5rem 1.125rem",
                  borderRadius: 8,
                  border: "none",
                  backgroundColor: "#DC2626",
                  color: "#fff",
                  fontSize: "0.8125rem",
                  fontWeight: 600,
                  cursor: actionBusyId === deleteTarget.realId ? "not-allowed" : "pointer",
                  opacity: actionBusyId === deleteTarget.realId ? 0.7 : 1,
                }}
              >
                {actionBusyId === deleteTarget.realId ? "Deleting..." : "Confirm Delete"}
              </button>
            </div>
          </div>
        </div>
      )}

      <PackageEditModal
        isOpen={Boolean(editingPackage)}
        onClose={() => setEditingPackage(null)}
        packageId={editingPackage?.realId || editingPackage?.id}
        initialPackage={editingPackage}
        onUpdated={loadPackages}
      />
    </AdminShell>
  );
}
