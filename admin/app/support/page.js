"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import AdminShell from "@/components/layout/AdminShell";
import { adminFetch } from "@/lib/api";

const LEAD_STATUS_BADGES = {
  "New":           { bg: "#EFF6FF", color: "#1D4ED8", dot: "#3B82F6" },
  "Contacted":     { bg: "#FEF3C7", color: "#92400E", dot: "#F59E0B" },
  "In Discussion": { bg: "#EDE9FE", color: "#5B21B6", dot: "#7C3AED" },
  "Converted":     { bg: "#DCFCE7", color: "#166534", dot: "#16A34A" },
  "Dropped":       { bg: "#F1F5F9", color: "#64748B", dot: "#94A3B8" },
};

export default function SupportAndLeadsPage() {
  const [leads, setLeads] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [selectedLead, setSelectedLead] = useState(null);

  useEffect(() => {
    setLoading(true);
    adminFetch("/api/admin/support/leads")
      .then((res) => res.json())
      .then((data) => {
        const list = data.data?.leads || data.leads || [];
        if (Array.isArray(list)) {
          setLeads(
            list.map((l) => ({
              realId: l.id,
              displayId: `LD-${l.id.slice(0, 6).toUpperCase()}`,
              name: l.name || "Guest Visitor",
              mobile: l.mobile || "",
              email: l.email || "—",
              service: l.service || "Bus Ticket Reservation",
              note: l.note || "No additional note provided.",
              source: l.source || "Website Contact Form",
              status: l.status || "New",
              createdAt: l.createdAt
                ? new Date(l.createdAt).toLocaleDateString("en-GB", {
                    day: "2-digit",
                    month: "short",
                    year: "numeric",
                  })
                : "Recent",
            }))
          );
        }
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const handleUpdateLeadStatus = async (lead, nextStatus) => {
    if (!lead?.realId) return;
    try {
      const res = await adminFetch(`/api/admin/support/leads/${lead.realId}`, {
        method: "PATCH",
        body: JSON.stringify({ status: nextStatus }),
      });
      if (res.ok) {
        setLeads((prev) =>
          prev.map((item) =>
            item.realId === lead.realId ? { ...item, status: nextStatus } : item
          )
        );
        setSelectedLead((prev) =>
          prev && prev.realId === lead.realId ? { ...prev, status: nextStatus } : prev
        );
      }
    } catch {}
  };

  const q = search.toLowerCase();
  const filteredLeads = leads.filter(
    (l) =>
      l.name.toLowerCase().includes(q) ||
      l.mobile.includes(search) ||
      l.email.toLowerCase().includes(q) ||
      l.service.toLowerCase().includes(q)
  );

  return (
    <AdminShell>
      {/* Breadcrumb */}
      <div style={{ display: "flex", alignItems: "center", gap: "0.375rem", marginBottom: "0.625rem", fontSize: "0.8125rem" }}>
        <Link href="/dashboard" style={{ color: "#64748B", textDecoration: "none" }}>Dashboard</Link>
        <span className="material-symbols-outlined" style={{ fontSize: 14, color: "#94A3B8" }}>chevron_right</span>
        <span style={{ color: "#0F172A", fontWeight: 500 }}>Support & Leads</span>
      </div>

      {/* Header */}
      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", marginBottom: "1.25rem", flexWrap: "wrap", gap: "1rem" }}>
        <div>
          <h1 style={{ fontFamily: "var(--font-playfair, 'Playfair Display')", fontSize: "1.875rem", fontWeight: 700, color: "#0F172A", lineHeight: 1.2, margin: 0 }}>
            Contact Inquiries & Leads
          </h1>
          <p style={{ fontSize: "0.875rem", color: "#64748B", marginTop: "0.375rem" }}>
            Track customer inquiries submitted from the website Contact Us form.
          </p>
        </div>
      </div>

      {/* 4 Summary Stats Row */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: "1rem", marginBottom: "1.25rem" }}>
        <div style={{ background: "#fff", borderRadius: 12, padding: "1rem", border: "1px solid #F1F5F9", boxShadow: "0 1px 4px rgba(0,0,0,0.05)" }}>
          <div style={{ fontSize: "0.72rem", color: "#94A3B8" }}>New Inquiries</div>
          <div style={{ fontSize: "1.5rem", fontWeight: 800, color: "#1D4ED8", margin: "0.2rem 0" }}>
            {leads.filter((l) => l.status === "New").length}
          </div>
          <div style={{ fontSize: "0.6875rem", color: "#059669", fontWeight: 600 }}>Needs immediate callback</div>
        </div>
        <div style={{ background: "#fff", borderRadius: 12, padding: "1rem", border: "1px solid #F1F5F9", boxShadow: "0 1px 4px rgba(0,0,0,0.05)" }}>
          <div style={{ fontSize: "0.72rem", color: "#94A3B8" }}>In Discussion</div>
          <div style={{ fontSize: "1.5rem", fontWeight: 800, color: "#92400E", margin: "0.2rem 0" }}>
            {leads.filter((l) => l.status === "In Discussion" || l.status === "Contacted").length}
          </div>
          <div style={{ fontSize: "0.6875rem", color: "#64748B" }}>Follow-up scheduled</div>
        </div>
        <div style={{ background: "#fff", borderRadius: 12, padding: "1rem", border: "1px solid #F1F5F9", boxShadow: "0 1px 4px rgba(0,0,0,0.05)" }}>
          <div style={{ fontSize: "0.72rem", color: "#94A3B8" }}>Converted Bookings</div>
          <div style={{ fontSize: "1.5rem", fontWeight: 800, color: "#166534", margin: "0.2rem 0" }}>
            {leads.filter((l) => l.status === "Converted").length}
          </div>
          <div style={{ fontSize: "0.6875rem", color: "#16A34A", fontWeight: 600 }}>Confirmed inquiries</div>
        </div>
        <div style={{ background: "#fff", borderRadius: 12, padding: "1rem", border: "1px solid #F1F5F9", boxShadow: "0 1px 4px rgba(0,0,0,0.05)" }}>
          <div style={{ fontSize: "0.72rem", color: "#94A3B8" }}>Total Inquiries</div>
          <div style={{ fontSize: "1.5rem", fontWeight: 800, color: "#0F172A", margin: "0.2rem 0" }}>
            {leads.length}
          </div>
          <div style={{ fontSize: "0.6875rem", color: "#64748B" }}>Live from Contact Us</div>
        </div>
      </div>

      {/* Main Content Table & Detail View */}
      <div style={{ display: "grid", gridTemplateColumns: selectedLead ? "1fr 380px" : "1fr", gap: "1.25rem", alignItems: "flex-start" }}>
        {/* Table Box */}
        <div style={{ background: "#fff", borderRadius: 12, border: "1px solid #F1F5F9", boxShadow: "0 1px 4px rgba(0,0,0,0.06)", overflow: "hidden" }}>
          {/* Search bar */}
          <div style={{ padding: "1rem 1.25rem", borderBottom: "1px solid #F1F5F9", display: "flex", alignItems: "center", gap: "0.75rem" }}>
            <div style={{ position: "relative", flex: 1, maxWidth: 380 }}>
              <span className="material-symbols-outlined" style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", fontSize: 17, color: "#94A3B8" }}>
                search
              </span>
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by name, mobile, email, or service..."
                style={{
                  width: "100%", paddingLeft: 34, paddingRight: 12, paddingTop: 8, paddingBottom: 8,
                  border: "1px solid #E2E8F0", borderRadius: 8, fontSize: "0.8125rem",
                  color: "#0F172A", backgroundColor: "#F8FAFC", outline: "none"
                }}
              />
            </div>
          </div>

          {/* Table Data */}
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead>
                <tr style={{ backgroundColor: "#F8FAFC", borderBottom: "1px solid #E2E8F0", fontSize: "0.6875rem", color: "#94A3B8", textTransform: "uppercase", letterSpacing: "0.05em", textAlign: "left" }}>
                  <th style={{ padding: "0.75rem 1rem" }}>Lead ID & Name</th>
                  <th style={{ padding: "0.75rem 1rem" }}>Mobile & Email</th>
                  <th style={{ padding: "0.75rem 1rem" }}>Service</th>
                  <th style={{ padding: "0.75rem 1rem" }}>Submitted</th>
                  <th style={{ padding: "0.75rem 1rem" }}>Status</th>
                  <th style={{ padding: "0.75rem 1rem", textAlign: "center" }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredLeads.length === 0 ? (
                  <tr>
                    <td colSpan={6} style={{ padding: "2rem 1rem", textAlign: "center", fontSize: "0.875rem", color: "#94A3B8" }}>
                      {loading ? "Loading inquiries..." : "No inquiries found."}
                    </td>
                  </tr>
                ) : (
                  filteredLeads.map((l, idx) => {
                    const st = LEAD_STATUS_BADGES[l.status] || LEAD_STATUS_BADGES["New"];
                    return (
                      <tr
                        key={l.realId}
                        style={{ borderBottom: idx < filteredLeads.length - 1 ? "1px solid #F8FAFC" : "none" }}
                        onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = "#FAFAFA")}
                        onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = "transparent")}
                      >
                        <td style={{ padding: "0.875rem 1rem" }}>
                          <div style={{ fontSize: "0.875rem", fontWeight: 700, color: "#0F172A" }}>{l.name}</div>
                          <div style={{ fontSize: "0.72rem", color: "#64748B" }}>#{l.displayId}</div>
                        </td>
                        <td style={{ padding: "0.875rem 1rem" }}>
                          <div style={{ fontSize: "0.8125rem", fontWeight: 600, color: "#0F172A" }}>{l.mobile}</div>
                          <div style={{ fontSize: "0.72rem", color: "#64748B" }}>{l.email}</div>
                        </td>
                        <td style={{ padding: "0.875rem 1rem" }}>
                          <div style={{ fontSize: "0.8125rem", fontWeight: 600, color: "#0F172A" }}>{l.service}</div>
                          <div style={{ fontSize: "0.7rem", color: "#94A3B8" }}>via {l.source}</div>
                        </td>
                        <td style={{ padding: "0.875rem 1rem", fontSize: "0.8125rem", color: "#475569" }}>
                          {l.createdAt}
                        </td>
                        <td style={{ padding: "0.875rem 1rem" }}>
                          <span style={{
                            display: "inline-flex", alignItems: "center", gap: "0.35rem",
                            padding: "0.22rem 0.55rem", borderRadius: 4,
                            backgroundColor: st.bg, color: st.color,
                            fontSize: "0.72rem", fontWeight: 600
                          }}>
                            <span style={{ width: 6, height: 6, borderRadius: "50%", backgroundColor: st.dot }} />
                            {l.status}
                          </span>
                        </td>
                        <td style={{ padding: "0.875rem 1rem", textAlign: "center" }}>
                          <button
                            type="button"
                            onClick={() => setSelectedLead(l)}
                            style={{
                              padding: "0.35rem 0.75rem", borderRadius: 6, border: "1px solid #E2E8F0",
                              backgroundColor: "#fff", color: "#475569", fontSize: "0.75rem", fontWeight: 600,
                              cursor: "pointer", display: "inline-flex", alignItems: "center", gap: "0.25rem"
                            }}
                          >
                            <span className="material-symbols-outlined" style={{ fontSize: 14 }}>visibility</span>
                            Review
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Slide-over Side Panel */}
        {selectedLead && (
          <div style={{
            background: "#fff", borderRadius: 12, border: "1px solid #E2E8F0",
            boxShadow: "0 4px 12px rgba(0,0,0,0.08)", padding: "1.25rem",
            position: "sticky", top: 80
          }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "1rem", borderBottom: "1px solid #F1F5F9", paddingBottom: "0.75rem" }}>
              <h3 style={{ margin: 0, fontSize: "1rem", fontWeight: 700, color: "#0F172A" }}>
                Lead Details
              </h3>
              <button
                type="button"
                onClick={() => setSelectedLead(null)}
                style={{ background: "none", border: "none", cursor: "pointer", color: "#94A3B8" }}
              >
                <span className="material-symbols-outlined" style={{ fontSize: 18 }}>close</span>
              </button>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: "0.875rem" }}>
              <div>
                <div style={{ fontSize: "0.7rem", color: "#94A3B8" }}>CLIENT NAME</div>
                <div style={{ fontSize: "0.9375rem", fontWeight: 700, color: "#0F172A" }}>{selectedLead.name}</div>
                <div style={{ fontSize: "0.78rem", color: "#475569", marginTop: 2 }}>
                  {selectedLead.mobile} • {selectedLead.email}
                </div>
              </div>

              <div style={{ padding: "0.75rem", backgroundColor: "#F8FAFC", borderRadius: 8, border: "1px solid #F1F5F9" }}>
                <div style={{ fontSize: "0.7rem", color: "#94A3B8" }}>SERVICE</div>
                <div style={{ fontSize: "0.875rem", fontWeight: 700, color: "#B91C1C", marginTop: 2 }}>{selectedLead.service}</div>
                <div style={{ fontSize: "0.75rem", color: "#64748B", marginTop: 4 }}>
                  Source: {selectedLead.source} &nbsp;|&nbsp; {selectedLead.createdAt}
                </div>
              </div>

              <div>
                <div style={{ fontSize: "0.7rem", color: "#94A3B8", marginBottom: "0.25rem" }}>NOTE</div>
                <div style={{ fontSize: "0.78rem", color: "#334155", lineHeight: 1.4, backgroundColor: "#FFFBEB", padding: "0.625rem", borderRadius: 6, border: "1px solid #FEF3C7" }}>
                  {selectedLead.note}
                </div>
              </div>

              <div>
                <label style={{ display: "block", fontSize: "0.72rem", color: "#94A3B8", marginBottom: "0.35rem" }}>UPDATE STATUS</label>
                <select
                  value={selectedLead.status}
                  onChange={(e) => handleUpdateLeadStatus(selectedLead, e.target.value)}
                  style={{
                    width: "100%", padding: "0.5rem", border: "1px solid #CBD5E1", borderRadius: 6,
                    fontSize: "0.8125rem", color: "#0F172A", backgroundColor: "#fff"
                  }}
                >
                  <option>New</option>
                  <option>Contacted</option>
                  <option>In Discussion</option>
                  <option>Converted</option>
                  <option>Dropped</option>
                </select>
              </div>

              <div style={{ display: "flex", gap: "0.5rem", marginTop: "0.5rem" }}>
                <a
                  href={`tel:${selectedLead.mobile}`}
                  style={{
                    flex: 1, padding: "0.5625rem", backgroundColor: "#059669", color: "#fff",
                    borderRadius: 6, textDecoration: "none", fontSize: "0.78rem", fontWeight: 700,
                    display: "flex", alignItems: "center", justifyContent: "center", gap: "0.3rem"
                  }}
                >
                  <span className="material-symbols-outlined" style={{ fontSize: 16 }}>call</span>
                  Call Client
                </a>
                <a
                  href={`https://wa.me/${selectedLead.mobile.replace(/[^0-9]/g, "")}`}
                  target="_blank"
                  rel="noreferrer"
                  style={{
                    flex: 1, padding: "0.5625rem", backgroundColor: "#25D366", color: "#fff",
                    borderRadius: 6, textDecoration: "none", fontSize: "0.78rem", fontWeight: 700,
                    display: "flex", alignItems: "center", justifyContent: "center", gap: "0.3rem"
                  }}
                >
                  <span className="material-symbols-outlined" style={{ fontSize: 16 }}>chat</span>
                  WhatsApp
                </a>
              </div>
            </div>
          </div>
        )}
      </div>
    </AdminShell>
  );
}
