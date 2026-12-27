"use client";

export default function PackageCustomizationsSection({
  stepNumber,
  cardStyle,
  customizationConfig,
  setCustomizationConfig,
  addons,
  setAddons,
}) {
  const toggleAddonEnabled = (idx) => {
    setAddons((prev) =>
      prev.map((item, i) => (i === idx ? { ...item, enabled: !item.enabled } : item))
    );
  };

  const toggleAddonPreselected = (idx) => {
    setAddons((prev) =>
      prev.map((item, i) => (i === idx ? { ...item, selected: !item.selected } : item))
    );
  };

  const updateAddonField = (idx, field, value) => {
    setAddons((prev) =>
      prev.map((item, i) => (i === idx ? { ...item, [field]: value } : item))
    );
  };

  const addCustomAddon = () => {
    setAddons((prev) => [
      ...prev,
      {
        id: `custom-addon-${Date.now()}`,
        label: "",
        price: 0,
        enabled: true,
        selected: false,
        isCustom: true,
      },
    ]);
  };

  const removeAddon = (idx) => {
    setAddons((prev) => prev.filter((_, i) => i !== idx));
  };

  return (
    <div style={cardStyle}>
      <div style={{ display: "flex", alignItems: "center", gap: "0.75rem", marginBottom: "1.25rem" }}>
        {stepNumber(5)}
        <div>
          <h3 style={{ margin: 0, fontSize: "1.0625rem", fontWeight: 700, color: "#0F172A" }}>
            Customizations &amp; Add-on Rates
          </h3>
          <div style={{ fontSize: "0.75rem", color: "#94A3B8" }}>
            Enable, disable, or set custom rates for package stay, transport, and optional add-ons.
          </div>
        </div>
      </div>

      {/* Base Customization Sections (Hotel, Transport, Meals) */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(3, 1fr)",
          gap: "0.875rem",
          marginBottom: "1.25rem",
        }}
      >
        {/* Hotel Upgrades */}
        <div
          style={{
            padding: "0.875rem",
            borderRadius: 8,
            border: customizationConfig.enableHotelUpgrades ? "1px solid #BFDBFE" : "1px solid #E2E8F0",
            backgroundColor: customizationConfig.enableHotelUpgrades ? "#EFF6FF" : "#F8FAFC",
          }}
        >
          <label
            style={{
              display: "flex",
              alignItems: "center",
              gap: "0.5rem",
              fontSize: "0.8125rem",
              fontWeight: 700,
              color: "#0F172A",
              cursor: "pointer",
              marginBottom: "0.625rem",
            }}
          >
            <input
              type="checkbox"
              checked={Boolean(customizationConfig.enableHotelUpgrades)}
              onChange={(e) =>
                setCustomizationConfig({
                  ...customizationConfig,
                  enableHotelUpgrades: e.target.checked,
                })
              }
            />
            <span>Hotel Stay Upgrades</span>
          </label>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.5rem", opacity: customizationConfig.enableHotelUpgrades ? 1 : 0.5 }}>
            <div>
              <label style={{ display: "block", fontSize: "0.68rem", fontWeight: 600, color: "#475569", marginBottom: "0.2rem" }}>
                4★ Rate (+₹/pax)
              </label>
              <input
                type="number"
                min="0"
                disabled={!customizationConfig.enableHotelUpgrades}
                value={customizationConfig.hotel4StarRate}
                onChange={(e) =>
                  setCustomizationConfig({
                    ...customizationConfig,
                    hotel4StarRate: Number(e.target.value) || 0,
                  })
                }
                style={{
                  width: "100%", padding: "0.4rem 0.5rem", border: "1px solid #CBD5E1",
                  borderRadius: 6, fontSize: "0.78rem", backgroundColor: "#fff", color: "#0F172A",
                }}
              />
            </div>
            <div>
              <label style={{ display: "block", fontSize: "0.68rem", fontWeight: 600, color: "#475569", marginBottom: "0.2rem" }}>
                5★ Rate (+₹/pax)
              </label>
              <input
                type="number"
                min="0"
                disabled={!customizationConfig.enableHotelUpgrades}
                value={customizationConfig.hotel5StarRate}
                onChange={(e) =>
                  setCustomizationConfig({
                    ...customizationConfig,
                    hotel5StarRate: Number(e.target.value) || 0,
                  })
                }
                style={{
                  width: "100%", padding: "0.4rem 0.5rem", border: "1px solid #CBD5E1",
                  borderRadius: 6, fontSize: "0.78rem", backgroundColor: "#fff", color: "#0F172A",
                }}
              />
            </div>
          </div>
        </div>

        {/* Transport Upgrades */}
        <div
          style={{
            padding: "0.875rem",
            borderRadius: 8,
            border: customizationConfig.enableTransportUpgrades ? "1px solid #BFDBFE" : "1px solid #E2E8F0",
            backgroundColor: customizationConfig.enableTransportUpgrades ? "#EFF6FF" : "#F8FAFC",
          }}
        >
          <label
            style={{
              display: "flex",
              alignItems: "center",
              gap: "0.5rem",
              fontSize: "0.8125rem",
              fontWeight: 700,
              color: "#0F172A",
              cursor: "pointer",
              marginBottom: "0.625rem",
            }}
          >
            <input
              type="checkbox"
              checked={Boolean(customizationConfig.enableTransportUpgrades)}
              onChange={(e) =>
                setCustomizationConfig({
                  ...customizationConfig,
                  enableTransportUpgrades: e.target.checked,
                })
              }
            />
            <span>Private Transit Upgrades</span>
          </label>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.5rem", opacity: customizationConfig.enableTransportUpgrades ? 1 : 0.5 }}>
            <div>
              <label style={{ display: "block", fontSize: "0.68rem", fontWeight: 600, color: "#475569", marginBottom: "0.2rem" }}>
                Sedan (+₹ total)
              </label>
              <input
                type="number"
                min="0"
                disabled={!customizationConfig.enableTransportUpgrades}
                value={customizationConfig.sedanRate}
                onChange={(e) =>
                  setCustomizationConfig({
                    ...customizationConfig,
                    sedanRate: Number(e.target.value) || 0,
                  })
                }
                style={{
                  width: "100%", padding: "0.4rem 0.5rem", border: "1px solid #CBD5E1",
                  borderRadius: 6, fontSize: "0.78rem", backgroundColor: "#fff", color: "#0F172A",
                }}
              />
            </div>
            <div>
              <label style={{ display: "block", fontSize: "0.68rem", fontWeight: 600, color: "#475569", marginBottom: "0.2rem" }}>
                SUV (+₹ total)
              </label>
              <input
                type="number"
                min="0"
                disabled={!customizationConfig.enableTransportUpgrades}
                value={customizationConfig.suvRate}
                onChange={(e) =>
                  setCustomizationConfig({
                    ...customizationConfig,
                    suvRate: Number(e.target.value) || 0,
                  })
                }
                style={{
                  width: "100%", padding: "0.4rem 0.5rem", border: "1px solid #CBD5E1",
                  borderRadius: 6, fontSize: "0.78rem", backgroundColor: "#fff", color: "#0F172A",
                }}
              />
            </div>
          </div>
        </div>

        {/* Meal Preference Selector */}
        <div
          style={{
            padding: "0.875rem",
            borderRadius: 8,
            border: customizationConfig.enableMealPreference ? "1px solid #BFDBFE" : "1px solid #E2E8F0",
            backgroundColor: customizationConfig.enableMealPreference ? "#EFF6FF" : "#F8FAFC",
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
          }}
        >
          <label
            style={{
              display: "flex",
              alignItems: "center",
              gap: "0.5rem",
              fontSize: "0.8125rem",
              fontWeight: 700,
              color: "#0F172A",
              cursor: "pointer",
            }}
          >
            <input
              type="checkbox"
              checked={Boolean(customizationConfig.enableMealPreference)}
              onChange={(e) =>
                setCustomizationConfig({
                  ...customizationConfig,
                  enableMealPreference: e.target.checked,
                })
              }
            />
            <span>Dining &amp; Meal Selector</span>
          </label>
          <p style={{ margin: "0.5rem 0 0", fontSize: "0.72rem", color: "#64748B", lineHeight: 1.4 }}>
            Lets travellers pick Satvik vs. Regional Veg menu (Included). Untick if meals are not applicable.
          </p>
        </div>
      </div>

      {/* Optional Activity & VIP Pass Add-ons */}
      <div style={{ fontSize: "0.78rem", fontWeight: 700, color: "#475569", marginBottom: "0.5rem" }}>
        Optional Activity &amp; VIP Pass Add-ons (tick to offer on Customize Package)
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
        {addons.map((addon, idx) => (
          <div
            key={addon.id || idx}
            style={{
              display: "flex",
              alignItems: "center",
              gap: "0.75rem",
              padding: "0.625rem 0.75rem",
              borderRadius: 8,
              border: addon.enabled ? "1px solid #BFDBFE" : "1px solid #F1F5F9",
              backgroundColor: addon.enabled ? "#F8FAFC" : "#FAFAFA",
              opacity: addon.enabled ? 1 : 0.72,
            }}
          >
            <label style={{ display: "flex", alignItems: "center", gap: "0.4rem", cursor: "pointer", flexShrink: 0 }}>
              <input
                type="checkbox"
                checked={Boolean(addon.enabled)}
                onChange={() => toggleAddonEnabled(idx)}
              />
              <span style={{ fontSize: "0.72rem", fontWeight: 700, color: addon.enabled ? "#1D4ED8" : "#64748B" }}>
                {addon.enabled ? "Enabled" : "Disabled"}
              </span>
            </label>

            <input
              type="text"
              value={addon.label}
              placeholder="e.g., VIP Darshan Pass"
              onChange={(e) => updateAddonField(idx, "label", e.target.value)}
              style={{
                flex: 1,
                padding: "0.45rem 0.625rem",
                border: "1px solid #E2E8F0",
                borderRadius: 6,
                fontSize: "0.8rem",
                color: "#0F172A",
                backgroundColor: "#fff",
                outline: "none",
              }}
            />

            <div style={{ display: "flex", alignItems: "center", gap: "0.35rem", width: 145, flexShrink: 0 }}>
              <span style={{ fontSize: "0.78rem", fontWeight: 700, color: "#475569" }}>₹</span>
              <input
                type="number"
                min="0"
                value={addon.price}
                placeholder="1500"
                onChange={(e) => updateAddonField(idx, "price", Number(e.target.value) || 0)}
                style={{
                  width: "100%",
                  padding: "0.45rem 0.5rem",
                  border: "1px solid #E2E8F0",
                  borderRadius: 6,
                  fontSize: "0.8rem",
                  color: "#0F172A",
                  backgroundColor: "#fff",
                  outline: "none",
                }}
              />
              <span style={{ fontSize: "0.7rem", color: "#94A3B8", whiteSpace: "nowrap" }}>/pax</span>
            </div>

            <label
              title="Pre-ticked for customers by default"
              style={{ display: "flex", alignItems: "center", gap: "0.3rem", fontSize: "0.72rem", color: "#475569", cursor: "pointer", flexShrink: 0 }}
            >
              <input
                type="checkbox"
                disabled={!addon.enabled}
                checked={Boolean(addon.selected)}
                onChange={() => toggleAddonPreselected(idx)}
              />
              <span>Default On</span>
            </label>

            <button
              type="button"
              onClick={() => removeAddon(idx)}
              title="Remove add-on"
              style={{ background: "none", border: "none", color: "#EF4444", cursor: "pointer", padding: "0.2rem" }}
            >
              <span className="material-symbols-outlined" style={{ fontSize: 17 }}>delete</span>
            </button>
          </div>
        ))}
      </div>

      <button
        type="button"
        onClick={addCustomAddon}
        style={{
          marginTop: "0.75rem",
          width: "100%",
          padding: "0.55rem",
          border: "1.5px dashed #CBD5E1",
          borderRadius: 8,
          backgroundColor: "#fff",
          color: "#2563EB",
          fontSize: "0.8rem",
          fontWeight: 600,
          cursor: "pointer",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          gap: "0.35rem",
        }}
      >
        <span className="material-symbols-outlined" style={{ fontSize: 16 }}>add</span>
        Add Custom Add-on
      </button>
    </div>
  );
}
