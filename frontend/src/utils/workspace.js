export const SUPPORTED_FILE_EXTENSIONS = [".pdf", ".docx", ".txt", ".md", ".csv"];
export const MAX_UPLOAD_SIZE_MB = 15;

/**
 * Resolve the display filename for a document entry or string.
 */
export function getDocumentName(doc) {
  if (!doc) return "";
  if (typeof doc === "string") return doc;
  return doc.original_filename || doc.name || doc.document_id || "Untitled document";
}

/**
 * Resolve normalized lowercase extension label without leading dot (e.g. "PDF").
 */
export function getDocumentExtension(doc) {
  if (!doc) return "FILE";
  const raw =
    typeof doc === "string"
      ? doc
      : doc.file_type || doc.original_filename || doc.name || "";
  const cleaned = String(raw).trim().toLowerCase();
  const ext = cleaned.startsWith(".")
    ? cleaned.slice(1)
    : cleaned.includes(".")
      ? cleaned.split(".").pop()
      : cleaned;
  return ext ? ext.toUpperCase() : "FILE";
}

/**
 * Format a byte count into human-readable units.
 */
export function formatBytes(bytes) {
  if (typeof bytes !== "number" || !Number.isFinite(bytes) || bytes < 0) {
    return "—";
  }
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB"];
  let value = bytes / 1024;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  return `${value >= 10 ? value.toFixed(1) : value.toFixed(2)} ${units[unitIndex]}`;
}

/**
 * Format elapsed milliseconds cleanly when real execution timing exists.
 */
export function formatElapsedMs(ms) {
  if (typeof ms !== "number" || !Number.isFinite(ms) || ms < 0) {
    return null;
  }
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}

/**
 * Extract structured overview facts and GFM tables from backend Markdown answers.
 */
export function parseStructuredMarkdown(markdown) {
  if (typeof markdown !== "string" || !markdown.trim()) {
    return { metrics: [], tables: [] };
  }

  const metrics = [];
  const metricPatterns = [
    { label: "Rows", regex: /^-\s*Rows:\s*([0-9,]+(?:\.[0-9]+)?)/im },
    { label: "Columns", regex: /^-\s*Columns:\s*([0-9,]+(?:\.[0-9]+)?)/im },
    { label: "Duplicate rows", regex: /^-\s*Duplicate rows:\s*([0-9,]+(?:\.[0-9]+)?)/im },
    { label: "Missing cells", regex: /^-\s*Missing cells:\s*([0-9,]+(?:\.[0-9]+)?)/im },
    { label: "Unique rows", regex: /contains\s+\*\*([0-9,]+)\s+unique rows\*\*/i },
    { label: "Coefficient", regex: /^-\s*Coefficient:\s*\*\*(-?[0-9.,]+)\*\*/im },
    { label: "Sample size", regex: /^-\s*Sample size:\s*([0-9,]+)/im },
  ];

  for (const item of metricPatterns) {
    const match = markdown.match(item.regex);
    if (match?.[1]) {
      metrics.push({ label: item.label, value: match[1] });
    }
  }

  const lines = markdown.split(/\r?\n/);
  const tables = [];
  let index = 0;

  while (index < lines.length - 1) {
    const headerLine = lines[index].trim();
    const separatorLine = lines[index + 1]?.trim() || "";

    if (
      headerLine.startsWith("|") &&
      separatorLine.startsWith("|") &&
      /^\|[\s:|-]+\|$/.test(separatorLine)
    ) {
      const parseRow = (line) =>
        line
          .replace(/^\|/, "")
          .replace(/\|$/, "")
          .split("|")
          .map((cell) => cell.trim());

      const headers = parseRow(headerLine);
      const rows = [];
      let rowIndex = index + 2;

      while (rowIndex < lines.length && lines[rowIndex].trim().startsWith("|")) {
        rows.push(parseRow(lines[rowIndex].trim()));
        rowIndex += 1;
      }

      if (headers.length > 0 && rows.length > 0) {
        tables.push({ headers, rows });
      }
      index = rowIndex;
    } else {
      index += 1;
    }
  }

  return { metrics, tables };
}
