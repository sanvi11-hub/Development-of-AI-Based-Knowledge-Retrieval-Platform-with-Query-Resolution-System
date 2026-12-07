import React, { useCallback, useEffect, useRef, useState } from "react";

import AuthPage from "./pages/AuthPage";
import ChatPage from "./pages/ChatPage";
import {
  clearToken,
  fetchProfileAvatarUrl,
  getCurrentUser,
  getToken,
  logout,
} from "./services/api";
import {
  applyDensity,
  applyTheme,
  DENSITY_STORAGE_KEY,
  getStoredDensity,
  getStoredTheme,
  THEME_STORAGE_KEY,
} from "./utils/preferences";

export default function App() {
  const [user, setUser] = useState(null);
  const [avatarUrl, setAvatarUrl] = useState(null);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [sessionNotice, setSessionNotice] = useState("");
  const [theme, setTheme] = useState(() => getStoredTheme());
  const [density, setDensity] = useState(() => getStoredDensity());
  const avatarUrlRef = useRef(null);

  const replaceAvatarUrl = useCallback((nextUrl) => {
    if (avatarUrlRef.current) {
      URL.revokeObjectURL(avatarUrlRef.current);
    }
    avatarUrlRef.current = nextUrl;
    setAvatarUrl(nextUrl);
  }, []);

  const loadAvatar = useCallback(
    async (hasAvatar) => {
      if (!hasAvatar || !getToken()) {
        replaceAvatarUrl(null);
        return;
      }

      try {
        const blobUrl = await fetchProfileAvatarUrl();
        replaceAvatarUrl(blobUrl);
      } catch {
        replaceAvatarUrl(null);
      }
    },
    [replaceAvatarUrl]
  );

  useEffect(() => {
    return () => {
      if (avatarUrlRef.current) {
        URL.revokeObjectURL(avatarUrlRef.current);
      }
    };
  }, []);

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  useEffect(() => {
    applyDensity(density);
  }, [density]);

  useEffect(() => {
    function handleStorageChange(event) {
      if (event.key === THEME_STORAGE_KEY) {
        setTheme(getStoredTheme());
      } else if (event.key === DENSITY_STORAGE_KEY) {
        setDensity(getStoredDensity());
      } else if (event.key === "ai_query_access_token" && !event.newValue) {
        replaceAvatarUrl(null);
        setUser(null);
      }
    }

    function handleUnauthorized() {
      clearToken();
      replaceAvatarUrl(null);
      setUser(null);
      setSessionNotice("Your session has expired. Please sign in again.");
    }

    window.addEventListener("storage", handleStorageChange);
    window.addEventListener("intelliquery:unauthorized", handleUnauthorized);
    return () => {
      window.removeEventListener("storage", handleStorageChange);
      window.removeEventListener(
        "intelliquery:unauthorized",
        handleUnauthorized
      );
    };
  }, [replaceAvatarUrl]);

  useEffect(() => {
    let cancelled = false;

    async function restoreSession() {
      if (!getToken()) {
        setCheckingAuth(false);
        return;
      }

      try {
        const currentUser = await getCurrentUser();

        if (!cancelled) {
          setUser(currentUser);
          loadAvatar(Boolean(currentUser?.has_avatar));
        }
      } catch {
        clearToken();
      } finally {
        if (!cancelled) {
          setCheckingAuth(false);
        }
      }
    }

    restoreSession();

    return () => {
      cancelled = true;
    };
  }, [loadAvatar]);

  async function handleLogin(loggedInUser) {
    setSessionNotice("");
    setUser(loggedInUser);
    loadAvatar(Boolean(loggedInUser?.has_avatar));
    try {
      const freshUser = await getCurrentUser();
      setUser(freshUser);
      await loadAvatar(Boolean(freshUser?.has_avatar));
    } catch {
      // Keep login user object if immediate follow-up /me fails transiently.
    }
  }

  function handleUserUpdate(updatedUser) {
    setUser(updatedUser);
    loadAvatar(Boolean(updatedUser?.has_avatar));
  }

  function handleLogout() {
    logout();
    replaceAvatarUrl(null);
    setSessionNotice("");
    setUser(null);
    if (typeof window !== "undefined" && window.location.hash) {
      window.history.replaceState(
        null,
        "",
        `${window.location.pathname}${window.location.search}`
      );
    }
  }

  function handleThemeChange(nextTheme) {
    setTheme(applyTheme(nextTheme));
  }

  function handleDensityChange(nextDensity) {
    setDensity(applyDensity(nextDensity));
  }

  if (checkingAuth) {
    return (
      <main className="app-loading" role="status">
        Checking your session...
      </main>
    );
  }

  if (!user) {
    return <AuthPage onLogin={handleLogin} initialNotice={sessionNotice} />;
  }

  return (
    <ChatPage
      user={user}
      avatarUrl={avatarUrl}
      onUserUpdate={handleUserUpdate}
      onRefreshAvatar={() => loadAvatar(Boolean(user?.has_avatar))}
      onLogout={handleLogout}
      theme={theme}
      onThemeChange={handleThemeChange}
      density={density}
      onDensityChange={handleDensityChange}
    />
  );
}
