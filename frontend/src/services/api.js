const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL || "http://127.0.0.1:8000";

const TOKEN_KEY = "ai_query_access_token";

export function getToken() {
  return localStorage.getItem(TOKEN_KEY);
}

export function saveToken(token) {
  localStorage.setItem(TOKEN_KEY, token);
}

export function clearToken() {
  localStorage.removeItem(TOKEN_KEY);
}

function notifyUnauthorizedIfAuthenticated(hadAuthHeader) {
  if (hadAuthHeader && typeof window !== "undefined") {
    clearToken();
    window.dispatchEvent(new CustomEvent("intelliquery:unauthorized"));
  }
}

async function readResponse(response, { hadAuthHeader = false } = {}) {
  const data = await response.json().catch(() => ({}));

  if (response.status === 401 && hadAuthHeader) {
    notifyUnauthorizedIfAuthenticated(true);
  }

  if (!response.ok) {
    let message = `Request failed (${response.status})`;

    if (typeof data.detail === "string") {
      message = data.detail;
    } else if (Array.isArray(data.detail) && data.detail.length > 0) {
      message = data.detail
        .map((item) => item?.msg || "")
        .filter(Boolean)
        .join(" ");
    }

    throw new Error(message || `Request failed (${response.status})`);
  }

  return data;
}

function authHeaders() {
  const token = getToken();

  return token ? { Authorization: `Bearer ${token}` } : {};
}

// Register a new account without OTP verification.
export async function signup({ name, email, password }) {
  const response = await fetch(`${API_BASE_URL}/api/auth/signup`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name,
      email,
      password,
    }),
  });

  return readResponse(response);
}

// Request a password-reset OTP for an existing account.
export async function requestForgotPassword({ identifier }) {
  const response = await fetch(
    `${API_BASE_URL}/api/auth/password/forgot/request`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ identifier }),
    }
  );

  return readResponse(response);
}

// Verify a six-digit password-reset OTP and obtain a short-lived reset token.
export async function verifyForgotPassword({ identifier, otp }) {
  const response = await fetch(
    `${API_BASE_URL}/api/auth/password/forgot/verify`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ identifier, otp }),
    }
  );

  return readResponse(response);
}

// Complete password reset using a verified reset token.
export async function resetForgotPassword({ reset_token, new_password }) {
  const response = await fetch(
    `${API_BASE_URL}/api/auth/password/forgot/reset`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reset_token, new_password }),
    }
  );

  return readResponse(response);
}

// Request a password-change OTP for the authenticated user.
export async function requestChangePasswordOtp() {
  const headers = authHeaders();
  const response = await fetch(
    `${API_BASE_URL}/api/auth/password/change/request`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...headers,
      },
    }
  );

  return readResponse(response, { hadAuthHeader: Boolean(headers.Authorization) });
}

// Verify a password-change OTP for the authenticated user.
export async function verifyChangePasswordOtp({ otp }) {
  const headers = authHeaders();
  const response = await fetch(
    `${API_BASE_URL}/api/auth/password/change/verify`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...headers,
      },
      body: JSON.stringify({ otp }),
    }
  );

  return readResponse(response, { hadAuthHeader: Boolean(headers.Authorization) });
}

// Confirm the authenticated user's new password after OTP verification.
export async function confirmChangePassword({
  change_token,
  new_password,
  confirm_password,
}) {
  const headers = authHeaders();
  const response = await fetch(
    `${API_BASE_URL}/api/auth/password/change/confirm`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...headers,
      },
      body: JSON.stringify({
        change_token,
        new_password,
        confirm_password,
      }),
    }
  );

  const data = await readResponse(response, {
    hadAuthHeader: Boolean(headers.Authorization),
  });

  if (data.access_token) {
    saveToken(data.access_token);
  }

  return data;
}

// Login an account and persist JWT access token.
export async function login(email, password) {
  const formData = new URLSearchParams();
  formData.set("username", email);
  formData.set("password", password);

  const response = await fetch(`${API_BASE_URL}/api/auth/login`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: formData.toString(),
  });

  const data = await readResponse(response);
  saveToken(data.access_token);

  return data;
}

export async function getCurrentUser() {
  const headers = authHeaders();
  const response = await fetch(`${API_BASE_URL}/api/auth/me`, {
    headers,
  });

  return readResponse(response, { hadAuthHeader: Boolean(headers.Authorization) });
}

export async function revokeOtherSessions() {
  const headers = authHeaders();
  const response = await fetch(`${API_BASE_URL}/api/auth/sessions/revoke-all`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...headers,
    },
  });

  const data = await readResponse(response, {
    hadAuthHeader: Boolean(headers.Authorization),
  });

  if (data.access_token) {
    saveToken(data.access_token);
  }

  return data;
}

export function logout() {
  clearToken();
}

// Profile & Notification Preferences
export async function getProfile() {
  const headers = authHeaders();
  const response = await fetch(`${API_BASE_URL}/api/profile`, { headers });
  return readResponse(response, { hadAuthHeader: Boolean(headers.Authorization) });
}

export async function updateProfile({ name, phone_number }) {
  const headers = authHeaders();
  const response = await fetch(`${API_BASE_URL}/api/profile`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      ...headers,
    },
    body: JSON.stringify({
      name,
      phone_number: phone_number || null,
    }),
  });
  return readResponse(response, { hadAuthHeader: Boolean(headers.Authorization) });
}

export async function updateNotificationPreferences(preferences) {
  const headers = authHeaders();
  const response = await fetch(`${API_BASE_URL}/api/profile/notifications`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      ...headers,
    },
    body: JSON.stringify(preferences),
  });
  return readResponse(response, { hadAuthHeader: Boolean(headers.Authorization) });
}

export async function uploadProfileAvatar(file) {
  const headers = authHeaders();
  const formData = new FormData();
  formData.append("file", file);

  const response = await fetch(`${API_BASE_URL}/api/profile/avatar`, {
    method: "POST",
    headers,
    body: formData,
  });
  return readResponse(response, { hadAuthHeader: Boolean(headers.Authorization) });
}

export async function fetchProfileAvatarUrl() {
  const headers = authHeaders();
  const response = await fetch(`${API_BASE_URL}/api/profile/avatar`, {
    headers,
  });
  if (response.status === 404) {
    return null;
  }
  if (response.status === 401 && headers.Authorization) {
    notifyUnauthorizedIfAuthenticated(true);
    throw new Error("Invalid or expired authentication token.");
  }
  if (!response.ok) {
    throw new Error("Unable to load profile picture.");
  }
  const blob = await response.blob();
  return URL.createObjectURL(blob);
}

export async function deleteProfileAvatar() {
  const headers = authHeaders();
  const response = await fetch(`${API_BASE_URL}/api/profile/avatar`, {
    method: "DELETE",
    headers,
  });
  return readResponse(response, { hadAuthHeader: Boolean(headers.Authorization) });
}

// WhatsApp Integration
export async function getWhatsAppStatus() {
  const headers = authHeaders();
  const response = await fetch(`${API_BASE_URL}/api/whatsapp/status`, {
    headers,
    cache: "no-store",
  });
  return readResponse(response, { hadAuthHeader: Boolean(headers.Authorization) });
}

export async function generateWhatsAppLinkCode() {
  const headers = authHeaders();
  const response = await fetch(`${API_BASE_URL}/api/whatsapp/link-code`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...headers,
    },
  });

  return readResponse(response, { hadAuthHeader: Boolean(headers.Authorization) });
}

export async function unlinkWhatsAppAccount() {
  const headers = authHeaders();
  const response = await fetch(`${API_BASE_URL}/api/whatsapp/link`, {
    method: "DELETE",
    headers,
  });
  return readResponse(response, { hadAuthHeader: Boolean(headers.Authorization) });
}

export async function retryWhatsAppMessage(messageId) {
  const headers = authHeaders();
  const response = await fetch(
    `${API_BASE_URL}/api/whatsapp/retry/${encodeURIComponent(messageId)}`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...headers,
      },
    }
  );

  return readResponse(response, { hadAuthHeader: Boolean(headers.Authorization) });
}

export async function dismissWhatsAppFailedMessage(messageId) {
  const headers = authHeaders();
  const response = await fetch(
    `${API_BASE_URL}/api/whatsapp/retry/${encodeURIComponent(messageId)}`,
    {
      method: "DELETE",
      headers,
    }
  );

  return readResponse(response, { hadAuthHeader: Boolean(headers.Authorization) });
}

// Conversations & Queries
export async function askQuestion(
  question,
  conversationId,
  documentId = null
) {
  const headers = authHeaders();
  const response = await fetch(`${API_BASE_URL}/api/query`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...headers,
    },
    body: JSON.stringify({
      question,
      conversation_id: conversationId || null,
      document_id: documentId || null,
    }),
  });

  return readResponse(response, { hadAuthHeader: Boolean(headers.Authorization) });
}

export async function getConversations() {
  const headers = authHeaders();
  const response = await fetch(`${API_BASE_URL}/api/conversations`, {
    headers,
  });
  return readResponse(response, { hadAuthHeader: Boolean(headers.Authorization) });
}

export async function createConversation({ title = "New Workspace", document_id = null } = {}) {
  const headers = authHeaders();
  const response = await fetch(`${API_BASE_URL}/api/conversations`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...headers,
    },
    body: JSON.stringify({ title, document_id }),
  });
  return readResponse(response, { hadAuthHeader: Boolean(headers.Authorization) });
}

export async function updateConversation(conversationId, payload) {
  const headers = authHeaders();
  const response = await fetch(
    `${API_BASE_URL}/api/conversations/${encodeURIComponent(conversationId)}`,
    {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        ...headers,
      },
      body: JSON.stringify(payload),
    }
  );
  return readResponse(response, { hadAuthHeader: Boolean(headers.Authorization) });
}

export async function clearConversationMessages(conversationId) {
  const headers = authHeaders();
  const response = await fetch(
    `${API_BASE_URL}/api/conversations/${encodeURIComponent(conversationId)}/clear`,
    {
      method: "POST",
      headers,
    }
  );
  return readResponse(response, { hadAuthHeader: Boolean(headers.Authorization) });
}

export async function deleteConversation(conversationId) {
  const headers = authHeaders();
  const response = await fetch(
    `${API_BASE_URL}/api/conversations/${encodeURIComponent(conversationId)}`,
    {
      method: "DELETE",
      headers,
    }
  );
  return readResponse(response, { hadAuthHeader: Boolean(headers.Authorization) });
}

export async function getConversationHistory(conversationId) {
  const headers = authHeaders();
  const response = await fetch(
    `${API_BASE_URL}/api/history/${encodeURIComponent(conversationId)}`,
    {
      headers,
    }
  );

  return readResponse(response, { hadAuthHeader: Boolean(headers.Authorization) });
}

export async function getBackendHealth() {
  const response = await fetch(`${API_BASE_URL}/health`);
  return readResponse(response);
}

export async function getAnalyticsSummary() {
  const headers = authHeaders();
  const response = await fetch(`${API_BASE_URL}/api/analytics/summary`, {
    headers,
  });

  return readResponse(response, { hadAuthHeader: Boolean(headers.Authorization) });
}

// Documents
export async function uploadDocument(file, options = {}) {
  const { onProgress, onStageChange } =
    typeof options === "function" ? { onProgress: options } : options || {};

  if (!onProgress && !onStageChange) {
    const headers = authHeaders();
    const formData = new FormData();
    formData.append("file", file);

    const response = await fetch(`${API_BASE_URL}/api/upload`, {
      method: "POST",
      headers,
      body: formData,
    });

    return readResponse(response, { hadAuthHeader: Boolean(headers.Authorization) });
  }

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const formData = new FormData();
    formData.append("file", file);

    xhr.open("POST", `${API_BASE_URL}/api/upload`);

    const token = getToken();
    const hadAuthHeader = Boolean(token);
    if (token) {
      xhr.setRequestHeader("Authorization", `Bearer ${token}`);
    }

    onStageChange?.("uploading");

    xhr.upload.addEventListener("progress", (event) => {
      if (event.lengthComputable && event.total > 0) {
        const percent = Math.min(
          100,
          Math.round((event.loaded / event.total) * 100)
        );
        onProgress?.(percent);
      }
    });

    xhr.upload.addEventListener("load", () => {
      onProgress?.(100);
      onStageChange?.("processing");
    });

    xhr.addEventListener("load", () => {
      let data = {};
      try {
        data = xhr.responseText ? JSON.parse(xhr.responseText) : {};
      } catch {
        data = {};
      }

      if (xhr.status === 401 && hadAuthHeader) {
        notifyUnauthorizedIfAuthenticated(true);
      }

      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(data);
        return;
      }

      let message = `Request failed (${xhr.status})`;
      if (typeof data.detail === "string") {
        message = data.detail;
      } else if (Array.isArray(data.detail) && data.detail.length > 0) {
        message = data.detail
          .map((item) => item?.msg || "")
          .filter(Boolean)
          .join(" ");
      }

      reject(new Error(message || `Request failed (${xhr.status})`));
    });

    xhr.addEventListener("error", () => {
      reject(new Error("Network error while uploading the document."));
    });

    xhr.addEventListener("abort", () => {
      reject(new Error("Document upload was cancelled."));
    });

    xhr.send(formData);
  });
}

export async function getUploadedDocuments() {
  const headers = authHeaders();
  const response = await fetch(`${API_BASE_URL}/api/documents`, {
    headers,
  });

  return readResponse(response, { hadAuthHeader: Boolean(headers.Authorization) });
}

export async function getDocumentDetails(documentId) {
  const headers = authHeaders();
  const response = await fetch(
    `${API_BASE_URL}/api/documents/${encodeURIComponent(documentId)}`,
    {
      headers,
    }
  );

  return readResponse(response, { hadAuthHeader: Boolean(headers.Authorization) });
}

export async function deleteDocument(documentId) {
  const headers = authHeaders();
  const response = await fetch(
    `${API_BASE_URL}/api/documents/${encodeURIComponent(documentId)}`,
    {
      method: "DELETE",
      headers,
    }
  );

  return readResponse(response, { hadAuthHeader: Boolean(headers.Authorization) });
}
