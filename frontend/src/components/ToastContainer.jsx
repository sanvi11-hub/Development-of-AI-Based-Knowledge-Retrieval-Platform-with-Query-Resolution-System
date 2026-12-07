import React from "react";
import {
  AlertCircleIcon,
  CheckCircleIcon,
  CloseIcon,
  InfoIcon,
} from "./Icons";

export default function ToastContainer({ toasts = [], onDismiss }) {
  if (!toasts.length) return null;

  return (
    <div
      className="toast-stack"
      aria-live="polite"
      aria-label="Workspace notifications"
    >
      {toasts.map((toast) => {
        const variant = toast.variant || "info";
        const Icon =
          variant === "error"
            ? AlertCircleIcon
            : variant === "success"
              ? CheckCircleIcon
              : InfoIcon;

        return (
          <div
            key={toast.id}
            className={`toast-item is-${variant}`}
            role={variant === "error" ? "alert" : "status"}
          >
            <span className="toast-icon" aria-hidden="true">
              <Icon size={16} />
            </span>

            <div className="toast-body">
              {toast.title && <strong>{toast.title}</strong>}
              <span>{toast.message}</span>
            </div>

            <button
              type="button"
              className="toast-close"
              onClick={() => onDismiss(toast.id)}
              aria-label="Dismiss notification"
            >
              <CloseIcon size={14} />
            </button>
          </div>
        );
      })}
    </div>
  );
}
