import React, { useEffect, useId, useRef } from "react";
import { AlertCircleIcon, CloseIcon } from "./Icons";

export default function ConfirmDialog({
  isOpen,
  title,
  message,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  destructive = true,
  loading = false,
  onConfirm,
  onCancel,
}) {
  const dialogRef = useRef(null);
  const titleId = useId();
  const descId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (isOpen && !dialog.open) {
      dialog.showModal();
    } else if (!isOpen && dialog.open) {
      dialog.close();
    }
  }, [isOpen]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || "closedBy" in HTMLDialogElement.prototype) {
      return undefined;
    }

    let pressedOutside = false;
    const isOutside = (event) => {
      const rect = dialog.getBoundingClientRect();
      return (
        event.clientX < rect.left ||
        event.clientX > rect.right ||
        event.clientY < rect.top ||
        event.clientY > rect.bottom
      );
    };

    const handleDown = (event) => {
      pressedOutside = isOutside(event);
    };
    const handleUp = (event) => {
      if (pressedOutside && isOutside(event) && !loading) {
        dialog.close();
      }
      pressedOutside = false;
    };

    dialog.addEventListener("pointerdown", handleDown);
    dialog.addEventListener("pointerup", handleUp);
    return () => {
      dialog.removeEventListener("pointerdown", handleDown);
      dialog.removeEventListener("pointerup", handleUp);
    };
  }, [loading]);

  function handleClose() {
    const dialog = dialogRef.current;
    if (dialog) dialog.returnValue = "";
    onCancel?.();
  }

  return (
    <dialog
      ref={dialogRef}
      className="confirm-dialog"
      closedby={loading ? "none" : "any"}
      aria-labelledby={titleId}
      aria-describedby={descId}
      onCancel={(event) => {
        if (loading) event.preventDefault();
      }}
      onClose={handleClose}
    >
      <div className="confirm-dialog-surface">
        <header className="confirm-dialog-header">
          <div className="confirm-dialog-title-row">
            {destructive && (
              <span className="confirm-dialog-warn-icon" aria-hidden="true">
                <AlertCircleIcon size={18} />
              </span>
            )}
            <h1 id={titleId}>{title}</h1>
          </div>
          <button
            type="button"
            className="icon-btn"
            onClick={() => !loading && dialogRef.current?.close()}
            aria-label="Close confirmation dialog"
            disabled={loading}
          >
            <CloseIcon size={16} />
          </button>
        </header>

        <p id={descId} className="confirm-dialog-message">
          {message}
        </p>

        <footer className="confirm-dialog-actions">
          <button
            type="button"
            className="btn-secondary"
            onClick={() => dialogRef.current?.close()}
            disabled={loading}
            autoFocus
          >
            {cancelLabel}
          </button>

          <button
            type="button"
            className={destructive ? "btn-danger" : "btn-primary"}
            onClick={onConfirm}
            disabled={loading}
          >
            {loading ? "Processing..." : confirmLabel}
          </button>
        </footer>
      </div>
    </dialog>
  );
}
