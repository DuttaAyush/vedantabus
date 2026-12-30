"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { adminFetch } from "@/lib/api";

// Only this exact email (or a backend-returned role===SUPER_ADMIN) gets super admin access.
// All other admin accounts get the ADMIN role.
const SUPER_ADMIN_EMAIL = "superadmin@vedantabus.co.in";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [otp, setOtp] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [step, setStep] = useState("credentials"); // "credentials" | "otp" | "forgot-email" | "forgot-reset"
  const [otpSentMessage, setOtpSentMessage] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  const [otpCooldown, setOtpCooldown] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let interval;
    if (otpCooldown > 0) {
      interval = setInterval(() => {
        setOtpCooldown((prev) => (prev > 0 ? prev - 1 : 0));
      }, 1000);
    }
    return () => clearInterval(interval);
  }, [otpCooldown]);

  const requestAdminOtp = async () => {
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !password) {
      setError("Please enter your admin email and password.");
      return;
    }

    setLoading(true);
    setError("");
    setSuccessMessage("");
    try {
      const res = await adminFetch("/api/auth/admin/request-otp", {
        method: "POST",
        body: JSON.stringify({ email: cleanEmail, password }),
      });
      const data = await res.json();

      if (res.ok && data.success) {
        setStep("otp");
        setOtpCooldown(20);
        setOtpSentMessage("OTP sent successfully on mail.");
      } else {
        setError(data.message || "Invalid credentials. Please check your email and password.");
      }
    } catch {
      setError("Could not reach the server. Please check your connection and try again.");
    } finally {
      setLoading(false);
    }
  };

  const requestResetOtp = async () => {
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail) {
      setError("Please enter your admin email.");
      return;
    }

    setLoading(true);
    setError("");
    setSuccessMessage("");
    try {
      const res = await adminFetch("/api/auth/admin/forgot-password", {
        method: "POST",
        body: JSON.stringify({ email: cleanEmail }),
      });
      const data = await res.json();

      if (res.ok && data.success) {
        setStep("forgot-reset");
        setOtpCooldown(20);
        setOtpSentMessage(data.message || "OTP sent successfully on mail.");
      } else {
        setError(data.message || "Failed to send reset OTP.");
      }
    } catch {
      setError("Could not reach the server. Please check your connection and try again.");
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e) => {
    if (e) e.preventDefault();
    if (step === "credentials") {
      await requestAdminOtp();
      return;
    }

    if (step === "forgot-email") {
      await requestResetOtp();
      return;
    }

    if (step === "forgot-reset") {
      const cleanEmail = email.trim().toLowerCase();
      if (!otp.trim() || otp.trim().length !== 6) {
        setError("Please enter the 6-digit reset OTP.");
        return;
      }
      if (!newPassword || newPassword.length < 8) {
        setError("New password must be at least 8 characters.");
        return;
      }
      if (newPassword !== confirmPassword) {
        setError("Passwords do not match.");
        return;
      }

      setLoading(true);
      setError("");
      setSuccessMessage("");
      try {
        const res = await adminFetch("/api/auth/admin/reset-password", {
          method: "POST",
          body: JSON.stringify({
            email: cleanEmail,
            otp: otp.trim(),
            newPassword,
          }),
        });
        const data = await res.json();

        if (res.ok && data.success) {
          setStep("credentials");
          setPassword("");
          setOtp("");
          setNewPassword("");
          setConfirmPassword("");
          setOtpSentMessage("");
          setSuccessMessage(data.message || "Password reset successfully. Please sign in with your new password.");
        } else {
          setError(data.message || "Invalid or expired reset OTP. Please try again.");
        }
      } catch {
        setError("Could not reach the server. Please check your connection and try again.");
      } finally {
        setLoading(false);
      }
      return;
    }

    const cleanEmail = email.trim().toLowerCase();
    if (!otp.trim() || otp.trim().length !== 6) {
      setError("Please enter the 6-digit OTP.");
      return;
    }

    setLoading(true);
    setError("");

    try {
      const res = await adminFetch("/api/auth/admin/verify-otp", {
        method: "POST",
        body: JSON.stringify({ email: cleanEmail, password, otp: otp.trim() }),
      });
      const data = await res.json();

      if (res.ok && data.success) {
        if (typeof window !== "undefined") {
          const userObj = data.data?.user || data.user;

          // Only the designated superadmin email or an explicit SUPER_ADMIN role gets super access
          const isSuper =
            userObj.role === "SUPER_ADMIN" ||
            cleanEmail === SUPER_ADMIN_EMAIL;

          const finalUser = {
            ...userObj,
            role: isSuper ? "SUPER_ADMIN" : "ADMIN",
            name: userObj.name || (isSuper ? "Super Admin" : "Operations Admin"),
          };

          const tokenVal = data.data?.accessToken || data.accessToken;
          localStorage.setItem("admin_token", tokenVal);
          localStorage.setItem("admin_user", JSON.stringify(finalUser));
        }
        router.push("/dashboard");
      } else {
        setError(data.message || "Invalid or expired OTP. Please try again.");
      }
    } catch {
      setError("Could not reach the server. Please check your connection and try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      style={{
        minHeight: "100vh",
        backgroundColor: "#0B1120",
        backgroundImage: "radial-gradient(ellipse at top, #1E293B, #0B1120)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "1.5rem",
      }}
    >
      <div
        style={{
          width: "100%",
          maxWidth: 420,
          background: "#FFFFFF",
          borderRadius: 16,
          boxShadow:
            "0 20px 40px -10px rgba(0,0,0,0.3), 0 0 0 1px rgba(255,255,255,0.1)",
          padding: "2.25rem 2rem",
        }}
      >
        {/* Header */}
        <div style={{ textAlign: "center", marginBottom: "1.75rem" }}>
          <div
            style={{
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              width: 56,
              height: 56,
              borderRadius: 14,
              backgroundColor: "#FEF2F2",
              color: "#B91C1C",
              marginBottom: "0.875rem",
              boxShadow: "0 4px 10px rgba(185, 28, 28, 0.15)",
            }}
          >
            <span className="material-symbols-outlined" style={{ fontSize: 30 }}>
              shield_person
            </span>
          </div>

          <h1
            style={{
              fontFamily: "var(--font-inter, 'Inter', sans-serif)",
              fontSize: "1.625rem",
              fontWeight: 800,
              color: "#0F172A",
              lineHeight: 1.2,
              margin: 0,
            }}
          >
            VedantaBus Admin
          </h1>
          <p style={{ color: "#64748B", fontSize: "0.875rem", marginTop: 6, lineHeight: 1.4 }}>
            Sign in to access management controls &amp; platform settings
          </p>
        </div>

        {/* Success Banner */}
        {successMessage && (
          <div
            style={{
              backgroundColor: "#F0FDF4",
              border: "1px solid #86EFAC",
              color: "#166534",
              padding: "0.75rem 1rem",
              borderRadius: 8,
              fontSize: "0.8125rem",
              marginBottom: "1.25rem",
              display: "flex",
              alignItems: "center",
              gap: "0.5rem",
            }}
          >
            <span
              className="material-symbols-outlined"
              style={{ fontSize: 18, color: "#16A34A" }}
            >
              check_circle
            </span>
            <span>{successMessage}</span>
          </div>
        )}

        {/* Error Banner */}
        {error && (
          <div
            style={{
              backgroundColor: "#FEF2F2",
              border: "1px solid #FCA5A5",
              color: "#991B1B",
              padding: "0.75rem 1rem",
              borderRadius: 8,
              fontSize: "0.8125rem",
              marginBottom: "1.25rem",
              display: "flex",
              alignItems: "center",
              gap: "0.5rem",
            }}
          >
            <span
              className="material-symbols-outlined"
              style={{ fontSize: 18, color: "#DC2626" }}
            >
              error
            </span>
            <span>{error}</span>
          </div>
        )}

        {/* Login Form */}
        <form
          onSubmit={handleSubmit}
          style={{ display: "flex", flexDirection: "column", gap: "1.125rem" }}
        >
          {step === "credentials" ? (
            <>
              {/* Email */}
              <div>
                <label
                  style={{
                    display: "block",
                    fontSize: "0.8125rem",
                    fontWeight: 600,
                    color: "#334155",
                    marginBottom: 6,
                  }}
                >
                  Admin Email
                </label>
                <div style={{ position: "relative" }}>
                  <span
                    className="material-symbols-outlined"
                    style={{
                      position: "absolute",
                      left: 12,
                      top: "50%",
                      transform: "translateY(-50%)",
                      fontSize: 18,
                      color: "#94A3B8",
                      pointerEvents: "none",
                    }}
                  >
                    mail
                  </span>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="Enter your admin email"
                    required
                    style={{
                      width: "100%",
                      paddingLeft: 38,
                      paddingRight: 12,
                      paddingTop: 10,
                      paddingBottom: 10,
                      border: "1px solid #CBD5E1",
                      borderRadius: 8,
                      fontSize: "0.875rem",
                      color: "#0F172A",
                      outline: "none",
                      boxSizing: "border-box",
                      transition: "border-color 150ms",
                    }}
                    onFocus={(e) => (e.target.style.borderColor = "#B91C1C")}
                    onBlur={(e) => (e.target.style.borderColor = "#CBD5E1")}
                  />
                </div>
              </div>

              {/* Password */}
              <div>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 6 }}>
                  <label
                    style={{
                      fontSize: "0.8125rem",
                      fontWeight: 600,
                      color: "#334155",
                    }}
                  >
                    Password
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setStep("forgot-email");
                      setOtp("");
                      setNewPassword("");
                      setConfirmPassword("");
                      setOtpSentMessage("");
                      setError("");
                      setSuccessMessage("");
                    }}
                    style={{
                      background: "none",
                      border: "none",
                      padding: 0,
                      fontSize: "0.75rem",
                      fontWeight: 600,
                      color: "#B91C1C",
                      cursor: "pointer",
                    }}
                  >
                    Forgot password?
                  </button>
                </div>
                <div style={{ position: "relative" }}>
                  <span
                    className="material-symbols-outlined"
                    style={{
                      position: "absolute",
                      left: 12,
                      top: "50%",
                      transform: "translateY(-50%)",
                      fontSize: 18,
                      color: "#94A3B8",
                      pointerEvents: "none",
                    }}
                  >
                    lock
                  </span>
                  <input
                    type={showPassword ? "text" : "password"}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    required
                    style={{
                      width: "100%",
                      paddingLeft: 38,
                      paddingRight: 38,
                      paddingTop: 10,
                      paddingBottom: 10,
                      border: "1px solid #CBD5E1",
                      borderRadius: 8,
                      fontSize: "0.875rem",
                      color: "#0F172A",
                      outline: "none",
                      boxSizing: "border-box",
                      transition: "border-color 150ms",
                    }}
                    onFocus={(e) => (e.target.style.borderColor = "#B91C1C")}
                    onBlur={(e) => (e.target.style.borderColor = "#CBD5E1")}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    style={{
                      position: "absolute",
                      right: 10,
                      top: "50%",
                      transform: "translateY(-50%)",
                      background: "none",
                      border: "none",
                      padding: 2,
                      cursor: "pointer",
                      color: "#64748B",
                      display: "flex",
                      alignItems: "center",
                    }}
                  >
                    <span className="material-symbols-outlined" style={{ fontSize: 18 }}>
                      {showPassword ? "visibility_off" : "visibility"}
                    </span>
                  </button>
                </div>
              </div>
            </>
          ) : step === "forgot-email" ? (
            <div>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 6 }}>
                <label
                  style={{
                    fontSize: "0.8125rem",
                    fontWeight: 600,
                    color: "#334155",
                  }}
                >
                  Reset Password — Admin Email
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setStep("credentials");
                    setError("");
                    setOtpSentMessage("");
                  }}
                  style={{
                    background: "none",
                    border: "none",
                    padding: 0,
                    fontSize: "0.75rem",
                    fontWeight: 600,
                    color: "#B91C1C",
                    cursor: "pointer",
                  }}
                >
                  Back to Sign In
                </button>
              </div>
              <div style={{ position: "relative" }}>
                <span
                  className="material-symbols-outlined"
                  style={{
                    position: "absolute",
                    left: 12,
                    top: "50%",
                    transform: "translateY(-50%)",
                    fontSize: 18,
                    color: "#94A3B8",
                    pointerEvents: "none",
                  }}
                >
                  mail
                </span>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Enter your admin email"
                  required
                  autoFocus
                  style={{
                    width: "100%",
                    paddingLeft: 38,
                    paddingRight: 12,
                    paddingTop: 10,
                    paddingBottom: 10,
                    border: "1px solid #CBD5E1",
                    borderRadius: 8,
                    fontSize: "0.875rem",
                    color: "#0F172A",
                    outline: "none",
                    boxSizing: "border-box",
                    transition: "border-color 150ms",
                  }}
                  onFocus={(e) => (e.target.style.borderColor = "#B91C1C")}
                  onBlur={(e) => (e.target.style.borderColor = "#CBD5E1")}
                />
              </div>
              <p style={{ color: "#64748B", fontSize: "0.75rem", marginTop: 8, lineHeight: 1.4 }}>
                We will send a 6-digit password reset OTP to your registered admin email.
              </p>
            </div>
          ) : step === "forgot-reset" ? (
            <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
              <div>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 6 }}>
                  <label
                    style={{
                      fontSize: "0.8125rem",
                      fontWeight: 600,
                      color: "#334155",
                    }}
                  >
                    Reset OTP
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setStep("credentials");
                      setOtp("");
                      setNewPassword("");
                      setConfirmPassword("");
                      setOtpSentMessage("");
                      setError("");
                    }}
                    style={{
                      background: "none",
                      border: "none",
                      padding: 0,
                      fontSize: "0.75rem",
                      fontWeight: 600,
                      color: "#B91C1C",
                      cursor: "pointer",
                    }}
                  >
                    Back to Sign In
                  </button>
                </div>
                <div style={{ position: "relative" }}>
                  <span
                    className="material-symbols-outlined"
                    style={{
                      position: "absolute",
                      left: 12,
                      top: "50%",
                      transform: "translateY(-50%)",
                      fontSize: 18,
                      color: "#94A3B8",
                      pointerEvents: "none",
                    }}
                  >
                    pin
                  </span>
                  <input
                    type="text"
                    maxLength={6}
                    value={otp}
                    onChange={(e) => setOtp(e.target.value.replace(/\D/g, ""))}
                    placeholder="Enter 6-digit OTP"
                    required
                    autoFocus
                    style={{
                      width: "100%",
                      paddingLeft: 38,
                      paddingRight: 12,
                      paddingTop: 10,
                      paddingBottom: 10,
                      border: "1px solid #CBD5E1",
                      borderRadius: 8,
                      fontSize: "0.875rem",
                      color: "#0F172A",
                      outline: "none",
                      boxSizing: "border-box",
                      letterSpacing: "0.15em",
                      transition: "border-color 150ms",
                    }}
                    onFocus={(e) => (e.target.style.borderColor = "#B91C1C")}
                    onBlur={(e) => (e.target.style.borderColor = "#CBD5E1")}
                  />
                </div>
                {otpSentMessage && (
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      marginTop: 8,
                      fontSize: "0.75rem",
                      fontWeight: 600,
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 6, color: "#16A34A" }}>
                      <span className="material-symbols-outlined" style={{ fontSize: 16 }}>
                        check_circle
                      </span>
                      <span>{otpSentMessage}</span>
                    </div>
                    <button
                      type="button"
                      disabled={otpCooldown > 0 || loading}
                      onClick={requestResetOtp}
                      style={{
                        background: "none",
                        border: "none",
                        padding: 0,
                        fontSize: "0.75rem",
                        fontWeight: 600,
                        color: otpCooldown > 0 ? "#94A3B8" : "#B91C1C",
                        cursor: otpCooldown > 0 ? "not-allowed" : "pointer",
                        textDecoration: otpCooldown > 0 ? "none" : "underline",
                      }}
                    >
                      {otpCooldown > 0 ? `Resend in ${otpCooldown}s` : "Resend OTP"}
                    </button>
                  </div>
                )}
              </div>

              <div>
                <label
                  style={{
                    display: "block",
                    fontSize: "0.8125rem",
                    fontWeight: 600,
                    color: "#334155",
                    marginBottom: 6,
                  }}
                >
                  New Password
                </label>
                <div style={{ position: "relative" }}>
                  <span
                    className="material-symbols-outlined"
                    style={{
                      position: "absolute",
                      left: 12,
                      top: "50%",
                      transform: "translateY(-50%)",
                      fontSize: 18,
                      color: "#94A3B8",
                      pointerEvents: "none",
                    }}
                  >
                    lock
                  </span>
                  <input
                    type={showNewPassword ? "text" : "password"}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="At least 8 characters"
                    required
                    style={{
                      width: "100%",
                      paddingLeft: 38,
                      paddingRight: 38,
                      paddingTop: 10,
                      paddingBottom: 10,
                      border: "1px solid #CBD5E1",
                      borderRadius: 8,
                      fontSize: "0.875rem",
                      color: "#0F172A",
                      outline: "none",
                      boxSizing: "border-box",
                      transition: "border-color 150ms",
                    }}
                    onFocus={(e) => (e.target.style.borderColor = "#B91C1C")}
                    onBlur={(e) => (e.target.style.borderColor = "#CBD5E1")}
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPassword((prev) => !prev)}
                    aria-label={showNewPassword ? "Hide new password" : "Show new password"}
                    style={{
                      position: "absolute",
                      right: 10,
                      top: "50%",
                      transform: "translateY(-50%)",
                      background: "none",
                      border: "none",
                      padding: 2,
                      cursor: "pointer",
                      color: "#64748B",
                      display: "flex",
                      alignItems: "center",
                    }}
                  >
                    <span className="material-symbols-outlined" style={{ fontSize: 18 }}>
                      {showNewPassword ? "visibility_off" : "visibility"}
                    </span>
                  </button>
                </div>
              </div>

              <div>
                <label
                  style={{
                    display: "block",
                    fontSize: "0.8125rem",
                    fontWeight: 600,
                    color: "#334155",
                    marginBottom: 6,
                  }}
                >
                  Confirm New Password
                </label>
                <div style={{ position: "relative" }}>
                  <span
                    className="material-symbols-outlined"
                    style={{
                      position: "absolute",
                      left: 12,
                      top: "50%",
                      transform: "translateY(-50%)",
                      fontSize: 18,
                      color: "#94A3B8",
                      pointerEvents: "none",
                    }}
                  >
                    lock_reset
                  </span>
                  <input
                    type={showConfirmPassword ? "text" : "password"}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter new password"
                    required
                    style={{
                      width: "100%",
                      paddingLeft: 38,
                      paddingRight: 38,
                      paddingTop: 10,
                      paddingBottom: 10,
                      border: "1px solid #CBD5E1",
                      borderRadius: 8,
                      fontSize: "0.875rem",
                      color: "#0F172A",
                      outline: "none",
                      boxSizing: "border-box",
                      transition: "border-color 150ms",
                    }}
                    onFocus={(e) => (e.target.style.borderColor = "#B91C1C")}
                    onBlur={(e) => (e.target.style.borderColor = "#CBD5E1")}
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword((prev) => !prev)}
                    aria-label={showConfirmPassword ? "Hide confirm password" : "Show confirm password"}
                    style={{
                      position: "absolute",
                      right: 10,
                      top: "50%",
                      transform: "translateY(-50%)",
                      background: "none",
                      border: "none",
                      padding: 2,
                      cursor: "pointer",
                      color: "#64748B",
                      display: "flex",
                      alignItems: "center",
                    }}
                  >
                    <span className="material-symbols-outlined" style={{ fontSize: 18 }}>
                      {showConfirmPassword ? "visibility_off" : "visibility"}
                    </span>
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 6 }}>
                <label
                  style={{
                    fontSize: "0.8125rem",
                    fontWeight: 600,
                    color: "#334155",
                  }}
                >
                  Verification OTP
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setStep("credentials");
                    setOtp("");
                    setOtpSentMessage("");
                    setError("");
                  }}
                  style={{
                    background: "none",
                    border: "none",
                    padding: 0,
                    fontSize: "0.75rem",
                    fontWeight: 600,
                    color: "#B91C1C",
                    cursor: "pointer",
                  }}
                >
                  Change Email / Password
                </button>
              </div>
              <div style={{ position: "relative" }}>
                <span
                  className="material-symbols-outlined"
                  style={{
                    position: "absolute",
                    left: 12,
                    top: "50%",
                    transform: "translateY(-50%)",
                    fontSize: 18,
                    color: "#94A3B8",
                    pointerEvents: "none",
                  }}
                >
                  pin
                </span>
                <input
                  type="text"
                  maxLength={6}
                  value={otp}
                  onChange={(e) => setOtp(e.target.value.replace(/\D/g, ""))}
                  placeholder="Enter 6-digit OTP"
                  required
                  autoFocus
                  style={{
                    width: "100%",
                    paddingLeft: 38,
                    paddingRight: 12,
                    paddingTop: 10,
                    paddingBottom: 10,
                    border: "1px solid #CBD5E1",
                    borderRadius: 8,
                    fontSize: "0.875rem",
                    color: "#0F172A",
                    outline: "none",
                    boxSizing: "border-box",
                    letterSpacing: "0.15em",
                    transition: "border-color 150ms",
                  }}
                  onFocus={(e) => (e.target.style.borderColor = "#B91C1C")}
                  onBlur={(e) => (e.target.style.borderColor = "#CBD5E1")}
                />
              </div>

              {otpSentMessage && (
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    marginTop: 8,
                    fontSize: "0.75rem",
                    fontWeight: 600,
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 6, color: "#16A34A" }}>
                    <span className="material-symbols-outlined" style={{ fontSize: 16 }}>
                      check_circle
                    </span>
                    <span>{otpSentMessage}</span>
                  </div>
                  <button
                    type="button"
                    disabled={otpCooldown > 0 || loading}
                    onClick={requestAdminOtp}
                    style={{
                      background: "none",
                      border: "none",
                      padding: 0,
                      fontSize: "0.75rem",
                      fontWeight: 600,
                      color: otpCooldown > 0 ? "#94A3B8" : "#B91C1C",
                      cursor: otpCooldown > 0 ? "not-allowed" : "pointer",
                      textDecoration: otpCooldown > 0 ? "none" : "underline",
                    }}
                  >
                    {otpCooldown > 0 ? `Resend in ${otpCooldown}s` : "Resend OTP"}
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Submit */}
          <button
            type="submit"
            disabled={loading}
            style={{
              width: "100%",
              padding: "0.75rem",
              borderRadius: 8,
              border: "none",
              backgroundColor: "#B91C1C",
              color: "#FFFFFF",
              fontSize: "0.9375rem",
              fontWeight: 700,
              cursor: loading ? "not-allowed" : "pointer",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: "0.5rem",
              boxShadow: "0 2px 6px rgba(185, 28, 28, 0.25)",
              marginTop: "0.25rem",
              transition: "background-color 150ms",
              opacity: loading ? 0.7 : 1,
            }}
            onMouseEnter={(e) => {
              if (!loading) e.currentTarget.style.backgroundColor = "#991B1B";
            }}
            onMouseLeave={(e) => {
              if (!loading) e.currentTarget.style.backgroundColor = "#B91C1C";
            }}
          >
            {loading ? (
              <>
                <span
                  className="material-symbols-outlined animate-spin"
                  style={{ fontSize: 18 }}
                >
                  progress_activity
                </span>
                <span>
                  {step === "otp"
                    ? "Verifying OTP..."
                    : step === "forgot-email"
                      ? "Sending Reset OTP..."
                      : step === "forgot-reset"
                        ? "Resetting Password..."
                        : "Verifying Credentials..."}
                </span>
              </>
            ) : (
              <>
                <span>
                  {step === "otp"
                    ? "Verify OTP & Sign In"
                    : step === "forgot-email"
                      ? "Send Reset OTP"
                      : step === "forgot-reset"
                        ? "Reset Password"
                        : "Send OTP"}
                </span>
                <span className="material-symbols-outlined" style={{ fontSize: 18 }}>
                  arrow_forward
                </span>
              </>
            )}
          </button>
        </form>
      </div>
    </div>
  );
}
