"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import AdminShell from "@/components/layout/AdminShell";
import { adminFetch } from "@/lib/api";

export default function OffersPage() {
  const [offers, setOffers] = useState([]);
  const [stats, setStats] = useState({
    activeCount: 0,
    totalRedemptions: 0,
    totalDiscountGiven: 0,
    topPerformingCode: "—",
    topPerformingCount: 0,
  });
  const [showModal, setShowModal] = useState(false);
  const [editingOffer, setEditingOffer] = useState(null);
  const [formCode, setFormCode] = useState("");
  const [formDescription, setFormDescription] = useState("");
  const [formDiscountPct, setFormDiscountPct] = useState("");
  const [formMaxDiscount, setFormMaxDiscount] = useState("");
  const [formMinBooking, setFormMinBooking] = useState("0");
  const [formMaxUsage, setFormMaxUsage] = useState("500");
  const [formValidUntil, setFormValidUntil] = useState("");
  const [formApplicableOn, setFormApplicableOn] = useState("ALL");
  const [formIsHidden, setFormIsHidden] = useState(false);
  const [formError, setFormError] = useState("");
  const [isSaving, setIsSaving] = useState(false);

  const defaultValidUntilInput = () => {
    const d = new Date();
    d.setMonth(d.getMonth() + 3);
    return d.toISOString().split("T")[0];
  };

  const formatScope = (scope) => {
    if (scope === "BUS") return "Bus Tickets";
    if (scope === "PACKAGE") return "Holiday Packages";
    return "All Bookings";
  };

  const loadOffers = () => {
    adminFetch('/api/admin/offers')
      .then(res => res.json())
      .then(data => {
        const payload = data.data || data;
        const list = Array.isArray(payload) ? payload : payload.offers || [];
        if (payload?.stats) {
          setStats(payload.stats);
        }
        if (Array.isArray(list)) {
          const mapped = list.map((o) => {
            const derivedStatus =
              o.derivedStatus ||
              (o.isActive === false
                ? "Inactive"
                : o.validUntil && new Date(o.validUntil) < new Date()
                ? "Expired"
                : Number(o.usageCount || 0) >= Number(o.maxUsage || 500)
                ? "Used Up"
                : "Active");
            const pct = Number(o.discountPercentage || 0);
            const isFlat = pct === 0;
            const maxDisc = Number(o.maxDiscountAmount || 0);
            const minBook = Number(o.minBookingAmount || 0);
            const autoTitle = isFlat
              ? `Flat ₹${maxDisc.toLocaleString("en-IN")} Off`
              : maxDisc > 0
              ? `Special Offer: ${pct}% Off (Up to ₹${maxDisc.toLocaleString("en-IN")})`
              : `Special Offer: ${pct}% Off`;
            return {
              id: o.id,
              displayId: o.id.length > 8 ? o.id.slice(0, 8).toUpperCase() : o.id,
              code: o.code,
              description: o.description || "",
              title: (o.description && o.description.trim()) || autoTitle,
              type: isFlat ? "Flat Discount" : "Percentage",
              discount: isFlat
                ? `Flat ₹${maxDisc.toLocaleString("en-IN")}`
                : maxDisc > 0
                ? `${pct}% (Max ₹${maxDisc.toLocaleString("en-IN")})`
                : `${pct}% (No Cap)`,
              minBooking: minBook > 0 ? `₹${minBook.toLocaleString("en-IN")}` : "No Minimum",
              validTill: o.validUntil ? new Date(o.validUntil).toLocaleDateString("en-GB", { day: '2-digit', month: 'short', year: 'numeric' }) : "—",
              rawValidUntil: o.validUntil ? new Date(o.validUntil).toISOString().split("T")[0] : defaultValidUntilInput(),
              discountPercentage: pct,
              maxDiscountAmount: maxDisc,
              minBookingAmount: minBook,
              applicableOn: o.applicableOn || "ALL",
              usageCount: Number(o.usageCount || 0),
              maxUsage: Number(o.maxUsage || 500),
              category: formatScope(o.applicableOn),
              status: derivedStatus,
              isActiveFlag: o.isActive !== false,
              isHidden: Boolean(o.isHidden),
            };
          });
          setOffers(mapped);
        }
      })
      .catch(() => {});
  };

  useEffect(() => {
    loadOffers();
  }, []);

  const handleToggleOfferStatus = async (id) => {
    const target = offers.find(o => o.id === id);
    if (!target) return;
    const nextActive = !target.isActiveFlag;
    try {
      await adminFetch(`/api/admin/offers/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: nextActive }),
      });
      loadOffers();
    } catch {
      loadOffers();
    }
  };

  const handleToggleOfferHidden = async (id) => {
    const target = offers.find(o => o.id === id);
    if (!target) return;
    const nextHidden = !target.isHidden;
    try {
      await adminFetch(`/api/admin/offers/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isHidden: nextHidden }),
      });
      loadOffers();
    } catch {
      loadOffers();
    }
  };

  const openCreateModal = () => {
    setEditingOffer(null);
    setFormCode("");
    setFormDescription("");
    setFormDiscountPct("");
    setFormMaxDiscount("");
    setFormMinBooking("0");
    setFormMaxUsage("500");
    setFormValidUntil(defaultValidUntilInput());
    setFormApplicableOn("ALL");
    setFormIsHidden(false);
    setFormError("");
    setShowModal(true);
  };

  const openEditModal = (offer) => {
    setEditingOffer(offer);
    setFormCode(offer.code || "");
    setFormDescription(offer.description || "");
    setFormDiscountPct(offer.discountPercentage > 0 ? String(offer.discountPercentage) : "");
    setFormMaxDiscount(offer.maxDiscountAmount > 0 ? String(offer.maxDiscountAmount) : "");
    setFormMinBooking(String(offer.minBookingAmount ?? 0));
    setFormMaxUsage(String(offer.maxUsage || 500));
    setFormValidUntil(offer.rawValidUntil || defaultValidUntilInput());
    setFormApplicableOn(offer.applicableOn || "ALL");
    setFormIsHidden(Boolean(offer.isHidden));
    setFormError("");
    setShowModal(true);
  };

  const handleSaveOffer = async (e) => {
    e.preventDefault();
    setFormError("");
    const cleanCode = formCode.trim().toUpperCase();
    const discountNum = formDiscountPct.trim() === "" ? 0 : Number(formDiscountPct);
    const maxDiscountNum = formMaxDiscount.trim() === "" ? 0 : Number(formMaxDiscount);
    const minBookingNum = formMinBooking.trim() === "" ? 0 : Number(formMinBooking);
    const maxUsageNum = Number(formMaxUsage);

    if (!cleanCode) {
      setFormError("Coupon code is required.");
      return;
    }
    if (!Number.isFinite(discountNum) || discountNum < 0 || discountNum > 100) {
      setFormError("Discount percentage must be between 0 and 100.");
      return;
    }
    if (!Number.isFinite(maxDiscountNum) || maxDiscountNum < 0) {
      setFormError("Maximum discount amount (₹) must be 0 or greater.");
      return;
    }
    if (Math.round(discountNum) <= 0 && maxDiscountNum <= 0) {
      setFormError("Please enter at least a Discount (%) or a Maximum Discount (₹).");
      return;
    }
    if (!Number.isFinite(minBookingNum) || minBookingNum < 0) {
      setFormError("Minimum booking amount (₹) must be 0 or greater.");
      return;
    }
    if (!Number.isInteger(maxUsageNum) || maxUsageNum < 1) {
      setFormError("Max usage limit must be a positive whole number.");
      return;
    }
    if (!formValidUntil) {
      setFormError("Valid until date is required.");
      return;
    }

    const validUntilIso = new Date(`${formValidUntil}T23:59:59.000Z`).toISOString();
    const payload = {
      code: cleanCode,
      description: formDescription.trim() || null,
      discountPercentage: Math.round(discountNum),
      maxDiscountAmount: maxDiscountNum,
      minBookingAmount: minBookingNum,
      maxUsage: maxUsageNum,
      validUntil: validUntilIso,
      applicableOn: formApplicableOn,
      isHidden: formIsHidden,
    };

    setIsSaving(true);
    try {
      const res = await adminFetch(
        editingOffer ? `/api/admin/offers/${editingOffer.id}` : '/api/admin/offers',
        {
          method: editingOffer ? 'PATCH' : 'POST',
          body: JSON.stringify(payload),
        }
      );
      const data = await res.json();
      if (res.ok) {
        loadOffers();
        setShowModal(false);
        setEditingOffer(null);
      } else {
        setFormError(data.message || `Failed to ${editingOffer ? 'update' : 'create'} offer.`);
      }
    } catch {
      setFormError(`Network error ${editingOffer ? 'updating' : 'creating'} offer.`);
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteOffer = async (offer) => {
    if (typeof window !== "undefined" && !window.confirm(`Delete coupon ${offer.code}?`)) return;
    try {
      const res = await adminFetch(`/api/admin/offers/${offer.id}`, { method: 'DELETE' });
      if (res.ok) loadOffers();
    } catch {
      loadOffers();
    }
  };

  return (
    <AdminShell>
      {/* Breadcrumb */}
      <div style={{ display: "flex", alignItems: "center", gap: "0.375rem", marginBottom: "0.625rem", fontSize: "0.8125rem" }}>
        <Link href="/dashboard" style={{ color: "#64748B", textDecoration: "none" }}>Dashboard</Link>
        <span className="material-symbols-outlined" style={{ fontSize: 14, color: "#94A3B8" }}>chevron_right</span>
        <span style={{ color: "#0F172A", fontWeight: 500 }}>Offers & Promotions</span>
      </div>

      {/* Header */}
      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", marginBottom: "1.25rem", flexWrap: "wrap", gap: "1rem" }}>
        <div>
          <h1 style={{ fontFamily: "var(--font-inter, 'Inter', sans-serif)", fontSize: "1.875rem", fontWeight: 700, color: "#0F172A", lineHeight: 1.2, margin: 0 }}>
            Offers & Coupons
          </h1>
          <p style={{ fontSize: "0.875rem", color: "#64748B", marginTop: "0.375rem" }}>
            Create promotional discount codes and manage seasonal campaign vouchers.
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          style={{
            display: "inline-flex", alignItems: "center", gap: "0.375rem",
            padding: "0.5625rem 1.125rem", backgroundColor: "#B91C1C", color: "#fff",
            border: "none", borderRadius: 8, fontSize: "0.875rem", fontWeight: 600,
            cursor: "pointer", boxShadow: "0 1px 2px rgba(185,28,28,0.2)"
          }}
        >
          <span className="material-symbols-outlined" style={{ fontSize: 18 }}>add</span>
          Create New Coupon
        </button>
      </div>

      {/* Summary Row */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: "1rem", marginBottom: "1.25rem" }}>
        <div style={{ background: "#fff", borderRadius: 12, padding: "1rem", border: "1px solid #F1F5F9", boxShadow: "0 1px 4px rgba(0,0,0,0.05)" }}>
          <div style={{ fontSize: "0.72rem", color: "#94A3B8" }}>Active Promo Codes</div>
          <div style={{ fontSize: "1.5rem", fontWeight: 800, color: "#0F172A", margin: "0.2rem 0" }}>
            {stats.activeCount}
          </div>
          <div style={{ fontSize: "0.6875rem", color: "#16A34A", fontWeight: 600 }}>Currently redeemable</div>
        </div>
        <div style={{ background: "#fff", borderRadius: 12, padding: "1rem", border: "1px solid #F1F5F9", boxShadow: "0 1px 4px rgba(0,0,0,0.05)" }}>
          <div style={{ fontSize: "0.72rem", color: "#94A3B8" }}>Total Redemptions</div>
          <div style={{ fontSize: "1.5rem", fontWeight: 800, color: "#0F172A", margin: "0.2rem 0" }}>
            {stats.totalRedemptions.toLocaleString("en-IN")}
          </div>
          <div style={{ fontSize: "0.6875rem", color: "#64748B" }}>Across all campaigns</div>
        </div>
        <div style={{ background: "#fff", borderRadius: 12, padding: "1rem", border: "1px solid #F1F5F9", boxShadow: "0 1px 4px rgba(0,0,0,0.05)" }}>
          <div style={{ fontSize: "0.72rem", color: "#94A3B8" }}>Discount Given</div>
          <div style={{ fontSize: "1.5rem", fontWeight: 800, color: "#B91C1C", margin: "0.2rem 0" }}>
            ₹ {Number(stats.totalDiscountGiven || 0).toLocaleString("en-IN")}
          </div>
          <div style={{ fontSize: "0.6875rem", color: "#64748B" }}>Customer savings generated</div>
        </div>
        <div style={{ background: "#fff", borderRadius: 12, padding: "1rem", border: "1px solid #F1F5F9", boxShadow: "0 1px 4px rgba(0,0,0,0.05)" }}>
          <div style={{ fontSize: "0.72rem", color: "#94A3B8" }}>Top Performing Code</div>
          <div style={{ fontSize: "1.25rem", fontWeight: 800, color: "#2563EB", margin: "0.2rem 0" }}>
            {stats.topPerformingCode}
          </div>
          <div style={{ fontSize: "0.6875rem", color: "#64748B" }}>{stats.topPerformingCount} redemptions</div>
        </div>
      </div>

      {/* Offers Cards Grid */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: "1.25rem" }}>
        {offers.map(o => {
          const isActive = o.status === "Active";
          const usagePercent = Math.min(100, Math.round((o.usageCount / o.maxUsage) * 100));

          return (
            <div
              key={o.id}
              style={{
                background: "#fff",
                borderRadius: 12,
                border: "1px solid #E2E8F0",
                boxShadow: "0 1px 4px rgba(0,0,0,0.05)",
                overflow: "hidden",
                display: "flex",
                flexDirection: "column",
                opacity: isActive ? 1 : 0.7,
                transition: "opacity 200ms ease, box-shadow 200ms ease",
              }}
            >
              {/* Card Top Banner with Dashed Coupon Border */}
              <div style={{
                padding: "1rem 1.25rem",
                backgroundColor: isActive ? "#FFF5F5" : "#F8FAFC",
                borderBottom: "1.5px dashed #CBD5E1",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between"
              }}>
                <div style={{
                  padding: "0.3rem 0.65rem",
                  borderRadius: 6,
                  border: isActive ? "1.5px dashed #DC2626" : "1px dashed #94A3B8",
                  backgroundColor: "#fff",
                  fontFamily: "monospace",
                  fontSize: "1rem",
                  fontWeight: 800,
                  color: isActive ? "#B91C1C" : "#64748B",
                  letterSpacing: "0.08em"
                }}>
                  {o.code}
                </div>

                {/* Active / Inactive Toggle Switch */}
                <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                  <span style={{
                    padding: "0.2rem 0.5rem", borderRadius: 4,
                    backgroundColor: isActive ? "#DCFCE7" : o.status === "Expired" || o.status === "Used Up" ? "#FEF2F2" : "#F1F5F9",
                    color: isActive ? "#166534" : o.status === "Expired" || o.status === "Used Up" ? "#B91C1C" : "#64748B",
                    fontSize: "0.6875rem", fontWeight: 700
                  }}>
                    {o.status}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleToggleOfferStatus(o.id)}
                    title={isActive ? "Click to set Inactive" : "Click to set Active"}
                    aria-label={`Toggle offer ${o.code} active status`}
                    style={{
                      width: 36,
                      height: 20,
                      borderRadius: 10,
                      backgroundColor: isActive ? "#16A34A" : "#CBD5E1",
                      border: "none",
                      cursor: "pointer",
                      position: "relative",
                      padding: 0,
                      transition: "background-color 200ms ease",
                      outline: "none",
                      display: "inline-block",
                      flexShrink: 0,
                    }}
                  >
                    <span
                      style={{
                        position: "absolute",
                        top: 2,
                        left: isActive ? 18 : 2,
                        width: 16,
                        height: 16,
                        borderRadius: "50%",
                        backgroundColor: "#FFFFFF",
                        boxShadow: "0 1px 3px rgba(0,0,0,0.25)",
                        transition: "left 200ms ease",
                      }}
                    />
                  </button>
                </div>
              </div>

              {/* Card Body */}
              <div style={{ padding: "1.25rem", flex: 1, display: "flex", flexDirection: "column" }}>
                <h3 style={{ margin: "0 0 0.35rem", fontSize: "0.9375rem", fontWeight: 700, color: "#0F172A", lineHeight: 1.3 }}>
                  {o.title}
                </h3>
                <div style={{ fontSize: "0.75rem", color: "#64748B", marginBottom: "1rem" }}>
                  Applicable on: <strong>{o.category}</strong>
                </div>

                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.75rem", marginBottom: "1rem", fontSize: "0.75rem" }}>
                  <div>
                    <span style={{ color: "#94A3B8" }}>Discount:</span>
                    <div style={{ fontWeight: 800, color: "#0F172A", fontSize: "0.875rem" }}>{o.discount}</div>
                  </div>
                  <div>
                    <span style={{ color: "#94A3B8" }}>Min Booking:</span>
                    <div style={{ fontWeight: 700, color: "#0F172A", fontSize: "0.875rem" }}>{o.minBooking}</div>
                  </div>
                </div>

                {/* Visibility / Hidden Toggle */}
                <div style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  padding: "0.5rem 0.75rem",
                  marginBottom: "0.875rem",
                  borderRadius: 8,
                  backgroundColor: o.isHidden ? "#FEF3C7" : "#F8FAFC",
                  border: o.isHidden ? "1px solid #FDE68A" : "1px solid #E2E8F0",
                }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "0.4rem" }}>
                    <span className="material-symbols-outlined" style={{ fontSize: 16, color: o.isHidden ? "#B45309" : "#64748B" }}>
                      {o.isHidden ? "visibility_off" : "visibility"}
                    </span>
                    <span style={{ fontSize: "0.75rem", fontWeight: 600, color: o.isHidden ? "#92400E" : "#475569" }}>
                      {o.isHidden ? "Hidden (Code Only)" : "Visible in Public List"}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleToggleOfferHidden(o.id)}
                    title={o.isHidden ? "Click to show in available coupons" : "Click to hide from available coupons (code only)"}
                    aria-label={`Toggle offer ${o.code} hidden status`}
                    style={{
                      width: 36,
                      height: 20,
                      borderRadius: 10,
                      backgroundColor: o.isHidden ? "#D97706" : "#CBD5E1",
                      border: "none",
                      cursor: "pointer",
                      position: "relative",
                      padding: 0,
                      transition: "background-color 200ms ease",
                      outline: "none",
                      display: "inline-block",
                      flexShrink: 0,
                    }}
                  >
                    <span
                      style={{
                        position: "absolute",
                        top: 2,
                        left: o.isHidden ? 18 : 2,
                        width: 16,
                        height: 16,
                        borderRadius: "50%",
                        backgroundColor: "#FFFFFF",
                        boxShadow: "0 1px 3px rgba(0,0,0,0.25)",
                        transition: "left 200ms ease",
                      }}
                    />
                  </button>
                </div>

                {/* Usage meter */}
                <div style={{ marginTop: "auto", paddingTop: "0.75rem", borderTop: "1px solid #F1F5F9" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.72rem", color: "#64748B", marginBottom: "0.35rem" }}>
                    <span>Redeemed: <strong>{o.usageCount}</strong> / {o.maxUsage}</span>
                    <span>Valid till {o.validTill}</span>
                  </div>
                  <div style={{ width: "100%", height: 6, backgroundColor: "#F1F5F9", borderRadius: 3, overflow: "hidden", marginBottom: "0.875rem" }}>
                    <div style={{ width: `${usagePercent}%`, height: "100%", backgroundColor: !isActive ? "#94A3B8" : "#B91C1C", borderRadius: 3 }} />
                  </div>

                  {/* Card Actions */}
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", gap: "0.5rem" }}>
                    <button
                      type="button"
                      onClick={() => openEditModal(o)}
                      aria-label={`Edit offer ${o.code}`}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "0.3rem",
                        padding: "0.35rem 0.7rem",
                        borderRadius: 6,
                        border: "1px solid #CBD5E1",
                        backgroundColor: "#fff",
                        color: "#334155",
                        fontSize: "0.75rem",
                        fontWeight: 600,
                        cursor: "pointer",
                      }}
                    >
                      <span className="material-symbols-outlined" style={{ fontSize: 15 }}>edit</span>
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteOffer(o)}
                      aria-label={`Delete offer ${o.code}`}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "0.25rem",
                        padding: "0.35rem 0.65rem",
                        borderRadius: 6,
                        border: "1px solid #FECACA",
                        backgroundColor: "#FEF2F2",
                        color: "#B91C1C",
                        fontSize: "0.75rem",
                        fontWeight: 600,
                        cursor: "pointer",
                      }}
                    >
                      <span className="material-symbols-outlined" style={{ fontSize: 15 }}>delete</span>
                      Delete
                    </button>
                  </div>
                </div>
              </div>

            </div>
          );
        })}
      </div>

      {/* Create / Edit Coupon Modal */}
      {showModal && (
        <div style={{
          position: "fixed", inset: 0, backgroundColor: "rgba(0,0,0,0.5)",
          display: "flex", alignItems: "center", justifyContent: "center", zIndex: 100
        }}>
          <div style={{
            backgroundColor: "#fff", borderRadius: 12, width: 460,
            padding: "1.5rem", boxShadow: "0 10px 25px rgba(0,0,0,0.2)"
          }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "1rem" }}>
              <h3 style={{ margin: 0, fontSize: "1.125rem", fontWeight: 700, color: "#0F172A" }}>
                {editingOffer ? `Edit Coupon (${editingOffer.code})` : "Create Promo Coupon"}
              </h3>
              <button type="button" onClick={() => setShowModal(false)} style={{ background: "none", border: "none", cursor: "pointer", color: "#94A3B8" }}>
                <span className="material-symbols-outlined" style={{ fontSize: 20 }}>close</span>
              </button>
            </div>

            <form onSubmit={handleSaveOffer}>
              {formError && (
                <div style={{ padding: "0.5rem 0.75rem", marginBottom: "0.875rem", borderRadius: 6, backgroundColor: "#FEF2F2", border: "1px solid #FECACA", color: "#B91C1C", fontSize: "0.75rem", fontWeight: 600 }}>
                  {formError}
                </div>
              )}

              <div style={{ marginBottom: "0.875rem" }}>
                <label style={{ display: "block", fontSize: "0.75rem", fontWeight: 600, color: "#475569", marginBottom: "0.3rem" }}>
                  Coupon Code
                </label>
                <input
                  type="text"
                  placeholder="e.g. FESTIVE200"
                  value={formCode}
                  onChange={e => setFormCode(e.target.value)}
                  style={{ width: "100%", padding: "0.5rem", border: "1px solid #CBD5E1", borderRadius: 6, fontSize: "0.8125rem", textTransform: "uppercase" }}
                  required
                />
              </div>

              <div style={{ marginBottom: "0.875rem" }}>
                <label style={{ display: "block", fontSize: "0.75rem", fontWeight: 600, color: "#475569", marginBottom: "0.3rem" }}>
                  Offer Description <span style={{ fontWeight: 400, color: "#94A3B8" }}>(optional)</span>
                </label>
                <input
                  type="text"
                  placeholder="e.g. Flat ₹200 off on festive bus rides"
                  value={formDescription}
                  onChange={e => setFormDescription(e.target.value)}
                  style={{ width: "100%", padding: "0.5rem", border: "1px solid #CBD5E1", borderRadius: 6, fontSize: "0.8125rem" }}
                />
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.75rem", marginBottom: "0.875rem" }}>
                <div>
                  <label style={{ display: "block", fontSize: "0.75rem", fontWeight: 600, color: "#475569", marginBottom: "0.3rem" }}>
                    Discount (%) <span style={{ fontWeight: 400, color: "#94A3B8" }}>(optional)</span>
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    placeholder="Blank = Flat ₹"
                    value={formDiscountPct}
                    onChange={e => setFormDiscountPct(e.target.value)}
                    style={{ width: "100%", padding: "0.5rem", border: "1px solid #CBD5E1", borderRadius: 6, fontSize: "0.8125rem" }}
                  />
                </div>
                <div>
                  <label style={{ display: "block", fontSize: "0.75rem", fontWeight: 600, color: "#475569", marginBottom: "0.3rem" }}>
                    Maximum Discount (₹) <span style={{ fontWeight: 400, color: "#94A3B8" }}>(optional)</span>
                  </label>
                  <input
                    type="number"
                    min="0"
                    placeholder="e.g. 500"
                    value={formMaxDiscount}
                    onChange={e => setFormMaxDiscount(e.target.value)}
                    style={{ width: "100%", padding: "0.5rem", border: "1px solid #CBD5E1", borderRadius: 6, fontSize: "0.8125rem" }}
                  />
                </div>
              </div>
              <p style={{ fontSize: "0.7rem", color: "#64748B", marginTop: "-0.5rem", marginBottom: "0.875rem" }}>
                Fill at least one: Discount (%) or Maximum Discount (₹). Leaving Discount (%) blank applies Maximum Discount (₹) as a flat discount.
              </p>

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.75rem", marginBottom: "0.875rem" }}>
                <div>
                  <label style={{ display: "block", fontSize: "0.75rem", fontWeight: 600, color: "#475569", marginBottom: "0.3rem" }}>
                    Minimum Booking (₹)
                  </label>
                  <input
                    type="number"
                    min="0"
                    placeholder="0"
                    value={formMinBooking}
                    onChange={e => setFormMinBooking(e.target.value)}
                    style={{ width: "100%", padding: "0.5rem", border: "1px solid #CBD5E1", borderRadius: 6, fontSize: "0.8125rem" }}
                  />
                </div>
                <div>
                  <label style={{ display: "block", fontSize: "0.75rem", fontWeight: 600, color: "#475569", marginBottom: "0.3rem" }}>
                    Max Redemptions
                  </label>
                  <input
                    type="number"
                    min="1"
                    placeholder="500"
                    value={formMaxUsage}
                    onChange={e => setFormMaxUsage(e.target.value)}
                    style={{ width: "100%", padding: "0.5rem", border: "1px solid #CBD5E1", borderRadius: 6, fontSize: "0.8125rem" }}
                    required
                  />
                </div>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.75rem", marginBottom: "0.875rem" }}>
                <div>
                  <label style={{ display: "block", fontSize: "0.75rem", fontWeight: 600, color: "#475569", marginBottom: "0.3rem" }}>
                    Applies To
                  </label>
                  <select
                    value={formApplicableOn}
                    onChange={e => setFormApplicableOn(e.target.value)}
                    style={{ width: "100%", padding: "0.5rem", border: "1px solid #CBD5E1", borderRadius: 6, fontSize: "0.8125rem", backgroundColor: "#fff" }}
                  >
                    <option value="ALL">All Services</option>
                    <option value="BUS">Bus Tickets</option>
                    <option value="PACKAGE">Holiday Packages</option>
                  </select>
                </div>
                <div>
                  <label style={{ display: "block", fontSize: "0.75rem", fontWeight: 600, color: "#475569", marginBottom: "0.3rem" }}>
                    Valid Until
                  </label>
                  <input
                    type="date"
                    value={formValidUntil}
                    onChange={e => setFormValidUntil(e.target.value)}
                    style={{ width: "100%", padding: "0.5rem", border: "1px solid #CBD5E1", borderRadius: 6, fontSize: "0.8125rem" }}
                    required
                  />
                </div>
              </div>

              <label style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginBottom: "1.25rem", fontSize: "0.8125rem", color: "#334155", cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={formIsHidden}
                  onChange={(e) => setFormIsHidden(e.target.checked)}
                />
                <span>Hide from public coupons list (users can still apply via code)</span>
              </label>

              <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.5rem" }}>
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  disabled={isSaving}
                  style={{ padding: "0.5rem 1rem", border: "1px solid #E2E8F0", borderRadius: 6, backgroundColor: "#fff", cursor: "pointer", fontSize: "0.8125rem" }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  style={{ padding: "0.5rem 1.25rem", border: "none", borderRadius: 6, backgroundColor: "#B91C1C", color: "#fff", fontWeight: 700, cursor: "pointer", fontSize: "0.8125rem" }}
                >
                  {isSaving ? "Saving..." : editingOffer ? "Save Changes" : "Publish Coupon"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AdminShell>
  );
}
