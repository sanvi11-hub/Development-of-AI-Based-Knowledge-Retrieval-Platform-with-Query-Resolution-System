/**
 * Derive uppercase initials (1-2 characters) from the user's name or email.
 */
export function getUserInitials(userOrName, emailFallback = "") {
  const rawName =
    typeof userOrName === "object" && userOrName !== null
      ? userOrName.name
      : userOrName;
  const rawEmail =
    typeof userOrName === "object" && userOrName !== null
      ? userOrName.email || emailFallback
      : emailFallback;

  const parts = String(rawName || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  if (parts.length >= 2) {
    return `${parts[0].charAt(0)}${parts[parts.length - 1].charAt(0)}`.toUpperCase();
  }
  if (parts.length === 1) {
    return parts[0].charAt(0).toUpperCase();
  }
  const emailTrimmed = String(rawEmail || "").trim();
  if (emailTrimmed) {
    return emailTrimmed.charAt(0).toUpperCase();
  }
  return "U";
}

export function getUserDisplayName(user, fallback = "Account") {
  const name = String(user?.name || "").trim();
  if (name) return name;
  const email = String(user?.email || "").trim();
  if (email) return email;
  return fallback;
}
