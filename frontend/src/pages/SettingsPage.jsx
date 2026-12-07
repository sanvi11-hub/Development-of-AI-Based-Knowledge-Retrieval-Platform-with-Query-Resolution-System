import React, { useEffect, useState } from "react";
import ConfirmDialog from "../components/ConfirmDialog";
import UserAvatar from "../components/UserAvatar";
import {
  AlertCircleIcon,
  BellIcon,
  CheckCircleIcon,
  EyeIcon,
  EyeOffIcon,
  LockIcon,
  LogOutIcon,
  MonitorIcon,
  MoonIcon,
  ShieldCheckIcon,
  SunIcon,
} from "../components/Icons";
import {
  confirmChangePassword,
  requestChangePasswordOtp,
  revokeOtherSessions,
  updateNotificationPreferences,
  verifyChangePasswordOtp,
} from "../services/api";
import { getSystemPrefersDark } from "../utils/preferences";

const DEFAULT_NOTIFICATIONS = {
  product_updates: false,
  document_processing: true,
  query_alerts: true,
  security_alerts: true,
};

export default function SettingsPage({
  user,
  avatarUrl = null,
  onOpenProfile,
  onUserUpdate,
  onLogout,
  theme,
  onThemeChange,
  density,
  onDensityChange,
  onToast,
}) {
  const [systemPrefersDark, setSystemPrefersDark] = useState(() =>
    getSystemPrefersDark()
  );

  // Persisted notification preferences
  const [notifications, setNotifications] = useState(
    () => user?.notifications || DEFAULT_NOTIFICATIONS
  );
  const [savingPrefKey, setSavingPrefKey] = useState(null);
  const [prefError, setPrefError] = useState("");

  // Authenticated OTP Change-Password state
  const [pwStage, setPwStage] = useState("idle"); // "idle" | "verify" | "confirm"
  const [pwLoading, setPwLoading] = useState(false);
  const [pwError, setPwError] = useState("");
  const [pwSuccess, setPwSuccess] = useState("");
  const [destinationHint, setDestinationHint] = useState("");
  const [otp, setOtp] = useState("");
  const [changeToken, setChangeToken] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showNewPassword, setShowNewPassword] = useState(false);

  // Session revocation state
  const [confirmRevokeOpen, setConfirmRevokeOpen] = useState(false);
  const [revokingSessions, setRevokingSessions] = useState(false);
  const [sessionFeedback, setSessionFeedback] = useState("");
  const [sessionError, setSessionError] = useState("");

  useEffect(() => {
    if (user?.notifications) {
      setNotifications({ ...DEFAULT_NOTIFICATIONS, ...user.notifications });
    }
  }, [user]);

  useEffect(() => {
    if (typeof window.matchMedia !== "function") return undefined;
    const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
    const updatePref = (event) => setSystemPrefersDark(event.matches);
    setSystemPrefersDark(mediaQuery.matches);
    mediaQuery.addEventListener("change", updatePref);
    return () => mediaQuery.removeEventListener("change", updatePref);
  }, []);

  async function handleToggleNotification(key) {
    if (savingPrefKey) return;

    const previous = { ...notifications };
    const next = { ...notifications, [key]: !notifications[key] };

    setNotifications(next);
    setSavingPrefKey(key);
    setPrefError("");

    try {
      const updatedUser = await updateNotificationPreferences(next);
      if (updatedUser?.notifications) {
        setNotifications(updatedUser.notifications);
      }
      onUserUpdate?.(updatedUser);
      onToast?.({
        variant: "success",
        title: "Preferences saved",
        message: "Notification setting persisted to your account.",
        category: "security",
      });
    } catch (err) {
      setNotifications(previous);
      setPrefError(
        err instanceof Error
          ? err.message
          : "Unable to save notification preferences."
      );
    } finally {
      setSavingPrefKey(null);
    }
  }

  function resetPasswordFlow({ keepSuccess = false } = {}) {
    setPwStage("idle");
    setPwLoading(false);
    setPwError("");
    if (!keepSuccess) setPwSuccess("");
    setDestinationHint("");
    setOtp("");
    setChangeToken("");
    setNewPassword("");
    setConfirmPassword("");
    setShowNewPassword(false);
  }

  async function handleRequestPasswordOtp() {
    setPwError("");
    setPwSuccess("");
    setPwLoading(true);

    try {
      const result = await requestChangePasswordOtp();
      setPwStage("verify");
      setOtp("");
      setChangeToken("");
      setDestinationHint(result.destination_hint || "");
      setPwSuccess(
        result.message ||
          "A verification code has been sent to your registered channel."
      );
    } catch (err) {
      setPwError(err.message || "Unable to send verification code.");
    } finally {
      setPwLoading(false);
    }
  }

  async function handleVerifyPasswordOtp(event) {
    event.preventDefault();
    setPwError("");
    setPwSuccess("");
    setPwLoading(true);

    try {
      const result = await verifyChangePasswordOtp({ otp: otp.trim() });
      if (!result.change_token) {
        throw new Error("Verification token was not returned.");
      }

      setChangeToken(result.change_token);
      setOtp("");
      setNewPassword("");
      setConfirmPassword("");
      setPwStage("confirm");
      setPwSuccess(
        result.message ||
          "Verification code confirmed. Enter your new password."
      );
    } catch (err) {
      setPwError(err.message || "OTP verification failed.");
    } finally {
      setPwLoading(false);
    }
  }

  async function handleConfirmPasswordChange(event) {
    event.preventDefault();
    setPwError("");
    setPwSuccess("");

    if (newPassword !== confirmPassword) {
      setPwError("New password and confirmation do not match.");
      return;
    }

    setPwLoading(true);

    try {
      const result = await confirmChangePassword({
        change_token: changeToken,
        new_password: newPassword,
        confirm_password: confirmPassword,
      });

      resetPasswordFlow({ keepSuccess: true });
      const msg =
        result.message || "Your password has been updated successfully.";
      setPwSuccess(msg);
      onToast?.({
        variant: "success",
        title: "Password updated",
        message: "Access token refreshed cleanly.",
        category: "security",
      });
    } catch (err) {
      setPwError(err.message || "Unable to update password.");
    } finally {
      setPwLoading(false);
    }
  }

  async function handleRevokeOtherSessions() {
    setRevokingSessions(true);
    setSessionError("");
    setSessionFeedback("");

    try {
      const result = await revokeOtherSessions();
      setConfirmRevokeOpen(false);
      setSessionFeedback(
        result.message || "All previous sessions have been signed out."
      );
      onToast?.({
        variant: "info",
        title: "Sessions revoked",
        message: "Older authentication tokens are no longer valid.",
        category: "security",
      });
    } catch (err) {
      setSessionError(
        err instanceof Error ? err.message : "Unable to revoke other sessions."
      );
    } finally {
      setRevokingSessions(false);
    }
  }

  const appearanceOptions = [
    {
      value: "light",
      label: "Light",
      description: "Clean bright surfaces (default)",
      Icon: SunIcon,
    },
    {
      value: "dark",
      label: "Dark",
      description: "Low-glare dark workspace",
      Icon: MoonIcon,
    },
    {
      value: "system",
      label: "System",
      description: `Follows OS (${systemPrefersDark ? "Dark" : "Light"})`,
      Icon: MonitorIcon,
    },
  ];

  const densityOptions = [
    {
      value: "comfortable",
      label: "Comfortable",
      description: "Balanced spacing for reading and review",
    },
    {
      value: "compact",
      label: "Compact",
      description: "Tighter spacing to fit more on screen",
    },
  ];

  const notificationItems = [
    {
      key: "document_processing",
      title: "Document processing alerts",
      channel: "In-app notifications",
      description:
        "Show live workspace alerts when document indexing finishes or fails.",
    },
    {
      key: "query_alerts",
      title: "Query & analysis notifications",
      channel: "In-app notifications",
      description:
        "Notify when CSV analytics or workspace queries finish running.",
    },
    {
      key: "security_alerts",
      title: "Security & session alerts",
      channel: "In-app + account policy",
      description:
        "Receive confirmation notices after password changes and session revocations.",
    },
    {
      key: "product_updates",
      title: "Product updates",
      channel: "Account preference",
      description:
        "Opt in to release notes and capability announcements for IntelliQuery.",
    },
  ];

  return (
    <section className="settings-page-view" aria-label="Workspace settings">
      <div className="settings-account-banner">
        <div className="settings-account-identity">
          <UserAvatar user={user} avatarUrl={avatarUrl} size="md" decorative />
          <div className="settings-account-copy">
            <strong>{user?.name || user?.email || "Account"}</strong>
            <span>{user?.email || ""}</span>
          </div>
        </div>
        {typeof onOpenProfile === "function" && (
          <button
            type="button"
            className="btn-secondary"
            onClick={onOpenProfile}
          >
            Manage Profile
          </button>
        )}
      </div>

      <div className="settings-page-grid">
        {/* Appearance & Density */}
        <article className="saas-card">
          <div className="saas-card-header">
            <div>
              <h2>Appearance &amp; Density</h2>
              <p>Saved automatically in this browser across reloads.</p>
            </div>
          </div>

          <fieldset className="settings-group">
            <legend>Theme</legend>
            <div className="settings-option-grid settings-option-grid-3">
              {appearanceOptions.map((option) => {
                const { Icon } = option;
                const active = theme === option.value;

                return (
                  <label
                    key={option.value}
                    className={`settings-option-card ${active ? "active" : ""}`}
                  >
                    <input
                      type="radio"
                      name="page-appearance-theme"
                      value={option.value}
                      checked={active}
                      onChange={() => onThemeChange(option.value)}
                      className="visually-hidden"
                    />
                    <span className="settings-option-icon">
                      <Icon size={18} />
                    </span>
                    <span className="settings-option-text">
                      <strong>{option.label}</strong>
                      <small>{option.description}</small>
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>

          <fieldset className="settings-group settings-group-spaced">
            <legend>Interface Density</legend>
            <div className="settings-option-grid settings-option-grid-2">
              {densityOptions.map((option) => {
                const active = density === option.value;

                return (
                  <label
                    key={option.value}
                    className={`settings-option-card ${active ? "active" : ""}`}
                  >
                    <input
                      type="radio"
                      name="page-interface-density"
                      value={option.value}
                      checked={active}
                      onChange={() => onDensityChange(option.value)}
                      className="visually-hidden"
                    />
                    <span className="settings-option-text">
                      <strong>{option.label}</strong>
                      <small>{option.description}</small>
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>
        </article>

        {/* Persisted Notification Preferences */}
        <article className="saas-card">
          <div className="saas-card-header">
            <div>
              <h2>Notification Preferences</h2>
              <p>
                Persisted to your account database and applied immediately to
                workspace alerts.
              </p>
            </div>
            <BellIcon size={18} />
          </div>

          <div className="notification-prefs-list">
            {notificationItems.map((item) => {
              const checked = Boolean(notifications[item.key]);
              const isSaving = savingPrefKey === item.key;

              return (
                <div className="notification-pref-row" key={item.key}>
                  <div className="notification-pref-copy">
                    <div className="notification-pref-title">
                      <strong>{item.title}</strong>
                      <span className="channel-badge">{item.channel}</span>
                    </div>
                    <small>{item.description}</small>
                  </div>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={checked}
                    aria-label={item.title}
                    className={`pref-switch ${checked ? "on" : ""}`}
                    disabled={Boolean(savingPrefKey)}
                    onClick={() => handleToggleNotification(item.key)}
                  >
                    <span className="pref-switch-thumb" />
                  </button>
                  {isSaving && (
                    <span className="visually-hidden">Saving preference</span>
                  )}
                </div>
              );
            })}
          </div>

          {prefError && (
            <p className="auth-error settings-feedback" role="alert">
              <AlertCircleIcon size={15} />
              <span>{prefError}</span>
            </p>
          )}
        </article>

        {/* Security & OTP Password Change */}
        <article className="saas-card">
          <div className="saas-card-header">
            <div>
              <h2>Security &amp; Password</h2>
              <p>
                Password updates require a 6-digit OTP verification and rotate
                your JWT token version.
              </p>
            </div>
            <LockIcon size={18} />
          </div>

          <div className="settings-password-panel">
            {pwStage === "idle" && (
              <div className="settings-password-idle">
                <div className="settings-password-summary">
                  <span className="settings-option-icon" aria-hidden="true">
                    <LockIcon size={16} />
                  </span>
                  <div>
                    <strong>Change password</strong>
                    <small>
                      Minimum 12 characters. Requires OTP sent to{" "}
                      {(user?.preferred_verification || "email").toUpperCase()}.
                    </small>
                  </div>
                </div>

                <button
                  type="button"
                  className="btn-primary"
                  onClick={handleRequestPasswordOtp}
                  disabled={pwLoading}
                >
                  {pwLoading ? "Sending code..." : "Change password"}
                </button>
              </div>
            )}

            {pwStage === "verify" && (
              <form
                onSubmit={handleVerifyPasswordOtp}
                className="settings-password-form"
              >
                <label>
                  Verification code
                  {destinationHint && (
                    <span className="settings-group-hint">
                      Sent to {destinationHint}
                    </span>
                  )}
                  <input
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    value={otp}
                    onChange={(event) =>
                      setOtp(event.target.value.replace(/\D/g, "").slice(0, 6))
                    }
                    pattern="[0-9]{6}"
                    minLength={6}
                    maxLength={6}
                    required
                    placeholder="Enter 6-digit OTP"
                  />
                </label>

                <div className="settings-password-actions">
                  <button
                    type="submit"
                    className="btn-primary"
                    disabled={pwLoading || otp.length !== 6}
                  >
                    {pwLoading ? "Verifying..." : "Verify code"}
                  </button>

                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={handleRequestPasswordOtp}
                    disabled={pwLoading}
                  >
                    Resend code
                  </button>

                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => resetPasswordFlow()}
                    disabled={pwLoading}
                  >
                    Cancel
                  </button>
                </div>
              </form>
            )}

            {pwStage === "confirm" && (
              <form
                onSubmit={handleConfirmPasswordChange}
                className="settings-password-form"
              >
                <label>
                  New password
                  <span className="settings-group-hint">
                    Must be at least 12 characters long.
                  </span>
                  <div className="auth-password-wrapper">
                    <input
                      type={showNewPassword ? "text" : "password"}
                      value={newPassword}
                      onChange={(event) => setNewPassword(event.target.value)}
                      minLength={12}
                      maxLength={128}
                      autoComplete="new-password"
                      required
                      placeholder="Enter your new password"
                    />

                    <button
                      type="button"
                      className="auth-password-toggle"
                      aria-label={
                        showNewPassword ? "Hide password" : "Show password"
                      }
                      aria-pressed={showNewPassword}
                      onClick={() => setShowNewPassword(!showNewPassword)}
                    >
                      {showNewPassword ? (
                        <EyeOffIcon size={16} />
                      ) : (
                        <EyeIcon size={16} />
                      )}
                    </button>
                  </div>
                </label>

                <label>
                  Confirm new password
                  <input
                    type={showNewPassword ? "text" : "password"}
                    value={confirmPassword}
                    onChange={(event) => setConfirmPassword(event.target.value)}
                    minLength={12}
                    maxLength={128}
                    autoComplete="new-password"
                    required
                    placeholder="Re-enter your new password"
                  />
                </label>

                <div className="settings-password-actions">
                  <button
                    type="submit"
                    className="btn-primary"
                    disabled={pwLoading}
                  >
                    {pwLoading ? "Updating..." : "Update password"}
                  </button>

                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => resetPasswordFlow()}
                    disabled={pwLoading}
                  >
                    Cancel
                  </button>
                </div>
              </form>
            )}

            {pwError && (
              <p className="auth-error settings-feedback" role="alert">
                <AlertCircleIcon size={15} />
                <span>{pwError}</span>
              </p>
            )}

            {pwSuccess && (
              <p className="auth-success settings-feedback" role="status">
                <CheckCircleIcon size={15} />
                <span>{pwSuccess}</span>
              </p>
            )}
          </div>
        </article>

        {/* Account & Session Management */}
        <article className="saas-card">
          <div className="saas-card-header">
            <div>
              <h2>Session &amp; Access</h2>
              <p>
                Authentication uses versioned Bearer JWTs. Individual device
                lists are not tracked separately.
              </p>
            </div>
            <ShieldCheckIcon size={18} />
          </div>

          <div className="session-mgmt-box">
            <div className="session-mgmt-current">
              <span className="status-badge completed">Current Session</span>
              <div>
                <strong>{user?.email}</strong>
                <small>
                  Signed in with active JWT verification
                </small>
              </div>
            </div>

            <div className="session-mgmt-actions">
              <button
                type="button"
                className="btn-secondary"
                disabled={revokingSessions}
                onClick={() => setConfirmRevokeOpen(true)}
              >
                {revokingSessions
                  ? "Revoking..."
                  : "Sign out all other sessions"}
              </button>

              <button
                type="button"
                className="btn-danger"
                onClick={onLogout}
              >
                <LogOutIcon size={15} />
                <span>Sign out</span>
              </button>
            </div>

            {sessionError && (
              <p className="auth-error" role="alert">
                <AlertCircleIcon size={15} />
                <span>{sessionError}</span>
              </p>
            )}

            {sessionFeedback && (
              <p className="auth-success" role="status">
                <CheckCircleIcon size={15} />
                <span>{sessionFeedback}</span>
              </p>
            )}
          </div>
        </article>
      </div>

      <ConfirmDialog
        isOpen={confirmRevokeOpen}
        title="Sign out all other sessions?"
        message="This increments your account token version, immediately invalidating any access tokens signed in on other browsers or devices while keeping your current session active."
        confirmLabel="Revoke other sessions"
        loading={revokingSessions}
        onCancel={() => setConfirmRevokeOpen(false)}
        onConfirm={handleRevokeOtherSessions}
      />
    </section>
  );
}
