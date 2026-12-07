import React, { useEffect, useMemo, useRef, useState } from "react";
import ConfirmDialog from "./ConfirmDialog";
import {
  AlertCircleIcon,
  CheckCircleIcon,
  CloseIcon,
  DocumentsIcon,
  InfoIcon,
  RefreshIcon,
  SearchIcon,
  TrashIcon,
  UploadIcon,
} from "./Icons";
import {
  deleteDocument,
  getDocumentDetails,
  getUploadedDocuments,
  uploadDocument,
} from "../services/api";
import {
  formatBytes,
  getDocumentExtension,
  getDocumentName,
  MAX_UPLOAD_SIZE_MB,
  SUPPORTED_FILE_EXTENSIONS,
} from "../utils/workspace";

const ACCEPT_STRING = SUPPORTED_FILE_EXTENSIONS.join(",");

function formatDate(iso) {
  if (!iso) return "—";
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return "—";
  return parsed.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function FileUploader({
  selectedDocument,
  onSelectDocument,
  documents,
  loadingDocuments: externalLoadingDocuments,
  documentsError = "",
  onRefreshDocuments,
  compact = false,
  onOpenChatWithDocument,
  onToast,
}) {
  const inputRef = useRef(null);
  const detailsDialogRef = useRef(null);

  const isManaged =
    Array.isArray(documents) && typeof onRefreshDocuments === "function";

  const [file, setFile] = useState(null);
  const [dragActive, setDragActive] = useState(false);
  const [uploadStage, setUploadStage] = useState("idle"); // idle | uploading | processing | indexed | duplicate | failed
  const [uploadProgress, setUploadProgress] = useState(0);
  const [indexedChunks, setIndexedChunks] = useState(null);
  const [localLoadingDocuments, setLocalLoadingDocuments] = useState(
    !isManaged
  );
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [localUploadedFiles, setLocalUploadedFiles] = useState([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [refreshing, setRefreshing] = useState(false);

  // Document details modal & delete confirmation
  const [detailsDoc, setDetailsDoc] = useState(null);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [detailsError, setDetailsError] = useState("");
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const uploadedFiles = isManaged ? documents : localUploadedFiles;
  const loadingDocuments = isManaged
    ? Boolean(externalLoadingDocuments)
    : localLoadingDocuments;
  const displayError = error || documentsError;

  useEffect(() => {
    const dialog = detailsDialogRef.current;
    if (!dialog) return;
    if ((detailsDoc || detailsLoading || detailsError) && !dialog.open) {
      dialog.showModal();
    } else if (!detailsDoc && !detailsLoading && !detailsError && dialog.open) {
      dialog.close();
    }
  }, [detailsDoc, detailsLoading, detailsError]);

  async function loadDocuments() {
    if (isManaged) {
      setRefreshing(true);
      try {
        await onRefreshDocuments();
      } finally {
        setRefreshing(false);
      }
      return;
    }

    setRefreshing(true);
    try {
      const result = await getUploadedDocuments();
      const loadedDocuments = result.documents || [];

      setLocalUploadedFiles(loadedDocuments);

      if (
        selectedDocument &&
        !loadedDocuments.some(
          (item) => item.document_id === selectedDocument.document_id
        )
      ) {
        onSelectDocument(null);
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to load uploaded documents."
      );
    } finally {
      setLocalLoadingDocuments(false);
      setRefreshing(false);
    }
  }

  useEffect(() => {
    if (!isManaged) {
      loadDocuments();
    }
  }, [isManaged]);

  function selectChosenFile(chosen) {
    setFile(chosen || null);
    setMessage("");
    setError("");
    setUploadStage("idle");
    setUploadProgress(0);
    setIndexedChunks(null);
  }

  async function handleUpload(event) {
    event.preventDefault();

    if (!file || uploadStage === "uploading" || uploadStage === "processing") {
      return;
    }

    const ext = `.${file.name.split(".").pop()?.toLowerCase() || ""}`;
    if (!SUPPORTED_FILE_EXTENSIONS.includes(ext)) {
      setUploadStage("failed");
      setError(
        `Unsupported file type. Allowed formats: ${SUPPORTED_FILE_EXTENSIONS.join(", ")}.`
      );
      return;
    }

    if (file.size === 0) {
      setUploadStage("failed");
      setError("The selected file is empty.");
      return;
    }

    if (file.size > MAX_UPLOAD_SIZE_MB * 1024 * 1024) {
      setUploadStage("failed");
      setError(`File exceeds the ${MAX_UPLOAD_SIZE_MB} MB upload limit.`);
      return;
    }

    setUploadStage("uploading");
    setUploadProgress(0);
    setIndexedChunks(null);
    setMessage("");
    setError("");

    try {
      const result = await uploadDocument(file, {
        onProgress: (percent) => setUploadProgress(percent),
        onStageChange: (stage) => setUploadStage(stage),
      });

      const newDocument = {
        document_id: result.document_id,
        original_filename: result.original_filename || file.name,
        file_type: ext,
        size_bytes: file.size,
      };

      if (!newDocument.document_id) {
        throw new Error(
          "Upload succeeded, but the document identifier was not returned."
        );
      }

      await loadDocuments();
      onSelectDocument(newDocument);

      if (result.duplicate) {
        setUploadStage("duplicate");
        const dupMsg =
          result.message ||
          `${file.name} was already uploaded. Using the existing indexed document.`;
        setMessage(dupMsg);
        onToast?.({
          variant: "info",
          title: "Duplicate document",
          message: dupMsg,
          category: "document",
        });
      } else {
        setUploadStage("indexed");
        setIndexedChunks(
          typeof result.indexed_chunks === "number"
            ? result.indexed_chunks
            : null
        );
        const okMsg =
          result.message || `${file.name} uploaded and indexed successfully.`;
        setMessage(okMsg);
        onToast?.({
          variant: "success",
          title: "Document indexed",
          message: okMsg,
          category: "document",
        });
      }

      setFile(null);
      if (inputRef.current) {
        inputRef.current.value = "";
      }
    } catch (err) {
      const errMsg =
        err instanceof Error ? err.message : "Unable to upload the document.";
      setUploadStage("failed");
      setError(errMsg);
      onToast?.({
        variant: "error",
        title: "Upload failed",
        message: errMsg,
        category: "document",
      });
    }
  }

  async function handleInspectDetails(doc) {
    setDetailsDoc(doc);
    setDetailsLoading(true);
    setDetailsError("");

    try {
      const fresh = await getDocumentDetails(doc.document_id);
      setDetailsDoc(fresh);
    } catch (err) {
      setDetailsError(
        err instanceof Error ? err.message : "Unable to fetch document details."
      );
    } finally {
      setDetailsLoading(false);
    }
  }

  async function handleConfirmDeleteDocument() {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    setError("");

    try {
      await deleteDocument(deleteTarget.document_id);
      if (selectedDocument?.document_id === deleteTarget.document_id) {
        onSelectDocument(null);
      }
      if (detailsDoc?.document_id === deleteTarget.document_id) {
        setDetailsDoc(null);
      }
      const deletedName = getDocumentName(deleteTarget);
      setDeleteTarget(null);
      await loadDocuments();
      onToast?.({
        variant: "success",
        title: "Document deleted",
        message: `${deletedName} and its indexed chunks were removed.`,
        category: "document",
      });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Unable to delete document.";
      setError(msg);
      onToast?.({
        variant: "error",
        title: "Delete failed",
        message: msg,
        category: "document",
      });
    } finally {
      setDeleting(false);
    }
  }

  function handleDrop(event) {
    event.preventDefault();
    setDragActive(false);
    const dropped = event.dataTransfer?.files?.[0];
    if (dropped) {
      selectChosenFile(dropped);
    }
  }

  function handleDocumentSelection(event) {
    const documentId = event.target.value;

    if (!documentId) {
      onSelectDocument(null);
      return;
    }

    const document = uploadedFiles.find(
      (item) => item.document_id === documentId
    );

    onSelectDocument(document || null);
  }

  const availableTypes = useMemo(() => {
    const counts = { ALL: uploadedFiles.length };
    uploadedFiles.forEach((doc) => {
      const ext = getDocumentExtension(doc);
      counts[ext] = (counts[ext] || 0) + 1;
    });
    return counts;
  }, [uploadedFiles]);

  const availableStatuses = useMemo(() => {
    const set = new Set();
    uploadedFiles.forEach((doc) => {
      if (doc.status) set.add(doc.status);
    });
    return Array.from(set);
  }, [uploadedFiles]);

  const filteredDocuments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return uploadedFiles.filter((doc) => {
      const name = getDocumentName(doc).toLowerCase();
      const ext = getDocumentExtension(doc);
      const docStatus = doc.status || "indexed";
      const matchesType = typeFilter === "ALL" || ext === typeFilter;
      const matchesStatus =
        statusFilter === "ALL" || docStatus === statusFilter;
      const matchesQuery = !q || name.includes(q);
      return matchesType && matchesStatus && matchesQuery;
    });
  }, [uploadedFiles, searchQuery, typeFilter, statusFilter]);

  const isUploading =
    uploadStage === "uploading" || uploadStage === "processing";

  return (
    <div className={`documents-manager ${compact ? "is-compact" : ""}`}>
      {/* Upload Card */}
      <section className="saas-card document-upload-card" aria-label="Upload document">
        <div className="document-uploader-header">
          <div className="upload-icon" aria-hidden="true">
            <UploadIcon size={18} />
          </div>
          <div>
            <h2>Upload documents &amp; datasets</h2>
            <p className="upload-description">
              Supported: PDF, DOCX, TXT, Markdown, CSV (max {MAX_UPLOAD_SIZE_MB} MB)
            </p>
          </div>
        </div>

        <form onSubmit={handleUpload} className="upload-form-stack">
          <label
            className={`file-drop-area ${dragActive ? "drag-active" : ""}`}
            onDragOver={(event) => {
              event.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={handleDrop}
          >
            <span className="file-drop-title">
              {file ? file.name : "Choose or drop a file here"}
            </span>

            <span className="file-drop-hint">
              {file
                ? `${getDocumentExtension(file.name)} · ${formatBytes(file.size)}`
                : "Automatic text extraction, chunking, and FAISS indexing"}
            </span>

            <input
              ref={inputRef}
              type="file"
              accept={ACCEPT_STRING}
              disabled={isUploading}
              onChange={(event) => selectChosenFile(event.target.files?.[0] || null)}
            />
          </label>

          {isUploading && (
            <div className="upload-progress-box" role="status" aria-live="polite">
              <div className="upload-progress-head">
                <span>
                  {uploadStage === "uploading"
                    ? "Uploading file..."
                    : "Processing & indexing chunks..."}
                </span>
                <strong>{uploadProgress}%</strong>
              </div>
              <div className="upload-progress-track">
                <div
                  className={`upload-progress-fill ${
                    uploadStage === "processing" ? "is-processing" : ""
                  }`}
                  style={{ width: `${uploadProgress}%` }}
                />
              </div>
            </div>
          )}

          <div className="upload-actions-row">
            <button
              className="btn-primary upload-submit-btn"
              type="submit"
              disabled={!file || isUploading}
            >
              {uploadStage === "uploading"
                ? "Uploading..."
                : uploadStage === "processing"
                  ? "Indexing..."
                  : "Upload & Index"}
            </button>

            {file && !isUploading && (
              <button
                type="button"
                className="btn-secondary"
                onClick={() => {
                  selectChosenFile(null);
                  if (inputRef.current) inputRef.current.value = "";
                }}
              >
                Clear
              </button>
            )}
          </div>
        </form>

        {message && (
          <div
            className={`upload-feedback ${
              uploadStage === "duplicate" ? "is-duplicate" : "is-success"
            }`}
            role="status"
          >
            <CheckCircleIcon size={16} />
            <div>
              <strong>
                {uploadStage === "duplicate" ? "Duplicate detected" : "Indexed"}
              </strong>
              <span>{message}</span>
              {typeof indexedChunks === "number" && (
                <small>Indexed chunks: {indexedChunks}</small>
              )}
            </div>
          </div>
        )}

        {displayError && (
          <div className="upload-feedback is-error" role="alert">
            <AlertCircleIcon size={16} />
            <div>
              <strong>Action error</strong>
              <span>{displayError}</span>
            </div>
          </div>
        )}
      </section>

      {/* Document Library Card */}
      <section className="saas-card document-library-card" aria-label="Document library">
        <div className="library-header">
          <div>
            <h2>Uploaded Library ({uploadedFiles.length})</h2>
            <p>
              Select a specific document to scope queries, inspect metadata, or
              remove files.
            </p>
          </div>

          <button
            type="button"
            className="btn-secondary"
            onClick={loadDocuments}
            disabled={refreshing || loadingDocuments}
          >
            <RefreshIcon size={14} className={refreshing ? "spin-icon" : ""} />
            <span>{refreshing ? "Refreshing..." : "Refresh"}</span>
          </button>
        </div>

        {/* Scope Selector & Filter Controls */}
        <div className="library-controls">
          <div className="library-search-box">
            <SearchIcon size={15} />
            <input
              type="search"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="Search documents by filename..."
              aria-label="Search uploaded documents"
            />
          </div>

          <div className="library-filter-pills" role="group" aria-label="Filter by file type">
            {["ALL", "PDF", "DOCX", "TXT", "MD", "CSV"].map((typeKey) => {
              const count = availableTypes[typeKey] || 0;
              if (typeKey !== "ALL" && count === 0) return null;
              return (
                <button
                  key={typeKey}
                  type="button"
                  className={`filter-pill ${typeFilter === typeKey ? "active" : ""}`}
                  onClick={() => setTypeFilter(typeKey)}
                >
                  <span>{typeKey}</span>
                  <small>{count}</small>
                </button>
              );
            })}
          </div>

          {availableStatuses.length > 1 && (
            <select
              className="status-filter-select"
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value)}
              aria-label="Filter by indexing status"
            >
              <option value="ALL">All statuses</option>
              {availableStatuses.map((status) => (
                <option key={status} value={status}>
                  {status}
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="library-scope-bar">
          <label htmlFor="library-scope-select">Active chat query scope:</label>
          <select
            id="library-scope-select"
            className="document-selector"
            value={selectedDocument?.document_id || ""}
            onChange={handleDocumentSelection}
          >
            <option value="">Search all my documents</option>
            {uploadedFiles.map((item) => (
              <option key={item.document_id} value={item.document_id}>
                {getDocumentName(item)}
              </option>
            ))}
          </select>
        </div>

        {loadingDocuments ? (
          <div className="skeleton-list" aria-busy="true">
            <div className="skeleton-row" />
            <div className="skeleton-row" />
            <div className="skeleton-row" />
          </div>
        ) : filteredDocuments.length > 0 ? (
          <div
            tabIndex={0}
            role="region"
            aria-labelledby="documents-table-caption"
            className="responsive-table-wrapper"
          >
            <table className="documents-table">
              <caption id="documents-table-caption" className="visually-hidden">
                Uploaded documents and datasets
              </caption>
              <thead>
                <tr>
                  <th scope="col">Document Name</th>
                  <th scope="col">Type</th>
                  <th scope="col">Size</th>
                  <th scope="col">Status</th>
                  <th scope="col">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredDocuments.map((doc) => {
                  const name = getDocumentName(doc);
                  const ext = getDocumentExtension(doc);
                  const isSelected =
                    selectedDocument?.document_id === doc.document_id;
                  const statusText = isSelected
                    ? "Active scope"
                    : doc.status === "processing"
                      ? "Processing"
                      : "Indexed";

                  return (
                    <tr
                      key={doc.document_id}
                      className={isSelected ? "is-selected" : ""}
                    >
                      <th scope="row" data-label="Document Name">
                        <div className="doc-cell-name">
                          <span className={`file-type-badge type-${ext.toLowerCase()}`}>
                            {ext}
                          </span>
                          <span title={name} className="doc-filename">
                            {name}
                          </span>
                        </div>
                      </th>
                      <td data-label="Type">{ext}</td>
                      <td data-label="Size">{formatBytes(doc.size_bytes)}</td>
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
                          {statusText}
                        </span>
                      </td>
                      <td data-label="Actions" className="doc-actions-cell">
                        <div className="doc-row-actions">
                          <button
                            type="button"
                            className="btn-ghost-sm doc-action-icon"
                            onClick={() => handleInspectDetails(doc)}
                            title="View document details"
                            aria-label={`View details for ${name}`}
                          >
                            <InfoIcon size={13} />
                          </button>

                          <button
                            type="button"
                            className="btn-ghost-sm"
                            onClick={() =>
                              onSelectDocument(isSelected ? null : doc)
                            }
                          >
                            {isSelected ? "Clear" : "Select"}
                          </button>

                          {typeof onOpenChatWithDocument === "function" && (
                            <button
                              type="button"
                              className="btn-primary-sm"
                              onClick={() => onOpenChatWithDocument(doc)}
                            >
                              Ask AI
                            </button>
                          )}

                          <button
                            type="button"
                            className="btn-ghost-sm danger"
                            onClick={() => setDeleteTarget(doc)}
                            title="Delete document"
                            aria-label={`Delete ${name}`}
                          >
                            <TrashIcon size={13} />
                            <span>Delete</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty-state-panel compact">
            <div className="empty-state-icon" aria-hidden="true">
              <DocumentsIcon size={20} />
            </div>
            <h3>
              {uploadedFiles.length === 0
                ? "No uploaded documents yet"
                : "No matching documents found"}
            </h3>
            <p>
              {uploadedFiles.length === 0
                ? "Upload a PDF, DOCX, TXT, Markdown, or CSV file above to begin indexing."
                : "Try clearing your filename search or file-type filter."}
            </p>
            {uploadedFiles.length > 0 && (
              <button
                type="button"
                className="btn-secondary"
                onClick={() => {
                  setSearchQuery("");
                  setTypeFilter("ALL");
                  setStatusFilter("ALL");
                }}
              >
                Reset filters
              </button>
            )}
          </div>
        )}
      </section>

      {/* Document Details Modal */}
      <dialog
        ref={detailsDialogRef}
        className="confirm-dialog details-dialog"
        closedby="any"
        aria-labelledby="doc-details-title"
        onClose={() => {
          setDetailsDoc(null);
          setDetailsError("");
          setDetailsLoading(false);
        }}
      >
        {detailsDoc && (
          <div className="confirm-dialog-surface">
            <header className="confirm-dialog-header">
              <div className="confirm-dialog-title-row">
                <h1 id="doc-details-title">{getDocumentName(detailsDoc)}</h1>
              </div>
              <button
                type="button"
                className="icon-btn"
                onClick={() => detailsDialogRef.current?.close()}
                aria-label="Close document details"
                autoFocus
              >
                <CloseIcon size={16} />
              </button>
            </header>

            {detailsLoading ? (
              <p className="confirm-dialog-message">Loading metadata...</p>
            ) : detailsError ? (
              <p className="auth-error" role="alert">
                {detailsError}
              </p>
            ) : (
              <dl className="context-kv-list">
                <div>
                  <dt>File type</dt>
                  <dd>{getDocumentExtension(detailsDoc)}</dd>
                </div>
                <div>
                  <dt>Size</dt>
                  <dd>{formatBytes(detailsDoc.size_bytes)}</dd>
                </div>
                <div>
                  <dt>Status</dt>
                  <dd>{detailsDoc.status || "indexed"}</dd>
                </div>
                {typeof detailsDoc.indexed_chunks === "number" && (
                  <div>
                    <dt>Indexed chunks</dt>
                    <dd>{detailsDoc.indexed_chunks}</dd>
                  </div>
                )}
                {detailsDoc.created_at && (
                  <div>
                    <dt>Uploaded</dt>
                    <dd>{formatDate(detailsDoc.created_at)}</dd>
                  </div>
                )}
                <div>
                  <dt>Document ID</dt>
                  <dd className="mono-id">{detailsDoc.document_id}</dd>
                </div>
              </dl>
            )}

            <footer className="confirm-dialog-actions">
              <button
                type="button"
                className="btn-ghost-sm danger"
                onClick={() => {
                  const target = detailsDoc;
                  detailsDialogRef.current?.close();
                  setDeleteTarget(target);
                }}
                title="Delete document"
              >
                <TrashIcon size={13} />
                <span>Delete document</span>
              </button>
              {typeof onOpenChatWithDocument === "function" && (
                <button
                  type="button"
                  className="btn-primary"
                  onClick={() => {
                    const target = detailsDoc;
                    detailsDialogRef.current?.close();
                    onOpenChatWithDocument(target);
                  }}
                >
                  Ask AI about this file
                </button>
              )}
              <button
                type="button"
                className="btn-secondary"
                onClick={() => detailsDialogRef.current?.close()}
              >
                Close
              </button>
            </footer>
          </div>
        )}
      </dialog>

      {/* Delete Document Confirmation */}
      <ConfirmDialog
        isOpen={Boolean(deleteTarget)}
        title="Delete document?"
        message={
          deleteTarget
            ? `Permanently delete "${getDocumentName(
                deleteTarget
              )}" and remove all of its indexed chunks from your knowledge base?`
            : ""
        }
        confirmLabel="Delete document"
        loading={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDeleteDocument}
      />
    </div>
  );
}
