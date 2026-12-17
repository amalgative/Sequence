import { useEffect, useRef } from "react";
import { isTopModalNow, useModalFocus } from "./modalFocus";

export interface ImageLightboxItem {
  title: string;
  src: string;
}

export interface ImageLightboxLabels {
  close?: string;
  previous?: string;
  next?: string;
}

/**
 * Shared full-size image lightbox modal using `.modal-backdrop` and `.modal`
 * stacking tokens (`theme/tokens.css`) — one viewer across Row Detail, Board,
 * and Calendar, with optional gallery navigation.
 */
export function ImageLightbox({
  title,
  src,
  items,
  index,
  onNavigate,
  labels,
  onClose,
}: {
  title: string;
  src: string;
  items?: readonly ImageLightboxItem[];
  index?: number;
  onNavigate?: (nextIndex: number) => void;
  labels?: ImageLightboxLabels;
  onClose: () => void;
}) {
  const frameRef = useRef<HTMLDivElement>(null);
  useModalFocus(frameRef);

  const count = items && items.length > 0 ? items.length : 0;
  const safeIndex =
    count > 0 && index !== undefined && index >= 0 && index < count ? index : 0;
  const activeItem = count > 0 ? items![safeIndex]! : { title, src };
  const canNavigate = count > 1 && typeof onNavigate === "function";

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!isTopModalNow(frameRef.current)) return;
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      } else if (e.key === "ArrowLeft" && canNavigate) {
        e.preventDefault();
        e.stopPropagation();
        onNavigate((safeIndex - 1 + count) % count);
      } else if (e.key === "ArrowRight" && canNavigate) {
        e.preventDefault();
        e.stopPropagation();
        onNavigate((safeIndex + 1) % count);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [canNavigate, count, onClose, onNavigate, safeIndex]);

  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div
        ref={frameRef}
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label={activeItem.title}
        onMouseDown={(e) => e.stopPropagation()}
        style={{ width: "auto", maxWidth: "90vw", maxHeight: "88vh" }}
      >
        <div className="modal-head">
          <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span>{activeItem.title}</span>
            {canNavigate && (
              <span
                data-testid="lightbox-counter"
                style={{ fontSize: 11, color: "var(--text-dim)", fontWeight: 400 }}
              >
                {safeIndex + 1} / {count}
              </span>
            )}
          </span>
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            {canNavigate && (
              <>
                <button
                  type="button"
                  className="tool"
                  data-testid="lightbox-prev"
                  aria-label={labels?.previous ?? "Previous"}
                  onClick={() => onNavigate((safeIndex - 1 + count) % count)}
                >
                  ‹
                </button>
                <button
                  type="button"
                  className="tool"
                  data-testid="lightbox-next"
                  aria-label={labels?.next ?? "Next"}
                  onClick={() => onNavigate((safeIndex + 1) % count)}
                >
                  ›
                </button>
              </>
            )}
            <button type="button" className="tool" onClick={onClose}>
              {labels?.close ?? "Close"}
            </button>
          </div>
        </div>
        <div className="modal-body" style={{ display: "flex", justifyContent: "center" }}>
          <img
            src={activeItem.src}
            alt={activeItem.title}
            style={{ maxWidth: "82vw", maxHeight: "74vh", objectFit: "contain" }}
          />
        </div>
      </div>
    </div>
  );
}
