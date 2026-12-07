import React from "react";
import "./AgentMonitor.css";
import {
  AlertCircleIcon,
  BrainIcon,
  ClockIcon,
  DatabaseIcon,
  DocumentsIcon,
  HelpCircleIcon,
  RefreshIcon,
  SearchIcon,
  SparklesIcon,
} from "./Icons";
import { formatElapsedMs } from "../utils/workspace";

const agentConfig = [
  {
    key: "query_understanding",
    name: "Query Understanding Agent",
    Icon: BrainIcon,
    description: "Analyzes and classifies the user query.",
  },
  {
    key: "retrieval",
    name: "Retrieval Agent",
    Icon: SearchIcon,
    description: "Searches relevant document chunks using FAISS.",
  },
  {
    key: "clarification",
    name: "Clarification Agent",
    Icon: HelpCircleIcon,
    description: "Checks whether the query needs clarification.",
  },
  {
    key: "conversation_memory",
    name: "Conversation Memory Agent",
    Icon: DocumentsIcon,
    description: "Retrieves and stores conversation history.",
  },
  {
    key: "structured_data",
    name: "Structured Data Agent",
    Icon: DatabaseIcon,
    description:
      "Performs exact calculations and analytics on uploaded CSV datasets.",
  },
  {
    key: "response_generation",
    name: "Response Generation Agent",
    Icon: SparklesIcon,
    description: "Generates grounded answers using Gemini.",
  },
];

const statusLabels = {
  completed: "Completed",
  completed_no_history: "No previous history",
  running: "Running",
  not_started: "Waiting",
  error: "Error",
};

export default function AgentMonitor({
  agents = {},
  compact = false,
  lastExecutionMs = null,
  lastUpdatedAt = null,
  onRefresh,
  refreshing = false,
  monitorError = "",
}) {
  const safeAgents = agents && typeof agents === "object" ? agents : {};
  const totalCount = agentConfig.length;

  const getAgentData = (key) => {
    const entry = safeAgents[key];
    return entry && typeof entry === "object" ? entry : {};
  };

  const getAgentStatus = (key) => {
    const { status } = getAgentData(key);
    return typeof status === "string" && status.trim()
      ? status.trim()
      : "not_started";
  };

  const completedCount = agentConfig.filter((agent) =>
    ["completed", "completed_no_history"].includes(getAgentStatus(agent.key))
  ).length;

  const runningCount = agentConfig.filter(
    (agent) => getAgentStatus(agent.key) === "running"
  ).length;

  const errorCount = agentConfig.filter(
    (agent) => getAgentStatus(agent.key) === "error"
  ).length;

  const progressPercent =
    totalCount > 0 ? (completedCount / totalCount) * 100 : 0;

  const elapsedLabel = formatElapsedMs(lastExecutionMs);

  return (
    <section
      className={`agent-monitor ${compact ? "is-compact" : "is-full"}`}
      aria-label="Agent monitor"
    >
      <div className="agent-monitor-header">
        <div>
          <h3>AI Agent Execution</h3>
          <p>{totalCount}-agent intelligent processing pipeline</p>
        </div>

        <div className="agent-header-meta">
          {elapsedLabel && (
            <span
              className="agent-timing-badge"
              title="Measured query round-trip duration"
            >
              <ClockIcon size={12} />
              <span>{elapsedLabel}</span>
            </span>
          )}

          <div className="agent-summary">
            <strong>
              {completedCount}/{totalCount}
            </strong>
            <small>Completed</small>
          </div>

          {!compact && typeof onRefresh === "function" && (
            <button
              type="button"
              className="btn-ghost-sm"
              onClick={onRefresh}
              disabled={refreshing}
              title="Refresh orchestrator telemetry"
            >
              <RefreshIcon
                size={13}
                className={refreshing ? "spin-icon" : ""}
              />
              <span>{refreshing ? "Syncing..." : "Refresh"}</span>
            </button>
          )}
        </div>
      </div>

      {monitorError && (
        <p className="auth-error agent-monitor-error" role="alert">
          <AlertCircleIcon size={14} />
          <span>{monitorError}</span>
        </p>
      )}

      <div
        className="agent-progress"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={totalCount}
        aria-valuenow={completedCount}
        aria-label="Completed orchestrator agents"
      >
        <div
          className="agent-progress-fill"
          style={{
            width: `${progressPercent}%`,
          }}
        />
      </div>

      <div className="agent-list">
        {agentConfig.map((agent) => {
          const data = getAgentData(agent.key);
          const status = getAgentStatus(agent.key);
          const hasKnownStatus = Object.prototype.hasOwnProperty.call(
            statusLabels,
            status
          );

          const { Icon } = agent;
          const activityText = data.intent
            ? `${data.description || agent.description} (Intent: ${data.intent})`
            : data.description || agent.description;

          return (
            <article className="agent-item" key={agent.key}>
              <div className="agent-icon" aria-hidden="true">
                <Icon size={15} />
              </div>

              <div className="agent-info">
                <strong>{data.name || agent.name}</strong>
                {!compact && <small>{activityText}</small>}
              </div>

              <span
                className={`agent-status ${
                  hasKnownStatus ? status : "unknown"
                }`}
              >
                <span className="status-dot" />
                {hasKnownStatus ? statusLabels[status] : "Unknown"}
              </span>
            </article>
          );
        })}
      </div>

      <div className="agent-monitor-footer">
        <span>{totalCount} configured</span>
        <span>{runningCount} active</span>
        <span>{completedCount} completed</span>
        <span>{errorCount} failed</span>
        {lastUpdatedAt && (
          <span className="agent-last-run">Last updated: {lastUpdatedAt}</span>
        )}
      </div>
    </section>
  );
}
