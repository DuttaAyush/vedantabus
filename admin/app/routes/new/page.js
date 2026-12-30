"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import AdminShell from "@/components/layout/AdminShell";
import { adminFetch } from "@/lib/api";

// ── Constants ─────────────────────────────────────────────────────────────────

// ── Shared style helpers ──────────────────────────────────────────────────────

const inputStyle = (withIcon) => ({
  width: "100%",
  paddingLeft: withIcon ? 34 : 12,
  paddingRight: 12,
  paddingTop: 9,
  paddingBottom: 9,
  border: "1px solid #E2E8F0",
  borderRadius: 8,
  fontSize: "0.875rem",
  color: "#0F172A",
  backgroundColor: "#fff",
  outline: "none",
  boxSizing: "border-box",
});

// ── Sub-components ────────────────────────────────────────────────────────────

function Label({ children, required }) {
  return (
    <label style={{ display: "block", fontSize: "0.8125rem", fontWeight: 500, color: "#475569", marginBottom: "0.375rem" }}>
      {children}{required && <span style={{ color: "#B91C1C", marginLeft: 2 }}>*</span>}
    </label>
  );
}

function FieldIcon({ icon }) {
  return (
    <span className="material-symbols-outlined" style={{
      position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)",
      fontSize: 15, color: "#94A3B8", pointerEvents: "none",
    }}>{icon}</span>
  );
}

function SectionCard({ icon, title, subtitle, children, noPad }) {
  return (
    <div style={{ background: "#fff", borderRadius: 12, border: "1px solid #F1F5F9", boxShadow: "0 1px 4px rgba(0,0,0,0.07)", marginBottom: "1rem", overflow: "hidden" }}>
      <div style={{ padding: "0.875rem 1.25rem", borderBottom: "1px solid #F8FAFC", display: "flex", alignItems: "flex-start", gap: "0.625rem" }}>
        <span className="material-symbols-outlined" style={{ fontSize: 20, color: "#B91C1C", flexShrink: 0, marginTop: 1 }}>{icon}</span>
        <div>
          <div style={{ fontWeight: 600, fontSize: "0.9375rem", color: "#0F172A" }}>{title}</div>
          {subtitle && <div style={{ fontSize: "0.75rem", color: "#94A3B8", marginTop: 1 }}>{subtitle}</div>}
        </div>
      </div>
      <div style={noPad ? {} : { padding: "1.25rem" }}>{children}</div>
    </div>
  );
}

function SideCard({ icon, title, subtitle, children }) {
  return (
    <div style={{ background: "#fff", borderRadius: 12, border: "1px solid #F1F5F9", boxShadow: "0 1px 4px rgba(0,0,0,0.07)", marginBottom: "1rem", overflow: "hidden" }}>
      <div style={{ padding: "0.875rem 1.25rem", borderBottom: "1px solid #F8FAFC", display: "flex", alignItems: "flex-start", gap: "0.625rem" }}>
        <span className="material-symbols-outlined" style={{ fontSize: 19, color: "#B91C1C", flexShrink: 0, marginTop: 1 }}>{icon}</span>
        <div>
          <div style={{ fontWeight: 600, fontSize: "0.875rem", color: "#0F172A" }}>{title}</div>
          {subtitle && <div style={{ fontSize: "0.72rem", color: "#94A3B8", marginTop: 1 }}>{subtitle}</div>}
        </div>
      </div>
      <div style={{ padding: "1rem 1.25rem" }}>{children}</div>
    </div>
  );
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default function NewRoutePage() {
  const router = useRouter();
  const [isSubmitting,      setIsSubmitting]      = useState(false);
  const [errorMsg,          setErrorMsg]          = useState("");
  const [stops,            setStops]            = useState([]);
  const [stopSearch,       setStopSearch]       = useState("");
  const [notes,            setNotes]            = useState("");
  const [form,             setForm]             = useState({
    fromCity:  "",
    toCity:    "",
    routeName: "",
    routeCode: "RT-001",
    distance:  "",
    duration:  "",
    fareMin:   "",
    fareMax:   "",
  });

  useEffect(() => {
    adminFetch("/api/admin/routes")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        const list = Array.isArray(data) ? data : data?.data || [];
        if (Array.isArray(list)) {
          const nextCode = `RT-${String(list.length + 1).padStart(3, "0")}`;
          setForm((f) => ({ ...f, routeCode: nextCode }));
        }
      })
      .catch(() => {});
  }, []);

  const toggleAmenity   = (id) => setSelectedAmenities(s => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const removeStop      = (st) => setStops(s => s.filter(x => x !== st));
  const addStop         = ()   => {
    const v = stopSearch.trim();
    if (v && !stops.includes(v)) { setStops(s => [...s, v]); setStopSearch(""); }
  };
  const setField = (k) => (e) => setForm(f => ({ ...f, [k]: e.target.value }));

  const handleSubmit = async (e) => {
    if (e) e.preventDefault();
    setErrorMsg("");
    if (!form.fromCity || !form.toCity) {
      setErrorMsg("Origin and Destination cities are required.");
      return;
    }
    if (form.fromCity.trim().toLowerCase() === form.toCity.trim().toLowerCase()) {
      setErrorMsg("Origin and Destination cannot be the same city.");
      return;
    }
    const dist = parseFloat(form.distance);
    if (isNaN(dist) || dist <= 0) {
      setErrorMsg("Distance must be a valid positive number.");
      return;
    }

    setIsSubmitting(true);
    try {
      const fareRangeStr =
        form.fareMin.trim() || form.fareMax.trim()
          ? `₹${form.fareMin.trim() || "0"} - ₹${form.fareMax.trim() || "—"}`
          : "";
      const res = await adminFetch("/api/admin/routes", {
        method: "POST",
        body: JSON.stringify({
          originCity: form.fromCity.trim(),
          destinationCity: form.toCity.trim(),
          distanceKm: dist,
          waypoints: stops,
          fareRange: fareRangeStr || undefined,
          description: notes.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        router.push("/routes");
      } else {
        setErrorMsg(data.message || "Failed to create route");
      }
    } catch (err) {
      setErrorMsg(err.message || "Failed to connect to backend");
    } finally {
      setIsSubmitting(false);
    }
  };

  const allPoints = [
    { name: form.fromCity, type: "start" },
    ...stops.map(s => ({ name: s, type: "stop" })),
    { name: form.toCity, type: "end" },
  ];

  return (
    <AdminShell>
      {/* Breadcrumb */}
      <div style={{ display: "flex", alignItems: "center", gap: "0.375rem", marginBottom: "0.625rem", fontSize: "0.8125rem" }}>
        <Link href="/dashboard" style={{ color: "#64748B", textDecoration: "none" }}>Dashboard</Link>
        <span className="material-symbols-outlined" style={{ fontSize: 14, color: "#94A3B8" }}>chevron_right</span>
        <Link href="/routes" style={{ color: "#64748B", textDecoration: "none" }}>Routes</Link>
        <span className="material-symbols-outlined" style={{ fontSize: 14, color: "#94A3B8" }}>chevron_right</span>
        <span style={{ color: "#0F172A", fontWeight: 500 }}>Create Route</span>
      </div>

      {/* Title */}
      <div style={{ marginBottom: "1.25rem" }}>
        <h1 style={{ fontFamily: "var(--font-inter, 'Inter', sans-serif)", fontSize: "1.875rem", fontWeight: 700, color: "#0F172A", lineHeight: 1.2, margin: 0 }}>
          Create Route
        </h1>
        <p style={{ fontSize: "0.875rem", color: "#64748B", marginTop: "0.375rem" }}>Add a new bus route with complete details.</p>
      </div>

      {/* Two-column layout */}
      <div style={{ display: "flex", gap: "1.25rem", alignItems: "flex-start" }}>

        {/* ── LEFT COLUMN ── */}
        <div style={{ flex: 1, minWidth: 0 }}>

          {/* Section 1: Route Information */}
          <SectionCard icon="location_on" title="Route Information" subtitle="Basic details about the route">
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "1rem", marginBottom: "1rem" }}>
              {/* From City */}
              <div>
                <Label required>From City</Label>
                <div style={{ position: "relative" }}>
                  <FieldIcon icon="location_on" />
                  <input
                    type="text"
                    value={form.fromCity}
                    onChange={setField("fromCity")}
                    placeholder="e.g. Nagpur"
                    style={inputStyle(true)}
                  />
                </div>
              </div>
              {/* To City */}
              <div>
                <Label required>To City</Label>
                <div style={{ position: "relative" }}>
                  <FieldIcon icon="location_on" />
                  <input
                    type="text"
                    value={form.toCity}
                    onChange={setField("toCity")}
                    placeholder="e.g. Pune"
                    style={inputStyle(true)}
                  />
                </div>
              </div>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "1rem" }}>
              {/* Route Name */}
              <div>
                <Label>Route Name <span style={{ fontSize: "0.75rem", color: "#94A3B8", fontWeight: 400 }}>(Optional)</span></Label>
                <div style={{ position: "relative" }}>
                  <FieldIcon icon="directions_bus" />
                  <input value={form.routeName} onChange={setField("routeName")} placeholder="e.g. Nagpur - Pune Express" style={inputStyle(true)} />
                </div>
              </div>
              {/* Route Code */}
              <div>
                <Label>Route Code / ID <span style={{ fontSize: "0.75rem", color: "#94A3B8", fontWeight: 400 }}>(Auto-generated)</span></Label>
                <div style={{ position: "relative" }}>
                  <FieldIcon icon="tag" />
                  <input value={form.routeCode} onChange={setField("routeCode")} placeholder="e.g. RT-001" style={inputStyle(true)} />
                </div>
              </div>
            </div>
          </SectionCard>

          {/* Section 2: Intermediate Stops */}
          <SectionCard icon="format_list_bulleted" title="Intermediate Stops" subtitle="Add intermediate stops (optional)">
            {/* Search + Add */}
            <div style={{ display: "flex", gap: "0.5rem", marginBottom: "0.875rem" }}>
              <div style={{ position: "relative", flex: 1 }}>
                <FieldIcon icon="location_on" />
                <input
                  value={stopSearch}
                  onChange={e => setStopSearch(e.target.value)}
                  onKeyDown={e => e.key === "Enter" && addStop()}
                  placeholder="Search and add a stop (e.g. Wardha, Amravati...)"
                  style={inputStyle(true)}
                />
              </div>
              <button
                onClick={addStop}
                style={{
                  display: "flex", alignItems: "center", gap: "0.25rem",
                  padding: "0 1rem", borderRadius: 8, border: "none",
                  backgroundColor: "#B91C1C", color: "#fff",
                  fontSize: "0.8125rem", fontWeight: 600, cursor: "pointer", whiteSpace: "nowrap",
                }}
              >
                <span className="material-symbols-outlined" style={{ fontSize: 16 }}>add</span>
                Add Stop
              </button>
            </div>

            {/* Stop chips */}
            {stops.length > 0 && (
              <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem", marginBottom: "1rem" }}>
                {stops.map(st => (
                  <span key={st} style={{
                    display: "inline-flex", alignItems: "center", gap: "0.375rem",
                    padding: "0.3rem 0.625rem", borderRadius: 20,
                    border: "1px solid #E2E8F0", backgroundColor: "#F8FAFC",
                    fontSize: "0.8125rem", color: "#475569",
                  }}>
                    {st}
                    <button onClick={() => removeStop(st)} style={{ background: "none", border: "none", cursor: "pointer", color: "#94A3B8", padding: 0, display: "flex", lineHeight: 1 }}>
                      <span className="material-symbols-outlined" style={{ fontSize: 14 }}>close</span>
                    </button>
                  </span>
                ))}
              </div>
            )}

            {/* Metrics */}
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "1rem" }}>
              <div>
                <Label required>Distance (km)</Label>
                <div style={{ position: "relative" }}>
                  <FieldIcon icon="straighten" />
                  <input value={form.distance} onChange={setField("distance")} type="number" placeholder="e.g. 710" style={inputStyle(true)} />
                </div>
              </div>
              <div>
                <Label>Estimated Duration</Label>
                <div style={{ position: "relative" }}>
                  <FieldIcon icon="schedule" />
                  <input value={form.duration} onChange={setField("duration")} placeholder="e.g. 12h 30m" style={inputStyle(true)} />
                </div>
              </div>
              <div>
                <Label>Fare Range (₹)</Label>
                <div style={{ display: "flex", alignItems: "center", gap: "0.375rem" }}>
                  <div style={{ position: "relative", flex: 1 }}>
                    <FieldIcon icon="currency_rupee" />
                    <input value={form.fareMin} onChange={setField("fareMin")} placeholder="Min" style={inputStyle(true)} />
                  </div>
                  <span style={{ color: "#94A3B8", fontSize: "0.875rem", flexShrink: 0 }}>–</span>
                  <input value={form.fareMax} onChange={setField("fareMax")} placeholder="Max" style={{ ...inputStyle(false), flex: 1 }} />
                </div>
              </div>
            </div>
          </SectionCard>

          {/* Section 5: Additional Information */}
          <SectionCard icon="description" title="Additional Information (Optional)">
            <div style={{ position: "relative" }}>
              <textarea
                value={notes}
                onChange={e => setNotes(e.target.value.slice(0, 500))}
                placeholder="E.g. Boarding point details, special instructions, etc..."
                rows={4}
                style={{
                  width: "100%", padding: "0.625rem 0.875rem",
                  border: "1px solid #E2E8F0", borderRadius: 8,
                  fontSize: "0.875rem", color: "#0F172A",
                  resize: "vertical", outline: "none",
                  backgroundColor: "#fff", boxSizing: "border-box",
                  fontFamily: "inherit",
                }}
              />
              <div style={{ position: "absolute", bottom: 10, right: 12, fontSize: "0.72rem", color: "#94A3B8" }}>
                {notes.length}/500
              </div>
            </div>
          </SectionCard>

          {/* Error Message */}
          {errorMsg && (
            <div style={{
              backgroundColor: "#FEF2F2",
              border: "1px solid #F87171",
              borderRadius: 8,
              padding: "0.75rem 1rem",
              marginBottom: "1rem",
              color: "#991B1B",
              fontSize: "0.875rem",
              display: "flex",
              alignItems: "center",
              gap: "0.5rem",
            }}>
              <span className="material-symbols-outlined" style={{ fontSize: 18 }}>error</span>
              {errorMsg}
            </div>
          )}

          {/* Action buttons */}
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", paddingTop: "0.25rem" }}>
            <Link href="/routes" style={{
              display: "inline-flex", alignItems: "center", gap: "0.375rem",
              padding: "0.5625rem 1.125rem",
              border: "1px solid #E2E8F0", borderRadius: 8,
              backgroundColor: "#fff", color: "#475569",
              fontSize: "0.875rem", fontWeight: 500, textDecoration: "none",
            }}>
              <span className="material-symbols-outlined" style={{ fontSize: 16 }}>close</span>
              Cancel
            </Link>
            <button
              onClick={handleSubmit}
              disabled={isSubmitting}
              style={{
                display: "inline-flex", alignItems: "center", gap: "0.375rem",
                padding: "0.5625rem 1.5rem",
                border: "none", borderRadius: 8,
                backgroundColor: isSubmitting ? "#94A3B8" : "#B91C1C", color: "#fff",
                fontSize: "0.875rem", fontWeight: 600, cursor: isSubmitting ? "not-allowed" : "pointer",
              }}
            >
              <span className="material-symbols-outlined" style={{ fontSize: 16 }}>save</span>
              {isSubmitting ? "Creating Route..." : "Create Route"}
            </button>
          </div>
        </div>

        {/* ── RIGHT COLUMN ── */}
        <div style={{ width: 300, flexShrink: 0, position: "sticky", top: 80 }}>

          {/* Route Preview */}
          <SideCard icon="route" title="Route Preview" subtitle="Visual representation of the route">
            <div style={{ display: "flex", gap: "1rem" }}>
              {/* Vertical timeline */}
              <div style={{ display: "flex", flexDirection: "column" }}>
                {allPoints.map((pt, i) => (
                  <div key={i} style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
                    <div style={{
                      width:  pt.type !== "stop" ? 13 : 7,
                      height: pt.type !== "stop" ? 13 : 7,
                      borderRadius: "50%",
                      backgroundColor: pt.type !== "stop" ? "#B91C1C" : "#CBD5E1",
                      flexShrink: 0, transition: "all 200ms",
                    }} />
                    {i < allPoints.length - 1 && (
                      <div style={{ width: 2, height: 28, backgroundColor: "#E2E8F0", flexShrink: 0 }} />
                    )}
                  </div>
                ))}
              </div>

              {/* Stop labels */}
              <div style={{ flex: 1 }}>
                {allPoints.map((pt, i) => (
                  <div key={i} style={{ height: i < allPoints.length - 1 ? 41 : "auto", display: "flex", flexDirection: "column", justifyContent: "flex-start", paddingTop: 0 }}>
                    <div style={{ fontSize: "0.8125rem", fontWeight: pt.type !== "stop" ? 700 : 400, color: pt.type !== "stop" ? "#0F172A" : "#64748B", lineHeight: 1.2 }}>
                      {pt.name || "—"}
                    </div>
                    {pt.type === "start" && <div style={{ fontSize: "0.65rem", color: "#94A3B8" }}>Start Point</div>}
                    {pt.type === "end"   && <div style={{ fontSize: "0.65rem", color: "#94A3B8" }}>Destination</div>}
                  </div>
                ))}
              </div>

              {/* Stats */}
              <div style={{ display: "flex", flexDirection: "column", gap: "0.875rem", flexShrink: 0 }}>
                {[
                  { icon: "straighten",      label: "Distance",       value: form.distance ? `${form.distance} km` : "—" },
                  { icon: "schedule",        label: "Duration",       value: form.duration || "—" },
                  { icon: "currency_rupee",  label: "Estimated Fare", value: form.fareMin || form.fareMax ? `₹${form.fareMin || 0} - ${form.fareMax || "—"}` : "—" },
                  { icon: "transit_enterexit", label: "Total Stops",   value: String(stops.length) },
                ].map(s => (
                  <div key={s.label}>
                    <div style={{ display: "flex", alignItems: "center", gap: "0.25rem", marginBottom: "0.125rem" }}>
                      <span className="material-symbols-outlined" style={{ fontSize: 13, color: "#B91C1C" }}>{s.icon}</span>
                      <span style={{ fontSize: "0.65rem", color: "#94A3B8", textTransform: "uppercase", letterSpacing: "0.04em" }}>{s.label}</span>
                    </div>
                    <div style={{ fontSize: "0.8125rem", fontWeight: 700, color: "#0F172A", lineHeight: 1.2 }}>{s.value}</div>
                  </div>
                ))}
              </div>
            </div>
          </SideCard>

          {/* Note */}
          <div style={{ background: "#F0F9FF", borderRadius: 10, padding: "0.875rem 1rem", border: "1px solid #BAE6FD", display: "flex", gap: "0.5rem" }}>
            <span className="material-symbols-outlined" style={{ fontSize: 17, color: "#0284C7", flexShrink: 0, marginTop: 1 }}>info</span>
            <div>
              <div style={{ fontSize: "0.8125rem", fontWeight: 600, color: "#0369A1", marginBottom: "0.25rem" }}>Note</div>
              <div style={{ fontSize: "0.75rem", color: "#0369A1", lineHeight: 1.5 }}>
                The route will be created as Active by default. You can manage its status later from the routes list.
              </div>
            </div>
          </div>
        </div>
      </div>
    </AdminShell>
  );
}
