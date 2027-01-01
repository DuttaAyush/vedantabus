"use client";

import { useState, useEffect } from "react";

const STYLES = {
  success: {
    bg: "#0F172A",
    border: "#16A34A",
    icon: "check_circle",
    iconColor: "#4ADE80",
  },
  error: {
    bg: "#7F1D1D",
    border: "#EF4444",
    icon: "error",
    iconColor: "#FCA5A5",
  },
  info: {
    bg: "#1E293B",
    border: "#3B82F6",
    icon: "info",
    iconColor: "#93C5FD",
  },
};

export default function AdminToastHost() {
  const [toasts, setToasts] = useState([]);

  useEffect(() => {
    const onToast = (event) => {
      const detail = event?.detail;
      if (!detail?.message) return;
      const item = {
        id: detail.id || `${Date.now()}`,
        message: detail.message,
        type: detail.type || "success",
      };
      setToasts((prev) => [...prev.slice(-2), item]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== item.id));
      }, 3500);
    };

    window.addEventListener("admin:toast", onToast);
    return () => window.removeEventListener("admin:toast", onToast);
  }, []);

  if (toasts.length === 0) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      style={{
        position: "fixed",
        bottom: "1.25rem",
        right: "1.25rem",
        zIndex: 99999,
        display: "flex",
        flexDirection: "column",
        gap: "0.5rem",
        maxWidth: "min(380px, calc(100vw - 2rem))",
      }}
    >
      {toasts.map((t) => {
        const s = STYLES[t.type] || STYLES.success;
        return (
          <div
            key={t.id}
            style={{
              display: "flex",
              alignItems: "center",
              gap: "0.625rem",
              padding: "0.75rem 1rem",
              borderRadius: 10,
              backgroundColor: s.bg,
              color: "#FFFFFF",
              borderLeft: `4px solid ${s.border}`,
              boxShadow: "0 12px 28px -6px rgba(15, 23, 42, 0.35)",
              fontSize: "0.8125rem",
              fontWeight: 600,
              lineHeight: 1.35,
            }}
          >
            <span
              className="material-symbols-outlined"
              style={{ fontSize: 18, color: s.iconColor, flexShrink: 0 }}
            >
              {s.icon}
            </span>
            <span style={{ flex: 1 }}>{t.message}</span>
            <button
              type="button"
              aria-label="Dismiss notification"
              onClick={() => setToasts((prev) => prev.filter((item) => item.id !== t.id))}
              style={{
                background: "none",
                border: "none",
                color: "#CBD5E1",
                cursor: "pointer",
                padding: 2,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <span className="material-symbols-outlined" style={{ fontSize: 16 }}>close</span>
            </button>
          </div>
        );
      })}
    </div>
  );
}
