import React, { useCallback, useEffect, useRef, useState } from "react";
import ConfirmDialog from "./ConfirmDialog";
import {
  AlertCircleIcon,
  CheckIcon,
  ClockIcon,
  CopyIcon,
  LockIcon,
  MessageIcon,
  RefreshIcon,
  TrashIcon,
} from "./Icons";
import {
  dismissWhatsAppFailedMessage,
  generateWhatsAppLinkCode,
  getWhatsAppStatus,
  retryWhatsAppMessage,
  unlinkWhatsAppAccount,
} from "../services/api";

export default function WhatsAppView({ onToast }) {
  const [statusData, setStatusData] = useState(null);
  const [statusLoading, setStatusLoading] = useState(true);
  const [statusError, setStatusError] = useState("");

  const [linkData, setLinkData] = useState(null);
  const [linkLoading, setLinkLoading] = useState(false);
  const [linkError, setLinkError] = useState("");
  const [copyMessage, setCopyMessage] = useState("");
  const [copiedCode, setCopiedCode] = useState(false);

  const [confirmUnlink, setConfirmUnlink] = useState(false);
  const [unlinking, setUnlinking] = useState(false);

  const [retryMessageId, setRetryMessageId] = useState("");
  const [retryingId, setRetryingId] = useState(null);
  const [dismissingId, setDismissingId] = useState(null);
  const [retryResult, setRetryResult] = useState("");
  const [retryError, setRetryError] = useState("");
  const [pollingActive, setPollingActive] = useState(false);
  const pollTimerRef = useRef(null);

  const loadStatus = useCallback(async ({ silent = false } = {}) => {
    if (!silent) {
      setStatusLoading(true);
    }
    setStatusError("");
    try {
      const result = await getWhatsAppStatus();
      setStatusData(result);
    } catch (err) {
      if (!silent) {
        setStatusError(
          err instanceof Error
            ? err.message
            : "Unable to load WhatsApp connection status."
        );
      }
    } finally {
      if (!silent) {
        setStatusLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    loadStatus();
    return () => {
      if (pollTimerRef.current) {
        clearTimeout(pollTimerRef.current);
      }
    };
  }, [loadStatus]);

  const isLinked = Boolean(statusData?.linked);
  const failedMessages = statusData?.failed_messages || [];
  const hasProcessingMessages = failedMessages.some(
    (msg) => msg.status === "processing"
  );

  useEffect(() => {
    if (!pollingActive && !hasProcessingMessages) {
      return undefined;
    }

    const intervalId = setInterval(() => {
      loadStatus({ silent: true });
    }, 2500);

    return () => clearInterval(intervalId);
  }, [pollingActive, hasProcessingMessages, loadStatus]);

  async function handleGenerateLinkCode() {
    setLinkLoading(true);
    setLinkError("");
    setCopyMessage("");
    setCopiedCode(false);
    setLinkData(null);

    try {
      const result = await generateWhatsAppLinkCode();

      if (!result.success || !result.link_code) {
        throw new Error("Could not generate a WhatsApp linking code.");
      }

      setLinkData(result);
      await loadStatus();
      onToast?.({
        variant: "success",
        title: "Linking code generated",
        message: `Single-use code expires in ${result.expires_in_minutes} minutes.`,
        category: "security",
      });
    } catch (error) {
      setLinkError(
        error.message || "Unable to generate a WhatsApp linking code."
      );
    } finally {
      setLinkLoading(false);
    }
  }

  async function handleCopyCode() {
    if (!linkData?.link_code) return;

    try {
      await navigator.clipboard.writeText(linkData.link_code);
      setCopiedCode(true);
      setCopyMessage("Linking code copied successfully.");
    } catch {
      setCopiedCode(false);
      setCopyMessage(
        "Clipboard unavailable. Please copy the code manually."
      );
    }
  }

  async function handleConfirmUnlink() {
    if (unlinking) return;
    setUnlinking(true);
    setLinkError("");

    try {
      await unlinkWhatsAppAccount();
      setLinkData(null);
      setConfirmUnlink(false);
      await loadStatus();
      onToast?.({
        variant: "info",
        title: "WhatsApp unlinked",
        message: "Your WhatsApp number has been disconnected.",
        category: "security",
      });
    } catch (err) {
      setLinkError(
        err instanceof Error ? err.message : "Unable to unlink WhatsApp."
      );
    } finally {
      setUnlinking(false);
    }
  }

  async function queueRetry(messageId) {
    const cleaned = messageId.trim();
    if (!cleaned || retryingId || dismissingId) return;

    setRetryingId(cleaned);
    setRetryResult("");
    setRetryError("");

    try {
      const result = await retryWhatsAppMessage(cleaned);
      const msg =
        result.message || "WhatsApp message retry has been queued.";
      setRetryResult(msg);
      if (cleaned === retryMessageId.trim()) {
        setRetryMessageId("");
      }
      await loadStatus({ silent: true });
      setPollingActive(true);
      if (pollTimerRef.current) {
        clearTimeout(pollTimerRef.current);
      }
      pollTimerRef.current = setTimeout(() => {
        setPollingActive(false);
        loadStatus({ silent: true });
      }, 15000);
      onToast?.({
        variant: "success",
        title: "Retry queued",
        message: msg,
        category: "document",
      });
    } catch (error) {
      setRetryError(
        error.message || "Unable to queue retry for this WhatsApp message."
      );
    } finally {
      setRetryingId(null);
    }
  }

  async function handleDismissMessage(messageId) {
    if (!messageId || dismissingId || retryingId) return;

    setDismissingId(messageId);
    setRetryError("");
    setRetryResult("");

    try {
      const result = await dismissWhatsAppFailedMessage(messageId);
      await loadStatus({ silent: true });
      onToast?.({
        variant: "info",
        title: "Delivery entry cleared",
        message: result.message || "Failed message removed from list.",
        category: "document",
      });
    } catch (error) {
      setRetryError(
        error.message || "Unable to clear this WhatsApp message entry."
      );
    } finally {
      setDismissingId(null);
    }
  }

  return (
    <section className="workspace-whatsapp-view" aria-label="WhatsApp integration">
      <div className="whatsapp-grid">
        <article className="saas-card whatsapp-connect-panel">
          <div className="whatsapp-panel-heading">
            <div className="whatsapp-panel-icon" aria-hidden="true">
              <MessageIcon size={20} />
            </div>
            <div className="whatsapp-heading-copy">
              <div className="whatsapp-status-row">
                <h2>WhatsApp Account</h2>
                <div className="whatsapp-header-actions">
                  <span
                    className={`status-badge ${
                      statusLoading
                        ? "not_started"
                        : isLinked
                          ? "completed"
                          : linkData || statusData?.pending_code_expires_at
                            ? "running"
                            : "not_started"
                    }`}
                  >
                    {statusLoading
                      ? "Checking..."
                      : isLinked
                        ? "Connected"
                        : linkData || statusData?.pending_code_expires_at
                          ? "Pending link code"
                          : "Not linked"}
                  </span>

                  <button
                    type="button"
                    className="btn-ghost-sm"
                    onClick={loadStatus}
                    disabled={statusLoading}
                    title="Refresh WhatsApp status"
                  >
                    <RefreshIcon
                      size={13}
                      className={statusLoading ? "spin-icon" : ""}
                    />
                    <span>Refresh</span>
                  </button>
                </div>
              </div>
              <p>
                {isLinked
                  ? `Linked WhatsApp number: ${statusData.masked_phone}`
                  : "Generate a single-use verification code to link your WhatsApp account and query your documents from WhatsApp."}
              </p>
            </div>
          </div>

          {statusError && (
            <p className="auth-error settings-feedback" role="alert">
              <AlertCircleIcon size={15} />
              <span>{statusError}</span>
            </p>
          )}

          <div className="whatsapp-panel-divider" />

          {isLinked && statusData?.linked_at && (
            <div className="whatsapp-linked-box">
              <dl className="context-kv-list">
                <div>
                  <dt>Linked Number</dt>
                  <dd>{statusData.masked_phone}</dd>
                </div>
                <div>
                  <dt>Linked On</dt>
                  <dd>{new Date(statusData.linked_at).toLocaleString()}</dd>
                </div>
              </dl>

              <div className="whatsapp-linked-actions">
                <button
                  type="button"
                  className="btn-ghost-sm danger"
                  onClick={() => setConfirmUnlink(true)}
                  disabled={unlinking}
                >
                  Disconnect WhatsApp
                </button>
              </div>
            </div>
          )}

          <div className="whatsapp-steps">
            <h3>How linking works</h3>
            <ol>
              <li>Generate a temporary 8-digit linking code below.</li>
              <li>
                Send <code>LINK &lt;code&gt;</code> to your configured WhatsApp
                Business number.
              </li>
              <li>
                Wait for confirmation inside WhatsApp before sending documents
                or questions.
              </li>
            </ol>
          </div>

          <button
            type="button"
            className="btn-primary whatsapp-connect-button"
            onClick={handleGenerateLinkCode}
            disabled={linkLoading}
          >
            {linkLoading
              ? "Generating code..."
              : linkData
                ? "Generate a new linking code"
                : isLinked
                  ? "Generate replacement code"
                  : "Generate linking code"}
          </button>

          {linkError && (
            <p className="auth-error settings-feedback" role="alert">
              <AlertCircleIcon size={15} />
              <span>{linkError}</span>
            </p>
          )}

          {linkData && (
            <div className="whatsapp-link-details">
              <div className="whatsapp-link-header">
                <p>Your temporary WhatsApp linking code:</p>
                <span className="whatsapp-expiry-pill">
                  <ClockIcon size={13} />
                  <span>Expires in {linkData.expires_in_minutes} min</span>
                </span>
              </div>

              <div className="whatsapp-code">{linkData.link_code}</div>

              <button
                type="button"
                className="btn-secondary whatsapp-copy-button"
                onClick={handleCopyCode}
              >
                {copiedCode ? <CheckIcon size={15} /> : <CopyIcon size={15} />}
                <span>{copiedCode ? "Copied" : "Copy code"}</span>
              </button>

              {copyMessage && (
                <p className="auth-success settings-feedback" role="status">
                  {copyMessage}
                </p>
              )}

              <p className="whatsapp-instruction">{linkData.instruction}</p>

              <p className="whatsapp-security-note">
                Only share this code with your own WhatsApp account. It can be
                used once and invalidates any previous unused code.
              </p>
            </div>
          )}

          <div className="whatsapp-security-info">
            <LockIcon size={15} />
            <span>
              Linking codes are stored as cryptographic hashes and never expose
              WhatsApp access tokens or webhook secrets.
            </span>
          </div>
        </article>

        {/* Failed Message Retry & Processing Status Card */}
        <article className="saas-card whatsapp-retry-panel">
          <div className="saas-card-header">
            <div>
              <h2>Message Delivery &amp; Retries</h2>
              <p>
                Review pending/failed WhatsApp deliveries for your account and
                re-queue failed messages.
              </p>
            </div>
            <button
              type="button"
              className="btn-ghost-sm"
              onClick={() => loadStatus()}
              disabled={statusLoading}
              title="Refresh delivery queue"
            >
              <RefreshIcon
                size={13}
                className={statusLoading || hasProcessingMessages ? "spin-icon" : ""}
              />
              <span>Refresh</span>
            </button>
          </div>

          {failedMessages.length > 0 ? (
            <ul className="wa-failed-list">
              {failedMessages.map((msg) => (
                <li key={msg.message_id} className="wa-failed-item">
                  <div className="wa-failed-top">
                    <span className="mono-id">{msg.message_id}</span>
                    <span
                      className={`status-badge ${
                        msg.status === "processing" ? "running" : "error"
                      }`}
                    >
                      {msg.status} (retries: {msg.retry_count}/3)
                    </span>
                  </div>
                  {msg.created_at && (
                    <p className="wa-failed-meta">
                      Recorded {new Date(msg.created_at).toLocaleString()}
                      {msg.retry_count >= 3 && msg.status === "failed"
                        ? " · Automatic retries exhausted (manual retry resets attempt)"
                        : ""}
                    </p>
                  )}
                  {msg.last_error && (
                    <p className="wa-failed-error">{msg.last_error}</p>
                  )}
                  <div className="wa-failed-actions">
                    <button
                      type="button"
                      className="btn-secondary"
                      disabled={
                        Boolean(retryingId) ||
                        Boolean(dismissingId) ||
                        msg.status === "processing"
                      }
                      onClick={() => queueRetry(msg.message_id)}
                    >
                      <RefreshIcon
                        size={13}
                        className={
                          retryingId === msg.message_id ||
                          msg.status === "processing"
                            ? "spin-icon"
                            : ""
                        }
                      />
                      <span>
                        {retryingId === msg.message_id
                          ? "Queuing..."
                          : msg.status === "processing"
                            ? "Processing..."
                            : "Retry message"}
                      </span>
                    </button>

                    {msg.status !== "processing" && (
                      <button
                        type="button"
                        className="btn-ghost-sm danger"
                        disabled={Boolean(dismissingId) || Boolean(retryingId)}
                        onClick={() => handleDismissMessage(msg.message_id)}
                        title="Dismiss failed message"
                      >
                        <TrashIcon size={13} />
                        <span>
                          {dismissingId === msg.message_id
                            ? "Clearing..."
                            : "Dismiss"}
                        </span>
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="context-empty-text wa-empty-failed">
              No failed or pending WhatsApp messages found for your account.
            </p>
          )}

          <form
            onSubmit={(event) => {
              event.preventDefault();
              queueRetry(retryMessageId);
            }}
            className="whatsapp-retry-form"
          >
            <label htmlFor="wa-retry-id">Retry by WhatsApp Message ID</label>
            <div className="whatsapp-retry-row">
              <input
                id="wa-retry-id"
                type="text"
                value={retryMessageId}
                onChange={(event) => setRetryMessageId(event.target.value)}
                placeholder="wamid.HBgM..."
                disabled={Boolean(retryingId)}
                required
              />
              <button
                type="submit"
                className="btn-secondary"
                disabled={Boolean(retryingId) || !retryMessageId.trim()}
              >
                <RefreshIcon
                  size={14}
                  className={retryingId ? "spin-icon" : ""}
                />
                <span>{retryingId ? "Queuing..." : "Queue retry"}</span>
              </button>
            </div>
          </form>

          {retryError && (
            <p className="auth-error" role="alert">
              <AlertCircleIcon size={15} />
              <span>{retryError}</span>
            </p>
          )}

          {retryResult && (
            <p className="auth-success" role="status">
              <CheckIcon size={15} />
              <span>{retryResult}</span>
            </p>
          )}
        </article>
      </div>

      <ConfirmDialog
        isOpen={confirmUnlink}
        title="Disconnect WhatsApp?"
        message="You will no longer be able to query or upload documents from your WhatsApp number until you link it again with a new code."
        confirmLabel="Disconnect"
        loading={unlinking}
        onCancel={() => setConfirmUnlink(false)}
        onConfirm={handleConfirmUnlink}
      />
    </section>
  );
}
