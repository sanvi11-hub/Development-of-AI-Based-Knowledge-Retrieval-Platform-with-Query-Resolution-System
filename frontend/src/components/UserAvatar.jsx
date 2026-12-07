import React, { useEffect, useState } from "react";
import { getUserDisplayName, getUserInitials } from "../utils/user";

export default function UserAvatar({
  user = null,
  avatarUrl = null,
  size = "sm",
  alt,
  className = "",
  decorative = false,
}) {
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [avatarUrl]);

  const displayName = getUserDisplayName(user);
  const initials = getUserInitials(user);
  const resolvedAlt = decorative ? "" : alt || `${displayName} avatar`;
  const showImage = Boolean(avatarUrl) && !imgError;

  return (
    <span
      className={`user-avatar user-avatar-${size} ${className}`.trim()}
      aria-hidden={decorative ? "true" : undefined}
    >
      {showImage ? (
        <img
          src={avatarUrl}
          alt={resolvedAlt}
          className="user-avatar-img"
          onError={() => setImgError(true)}
        />
      ) : (
        <span className="user-avatar-initials" aria-hidden="true">
          {initials}
        </span>
      )}
    </span>
  );
}
