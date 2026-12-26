import Link from "next/link";

export const metadata = {
  title: "404 — Page Not Found | VedantaBus Admin",
  robots: { index: false, follow: false },
};

export default function AdminNotFound() {
  return (
    <main
      style={{
        minHeight: "100vh",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: "#F8FAFC",
        padding: "1.5rem",
      }}
    >
      <div
        style={{
          maxWidth: 440,
          width: "100%",
          background: "#FFFFFF",
          borderRadius: 16,
          border: "1px solid #E2E8F0",
          padding: "2rem",
          textAlign: "center",
          boxShadow: "0 4px 16px rgba(15, 23, 42, 0.06)",
        }}
      >
        <div
          style={{
            width: 52,
            height: 52,
            borderRadius: 12,
            margin: "0 auto 1rem",
            backgroundColor: "#FEF2F2",
            color: "#B91C1C",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <span className="material-symbols-outlined" style={{ fontSize: 28 }}>error_outline</span>
        </div>
        <h1 style={{ fontSize: "1.25rem", fontWeight: 700, color: "#0F172A", margin: "0 0 0.5rem" }}>
          Admin Page Not Found (404)
        </h1>
        <p style={{ fontSize: "0.875rem", color: "#64748B", margin: "0 0 1.5rem" }}>
          The requested admin view does not exist or has moved.
        </p>
        <Link
          href="/dashboard"
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "0.375rem",
            padding: "0.625rem 1.25rem",
            borderRadius: 8,
            backgroundColor: "#B91C1C",
            color: "#FFFFFF",
            fontSize: "0.8125rem",
            fontWeight: 600,
            textDecoration: "none",
          }}
        >
          <span className="material-symbols-outlined" style={{ fontSize: 16 }}>home</span>
          Return to Dashboard
        </Link>
      </div>
    </main>
  );
}
