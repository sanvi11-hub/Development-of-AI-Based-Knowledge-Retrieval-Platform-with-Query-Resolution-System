import React, { useEffect, useRef, useState } from "react";
import ConfirmDialog from "../components/ConfirmDialog";
import UserAvatar from "../components/UserAvatar";
import {
  AlertCircleIcon,
  CalendarIcon,
  CameraIcon,
  CheckCircleIcon,
  MailIcon,
  PhoneIcon,
  ShieldCheckIcon,
  TrashIcon,
  UserIcon,
} from "../components/Icons";
import {
  deleteProfileAvatar,
  getProfile,
  updateProfile,
  uploadProfileAvatar,
} from "../services/api";

const ALLOWED_AVATAR_TYPES = ["image/png", "image/jpeg", "image/webp"];
const ALLOWED_AVATAR_EXTENSIONS = [".png", ".jpg", ".jpeg", ".webp"];
const MAX_AVATAR_BYTES = 2 * 1024 * 1024;

function formatMemberSince(iso) {
  if (!iso) return "Unavailable";
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return "Unavailable";
  return parsed.toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export default function ProfilePage({
  user,
  avatarUrl,
  onUserUpdate,
  onOpenSecuritySettings,
  onToast,
}) {
  const [profile, setProfile] = useState(user);
  const [loadingProfile, setLoadingProfile] = useState(false);

  const [name, setName] = useState(user?.name || "");
  const [phoneNumber, setPhoneNumber] = useState(user?.phone_number || "");
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileError, setProfileError] = useState("");
  const [profileSuccess, setProfileSuccess] = useState("");

  const [avatarFile, setAvatarFile] = useState(null);
  const [avatarPreviewUrl, setAvatarPreviewUrl] = useState(null);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [avatarError, setAvatarError] = useState("");
  const [confirmDeleteAvatar, setConfirmDeleteAvatar] = useState(false);

  const avatarInputRef = useRef(null);
  const previewUrlRef = useRef(null);

  useEffect(() => {
    setProfile(user);
    setName(user?.name || "");
    setPhoneNumber(user?.phone_number || "");
  }, [user]);

  useEffect(() => {
    let cancelled = false;

    async function loadFreshProfile() {
      setLoadingProfile(true);
      try {
        const fresh = await getProfile();
        if (!cancelled) {
          setProfile(fresh);
          setName(fresh.name || "");
          setPhoneNumber(fresh.phone_number || "");
          onUserUpdate?.(fresh);
        }
      } catch {
        // Retain current session user if background refresh fails transiently.
      } finally {
        if (!cancelled) {
          setLoadingProfile(false);
        }
      }
    }

    loadFreshProfile();

    return () => {
      cancelled = true;
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
      }
    };
  }, []);

  function clearPreview() {
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
    setAvatarPreviewUrl(null);
    setAvatarFile(null);
    if (avatarInputRef.current) {
      avatarInputRef.current.value = "";
    }
  }

  function handleSelectAvatarFile(event) {
    const file = event.target.files?.[0];
    setAvatarError("");

    if (!file) return;

    const ext = `.${file.name.split(".").pop()?.toLowerCase() || ""}`;
    if (
      !ALLOWED_AVATAR_EXTENSIONS.includes(ext) &&
      !ALLOWED_AVATAR_TYPES.includes(file.type)
    ) {
      setAvatarError("Choose a PNG, JPEG, or WebP image file.");
      event.target.value = "";
      return;
    }

    if (file.size === 0 || file.size > MAX_AVATAR_BYTES) {
      setAvatarError(
        file.size === 0
          ? "Selected image file is empty."
          : "Profile picture must be 2 MB or smaller."
      );
      event.target.value = "";
      return;
    }

    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
    }
    const nextPreview = URL.createObjectURL(file);
    previewUrlRef.current = nextPreview;
    setAvatarPreviewUrl(nextPreview);
    setAvatarFile(file);
  }

  async function handleSaveAvatar() {
    if (!avatarFile || avatarBusy) return;

    setAvatarBusy(true);
    setAvatarError("");

    try {
      const updated = await uploadProfileAvatar(avatarFile);
      setProfile(updated);
      onUserUpdate?.(updated);
      clearPreview();
      onToast?.({
        variant: "success",
        title: "Profile picture updated",
        message: "Your new avatar has been saved securely.",
        category: "security",
      });
    } catch (err) {
      setAvatarError(
        err instanceof Error ? err.message : "Failed to upload profile picture."
      );
    } finally {
      setAvatarBusy(false);
    }
  }

  async function handleConfirmRemoveAvatar() {
    setAvatarBusy(true);
    setAvatarError("");

    try {
      const updated = await deleteProfileAvatar();
      setProfile(updated);
      onUserUpdate?.(updated);
      clearPreview();
      setConfirmDeleteAvatar(false);
      onToast?.({
        variant: "info",
        title: "Profile picture removed",
        message: "Reverted to initials avatar.",
        category: "security",
      });
    } catch (err) {
      setAvatarError(
        err instanceof Error ? err.message : "Failed to remove profile picture."
      );
    } finally {
      setAvatarBusy(false);
    }
  }

  async function handleSaveProfile(event) {
    event.preventDefault();
    if (savingProfile) return;

    const trimmedName = name.trim();
    if (trimmedName.length < 2) {
      setProfileError("Full name must be at least 2 characters.");
      return;
    }

    setSavingProfile(true);
    setProfileError("");
    setProfileSuccess("");

    try {
      const updated = await updateProfile({
        name: trimmedName,
        phone_number: phoneNumber.trim() || null,
      });

      setProfile(updated);
      setName(updated.name || "");
      setPhoneNumber(updated.phone_number || "");
      onUserUpdate?.(updated);
      setProfileSuccess("Profile changes saved to your account.");
      onToast?.({
        variant: "success",
        title: "Profile updated",
        message: "Your account details were saved.",
        category: "security",
      });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Unable to update profile.";
      setProfileError(msg);
      onToast?.({
        variant: "error",
        title: "Update failed",
        message: msg,
        category: "security",
      });
    } finally {
      setSavingProfile(false);
    }
  }

  const activeProfile = profile || user;
  const displayedName = activeProfile?.name || activeProfile?.email || "Account";
  const activeAvatarSrc = avatarPreviewUrl || avatarUrl;
  const hasUnsavedProfile =
    name.trim() !== (profile?.name || "") ||
    phoneNumber.trim() !== (profile?.phone_number || "");

  return (
    <section className="profile-view" aria-label="User profile">
      <div className="profile-grid">
        {/* Profile Overview & Avatar Management */}
        <article className="saas-card profile-summary-card">
          <div className="profile-avatar-header">
            <UserAvatar
              user={activeProfile}
              avatarUrl={activeAvatarSrc}
              size="lg"
              alt={`${displayedName} avatar`}
              className="profile-avatar-frame"
            />

            <div className="profile-identity-meta">
              <div className="profile-name-row">
                <h2>{displayedName}</h2>
                <span
                  className={`status-badge ${
                    profile?.is_active !== false ? "completed" : "error"
                  }`}
                >
                  {profile?.is_active !== false ? "Active" : "Inactive"}
                </span>
              </div>
              <p>{profile?.email}</p>
              <span className="profile-role-pill">
                Role: {(profile?.role || "user").toUpperCase()}
              </span>
            </div>
          </div>

          <div className="profile-avatar-controls">
            <input
              ref={avatarInputRef}
              type="file"
              accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
              className="visually-hidden"
              onChange={handleSelectAvatarFile}
              aria-label="Choose profile picture"
            />

            <button
              type="button"
              className="btn-secondary"
              disabled={avatarBusy}
              onClick={() => avatarInputRef.current?.click()}
            >
              <CameraIcon size={15} />
              <span>
                {profile?.has_avatar ? "Replace photo" : "Upload photo"}
              </span>
            </button>

            {avatarFile && (
              <>
                <button
                  type="button"
                  className="btn-primary"
                  disabled={avatarBusy}
                  onClick={handleSaveAvatar}
                >
                  {avatarBusy ? "Uploading..." : "Save photo"}
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={avatarBusy}
                  onClick={clearPreview}
                >
                  Cancel
                </button>
              </>
            )}

            {profile?.has_avatar && !avatarFile && (
              <button
                type="button"
                className="btn-ghost-sm danger"
                disabled={avatarBusy}
                onClick={() => setConfirmDeleteAvatar(true)}
              >
                <TrashIcon size={14} />
                <span>Remove</span>
              </button>
            )}
          </div>

          <p className="profile-avatar-hint">
            PNG, JPEG, or WebP up to 2 MB. Images are access-controlled per
            account.
          </p>

          {avatarError && (
            <p className="auth-error" role="alert">
              <AlertCircleIcon size={15} />
              <span>{avatarError}</span>
            </p>
          )}

          <div className="profile-facts-divider" />

          <h3 className="profile-subhead">Account details</h3>
          <dl className="profile-facts-list">
            <div>
              <dt>
                <MailIcon size={14} />
                <span>Email</span>
              </dt>
              <dd>
                <span>{profile?.email}</span>
                <span
                  className={`status-badge ${
                    profile?.email_verified ? "completed" : "not_started"
                  }`}
                >
                  {profile?.email_verified ? "Verified" : "Unverified"}
                </span>
              </dd>
            </div>

            <div>
              <dt>
                <PhoneIcon size={14} />
                <span>Phone</span>
              </dt>
              <dd>
                <span>{profile?.phone_number || "Not added"}</span>
                {profile?.phone_number && (
                  <span
                    className={`status-badge ${
                      profile?.phone_verified ? "completed" : "not_started"
                    }`}
                  >
                    {profile?.phone_verified ? "Verified" : "Unverified"}
                  </span>
                )}
              </dd>
            </div>

            <div>
              <dt>
                <CalendarIcon size={14} />
                <span>Account Created</span>
              </dt>
              <dd>{formatMemberSince(profile?.created_at)}</dd>
            </div>

            <div>
              <dt>
                <ShieldCheckIcon size={14} />
                <span>Recovery Channel</span>
              </dt>
              <dd>
                {(profile?.preferred_verification || "email").toUpperCase()} OTP
              </dd>
            </div>
          </dl>

          {typeof onOpenSecuritySettings === "function" && (
            <div className="profile-security-link-box">
              <span>Need to update your password or revoke old sessions?</span>
              <button
                type="button"
                className="btn-link"
                onClick={onOpenSecuritySettings}
              >
                Open Security Settings
              </button>
            </div>
          )}
        </article>

        {/* Edit Profile Form */}
        <article className="saas-card profile-edit-card">
          <div className="saas-card-header">
            <div>
              <h2>Edit Profile</h2>
              <p>
                Update your display details. Protected fields such as role and
                verification status remain read-only.
              </p>
            </div>
            {loadingProfile && <span className="status-badge">Syncing...</span>}
          </div>

          <form onSubmit={handleSaveProfile} className="profile-edit-form">
            <label htmlFor="profile-full-name">
              Full name
              <input
                id="profile-full-name"
                type="text"
                value={name}
                onChange={(event) => setName(event.target.value)}
                minLength={2}
                maxLength={100}
                required
                disabled={savingProfile}
                placeholder="Your full name"
              />
            </label>

            <label htmlFor="profile-email-readonly">
              Email address (read-only)
              <input
                id="profile-email-readonly"
                type="email"
                value={profile?.email || ""}
                readOnly
                disabled
              />
            </label>

            <label htmlFor="profile-phone">
              Phone number (optional)
              <input
                id="profile-phone"
                type="tel"
                value={phoneNumber}
                onChange={(event) => setPhoneNumber(event.target.value)}
                maxLength={20}
                disabled={savingProfile}
                placeholder="+91 98765 43210"
              />
              <small className="field-helper">
                International digits with country code (8–15 digits). Leave
                blank to clear.
              </small>
            </label>

            <label htmlFor="profile-role-readonly">
              Account role (protected)
              <input
                id="profile-role-readonly"
                type="text"
                value={(profile?.role || "user").toUpperCase()}
                readOnly
                disabled
              />
            </label>

            {profileError && (
              <p className="auth-error" role="alert">
                <AlertCircleIcon size={15} />
                <span>{profileError}</span>
              </p>
            )}

            {profileSuccess && (
              <p className="auth-success" role="status">
                <CheckCircleIcon size={15} />
                <span>{profileSuccess}</span>
              </p>
            )}

            <div className="profile-form-actions">
              <button
                type="submit"
                className="btn-primary"
                disabled={savingProfile || !hasUnsavedProfile}
              >
                {savingProfile ? "Saving changes..." : "Save profile"}
              </button>

              {hasUnsavedProfile && (
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={savingProfile}
                  onClick={() => {
                    setName(profile?.name || "");
                    setPhoneNumber(profile?.phone_number || "");
                    setProfileError("");
                    setProfileSuccess("");
                  }}
                >
                  Discard
                </button>
              )}
            </div>
          </form>
        </article>
      </div>

      <ConfirmDialog
        isOpen={confirmDeleteAvatar}
        title="Remove profile picture?"
        message="Your uploaded avatar image will be permanently deleted and replaced by your initials."
        confirmLabel="Remove photo"
        loading={avatarBusy}
        onCancel={() => setConfirmDeleteAvatar(false)}
        onConfirm={handleConfirmRemoveAvatar}
      />
    </section>
  );
}
