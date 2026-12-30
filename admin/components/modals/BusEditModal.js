"use client";

import { useState, useEffect } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import AdminModal from "@/components/ui/AdminModal";
import { adminFetch } from "@/lib/api";

// ── Constants ─────────────────────────────────────────────────────────────────

const BUS_TYPES = [
  {
    id: "bharatbenz-sleeper",
    name: "BharatBenz AC Sleeper (2+1)",
    shortDesc: "Premium comfort with 36 spacious sleepers and modern amenities",
    fullDesc: "Premium comfort with 36 spacious sleepers and modern amenities for a superior travel experience.",
    style: "sleeper",
    defaultSeats: 36,
    features: [
      { icon: "king_bed",     label: "36 Sleepers",     color: "#B91C1C" },
      { icon: "auto_awesome", label: "Modern Interiors", color: "#D97706" },
      { icon: "verified",     label: "Enhanced Safety",  color: "#059669" },
    ],
  },
  {
    id: "volvo-multiaxle",
    name: "Volvo Multi-Axle",
    shortDesc: "Luxury travel with enhanced stability and superior comfort",
    fullDesc: "Luxury travel with enhanced stability and superior comfort across all long-distance routes.",
    style: "sleeper",
    defaultSeats: 40,
    features: [
      { icon: "airline_seat_recline_extra", label: "Luxury Berths",   color: "#B91C1C" },
      { icon: "speed",                       label: "Smooth Ride",    color: "#D97706" },
      { icon: "ac_unit",                     label: "Climate Control", color: "#059669" },
    ],
  },
  {
    id: "seater-recliner",
    name: "Seater (Recliner)",
    shortDesc: "Comfortable recliner seats for a pleasant journey",
    fullDesc: "Comfortable recliner seats with great legroom for a pleasant and affordable journey.",
    style: "seater",
    defaultSeats: 45,
    features: [
      { icon: "event_seat",  label: "Recliner Seats", color: "#B91C1C" },
      { icon: "wifi",        label: "Free Wi-Fi",     color: "#D97706" },
      { icon: "visibility",  label: "Panoramic View", color: "#059669" },
    ],
  },
];

const AMENITIES = [
  { id: "wifi",     label: "Wi-Fi",             icon: "wifi" },
  { id: "charging", label: "Charging Port",     icon: "bolt" },
  { id: "blanket",  label: "Blanket",           icon: "king_bed" },
  { id: "water",    label: "Water Bottle",      icon: "water_drop" },
  { id: "snacks",   label: "Snacks",            icon: "restaurant" },
  { id: "gps",      label: "Live GPS Tracking", icon: "gps_fixed" },
  { id: "sos",      label: "Emergency SOS",     icon: "emergency" },
];

const STATUS_DOTS = { "Active": "#22C55E", "In_Maintenance": "#F59E0B", "Retired": "#F87171" };

const BUS_LAYOUT_OPTIONS = [
  { value: "sleeper",   label: "Sleeper (1+2 RedBus 36-Berth)", seats: 36, style: "sleeper" },
  { value: "sleeper40", label: "Sleeper (1+2 40-Berth)",       seats: 40, style: "sleeper" },
  { value: "seater",    label: "Seater / Recliner (2+2 44-Seat)", seats: 44, style: "seater" },
  { value: "seater49",  label: "Seater / Coach (2+2 49-Seat)",    seats: 49, style: "seater" },
];

const BUS_IMAGE_OPTIONS = [
  { id: "sleeper-coach",  label: "36-Berth Luxury Sleeper Coach",        url: "https://images.unsplash.com/photo-1544620347-c4fd4a3d5957?q=80&w=1200&auto=format&fit=crop" },
  { id: "lower-berth",    label: "Lower Deck Single Window Berth",       url: "https://images.unsplash.com/photo-1519003722824-194d4455a60c?q=80&w=1200&auto=format&fit=crop" },
  { id: "upper-berth",    label: "Upper Deck Double Sharing Berth",      url: "https://images.unsplash.com/photo-1540555700478-4be289fbecef?q=80&w=1200&auto=format&fit=crop" },
  { id: "cabin-ambiance", label: "Ambient Starlight LED Cabin",          url: "https://images.unsplash.com/photo-1570125909232-eb263c188f7e?q=80&w=1200&auto=format&fit=crop" },
  { id: "volvo-exterior", label: "Aerodynamic Volvo Multi-Axle Exterior",url: "https://images.unsplash.com/photo-1557223562-6c77ef16210f?q=80&w=1200&auto=format&fit=crop" },
];

function compressBusImageFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxW = 1000;
        const scale = img.width > maxW ? maxW / img.width : 1;
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/webp", 0.8));
      };
      img.onerror = reject;
      img.src = String(reader.result || "");
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

// ── Sub-components ────────────────────────────────────────────────────────────

function SectionCard({ icon, title, subtitle, children, rightAction }) {
  return (
    <div style={{ background: "#fff", borderRadius: 12, border: "1px solid #F1F5F9", boxShadow: "0 1px 4px rgba(0,0,0,0.07)", marginBottom: "1.25rem", overflow: "hidden" }}>
      <div style={{ padding: "0.875rem 1.25rem", borderBottom: "1px solid #F8FAFC", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "0.625rem" }}>
          <span className="material-symbols-outlined" style={{ fontSize: 20, color: "#B91C1C", flexShrink: 0 }}>{icon}</span>
          <div>
            <div style={{ fontWeight: 600, fontSize: "0.9375rem", color: "#0F172A" }}>{title}</div>
            {subtitle && <div style={{ fontSize: "0.75rem", color: "#94A3B8", marginTop: 1 }}>{subtitle}</div>}
          </div>
        </div>
        {rightAction}
      </div>
      <div style={{ padding: "1.25rem" }}>{children}</div>
    </div>
  );
}

function Label({ children, required }) {
  return (
    <label style={{ display: "block", fontSize: "0.8125rem", fontWeight: 500, color: "#475569", marginBottom: "0.375rem" }}>
      {children}{required && <span style={{ color: "#B91C1C", marginLeft: 2 }}>*</span>}
    </label>
  );
}

export default function BusEditModal({ isOpen = true, onClose, busId: propBusId, onUpdated }) {
  const router = useRouter();
  const busId = propBusId;

  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [successMsg, setSuccessMsg] = useState("");

  const [regPlate, setRegPlate] = useState("");
  const [layoutOption, setLayoutOption] = useState("sleeper");
  const [seats, setSeats] = useState(36);
  const [busTypeName, setBusTypeName] = useState("BharatBenz AC Sleeper (2+1)");
  const [busStyle, setBusStyle] = useState("sleeper");
  const [selectedAmenities, setSelectedAmenities] = useState(new Set(["wifi", "charging", "blanket", "gps", "water"]));
  const [customAmenities, setCustomAmenities] = useState([]);
  const [newAmenityInput, setNewAmenityInput] = useState("");
  const [status, setStatus] = useState("Active");
  const [lastServiced, setLastServiced] = useState("");

  const [selectedImageUrl, setSelectedImageUrl] = useState(BUS_IMAGE_OPTIONS[0].url);
  const [uploadedImageName, setUploadedImageName] = useState("");

  useEffect(() => {
    if (!isOpen || !busId) return;
    setIsLoading(true);
    adminFetch(`/api/admin/fleet/${busId}`)
      .then(res => res.json())
      .then(data => {
        if (data.success && data.data) {
          const b = data.data;
          setRegPlate(b.plateNumber || "");
          const totalS = b.totalSeats || 36;
          setSeats(totalS);
          setBusTypeName(b.type || "BharatBenz AC Sleeper (2+1)");
          const st = b.busStyle || "sleeper";
          setBusStyle(st);
          const matchedOpt = BUS_LAYOUT_OPTIONS.find(o => o.style === st && o.seats === totalS) || BUS_LAYOUT_OPTIONS.find(o => o.style === st);
          if (matchedOpt) setLayoutOption(matchedOpt.value);
          setStatus(b.status || "Active");
          if (b.lastServiced) {
            setLastServiced(new Date(b.lastServiced).toISOString().split("T")[0]);
          }
          if (b.amenities && typeof b.amenities === "object") {
            const keys = Object.keys(b.amenities).filter(k => b.amenities[k]);
            setSelectedAmenities(new Set(keys));
            const extras = keys
              .filter(k => !AMENITIES.some(a => a.id === k))
              .map(k => ({ id: k, label: k.replace(/_/g, " ").replace(/\b\w/g, c => c.toUpperCase()), icon: "check_circle" }));
            setCustomAmenities(extras);
          }
          if (Array.isArray(b.images) && b.images.length > 0) {
            const primary = b.images.find(img => img?.isPrimary) || b.images[0];
            const url = typeof primary === "string" ? primary : (primary?.url || "");
            if (url) setSelectedImageUrl(url);
          }
        } else {
          setErrorMsg(data.message || "Bus not found");
        }
        setIsLoading(false);
      })
      .catch(err => {
        setErrorMsg("Failed to load bus: " + err.message);
        setIsLoading(false);
      });
  }, [isOpen, busId]);

  const handleLayoutChange = (val) => {
    setLayoutOption(val);
    const match = BUS_LAYOUT_OPTIONS.find(o => o.value === val);
    if (match) {
      setSeats(match.seats);
      setBusStyle(match.style);
    }
  };

  const toggleAmenity = (id) => {
    setSelectedAmenities(prev => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  };

  const handleAddCustomAmenity = () => {
    const label = newAmenityInput.trim();
    if (!label) return;
    const id = label.toLowerCase().replace(/[^a-z0-9]+/g, "_");
    if (!customAmenities.some(a => a.id === id) && !AMENITIES.some(a => a.id === id)) {
      setCustomAmenities(prev => [...prev, { id, label, icon: "check_circle" }]);
    }
    setSelectedAmenities(prev => {
      const next = new Set(prev);
      next.add(id);
      return next;
    });
    setNewAmenityInput("");
  };

  const handleUploadBusImage = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await compressBusImageFile(file);
      setSelectedImageUrl(dataUrl);
      setUploadedImageName(file.name);
    } catch {
      setErrorMsg("Could not process selected image file.");
    }
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!regPlate.trim()) {
      alert("Registration plate number is required");
      return;
    }

    setIsSaving(true);
    setErrorMsg("");
    setSuccessMsg("");

    const amenitiesObj = {};
    [...AMENITIES, ...customAmenities].forEach(a => {
      amenitiesObj[a.id] = selectedAmenities.has(a.id);
    });

    const selectedPreset = BUS_IMAGE_OPTIONS.find(o => o.url === selectedImageUrl);
    const imagesPayload = selectedImageUrl
      ? [{
          url: selectedImageUrl,
          category: busStyle,
          categoryName: busStyle === "sleeper" ? "Sleeper Berths" : "Exterior Fleet",
          caption: uploadedImageName || selectedPreset?.label || `${busTypeName} Cover`,
          badge: "Primary Cover",
          isPrimary: true,
        }]
      : [];

    try {
      const res = await adminFetch(`/api/admin/fleet/${busId}`, {
        method: "PATCH",
        body: JSON.stringify({
          plateNumber: regPlate.trim(),
          type: busTypeName,
          totalSeats: Number(seats),
          amenities: amenitiesObj,
          busStyle,
          status,
          images: imagesPayload,
          lastServiced: lastServiced ? new Date(lastServiced).toISOString() : undefined,
        }),
      });

      const data = await res.json();
      if (res.ok && data.success) {
        setSuccessMsg("Bus fleet details and photos saved successfully!");
        setTimeout(() => {
          onUpdated?.(); onClose?.();
        }, 1200);
      } else {
        setErrorMsg(data.message || "Failed to update bus");
      }
    } catch (err) {
      setErrorMsg("Error: " + err.message);
    } finally {
      setIsSaving(false);
    }
  };

  const inputStyle = {
    width: "100%", paddingLeft: 12, paddingRight: 12, paddingTop: 9, paddingBottom: 9,
    border: "1px solid #E2E8F0", borderRadius: 8, fontSize: "0.875rem",
    color: "#0F172A", backgroundColor: "#fff", outline: "none", boxSizing: "border-box",
  };

  const primaryPhoto = selectedImageUrl ? { url: selectedImageUrl } : null;

  return (
    <AdminModal isOpen={isOpen} onClose={onClose} title={`Edit Bus ${regPlate || propBusId || ""}`} subtitle={"Update fleet vehicle details, amenities, and gallery photos."}>
      {/* Breadcrumb */}
      <div style={{ display: "flex", alignItems: "center", gap: "0.375rem", marginBottom: "0.625rem", fontSize: "0.8125rem" }}>
        <Link href="/dashboard" style={{ color: "#64748B", textDecoration: "none" }}>Dashboard</Link>
        <span className="material-symbols-outlined" style={{ fontSize: 14, color: "#94A3B8" }}>chevron_right</span>
        <Link href="/buses" style={{ color: "#64748B", textDecoration: "none" }}>Buses</Link>
        <span className="material-symbols-outlined" style={{ fontSize: 14, color: "#94A3B8" }}>chevron_right</span>
        <span style={{ color: "#0F172A", fontWeight: 500 }}>Edit Bus & Gallery Photos</span>
      </div>

      {/* Header */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "1.25rem" }}>
        <div>
          <h1 style={{ fontFamily: "var(--font-inter, 'Inter', sans-serif)", fontSize: "1.875rem", fontWeight: 700, color: "#0F172A", lineHeight: 1.2, margin: 0 }}>
            Edit Bus: {regPlate || busId}
          </h1>
          <p style={{ fontSize: "0.875rem", color: "#64748B", marginTop: "0.375rem", marginBottom: 0 }}>
            Configure coach specifications, 36-seat sleeper details, and fleet gallery photo showcase.
          </p>
        </div>
        <div style={{ display: "flex", gap: "0.75rem" }}>
          <Link href="/buses" style={{
            padding: "0.5625rem 1rem", borderRadius: 8, border: "1px solid #CBD5E1",
            color: "#475569", textDecoration: "none", fontSize: "0.875rem", fontWeight: 500,
          }}>
            Back to Fleet
          </Link>
          <button
            onClick={handleSave}
            disabled={isSaving}
            style={{
              padding: "0.5625rem 1.5rem", borderRadius: 8, border: "none",
              backgroundColor: "#B91C1C", color: "#fff", fontSize: "0.875rem", fontWeight: 600,
              cursor: isSaving ? "not-allowed" : "pointer", display: "inline-flex", alignItems: "center", gap: "0.5rem",
              boxShadow: "0 2px 4px rgba(185, 28, 28, 0.2)",
            }}
          >
            <span className="material-symbols-outlined" style={{ fontSize: 18 }}>save</span>
            {isSaving ? "Saving Changes..." : "Save Bus & Gallery"}
          </button>
        </div>
      </div>

      {/* Alerts */}
      {errorMsg && (
        <div style={{ padding: "0.875rem 1.25rem", borderRadius: 8, backgroundColor: "#FEF2F2", border: "1px solid #FCA5A5", color: "#991B1B", marginBottom: "1rem", fontSize: "0.875rem" }}>
          ⚠️ {errorMsg}
        </div>
      )}
      {successMsg && (
        <div style={{ padding: "0.875rem 1.25rem", borderRadius: 8, backgroundColor: "#ECFDF5", border: "1px solid #6EE7B7", color: "#065F46", marginBottom: "1rem", fontSize: "0.875rem" }}>
          ✅ {successMsg}
        </div>
      )}

      {isLoading ? (
        <div style={{ padding: "3rem", textAlign: "center", color: "#64748B" }}>
          Loading bus information and gallery photos...
        </div>
      ) : (
        <div style={{ display: "flex", gap: "1.25rem", alignItems: "flex-start" }}>
          
          {/* ── LEFT COLUMN: Core Details & Photo Manager ── */}
          <div style={{ flex: 1, minWidth: 0 }}>

            {/* Section 1: Basic Specifications */}
            <SectionCard icon="directions_bus" title="Basic Information" subtitle="Coach registration and seating capacity">
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "1rem" }}>
                <div>
                  <Label required>Registration Plate Number</Label>
                  <input
                    value={regPlate}
                    onChange={e => setRegPlate(e.target.value)}
                    placeholder="e.g. MH 31 AP 4921"
                    style={inputStyle}
                  />
                </div>
                <div>
                  <Label required>Total Seats (Sleeper Layout)</Label>
                  <input
                    type="number"
                    value={seats}
                    onChange={e => setSeats(Number(e.target.value))}
                    min={1} max={60}
                    style={inputStyle}
                  />
                  <span style={{ fontSize: "0.72rem", color: "#64748B", marginTop: 3, display: "block" }}>
                    Standard RedBus sleeper layout is 36 seats (18 Lower + 18 Upper).
                  </span>
                </div>
              </div>

              <div style={{ marginTop: "1rem", display: "grid", gridTemplateColumns: "1fr 1fr", gap: "1rem" }}>
                <div>
                  <Label required>Coach Model / Type</Label>
                  <input
                    value={busTypeName}
                    onChange={e => setBusTypeName(e.target.value)}
                    placeholder="e.g. BharatBenz AC Sleeper (2+1)"
                    style={inputStyle}
                  />
                </div>
                <div>
                  <Label required>Bus Layout Style</Label>
                  <select
                    value={layoutOption}
                    onChange={e => handleLayoutChange(e.target.value)}
                    style={{ ...inputStyle, cursor: "pointer" }}
                  >
                    {BUS_LAYOUT_OPTIONS.map(opt => (
                      <option key={opt.value} value={opt.value}>{opt.label}</option>
                    ))}
                  </select>
                </div>
              </div>
            </SectionCard>

            {/* Section 2: Amenities */}
            <SectionCard icon="settings" title="Amenities" subtitle="On-board facilities offered in this coach">
              <div style={{ display: "flex", gap: "0.625rem", flexWrap: "wrap" }}>
                {[...AMENITIES, ...customAmenities].map(a => {
                  const on = selectedAmenities.has(a.id);
                  return (
                    <div
                      key={a.id}
                      onClick={() => toggleAmenity(a.id)}
                      style={{
                        flex: "1 1 calc(16.66% - 0.625rem)", minWidth: 90,
                        border: `1.5px solid ${on ? "#FCA5A5" : "#E2E8F0"}`,
                        borderRadius: 8, padding: "0.75rem 0.5rem",
                        cursor: "pointer", textAlign: "center",
                        backgroundColor: on ? "#FEF2F2" : "#fff",
                        transition: "all 150ms",
                      }}
                    >
                      <span className="material-symbols-outlined" style={{ fontSize: 24, color: on ? "#B91C1C" : "#94A3B8", display: "block", marginBottom: 4 }}>
                        {a.icon}
                      </span>
                      <span style={{ fontSize: "0.75rem", color: on ? "#991B1B" : "#64748B", fontWeight: on ? 600 : 500 }}>
                        {a.label}
                      </span>
                    </div>
                  );
                })}
              </div>
              <div style={{ display: "flex", gap: "0.5rem", marginTop: "0.875rem" }}>
                <input
                  type="text"
                  value={newAmenityInput}
                  onChange={(e) => setNewAmenityInput(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); handleAddCustomAmenity(); } }}
                  placeholder="Add custom amenity (e.g. Reading Light, Pillows)..."
                  style={{ ...inputStyle, flex: 1 }}
                />
                <button
                  type="button"
                  onClick={handleAddCustomAmenity}
                  style={{
                    padding: "0.5rem 1rem", borderRadius: 8, border: "none",
                    backgroundColor: "#0F172A", color: "#fff", fontSize: "0.8125rem",
                    fontWeight: 600, cursor: "pointer", whiteSpace: "nowrap",
                  }}
                >
                  + Add Amenity
                </button>
              </div>
            </SectionCard>
          </div>

          {/* ── RIGHT COLUMN: Status & Live Preview ── */}
          <div style={{ width: 320, flexShrink: 0, position: "sticky", top: 80 }}>

            {/* Status & Maintenance */}
            <div style={{ background: "#fff", borderRadius: 12, border: "1px solid #F1F5F9", boxShadow: "0 1px 4px rgba(0,0,0,0.07)", marginBottom: "1.25rem", overflow: "hidden" }}>
              <div style={{ padding: "0.875rem 1.25rem", borderBottom: "1px solid #F8FAFC", display: "flex", alignItems: "center", gap: "0.625rem" }}>
                <span className="material-symbols-outlined" style={{ fontSize: 20, color: "#B91C1C" }}>schedule</span>
                <span style={{ fontWeight: 600, fontSize: "0.9375rem", color: "#0F172A" }}>Fleet Status</span>
              </div>
              <div style={{ padding: "1.25rem" }}>
                <Label required>Operational Status</Label>
                <div style={{ position: "relative", marginBottom: "1rem" }}>
                  <span style={{
                    position: "absolute", left: 11, top: "50%", transform: "translateY(-50%)",
                    width: 8, height: 8, borderRadius: "50%",
                    backgroundColor: STATUS_DOTS[status] || "#22C55E",
                  }} />
                  <select
                    value={status}
                    onChange={e => setStatus(e.target.value)}
                    style={{ ...inputStyle, paddingLeft: 28, cursor: "pointer" }}
                  >
                    <option value="Active">Active (Operational)</option>
                    <option value="In_Maintenance">In Maintenance</option>
                    <option value="Retired">Retired</option>
                  </select>
                </div>

                <Label>Last Serviced Date</Label>
                <input
                  type="date"
                  value={lastServiced}
                  onChange={e => setLastServiced(e.target.value)}
                  style={inputStyle}
                />
              </div>
            </div>

            {/* Bus Live Card Preview */}
            <div style={{ background: "#fff", borderRadius: 12, border: "1px solid #F1F5F9", boxShadow: "0 1px 4px rgba(0,0,0,0.07)", overflow: "hidden" }}>
              <div style={{ padding: "0.875rem 1.25rem", borderBottom: "1px solid #F8FAFC", display: "flex", alignItems: "center", gap: "0.625rem" }}>
                <span className="material-symbols-outlined" style={{ fontSize: 20, color: "#B91C1C" }}>visibility</span>
                <span style={{ fontWeight: 600, fontSize: "0.9375rem", color: "#0F172A" }}>Customer Card Preview</span>
              </div>
              <div style={{ padding: "1rem" }}>
                {/* Photo Preview */}
                <div style={{ width: "100%", height: 160, borderRadius: 8, overflow: "hidden", backgroundColor: "#0F172A", position: "relative" }}>
                  {primaryPhoto ? (
                    <img
                      src={primaryPhoto.url}
                      alt="Bus Cover"
                      style={{ width: "100%", height: "100%", objectFit: "cover" }}
                    />
                  ) : (
                    <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", color: "#94A3B8" }}>
                      <span className="material-symbols-outlined" style={{ fontSize: 48 }}>directions_bus</span>
                    </div>
                  )}
                </div>

                {/* Single Bus Image Dropdown + Upload */}
                <div style={{ marginTop: "0.75rem", display: "flex", flexDirection: "column", gap: "0.5rem" }}>
                  <Label>Select Bus Image</Label>
                  <select
                    value={BUS_IMAGE_OPTIONS.some(o => o.url === selectedImageUrl) ? selectedImageUrl : "__custom__"}
                    onChange={e => {
                      if (e.target.value !== "__custom__") {
                        setSelectedImageUrl(e.target.value);
                        setUploadedImageName("");
                      }
                    }}
                    style={{ ...inputStyle, cursor: "pointer", fontSize: "0.8rem" }}
                  >
                    {BUS_IMAGE_OPTIONS.map(opt => (
                      <option key={opt.id} value={opt.url}>{opt.label}</option>
                    ))}
                    {!BUS_IMAGE_OPTIONS.some(o => o.url === selectedImageUrl) && (
                      <option value="__custom__">Uploaded: {uploadedImageName || "Custom Image"}</option>
                    )}
                  </select>
                  <label style={{
                    display: "inline-flex", alignItems: "center", justifyContent: "center", gap: "0.35rem",
                    padding: "0.45rem 0.75rem", borderRadius: 8, border: "1px dashed #CBD5E1",
                    backgroundColor: "#F8FAFC", color: "#2563EB", fontSize: "0.78rem", fontWeight: 600,
                    cursor: "pointer",
                  }}>
                    <span className="material-symbols-outlined" style={{ fontSize: 16 }}>upload</span>
                    <span>{uploadedImageName ? `Uploaded: ${uploadedImageName}` : "Or Upload Image from Device"}</span>
                    <input type="file" accept="image/*" onChange={handleUploadBusImage} style={{ display: "none" }} />
                  </label>
                  {!BUS_IMAGE_OPTIONS.some(o => o.url === selectedImageUrl) && (
                    <div>
                      <Label>Custom Image Name</Label>
                      <input
                        type="text"
                        value={uploadedImageName}
                        onChange={e => setUploadedImageName(e.target.value)}
                        placeholder="Enter image name to save..."
                        style={{ ...inputStyle, fontSize: "0.8rem" }}
                      />
                    </div>
                  )}
                </div>

                <div style={{ marginTop: "0.875rem" }}>
                  <div style={{ fontSize: "1rem", fontWeight: 700, color: "#0F172A" }}>{busTypeName}</div>
                  <div style={{ fontSize: "0.8125rem", color: "#64748B", marginTop: 2 }}>Plate: {regPlate || "MH-XX-XX-XXXX"}</div>
                  
                  <div style={{ display: "flex", gap: "0.5rem", marginTop: "0.75rem" }}>
                    <div style={{ flex: 1, backgroundColor: "#F8FAFC", padding: "0.5rem", borderRadius: 6, textAlign: "center", border: "1px solid #F1F5F9" }}>
                      <div style={{ fontSize: "0.6875rem", color: "#64748B" }}>Total Berths</div>
                      <div style={{ fontSize: "0.875rem", fontWeight: 700, color: "#0F172A" }}>{seats}</div>
                    </div>
                    <div style={{ flex: 1, backgroundColor: "#F8FAFC", padding: "0.5rem", borderRadius: 6, textAlign: "center", border: "1px solid #F1F5F9" }}>
                      <div style={{ fontSize: "0.6875rem", color: "#64748B" }}>Layout</div>
                      <div style={{ fontSize: "0.875rem", fontWeight: 700, color: "#B91C1C" }}>{busStyle === "sleeper" ? "1+2 RedBus" : "2+2 Recliner"}</div>
                    </div>
                  </div>
                </div>
              </div>
            </div>

          </div>
        </div>
      )}
    </AdminModal>
  );
}
