export const THEME_STORAGE_KEY = "intelliquery_theme";
export const DENSITY_STORAGE_KEY = "intelliquery_density";

export const VALID_THEMES = ["light", "dark", "system"];
export const VALID_DENSITIES = ["comfortable", "compact"];

export function getStoredTheme() {
  try {
    const value = localStorage.getItem(THEME_STORAGE_KEY);
    return VALID_THEMES.includes(value) ? value : "light";
  } catch {
    return "light";
  }
}

export function getStoredDensity() {
  try {
    const value = localStorage.getItem(DENSITY_STORAGE_KEY);
    return VALID_DENSITIES.includes(value) ? value : "comfortable";
  } catch {
    return "comfortable";
  }
}

export function getSystemPrefersDark() {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

export function applyTheme(theme) {
  const safeTheme = VALID_THEMES.includes(theme) ? theme : "light";

  if (typeof document !== "undefined") {
    document.documentElement.dataset.theme = safeTheme;

    const meta = document.querySelector('meta[name="color-scheme"]');
    if (meta) {
      meta.content = safeTheme === "system" ? "light dark" : safeTheme;
    }
  }

  try {
    localStorage.setItem(THEME_STORAGE_KEY, safeTheme);
  } catch {
    // Ignore storage quota / privacy mode errors; theme still applies in DOM.
  }

  return safeTheme;
}

export function applyDensity(density) {
  const safeDensity = VALID_DENSITIES.includes(density)
    ? density
    : "comfortable";

  if (typeof document !== "undefined") {
    document.documentElement.dataset.density = safeDensity;
  }

  try {
    localStorage.setItem(DENSITY_STORAGE_KEY, safeDensity);
  } catch {
    // Ignore storage errors; density still applies in DOM.
  }

  return safeDensity;
}
