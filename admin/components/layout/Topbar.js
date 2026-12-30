"use client";

import { useState, useRef, useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { adminFetch } from "../../lib/api";

const NOTIF_CLIENT_TTL_MS = 45 * 1000;
let cachedNotifState = { items: null, fetchedAt: 0 };
let inFlightNotifPromise = null;

function formatRelativeTime(isoString) {
  if (!isoString) return "";
  const diffMs = Date.now() - new Date(isoString).getTime();
  if (diffMs < 60000) return "Just now";
  const mins = Math.floor(diffMs / 60000);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

export default function Topbar({ onToggleSidebar }) {
  const router = useRouter();

  // Search state
  const [searchQuery, setSearchQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const searchRef = useRef(null);

  // Notification state (latest 3 real backend events)
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const notifRef = useRef(null);

  // Admin dropdown state
  const [profileOpen, setProfileOpen] = useState(false);
  const profileRef = useRef(null);
  const [currentUser, setCurrentUser] = useState(null);

  useEffect(() => {
    if (typeof window !== "undefined") {
      try {
        const stored = localStorage.getItem("admin_user");
        if (stored) {
          setCurrentUser(JSON.parse(stored));
        }
      } catch {}
    }
  }, []);

  useEffect(() => {
    let active = true;
    async function loadNotifications() {
      try {
        const now = Date.now();
        let items = null;

        if (cachedNotifState.items && now - cachedNotifState.fetchedAt < NOTIF_CLIENT_TTL_MS) {
          items = cachedNotifState.items;
        } else {
          if (!inFlightNotifPromise) {
            inFlightNotifPromise = adminFetch("/api/admin/dashboard/notifications")
              .then(async (res) => {
                if (!res.ok) return null;
                const json = await res.json();
                const list = Array.isArray(json?.data) ? json.data : [];
                cachedNotifState = { items: list, fetchedAt: Date.now() };
                return list;
              })
              .catch(() => null)
              .finally(() => {
                inFlightNotifPromise = null;
              });
          }
          items = await inFlightNotifPromise;
        }

        if (!active || !Array.isArray(items)) return;
        setNotifications(items);
        const seenAt = Number(localStorage.getItem("admin_notif_seen_at") || 0);
        const unread = items.filter((n) => new Date(n.createdAt).getTime() > seenAt).length;
        setUnreadCount(unread);
      } catch {}
    }
    loadNotifications();
    return () => { active = false; };
  }, []);

  const handleMarkAllRead = () => {
    setUnreadCount(0);
    if (typeof window !== "undefined") {
      localStorage.setItem("admin_notif_seen_at", String(Date.now()));
    }
  };

  // Close popovers on outside click
  useEffect(() => {
    function handleClickOutside(e) {
      if (notifRef.current && !notifRef.current.contains(e.target)) {
        setNotifOpen(false);
      }
      if (searchRef.current && !searchRef.current.contains(e.target)) {
        setSearchOpen(false);
      }
      if (profileRef.current && !profileRef.current.contains(e.target)) {
        setProfileOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    if (!searchQuery.trim()) return;
    const q = searchQuery.toLowerCase();
    setSearchOpen(false);
    if (q.includes("user") || q.includes("cust") || q.includes("passenger")) {
      router.push(`/users?search=${encodeURIComponent(searchQuery)}`);
    } else if (q.includes("bus") || q.includes("fleet")) {
      router.push(`/buses?search=${encodeURIComponent(searchQuery)}`);
    } else if (q.includes("route") || q.includes("stop")) {
      router.push(`/routes?search=${encodeURIComponent(searchQuery)}`);
    } else if (q.includes("trip") || q.includes("schedule")) {
      router.push(`/trips?search=${encodeURIComponent(searchQuery)}`);
    } else if (q.includes("pkg") || q.includes("tour") || q.includes("pack")) {
      router.push(`/packages?search=${encodeURIComponent(searchQuery)}`);
    } else {
      router.push(`/bookings?search=${encodeURIComponent(searchQuery)}`);
    }
  };

  return (
    <header style={{
      height: 64,
      backgroundColor: "#FFFFFF",
      borderBottom: "1px solid #E2E8F0",
      display: "flex",
      alignItems: "center",
      padding: "0 1.5rem",
      gap: "1rem",
      position: "sticky",
      top: 0,
      zIndex: 40,
      boxShadow: "0 1px 3px rgba(0,0,0,0.05)",
    }}>
      {/* Hamburger Toggle */}
      <button
        type="button"
        onClick={onToggleSidebar}
        aria-label="Toggle Navigation Sidebar"
        style={{
          background: "none", border: "none", cursor: "pointer",
          padding: 6, color: "#475569", display: "flex", borderRadius: 6,
          transition: "background-color 150ms",
        }}
        onMouseEnter={e => e.currentTarget.style.backgroundColor = "#F1F5F9"}
        onMouseLeave={e => e.currentTarget.style.backgroundColor = "transparent"}
      >
        <span className="material-symbols-outlined" style={{ fontSize: 24 }}>menu</span>
      </button>

      {/* Interactive Global Search */}
      <div ref={searchRef} style={{ flex: 1, maxWidth: 420, position: "relative" }}>
        <form onSubmit={handleSearchSubmit} style={{ margin: 0, position: "relative" }}>
          <span className="material-symbols-outlined" style={{
            position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)",
            fontSize: 18, color: "#94A3B8", pointerEvents: "none",
          }}>search</span>
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setSearchOpen(true);
            }}
            onFocus={() => setSearchOpen(true)}
            placeholder="Search bookings, users, routes, buses..."
            style={{
              width: "100%",
              paddingLeft: 36, paddingRight: 30, paddingTop: 8, paddingBottom: 8,
              border: "1px solid #E2E8F0",
              borderRadius: 8,
              fontSize: "0.8125rem",
              color: "#0F172A",
              backgroundColor: "#F8FAFC",
              outline: "none",
              boxSizing: "border-box",
              transition: "border-color 150ms, box-shadow 150ms",
            }}
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => { setSearchQuery(""); setSearchOpen(false); }}
              style={{
                position: "absolute", right: 8, top: "50%", transform: "translateY(-50%)",
                background: "none", border: "none", cursor: "pointer", color: "#94A3B8", padding: 2, display: "flex",
              }}
            >
              <span className="material-symbols-outlined" style={{ fontSize: 16 }}>close</span>
            </button>
          )}
        </form>

        {/* Quick Search Dropdown Suggestion */}
        {searchOpen && (
          <div style={{
            position: "absolute", top: "calc(100% + 6px)", left: 0, right: 0,
            backgroundColor: "#FFFFFF",
            borderRadius: 8,
            boxShadow: "0 10px 25px -5px rgba(0,0,0,0.1), 0 0 0 1px rgba(0,0,0,0.05)",
            border: "1px solid #E2E8F0",
            padding: "0.5rem 0",
            zIndex: 50,
          }}>
            <div style={{ padding: "0.375rem 0.875rem", fontSize: "0.6875rem", fontWeight: 700, color: "#94A3B8", textTransform: "uppercase", letterSpacing: "0.05em" }}>
              Quick Navigation
            </div>
            {[
              { label: "Bookings", href: "/bookings", icon: "confirmation_number" },
              { label: "Users & Customers", href: "/users", icon: "group" },
              { label: "Buses & Fleet", href: "/buses", icon: "directions_bus" },
              { label: "Routes & Stops", href: "/routes", icon: "route" },
              { label: "Trips & Schedules", href: "/trips", icon: "calendar_today" },
              { label: "Holiday Packages", href: "/packages", icon: "travel_explore" },
              { label: "Settings & Profile", href: "/settings", icon: "settings" },
            ].map(item => (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setSearchOpen(false)}
                style={{
                  display: "flex", alignItems: "center", gap: "0.625rem",
                  padding: "0.5rem 0.875rem",
                  color: "#334155",
                  fontSize: "0.8125rem",
                  textDecoration: "none",
                  transition: "background-color 120ms",
                }}
                onMouseEnter={e => e.currentTarget.style.backgroundColor = "#F8FAFC"}
                onMouseLeave={e => e.currentTarget.style.backgroundColor = "transparent"}
              >
                <span className="material-symbols-outlined" style={{ fontSize: 18, color: "#64748B" }}>{item.icon}</span>
                <span>{item.label}</span>
              </Link>
            ))}
          </div>
        )}
      </div>

      {/* Spacer */}
      <div style={{ flex: 1 }} />

      {/* Interactive Notification Bell */}
      <div ref={notifRef} style={{ position: "relative" }}>
        <button
          type="button"
          onClick={() => setNotifOpen(!notifOpen)}
          aria-label="View notifications"
          style={{
            background: "none", border: "none", cursor: "pointer",
            padding: 6, color: "#475569", display: "flex", borderRadius: 8,
            transition: "background-color 150ms",
          }}
          onMouseEnter={e => e.currentTarget.style.backgroundColor = "#F1F5F9"}
          onMouseLeave={e => e.currentTarget.style.backgroundColor = "transparent"}
        >
          <span className="material-symbols-outlined" style={{ fontSize: 22 }}>notifications</span>
        </button>
        {unreadCount > 0 && (
          <span style={{
            position: "absolute", top: 2, right: 2,
            width: 16, height: 16, borderRadius: "50%",
            backgroundColor: "#B91C1C", color: "#fff",
            fontSize: "0.625rem", fontWeight: 700,
            display: "flex", alignItems: "center", justifyContent: "center",
            lineHeight: 1, pointerEvents: "none",
          }}>{unreadCount}</span>
        )}

        {/* Notification Popover */}
        {notifOpen && (
          <div className="admin-notif-popover" style={{
            position: "absolute", top: "calc(100% + 8px)", right: -10,
            width: 320,
            backgroundColor: "#FFFFFF",
            borderRadius: 12,
            boxShadow: "0 15px 30px -5px rgba(0,0,0,0.15), 0 0 0 1px rgba(0,0,0,0.06)",
            border: "1px solid #E2E8F0",
            overflow: "hidden",
            zIndex: 50,
          }}>
            <div style={{
              display: "flex", alignItems: "center", justifyContent: "space-between",
              padding: "0.75rem 1rem", borderBottom: "1px solid #F1F5F9",
            }}>
              <span style={{ fontSize: "0.875rem", fontWeight: 700, color: "#0F172A" }}>Notifications</span>
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={handleMarkAllRead}
                  style={{
                    background: "none", border: "none",
                    color: "#B91C1C", fontSize: "0.75rem", fontWeight: 600,
                    cursor: "pointer", padding: 0,
                  }}
                >
                  Mark all as read
                </button>
              )}
            </div>

            <div style={{ maxHeight: 280, overflowY: "auto" }}>
              {notifications.length === 0 ? (
                <div style={{ padding: "1.25rem 1rem", textAlign: "center", fontSize: "0.75rem", color: "#94A3B8" }}>
                  No recent activity yet.
                </div>
              ) : notifications.map((n) => (
                <div
                  key={n.id}
                  onClick={() => {
                    setNotifOpen(false);
                    if (n.href) router.push(n.href);
                  }}
                  style={{
                    display: "flex", alignItems: "flex-start", gap: "0.625rem",
                    padding: "0.75rem 1rem",
                    borderBottom: "1px solid #F8FAFC",
                    cursor: "pointer",
                    transition: "background-color 120ms",
                  }}
                  onMouseEnter={e => e.currentTarget.style.backgroundColor = "#F8FAFC"}
                  onMouseLeave={e => e.currentTarget.style.backgroundColor = "transparent"}
                >
                  <div style={{
                    width: 30, height: 30, borderRadius: "50%",
                    backgroundColor: n.color + "15",
                    display: "flex", alignItems: "center", justifyContent: "center",
                    flexShrink: 0, marginTop: 2,
                  }}>
                    <span className="material-symbols-outlined" style={{ fontSize: 16, color: n.color }}>{n.icon}</span>
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: "0.8125rem", fontWeight: 600, color: "#0F172A" }}>{n.title}</div>
                    <div style={{ fontSize: "0.75rem", color: "#64748B", marginTop: 1 }}>{n.desc}</div>
                    <div style={{ fontSize: "0.6875rem", color: "#94A3B8", marginTop: 4 }}>{formatRelativeTime(n.createdAt)}</div>
                  </div>
                </div>
              ))}
            </div>

            <Link
              href="/dashboard"
              onClick={() => setNotifOpen(false)}
              style={{
                display: "block", textAlign: "center", padding: "0.625rem",
                backgroundColor: "#F8FAFC", color: "#B91C1C",
                fontSize: "0.75rem", fontWeight: 600, textDecoration: "none",
                borderTop: "1px solid #F1F5F9",
              }}
            >
              View Activity Dashboard
            </Link>
          </div>
        )}
      </div>

      {/* Divider */}
      <div style={{ width: 1, height: 28, backgroundColor: "#E2E8F0" }} />

      {/* ── Admin profile: Click redirects to /settings ────────── */}
      <div ref={profileRef} style={{ position: "relative" }}>
        <Link
          href="/settings"
          title="Go to Settings & Profile"
          style={{
            display: "flex",
            alignItems: "center",
            gap: "0.625rem",
            textDecoration: "none",
            padding: "0.35rem 0.5rem",
            borderRadius: 8,
            transition: "background-color 150ms",
          }}
          onMouseEnter={e => e.currentTarget.style.backgroundColor = "#F8FAFC"}
          onMouseLeave={e => e.currentTarget.style.backgroundColor = "transparent"}
        >
          {/* Avatar Icon */}
          <div style={{
            width: 34, height: 34, borderRadius: "50%",
            background: currentUser?.role === "SUPER_ADMIN"
              ? "linear-gradient(135deg, #D97706, #B45309)"
              : "linear-gradient(135deg, #B91C1C, #991B1B)",
            display: "flex", alignItems: "center", justifyContent: "center",
            flexShrink: 0,
            boxShadow: currentUser?.role === "SUPER_ADMIN"
              ? "0 2px 5px rgba(217, 119, 6, 0.3)"
              : "0 2px 4px rgba(185, 28, 28, 0.2)",
          }}>
            <span className="material-symbols-outlined" style={{ fontSize: 18, color: "#fff" }}>
              {currentUser?.role === "SUPER_ADMIN" ? "shield_person" : "person"}
            </span>
          </div>

          <div>
            <div style={{ fontSize: "0.8125rem", fontWeight: 700, color: "#0F172A", lineHeight: 1.2 }}>
              {currentUser?.name || "Admin"}
            </div>
            <div style={{
              fontSize: "0.65rem",
              fontWeight: 600,
              color: currentUser?.role === "SUPER_ADMIN" ? "#B45309" : "#64748B",
              lineHeight: 1.2,
              display: "flex",
              alignItems: "center",
              gap: 2,
            }}>
              {currentUser?.role === "SUPER_ADMIN" ? "★ Super Admin" : "Admin"}
            </div>
          </div>

          <span
            className="material-symbols-outlined"
            style={{ fontSize: 18, color: "#94A3B8", transition: "transform 150ms" }}
          >
            settings
          </span>
        </Link>
      </div>

      {/* Logout Button */}
      <button
        type="button"
        onClick={() => {
          if (typeof window !== "undefined") {
            localStorage.removeItem("admin_token");
            localStorage.removeItem("admin_user");
            window.location.href = "/login";
          }
        }}
        title="Sign Out of Admin"
        style={{
          display: "flex",
          alignItems: "center",
          gap: "0.35rem",
          backgroundColor: "#FEF2F2",
          border: "1px solid #FECACA",
          color: "#DC2626",
          padding: "0.4rem 0.75rem",
          borderRadius: 8,
          fontSize: "0.75rem",
          fontWeight: 600,
          cursor: "pointer",
          transition: "all 150ms",
        }}
      >
        <span className="material-symbols-outlined" style={{ fontSize: 16 }}>logout</span>
        <span>Logout</span>
      </button>
    </header>
  );
}
