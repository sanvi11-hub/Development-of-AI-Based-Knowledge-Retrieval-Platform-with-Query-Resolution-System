import React, { useEffect, useRef, useState } from "react";
import {
  CloseIcon,
  LockIcon,
  LogOutIcon,
  MonitorIcon,
  MoonIcon,
  SunIcon,
  UserIcon,
} from "./Icons";
import {
  confirmChangePassword,
  requestChangePasswordOtp,
  verifyChangePasswordOtp,
} from "../services/api";
import { getSystemPrefersDark } from "../utils/preferences";

export default function SettingsModal({
  isOpen,
  onClose,
  user = null,
  onLogout,
  theme,
  onThemeChange,
  density,
  onDensityChange,
}) {
  const dialogRef = useRef(null);
  const [systemPrefersDark, setSystemPrefersDark] = useState(() =>
    getSystemPrefersDark()
  );

  // Change-password OTP state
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

  useEffect(() => {
    if (typeof window.matchMedia !== "function") {
      return undefined;
    }

    const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
    const updatePreference = (event) => {
      setSystemPrefersDark(event.matches);
    };

    setSystemPrefersDark(mediaQuery.matches);
    mediaQuery.addEventListener("change", updatePreference);

    return () => {
      mediaQuery.removeEventListener("change", updatePreference);
    };
  }, []);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (isOpen && !dialog.open) {
      dialog.showModal();
    } else if (!isOpen && dialog.open) {
      dialog.close();
    }
  }, [isOpen]);

  // Fallback for browsers without native <dialog closedby="any"> support.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || "closedBy" in HTMLDialogElement.prototype) {
      return undefined;
    }

    let pressedOutside = false;

    const isOutsideDialog = (event) => {
      const rect = dialog.getBoundingClientRect();
      return (
        event.clientX < rect.left ||
        event.clientX > rect.right ||
        event.clientY < rect.top ||
        event.clientY > rect.bottom
      );
    };

    const handlePointerDown = (event) => {
      pressedOutside = isOutsideDialog(event);
    };

    const handlePointerUp = (event) => {
      if (pressedOutside && isOutsideDialog(event)) {
        dialog.close();
      }
      pressedOutside = false;
    };

    dialog.addEventListener("pointerdown", handlePointerDown);
    dialog.addEventListener("pointerup", handlePointerUp);

    return () => {
      dialog.removeEventListener("pointerdown", handlePointerDown);
      dialog.removeEventListener("pointerup", handlePointerUp);
    };
  }, []);

  function resetPasswordFlow({ keepSuccess = false } = {}) {
    setPwStage("idle");
    setPwLoading(false);
    setPwError("");
    if (!keepSuccess) {
      setPwSuccess("");
    }
    setDestinationHint("");
    setOtp("");
    setChangeToken("");
    setNewPassword("");
    setConfirmPassword("");
    setShowNewPassword(false);
  }

  function handleDialogClose() {
    const dialog = dialogRef.current;
    if (dialog) {
      dialog.returnValue = "";
    }
    resetPasswordFlow();
    onClose();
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
      setPwSuccess(
        result.message || "Your password has been updated successfully."
      );
    } catch (err) {
      setPwError(err.message || "Unable to update password.");
    } finally {
      setPwLoading(false);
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

  return (
    <dialog
      ref={dialogRef}
      className="settings-dialog"
      closedby="any"
      aria-labelledby="settings-dialog-title"
      onClose={handleDialogClose}
    >
      <div className="settings-dialog-surface">
        <header className="settings-dialog-header">
          <div>
            <h1 id="settings-dialog-title">Workspace Settings</h1>
            <p>
              Customize workspace preferences and manage account security.
            </p>
          </div>

          <button
            type="button"
            className="settings-close-button"
            onClick={() => dialogRef.current?.close()}
            aria-label="Close settings"
            autoFocus
          >
            <CloseIcon size={18} />
          </button>
        </header>

        <div className="settings-dialog-body">
          {user && (
            <section
              className="settings-group"
              aria-labelledby="settings-account-heading"
            >
              <h2 id="settings-account-heading" className="settings-section-title">
                Account
              </h2>
              <p className="settings-group-hint">
                Authenticated workspace profile and recovery settings.
              </p>

              <div className="settings-account-card">
                <div className="settings-account-identity">
                  <span className="settings-option-icon" aria-hidden="true">
                    <UserIcon size={16} />
                  </span>
                  <div className="settings-account-meta">
                    <strong>{user.name || "Authenticated user"}</strong>
                    <span>{user.email}</span>
                    <small>
                      Role: {user.role || "user"} · Recovery:{" "}
                      {(user.preferred_verification || "email").toUpperCase()}
                    </small>
                  </div>
                </div>

                {typeof onLogout === "function" && (
                  <button
                    type="button"
                    className="settings-logout-button"
                    onClick={() => {
                      dialogRef.current?.close();
                      onLogout();
                    }}
                  >
                    <LogOutIcon size={14} />
                    <span>Sign out</span>
                  </button>
                )}
              </div>
            </section>
          )}

          <fieldset className="settings-group">
            <legend>Appearance</legend>
            <p className="settings-group-hint">
              Changes apply immediately across the application.
            </p>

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
                      name="appearance-theme"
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

          <fieldset className="settings-group">
            <legend>Interface Density</legend>
            <p className="settings-group-hint">
              Adjust padding and spacing inside workspace panels and messages.
            </p>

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
                      name="interface-density"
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

          <section
            className="settings-group"
            aria-labelledby="settings-security-heading"
          >
            <h2 id="settings-security-heading" className="settings-section-title">
              Security &amp; Password
            </h2>
            <p className="settings-group-hint">
              Changing your password requires a one-time verification code sent
              to your registered recovery channel.
            </p>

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
                        Verify with an OTP before setting a new password.
                      </small>
                    </div>
                  </div>

                  <button
                    type="button"
                    className="settings-action-button"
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
                        setOtp(
                          event.target.value.replace(/\D/g, "").slice(0, 6)
                        )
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
                      className="settings-action-button"
                      disabled={pwLoading || otp.length !== 6}
                    >
                      {pwLoading ? "Verifying..." : "Verify code"}
                    </button>

                    <button
                      type="button"
                      className="settings-secondary-button"
                      onClick={handleRequestPasswordOtp}
                      disabled={pwLoading}
                    >
                      Resend code
                    </button>

                    <button
                      type="button"
                      className="settings-secondary-button"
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
                        {showNewPassword ? "Hide" : "Show"}
                      </button>
                    </div>
                  </label>

                  <label>
                    Confirm new password
                    <input
                      type={showNewPassword ? "text" : "password"}
                      value={confirmPassword}
                      onChange={(event) =>
                        setConfirmPassword(event.target.value)
                      }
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
                      className="settings-action-button"
                      disabled={pwLoading}
                    >
                      {pwLoading ? "Updating..." : "Update password"}
                    </button>

                    <button
                      type="button"
                      className="settings-secondary-button"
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
                  {pwError}
                </p>
              )}

              {pwSuccess && (
                <p className="auth-success settings-feedback" role="status">
                  {pwSuccess}
                </p>
              )}
            </div>
          </section>
        </div>

        <footer className="settings-dialog-footer">
          <span className="settings-persistence-note">
            Display preferences saved automatically in this browser
          </span>
          <button
            type="button"
            className="settings-done-button"
            onClick={() => dialogRef.current?.close()}
          >
            Done
          </button>
        </footer>
      </div>
    </dialog>
  );
}
