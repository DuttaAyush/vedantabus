"use client";

import { getDefaultCategoryImage, getPreviewImageUrl } from "@/lib/packageMedia";

export default function PackageBasicMediaFields({
  formData,
  setFormData,
  coverFile,
  setCoverFile,
  activePreviewUrl,
  fileInputRef,
}) {
  const isCustomMedia = Boolean(coverFile || (formData.imageUrl && formData.imageUrl.trim()));
  const resolvedPreviewUrl =
    activePreviewUrl || getPreviewImageUrl(getDefaultCategoryImage(formData.category));
  return (
    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "1.25rem", alignItems: "stretch" }}>
      {/* Left Column: Tagline, Duration, Price, Status stacked vertically */}
      <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
        <div>
          <label style={{ display: "block", fontSize: "0.78rem", fontWeight: 600, color: "#475569", marginBottom: "0.35rem" }}>
            Tagline / Short Description <span style={{ color: "#DC2626" }}>*</span>
          </label>
          <textarea
            rows={2}
            value={formData.tagline}
            placeholder="e.g., A divine journey to the land of Lord Shiva"
            onChange={(e) => setFormData({ ...formData, tagline: e.target.value })}
            style={{
              width: "100%", padding: "0.5625rem 0.75rem", border: "1px solid #E2E8F0",
              borderRadius: 8, fontSize: "0.8125rem", color: "#0F172A", outline: "none",
              resize: "vertical", lineHeight: 1.45
            }}
          />
        </div>

        <div>
          <label style={{ display: "block", fontSize: "0.78rem", fontWeight: 600, color: "#475569", marginBottom: "0.35rem" }}>
            Duration <span style={{ color: "#DC2626" }}>*</span>
          </label>
          <div style={{ display: "flex", gap: "0.5rem" }}>
            <select
              value={formData.days}
              onChange={(e) => setFormData({ ...formData, days: e.target.value })}
              style={{
                flex: 1, padding: "0.5625rem 0.75rem", border: "1px solid #E2E8F0",
                borderRadius: 8, fontSize: "0.8125rem", color: "#0F172A", outline: "none", backgroundColor: "#fff"
              }}
            >
              <option>4 Days</option>
              <option>5 Days</option>
              <option>6 Days</option>
              <option>7 Days</option>
              <option>8 Days</option>
              <option>10 Days</option>
            </select>
            <select
              value={formData.nights}
              onChange={(e) => setFormData({ ...formData, nights: e.target.value })}
              style={{
                flex: 1, padding: "0.5625rem 0.75rem", border: "1px solid #E2E8F0",
                borderRadius: 8, fontSize: "0.8125rem", color: "#0F172A", outline: "none", backgroundColor: "#fff"
              }}
            >
              <option>3 Nights</option>
              <option>4 Nights</option>
              <option>5 Nights</option>
              <option>6 Nights</option>
              <option>7 Nights</option>
              <option>9 Nights</option>
            </select>
          </div>
        </div>

        <div>
          <label style={{ display: "block", fontSize: "0.78rem", fontWeight: 600, color: "#475569", marginBottom: "0.35rem" }}>
            Price per person (₹) <span style={{ color: "#DC2626" }}>*</span>
          </label>
          <input
            type="text"
            value={formData.price}
            placeholder="e.g., 28500"
            onChange={(e) => setFormData({ ...formData, price: e.target.value })}
            style={{
              width: "100%", padding: "0.5625rem 0.75rem", border: "1px solid #E2E8F0",
              borderRadius: 8, fontSize: "0.8125rem", color: "#0F172A", outline: "none"
            }}
          />
        </div>

        <div>
          <label style={{ display: "block", fontSize: "0.78rem", fontWeight: 600, color: "#475569", marginBottom: "0.35rem" }}>
            Status <span style={{ color: "#DC2626" }}>*</span>
          </label>
          <div style={{ position: "relative" }}>
            <span style={{
              position: "absolute", left: 12, top: "50%", transform: "translateY(-50%)",
              width: 8, height: 8, borderRadius: "50%",
              backgroundColor: formData.status === "Active" ? "#16A34A" : formData.status === "Draft" ? "#D97706" : "#94A3B8",
              pointerEvents: "none"
            }} />
            <select
              value={formData.status}
              onChange={(e) => setFormData({ ...formData, status: e.target.value })}
              style={{
                width: "100%", paddingLeft: 28, paddingRight: 10, paddingTop: "0.5625rem", paddingBottom: "0.5625rem",
                border: "1px solid #E2E8F0", borderRadius: 8, fontSize: "0.8125rem",
                color: "#0F172A", outline: "none", backgroundColor: "#fff", cursor: "pointer"
              }}
            >
              <option>Active</option>
              <option>Draft</option>
              <option>Archived</option>
            </select>
          </div>
        </div>
      </div>

      {/* Right Column: Cover Image URL + Unified Tall Upload / Interactive Preview Box */}
      <div style={{ display: "flex", flexDirection: "column" }}>
        <label style={{ display: "block", fontSize: "0.78rem", fontWeight: 600, color: "#475569", marginBottom: "0.35rem" }}>
          Cover Image URL (or Google Drive public link)
        </label>
        <div style={{ position: "relative", marginBottom: "0.75rem" }}>
          <input
            type="text"
            value={formData.imageUrl}
            placeholder="Paste image URL or Google Drive share link..."
            onChange={(e) => {
              setCoverFile(null);
              if (fileInputRef.current) fileInputRef.current.value = "";
              setFormData({ ...formData, imageUrl: e.target.value });
            }}
            style={{
              width: "100%", paddingLeft: "0.75rem", paddingRight: 36, paddingTop: "0.5625rem", paddingBottom: "0.5625rem",
              border: "1px solid #E2E8F0", borderRadius: 8, fontSize: "0.8125rem",
              color: "#0F172A", outline: "none"
            }}
          />
          <span className="material-symbols-outlined" style={{
            position: "absolute", right: 10, top: "50%", transform: "translateY(-50%)",
            fontSize: 18, color: "#94A3B8"
          }}>image</span>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          style={{ display: "none" }}
          onChange={(e) => {
            const f = e.target.files?.[0] || null;
            if (f) setCoverFile(f);
          }}
        />

        <div
          role="button"
          tabIndex={0}
          onClick={() => fileInputRef.current?.click()}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              fileInputRef.current?.click();
            }
          }}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            const f = e.dataTransfer?.files?.[0];
            if (f && f.type.startsWith("image/")) setCoverFile(f);
          }}
          style={{
            flex: 1,
            minHeight: 265,
            borderRadius: 10,
            border: resolvedPreviewUrl ? "1.5px solid #CBD5E1" : "1.5px dashed #CBD5E1",
            backgroundColor: resolvedPreviewUrl ? "#0F172A" : "#F8FAFC",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            cursor: "pointer",
            position: "relative",
            overflow: "hidden",
            textAlign: "center",
            padding: resolvedPreviewUrl ? 0 : "1rem",
          }}
        >
          {resolvedPreviewUrl ? (
            <>
              <img
                key={resolvedPreviewUrl}
                src={resolvedPreviewUrl}
                alt={formData.title || "Cover preview"}
                onError={(e) => { e.currentTarget.style.display = "none"; }}
                style={{
                  position: "absolute", inset: 0, width: "100%", height: "100%",
                  objectFit: "cover", zIndex: 1
                }}
              />
              <div style={{
                position: "absolute", left: 0, right: 0, bottom: 0, zIndex: 2,
                padding: "0.5rem 0.75rem",
                background: "linear-gradient(180deg, transparent 0%, rgba(15,23,42,0.8) 100%)",
                color: "#fff", display: "flex", alignItems: "center", justifyContent: "space-between",
                fontSize: "0.72rem", fontWeight: 600
              }}>
                <span style={{ display: "inline-flex", alignItems: "center", gap: "0.3rem" }}>
                  <span className="material-symbols-outlined" style={{ fontSize: 15 }}>
                    {coverFile ? "upload_file" : isCustomMedia ? "edit" : "cloud_upload"}
                  </span>
                  {coverFile
                    ? `Uploaded: ${coverFile.name} (click to replace)`
                    : isCustomMedia
                      ? "Previewing URL (click or drag to upload)"
                      : `Default ${formData.category} cover (click or drag to upload)`}
                </span>
              </div>
              {isCustomMedia && (
                <button
                  type="button"
                  title="Clear custom image and revert to category default"
                  onClick={(e) => {
                    e.stopPropagation();
                    setCoverFile(null);
                    setFormData((prev) => ({ ...prev, imageUrl: "" }));
                    if (fileInputRef.current) fileInputRef.current.value = "";
                  }}
                  style={{
                    position: "absolute", top: 10, right: 10, width: 26, height: 26,
                    borderRadius: "50%", backgroundColor: "rgba(15,23,42,0.72)", zIndex: 3,
                    border: "1px solid rgba(255,255,255,0.25)", color: "#fff",
                    display: "flex", alignItems: "center", justifyContent: "center",
                    cursor: "pointer"
                  }}
                >
                  <span className="material-symbols-outlined" style={{ fontSize: 15 }}>close</span>
                </button>
              )}
            </>
          ) : (
            <>
              <span className="material-symbols-outlined" style={{ fontSize: 32, color: "#64748B", marginBottom: "0.4rem" }}>
                cloud_upload
              </span>
              <div style={{ fontSize: "0.8125rem", color: "#2563EB", fontWeight: 600 }}>
                Click or drag to upload from device
              </div>
              <div style={{ fontSize: "0.7rem", color: "#94A3B8", marginTop: "0.25rem" }}>
                Compressed automatically to WebP on Save (JPG, PNG, WebP)
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
