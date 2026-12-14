"use client";

import { useState } from "react";
import { addDesigner, cleanHandle, findDesigner, searchDesigners, type Designer } from "@/lib/designers";
import type { DesignerReading } from "@/lib/types";

/** A question about what the AI read, waiting for the guest's answer. */
export type DesignerQuestion =
  /** The AI guessed (low confidence): ask before using it. */
  | "confirm-guess"
  /** The AI read a name or handle that isn't in the designers table. */
  | "unknown-designer"
  | null;

export interface DesignerValue {
  designerId: string | null;
  /** What's typed in the box. */
  text: string;
  question: DesignerQuestion;
}

/**
 * Turns what the AI read into a starting value. It never fills in a guess:
 * a high-confidence reading that matches the designers table is filled in;
 * anything else starts blank, with a question when there's something to ask.
 */
export function initialDesignerValue(reading: DesignerReading | undefined, designers: Designer[]): DesignerValue {
  const blank: DesignerValue = { designerId: null, text: "", question: null };
  if (!reading || reading.confidence === "none") return blank;
  if (reading.confidence === "low") return { ...blank, question: "confirm-guess" };
  const match = findDesigner(designers, reading.handle, reading.name);
  if (match) return { designerId: match.id, text: match.name, question: null };
  return { ...blank, question: "unknown-designer" };
}

function readingLabel(r: DesignerReading): string {
  if (r.name && r.handle) return `${r.name} (@${r.handle})`;
  return r.name || `@${r.handle}`;
}

export default function DesignerField({
  id,
  value,
  reading,
  designers,
  onChange,
  onDesignerAdded,
}: {
  id: string;
  value: DesignerValue;
  reading?: DesignerReading;
  designers: Designer[];
  onChange: (value: DesignerValue) => void;
  /** Called after a new designer is saved to the table. */
  onDesignerAdded: () => void;
}) {
  const [adding, setAdding] = useState<{ name: string; instagram: string; website: string } | null>(null);
  const selected = value.designerId ? designers.find((d) => d.id === value.designerId) : undefined;
  const typing = value.text.trim() !== "" && !selected;
  const suggestions = typing ? searchDesigners(designers, value.text) : [];
  const exact = typing ? findDesigner(designers, value.text) : null;

  function choose(d: Designer) {
    onChange({ designerId: d.id, text: d.name, question: null });
    setAdding(null);
  }

  function openAddForm(name: string, handle = "") {
    setAdding({ name, instagram: handle, website: "" });
  }

  function saveNewDesigner() {
    if (!adding || !adding.name.trim()) return;
    // Remember the AI's spelling too, so the same reading matches next time.
    const aliases =
      reading && reading.confidence !== "none" && reading.name && reading.name.trim() !== adding.name.trim()
        ? [reading.name]
        : [];
    const d = addDesigner({ name: adding.name, instagram: adding.instagram, website: adding.website, aliases });
    onDesignerAdded();
    choose(d);
  }

  /** "Yes" to the AI's guess: use the matching designer, or offer to add it. */
  function acceptGuess() {
    if (!reading) return;
    const match = findDesigner(designers, reading.handle, reading.name);
    if (match) choose(match);
    else {
      onChange({ ...value, question: null });
      openAddForm(reading.name || reading.handle, reading.handle);
    }
  }

  return (
    <div className="designer-field">
      <label className="field" htmlFor={id}>
        Designer
      </label>
      <div className="designer-input">
        <input
          id={id}
          type="text"
          value={value.text}
          placeholder="Start typing, e.g. Sabyasachi"
          autoComplete="off"
          onChange={(e) => onChange({ ...value, text: e.target.value, designerId: null })}
        />
        {value.text && (
          <button
            className="clear-btn"
            aria-label="Clear designer"
            onClick={() => onChange({ ...value, text: "", designerId: null })}
          >
            ×
          </button>
        )}
      </div>

      {selected && value.question === null && reading?.confidence === "high" && findDesigner([selected], reading.handle, reading.name) && (
        <span className="small muted">Read from the image{reading.evidence ? `: ${reading.evidence}` : ""}</span>
      )}

      {typing && !adding && (
        <ul className="suggestions" role="listbox" aria-label="Designers">
          {suggestions.map((d) => (
            <li key={d.id}>
              <button onClick={() => choose(d)}>
                {d.name}
                {d.instagram && <span className="small muted"> @{d.instagram}</span>}
              </button>
            </li>
          ))}
          {!exact && (
            <li>
              <button className="add-option" onClick={() => openAddForm(value.text.trim(), value.text.trim().startsWith("@") ? value.text.trim() : "")}>
                + Add &ldquo;{value.text.trim()}&rdquo; as a new designer
              </button>
            </li>
          )}
        </ul>
      )}

      {reading && value.question === "confirm-guess" && (
        <div className="ask">
          <p className="small" style={{ margin: 0 }}>
            The AI <strong>guessed</strong> this might be <strong>{readingLabel(reading)}</strong>
            {reading.evidence ? ` (${reading.evidence})` : ""}, but couldn&apos;t see it for sure. Is it?
          </p>
          <div className="ask-actions">
            <button className="btn small-btn" onClick={acceptGuess}>
              Yes, it is
            </button>
            <button className="btn secondary small-btn" onClick={() => onChange({ ...value, question: null })}>
              No / not sure
            </button>
          </div>
        </div>
      )}

      {reading && value.question === "unknown-designer" && (
        <div className="ask">
          <p className="small" style={{ margin: 0 }}>
            Read <strong>{readingLabel(reading)}</strong> from the image
            {reading.evidence ? ` (${reading.evidence})` : ""}. It isn&apos;t in your designers yet.
          </p>
          <div className="ask-actions">
            <button
              className="btn small-btn"
              onClick={() => {
                onChange({ ...value, question: null });
                openAddForm(reading.name || reading.handle, reading.handle);
              }}
            >
              Add as new designer
            </button>
            <button className="btn secondary small-btn" onClick={() => onChange({ ...value, question: null })}>
              That&apos;s wrong
            </button>
          </div>
        </div>
      )}

      {adding && (
        <div className="add-designer">
          <p className="small" style={{ margin: 0, fontWeight: 600 }}>
            New designer
          </p>
          <label className="field">
            Name
            <input type="text" value={adding.name} onChange={(e) => setAdding({ ...adding, name: e.target.value })} />
          </label>
          <label className="field">
            Instagram handle
            <input
              type="text"
              value={adding.instagram}
              placeholder="e.g. monishajaising"
              autoCapitalize="off"
              onChange={(e) => setAdding({ ...adding, instagram: cleanHandle(e.target.value) })}
            />
          </label>
          <label className="field">
            Website
            <input
              type="url"
              value={adding.website}
              placeholder="optional"
              autoCapitalize="off"
              onChange={(e) => setAdding({ ...adding, website: e.target.value })}
            />
          </label>
          <div className="ask-actions">
            <button className="btn small-btn" onClick={saveNewDesigner} disabled={!adding.name.trim()}>
              Save designer
            </button>
            <button className="btn quiet small-btn" onClick={() => setAdding(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
