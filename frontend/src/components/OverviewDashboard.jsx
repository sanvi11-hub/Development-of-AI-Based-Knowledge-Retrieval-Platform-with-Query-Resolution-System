import React, { useRef, useState } from "react";
import ConfirmDialog from "./ConfirmDialog";
import {
  ActivityIcon,
  ChartIcon,
  ChevronRightIcon,
  ClockIcon,
  DatabaseIcon,
  DocumentsIcon,
  InfoIcon,
  MessageIcon,
  PaperclipIcon,
  PlusIcon,
  RobotAssistantIcon,
  SendIcon,
  SparklesIcon,
  TrashIcon,
  UploadIcon,
  WorkspaceIcon,
  ZapIcon,
} from "./Icons";
import {
  formatBytes,
  formatElapsedMs,
  getDocumentExtension,
  getDocumentName,
  MAX_UPLOAD_SIZE_MB,
  SUPPORTED_FILE_EXTENSIONS,
} from "../utils/workspace";

const OVERVIEW_STARTER_PROMPTS = [
  "Summarize my uploaded document",
  "Find key insights across my files",
  "Analyze my CSV dataset",
  "Show missing values and trends",
];

function formatRelativeTime(iso) {
  if (!iso) return "";
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return "";
  const diffSec = Math.max(0, Math.round((Date.now() - parsed.getTime()) / 1000));
  if (diffSec < 60) return "Just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay}d ago`;
  return parsed.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export default function OverviewDashboard({
  user,
  documents = [],
  conversations = [],
  selectedDocument = null,
  loadingDocuments = false,
  loadingConversations = false,
  analyticsSummary = null,
  systemHealth = { state: "loading", label: "Checking...", detail: "" },
  sessionStats = {
    queriesCount: 0,
    conversationId: null,
    messageCount: 0,
    lastQuestion: "",
  },
  agents = {},
  lastExecutionMs = null,
  onNavigate,
  onNewChat,
  onSelectDocument,
  onSelectDocumentAndChat,
  onOpenConversation,
  onDeleteDocument,
  onDeleteConversation,
  onQuickAsk,
  onQuickUploadAndAsk,
}) {
  const [quickQuestion, setQuickQuestion] = useState("");
  const [quickAttachBusy, setQuickAttachBusy] = useState(false);
  const [quickAttachError, setQuickAttachError] = useState("");
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const attachInputRef = useRef(null);

  async function handleConfirmDelete() {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    setDeleteError("");
    try {
      if (deleteTarget.kind === "document") {
        await onDeleteDocument?.(deleteTarget.item);
      } else if (deleteTarget.kind === "conversation") {
        await onDeleteConversation?.(deleteTarget.item);
      }
      setDeleteTarget(null);
    } catch (err) {
      setDeleteError(
        err instanceof Error ? err.message : "Unable to delete item."
      );
    } finally {
      setDeleting(false);
    }
  }

  const firstName = (user?.name || "there").trim().split(/\s+/)[0];
  const csvDatasets = documents.filter(
    (doc) => getDocumentExtension(doc) === "CSV"
  );
  const nonCsvCount = Math.max(0, documents.length - csvDatasets.length);

  const agentEntries = Object.values(agents || {});
  const configuredAgentCount = agentEntries.length || 6;
  const activeAgentCount = agentEntries.filter(
    (agent) => agent?.status === "running"
  ).length;
  const completedAgentCount = agentEntries.filter((agent) =>
    ["completed", "completed_no_history"].includes(agent?.status)
  ).length;
  const errorAgentCount = agentEntries.filter(
    (agent) => agent?.status === "error"
  ).length;
  const hasRunQuery = sessionStats.queriesCount > 0 || completedAgentCount > 0;
  const elapsedLabel = formatElapsedMs(lastExecutionMs);

  const recentDocuments = documents.slice(0, 5);
  const recentConversations = conversations.slice(0, 4);

  const totalQueries =
    typeof analyticsSummary?.total_queries === "number"
      ? analyticsSummary.total_queries
      : sessionStats.queriesCount;
  const totalConversations =
    typeof analyticsSummary?.total_conversations === "number"
      ? analyticsSummary.total_conversations
      : conversations.length;

  function handleQuickPromptSubmit(event) {
    event.preventDefault();
    const cleaned = quickQuestion.trim();
    if (!cleaned || typeof onQuickAsk !== "function") return;
    setQuickQuestion("");
    setQuickAttachError("");
    onQuickAsk(cleaned);
  }

  async function handleOverviewAttach(event) {
    const file = event.target.files?.[0];
    if (!file || quickAttachBusy) return;

    const ext = `.${file.name.split(".").pop()?.toLowerCase() || ""}`;
    if (!SUPPORTED_FILE_EXTENSIONS.includes(ext)) {
      setQuickAttachError(
        `Unsupported format. Allowed: ${SUPPORTED_FILE_EXTENSIONS.join(", ")}`
      );
      event.target.value = "";
      return;
    }

    if (file.size === 0 || file.size > MAX_UPLOAD_SIZE_MB * 1024 * 1024) {
      setQuickAttachError(
        file.size === 0
          ? "Selected file is empty."
          : `File exceeds ${MAX_UPLOAD_SIZE_MB} MB limit.`
      );
      event.target.value = "";
      return;
    }

    setQuickAttachError("");
    setQuickAttachBusy(true);
    try {
      await onQuickUploadAndAsk?.(file);
    } catch (err) {
      setQuickAttachError(
        err instanceof Error ? err.message : "Failed to upload file."
      );
    } finally {
      setQuickAttachBusy(false);
      event.target.value = "";
    }
  }

  return (
    <section className="overview-dashboard" aria-label="Workspace overview">
      {/* Hero Welcome Banner matching IntelliQuery visual identity */}
      <header className="overview-hero-banner">
        <div className="overview-hero-bg-wave" aria-hidden="true">
          <svg viewBox="0 0 900 180" preserveAspectRatio="none">
            <path
              d="M0,130 C180,60 360,170 600,90 C740,42 830,55 900,82 L900,180 L0,180 Z"
              fill="currentColor"
            />
          </svg>
        </div>

        <div className="overview-hero-text">
          <h1>Good to see you, {firstName}!</h1>
          <p>Your intelligent document workspace is ready.</p>
          <div className="overview-hero-actions">
            <button
              type="button"
              className="btn-primary"
              onClick={onNewChat}
            >
              <PlusIcon size={15} />
              <span>Start new chat</span>
            </button>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => onNavigate("documents")}
            >
              <UploadIcon size={15} />
              <span>Upload document</span>
            </button>
          </div>
        </div>

        <div className="overview-hero-viz" aria-hidden="true">
          <div className="hero-viz-orbit" />
          <div className="hero-viz-doc hero-viz-doc-left">
            <span className="hero-viz-line w-80" />
            <span className="hero-viz-line w-60" />
            <span className="hero-viz-line w-70" />
          </div>
          <div className="hero-viz-hub">IQ</div>
          <div className="hero-viz-doc hero-viz-doc-right">
            <span className="hero-viz-line w-70" />
            <span className="hero-viz-line w-90" />
            <span className="hero-viz-line w-55" />
          </div>
        </div>
      </header>

      {/* 4 KPI Stat Cards */}
      <div className="overview-metrics-grid">
        <article className="metric-card kpi-card kpi-blue">
          <div className="metric-card-main">
            <span className="metric-icon kpi-icon-blue" aria-hidden="true">
              <DocumentsIcon size={18} />
            </span>
            <div className="metric-copy">
              <span className="metric-label">Total Documents</span>
              <strong className="metric-value">
                {loadingDocuments ? "…" : documents.length}
              </strong>
              <small className="metric-footnote">
                {documents.length === 0
                  ? "No files uploaded yet"
                  : `${csvDatasets.length} CSV · ${nonCsvCount} text/PDF`}
              </small>
            </div>
          </div>
          <svg className="kpi-corner-wave" viewBox="0 0 120 44" aria-hidden="true">
            <path
              d="M0 36 Q30 14 58 26 T120 8 L120 44 L0 44 Z"
              fill="currentColor"
              opacity="0.14"
            />
            <path
              d="M0 36 Q30 14 58 26 T120 8"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              opacity="0.55"
            />
          </svg>
        </article>

        <article className="metric-card kpi-card kpi-indigo">
          <div className="metric-card-main">
            <span className="metric-icon kpi-icon-indigo" aria-hidden="true">
              <MessageIcon size={18} />
            </span>
            <div className="metric-copy">
              <span className="metric-label">Total Conversations</span>
              <strong className="metric-value">
                {loadingConversations ? "…" : totalConversations}
              </strong>
              <small className="metric-footnote">
                {totalConversations > 0
                  ? "Saved in workspace history"
                  : "Start a chat to save threads"}
              </small>
            </div>
          </div>
          <svg className="kpi-corner-wave" viewBox="0 0 120 44" aria-hidden="true">
            <path
              d="M0 34 Q36 28 66 14 T120 12 L120 44 L0 44 Z"
              fill="currentColor"
              opacity="0.14"
            />
            <path
              d="M0 34 Q36 28 66 14 T120 12"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              opacity="0.55"
            />
          </svg>
        </article>

        <article className="metric-card kpi-card kpi-emerald">
          <div className="metric-card-main">
            <span className="metric-icon kpi-icon-emerald" aria-hidden="true">
              <ChartIcon size={18} />
            </span>
            <div className="metric-copy">
              <span className="metric-label">Queries Processed</span>
              <strong className="metric-value">{totalQueries}</strong>
              <small className="metric-footnote">
                {totalQueries > 0
                  ? "Grounded RAG & CSV queries"
                  : "Submit your first query"}
              </small>
            </div>
          </div>
          <svg className="kpi-corner-wave" viewBox="0 0 120 44" aria-hidden="true">
            <path
              d="M0 38 Q35 22 65 24 T120 6 L120 44 L0 44 Z"
              fill="currentColor"
              opacity="0.14"
            />
            <path
              d="M0 38 Q35 22 65 24 T120 6"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              opacity="0.55"
            />
          </svg>
        </article>

        <article className="metric-card kpi-card kpi-amber">
          <div className="metric-card-main">
            <span className="metric-icon kpi-icon-amber" aria-hidden="true">
              <RobotAssistantIcon size={18} />
            </span>
            <div className="metric-copy">
              <span className="metric-label">Pipeline Agents</span>
              <strong className="metric-value">{configuredAgentCount}</strong>
              <small className="metric-footnote">
                {errorAgentCount > 0
                  ? `${errorAgentCount} failed · ${completedAgentCount} completed`
                  : activeAgentCount > 0
                    ? `${activeAgentCount} active · ${completedAgentCount} done`
                    : hasRunQuery
                      ? `${completedAgentCount}/${configuredAgentCount} completed${
                          elapsedLabel ? ` (${elapsedLabel})` : ""
                        }`
                      : systemHealth?.state === "unavailable"
                        ? "API unavailable"
                        : systemHealth?.state === "loading"
                          ? "Checking telemetry..."
                          : `${configuredAgentCount} configured · Idle`}
              </small>
            </div>
          </div>
          <svg className="kpi-corner-wave" viewBox="0 0 120 44" aria-hidden="true">
            <path
              d="M0 32 Q32 10 64 26 T120 14 L120 44 L0 44 Z"
              fill="currentColor"
              opacity="0.14"
            />
            <path
              d="M0 32 Q32 10 64 26 T120 14"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              opacity="0.55"
            />
          </svg>
        </article>
      </div>

      {/* Main Content Grid: Recent Documents Table + Quick Actions / Recent Conversations */}
      <div className="overview-grid">
        <section
          className="saas-card overview-table-card"
          aria-labelledby="recent-docs-heading"
        >
          <div className="saas-card-header">
            <div className="card-title-with-icon">
              <span className="card-heading-icon" aria-hidden="true">
                <ClockIcon size={16} />
              </span>
              <div>
                <h2 id="recent-docs-heading">Recent Documents</h2>
                <p>
                  {documents.length > 0
                    ? `${documents.length} indexed file${
                        documents.length === 1 ? "" : "s"
                      } in your knowledge base`
                    : "Upload documents to build your searchable workspace"}
                </p>
              </div>
            </div>
            <button
              type="button"
              className="btn-link"
              onClick={() => onNavigate("documents")}
            >
              <span>View all</span>
              <ChevronRightIcon size={14} />
            </button>
          </div>

          {loadingDocuments ? (
            <div className="skeleton-list" aria-busy="true">
              <div className="skeleton-row" />
              <div className="skeleton-row" />
              <div className="skeleton-row" />
            </div>
          ) : recentDocuments.length > 0 ? (
            <div
              tabIndex={0}
              role="region"
              aria-labelledby="recent-docs-heading"
              className="responsive-table-wrapper overview-recent-table-wrap"
            >
              <table className="documents-table overview-documents-table">
                <thead>
                  <tr>
                    <th scope="col">File Name</th>
                    <th scope="col">Status</th>
                    <th scope="col">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {recentDocuments.map((doc) => {
                    const name = getDocumentName(doc);
                    const ext = getDocumentExtension(doc);
                    const isSelected =
                      selectedDocument?.document_id === doc.document_id;
                    const timeLabel = formatRelativeTime(doc.created_at);
                    const sizeLabel = formatBytes(doc.size_bytes);

                    return (
                      <tr
                        key={doc.document_id}
                        className={isSelected ? "is-selected" : ""}
                      >
                        <th scope="row" data-label="File Name">
                          <div className="doc-cell-name">
                            <span
                              className={`file-type-badge type-${ext.toLowerCase()}`}
                            >
                              {ext}
                            </span>
                            <div className="overview-doc-meta-stack">
                              <span title={name} className="doc-filename">
                                {name}
                              </span>
                              <small className="overview-time-cell">
                                {[timeLabel, sizeLabel]
                                  .filter(Boolean)
                                  .join(" · ")}
                              </small>
                            </div>
                          </div>
                        </th>
                        <td data-label="Status">
                          <span
                            className={`status-badge ${
                              isSelected
                                ? "selected"
                                : doc.status === "processing"
                                  ? "running"
                                  : "completed"
                            }`}
                          >
                            {isSelected
                              ? "Active scope"
                              : doc.status === "processing"
                                ? "Processing"
                                : "Indexed"}
                          </span>
                        </td>
                        <td data-label="Action">
                          <div className="doc-row-actions">
                            {typeof onSelectDocument === "function" && (
                              <button
                                type="button"
                                className="btn-ghost-sm"
                                onClick={() =>
                                  onSelectDocument(isSelected ? null : doc)
                                }
                                title={
                                  isSelected
                                    ? "Clear active document scope"
                                    : "Scope chat queries to this document"
                                }
                              >
                                {isSelected ? "Clear" : "Scope"}
                              </button>
                            )}
                            <button
                              type="button"
                              className="btn-primary-sm"
                              onClick={() => onSelectDocumentAndChat?.(doc)}
                            >
                              Ask AI
                            </button>
                            {typeof onDeleteDocument === "function" && (
                              <button
                                type="button"
                                className="btn-ghost-sm danger"
                                onClick={() => {
                                  setDeleteError("");
                                  setDeleteTarget({
                                    kind: "document",
                                    item: doc,
                                  });
                                }}
                                title="Delete document"
                                aria-label={`Delete ${name}`}
                              >
                                <TrashIcon size={13} />
                                <span>Delete</span>
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="empty-state-panel">
              <div className="empty-state-icon" aria-hidden="true">
                <DocumentsIcon size={22} />
              </div>
              <h3>Your document library is empty</h3>
              <p>
                Upload PDF, DOCX, TXT, Markdown, or CSV files up to{" "}
                {MAX_UPLOAD_SIZE_MB} MB to ask grounded questions and run CSV
                analytics.
              </p>
              <button
                type="button"
                className="btn-primary"
                onClick={() => onNavigate("documents")}
              >
                <UploadIcon size={15} />
                <span>Upload first document</span>
              </button>
            </div>
          )}
        </section>

        <div className="overview-column">
          <section
            className="saas-card"
            aria-labelledby="quick-actions-heading"
          >
            <div className="saas-card-header">
              <div className="card-title-with-icon">
                <span className="card-heading-icon" aria-hidden="true">
                  <ZapIcon size={16} />
                </span>
                <div>
                  <h2 id="quick-actions-heading">Quick Actions</h2>
                  <p>Jump straight into common tasks</p>
                </div>
              </div>
            </div>

            <div className="quick-actions-list">
              <button
                type="button"
                className="quick-action-item"
                onClick={() => onNavigate("documents")}
              >
                <span
                  className="quick-action-icon icon-blue"
                  aria-hidden="true"
                >
                  <UploadIcon size={17} />
                </span>
                <span className="quick-action-copy">
                  <strong>Upload Document</strong>
                  <small>PDF, DOCX, TXT, Markdown, CSV</small>
                </span>
                <ChevronRightIcon size={16} className="quick-action-arrow" />
              </button>

              <button
                type="button"
                className="quick-action-item"
                onClick={() => onNavigate("workspace")}
              >
                <span
                  className="quick-action-icon icon-indigo"
                  aria-hidden="true"
                >
                  <WorkspaceIcon size={17} />
                </span>
                <span className="quick-action-copy">
                  <strong>Ask a Question</strong>
                  <small>Start a document-grounded query</small>
                </span>
                <ChevronRightIcon size={16} className="quick-action-arrow" />
              </button>

              <button
                type="button"
                className="quick-action-item"
                onClick={() => onNavigate("analytics")}
              >
                <span
                  className="quick-action-icon icon-emerald"
                  aria-hidden="true"
                >
                  <ChartIcon size={17} />
                </span>
                <span className="quick-action-copy">
                  <strong>Explore Analytics</strong>
                  <small>Inspect real CSV tables &amp; breakdowns</small>
                </span>
                <ChevronRightIcon size={16} className="quick-action-arrow" />
              </button>
            </div>
          </section>

          <section
            className="saas-card"
            aria-labelledby="recent-convs-heading"
          >
            <div className="saas-card-header">
              <div className="card-title-with-icon">
                <span className="card-heading-icon" aria-hidden="true">
                  <DatabaseIcon size={16} />
                </span>
                <div>
                  <h2 id="recent-convs-heading">Saved Conversations</h2>
                  <p>Reopen previous workspaces</p>
                </div>
              </div>
              <button
                type="button"
                className="btn-link"
                onClick={() => onNavigate("workspace")}
              >
                <span>Open chat</span>
                <ChevronRightIcon size={14} />
              </button>
            </div>

            {loadingConversations ? (
              <div className="skeleton-list" aria-busy="true">
                <div className="skeleton-row" />
                <div className="skeleton-row" />
              </div>
            ) : recentConversations.length > 0 ? (
              <ul className="recent-docs-list">
                {recentConversations.map((conv) => (
                  <li key={conv.conversation_id} className="recent-doc-item">
                    <span className="file-type-badge type-md">CHAT</span>
                    <div className="recent-doc-info">
                      <strong title={conv.title}>{conv.title}</strong>
                      <small>{conv.message_count || 0} messages</small>
                    </div>
                    <div className="saved-conv-actions">
                      <button
                        type="button"
                        className="btn-ghost-sm"
                        onClick={() =>
                          onOpenConversation?.(conv.conversation_id)
                        }
                      >
                        Continue
                      </button>
                      {typeof onDeleteConversation === "function" && (
                        <button
                          type="button"
                          className="btn-ghost-sm danger"
                          onClick={() => {
                            setDeleteError("");
                            setDeleteTarget({
                              kind: "conversation",
                              item: conv,
                            });
                          }}
                          title="Delete conversation"
                          aria-label={`Delete ${conv.title || "conversation"}`}
                        >
                          <TrashIcon size={13} />
                          <span>Delete</span>
                        </button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="empty-inline-state">
                <span className="empty-inline-icon" aria-hidden="true">
                  <InfoIcon size={17} />
                </span>
                <div>
                  <strong>No saved conversations yet</strong>
                  <p>
                    Use the prompt bar below or open Chat Workspace to start
                    asking questions.
                  </p>
                </div>
              </div>
            )}
          </section>
        </div>
      </div>

      {/* Bottom Interactive AI Assistant Prompt Card matching reference bottom strip */}
      <section
        className="overview-assistant-bar"
        aria-labelledby="overview-assistant-heading"
      >
        <div className="overview-assistant-head">
          <div className="overview-assistant-title-row">
            <span className="overview-assistant-badge" aria-hidden="true">
              <SparklesIcon size={16} />
            </span>
            <div>
              <h2 id="overview-assistant-heading">Your AI-Powered Assistant</h2>
              <p>
                {selectedDocument
                  ? `Scoped to: ${getDocumentName(selectedDocument)}`
                  : "Ask anything about your documents or CSV datasets..."}
              </p>
            </div>
          </div>

          <div className="overview-starter-pills" role="group" aria-label="Suggested questions">
            {OVERVIEW_STARTER_PROMPTS.map((promptText) => (
              <button
                key={promptText}
                type="button"
                className="starter-prompt-chip"
                onClick={() => setQuickQuestion(promptText)}
              >
                {promptText}
              </button>
            ))}
          </div>
        </div>

        <form className="overview-prompt-form" onSubmit={handleQuickPromptSubmit}>
          <input
            ref={attachInputRef}
            type="file"
            accept={SUPPORTED_FILE_EXTENSIONS.join(",")}
            className="visually-hidden"
            onChange={handleOverviewAttach}
            aria-label="Attach and index document"
          />

          <button
            type="button"
            className="overview-attach-btn"
            onClick={() => attachInputRef.current?.click()}
            disabled={quickAttachBusy}
            title="Upload and scope a document"
            aria-label={
              quickAttachBusy
                ? "Uploading document"
                : "Upload and attach document"
            }
          >
            <PaperclipIcon size={16} />
          </button>

          <input
            type="text"
            value={quickQuestion}
            onChange={(event) => setQuickQuestion(event.target.value)}
            placeholder="Type your question here..."
            aria-label="Ask IntelliQuery a question"
            disabled={quickAttachBusy}
          />

          <button
            type="submit"
            className="overview-send-btn"
            disabled={quickAttachBusy || !quickQuestion.trim()}
            aria-label="Send question to Chat Workspace"
          >
            <SendIcon size={15} />
          </button>
        </form>

        {quickAttachError && (
          <p className="auth-error overview-attach-error" role="alert">
            {quickAttachError}
          </p>
        )}
      </section>

      {deleteError && (
        <p className="auth-error" role="alert">
          {deleteError}
        </p>
      )}

      <ConfirmDialog
        isOpen={Boolean(deleteTarget)}
        title={
          deleteTarget?.kind === "conversation"
            ? "Delete conversation?"
            : "Delete document?"
        }
        message={
          deleteTarget?.kind === "conversation"
            ? `Permanently delete "${
                deleteTarget.item?.title || "this conversation"
              }" and all stored messages inside it?`
            : deleteTarget?.kind === "document"
              ? `Permanently delete "${getDocumentName(
                  deleteTarget.item
                )}" and remove all of its indexed chunks from your knowledge base?`
              : ""
        }
        confirmLabel={
          deleteTarget?.kind === "conversation"
            ? "Delete conversation"
            : "Delete document"
        }
        loading={deleting}
        onCancel={() => {
          setDeleteError("");
          setDeleteTarget(null);
        }}
        onConfirm={handleConfirmDelete}
      />
    </section>
  );
}
