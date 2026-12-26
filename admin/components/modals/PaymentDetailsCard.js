"use client";

import { useState } from "react";
import { adminFetch } from "@/lib/api";

const STATUS_META = {
  SUCCESS: { label: "Payment Successful", bg: "#F0FDF4", border: "#DCFCE7", text: "#166534", icon: "check_circle", iconColor: "#16A34A" },
  REFUNDED: { label: "Payment Refunded", bg: "#F5F3FF", border: "#DDD6FE", text: "#5B21B6", icon: "currency_exchange", iconColor: "#7C3AED" },
  REFUND_PENDING: { label: "Refund Pending at HDFC", bg: "#FFFBEB", border: "#FDE68A", text: "#92400E", icon: "schedule", iconColor: "#D97706" },
  PENDING: { label: "Payment Pending", bg: "#FFFBEB", border: "#FDE68A", text: "#92400E", icon: "schedule", iconColor: "#D97706" },
  CREATED: { label: "Payment Initiated", bg: "#FFFBEB", border: "#FDE68A", text: "#92400E", icon: "schedule", iconColor: "#D97706" },
  FAILED: { label: "Payment Failed", bg: "#FEF2F2", border: "#FCA5A5", text: "#991B1B", icon: "error", iconColor: "#DC2626" },
  CANCELLED: { label: "Payment Cancelled", bg: "#FEF2F2", border: "#FCA5A5", text: "#991B1B", icon: "cancel", iconColor: "#DC2626" },
  EXPIRED: { label: "Payment Expired", bg: "#FEF2F2", border: "#FCA5A5", text: "#991B1B", icon: "timer_off", iconColor: "#DC2626" },
};

export default function PaymentDetailsCard({
  booking,
  fareFormatted,
  lineItems = [],
  createdAtFormatted,
  onRefundSuccess,
  showToast,
}) {
  const [isRefunding, setIsRefunding] = useState(false);
  const [refundReason, setRefundReason] = useState("");

  const payments = Array.isArray(booking?.payments) ? booking.payments : [];
  const latestPayment = payments[0] || null;
  const refunds = Array.isArray(latestPayment?.refunds) ? latestPayment.refunds : [];
  const latestRefund = refunds[0] || null;

  const fallbackKey =
    booking?.status === "Cancelled" ? "CANCELLED" : booking?.status === "Refunded" ? "REFUNDED" : booking?.status === "Pending" ? "PENDING" : "SUCCESS";
  const meta = STATUS_META[latestPayment?.status || fallbackKey] || STATUS_META.PENDING;

  const hasActiveOrDoneRefund = refunds.some((r) => ["CREATED", "PENDING", "SUCCESS"].includes(r.status));
  const canRefund = ["SUCCESS", "REFUND_PENDING"].includes(latestPayment?.status) && !hasActiveOrDoneRefund;

  const handleFullRefund = async () => {
    if (!latestPayment?.id || isRefunding) return;
    setIsRefunding(true);
    try {
      const res = await adminFetch(`/api/admin/payments/${encodeURIComponent(latestPayment.id)}/refunds`, {
        method: "POST",
        body: JSON.stringify({ reason: refundReason.trim() || "Admin initiated full refund" }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        showToast?.(data.message || "Failed to initiate HDFC refund");
        return;
      }
      showToast?.(data.message || "Refund submitted to HDFC");
      setRefundReason("");
      await onRefundSuccess?.();
    } catch {
      showToast?.("Network error while initiating refund");
    } finally {
      setIsRefunding(false);
    }
  };

  return (
    <div style={{
      background: "#fff",
      borderRadius: 12,
      border: "1px solid #F1F5F9",
      boxShadow: "0 1px 4px rgba(0,0,0,0.06)",
      overflow: "hidden",
      marginBottom: "1.25rem",
    }}>
      <div style={{
        padding: "0.875rem 1.25rem",
        borderBottom: "1px solid #F8FAFC",
        display: "flex",
        alignItems: "center",
        gap: "0.5rem",
      }}>
        <span className="material-symbols-outlined" style={{ fontSize: 18, color: "#B91C1C" }}>credit_card</span>
        <h3 style={{ margin: 0, fontSize: "0.9375rem", fontWeight: 600, color: "#0F172A" }}>Payment Details</h3>
      </div>

      <div style={{ padding: "1.125rem 1.25rem" }}>
        {lineItems.length > 0 && (
          <div style={{ display: "flex", flexDirection: "column", gap: "0.625rem", marginBottom: "1rem" }}>
            {lineItems.map((item, idx) => (
              <div key={idx} style={{ display: "flex", justifyContent: "space-between", fontSize: "0.8125rem" }}>
                <div>
                  <div style={{ color: item.sublabel ? "#0F172A" : "#64748B", fontWeight: item.sublabel ? 600 : 400 }}>{item.label}</div>
                  {item.sublabel && <div style={{ fontSize: "0.7rem", color: "#94A3B8" }}>{item.sublabel}</div>}
                </div>
                <span style={{ fontWeight: 600, color: "#0F172A" }}>{item.value}</span>
              </div>
            ))}
          </div>
        )}

        <div style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          padding: "0.875rem 0",
          borderTop: "1px solid #F1F5F9",
          borderBottom: "1px solid #F1F5F9",
          marginBottom: "1rem",
        }}>
          <span style={{ fontSize: "0.875rem", fontWeight: 700, color: "#0F172A" }}>Total Amount</span>
          <span style={{ fontSize: "1.25rem", fontWeight: 800, color: "#0F172A" }}>{fareFormatted}</span>
        </div>

        <div style={{
          display: "flex",
          alignItems: "flex-start",
          gap: "0.625rem",
          padding: "0.75rem",
          backgroundColor: meta.bg,
          borderRadius: 8,
          border: `1px solid ${meta.border}`,
        }}>
          <span className="material-symbols-outlined" style={{ fontSize: 18, color: meta.iconColor, marginTop: 1 }}>
            {meta.icon}
          </span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: "0.78rem", fontWeight: 700, color: meta.text }}>{meta.label}</div>
            {createdAtFormatted && (
              <div style={{ fontSize: "0.6875rem", color: "#64748B", marginTop: "0.15rem" }}>
                Booked on {createdAtFormatted}
              </div>
            )}
            {latestPayment ? (
              <div style={{ fontSize: "0.6875rem", color: "#475569", marginTop: "0.25rem", display: "flex", flexDirection: "column", gap: "0.1rem", wordBreak: "break-all" }}>
                <span>Order: {latestPayment.merchantOrderId}</span>
                {latestPayment.providerTransactionId && <span>Txn: {latestPayment.providerTransactionId}</span>}
                {latestPayment.paymentMethod && <span>Method: {latestPayment.paymentMethod}</span>}
                {latestPayment.providerErrorMessage && (
                  <span style={{ color: "#B91C1C" }}>Reason: {latestPayment.providerErrorMessage}</span>
                )}
              </div>
            ) : (
              <div style={{ fontSize: "0.65rem", color: "#94A3B8", marginTop: "0.15rem" }}>
                No HDFC payment record attached yet.
              </div>
            )}
          </div>
        </div>

        {latestRefund && (
          <div style={{
            marginTop: "0.75rem",
            padding: "0.625rem 0.75rem",
            borderRadius: 8,
            backgroundColor: "#F8FAFC",
            border: "1px solid #E2E8F0",
            fontSize: "0.72rem",
            color: "#334155",
          }}>
            <div style={{ fontWeight: 700, marginBottom: "0.15rem" }}>
              Refund ({latestRefund.status}) — ₹{Number(latestRefund.amount).toLocaleString("en-IN")}
            </div>
            <div>Ref: {latestRefund.merchantRefundId}</div>
            {latestRefund.providerRefundId && <div>HDFC Refund ID: {latestRefund.providerRefundId}</div>}
            {latestRefund.providerErrorMessage && (
              <div style={{ color: "#DC2626", marginTop: "0.15rem" }}>{latestRefund.providerErrorMessage}</div>
            )}
          </div>
        )}

        {canRefund && (
          <div style={{ marginTop: "0.875rem", paddingTop: "0.875rem", borderTop: "1px solid #F1F5F9" }}>
            <input
              type="text"
              value={refundReason}
              onChange={(e) => setRefundReason(e.target.value)}
              placeholder="Refund reason (optional)"
              style={{
                width: "100%",
                padding: "0.45rem 0.65rem",
                borderRadius: 8,
                border: "1px solid #E2E8F0",
                fontSize: "0.75rem",
                marginBottom: "0.5rem",
                outline: "none",
              }}
            />
            <button
              type="button"
              onClick={handleFullRefund}
              disabled={isRefunding}
              style={{
                width: "100%",
                padding: "0.5625rem",
                border: "none",
                borderRadius: 8,
                backgroundColor: isRefunding ? "#94A3B8" : "#7C3AED",
                color: "#fff",
                fontSize: "0.8125rem",
                fontWeight: 600,
                cursor: isRefunding ? "not-allowed" : "pointer",
              }}
            >
              {isRefunding ? "Processing HDFC Refund..." : "Issue Full Refund"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
