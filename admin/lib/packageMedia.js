/**
 * Shared helpers for admin package cover image preview & FormData submission.
 */

const FRONTEND_BASE_URL = (process.env.NEXT_PUBLIC_FRONTEND_URL || "http://localhost:3000").replace(/\/+$/, "");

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
