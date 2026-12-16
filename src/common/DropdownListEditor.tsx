import { useState } from "react";

export interface DropdownListEditorProps {
  values: string[];
  onChange: (next: string[]) => void;
  draft: string;
  onDraftChange: (next: string) => void;
  inherited?: readonly string[];
  ariaPrefix?: string;
  normalize?: (values: readonly string[]) => string[];
}

function splitLines(raw: string): string[] {
  return raw.split("\n").map((v) => v.trim()).filter((v) => v !== "");
}

/**
 * Shared ordered option editor for dropdown columns: add single or pasted options,
 * reorder or remove items, or toggle bulk text mode.
 */
export function DropdownListEditor({
  values,
  onChange,
  draft,
  onDraftChange,
  inherited,
  ariaPrefix = "Dropdown",
  normalize = (items) => [...items],
}: DropdownListEditorProps) {
  const [bulkMode, setBulkMode] = useState(false);

  const commitDraft = (raw = draft) => {
    const parsed = splitLines(raw);
    if (parsed.length === 0) return;
    onChange(normalize([...values, ...parsed]));
    onDraftChange("");
  };

  const moveItem = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= values.length) return;
    const next = [...values];
    const [picked] = next.splice(index, 1);
    next.splice(target, 0, picked!);
    onChange(next);
  };

  const removeItem = (index: number) => {
    onChange(values.filter((_, i) => i !== index));
  };

  return (
    <div style={{ flex: "1 1 auto", minWidth: 0, display: "flex", flexDirection: "column", gap: 6 }}>
      {bulkMode ? (
        <textarea
          aria-label={`${ariaPrefix} bulk values`}
          value={values.join("\n")}
          rows={5}
          placeholder={inherited?.length ? inherited.join("\n") : "Planning\nIn progress\nComplete"}
          onChange={(e) => onChange(normalize(splitLines(e.target.value)))}
          onBlur={() => {
            if (draft.trim()) commitDraft();
          }}
          style={{
            background: "var(--bg-input, transparent)",
            border: "1px solid var(--border)",
            borderRadius: 3,
            color: "var(--text)",
            font: "inherit",
            fontSize: 11,
            minWidth: 0,
            padding: "4px 6px",
            resize: "vertical",
          }}
        />
      ) : (
        <>
          <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
            <input
              type="text"
              aria-label={`${ariaPrefix} add option`}
              value={draft}
              placeholder="Add option…"
              onChange={(e) => onDraftChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && draft.trim() !== "") {
                  e.preventDefault();
                  e.stopPropagation();
                  commitDraft();
                }
              }}
              onPaste={(e) => {
                const pasted = e.clipboardData.getData("text");
                if (pasted.includes("\n")) {
                  e.preventDefault();
                  commitDraft(pasted);
                }
              }}
              style={{
                background: "var(--bg-input, transparent)",
                border: "1px solid var(--border)",
                borderRadius: 3,
                color: "var(--text)",
                flex: "1 1 auto",
                font: "inherit",
                fontSize: 11,
                minWidth: 0,
                padding: "3px 6px",
              }}
            />
            <button
              type="button"
              className="tool"
              aria-label={`${ariaPrefix} add button`}
              onClick={() => commitDraft()}
              disabled={draft.trim() === ""}
              style={{ flex: "0 0 auto" }}
            >
              Add
            </button>
          </div>

          <div
            data-dropdown-list-items
            style={{
              maxHeight: 160,
              overflowY: "auto",
              border: "1px solid var(--border)",
              borderRadius: 3,
              background: "var(--bg-panel)",
              padding: values.length === 0 ? "6px 8px" : "2px 0",
            }}
          >
            {values.length === 0 ? (
              <span style={{ color: "var(--text-dim)", fontSize: 10 }}>
                {inherited && inherited.length > 0
                  ? `Built-in choices: ${inherited.join(", ")}`
                  : "No options yet — type one above and click Add."}
              </span>
            ) : (
              values.map((item, i) => (
                <div
                  key={`${item}-${i}`}
                  data-dropdown-item={item}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 4,
                    padding: "2px 6px",
                    fontSize: 11,
                    borderBottom: i === values.length - 1 ? "none" : "1px solid var(--border)",
                  }}
                >
                  <span style={{ flex: "1 1 auto", minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {item}
                  </span>
                  <button
                    type="button"
                    className="tool"
                    aria-label={`Move ${item} up`}
                    disabled={i === 0}
                    onClick={() => moveItem(i, -1)}
                    style={{ padding: "0 4px", fontSize: 10 }}
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    className="tool"
                    aria-label={`Move ${item} down`}
                    disabled={i === values.length - 1}
                    onClick={() => moveItem(i, 1)}
                    style={{ padding: "0 4px", fontSize: 10 }}
                  >
                    ↓
                  </button>
                  <button
                    type="button"
                    className="tool"
                    aria-label={`Remove ${item}`}
                    onClick={() => removeItem(i)}
                    style={{ padding: "0 4px", fontSize: 10 }}
                  >
                    ×
                  </button>
                </div>
              ))
            )}
          </div>
        </>
      )}

      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: 10, color: "var(--text-dim)" }}>
        <span>{values.length} {values.length === 1 ? "option" : "options"}</span>
        <button
          type="button"
          className="tool"
          onClick={() => {
            if (!bulkMode && draft.trim() !== "") commitDraft();
            setBulkMode((b) => !b);
          }}
          style={{ fontSize: 10, padding: "1px 6px" }}
        >
          {bulkMode ? "List view" : "Bulk edit"}
        </button>
      </div>
    </div>
  );
}
