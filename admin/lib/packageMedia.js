/**
 * Shared helpers for admin package cover image preview & FormData submission.
 */

const FRONTEND_BASE_URL = (process.env.NEXT_PUBLIC_FRONTEND_URL || "http://localhost:3000").replace(/\/+$/, "");

export const DEFAULT_CATEGORY_IMAGES = {
  Spiritual: "/images/yatra_all_india_spiritual_darshan_bus_tickets_holiday_packages_10.jpg",
  Domestic: "/images/yatra_india_local_holiday_travel_packages_1.jpg",
  International: "/images/yatra_international_holiday_travel_packages_1.jpg",
};

export function getDefaultCategoryImage(category) {
  return DEFAULT_CATEGORY_IMAGES[category] || DEFAULT_CATEGORY_IMAGES.Domestic;
}

export const DEFAULT_CUSTOMIZATION_CONFIG = {
  enableHotelUpgrades: true,
  hotel4StarRate: 4500,
  hotel5StarRate: 9500,
  enableTransportUpgrades: true,
  sedanRate: 5000,
  suvRate: 8000,
  enableMealPreference: true,
};

export const DEFAULT_PACKAGE_ADDONS = [
  { id: "vip-darshan-pass", label: "VIP Darshan Pass", price: 1500, enabled: false, selected: false },
  { id: "special-meal-upgrade", label: "Special Satvik / Jain Meal Upgrade", price: 800, enabled: false, selected: false },
  { id: "helicopter-palki-assist", label: "Helicopter / Palki / Pony Assist", price: 5500, enabled: false, selected: false },
  { id: "airport-station-pickup", label: "Airport / Railway Station Pickup & Drop", price: 1200, enabled: false, selected: false },
  { id: "dedicated-guide-purohit", label: "Dedicated Tour Guide / Purohit", price: 1000, enabled: false, selected: false },
];

export function mergePackageAddons(existingAddons) {
  const existing = Array.isArray(existingAddons) ? existingAddons : [];
  const byId = new Map(existing.map((a) => [String(a.id || a.label), a]));
  const merged = DEFAULT_PACKAGE_ADDONS.map((preset) => {
    const match = byId.get(preset.id) || existing.find((e) => e.label === preset.label);
    if (match) {
      byId.delete(String(match.id || match.label));
      return {
        id: match.id || preset.id,
        label: match.label || preset.label,
        price: Number(match.price ?? preset.price) || 0,
        enabled: true,
        selected: Boolean(match.selected),
      };
    }
    return { ...preset };
  });
  for (const extra of byId.values()) {
    merged.push({
      id: extra.id || `addon-${merged.length + 1}`,
      label: extra.label || "",
      price: Number(extra.price ?? 0) || 0,
      enabled: extra.enabled !== false,
      selected: Boolean(extra.selected),
    });
  }
  return merged;
}

export function getPreviewImageUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== "string") return "";
  const trimmed = rawUrl.trim();
  if (!trimmed) return "";

  if (trimmed.startsWith("/images/")) {
    return `${FRONTEND_BASE_URL}${trimmed}`;
  }

  try {
    const u = new URL(trimmed);
    const host = u.hostname.toLowerCase();
    if (host.includes("drive.google.com") || host.includes("googleusercontent.com")) {
      const fileMatch = u.pathname.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
      const lhMatch = u.pathname.match(/\/d\/([a-zA-Z0-9_-]+)/);
      const id = fileMatch?.[1] || lhMatch?.[1] || u.searchParams.get("id");
      if (id) {
        return `https://drive.google.com/thumbnail?id=${id}&sz=w1200`;
      }
    }
  } catch {
    // Allow relative /images/... or /uploads/... paths
  }

  return trimmed;
}

export function buildPackageFormData({
  title,
  category,
  pricePerPerson,
  durationDays,
  isActive,
  itinerary,
  coverFile,
  imageUrl,
}) {
  const fd = new FormData();
  fd.append("title", String(title || "").trim());
  fd.append("category", category);
  fd.append("pricePerPerson", String(pricePerPerson));
  fd.append("durationDays", String(durationDays));
  fd.append("isActive", String(Boolean(isActive)));
  fd.append("itinerary", JSON.stringify(itinerary || {}));
  if (coverFile) {
    fd.append("coverImage", coverFile);
  } else if (typeof imageUrl === "string" && imageUrl.trim()) {
    fd.append("imageUrl", imageUrl.trim());
  }
  return fd;
}
