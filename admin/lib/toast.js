"use client";

export function showAdminToast(message, type) {
  if (typeof window === "undefined" || !message) return;
  const text = String(message).trim();
  if (!text) return;

  let resolvedType = type;
  if (!resolvedType) {
    const lower = text.toLowerCase();
    if (
      lower.includes("fail") ||
      lower.includes("error") ||
      lower.includes("unable") ||
      lower.includes("cannot") ||
      lower.includes("busy") ||
      lower.includes("denied")
    ) {
      resolvedType = "error";
    } else {
      resolvedType = "success";
    }
  }

  window.dispatchEvent(
    new CustomEvent("admin:toast", {
      detail: {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        message: text,
        type: resolvedType,
      },
    })
  );
}
