"use client";

import { useState, useRef, useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import AdminShell from "@/components/layout/AdminShell";
import { adminFetch } from "@/lib/api";
import {
  buildPackageFormData,
  DEFAULT_CUSTOMIZATION_CONFIG,
  DEFAULT_PACKAGE_ADDONS,
  getDefaultCategoryImage,
  getPreviewImageUrl,
} from "@/lib/packageMedia";
import PackageBasicMediaFields from "@/components/packages/PackageBasicMediaFields";
import PackageCustomizationsSection from "@/components/packages/PackageCustomizationsSection";

export default function CreatePackagePage() {
  const router = useRouter();
  const fileInputRef = useRef(null);
  const [coverFile, setCoverFile] = useState(null);
  const [localPreviewUrl, setLocalPreviewUrl] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [saveSuccess, setSaveSuccess] = useState("");
  const [formData, setFormData] = useState({
    title: "",
    category: "Spiritual",
    tagline: "",
    imageUrl: "",
    days: "6 Days",
    nights: "5 Nights",
    price: "",
    status: "Active"
  });

  const [itinerary, setItinerary] = useState([
    { day: 1, title: "", desc: "" },
  ]);

  const [inclusions, setInclusions] = useState([""]);

  const [exclusions, setExclusions] = useState([""]);

  const [selectedTags, setSelectedTags] = useState([]);
  const [customizationConfig, setCustomizationConfig] = useState({ ...DEFAULT_CUSTOMIZATION_CONFIG });
  const [addons, setAddons] = useState(() => DEFAULT_PACKAGE_ADDONS.map((a) => ({ ...a })));

  useEffect(() => {
    if (!coverFile) {
      setLocalPreviewUrl("");
      return;
    }
    const objUrl = URL.createObjectURL(coverFile);
    setLocalPreviewUrl(objUrl);
    return () => URL.revokeObjectURL(objUrl);
  }, [coverFile]);

  const activePreviewUrl =
    localPreviewUrl ||
    getPreviewImageUrl(formData.imageUrl) ||
    getPreviewImageUrl(getDefaultCategoryImage(formData.category));

  const handleSavePackage = async (asDraft = false) => {
    setSaveError("");
    setSaveSuccess("");
    if (!formData.title.trim()) {
      setSaveError("Package title is required.");
      return;
    }
    const priceNum = Number(String(formData.price).replace(/[^0-9.]/g, ""));
    if (!priceNum || priceNum <= 0) {
      setSaveError("Please enter a valid positive price per person.");
      return;
    }
    const durationDays = parseInt(formData.days, 10) || itinerary.length || 5;

    setSaving(true);
    try {
      const fd = buildPackageFormData({
        title: formData.title,
        category: formData.category,
        pricePerPerson: priceNum,
        durationDays,
        isActive: !asDraft && formData.status === "Active",
        coverFile,
        imageUrl: formData.imageUrl.trim() || getDefaultCategoryImage(formData.category),
        itinerary: {
          subtitle: formData.tagline,
          duration: `${formData.days} / ${formData.nights}`,
          itinerary: itinerary
            .filter((d) => d.title.trim() || d.desc.trim())
            .map((d) => ({
              day: typeof d.day === "number" ? `Day ${d.day}` : String(d.day),
              title: d.title,
              desc: d.desc,
            })),
          inclusions: inclusions.filter(Boolean),
          exclusions: exclusions.filter(Boolean),
          highlights: selectedTags,
          customizationConfig,
          addons: addons
            .filter((a) => a.enabled && a.label.trim())
            .map((a) => ({
              id: a.id,
              label: a.label.trim(),
              price: Number(a.price) || 0,
              selected: Boolean(a.selected),
            })),
        },
      });

      const res = await adminFetch("/api/admin/packages", {
        method: "POST",
        body: fd,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data?.success === false) {
        setSaveError(data?.message || "Failed to save package.");
        return;
      }

      setSaveSuccess(asDraft ? "Package saved as draft!" : "Package created & image compressed!");
      setTimeout(() => router.push("/packages"), 700);
    } catch (err) {
      setSaveError(err?.message || "Network error while saving package.");
    } finally {
      setSaving(false);
    }
  };

  const toggleTag = (tag) => {
    setSelectedTags(prev => prev.includes(tag) ? prev.filter(t => t !== tag) : [...prev, tag]);
  };

  const addItineraryDay = () => {
    const nextDay = itinerary.length + 1;
    setItinerary([...itinerary, { day: nextDay, title: "", desc: "" }]);
  };

  const removeItineraryDay = (index) => {
    setItinerary(itinerary.filter((_, i) => i !== index));
  };

  const addInclusion = () => setInclusions([...inclusions, ""]);
  const removeInclusion = (index) => setInclusions(inclusions.filter((_, i) => i !== index));

  const addExclusion = () => setExclusions([...exclusions, ""]);
  const removeExclusion = (index) => setExclusions(exclusions.filter((_, i) => i !== index));

  const CARD_SECTION = {
    background: "#fff",
    borderRadius: 12,
    border: "1px solid #F1F5F9",
    boxShadow: "0 1px 4px rgba(0,0,0,0.05)",
    padding: "1.5rem",
    marginBottom: "1.25rem",
  };

  const STEP_NUMBER = (num) => (
    <div style={{
      width: 28, height: 28, borderRadius: "50%",
      backgroundColor: "#2563EB", color: "#fff",
      display: "flex", alignItems: "center", justifyContent: "center",
      fontSize: "0.8125rem", fontWeight: 700, flexShrink: 0
    }}>
      {num}
    </div>
  );

  return (
    <AdminShell>
      {/* Breadcrumb */}
      <div style={{ display: "flex", alignItems: "center", gap: "0.375rem", marginBottom: "0.625rem", fontSize: "0.8125rem" }}>
        <Link href="/dashboard" style={{ color: "#64748B", textDecoration: "none" }}>Dashboard</Link>
        <span className="material-symbols-outlined" style={{ fontSize: 14, color: "#94A3B8" }}>chevron_right</span>
        <Link href="/packages" style={{ color: "#64748B", textDecoration: "none" }}>Packages</Link>
        <span className="material-symbols-outlined" style={{ fontSize: 14, color: "#94A3B8" }}>chevron_right</span>
        <span style={{ color: "#0F172A", fontWeight: 500 }}>Create Package</span>
      </div>

      {/* Header */}
      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", marginBottom: "1.25rem" }}>
        <div>
          <h1 style={{ fontFamily: "var(--font-inter, 'Inter', sans-serif)", fontSize: "1.875rem", fontWeight: 700, color: "#0F172A", lineHeight: 1.2, margin: 0 }}>
            Create Package
          </h1>
          <p style={{ fontSize: "0.875rem", color: "#64748B", marginTop: "0.375rem" }}>
            Add a new holiday package to showcase to your travellers.
          </p>
        </div>
        <Link href="/packages" style={{
          display: "inline-flex", alignItems: "center", gap: "0.375rem",
          padding: "0.5625rem 1rem", border: "1px solid #E2E8F0",
          borderRadius: 8, backgroundColor: "#fff", color: "#0F172A",
          fontSize: "0.8125rem", fontWeight: 600, textDecoration: "none",
          boxShadow: "0 1px 2px rgba(0,0,0,0.05)"
        }}>
          <span className="material-symbols-outlined" style={{ fontSize: 16 }}>arrow_back</span>
          Back to Packages
        </Link>
      </div>

      {/* SECTION 1: Basic Information */}
      <div style={CARD_SECTION}>
        <div style={{ display: "flex", alignItems: "center", gap: "0.75rem", marginBottom: "1.25rem" }}>
          {STEP_NUMBER(1)}
          <div>
            <h3 style={{ margin: 0, fontSize: "1.0625rem", fontWeight: 700, color: "#0F172A" }}>Basic Information</h3>
            <div style={{ fontSize: "0.75rem", color: "#94A3B8" }}>Provide the basic details about the package.</div>
          </div>
        </div>

        {/* Row 1: Title & Category */}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "1.25rem", marginBottom: "1rem" }}>
          <div>
            <label style={{ display: "block", fontSize: "0.78rem", fontWeight: 600, color: "#475569", marginBottom: "0.35rem" }}>
              Package Title <span style={{ color: "#DC2626" }}>*</span>
            </label>
            <input
              type="text"
              value={formData.title}
              placeholder="e.g., Kedarnath Yatra"
              onChange={e => setFormData({ ...formData, title: e.target.value })}
              style={{
                width: "100%", padding: "0.5625rem 0.75rem", border: "1px solid #E2E8F0",
                borderRadius: 8, fontSize: "0.8125rem", color: "#0F172A", outline: "none"
              }}
            />
          </div>

          <div>
            <label style={{ display: "block", fontSize: "0.78rem", fontWeight: 600, color: "#475569", marginBottom: "0.35rem" }}>
              Category <span style={{ color: "#DC2626" }}>*</span>
            </label>
            <div style={{ position: "relative" }}>
              <select
                value={formData.category}
                onChange={e => setFormData({ ...formData, category: e.target.value })}
                style={{
                  width: "100%", padding: "0.5625rem 0.75rem", border: "1px solid #E2E8F0",
                  borderRadius: 8, fontSize: "0.8125rem", color: "#0F172A", outline: "none",
                  backgroundColor: "#fff", cursor: "pointer"
                }}
              >
                <option>Spiritual</option>
                <option>Domestic</option>
                <option>International</option>
              </select>
            </div>
          </div>
        </div>

        <PackageBasicMediaFields
          formData={formData}
          setFormData={setFormData}
          coverFile={coverFile}
          setCoverFile={setCoverFile}
          activePreviewUrl={activePreviewUrl}
          fileInputRef={fileInputRef}
        />
      </div>

      {/* SECTION 2: Itinerary */}
      <div style={CARD_SECTION}>
        <div style={{ display: "flex", alignItems: "center", gap: "0.75rem", marginBottom: "1.25rem" }}>
          {STEP_NUMBER(2)}
          <div>
            <h3 style={{ margin: 0, fontSize: "1.0625rem", fontWeight: 700, color: "#0F172A" }}>Itinerary</h3>
            <div style={{ fontSize: "0.75rem", color: "#94A3B8" }}>Create a day-wise itinerary for the package.</div>
          </div>
        </div>

        {/* Itinerary Rows */}
        <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
          {itinerary.map((item, idx) => (
            <div key={idx} style={{
              display: "flex", alignItems: "flex-start", gap: "0.75rem",
              padding: "0.75rem", backgroundColor: "#FAFAFA", borderRadius: 8,
              border: "1px solid #F1F5F9"
            }}>
              {/* Drag handles & Day Badge */}
              <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginTop: "0.4rem" }}>
                <span className="material-symbols-outlined" style={{ fontSize: 18, color: "#94A3B8", cursor: "grab" }}>drag_indicator</span>
                <span style={{
                  padding: "0.25rem 0.6rem", borderRadius: 4,
                  backgroundColor: "#FEE2E2", color: "#991B1B",
                  fontSize: "0.75rem", fontWeight: 700, whiteSpace: "nowrap"
                }}>
                  Day {item.day}
                </span>
              </div>

              {/* Title input */}
              <div style={{ width: "240px", flexShrink: 0 }}>
                <label style={{ display: "block", fontSize: "0.68rem", fontWeight: 600, color: "#64748B", marginBottom: "0.2rem" }}>
                  Title <span style={{ color: "#DC2626" }}>*</span>
                </label>
                <input
                  type="text"
                  value={item.title}
                  placeholder="e.g., Haridwar – Arrival"
                  onChange={e => {
                    const next = [...itinerary];
                    next[idx].title = e.target.value;
                    setItinerary(next);
                  }}
                  style={{
                    width: "100%", padding: "0.45rem 0.625rem", border: "1px solid #E2E8F0",
                    borderRadius: 6, fontSize: "0.8125rem", color: "#0F172A", outline: "none", backgroundColor: "#fff"
                  }}
                />
              </div>

              {/* Description textarea */}
              <div style={{ flex: 1 }}>
                <label style={{ display: "block", fontSize: "0.68rem", fontWeight: 600, color: "#64748B", marginBottom: "0.2rem" }}>
                  Description <span style={{ color: "#DC2626" }}>*</span>
                </label>
                <textarea
                  rows={2}
                  value={item.desc}
                  placeholder="e.g., Arrive at Haridwar, meet our representative and transfer to hotel..."
                  onChange={e => {
                    const next = [...itinerary];
                    next[idx].desc = e.target.value;
                    setItinerary(next);
                  }}
                  style={{
                    width: "100%", padding: "0.45rem 0.625rem", border: "1px solid #E2E8F0",
                    borderRadius: 6, fontSize: "0.78rem", color: "#0F172A", outline: "none",
                    backgroundColor: "#fff", resize: "none"
                  }}
                />
              </div>

              {/* Delete Day action */}
              <button
                onClick={() => removeItineraryDay(idx)}
                style={{
                  marginTop: "1.2rem", background: "none", border: "none",
                  color: "#EF4444", cursor: "pointer", padding: "0.25rem"
                }}
              >
                <span className="material-symbols-outlined" style={{ fontSize: 18 }}>delete</span>
              </button>
            </div>
          ))}
        </div>

        {/* Add Another Day Button */}
        <button
          onClick={addItineraryDay}
          style={{
            marginTop: "1rem", width: "100%", padding: "0.625rem",
            border: "1.5px dashed #CBD5E1", borderRadius: 8,
            backgroundColor: "#fff", color: "#2563EB", fontSize: "0.8125rem",
            fontWeight: 600, cursor: "pointer", display: "flex",
            alignItems: "center", justifyContent: "center", gap: "0.35rem"
          }}
        >
          <span className="material-symbols-outlined" style={{ fontSize: 16 }}>add</span>
          Add Another Day
        </button>
      </div>

      {/* SECTION 3: Inclusions & Exclusions */}
      <div style={CARD_SECTION}>
        <div style={{ display: "flex", alignItems: "center", gap: "0.75rem", marginBottom: "1.25rem" }}>
          {STEP_NUMBER(3)}
          <div>
            <h3 style={{ margin: 0, fontSize: "1.0625rem", fontWeight: 700, color: "#0F172A" }}>Inclusions & Exclusions</h3>
            <div style={{ fontSize: "0.75rem", color: "#94A3B8" }}>Specify what is included and not included in the package.</div>
          </div>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "1.25rem" }}>
          
          {/* Inclusions Box */}
          <div style={{ padding: "1rem", backgroundColor: "#F0FDF4", borderRadius: 8, border: "1px solid #DCFCE7" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "0.35rem", fontSize: "0.875rem", fontWeight: 700, color: "#166534", marginBottom: "0.75rem" }}>
              <span className="material-symbols-outlined" style={{ fontSize: 18, color: "#16A34A" }}>check_circle</span>
              Inclusions
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
              {inclusions.map((inc, i) => (
                <div key={i} style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                  <span className="material-symbols-outlined" style={{ fontSize: 16, color: "#94A3B8", cursor: "grab" }}>drag_indicator</span>
                  <input
                    type="text"
                    value={inc}
                    placeholder="e.g., Accommodation in well-rated hotels"
                    onChange={e => {
                      const next = [...inclusions];
                      next[i] = e.target.value;
                      setInclusions(next);
                    }}
                    style={{
                      flex: 1, padding: "0.45rem 0.625rem", border: "1px solid #E2E8F0",
                      borderRadius: 6, fontSize: "0.78rem", color: "#0F172A", outline: "none", backgroundColor: "#fff"
                    }}
                  />
                  <button onClick={() => removeInclusion(i)} style={{ background: "none", border: "none", color: "#EF4444", cursor: "pointer", padding: 0 }}>
                    <span className="material-symbols-outlined" style={{ fontSize: 16 }}>delete</span>
                  </button>
                </div>
              ))}
            </div>
            <button
              onClick={addInclusion}
              style={{
                marginTop: "0.75rem", padding: "0.4rem 0.75rem", border: "1px solid #BBF7D0",
                borderRadius: 6, backgroundColor: "#fff", color: "#166534", fontSize: "0.75rem",
                fontWeight: 600, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: "0.25rem"
              }}
            >
              <span className="material-symbols-outlined" style={{ fontSize: 14 }}>add</span>
              Add Inclusion
            </button>
          </div>

          {/* Exclusions Box */}
          <div style={{ padding: "1rem", backgroundColor: "#FEF2F2", borderRadius: 8, border: "1px solid #FEE2E2" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "0.35rem", fontSize: "0.875rem", fontWeight: 700, color: "#991B1B", marginBottom: "0.75rem" }}>
              <span className="material-symbols-outlined" style={{ fontSize: 18, color: "#DC2626" }}>cancel</span>
              Exclusions
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
              {exclusions.map((exc, i) => (
                <div key={i} style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                  <span className="material-symbols-outlined" style={{ fontSize: 16, color: "#94A3B8", cursor: "grab" }}>drag_indicator</span>
                  <input
                    type="text"
                    value={exc}
                    placeholder="e.g., Air/Train fare to Haridwar"
                    onChange={e => {
                      const next = [...exclusions];
                      next[i] = e.target.value;
                      setExclusions(next);
                    }}
                    style={{
                      flex: 1, padding: "0.45rem 0.625rem", border: "1px solid #E2E8F0",
                      borderRadius: 6, fontSize: "0.78rem", color: "#0F172A", outline: "none", backgroundColor: "#fff"
                    }}
                  />
                  <button onClick={() => removeExclusion(i)} style={{ background: "none", border: "none", color: "#EF4444", cursor: "pointer", padding: 0 }}>
                    <span className="material-symbols-outlined" style={{ fontSize: 16 }}>delete</span>
                  </button>
                </div>
              ))}
            </div>
            <button
              onClick={addExclusion}
              style={{
                marginTop: "0.75rem", padding: "0.4rem 0.75rem", border: "1px solid #FECACA",
                borderRadius: 6, backgroundColor: "#fff", color: "#991B1B", fontSize: "0.75rem",
                fontWeight: 600, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: "0.25rem"
              }}
            >
              <span className="material-symbols-outlined" style={{ fontSize: 14 }}>add</span>
              Add Exclusion
            </button>
          </div>

        </div>
      </div>

      {/* SECTION 4: Tags & Features */}
      <div style={CARD_SECTION}>
        <div style={{ display: "flex", alignItems: "center", gap: "0.75rem", marginBottom: "1.25rem" }}>
          {STEP_NUMBER(4)}
          <div>
            <h3 style={{ margin: 0, fontSize: "1.0625rem", fontWeight: 700, color: "#0F172A" }}>Tags & Features</h3>
            <div style={{ fontSize: "0.75rem", color: "#94A3B8" }}>Select relevant tags to highlight key features of this package.</div>
          </div>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(5, 1fr)", gap: "0.75rem" }}>
          {[
            "Satvik Meals", "VIP Darshan Pass", "Jain Meal", "Couple Friendly", "Family Package",
            "Senior Citizen Friendly", "Adventure", "Photography Friendly", "Customizable", "Group Discount"
          ].map(tag => {
            const checked = selectedTags.includes(tag);
            return (
              <label
                key={tag}
                onClick={() => toggleTag(tag)}
                style={{
                  display: "flex", alignItems: "center", gap: "0.5rem",
                  fontSize: "0.78rem", color: "#0F172A", cursor: "pointer",
                  userSelect: "none"
                }}
              >
                <div style={{
                  width: 16, height: 16, borderRadius: 4,
                  border: checked ? "none" : "1.5px solid #CBD5E1",
                  backgroundColor: checked ? "#2563EB" : "#fff",
                  display: "flex", alignItems: "center", justifyContent: "center",
                  color: "#fff"
                }}>
                  {checked && <span className="material-symbols-outlined" style={{ fontSize: 12 }}>check</span>}
                </div>
                <span>{tag}</span>
              </label>
            );
          })}
        </div>
      </div>

      {/* SECTION 5: Customizations & Add-on Rates */}
      <PackageCustomizationsSection
        stepNumber={STEP_NUMBER}
        cardStyle={CARD_SECTION}
        customizationConfig={customizationConfig}
        setCustomizationConfig={setCustomizationConfig}
        addons={addons}
        setAddons={setAddons}
      />

      {saveError && (
        <div style={{ marginBottom: "1rem", padding: "0.75rem 1rem", borderRadius: 8, backgroundColor: "#FEF2F2", border: "1px solid #FECACA", color: "#B91C1C", fontSize: "0.8125rem", fontWeight: 600 }}>
          {saveError}
        </div>
      )}
      {saveSuccess && (
        <div style={{ marginBottom: "1rem", padding: "0.75rem 1rem", borderRadius: 8, backgroundColor: "#DCFCE7", border: "1px solid #BBF7D0", color: "#166534", fontSize: "0.8125rem", fontWeight: 600 }}>
          {saveSuccess}
        </div>
      )}

      {/* Bottom Sticky Action Bar */}
      <div style={{
        display: "flex", alignItems: "center", justifyContent: "space-between",
        padding: "1rem 1.5rem", backgroundColor: "#fff", borderRadius: 12,
        border: "1px solid #F1F5F9", boxShadow: "0 1px 4px rgba(0,0,0,0.05)"
      }}>
        <Link
          href="/packages"
          style={{
            display: "inline-flex", alignItems: "center", gap: "0.35rem",
            padding: "0.5625rem 1rem", border: "1px solid #E2E8F0", borderRadius: 8,
            backgroundColor: "#fff", color: "#475569", fontSize: "0.8125rem",
            fontWeight: 600, textDecoration: "none"
          }}
        >
          <span className="material-symbols-outlined" style={{ fontSize: 16 }}>arrow_back</span>
          Cancel
        </Link>

        <div style={{ display: "flex", gap: "0.75rem" }}>
          <button
            type="button"
            disabled={saving}
            onClick={() => handleSavePackage(true)}
            style={{
              padding: "0.5625rem 1.25rem", border: "1px solid #E2E8F0", borderRadius: 8,
              backgroundColor: "#fff", color: "#475569", fontSize: "0.8125rem",
              fontWeight: 600, cursor: saving ? "not-allowed" : "pointer", opacity: saving ? 0.6 : 1
            }}
          >
            Save as Draft
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => handleSavePackage(false)}
            style={{
              padding: "0.5625rem 1.5rem", border: "none", borderRadius: 8,
              backgroundColor: "#B91C1C", color: "#fff", fontSize: "0.8125rem",
              fontWeight: 600, cursor: saving ? "not-allowed" : "pointer", opacity: saving ? 0.7 : 1,
              display: "inline-flex", alignItems: "center", gap: "0.35rem",
              boxShadow: "0 1px 2px rgba(185,28,28,0.2)"
            }}
          >
            <span className="material-symbols-outlined" style={{ fontSize: 16 }}>save</span>
            {saving ? "Compressing & Saving..." : "Save Package"}
          </button>
        </div>
      </div>

    </AdminShell>
  );
}
