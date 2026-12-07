import React, { useEffect, useMemo, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  AlertCircleIcon,
  ChartIcon,
  DatabaseIcon,
  SendIcon,
  TableIcon,
  UploadIcon,
} from "../components/Icons";
import { askQuestion, getAnalyticsSummary } from "../services/api";
import {
  formatBytes,
  getDocumentExtension,
  getDocumentName,
  parseStructuredMarkdown,
} from "../utils/workspace";

const ANALYSIS_PRESETS = [
  {
    id: "overview",
    label: "Dataset Overview",
    prompt: "Give me a dataset overview profile.",
  },
  {
    id: "columns",
    label: "Column Inventory",
    prompt: "List all columns in the dataset.",
  },
  {
    id: "missing",
    label: "Missing Values",
    prompt: "Show missing values in the dataset.",
  },
  {
    id: "duplicates",
    label: "Duplicate Check",
    prompt: "Check duplicate rows in the dataset.",
  },
];

function extractChartBars(table) {
  if (!table || !table.headers?.length || !table.rows?.length) return null;

  const numericColIndex = table.headers.findIndex((h) =>
    /percentage|count|mean|average|sum|median|value/i.test(h)
  );
  if (numericColIndex <= 0) return null;

  const items = table.rows
    .slice(0, 10)
    .map((row) => {
      const label = row[0] || "Item";
      const rawVal = String(row[numericColIndex] || "").replace(/[%,$₹€£\s]/g, "");
      const num = Number.parseFloat(rawVal);
      if (!Number.isFinite(num)) return null;
      return {
        label,
        value: num,
        display: row[numericColIndex],
      };
    })
    .filter(Boolean);

  if (items.length < 2) return null;
  const maxVal = Math.max(...items.map((item) => Math.abs(item.value)), 1);

  return {
    metricLabel: table.headers[numericColIndex],
    items: items.map((item) => ({
      ...item,
      widthPercent: Math.max(
        4,
        Math.min(100, (Math.abs(item.value) / maxVal) * 100)
      ),
    })),
  };
}

function isClarificationResponse(result) {
  if (!result) return false;
  if (result.needs_clarification) return true;
  const text = (result.answer || "").toLowerCase();
  return (
    text.includes("please clarify") ||
    text.includes("which column") ||
    text.includes("multiple csv datasets were found") ||
    text.includes("could not safely execute")
  );
}

export default function AnalyticsPage({
  documents = [],
  loadingDocuments = false,
  analyticsSummary = null,
  onNavigateDocuments,
  onRecordQueryUsage,
  onToast,
}) {
  const csvDatasets = useMemo(
    () => documents.filter((doc) => getDocumentExtension(doc) === "CSV"),
    [documents]
  );

  const [selectedDatasetId, setSelectedDatasetId] = useState("");
  const [customPrompt, setCustomPrompt] = useState("");
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");
  const [analysisResult, setAnalysisResult] = useState(null);
  const [activeQueryText, setActiveQueryText] = useState("");
  const [backendSummary, setBackendSummary] = useState(analyticsSummary);

  useEffect(() => {
    setBackendSummary(analyticsSummary);
  }, [analyticsSummary]);

  useEffect(() => {
    if (!selectedDatasetId && csvDatasets.length > 0) {
      setSelectedDatasetId(csvDatasets[0].document_id);
    } else if (
      selectedDatasetId &&
      !csvDatasets.some((d) => d.document_id === selectedDatasetId)
    ) {
      setSelectedDatasetId(csvDatasets[0]?.document_id || "");
    }
  }, [csvDatasets, selectedDatasetId]);

  useEffect(() => {
    let cancelled = false;
    async function refreshSummary() {
      try {
        const res = await getAnalyticsSummary();
        if (!cancelled) setBackendSummary(res);
      } catch {
        // Non-blocking telemetry read.
      }
    }
    if (!analyticsSummary) {
      refreshSummary();
    }
    return () => {
      cancelled = true;
    };
  }, [analyticsSummary]);

  const selectedDataset = useMemo(
    () => csvDatasets.find((d) => d.document_id === selectedDatasetId) || null,
    [csvDatasets, selectedDatasetId]
  );

  async function runDatasetAnalysis(promptText) {
    const query = promptText.trim();
    if (!selectedDataset || !query || running) return;

    setRunning(true);
    setError("");
    setActiveQueryText(query);

    try {
      const response = await askQuestion(
        query,
        null,
        selectedDataset.document_id
      );

      setAnalysisResult(response);
      onRecordQueryUsage?.(response);
      onToast?.({
        variant: "success",
        title: "Analysis complete",
        message: `${getDocumentName(selectedDataset)} analyzed cleanly.`,
        category: "query",
      });
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "Unable to complete structured CSV analysis.";
      setError(msg);
      onToast?.({
        variant: "error",
        title: "Analysis failed",
        message: msg,
        category: "query",
      });
    } finally {
      setRunning(false);
    }
  }

  const parsed = useMemo(
    () => parseStructuredMarkdown(analysisResult?.answer || ""),
    [analysisResult]
  );

  const chartData = useMemo(() => {
    for (const table of parsed.tables) {
      const candidate = extractChartBars(table);
      if (candidate) return candidate;
    }
    return null;
  }, [parsed.tables]);

  const needsClarification = isClarificationResponse(analysisResult);

  if (loadingDocuments) {
    return (
      <section className="analytics-view" aria-label="CSV Analytics">
        <div className="saas-card">
          <div className="skeleton-list" aria-busy="true">
            <div className="skeleton-row" />
            <div className="skeleton-row" />
            <div className="skeleton-row" />
          </div>
        </div>
      </section>
    );
  }

  if (csvDatasets.length === 0) {
    return (
      <section className="analytics-view" aria-label="CSV Analytics">
        <div className="saas-card empty-state-panel">
          <div className="empty-state-icon" aria-hidden="true">
            <ChartIcon size={24} />
          </div>
          <h2>No CSV datasets uploaded yet</h2>
          <p>
            Upload a <code>.csv</code> file in Documents to inspect dataset
            schemas, column statistics, missing values, and grouped distributions
            using the Structured Data Agent.
          </p>
          {typeof onNavigateDocuments === "function" && (
            <button
              type="button"
              className="btn-primary"
              onClick={onNavigateDocuments}
            >
              <UploadIcon size={15} />
              <span>Upload CSV dataset</span>
            </button>
          )}
        </div>
      </section>
    );
  }

  return (
    <section className="analytics-view" aria-label="CSV Analytics">
      {backendSummary && (
        <div className="analytics-summary-strip">
          <article className="metric-card kpi-card kpi-blue">
            <div className="metric-card-main">
              <span className="metric-icon kpi-icon-blue" aria-hidden="true">
                <TableIcon size={17} />
              </span>
              <div className="metric-copy">
                <span className="metric-label">CSV Datasets</span>
                <strong className="metric-value">{csvDatasets.length}</strong>
                <small className="metric-footnote">
                  Ready for structured analysis
                </small>
              </div>
            </div>
          </article>

          <article className="metric-card kpi-card kpi-emerald">
            <div className="metric-card-main">
              <span className="metric-icon kpi-icon-emerald" aria-hidden="true">
                <ChartIcon size={17} />
              </span>
              <div className="metric-copy">
                <span className="metric-label">Queries Processed</span>
                <strong className="metric-value">
                  {backendSummary.total_queries ?? 0}
                </strong>
                <small className="metric-footnote">
                  Across {backendSummary.total_conversations ?? 0} conversations
                </small>
              </div>
            </div>
          </article>

          <article className="metric-card kpi-card kpi-indigo">
            <div className="metric-card-main">
              <span className="metric-icon kpi-icon-indigo" aria-hidden="true">
                <DatabaseIcon size={17} />
              </span>
              <div className="metric-copy">
                <span className="metric-label">Indexed Documents</span>
                <strong className="metric-value">
                  {backendSummary.total_documents ?? documents.length}
                </strong>
                <small className="metric-footnote">
                  Engine status: {backendSummary.status || "active"}
                </small>
              </div>
            </div>
          </article>
        </div>
      )}

      {/* Dataset Selector & Action Toolbar */}
      <article className="saas-card analytics-toolbar-card">
        <div className="analytics-toolbar-grid">
          <div className="analytics-dataset-select-group">
            <label htmlFor="analytics-dataset-select">Active CSV Dataset</label>
            <select
              id="analytics-dataset-select"
              className="document-selector"
              value={selectedDatasetId}
              onChange={(event) => {
                setSelectedDatasetId(event.target.value);
                setAnalysisResult(null);
                setError("");
              }}
            >
              {csvDatasets.map((dataset) => (
                <option key={dataset.document_id} value={dataset.document_id}>
                  {getDocumentName(dataset)} ({formatBytes(dataset.size_bytes)})
                </option>
              ))}
            </select>
          </div>

          <div className="analytics-preset-bar">
            <span className="analytics-preset-label">Run live analysis:</span>
            <div className="analytics-preset-buttons">
              {ANALYSIS_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  className="btn-secondary"
                  disabled={running || !selectedDataset}
                  onClick={() => runDatasetAnalysis(preset.prompt)}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <form
          className="analytics-custom-query"
          onSubmit={(event) => {
            event.preventDefault();
            runDatasetAnalysis(customPrompt);
          }}
        >
          <input
            type="text"
            value={customPrompt}
            onChange={(event) => setCustomPrompt(event.target.value)}
            placeholder="Ask an analytics question on this dataset (e.g., Calculate mean by category or check correlation)..."
            aria-label="Custom CSV analysis query"
            disabled={running}
          />
          <button
            type="submit"
            className="btn-primary"
            disabled={running || !customPrompt.trim()}
          >
            <SendIcon size={14} />
            <span>{running ? "Analyzing..." : "Run Analysis"}</span>
          </button>
        </form>
      </article>

      {error && (
        <div className="upload-feedback is-error" role="alert">
          <AlertCircleIcon size={16} />
          <div>
            <strong>Analysis error</strong>
            <span>{error}</span>
          </div>
        </div>
      )}

      {running && (
        <div className="saas-card" aria-busy="true" role="status">
          <p className="analytics-running-label">
            Running Structured Data Agent on{" "}
            <strong>{getDocumentName(selectedDataset)}</strong>...
          </p>
          <div className="skeleton-list">
            <div className="skeleton-row" />
            <div className="skeleton-row" />
          </div>
        </div>
      )}

      {!running && analysisResult && (
        <>
          {needsClarification && (
            <div className="upload-feedback is-duplicate" role="status">
              <AlertCircleIcon size={16} />
              <div>
                <strong>Clarification needed</strong>
                <span>
                  The structured data planner needs more specific column names or
                  criteria. Review the message below and refine your question.
                </span>
              </div>
            </div>
          )}

          {(parsed.metrics.length > 0 ||
            typeof analysisResult.rows_analyzed === "number") && (
            <div className="analytics-metrics-grid">
              {typeof analysisResult.rows_analyzed === "number" &&
                !parsed.metrics.some((m) => m.label === "Rows") && (
                  <article className="metric-card">
                    <span className="metric-label">Rows Analyzed</span>
                    <strong className="metric-value">
                      {analysisResult.rows_analyzed.toLocaleString("en-IN")}
                    </strong>
                    <small className="metric-footnote">
                      {analysisResult.dataset_filename ||
                        getDocumentName(selectedDataset)}
                    </small>
                  </article>
                )}

              {parsed.metrics.map((item) => (
                <article className="metric-card kpi-card kpi-blue" key={item.label}>
                  <div className="metric-card-main">
                    <span className="metric-icon kpi-icon-blue" aria-hidden="true">
                      <ChartIcon size={16} />
                    </span>
                    <div className="metric-copy">
                      <span className="metric-label">{item.label}</span>
                      <strong className="metric-value">{item.value}</strong>
                      <small className="metric-footnote">
                        {analysisResult.dataset_filename ||
                          getDocumentName(selectedDataset)}
                      </small>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}

          <div className="analytics-results-layout">
            <article className="saas-card analytics-markdown-card">
              <div className="saas-card-header">
                <div>
                  <h2>
                    {needsClarification
                      ? "Planner Clarification"
                      : "Analysis Output"}
                  </h2>
                  <p>{activeQueryText}</p>
                </div>
                <span
                  className={`status-badge ${
                    needsClarification ? "running" : "completed"
                  }`}
                >
                  {needsClarification ? "Needs input" : "Verified result"}
                </span>
              </div>

              <div className="message-content analytics-markdown-body">
                <ReactMarkdown remarkPlugins={[remarkGfm]}>
                  {analysisResult.answer || ""}
                </ReactMarkdown>
              </div>
            </article>

            {chartData && (
              <article className="saas-card analytics-chart-card">
                <div className="saas-card-header">
                  <div>
                    <h2>Visual Breakdown</h2>
                    <p>Metric: {chartData.metricLabel}</p>
                  </div>
                  <ChartIcon size={16} />
                </div>

                <div className="analytics-bar-list">
                  {chartData.items.map((item) => (
                    <div className="analytics-bar-row" key={item.label}>
                      <div className="analytics-bar-labels">
                        <span title={item.label}>{item.label}</span>
                        <strong>{item.display}</strong>
                      </div>
                      <div className="analytics-bar-track">
                        <div
                          className="analytics-bar-fill"
                          style={{ width: `${item.widthPercent}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </article>
            )}
          </div>
        </>
      )}

      {!running && !analysisResult && (
        <article className="saas-card analytics-empty-prompt">
          <div className="empty-inline-state">
            <span className="empty-inline-icon" aria-hidden="true">
              <TableIcon size={18} />
            </span>
            <div>
              <strong>
                Ready to inspect {getDocumentName(selectedDataset)}
              </strong>
              <p>
                Choose a preset operation above or ask a custom statistical
                question (mean, correlation, grouping, rankings, filters) on
                this CSV file.
              </p>
            </div>
          </div>

          {backendSummary && (
            <p className="analytics-telemetry-note">
              <DatabaseIcon size={13} />
              <span>
                Account telemetry: {backendSummary.total_queries ?? 0} total
                queries across {backendSummary.total_conversations ?? 0}{" "}
                conversations.
              </span>
            </p>
          )}
        </article>
      )}
    </section>
  );
}
