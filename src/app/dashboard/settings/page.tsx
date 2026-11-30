"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabaseClient";
import { FiArrowLeft, FiLock, FiMail, FiMoon, FiUser, FiCheckCircle, FiAlertCircle } from "react-icons/fi";
import { Skeleton } from "@/components/ui/Skeleton";

export default function AccountSettingsPage() {
  const [loading, setLoading] = useState(true);
  const [userId, setUserId] = useState<string | null>(null);
  const [currentEmail, setCurrentEmail] = useState("");
  const [role, setRole] = useState("student");

  // Profile fields
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [whatsappNumber, setWhatsappNumber] = useState("");
  const [country, setCountry] = useState("");
  const [darkMode, setDarkMode] = useState(false);

  const [profileSaving, setProfileSaving] = useState(false);
  const [profileFeedback, setProfileFeedback] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  // Email change
  const [newEmail, setNewEmail] = useState("");
  const [emailSaving, setEmailSaving] = useState(false);
  const [emailFeedback, setEmailFeedback] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  // Password change
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [passwordFeedback, setPasswordFeedback] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  useEffect(() => {
    const load = async () => {
      const { data } = await supabase.auth.getUser();
      const user = data.user;
      if (!user) {
        window.location.href = `/login?next=${encodeURIComponent("/dashboard/settings")}`;
        return;
      }
      setUserId(user.id);
      setCurrentEmail(user.email || "");
      setNewEmail(user.email || "");

      const { data: prof } = await supabase
        .from("profiles")
        .select("full_name, phone, whatsapp_number, country, dark_mode, role")
        .eq("id", user.id)
        .maybeSingle();

      if (prof) {
        setFullName((prof as any).full_name || "");
        setPhone((prof as any).phone || "");
        setWhatsappNumber((prof as any).whatsapp_number || "");
        setCountry((prof as any).country || "");
        setDarkMode(Boolean((prof as any).dark_mode));
        setRole((prof as any).role || "student");
      }
      setLoading(false);
    };
    load();
  }, []);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userId) return;
    setProfileSaving(true);
    setProfileFeedback(null);

    if (!whatsappNumber.trim()) {
      setProfileFeedback({ type: "err", text: "WhatsApp number is required." });
      setProfileSaving(false);
      return;
    }

    const { error } = await supabase
      .from("profiles")
      .update({
        full_name: fullName.trim(),
        phone: phone.trim(),
        whatsapp_number: whatsappNumber.trim(),
        country: country.trim(),
      })
      .eq("id", userId);

    if (error) {
      setProfileFeedback({ type: "err", text: error.message });
    } else {
      setProfileFeedback({ type: "ok", text: "Profile updated successfully." });
    }
    setProfileSaving(false);
  };

  const handleToggleDark = async () => {
    const next = !darkMode;
    setDarkMode(next);
    document.documentElement.classList.toggle("dark", next);
    try {
      window.localStorage.setItem("mubeen-theme", next ? "dark" : "light");
    } catch {}
    if (userId) {
      await supabase.from("profiles").update({ dark_mode: next }).eq("id", userId);
    }
  };

  const handleUpdateEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setEmailFeedback(null);
    const trimmed = newEmail.trim().toLowerCase();
    if (!trimmed || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      setEmailFeedback({ type: "err", text: "Please enter a valid email address." });
      return;
    }
    if (trimmed === currentEmail.toLowerCase()) {
      setEmailFeedback({ type: "err", text: "This is already your current email address." });
      return;
    }
    setEmailSaving(true);
    const { error } = await supabase.auth.updateUser({ email: trimmed });
    if (error) {
      setEmailFeedback({ type: "err", text: error.message });
    } else {
      setEmailFeedback({
        type: "ok",
        text: "Confirmation link sent! Please verify the change from your email inbox.",
      });
    }
    setEmailSaving(false);
  };

  const handleUpdatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordFeedback(null);
    if (newPassword.length < 8) {
      setPasswordFeedback({ type: "err", text: "Password must be at least 8 characters long." });
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordFeedback({ type: "err", text: "Passwords do not match." });
      return;
    }
    setPasswordSaving(true);
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) {
      setPasswordFeedback({ type: "err", text: error.message });
    } else {
      setNewPassword("");
      setConfirmPassword("");
      setPasswordFeedback({ type: "ok", text: "Password updated successfully." });
    }
    setPasswordSaving(false);
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[hsl(var(--background))] px-4 sm:px-6 py-10">
        <div className="container-page max-w-4xl space-y-6">
          <Skeleton className="h-9 w-56" />
          <Skeleton className="h-64 rounded-xl" />
          <Skeleton className="h-52 rounded-xl" />
        </div>
      </div>
    );
  }

  return (
    <main className="min-h-screen bg-[hsl(var(--background))] px-4 sm:px-6 py-10">
      <div className="container-page max-w-4xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <Link
              href="/dashboard"
              className="inline-flex items-center gap-1.5 text-sm text-[hsl(var(--muted-foreground))] hover:text-[hsl(var(--foreground))] no-underline mb-2"
            >
              <FiArrowLeft className="h-4 w-4" /> Back to Dashboard
            </Link>
            <h1 className="text-3xl font-extrabold">Account Settings</h1>
            <p className="text-sm text-[hsl(var(--muted-foreground))] mt-1">
              Manage your profile details, security credentials, and appearance preferences.
            </p>
          </div>
          <span className="badge capitalize bg-[hsl(var(--secondary))] text-[hsl(var(--secondary-foreground))]">
            Role: {role.replace("_", " ")}
          </span>
        </div>

        {/* Profile Information */}
        <section className="card">
          <div className="card-header">
            <h2 className="card-title inline-flex items-center gap-2">
              <FiUser className="h-4 w-4 text-[hsl(var(--primary))]" /> Profile Information
            </h2>
          </div>
          <form onSubmit={handleSaveProfile} className="card-body space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="s-fullname" className="block text-sm font-medium mb-1">Full Name</label>
                <input
                  id="s-fullname"
                  className="input"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Enter your full name"
                />
              </div>
              <div>
                <label htmlFor="s-country" className="block text-sm font-medium mb-1">Country</label>
                <input
                  id="s-country"
                  className="input"
                  value={country}
                  onChange={(e) => setCountry(e.target.value)}
                  placeholder="e.g., Nigeria"
                />
              </div>
              <div>
                <label htmlFor="s-phone" className="block text-sm font-medium mb-1">Phone Number</label>
                <input
                  id="s-phone"
                  type="tel"
                  className="input"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+234..."
                />
              </div>
              <div>
                <label htmlFor="s-whatsapp" className="block text-sm font-medium mb-1">
                  WhatsApp Number <span className="text-red-500">*</span>
                </label>
                <input
                  id="s-whatsapp"
                  type="tel"
                  required
                  className="input"
                  value={whatsappNumber}
                  onChange={(e) => setWhatsappNumber(e.target.value)}
                  placeholder="+234..."
                />
              </div>
            </div>

            {profileFeedback && (
              <div className={`flex items-center gap-2 text-sm ${profileFeedback.type === "ok" ? "text-emerald-600 dark:text-emerald-400" : "text-red-600 dark:text-red-400"}`}>
                {profileFeedback.type === "ok" ? <FiCheckCircle className="h-4 w-4 shrink-0" /> : <FiAlertCircle className="h-4 w-4 shrink-0" />}
                <span>{profileFeedback.text}</span>
              </div>
            )}

            <div className="flex justify-end">
              <button type="submit" disabled={profileSaving} className="btn-primary">
                {profileSaving ? "Saving…" : "Save Profile"}
              </button>
            </div>
          </form>
        </section>

        {/* Appearance / Preferences */}
        <section className="card">
          <div className="card-header">
            <h2 className="card-title inline-flex items-center gap-2">
              <FiMoon className="h-4 w-4 text-[hsl(var(--primary))]" /> Preferences
            </h2>
          </div>
          <div className="card-body flex items-center justify-between gap-4">
            <div>
              <p className="font-medium text-[hsl(var(--foreground))]">Dark Mode</p>
              <p className="text-sm text-[hsl(var(--muted-foreground))]">
                Switch between light and dark themes across all pages.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={darkMode}
              onClick={handleToggleDark}
              className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(var(--ring))] ${
                darkMode ? "bg-[hsl(var(--primary))]" : "bg-[hsl(var(--border))]"
              }`}
              aria-label="Toggle dark mode"
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                  darkMode ? "translate-x-6" : "translate-x-1"
                }`}
              />
            </button>
          </div>
        </section>

        {/* Account Security: Email & Password */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <section className="card">
            <div className="card-header">
              <h2 className="card-title inline-flex items-center gap-2">
                <FiMail className="h-4 w-4 text-[hsl(var(--primary))]" /> Login Email
              </h2>
            </div>
            <form onSubmit={handleUpdateEmail} className="card-body space-y-4">
              <div>
                <label htmlFor="s-email" className="block text-sm font-medium mb-1">Email Address</label>
                <input
                  id="s-email"
                  type="email"
                  required
                  className="input"
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                />
                <p className="text-xs text-[hsl(var(--muted-foreground))] mt-1">
                  Changing your email sends a verification link to confirm ownership.
                </p>
              </div>
              {emailFeedback && (
                <p className={`text-sm ${emailFeedback.type === "ok" ? "text-emerald-600 dark:text-emerald-400" : "text-red-600 dark:text-red-400"}`}>
                  {emailFeedback.text}
                </p>
              )}
              <button type="submit" disabled={emailSaving} className="btn-outline w-full">
                {emailSaving ? "Sending…" : "Update Email"}
              </button>
            </form>
          </section>

          <section className="card">
            <div className="card-header">
              <h2 className="card-title inline-flex items-center gap-2">
                <FiLock className="h-4 w-4 text-[hsl(var(--primary))]" /> Change Password
              </h2>
            </div>
            <form onSubmit={handleUpdatePassword} className="card-body space-y-4">
              <div>
                <label htmlFor="s-pass" className="block text-sm font-medium mb-1">New Password</label>
                <input
                  id="s-pass"
                  type="password"
                  required
                  minLength={8}
                  className="input"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="At least 8 characters"
                />
              </div>
              <div>
                <label htmlFor="s-pass-confirm" className="block text-sm font-medium mb-1">Confirm New Password</label>
                <input
                  id="s-pass-confirm"
                  type="password"
                  required
                  minLength={8}
                  className="input"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Repeat new password"
                />
              </div>
              {passwordFeedback && (
                <p className={`text-sm ${passwordFeedback.type === "ok" ? "text-emerald-600 dark:text-emerald-400" : "text-red-600 dark:text-red-400"}`}>
                  {passwordFeedback.text}
                </p>
              )}
              <button type="submit" disabled={passwordSaving} className="btn-primary w-full">
                {passwordSaving ? "Updating…" : "Update Password"}
              </button>
            </form>
          </section>
        </div>
      </div>
    </main>
  );
}
