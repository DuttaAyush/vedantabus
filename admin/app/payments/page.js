"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import AdminShell from "@/components/layout/AdminShell";
import BookingDetailModal from "@/components/modals/BookingDetailModal";
import PackageBookingDetailModal from "@/components/modals/PackageBookingDetailModal";
import { adminFetch } from "@/lib/api";
import { showAdminToast } from "@/lib/toast";

const STATUS_STYLE = {
  SUCCESS: { label: "Paid", bg: "#DCFCE7", color: "#166534", dot: "#16A34A" },
  PENDING: { label: "Pending", bg: "#FEF3C7", color: "#92400E", dot: "#D97706" },
  CREATED: { label: "Initiated", bg: "#FEF3C7", color: "#92400E", dot: "#D97706" },
  FAILED: { label: "Failed", bg: "#FEE2E2", color: "#991B1B", dot: "#DC2626" },
  CANCELLED: { label: "Cancelled", bg: "#FEE2E2", color: "#991B1B", dot: "#DC2626" },
  EXPIRED: { label: "Expired", bg: "#FEE2E2", color: "#991B1B", dot: "#DC2626" },
  REFUND_PENDING: { label: "Refund Pending", bg: "#FFFBEB", color: "#92400E", dot: "#D97706" },
  REFUNDED: { label: "Refunded", bg: "#EDE9FE", color: "#5B21B6", dot: "#7C3AED" },
};

const CHANNEL_STYLE = {
  Bus: { bg: "#FEE2E2", color: "#991B1B", icon: "directions_bus" },
  Spiritual: { bg: "#FEF3C7", color: "#B45309", icon: "temple_hindu" },
  Domestic: { bg: "#CCFBF1", color: "#0F766E", icon: "landscape" },
  International: { bg: "#E0E7FF", color: "#4338CA", icon: "public" },
};

export default function AdminPaymentsPage() {
  const [payments, setPayments] = useState([]);
  const [summary, setSummary] = useState({
    totalCount: 0,
    successCount: 0,
    successAmount: 0,
    pendingCount: 0,
    failedCount: 0,
    refundCount: 0,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [channelFilter, setChannelFilter] = useState("ALL"); // ALL | BUS | Spiritual | Domestic | International
  const [statusFilter, setStatusFilter] = useState("ALL"); // ALL | SUCCESS | PENDING | FAILED | CANCELLED | EXPIRED | REFUND_PENDING | REFUNDED
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalRecords, setTotalRecords] = useState(0);

  const [selectedBusBookingId, setSelectedBusBookingId] = useState(null);
  const [selectedPkgBookingId, setSelectedPkgBookingId] = useState(null);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search.trim()), 250);
    return () => clearTimeout(t);
  }, [search]);

  const fetchPayments = useCallback(async (manualRefresh = false) => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({ page: String(page), limit: "20" });
      if (statusFilter !== "ALL") params.set("status", statusFilter);
      if (channelFilter === "BUS") {
        params.set("bookingType", "BUS");
      } else if (["Spiritual", "Domestic", "International"].includes(channelFilter)) {
        params.set("category", channelFilter);
      }
      if (debouncedSearch) params.set("search", debouncedSearch);

      const res = await adminFetch(`/api/admin/payments?${params.toString()}`);
      const data = await res.json();
      if (!res.ok || !data?.success) {
        throw new Error(data?.message || "Failed to load payments.");
      }
      const payload = data.data || {};
      setPayments(Array.isArray(payload.payments) ? payload.payments : []);
      if (payload.summary) setSummary(payload.summary);
      setTotalPages(payload.pagination?.totalPages || 1);
      setTotalRecords(payload.pagination?.total || 0);
      if (manualRefresh) {
        showAdminToast("Payments refreshed successfully", "success");
      }
    } catch (err) {
      const msg = err?.message || "Network error while loading payments.";
      setError(msg);
      if (manualRefresh) {
        showAdminToast(msg, "error");
      }
    } finally {
      setLoading(false);
    }
  }, [page, statusFilter, channelFilter, debouncedSearch]);

  useEffect(() => {
    fetchPayments();
  }, [fetchPayments]);

  const TH = {
    padding: "0.75rem 0.875rem",
    textAlign: "left",
    fontSize: "0.6875rem",
    fontWeight: 700,
    textTransform: "uppercase",
    letterSpacing: "0.06em",
    color: "#64748B",
    backgroundColor: "#F8FAFC",
    borderBottom: "1px solid #E2E8F0",
    whiteSpace: "nowrap",
  };

  return (
    <AdminShell>
      <div style={{ display: "flex", flexDirection: "column", gap: "1rem", height: "100%" }}>
        {/* Header */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "0.75rem" }}>
          <div>
            <h1 style={{ fontSize: "1.5rem", fontWeight: 700, color: "#0F172A", margin: 0 }}>
              Payments &amp; Transactions
            </h1>
            <p style={{ fontSize: "0.8125rem", color: "#64748B", margin: "0.25rem 0 0" }}>
              Unified HDFC SmartGateway ledger for Bus tickets and Spiritual, Domestic &amp; International packages
            </p>
          </div>
          <button
            type="button"
            onClick={() => fetchPayments(true)}
            disabled={loading}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "0.375rem",
              padding: "0.5rem 0.875rem",
              borderRadius: 8,
              border: "1px solid #E2E8F0",
              background: "#fff",
              color: "#334155",
              fontSize: "0.8125rem",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            <span className="material-symbols-outlined" style={{ fontSize: 16 }}>refresh</span>
            {loading ? "Refreshing..." : "Refresh"}
          </button>
        </div>

        {/* Summary KPI Strip */}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: "0.875rem" }}>
          {[
            { label: "Collected Revenue", value: `₹ ${Number(summary.successAmount || 0).toLocaleString("en-IN")}`, sub: `${summary.successCount} successful`, color: "#16A34A", bg: "#DCFCE7", icon: "payments" },
            { label: "All Transactions", value: String(summary.totalCount || 0), sub: "Across all channels", color: "#2563EB", bg: "#DBEAFE", icon: "receipt_long" },
            { label: "Pending", value: String(summary.pendingCount || 0), sub: "Awaiting gateway", color: "#D97706", bg: "#FEF3C7", icon: "schedule" },
            { label: "Failed / Cancelled", value: String(summary.failedCount || 0), sub: "Failed, cancelled or expired", color: "#DC2626", bg: "#FEE2E2", icon: "error" },
            { label: "Refunds", value: String(summary.refundCount || 0), sub: "Refund pending / completed", color: "#7C3AED", bg: "#EDE9FE", icon: "currency_exchange" },
          ].map((card) => (
            <div
              key={card.label}
              style={{
                background: "#fff",
                borderRadius: 12,
                padding: "0.875rem 1rem",
                border: "1px solid #E2E8F0",
                display: "flex",
                alignItems: "center",
                gap: "0.75rem",
              }}
            >
              <div style={{ width: 38, height: 38, borderRadius: 10, backgroundColor: card.bg, color: card.color, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                <span className="material-symbols-outlined" style={{ fontSize: 20 }}>{card.icon}</span>
              </div>
              <div>
                <div style={{ fontSize: "0.7rem", fontWeight: 600, color: "#64748B", textTransform: "uppercase" }}>{card.label}</div>
                <div style={{ fontSize: "1.125rem", fontWeight: 800, color: "#0F172A" }}>{card.value}</div>
                <div style={{ fontSize: "0.6875rem", color: "#94A3B8" }}>{card.sub}</div>
              </div>
            </div>
          ))}
        </div>

        {/* Table Card */}
        <div style={{ background: "#fff", borderRadius: 12, border: "1px solid #E2E8F0", overflow: "hidden", display: "flex", flexDirection: "column", flex: 1, minHeight: 0 }}>
          {/* Controls */}
          <div style={{ padding: "0.875rem 1.25rem", borderBottom: "1px solid #F1F5F9", display: "flex", flexWrap: "wrap", gap: "0.75rem", alignItems: "center", justifyContent: "space-between" }}>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "0.4rem" }}>
              {[
                { key: "ALL", label: "All Channels" },
                { key: "BUS", label: "Bus" },
                { key: "Spiritual", label: "Spiritual" },
                { key: "Domestic", label: "Domestic" },
                { key: "International", label: "International" },
              ].map((tab) => {
                const active = channelFilter === tab.key;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => { setChannelFilter(tab.key); setPage(1); }}
                    style={{
                      padding: "0.35rem 0.75rem",
                      borderRadius: 20,
                      fontSize: "0.75rem",
                      fontWeight: 600,
                      cursor: "pointer",
                      border: active ? "none" : "1px solid #E2E8F0",
                      backgroundColor: active ? "#B91C1C" : "#fff",
                      color: active ? "#fff" : "#475569",
                    }}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem", alignItems: "center" }}>
              <select
                value={statusFilter}
                onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
                style={{
                  padding: "0.4375rem 0.75rem",
                  border: "1px solid #E2E8F0",
                  borderRadius: 8,
                  fontSize: "0.8125rem",
                  color: "#0F172A",
                  backgroundColor: "#F8FAFC",
                  outline: "none",
                }}
              >
                <option value="ALL">All Statuses</option>
                <option value="SUCCESS">Paid (SUCCESS)</option>
                <option value="PENDING">Pending</option>
                <option value="FAILED">Failed</option>
                <option value="CANCELLED">Cancelled</option>
                <option value="EXPIRED">Expired</option>
                <option value="REFUND_PENDING">Refund Pending</option>
                <option value="REFUNDED">Refunded</option>
              </select>

              <div style={{ position: "relative", flex: "1 1 200px", maxWidth: 260 }}>
                <span className="material-symbols-outlined" style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", fontSize: 16, color: "#94A3B8" }}>search</span>
                <input
                  type="text"
                  value={search}
                  onChange={(e) => { setSearch(e.target.value); setPage(1); }}
                  placeholder="Order ID, Txn ID, Booking ID, User..."
                  style={{
                    paddingLeft: 32,
                    paddingRight: 12,
                    paddingTop: 7,
                    paddingBottom: 7,
                    border: "1px solid #E2E8F0",
                    borderRadius: 8,
                    fontSize: "0.8125rem",
                    backgroundColor: "#F8FAFC",
                    color: "#0F172A",
                    outline: "none",
                    width: "100%",
                  }}
                />
              </div>
            </div>
          </div>

          {error && (
            <div style={{ margin: "0.75rem 1.25rem", padding: "0.625rem 1rem", backgroundColor: "#FEF2F2", border: "1px solid #FCA5A5", borderRadius: 8, color: "#991B1B", fontSize: "0.8125rem" }}>
              {error}
            </div>
          )}

          {/* Table */}
          <div style={{ overflowX: "auto", flex: 1 }}>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead>
                <tr>
                  <th style={TH}>Customer</th>
                  <th style={TH}>Transaction ID</th>
                  <th style={TH}>Amount &amp; Method</th>
                  <th style={TH}>Status</th>
                  <th style={TH}>Booking</th>
                  <th style={TH}>Date</th>
                  <th style={{ ...TH, textAlign: "center" }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={7} style={{ padding: "3rem", textAlign: "center", color: "#94A3B8" }}>
                      Loading payments...
                    </td>
                  </tr>
                ) : payments.length === 0 ? (
                  <tr>
                    <td colSpan={7} style={{ padding: "3rem", textAlign: "center", color: "#64748B" }}>
                      No payments found matching these filters.
                    </td>
                  </tr>
                ) : (
                  payments.map((p, idx) => {
                    const st = STATUS_STYLE[p.status] || { label: p.status, bg: "#F1F5F9", color: "#475569", dot: "#94A3B8" };
                    const isPkg = p.bookingType === "PACKAGE";
                    const channelKey = isPkg ? (p.packageBooking?.package?.category || "Domestic") : "Bus";
                    const ch = CHANNEL_STYLE[channelKey] || CHANNEL_STYLE.Bus;
                    const bookingId = isPkg ? p.packageBookingId : p.busBookingId;
                    const user = isPkg ? p.packageBooking?.user : p.busBooking?.user;
                    const subtitle = isPkg
                      ? p.packageBooking?.package?.title || "Package"
                      : p.busBooking?.trip?.route
                      ? `${p.busBooking.trip.route.originCity} → ${p.busBooking.trip.route.destinationCity}`
                      : "Bus Ticket";
                    const dt = p.paidAt || p.createdAt;
                    const formattedDay = dt
                      ? new Date(dt).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })
                      : "—";
                    const formattedTime = dt
                      ? new Date(dt).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: true })
                      : "";

                    return (
                      <tr key={p.id} style={{ borderBottom: idx < payments.length - 1 ? "1px solid #F1F5F9" : "none" }}>
                        {/* 1. Customer */}
                        <td style={{ padding: "0.75rem 0.75rem", fontSize: "0.78rem" }}>
                          <div style={{ fontWeight: 600, color: "#0F172A", whiteSpace: "nowrap" }}>{user?.name || "Unknown"}</div>
                          <div style={{ fontSize: "0.6875rem", color: "#64748B", maxWidth: 165, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={user?.email || user?.phone || ""}>
                            {user?.email || user?.phone || "—"}
                          </div>
                        </td>

                        {/* 2. Transaction ID */}
                        <td style={{ padding: "0.75rem 0.75rem", fontSize: "0.75rem" }}>
                          <div style={{ fontWeight: 700, fontFamily: "monospace", color: "#0F172A", maxWidth: 175, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={p.merchantOrderId}>
                            {p.merchantOrderId}
                          </div>
                          <div style={{ fontSize: "0.68rem", fontFamily: "monospace", color: "#64748B", maxWidth: 175, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={p.providerTransactionId || p.id}>
                            {p.providerTransactionId || p.id.slice(0, 12)}
                          </div>
                        </td>

                        {/* 3. Amount & Method */}
                        <td style={{ padding: "0.75rem 0.75rem", whiteSpace: "nowrap" }}>
                          <div style={{ fontSize: "0.875rem", fontWeight: 700, color: "#0F172A" }}>
                            ₹ {Number(p.amount || 0).toLocaleString("en-IN")}
                          </div>
                          <div style={{ fontSize: "0.6875rem", fontWeight: 600, color: "#64748B", marginTop: 1 }}>
                            {p.paymentMethod || "—"}
                          </div>
                        </td>

                        {/* 4. Status */}
                        <td style={{ padding: "0.75rem 0.75rem" }}>
                          <span style={{ display: "inline-flex", alignItems: "center", gap: "0.3rem", padding: "0.2rem 0.55rem", borderRadius: 6, backgroundColor: st.bg, color: st.color, fontSize: "0.72rem", fontWeight: 700, whiteSpace: "nowrap" }}>
                            <span style={{ width: 6, height: 6, borderRadius: "50%", backgroundColor: st.dot }} />
                            {st.label}
                          </span>
                        </td>

                        {/* 5. Booking */}
                        <td style={{ padding: "0.75rem 0.75rem", fontSize: "0.78rem" }}>
                          <div style={{ display: "flex", alignItems: "center", gap: "0.35rem" }}>
                            <span style={{ fontWeight: 700, color: "#B91C1C", fontFamily: "monospace" }}>{bookingId || "—"}</span>
                            <span style={{ padding: "0.1rem 0.35rem", borderRadius: 4, backgroundColor: ch.bg, color: ch.color, fontSize: "0.65rem", fontWeight: 700 }}>
                              {channelKey}
                            </span>
                          </div>
                          <div style={{ fontSize: "0.7rem", color: "#64748B", maxWidth: 170, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", marginTop: 1 }} title={subtitle}>
                            {subtitle}
                          </div>
                        </td>

                        {/* 6. Date (2 lines) */}
                        <td style={{ padding: "0.75rem 0.75rem", fontSize: "0.75rem", color: "#475569", whiteSpace: "nowrap" }}>
                          <div style={{ fontWeight: 600 }}>{formattedDay}</div>
                          {formattedTime && (
                            <div style={{ fontSize: "0.6875rem", color: "#94A3B8" }}>{formattedTime}</div>
                          )}
                        </td>

                        {/* 7. Actions */}
                        <td style={{ padding: "0.75rem 0.75rem", textAlign: "center" }}>
                          {bookingId ? (
                            <button
                              type="button"
                              onClick={() => (isPkg ? setSelectedPkgBookingId(bookingId) : setSelectedBusBookingId(bookingId))}
                              style={{
                                display: "inline-flex",
                                alignItems: "center",
                                gap: "0.25rem",
                                padding: "0.35rem 0.65rem",
                                borderRadius: 6,
                                border: "1px solid #E2E8F0",
                                background: "#fff",
                                color: "#0F172A",
                                fontSize: "0.75rem",
                                fontWeight: 600,
                                cursor: "pointer",
                                whiteSpace: "nowrap",
                              }}
                            >
                              <span className="material-symbols-outlined" style={{ fontSize: 14 }}>visibility</span>
                              View
                            </button>
                          ) : (
                            <span style={{ color: "#94A3B8", fontSize: "0.75rem" }}>—</span>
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
          <div style={{ padding: "0.75rem 1.25rem", borderTop: "1px solid #F1F5F9", display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: "0.78rem", color: "#64748B" }}>
            <span>
              Page {page} of {totalPages} ({totalRecords} total records)
            </span>
            <div style={{ display: "flex", gap: "0.5rem" }}>
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                style={{ padding: "0.35rem 0.75rem", borderRadius: 6, border: "1px solid #E2E8F0", background: "#fff", cursor: page <= 1 ? "not-allowed" : "pointer", opacity: page <= 1 ? 0.5 : 1 }}
              >
                Previous
              </button>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                style={{ padding: "0.35rem 0.75rem", borderRadius: 6, border: "1px solid #E2E8F0", background: "#fff", cursor: page >= totalPages ? "not-allowed" : "pointer", opacity: page >= totalPages ? 0.5 : 1 }}
              >
                Next
              </button>
            </div>
          </div>
        </div>
      </div>

      {selectedBusBookingId && (
        <BookingDetailModal
          isOpen={Boolean(selectedBusBookingId)}
          bookingId={selectedBusBookingId}
          onClose={() => setSelectedBusBookingId(null)}
          onUpdated={fetchPayments}
        />
      )}

      {selectedPkgBookingId && (
        <PackageBookingDetailModal
          isOpen={Boolean(selectedPkgBookingId)}
          bookingId={selectedPkgBookingId}
          onClose={() => setSelectedPkgBookingId(null)}
          onUpdated={fetchPayments}
        />
      )}
    </AdminShell>
  );
}
