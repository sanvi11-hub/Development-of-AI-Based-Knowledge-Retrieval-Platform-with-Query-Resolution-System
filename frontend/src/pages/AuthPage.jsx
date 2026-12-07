import React, { useEffect, useState } from "react";
import {
  AlertCircleIcon,
  ArrowLeftIcon,
  ArrowRightIcon,
  ChartIcon,
  CheckIcon,
  DatabaseIcon,
  EyeIcon,
  EyeOffIcon,
  LockIcon,
  LogInIcon,
  MailIcon,
  MessageIcon,
  SearchIcon,
  ShieldCheckIcon,
  SparklesIcon,
  UserIcon,
  UserPlusIcon,
} from "../components/Icons";
import {
  login,
  requestForgotPassword,
  resetForgotPassword,
  signup,
  verifyForgotPassword,
} from "../services/api";

const RESEND_COOLDOWN_SECONDS = 60;

function getPasswordStrength(value) {
  if (!value) {
    return { score: 0, label: "", tone: "idle" };
  }

  if (value.length < 12) {
    return {
      score: 1,
      label: `Minimum 12 characters (${value.length}/12)`,
      tone: "weak",
    };
  }

  let criteria = 1;
  if (/[a-z]/.test(value) && /[A-Z]/.test(value)) criteria += 1;
  if (/\d/.test(value)) criteria += 1;
  if (/[^A-Za-z0-9]/.test(value)) criteria += 1;

  if (criteria <= 2) {
    return { score: 2, label: "Fair password", tone: "fair" };
  }

  if (criteria === 3) {
    return { score: 3, label: "Good password", tone: "good" };
  }

  return { score: 4, label: "Strong password", tone: "strong" };
}

function PasswordStrengthMeter({ value, id }) {
  if (!value) return null;

  const strength = getPasswordStrength(value);

  return (
    <div id={id} className="auth-strength" aria-live="polite">
      <div className="auth-strength-bars" aria-hidden="true">
        {[1, 2, 3, 4].map((level) => (
          <span
            key={level}
            className={`auth-strength-bar ${
              strength.score >= level ? `active ${strength.tone}` : ""
            }`}
          />
        ))}
      </div>
      <span className={`auth-strength-label ${strength.tone}`}>
        {strength.label}
      </span>
    </div>
  );
}

export default function AuthPage({ onLogin, initialNotice = "" }) {
  const [mode, setMode] = useState(() =>
    typeof window !== "undefined" && window.location.hash === "#signup"
      ? "signup"
      : "login"
  ); // "login" | "signup" | "forgot"
  const [forgotStage, setForgotStage] = useState("request"); // "request" | "verify" | "reset" | "done"

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [signupConfirmPassword, setSignupConfirmPassword] = useState("");

  const [identifier, setIdentifier] = useState("");
  const [otp, setOtp] = useState("");
  const [resetToken, setResetToken] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [resendCooldown, setResendCooldown] = useState(0);

  const [showPassword, setShowPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [error, setError] = useState(initialNotice || "");
  const [success, setSuccess] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (resendCooldown <= 0) return undefined;

    const timer = window.setInterval(() => {
      setResendCooldown((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);

    return () => {
      window.clearInterval(timer);
    };
  }, [resendCooldown]);

  const normalizedEmail = email.trim().toLowerCase();
  const normalizedIdentifier = identifier.trim();

  async function handleSubmit(event) {
    event.preventDefault();
    if (loading) return;

    setError("");
    setSuccess("");

    if (mode === "signup") {
      if (password.length < 12) {
        setError("Password must be at least 12 characters long.");
        return;
      }

      if (password !== signupConfirmPassword) {
        setError("Password and confirmation do not match.");
        return;
      }
    }

    setLoading(true);

    try {
      if (mode === "signup") {
        await signup({
          name: name.trim(),
          email: normalizedEmail,
          password,
        });

        setMode("login");
        setPassword("");
        setSignupConfirmPassword("");
        setShowPassword(false);
        setSuccess(
          "Your account has been created. Sign in with your email and password."
        );
        return;
      }

      const result = await login(normalizedEmail, password);
      onLogin(result.user);
    } catch (err) {
      setError(err.message || "Authentication failed.");
    } finally {
      setLoading(false);
    }
  }

  async function handleForgotRequest(event) {
    event.preventDefault();
    if (loading || !normalizedIdentifier) return;

    setError("");
    setSuccess("");
    setLoading(true);

    try {
      const response = await requestForgotPassword({
        identifier: normalizedIdentifier,
      });

      setForgotStage("verify");
      setOtp("");
      setResetToken("");
      setResendCooldown(RESEND_COOLDOWN_SECONDS);
      setSuccess(
        response.message ||
          "If a matching account exists, a password reset code has been sent."
      );
    } catch (err) {
      setError(err.message || "Unable to send password reset code.");
    } finally {
      setLoading(false);
    }
  }

  async function handleResendForgotOtp() {
    if (loading || resendCooldown > 0) return;

    setError("");
    setSuccess("");
    setLoading(true);

    try {
      const response = await requestForgotPassword({
        identifier: normalizedIdentifier,
      });

      setResendCooldown(RESEND_COOLDOWN_SECONDS);
      setSuccess(
        response.message || "A new password reset request has been submitted."
      );
    } catch (err) {
      setError(err.message || "Unable to request a new OTP.");
    } finally {
      setLoading(false);
    }
  }

  async function handleForgotVerify(event) {
    event.preventDefault();
    if (loading || otp.length !== 6) return;

    setError("");
    setSuccess("");
    setLoading(true);

    try {
      const result = await verifyForgotPassword({
        identifier: normalizedIdentifier,
        otp: otp.trim(),
      });

      if (!result.reset_token) {
        throw new Error("Reset verification token was not returned.");
      }

      setResetToken(result.reset_token);
      setOtp("");
      setNewPassword("");
      setConfirmPassword("");
      setForgotStage("reset");
      setSuccess(
        result.message ||
          "Verification code confirmed. Enter your new password."
      );
    } catch (err) {
      setError(err.message || "OTP verification failed.");
    } finally {
      setLoading(false);
    }
  }

  async function handleForgotReset(event) {
    event.preventDefault();
    if (loading) return;

    setError("");
    setSuccess("");

    if (newPassword.length < 12) {
      setError("New password must be at least 12 characters long.");
      return;
    }

    if (newPassword !== confirmPassword) {
      setError("New password and confirmation do not match.");
      return;
    }

    setLoading(true);

    try {
      const result = await resetForgotPassword({
        reset_token: resetToken,
        new_password: newPassword,
      });

      setResetToken("");
      setNewPassword("");
      setConfirmPassword("");
      setPassword("");
      setShowNewPassword(false);
      setResendCooldown(0);
      setForgotStage("done");

      if (normalizedIdentifier.includes("@")) {
        setEmail(normalizedIdentifier.toLowerCase());
      }

      setSuccess(
        result.message ||
          "Your password has been reset. You can now sign in with your new password."
      );
    } catch (err) {
      setError(err.message || "Unable to reset password.");
    } finally {
      setLoading(false);
    }
  }

  function changeMode(nextMode) {
    setMode(nextMode);
    setForgotStage("request");
    setError("");
    setSuccess("");
    setPassword("");
    setSignupConfirmPassword("");
    setOtp("");
    setResetToken("");
    setNewPassword("");
    setConfirmPassword("");
    setResendCooldown(0);
    setShowPassword(false);
    setShowNewPassword(false);

    if (nextMode === "forgot") {
      setIdentifier(normalizedEmail);
    }
  }

  const cardHeading =
    mode === "login"
      ? "Welcome Back"
      : mode === "signup"
        ? "Create Account"
        : forgotStage === "request"
          ? "Reset Password"
          : forgotStage === "verify"
            ? "Verify Code"
            : forgotStage === "reset"
              ? "Set New Password"
              : "Password Updated";

  const cardSubtitle =
    mode === "login"
      ? "Sign in to access your IntelliQuery workspace."
      : mode === "signup"
        ? "Create your IntelliQuery account to get started."
        : forgotStage === "request"
          ? "Enter your registered email address or mobile number to receive a recovery code."
          : forgotStage === "verify"
            ? "Enter the 6-digit verification code sent to your registered recovery channel."
            : forgotStage === "reset"
              ? "Choose a strong password of at least 12 characters."
              : "Your password has been updated securely.";

  const forgotSteps = [
    { id: "request", label: "Identify" },
    { id: "verify", label: "Verify OTP" },
    { id: "reset", label: "New password" },
  ];

  const activeForgotIndex =
    forgotStage === "request"
      ? 0
      : forgotStage === "verify"
        ? 1
        : forgotStage === "reset"
          ? 2
          : 3;

  const stageKey = `${mode}-${mode === "forgot" ? forgotStage : "main"}`;

  return (
    <main className="auth-page">
      {/* Subtle decorative ambient CSS & SVG corner waves */}
      <div className="auth-bg-decor" aria-hidden="true">
        <span className="auth-bg-rings" />
        <svg
          className="auth-bg-wave-svg"
          viewBox="0 0 1440 220"
          fill="none"
          preserveAspectRatio="none"
        >
          <path
            d="M0 96 C 240 164, 520 202, 860 154 C 1140 114, 1310 152, 1440 182 L 1440 220 L 0 220 Z"
            fill="url(#authWavePrimary)"
          />
          <path
            d="M0 140 C 310 198, 660 128, 1020 176 C 1220 202, 1350 188, 1440 170 L 1440 220 L 0 220 Z"
            fill="url(#authWaveSecondary)"
          />
          <defs>
            <linearGradient
              id="authWavePrimary"
              x1="0"
              y1="96"
              x2="1100"
              y2="220"
              gradientUnits="userSpaceOnUse"
            >
              <stop offset="0%" stopColor="var(--auth-wave-start)" />
              <stop offset="100%" stopColor="var(--auth-wave-end)" />
            </linearGradient>
            <linearGradient
              id="authWaveSecondary"
              x1="0"
              y1="140"
              x2="1200"
              y2="220"
              gradientUnits="userSpaceOnUse"
            >
              <stop offset="0%" stopColor="var(--auth-wave-soft-start)" />
              <stop offset="100%" stopColor="var(--auth-wave-soft-end)" />
            </linearGradient>
          </defs>
        </svg>
      </div>

      <div className="auth-shell">
        {/* Left panel (~58%): Branding, Product Flow Visualization, Feature Highlights */}
        <section className="auth-brand-panel" aria-label="About IntelliQuery">
          <div className="auth-brand-top">
            <div className="auth-brand-header">
              <div className="auth-logo" aria-hidden="true">
                IQ
              </div>
              <div className="auth-brand-title-group">
                <span className="auth-brand-name">IntelliQuery</span>
                <span className="auth-brand-tag">
                  AI-Powered Query Resolution
                </span>
              </div>
            </div>

            <div className="auth-brand-content">
              <h1>
                Turn your documents
                <br />
                into <span>answers.</span>
              </h1>
              <p className="auth-brand-description">
                Search uploaded documents, ask grounded questions in natural
                language, and get structured insights from your data.
              </p>
            </div>
          </div>

          {/* Centered Product Flow Illustration */}
          <div className="auth-pipeline-viz" aria-hidden="true">
            <div className="auth-viz-halo" />

            <svg
              className="auth-viz-connectors"
              viewBox="0 0 600 230"
              fill="none"
              preserveAspectRatio="none"
            >
              <path
                className="auth-viz-path-base"
                d="M 168 62 C 212 62, 214 115, 250 115"
              />
              <path
                className="auth-viz-path-flow"
                d="M 168 62 C 212 62, 214 115, 250 115"
              />
              <path
                className="auth-viz-path-base"
                d="M 172 115 L 250 115"
              />
              <path
                className="auth-viz-path-flow auth-viz-path-delay"
                d="M 172 115 L 250 115"
              />
              <path
                className="auth-viz-path-base"
                d="M 168 168 C 212 168, 214 115, 250 115"
              />
              <path
                className="auth-viz-path-flow auth-viz-path-delay-2"
                d="M 168 168 C 212 168, 214 115, 250 115"
              />
              <circle className="auth-viz-node" cx="204" cy="76" r="3.5" />
              <circle className="auth-viz-node" cx="206" cy="115" r="3.5" />
              <circle className="auth-viz-node" cx="204" cy="154" r="3.5" />
            </svg>

            <div className="auth-viz-deck">
              <div className="auth-viz-doc-back" />
              <div className="auth-viz-doc-stack">
                <div className="auth-viz-file-card auth-viz-file-top">
                  <span className="auth-file-badge pdf">PDF</span>
                  <strong>Policy_Guide.pdf</strong>
                </div>
                <div className="auth-viz-file-card auth-viz-file-mid">
                  <span className="auth-file-badge csv">X</span>
                  <strong>Q4_Metrics.csv</strong>
                </div>
                <div className="auth-viz-file-card auth-viz-file-bot">
                  <span className="auth-file-badge doc">W</span>
                  <strong>Reports.docx</strong>
                </div>
                <span className="auth-viz-more">+ More files...</span>
              </div>
            </div>

            <div className="auth-viz-hub-wrap">
              <div className="auth-viz-hub">IQ</div>
              <span className="auth-viz-arrow">
                <ArrowRightIcon size={18} />
              </span>
            </div>

            <div className="auth-viz-results">
              <div className="auth-viz-prompt-card">
                <span className="auth-viz-prompt-icon">
                  <MessageIcon size={13} />
                </span>
                <span>What are the key insights?</span>
              </div>

              <div className="auth-viz-answer-card">
                <div className="auth-viz-answer-head">
                  <ChartIcon size={14} />
                  <strong>Here are the key insights:</strong>
                </div>
                <ul>
                  <li>
                    Revenue grew by <strong>18.4%</strong>
                  </li>
                  <li>Customer base increased</li>
                  <li>Operational costs optimized</li>
                </ul>
                <span className="auth-viz-details-link">
                  View details &rarr;
                </span>
              </div>
            </div>
          </div>

          {/* Bottom 3 horizontally aligned feature highlights */}
          <div className="auth-capabilities">
            <div className="auth-capability-item">
              <span className="auth-capability-icon" aria-hidden="true">
                <SearchIcon size={19} />
              </span>
              <strong>
                Intelligent
                <br />
                Document Search
              </strong>
            </div>

            <div className="auth-capability-item">
              <span className="auth-capability-icon" aria-hidden="true">
                <SparklesIcon size={19} />
              </span>
              <strong>
                AI-Powered
                <br />
                Answers
              </strong>
            </div>

            <div className="auth-capability-item">
              <span className="auth-capability-icon" aria-hidden="true">
                <DatabaseIcon size={19} />
              </span>
              <strong>
                Structured Data
                <br />
                Analysis
              </strong>
            </div>
          </div>
        </section>

        {/* Right panel: Compact white authentication card */}
        <section className="auth-form-panel">
          <div className="auth-card">
            {mode !== "forgot" ? (
              <div
                className="auth-mode-tabs"
                role="tablist"
                aria-label="Authentication mode"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === "login"}
                  className={`auth-mode-tab ${mode === "login" ? "active" : ""}`}
                  onClick={() => changeMode("login")}
                >
                  <LogInIcon size={15} />
                  <span>Sign In</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === "signup"}
                  className={`auth-mode-tab ${mode === "signup" ? "active" : ""}`}
                  onClick={() => changeMode("signup")}
                >
                  <UserPlusIcon size={15} />
                  <span>Create Account</span>
                </button>
              </div>
            ) : (
              <div className="auth-forgot-header">
                <button
                  type="button"
                  className="auth-back-button"
                  onClick={() => changeMode("login")}
                >
                  <ArrowLeftIcon size={15} />
                  <span>Back to sign in</span>
                </button>

                <ol className="auth-stepper" aria-label="Password reset steps">
                  {forgotSteps.map((step, idx) => {
                    const isCompleted = activeForgotIndex > idx;
                    const isCurrent = activeForgotIndex === idx;

                    return (
                      <li
                        key={step.id}
                        className={`auth-step ${isCurrent ? "current" : ""} ${
                          isCompleted ? "completed" : ""
                        }`}
                        aria-current={isCurrent ? "step" : undefined}
                      >
                        <span className="auth-step-dot" aria-hidden="true">
                          {isCompleted ? <CheckIcon size={11} /> : idx + 1}
                        </span>
                        <span className="auth-step-label">{step.label}</span>
                      </li>
                    );
                  })}
                </ol>
              </div>
            )}

            <div className="auth-card-heading">
              <h2>{cardHeading}</h2>
              <p className="auth-subtitle">{cardSubtitle}</p>
            </div>

            <div key={stageKey} className="auth-form-stage">
              {mode !== "forgot" && (
                <form onSubmit={handleSubmit} className="auth-form">
                  {mode === "signup" && (
                    <label>
                      Full name
                      <div className="auth-input-wrapper">
                        <span className="auth-input-icon" aria-hidden="true">
                          <UserIcon size={16} />
                        </span>
                        <input
                          type="text"
                          value={name}
                          onChange={(event) => setName(event.target.value)}
                          minLength={2}
                          maxLength={100}
                          autoComplete="name"
                          required
                          placeholder="Enter your full name"
                        />
                      </div>
                    </label>
                  )}

                  <label>
                    Email address
                    <div className="auth-input-wrapper">
                      <span className="auth-input-icon" aria-hidden="true">
                        <MailIcon size={16} />
                      </span>
                      <input
                        type="email"
                        value={email}
                        onChange={(event) => setEmail(event.target.value)}
                        autoComplete="email"
                        required
                        placeholder="name@company.com"
                      />
                    </div>
                  </label>

                  <label>
                    Password
                    <div className="auth-password-wrapper auth-input-wrapper">
                      <span className="auth-input-icon" aria-hidden="true">
                        <LockIcon size={16} />
                      </span>
                      <input
                        type={showPassword ? "text" : "password"}
                        value={password}
                        onChange={(event) => setPassword(event.target.value)}
                        minLength={mode === "signup" ? 12 : undefined}
                        maxLength={128}
                        aria-describedby={
                          mode === "signup"
                            ? "signup-password-strength"
                            : undefined
                        }
                        autoComplete={
                          mode === "login"
                            ? "current-password"
                            : "new-password"
                        }
                        required
                        placeholder={
                          mode === "signup"
                            ? "Minimum 12 characters"
                            : "Enter your password"
                        }
                      />

                      <button
                        type="button"
                        className="auth-password-toggle"
                        aria-label={
                          showPassword ? "Hide password" : "Show password"
                        }
                        aria-pressed={showPassword}
                        onClick={() => setShowPassword(!showPassword)}
                      >
                        {showPassword ? (
                          <EyeOffIcon size={16} />
                        ) : (
                          <EyeIcon size={16} />
                        )}
                      </button>
                    </div>

                    {mode === "signup" && (
                      <PasswordStrengthMeter
                        id="signup-password-strength"
                        value={password}
                      />
                    )}
                  </label>

                  {mode === "login" && (
                    <div className="auth-forgot-row">
                      <button
                        type="button"
                        className="auth-forgot-link"
                        onClick={() => changeMode("forgot")}
                      >
                        Forgot Password?
                      </button>
                    </div>
                  )}

                  {mode === "signup" && (
                    <label>
                      Confirm password
                      <div className="auth-input-wrapper">
                        <span className="auth-input-icon" aria-hidden="true">
                          <LockIcon size={16} />
                        </span>
                        <input
                          type={showPassword ? "text" : "password"}
                          value={signupConfirmPassword}
                          onChange={(event) =>
                            setSignupConfirmPassword(event.target.value)
                          }
                          minLength={12}
                          maxLength={128}
                          autoComplete="new-password"
                          required
                          placeholder="Re-enter your password"
                        />
                      </div>
                    </label>
                  )}

                  {error && (
                    <p className="auth-error" role="alert">
                      <AlertCircleIcon size={15} />
                      <span>{error}</span>
                    </p>
                  )}

                  {success && (
                    <p className="auth-success" role="status">
                      <CheckIcon size={15} />
                      <span>{success}</span>
                    </p>
                  )}

                  <button
                    type="submit"
                    className="auth-submit"
                    disabled={loading}
                  >
                    {loading ? (
                      <span className="auth-spinner" aria-hidden="true" />
                    ) : mode === "login" ? (
                      <LogInIcon size={16} />
                    ) : (
                      <UserPlusIcon size={16} />
                    )}
                    <span>
                      {loading
                        ? mode === "login"
                          ? "Signing in..."
                          : "Creating account..."
                        : mode === "login"
                          ? "Sign In"
                          : "Create Account"}
                    </span>
                  </button>
                </form>
              )}

              {mode === "forgot" && forgotStage === "request" && (
                <form onSubmit={handleForgotRequest} className="auth-form">
                  <label>
                    Registered email or mobile number
                    <div className="auth-input-wrapper">
                      <span className="auth-input-icon" aria-hidden="true">
                        <MailIcon size={16} />
                      </span>
                      <input
                        type="text"
                        value={identifier}
                        onChange={(event) => setIdentifier(event.target.value)}
                        autoComplete="username"
                        required
                        minLength={3}
                        maxLength={255}
                        placeholder="name@company.com or +91 9876543210"
                      />
                    </div>
                  </label>

                  {error && (
                    <p className="auth-error" role="alert">
                      <AlertCircleIcon size={15} />
                      <span>{error}</span>
                    </p>
                  )}

                  {success && (
                    <p className="auth-success" role="status">
                      <CheckIcon size={15} />
                      <span>{success}</span>
                    </p>
                  )}

                  <button
                    type="submit"
                    className="auth-submit"
                    disabled={loading || !normalizedIdentifier}
                  >
                    {loading && (
                      <span className="auth-spinner" aria-hidden="true" />
                    )}
                    <span>
                      {loading ? "Sending code..." : "Send verification code"}
                    </span>
                  </button>
                </form>
              )}

              {mode === "forgot" && forgotStage === "verify" && (
                <form onSubmit={handleForgotVerify} className="auth-form">
                  <label>
                    Verification code
                    <span className="auth-field-hint">
                      Enter the 6-digit code sent for{" "}
                      <strong>{normalizedIdentifier}</strong>
                    </span>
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
                      placeholder="000000"
                    />
                  </label>

                  {error && (
                    <p className="auth-error" role="alert">
                      <AlertCircleIcon size={15} />
                      <span>{error}</span>
                    </p>
                  )}

                  {success && (
                    <p className="auth-success" role="status">
                      <CheckIcon size={15} />
                      <span>{success}</span>
                    </p>
                  )}

                  <button
                    type="submit"
                    className="auth-submit"
                    disabled={loading || otp.length !== 6}
                  >
                    {loading && (
                      <span className="auth-spinner" aria-hidden="true" />
                    )}
                    <span>{loading ? "Verifying..." : "Verify code"}</span>
                  </button>

                  <button
                    type="button"
                    className="auth-secondary-action"
                    onClick={handleResendForgotOtp}
                    disabled={loading || resendCooldown > 0}
                  >
                    {resendCooldown > 0
                      ? `Resend code in ${resendCooldown}s`
                      : "Resend verification code"}
                  </button>
                </form>
              )}

              {mode === "forgot" && forgotStage === "reset" && (
                <form onSubmit={handleForgotReset} className="auth-form">
                  <label>
                    New password
                    <div className="auth-password-wrapper auth-input-wrapper">
                      <span className="auth-input-icon" aria-hidden="true">
                        <LockIcon size={16} />
                      </span>
                      <input
                        type={showNewPassword ? "text" : "password"}
                        value={newPassword}
                        onChange={(event) => setNewPassword(event.target.value)}
                        minLength={12}
                        maxLength={128}
                        aria-describedby="reset-password-strength"
                        autoComplete="new-password"
                        required
                        placeholder="Minimum 12 characters"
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

                    <PasswordStrengthMeter
                      id="reset-password-strength"
                      value={newPassword}
                    />
                  </label>

                  <label>
                    Confirm new password
                    <div className="auth-input-wrapper">
                      <span className="auth-input-icon" aria-hidden="true">
                        <LockIcon size={16} />
                      </span>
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
                    </div>
                  </label>

                  {error && (
                    <p className="auth-error" role="alert">
                      <AlertCircleIcon size={15} />
                      <span>{error}</span>
                    </p>
                  )}

                  {success && (
                    <p className="auth-success" role="status">
                      <CheckIcon size={15} />
                      <span>{success}</span>
                    </p>
                  )}

                  <button
                    type="submit"
                    className="auth-submit"
                    disabled={loading}
                  >
                    {loading && (
                      <span className="auth-spinner" aria-hidden="true" />
                    )}
                    <span>
                      {loading ? "Updating password..." : "Reset password"}
                    </span>
                  </button>
                </form>
              )}

              {mode === "forgot" && forgotStage === "done" && (
                <div className="auth-reset-done">
                  <div className="auth-done-icon" aria-hidden="true">
                    <ShieldCheckIcon size={24} />
                  </div>

                  {success && (
                    <p className="auth-success" role="status">
                      <CheckIcon size={15} />
                      <span>{success}</span>
                    </p>
                  )}

                  <button
                    type="button"
                    className="auth-submit"
                    onClick={() => changeMode("login")}
                  >
                    Return to sign in
                  </button>
                </div>
              )}
            </div>

            {mode !== "forgot" && (
              <>
                <div className="auth-or-divider" aria-hidden="true">
                  <span>or</span>
                </div>

                <div className="auth-switch">
                  {mode === "login" ? (
                    <>
                      <span>Don&apos;t have an account?</span>
                      <button
                        type="button"
                        onClick={() => changeMode("signup")}
                      >
                        Create account
                      </button>
                    </>
                  ) : (
                    <>
                      <span>Already have an account?</span>
                      <button
                        type="button"
                        onClick={() => changeMode("login")}
                      >
                        Sign in
                      </button>
                    </>
                  )}
                </div>

                <div className="auth-trust-card">
                  <span className="auth-trust-icon" aria-hidden="true">
                    <ShieldCheckIcon size={18} />
                  </span>
                  <div className="auth-trust-text">
                    <strong>Your data is secure with IntelliQuery</strong>
                    <span>
                      Enterprise-grade security and privacy protection
                    </span>
                  </div>
                </div>
              </>
            )}
          </div>
        </section>
      </div>
    </main>
  );
}
