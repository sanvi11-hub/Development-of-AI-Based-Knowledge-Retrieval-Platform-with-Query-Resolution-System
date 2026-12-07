import React, { useEffect, useMemo } from "react";
import AgentMonitor from "./AgentMonitor";
import {
  ActivityIcon,
  ChartIcon,
  CheckCircleIcon,
  ChevronRightIcon,
  CloseIcon,
  DatabaseIcon,
  DocumentsIcon,
  MessageIcon,
  RobotAssistantIcon,
  SearchIcon,
  SparklesIcon,
  ZapIcon,
  AlertCircleIcon,
} from "./Icons";
import {
  formatBytes,
  formatElapsedMs,
  getDocumentExtension,
  getDocumentName,
} from "../utils/workspace";

function formatShortTime(iso) {
  if (!iso) return "";
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return "";
  return parsed.toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function ContextPanel({
  isOpen,
  isOverlayViewport = false,
  onClose,
  activeView = "overview",
  documents = [],
  conversations = [],
  selectedDocument,
  onClearSelectedDocument,
  agents,
  lastExecutionMs,
  lastUpdatedAt,
  latestQueryDetails,
  analyticsSummary,
  monitorError = "",
  systemHealth = {
    state: "loading",
    label: "Checking API...",
    detail: "Verifying backend availability and workspace telemetry.",
  },
  onNavigate,
  onOpenConversation,
  onOpenAgentMonitor,
}) {
  useEffect(() => {
    if (!isOpen || !isOverlayViewport) return undefined;

    const handleKeyDown = (event) => {
      if (event.key === "Escape") {
        onClose();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, isOverlayViewport, onClose]);

  const recentActivity = useMemo(() => {
    const items = [];

    documents.slice(0, 3).forEach((doc) => {
      items.push({
        id: `doc-${doc.document_id}`,
        kind: "document",
        title: "Document indexed",
        detail: `${getDocumentName(doc)}${
          formatShortTime(doc.created_at)
            ? ` · ${formatShortTime(doc.created_at)}`
            : ` · ${formatBytes(doc.size_bytes)}`
        }`,
        timestamp: doc.created_at ? new Date(doc.created_at).getTime() : 0,
        action: () => onNavigate?.("documents"),
      });
    });

    conversations.slice(0, 3).forEach((conv) => {
      items.push({
        id: `conv-${conv.conversation_id}`,
        kind: "conversation",
        title: conv.title || "Conversation",
        detail: `${conv.message_count || 0} messages${
          formatShortTime(conv.updated_at)
            ? ` · ${formatShortTime(conv.updated_at)}`
            : ""
        }`,
        timestamp: conv.updated_at ? new Date(conv.updated_at).getTime() : 0,
        action: () => onOpenConversation?.(conv.conversation_id),
      });
    });

    items.sort((a, b) => b.timestamp - a.timestamp);
    return items.slice(0, 4);
  }, [conversations, documents, onNavigate, onOpenConversation]);

  if (!isOpen) {
    return null;
  }

  const sources = latestQueryDetails?.sources || [];
  const elapsedLabel = formatElapsedMs(lastExecutionMs);

  const agentValues = Object.values(agents || {});
  const failedAgentCount = agentValues.filter((a) => a?.status === "error").length;
  const healthState = systemHealth?.state || "loading";
  const opsBadgeClass =
    healthState === "ready"
      ? "is-healthy"
      : healthState === "unavailable"
        ? "is-error"
        : "is-warn";
  const opsLabel =
    healthState === "ready"
      ? "Backend & DB operational"
      : healthState === "loading"
        ? "Checking system status..."
        : healthState === "unavailable"
          ? "Backend API unavailable"
          : failedAgentCount > 0
            ? `${failedAgentCount} agent step failed`
            : monitorError || systemHealth?.detail || "Telemetry degraded";

  return (
    <>
      {isOverlayViewport && (
        <div
          className="context-panel-backdrop"
          aria-hidden="true"
          onClick={onClose}
        />
      )}

      <aside
        className={`workspace-context-panel ${
          isOverlayViewport ? "is-overlay" : ""
        }`}
        aria-label="AI Assistant and workspace details"
      >
        <div className="context-panel-header">
          <div className="context-panel-title-wrap">
            <span className="context-panel-spark-badge" aria-hidden="true">
              <SparklesIcon size={14} />
            </span>
            <div>
              <h2>AI Assistant</h2>
              <p>Workspace companion &amp; live telemetry</p>
            </div>
          </div>

          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            aria-label="Collapse assistant panel"
          >
            <CloseIcon size={16} />
          </button>
        </div>

        <div className="context-panel-body">
          {/* Assistant Summary Card matching reference right column */}
          <section className="context-assistant-card" aria-label="Your AI Assistant">
            <div className="assistant-emblem-wrap" aria-hidden="true">
              <div className="assistant-emblem-ring" />
              <div className="assistant-emblem-core">
                <RobotAssistantIcon size={28} />
              </div>
            </div>

            <h3>Your AI Assistant</h3>
            <p>
              Ready to help you find insights, analyze CSV datasets, and answer
              grounded questions.
            </p>

            <div className="assistant-capability-list">
              <button
                type="button"
                className="assistant-capability-row"
                onClick={() => onNavigate?.("documents")}
              >
                <span className="assistant-cap-icon icon-blue" aria-hidden="true">
                  <SearchIcon size={14} />
                </span>
                <span>
                  <strong>Search documents</strong>
                  <small>FAISS semantic retrieval</small>
                </span>
              </button>

              <button
                type="button"
                className="assistant-capability-row"
                onClick={() => onNavigate?.("workspace")}
              >
                <span className="assistant-cap-icon icon-indigo" aria-hidden="true">
                  <ChartIcon size={14} />
                </span>
                <span>
                  <strong>Get grounded answers</strong>
                  <small>Source citations &amp; memory</small>
                </span>
              </button>

              <button
                type="button"
                className="assistant-capability-row"
                onClick={() => onNavigate?.("analytics")}
              >
                <span className="assistant-cap-icon icon-emerald" aria-hidden="true">
                  <ZapIcon size={14} />
                </span>
                <span>
                  <strong>Analyze CSV files</strong>
                  <small>Exact tables &amp; breakdowns</small>
                </span>
              </button>
            </div>

            <div
              className={`assistant-ops-status ${opsBadgeClass}`}
              role="status"
              title={systemHealth?.detail || opsLabel}
            >
              {healthState === "ready" ? (
                <CheckCircleIcon size={14} />
              ) : (
                <AlertCircleIcon size={14} />
              )}
              <span>{opsLabel}</span>
            </div>
          </section>

          {/* Active Document Scope */}
          {(selectedDocument || activeView === "workspace") && (
            <section className="context-section">
              <div className="context-section-head">
                <span className="context-section-title">
                  <DocumentsIcon size={14} />
                  <span>Document Scope</span>
                </span>
                {selectedDocument && (
                  <button
                    type="button"
                    className="btn-link"
                    onClick={onClearSelectedDocument}
                  >
                    Clear
                  </button>
                )}
              </div>

              {selectedDocument ? (
                <div className="context-doc-card">
                  <div className="context-doc-row">
                    <span
                      className={`file-type-badge type-${getDocumentExtension(
                        selectedDocument
                      ).toLowerCase()}`}
                    >
                      {getDocumentExtension(selectedDocument)}
                    </span>
                    <strong title={getDocumentName(selectedDocument)}>
                      {getDocumentName(selectedDocument)}
                    </strong>
                  </div>
                  <dl className="context-kv-list">
                    <div>
                      <dt>File size</dt>
                      <dd>{formatBytes(selectedDocument.size_bytes)}</dd>
                    </div>
                    <div>
                      <dt>Retrieval</dt>
                      <dd>Scoped to selected file</dd>
                    </div>
                  </dl>
                </div>
              ) : (
                <p className="context-empty-text">
                  Searching across all indexed documents in your workspace.
                </p>
              )}
            </section>
          )}

          {/* Latest Query Details (when available) */}
          {latestQueryDetails && (
            <section className="context-section">
              <div className="context-section-head">
                <span className="context-section-title">
                  <DatabaseIcon size={14} />
                  <span>Latest Query Details</span>
                </span>
              </div>

              <dl className="context-kv-list">
                <div>
                  <dt>Pipeline</dt>
                  <dd>
                    {latestQueryDetails.questionType === "structured_data"
                      ? "Structured CSV Analytics"
                      : "Document RAG"}
                  </dd>
                </div>
                {typeof latestQueryDetails.confidence === "number" && (
                  <div>
                    <dt>Retrieval score</dt>
                    <dd>{(latestQueryDetails.confidence * 100).toFixed(1)}%</dd>
                  </div>
                )}
                {latestQueryDetails.datasetFilename && (
                  <div>
                    <dt>Dataset</dt>
                    <dd>{latestQueryDetails.datasetFilename}</dd>
                  </div>
                )}
                {typeof latestQueryDetails.rowsAnalyzed === "number" && (
                  <div>
                    <dt>Rows analyzed</dt>
                    <dd>
                      {latestQueryDetails.rowsAnalyzed.toLocaleString("en-IN")}
                    </dd>
                  </div>
                )}
                {elapsedLabel && (
                  <div>
                    <dt>Latency</dt>
                    <dd>{elapsedLabel}</dd>
                  </div>
                )}
                {latestQueryDetails.conversationId && (
                  <div>
                    <dt>Session ID</dt>
                    <dd className="mono-id">
                      {latestQueryDetails.conversationId.slice(0, 12)}
                    </dd>
                  </div>
                )}
              </dl>
            </section>
          )}

          {/* Source References */}
          {sources.length > 0 && (
            <section className="context-section">
              <div className="context-section-head">
                <span className="context-section-title">
                  <SearchIcon size={14} />
                  <span>Source References ({sources.length})</span>
                </span>
              </div>

              <ul className="context-sources-list">
                {sources.map((src, idx) => (
                  <li
                    key={
                      src.citation ||
                      `${src.source}-${src.chunk_id}-${idx}`
                    }
                    className="context-source-item"
                  >
                    <div className="context-source-top">
                      <span className="citation-chip">
                        {src.citation || `S${idx + 1}`}
                      </span>
                      <strong title={src.source}>
                        {src.source || "Unknown document"}
                      </strong>
                    </div>
                    <div className="context-source-meta">
                      {src.chunk_id !== undefined && (
                        <span>Chunk {src.chunk_id}</span>
                      )}
                      {typeof src.score === "number" && (
                        <span>{(src.score * 100).toFixed(0)}% match</span>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {/* Real Recent Activity Feed (documents & conversations) */}
          <section className="context-section">
            <div className="context-section-head">
              <span className="context-section-title">
                <ActivityIcon size={14} />
                <span>Recent Activity</span>
              </span>
              <button
                type="button"
                className="btn-link"
                onClick={() => onNavigate?.("documents")}
              >
                <span>View all</span>
                <ChevronRightIcon size={13} />
              </button>
            </div>

            {recentActivity.length > 0 ? (
              <ul className="context-activity-list">
                {recentActivity.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      className="context-activity-item"
                      onClick={item.action}
                    >
                      <span
                        className={`context-activity-icon ${
                          item.kind === "document" ? "is-doc" : "is-chat"
                        }`}
                        aria-hidden="true"
                      >
                        {item.kind === "document" ? (
                          <CheckCircleIcon size={14} />
                        ) : (
                          <MessageIcon size={14} />
                        )}
                      </span>
                      <span className="context-activity-copy">
                        <strong>{item.title}</strong>
                        <small>{item.detail}</small>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="context-empty-text">
                No activity recorded yet. Upload a document or run a query to
                see real workspace updates here.
              </p>
            )}
          </section>

          {/* Compact Agent Monitor */}
          <section className="context-section">
            <div className="context-section-head">
              <span className="context-section-title">
                <span>Agent Pipeline</span>
              </span>
              <button
                type="button"
                className="btn-link"
                onClick={onOpenAgentMonitor}
              >
                Full view
              </button>
            </div>

            <AgentMonitor
              agents={agents}
              compact
              lastExecutionMs={lastExecutionMs}
              lastUpdatedAt={lastUpdatedAt}
            />
          </section>
        </div>
      </aside>
    </>
  );
}
