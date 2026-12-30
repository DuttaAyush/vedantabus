"use client";

import React, { useRef } from "react";

export default function AdminBoardingPassModal({ isOpen, onClose, ticketData }) {
  const printRef = useRef(null);

  if (!isOpen || !ticketData) return null;

  const {
    id = "YB-20261015-0042",
    bookingId = id,
    customerName = "Passenger",
    operator = "VedantaBus",
    busType = "Volvo 9600 Multi-Axle AC Sleeper",
    busPlate = "MH-12-QZ-8812",
    from = "Nagpur",
    fromStation = "Central Terminal",
    to = "Pune",
    toStation = "Main Terminal",
    depTime = "20:30",
    depDate = "Scheduled Journey",
    arrTime = "07:00",
    arrDate = "Next Morning",
    duration = "9h 45m",
    seats = ["L1"],
    passengers = [],
    totalAmount = "₹ 850",
    driverName = "Assigned Fleet Captain",
    driverPhone = "Shared on departure",
    status = "Confirmed",
    isPackage = false,
    packageTitle = "",
    category = "",
    travelerCount = 1,
  } = ticketData;

  const displayPassengers =
    passengers && passengers.length > 0
      ? passengers
      : (Array.isArray(seats) ? seats : [seats]).map((s, idx) => ({
          name: idx === 0 ? customerName : `Traveller ${idx + 1}`,
          age: "",
          gender: "",
          seat: s,
        }));

  const handlePrint = () => {
    if (typeof window !== "undefined") {
      window.print();
    }
  };

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 9999,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: "rgba(15, 23, 42, 0.45)",
        backdropFilter: "blur(4px)",
        padding: "1rem",
        overflowY: "auto",
      }}
    >
      <style jsx global>{`
        @media print {
          body * {
            visibility: hidden !important;
          }
          #admin-printable-pass,
          #admin-printable-pass * {
            visibility: visible !important;
          }
          #admin-printable-pass {
            position: absolute !important;
            left: 0 !important;
            top: 0 !important;
            width: 100% !important;
            max-width: 100% !important;
            margin: 0 !important;
            padding: 20px !important;
            box-shadow: none !important;
            border: 1px solid #cbd5e1 !important;
            background: white !important;
            color: black !important;
          }
          .admin-no-print {
            display: none !important;
          }
        }
      `}</style>

      <div
        style={{
          position: "relative",
          width: "100%",
          maxWidth: 740,
          backgroundColor: "#fff",
          borderRadius: 16,
          boxShadow: "0 20px 45px rgba(15, 23, 42, 0.22)",
          border: "1px solid #E2E8F0",
          overflow: "hidden",
          maxHeight: "92vh",
          display: "flex",
          flexDirection: "column",
        }}
      >
        {/* Top Action Bar (matches user PrintableBoardingPassModal) */}
        <div
          className="admin-no-print"
          style={{
            backgroundColor: "#fff",
            color: "#0F172A",
            padding: "0.875rem 1.25rem",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            borderBottom: "1px solid #E2E8F0",
            flexShrink: 0,
          }}
        >
          <div style={{ fontSize: "0.875rem", fontWeight: 600, color: "#0F172A" }}>
            {isPackage ? "Booking Voucher" : "Boarding Pass"} — #{bookingId}
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
            <button
              type="button"
              onClick={handlePrint}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "0.35rem",
                padding: "0.45rem 0.9rem",
                borderRadius: 8,
                backgroundColor: "#B91C1C",
                color: "#fff",
                fontSize: "0.75rem",
                fontWeight: 600,
                border: "none",
                cursor: "pointer",
              }}
            >
              <span className="material-symbols-outlined" style={{ fontSize: 16 }}>
                print
              </span>
              Print / Save PDF
            </button>

            <button
              type="button"
              onClick={onClose}
              title="Close"
              style={{
                width: 32,
                height: 32,
                borderRadius: "50%",
                backgroundColor: "#fff",
                border: "1px solid #E2E8F0",
                color: "#475569",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                cursor: "pointer",
              }}
            >
              <span className="material-symbols-outlined" style={{ fontSize: 18 }}>
                close
              </span>
            </button>
          </div>
        </div>

        {/* Plain Printable Document */}
        <div style={{ overflowY: "auto", padding: "1.25rem", backgroundColor: "#fff" }}>
          <div
            id="admin-printable-pass"
            ref={printRef}
            style={{
              backgroundColor: "#fff",
              borderRadius: 12,
              border: "1px solid #CBD5E1",
              color: "#0F172A",
              fontSize: "0.8125rem",
              lineHeight: 1.5,
            }}
          >
            {/* Header */}
            <div
              style={{
                padding: "1.125rem 1.25rem",
                borderBottom: "1px solid #E2E8F0",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                flexWrap: "wrap",
                gap: "0.75rem",
              }}
            >
              <div>
                <div style={{ fontSize: "1rem", fontWeight: 700, color: "#0F172A" }}>VedantaBus</div>
                <div style={{ fontSize: "0.75rem", color: "#475569" }}>
                  {isPackage ? packageTitle || "Tour Package Booking" : operator}
                </div>
              </div>
              <div style={{ textAlign: "right", fontSize: "0.75rem", color: "#334155" }}>
                <div>
                  Booking ID: <strong>#{bookingId}</strong>
                </div>
                <div>
                  Status: <strong>{status}</strong>
                </div>
              </div>
            </div>

            {/* Journey / Package Summary */}
            {isPackage ? (
              <div
                style={{
                  padding: "1.125rem 1.25rem",
                  borderBottom: "1px solid #E2E8F0",
                  display: "grid",
                  gridTemplateColumns: "1fr 1fr",
                  gap: "0.65rem 1rem",
                  fontSize: "0.75rem",
                  color: "#1E293B",
                }}
              >
                <div>
                  Package: <strong>{packageTitle || to}</strong>
                </div>
                <div>
                  Category: <strong>{category || "Tour Package"}</strong>
                </div>
                <div>
                  Travel Date: <strong>{depDate}</strong>
                </div>
                <div>
                  Duration: <strong>{duration}</strong>
                </div>
                <div>
                  Transport: <strong>{busType}</strong>
                </div>
                <div>
                  Travellers: <strong>{travelerCount}</strong>
                </div>
                <div>
                  Total Amount: <strong>{totalAmount}</strong>
                </div>
              </div>
            ) : (
              <div
                style={{
                  padding: "1.125rem 1.25rem",
                  borderBottom: "1px solid #E2E8F0",
                  display: "grid",
                  gridTemplateColumns: "1fr 1fr",
                  gap: "0.65rem 1rem",
                  fontSize: "0.75rem",
                  color: "#1E293B",
                }}
              >
                <div>
                  From: <strong>{from}</strong> ({fromStation})
                </div>
                <div>
                  To: <strong>{to}</strong> ({toStation})
                </div>
                <div>
                  Travel Date: <strong>{depDate}</strong>
                </div>
                <div>
                  Duration: <strong>{duration}</strong>
                </div>
                <div>
                  Departure: <strong>{depDate} at {depTime}</strong>
                </div>
                <div>
                  Arrival: <strong>{arrDate} at {arrTime}</strong>
                </div>
                <div>
                  Coach: <strong>{busType}</strong>
                </div>
                <div>
                  Bus Plate: <strong>{busPlate}</strong>
                </div>
                <div>
                  Total Fare: <strong>{totalAmount}</strong>
                </div>
              </div>
            )}

            {/* Passenger Details */}
            <div style={{ padding: "1.125rem 1.25rem", borderBottom: "1px solid #E2E8F0" }}>
              <div
                style={{
                  fontSize: "0.72rem",
                  fontWeight: 700,
                  textTransform: "uppercase",
                  letterSpacing: "0.05em",
                  color: "#475569",
                  marginBottom: "0.625rem",
                }}
              >
                {isPackage ? "Traveller Details" : "Passenger Details"}
              </div>
              <div style={{ border: "1px solid #E2E8F0", borderRadius: 8, overflow: "hidden" }}>
                <table style={{ width: "100%", borderCollapse: "collapse", textAlign: "left", fontSize: "0.75rem" }}>
                  <thead>
                    <tr style={{ backgroundColor: "#F8FAFC", borderBottom: "1px solid #E2E8F0", color: "#475569" }}>
                      <th style={{ padding: "0.5rem 0.75rem" }}>#</th>
                      <th style={{ padding: "0.5rem 0.75rem" }}>Name</th>
                      <th style={{ padding: "0.5rem 0.75rem" }}>Age / Gender</th>
                      <th style={{ padding: "0.5rem 0.75rem" }}>{isPackage ? "Allocation" : "Seat"}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {displayPassengers.map((p, idx) => {
                      const ageGender =
                        p.age || p.gender
                          ? [p.age ? `${p.age} Yrs` : "", p.gender || ""].filter(Boolean).join(" / ")
                          : "—";
                      return (
                        <tr key={idx} style={{ borderTop: idx > 0 ? "1px solid #E2E8F0" : "none" }}>
                          <td style={{ padding: "0.5rem 0.75rem" }}>{idx + 1}</td>
                          <td style={{ padding: "0.5rem 0.75rem", fontWeight: 600 }}>
                            {p.name || `Traveller ${idx + 1}`}
                          </td>
                          <td style={{ padding: "0.5rem 0.75rem" }}>{ageGender}</td>
                          <td style={{ padding: "0.5rem 0.75rem" }}>
                            {p.seat || (Array.isArray(seats) ? seats[idx] : seats) || `Seat ${idx + 1}`}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Boarding Notes & Support */}
            <div style={{ padding: "1rem 1.25rem", fontSize: "0.75rem", color: "#475569", display: "flex", flexDirection: "column", gap: "0.35rem" }}>
              <div>
                <strong style={{ color: "#0F172A" }}>Driver / Crew:</strong> {driverName} ({driverPhone})
              </div>
              <div>
                Please arrive at the boarding point at least 30 minutes before departure with a valid government photo ID.
              </div>
              <div>
                For assistance, contact VedantaBus Support: <strong>+91-8208024895</strong> |{" "}
                <strong>support@vedantabus.co.in</strong>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
