"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { cropThumbnail, preparePhoto, type PreparedPhoto } from "@/lib/image";
import { newId, saveSession } from "@/lib/storage";
import {
  CATEGORIES,
  CATEGORY_LABELS,
  type Category,
  type ClosetPiece,
  type FoundPiece,
  type PhotoResult,
} from "@/lib/types";

type Phase = "start" | "loading" | "error" | "review" | "saved";

/** One checklist row: either a piece the AI found, or one added by hand. */
interface Row {
  key: string;
  original: FoundPiece | null; // null when added by hand
  name: string;
  category: Category;
  ticked: boolean;
}

function isEdited(row: Row): boolean {
  if (!row.original) return false;
  return row.name.trim() !== row.original.name.trim() || row.category !== row.original.category;
}

export default function HomePage() {
  const fileInput = useRef<HTMLInputElement>(null);
  const [phase, setPhase] = useState<Phase>("start");
  const [photo, setPhoto] = useState<PreparedPhoto | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [error, setError] = useState("");
  const [focusKey, setFocusKey] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedSummary, setSavedSummary] = useState<PhotoResult | null>(null);

  function pickPhoto() {
    fileInput.current?.click();
  }

  async function onFileChosen(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ""; // let the same photo be chosen again
    if (!file) return;
    setError("");
    setRows([]);
    setPhase("loading");
    try {
      const prepared = await preparePhoto(file);
      setPhoto(prepared);
      await analyse(prepared);
    } catch (err) {
      setPhoto(null);
      setError(err instanceof Error ? err.message : "This photo couldn't be opened.");
      setPhase("error");
    }
  }

  async function analyse(prepared: PreparedPhoto) {
    setPhase("loading");
    setError("");
    try {
      const res = await fetch("/api/extract", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ image: prepared.base64, width: prepared.width, height: prepared.height }),
      });
      let data: { pieces?: FoundPiece[]; error?: string } = {};
      try {
        data = await res.json();
      } catch {
        // The server (or Vercel) sent something that isn't JSON, e.g. a timeout page.
      }
      if (!res.ok || !Array.isArray(data.pieces)) {
        throw new Error(
          data.error ??
            (res.status === 504
              ? "The AI took too long with this photo. Please try again."
              : "Something went wrong reading this photo. Please try again."),
        );
      }
      setRows(
        data.pieces.map((p) => ({
          key: newId(),
          original: p,
          name: p.name,
          category: p.category,
          ticked: true,
        })),
      );
      setPhase("review");
    } catch (err) {
      const offline = err instanceof TypeError; // fetch network failure
      setError(
        offline
          ? "We couldn't reach the server. Check your connection and try again."
          : err instanceof Error
            ? err.message
            : "Something went wrong. Please try again.",
      );
      setPhase("error");
    }
  }

  function updateRow(key: string, patch: Partial<Row>) {
    setRows((prev) => prev.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  }

  function addMissedPiece() {
    const key = newId();
    setRows((prev) => [...prev, { key, original: null, name: "", category: "outfit", ticked: true }]);
    setFocusKey(key);
    // Focus the new name field once it renders.
    setTimeout(() => document.getElementById(`name-${key}`)?.focus(), 50);
  }

  function removeRow(key: string) {
    setRows((prev) => prev.filter((r) => r.key !== key));
  }

  function focusRow(key: string) {
    setFocusKey(key);
    document.getElementById(`row-${key}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  function startOver() {
    setPhase("start");
    setPhoto(null);
    setRows([]);
    setError("");
    setFocusKey(null);
    setSavedSummary(null);
  }

  const aiRows = rows.filter((r) => r.original);
  const handRows = rows.filter((r) => !r.original && r.name.trim());
  const blankHandRows = rows.some((r) => !r.original && r.ticked && !r.name.trim());
  const toSave = rows.filter((r) => r.ticked && r.name.trim());

  async function saveToCloset() {
    if (!photo) return;
    setSaving(true);
    try {
      const now = new Date().toISOString();
      const pieces: ClosetPiece[] = await Promise.all(
        toSave.map(async (r) => ({
          id: newId(),
          name: r.name.trim(),
          category: r.category,
          colors: r.original?.colors ?? [],
          work: r.original?.work ?? "",
          image: await cropThumbnail(photo.dataUrl, r.original?.box ?? null),
          addedByHand: !r.original,
          savedAt: now,
        })),
      );
      const result: PhotoResult = {
        id: newId(),
        savedAt: now,
        found: aiRows.length,
        keptUnedited: aiRows.filter((r) => r.ticked && !isEdited(r)).length,
        edited: aiRows.filter((r) => r.ticked && isEdited(r)).length,
        unticked: aiRows.filter((r) => !r.ticked).length,
        addedByHand: handRows.filter((r) => r.ticked).length,
      };
      saveSession(pieces, result);
      setSavedSummary(result);
      setPhase("saved");
      window.scrollTo({ top: 0 });
    } catch {
      setError("Your phone's storage for this app is full. Remove some closet pieces and try again.");
    } finally {
      setSaving(false);
    }
  }

  const hiddenInput = (
    <input
      ref={fileInput}
      className="file-input"
      type="file"
      accept="image/*"
      onChange={onFileChosen}
      aria-hidden
      tabIndex={-1}
    />
  );

  if (phase === "start") {
    return (
      <>
        {hiddenInput}
        <section className="hero">
          <div className="ornament" aria-hidden>
            ✦ ✦ ✦
          </div>
          <h1>Function Edit</h1>
          <p className="muted">
            Add a wedding photo and we&apos;ll pick out every saree, dupatta and jhumka in it.
          </p>
        </section>
        <div className="stack" style={{ marginTop: 24 }}>
          <button className="btn big" onClick={pickPhoto}>
            Add from a photo
          </button>
          <p className="muted small" style={{ textAlign: "center" }}>
            Take a photo or choose one from your library.
          </p>
        </div>
      </>
    );
  }

  if (phase === "saved" && savedSummary) {
    return (
      <>
        {hiddenInput}
        <h1>Saved</h1>
        <div className="notice good">
          <p style={{ marginBottom: 6 }}>
            <strong>
              {toSave.length} {toSave.length === 1 ? "piece" : "pieces"}
            </strong>{" "}
            added to your closet.
          </p>
          <p className="small muted" style={{ margin: 0 }}>
            For this photo: the AI found {savedSummary.found}; you kept {savedSummary.keptUnedited} as they were,
            edited {savedSummary.edited}, unticked {savedSummary.unticked} and added {savedSummary.addedByHand} by
            hand.
          </p>
        </div>
        <div className="stack">
          <button className="btn" onClick={() => { startOver(); pickPhoto(); }}>
            Add another photo
          </button>
          <Link className="btn secondary" href="/closet">
            See my closet
          </Link>
          <Link className="btn quiet" href="/results">
            See test results
          </Link>
        </div>
      </>
    );
  }

  return (
    <>
      {hiddenInput}
      <h2>{phase === "review" ? "Check the pieces" : "Your photo"}</h2>

      {photo && (
        <div className={`photo-wrap${phase === "loading" ? " loading" : ""}`}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={photo.dataUrl} alt="Your photo" />
          {phase === "review" &&
            rows.map((r, i) =>
              r.original ? (
                <PieceMarker
                  key={r.key}
                  row={r}
                  index={i + 1}
                  focused={focusKey === r.key}
                  onTap={() => focusRow(r.key)}
                />
              ) : null,
            )}
          {phase === "loading" && (
            <div className="status" role="status">
              <span className="spinner" aria-hidden />
              Finding the pieces… this can take up to a minute
            </div>
          )}
        </div>
      )}

      {phase === "loading" && !photo && (
        <p className="muted" role="status">
          <span className="spinner" aria-hidden />
          Getting your photo ready…
        </p>
      )}

      {phase === "error" && (
        <>
          <div className="notice" role="alert">
            <p style={{ fontWeight: 600, marginBottom: 4 }}>That didn&apos;t work</p>
            <p style={{ margin: 0 }}>{error}</p>
          </div>
          <div className="stack">
            {photo && (
              <button className="btn" onClick={() => analyse(photo)}>
                Try again
              </button>
            )}
            <button className={photo ? "btn secondary" : "btn"} onClick={pickPhoto}>
              Choose a different photo
            </button>
            <button className="btn quiet" onClick={startOver}>
              Back to start
            </button>
          </div>
        </>
      )}

      {phase === "review" && (
        <>
          {aiRows.length === 0 ? (
            <div className="notice">
              <p style={{ margin: 0 }}>
                The AI didn&apos;t spot any pieces in this photo. If it missed some, add them below so they count in
                the test.
              </p>
            </div>
          ) : (
            <p className="muted small">
              The AI found {aiRows.length} {aiRows.length === 1 ? "piece" : "pieces"}. Untick anything that&apos;s
              wrong, fix names and categories, and add anything it missed.
            </p>
          )}

          <ul className="checklist">
            {rows.map((r, i) => (
              <li
                key={r.key}
                id={`row-${r.key}`}
                className={`row${r.ticked ? "" : " off"}${focusKey === r.key ? " focus" : ""}`}
              >
                <label className="check">
                  <input
                    type="checkbox"
                    checked={r.ticked}
                    onChange={(e) => updateRow(r.key, { ticked: e.target.checked })}
                    aria-label={`Keep ${r.name || "this piece"}`}
                  />
                </label>
                <div className="row-body">
                  <div className="row-head">
                    {r.original ? <span className="num">{i + 1}</span> : <span className="badge pink">Added by you</span>}
                    {r.original && isEdited(r) && <span className="badge">Edited</span>}
                  </div>
                  <div className="fields">
                    <label className="field">
                      Name
                      <input
                        id={`name-${r.key}`}
                        type="text"
                        value={r.name}
                        placeholder="e.g. Green silk dupatta"
                        onChange={(e) => updateRow(r.key, { name: e.target.value })}
                        onFocus={() => setFocusKey(r.key)}
                      />
                    </label>
                    <label className="field">
                      Category
                      <select
                        value={r.category}
                        onChange={(e) => updateRow(r.key, { category: e.target.value as Category })}
                        onFocus={() => setFocusKey(r.key)}
                      >
                        {CATEGORIES.map((c) => (
                          <option key={c} value={c}>
                            {CATEGORY_LABELS[c]}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  {r.original && (
                    <div className="details">
                      {r.original.colors.length > 0 && <>Colors: {r.original.colors.join(", ")} · </>}
                      Work: {r.original.work}
                    </div>
                  )}
                  {!r.original && (
                    <button className="remove" onClick={() => removeRow(r.key)}>
                      Remove
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>

          <div className="stack">
            <button className="btn secondary" onClick={addMissedPiece}>
              + Add a missed piece
            </button>
            {error && (
              <div className="notice" role="alert">
                {error}
              </div>
            )}
            {blankHandRows && <p className="small muted">Pieces you add need a name to be saved.</p>}
            <button className="btn" onClick={saveToCloset} disabled={saving}>
              {saving
                ? "Saving…"
                : toSave.length === 0
                  ? "Save result (no pieces)"
                  : `Save ${toSave.length} to closet`}
            </button>
            <button className="btn quiet" onClick={startOver} disabled={saving}>
              Discard this photo
            </button>
          </div>
        </>
      )}
    </>
  );
}

function PieceMarker({
  row,
  index,
  focused,
  onTap,
}: {
  row: Row;
  index: number;
  focused: boolean;
  onTap: () => void;
}) {
  const box = row.original!.box;
  const style = {
    left: `${box.x1 * 100}%`,
    top: `${box.y1 * 100}%`,
    width: `${(box.x2 - box.x1) * 100}%`,
    height: `${(box.y2 - box.y1) * 100}%`,
  };
  const off = row.ticked ? "" : " off";
  return (
    <>
      <div className={`box${off}${focused ? " focus" : ""}`} style={style} aria-hidden />
      <button
        className={`tag${off}`}
        style={{ left: `${Math.min(box.x1, 0.9) * 100}%`, top: `${Math.min(box.y1, 0.94) * 100}%` }}
        onClick={onTap}
        aria-label={`Piece ${index}: ${row.name}`}
      >
        <span className="num">{index}</span>
        <span>{row.name || "Unnamed"}</span>
      </button>
    </>
  );
}
