"use client";

import React, { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { ChevronDown, ChevronUp, Eye, EyeOff, LogOut, Settings, User as UserIcon, X } from "lucide-react";

// Header account menu: avatar + name pill that opens name/email, Settings
// (change password) and Logout. Same design as the board pages' header.
const API_BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL || "";
const EXCEL_API_KEY = process.env.NEXT_PUBLIC_API_KEY || "";

const EMPTY_PASSWORDS = { currentPassword: "", newPassword: "", confirmPassword: "" };

export default function AccountMenu() {
  const router = useRouter();
  const [user, setUser] = useState({ name: "", email: "", id: "" });
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  const [showSettings, setShowSettings] = useState(false);
  const [passwords, setPasswords] = useState(EMPTY_PASSWORDS);
  const [visible, setVisible] = useState({ currentPassword: false, newPassword: false, confirmPassword: false });
  const [updating, setUpdating] = useState(false);

  useEffect(() => {
    try {
      const stored = sessionStorage.getItem("currentUserData");
      if (stored) {
        const d = JSON.parse(stored);
        setUser({ name: d.userName || "", email: d.email || "", id: d.userId ? String(d.userId) : "" });
        return;
      }
      setUser({
        name: localStorage.getItem("loggedInUserName") || "",
        email: localStorage.getItem("loggedInUserEmail") || "",
        id: localStorage.getItem("loggedInUserId") || "",
      });
    } catch { /* keep empty */ }
  }, []);

  // Close the menu on an outside click
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  const handleLogout = () => {
    sessionStorage.removeItem("currentUserData");
    ["loggedInUserEmail", "loggedInUserId", "loggedInUserRole", "loggedInUserName", "client_user_id"].forEach(k => localStorage.removeItem(k));
    router.replace("/Login");
  };

  const closeSettings = () => { setShowSettings(false); setPasswords(EMPTY_PASSWORDS); };

  const handlePasswordUpdate = async () => {
    if (!passwords.currentPassword || !passwords.newPassword || !passwords.confirmPassword) {
      toast.error("Please fill in all password fields"); return;
    }
    if (passwords.newPassword !== passwords.confirmPassword) {
      toast.error("New password and confirm password do not match"); return;
    }
    if (passwords.newPassword.length < 8) {
      toast.error("Password must be at least 8 characters long"); return;
    }
    setUpdating(true);
    try {
      const response = await fetch(`${API_BASE_URL}/auth/change-password?user_id=${user.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-API-Key": EXCEL_API_KEY },
        body: JSON.stringify({
          current_password: passwords.currentPassword,
          new_password: passwords.newPassword,
          confirm_password: passwords.confirmPassword,
        }),
      });
      const result = await response.json().catch(() => ({}));
      if (response.ok) {
        toast.success(result.message || "Password updated successfully!");
        closeSettings();
      } else {
        toast.error(result.message || "Failed to update password");
      }
    } catch {
      toast.error("An error occurred while updating password");
    } finally {
      setUpdating(false);
    }
  };

  const initial = user.name ? user.name.charAt(0).toUpperCase() : "";

  return (
    <>
      <div className="relative" ref={menuRef}>
        <button
          onClick={() => setOpen(v => !v)}
          className="flex items-center gap-2 pl-1.5 pr-2.5 py-1.5 rounded-full border border-gray-200 hover:bg-gray-50 transition-colors"
        >
          <div className="w-7 h-7 rounded-full bg-blue-600 text-white flex items-center justify-center text-xs font-semibold flex-shrink-0">
            {initial || <UserIcon className="w-3.5 h-3.5" />}
          </div>
          <span className="text-sm font-medium text-gray-800">{user.name || "Account"}</span>
          {open ? <ChevronUp className="w-3.5 h-3.5 text-gray-400" /> : <ChevronDown className="w-3.5 h-3.5 text-gray-400" />}
        </button>

        {open && (
          <div className="absolute right-0 mt-2 w-72 bg-white border border-gray-200 rounded-xl shadow-lg z-50 overflow-hidden">
            <div className="flex items-center gap-3 px-4 py-3.5">
              <div className="w-9 h-9 rounded-full bg-blue-600 text-white flex items-center justify-center text-sm font-semibold flex-shrink-0">
                {initial || <UserIcon className="w-4 h-4" />}
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-gray-900 truncate">{user.name || "N/A"}</p>
                <p className="text-xs text-gray-500 truncate">{user.email || "N/A"}</p>
              </div>
            </div>
            <div className="border-t border-gray-100">
              <button
                onClick={() => { setShowSettings(true); setOpen(false); }}
                className="w-full flex items-center gap-2.5 px-4 py-2.5 text-left text-sm text-gray-700 hover:bg-gray-50 transition-colors"
              >
                <Settings className="w-4 h-4 text-gray-500" /><span>Settings</span>
              </button>
              <button onClick={handleLogout} className="w-full flex items-center gap-2.5 px-4 py-2.5 text-left text-sm text-red-600 hover:bg-red-50 transition-colors">
                <LogOut className="w-4 h-4" /><span>Logout</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Settings / Change Password */}
      {showSettings && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50">
          <div className="bg-white rounded-xl shadow-2xl max-w-sm w-full mx-4 overflow-hidden">
            <div className="flex justify-between items-center px-5 py-4 border-b border-gray-200">
              <h2 className="text-base font-bold text-gray-900">Change Password</h2>
              <button onClick={closeSettings} className="p-1.5 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-full transition-all duration-200">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3">
              {([
                { label: "Current Password", key: "currentPassword" as const },
                { label: "New Password", key: "newPassword" as const },
                { label: "Confirm New Password", key: "confirmPassword" as const },
              ]).map(({ label, key }) => (
                <div key={key}>
                  <label className="block text-xs font-semibold text-gray-700 mb-1.5">{label}</label>
                  <div className="relative">
                    <input
                      type={visible[key] ? "text" : "password"}
                      value={passwords[key]}
                      onChange={e => setPasswords({ ...passwords, [key]: e.target.value })}
                      className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 text-gray-900 pr-9"
                      placeholder={`Enter ${label.toLowerCase()}`}
                    />
                    <button
                      type="button"
                      onClick={() => setVisible(v => ({ ...v, [key]: !v[key] }))}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-500 hover:text-gray-700"
                    >
                      {visible[key] ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              ))}
            </div>
            <div className="flex justify-end gap-2 px-5 py-3 border-t bg-gray-50">
              <button onClick={closeSettings} disabled={updating} className="px-4 py-2 text-xs font-medium text-gray-700 bg-white border border-gray-300 rounded-lg hover:bg-gray-50 disabled:opacity-50">Cancel</button>
              <button onClick={handlePasswordUpdate} disabled={updating} className="px-4 py-2 text-xs font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50 flex items-center gap-1.5">
                {updating ? (<><div className="animate-spin rounded-full h-3 w-3 border-b-2 border-white" />Updating...</>) : "Update Password"}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
