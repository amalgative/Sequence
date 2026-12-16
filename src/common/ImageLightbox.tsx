import { useEffect, useRef } from "react";
import { isTopModalNow, useModalFocus } from "./modalFocus";

/**
 * Shared full-size image lightbox modal using `.modal-backdrop` and `.modal`
 * stacking tokens (`theme/tokens.css`) — one viewer across Row Detail, Board,
 * and Calendar.
 */
export function ImageLightbox({
  title,
  src,
  onClose,
}: {
  title: string;
  src: string;
  onClose: () => void;
}) {
  const frameRef = useRef<HTMLDivElement>(null);
  useModalFocus(frameRef);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && isTopModalNow(frameRef.current)) {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div
        ref={frameRef}
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onMouseDown={(e) => e.stopPropagation()}
        style={{ width: "auto", maxWidth: "90vw", maxHeight: "88vh" }}
      >
        <div className="modal-head">
          <span>{title}</span>
          <button type="button" className="tool" onClick={onClose}>
            Close
          </button>
        </div>
        <div className="modal-body" style={{ display: "flex", justifyContent: "center" }}>
          <img
            src={src}
            alt={title}
            style={{ maxWidth: "82vw", maxHeight: "74vh", objectFit: "contain" }}
          />
        </div>
      </div>
    </div>
  );
}
