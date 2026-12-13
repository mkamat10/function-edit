"use client";

import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { layoutDots } from "@/lib/dots";
import { cropThumbnail, preparePhoto, type PreparedPhoto } from "@/lib/image";
import { getCloset, newId, saveSession } from "@/lib/storage";
import {
  CATEGORIES,
  CATEGORY_LABELS,
  JEWELRY_SUBCATEGORIES,
  SUBCATEGORY_LABELS,
  type Category,
  type ClosetPiece,
  type ClosetSummary,
  type FoundPiece,
  type JewelrySubcategory,
  type PhotoResult,
} from "@/lib/types";

type Phase = "start" | "loading" | "error" | "review" | "saved";
type Decision = "pending" | "same" | "different";

const MAX_CLOSET_SENT = 300;
const DOT_SIZE = 36;

/** One checklist row: either a piece the AI found, or one added by hand. */
interface Row {
  key: string;
  original: FoundPiece | null; // null when added by hand
  name: string;
  category: Category;
  subcategory: JewelrySubcategory | null;
  ticked: boolean;
  /** Closet piece the AI says this is. */
  match: ClosetPiece | null;
  /** The user's answer to the AI's match; null when there is no match. */
  decision: Decision | null;
  /** Closet piece the user linked by hand ("This is already in my closet"). */
  handLinkId: string | null;
  pickerOpen: boolean;
}

interface SavedSummary {
  result: PhotoResult;
  newPieces: number;
  wornAgain: number;
}

function isEdited(row: Row): boolean {
  const o = row.original;
  if (!o) return false;
  return (
    row.name.trim() !== o.name.trim() ||
    row.category !== o.category ||
    (row.category === "jewelry" && row.subcategory !== o.subcategory)
  );
}

/** The closet piece this row will be recorded against, if any. */
function linkedId(row: Row): string | null {
  if (row.decision === "same" && row.match) return row.match.id;
  return row.handLinkId;
}

function toSummary(p: ClosetPiece): ClosetSummary {
  return {
    id: p.id,
    name: p.name,
    category: p.category,
    subcategory: p.category === "jewelry" ? (p.subcategory ?? "other") : null,
    colors: p.colors ?? [],
    work: p.work ?? "",
  };
}

export default function HomePage() {
  const fileInput = useRef<HTMLInputElement>(null);
  const photoRef = useRef<HTMLDivElement>(null);
  const [phase, setPhase] = useState<Phase>("start");
  const [photo, setPhoto] = useState<PreparedPhoto | null>(null);
  const [closet, setCloset] = useState<ClosetPiece[]>([]);
  const [rows, setRows] = useState<Row[]>([]);
  const [error, setError] = useState("");
  const [focusKey, setFocusKey] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<SavedSummary | null>(null);

  useEffect(() => {
    setCloset(getCloset());
  }, []);

  function pickPhoto() {
    fileInput.current?.click();
  }

  async function onFileChosen(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ""; // let the same photo be chosen again
    if (!file) return;
    setError("");
    setRows([]);
    setFocusKey(null);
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
    const currentCloset = getCloset();
    setCloset(currentCloset);
    try {
      const res = await fetch("/api/extract", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          image: prepared.base64,
          width: prepared.width,
          height: prepared.height,
          closet: currentCloset.slice(0, MAX_CLOSET_SENT).map(toSummary),
        }),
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
      const byId = new Map(currentCloset.map((p) => [p.id, p]));
      setRows(
        data.pieces.map((p) => {
          const match = p.matchId ? (byId.get(p.matchId) ?? null) : null;
          return {
            key: newId(),
            original: p,
            name: p.name,
            category: p.category,
            subcategory: p.subcategory,
            ticked: true,
            match,
            decision: match ? "pending" : null,
            handLinkId: null,
            pickerOpen: false,
          };
        }),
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

  function changeCategory(row: Row, category: Category) {
    updateRow(row.key, {
      category,
      // Back to jewelry restores the AI's subcategory, so it doesn't count as an edit.
      subcategory: category === "jewelry" ? (row.original?.subcategory ?? row.subcategory ?? "other") : null,
    });
  }

  function addMissedPiece() {
    const key = newId();
    setRows((prev) => [
      ...prev,
      {
        key,
        original: null,
        name: "",
        category: "outfit",
        subcategory: null,
        ticked: true,
        match: null,
        decision: null,
        handLinkId: null,
        pickerOpen: false,
      },
    ]);
    setFocusKey(key);
    // Focus the new name field once it renders.
    setTimeout(() => document.getElementById(`name-${key}`)?.focus(), 50);
  }

  function removeRow(key: string) {
    setRows((prev) => prev.filter((r) => r.key !== key));
  }

  /** Tapping a dot: highlight its checklist row. */
  function focusRowFromDot(key: string) {
    setFocusKey(key);
    document.getElementById(`row-${key}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  /** Tapping a row: outline its piece on the photo, scrolling the photo into view if needed. */
  function showOnPhoto(key: string) {
    setFocusKey(key);
    const el = photoRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.bottom < 120 || rect.top > window.innerHeight - 120) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }

  function onRowTap(e: React.MouseEvent, row: Row) {
    const target = e.target as HTMLElement;
    if (target.closest("input, select, button, label, a")) {
      setFocusKey(row.key);
      return;
    }
    if (row.original) showOnPhoto(row.key);
    else setFocusKey(row.key);
  }

  function startOver() {
    setPhase("start");
    setPhoto(null);
    setRows([]);
    setError("");
    setFocusKey(null);
    setSaved(null);
  }

  const aiRows = rows.filter((r) => r.original);
  const handRows = rows.filter((r) => !r.original);
  const closetById = new Map(closet.map((p) => [p.id, p]));
  const pendingMatches = rows.filter((r) => r.ticked && r.decision === "pending").length;
  const blankHandRows = rows.some((r) => !r.original && r.ticked && !linkedId(r) && !r.name.trim());
  const newRows = rows.filter((r) => r.ticked && !linkedId(r) && r.name.trim());
  const wornAgainIds = [...new Set(rows.filter((r) => r.ticked && linkedId(r)).map((r) => linkedId(r)!))];

  async function saveToCloset() {
    if (!photo || pendingMatches > 0) return;
    setSaving(true);
    try {
      const now = new Date().toISOString();
      const pieces: ClosetPiece[] = await Promise.all(
        newRows.map(async (r) => ({
          id: newId(),
          name: r.name.trim(),
          category: r.category,
          subcategory: r.category === "jewelry" ? (r.subcategory ?? "other") : null,
          colors: r.original?.colors ?? [],
          work: r.original?.work ?? "",
          image: await cropThumbnail(photo.dataUrl, r.original?.box ?? null),
          addedByHand: !r.original,
          savedAt: now,
          wornOn: [now],
        })),
      );
      const keptAi = aiRows.filter((r) => r.ticked);
      const result: PhotoResult = {
        id: newId(),
        savedAt: now,
        found: aiRows.length,
        // A piece recorded against a closet piece keeps no edits of its own.
        keptUnedited: keptAi.filter((r) => linkedId(r) || !isEdited(r)).length,
        edited: keptAi.filter((r) => !linkedId(r) && isEdited(r)).length,
        unticked: aiRows.filter((r) => !r.ticked).length,
        addedByHand: handRows.filter((r) => r.ticked && (r.name.trim() || linkedId(r))).length,
        matchesSuggested: aiRows.filter((r) => r.match).length,
        matchesConfirmed: keptAi.filter((r) => r.decision === "same").length,
        duplicatesMissed: keptAi.filter((r) => r.decision !== "same" && r.handLinkId).length,
      };
      saveSession(pieces, wornAgainIds, now, result);
      setCloset(getCloset());
      setSaved({ result, newPieces: pieces.length, wornAgain: wornAgainIds.length });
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

  if (phase === "saved" && saved) {
    const r = saved.result;
    return (
      <>
        {hiddenInput}
        <h1>Saved</h1>
        <div className="notice good">
          <p style={{ marginBottom: 6 }}>
            <strong>
              {saved.newPieces} new {saved.newPieces === 1 ? "piece" : "pieces"}
            </strong>{" "}
            added to your closet
            {saved.wornAgain > 0 && (
              <>
                , and <strong>{saved.wornAgain}</strong> marked as worn again
              </>
            )}
            .
          </p>
          <p className="small muted" style={{ margin: 0 }}>
            For this photo: the AI found {r.found}; you kept {r.keptUnedited} as they were, edited {r.edited},
            unticked {r.unticked} and added {r.addedByHand} by hand. It suggested {r.matchesSuggested ?? 0} closet{" "}
            {r.matchesSuggested === 1 ? "match" : "matches"}, you confirmed {r.matchesConfirmed ?? 0}, and you linked{" "}
            {r.duplicatesMissed ?? 0} it missed.
          </p>
        </div>
        <div className="stack">
          <button
            className="btn"
            onClick={() => {
              startOver();
              pickPhoto();
            }}
          >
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
        <PhotoWithDots
          ref={photoRef}
          photo={photo}
          rows={phase === "review" ? rows : []}
          focusKey={focusKey}
          loading={phase === "loading"}
          onDotTap={focusRowFromDot}
        />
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
              The AI found {aiRows.length} {aiRows.length === 1 ? "piece" : "pieces"}. Tap a dot to find its row, or
              tap a row to see its piece outlined. Untick anything that&apos;s wrong, fix names and categories, and
              add anything it missed.
            </p>
          )}

          <ul className="checklist">
            {rows.map((r, i) => (
              <ChecklistRow
                key={r.key}
                row={r}
                number={r.original ? i + 1 : null}
                focused={focusKey === r.key}
                closet={closet}
                linkedPiece={linkedId(r) ? (closetById.get(linkedId(r)!) ?? null) : null}
                onTap={(e) => onRowTap(e, r)}
                onShowOnPhoto={() => showOnPhoto(r.key)}
                onChange={(patch) => updateRow(r.key, patch)}
                onCategory={(c) => changeCategory(r, c)}
                onRemove={() => removeRow(r.key)}
              />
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
            {pendingMatches > 0 && (
              <p className="small" style={{ margin: 0, color: "var(--rani)", fontWeight: 600 }}>
                Choose &ldquo;Same piece&rdquo; or &ldquo;It&apos;s different&rdquo; for {pendingMatches} suggested{" "}
                {pendingMatches === 1 ? "match" : "matches"} before saving.
              </p>
            )}
            {blankHandRows && <p className="small muted">Pieces you add need a name to be saved.</p>}
            {(newRows.length > 0 || wornAgainIds.length > 0) && (
              <p className="small muted" style={{ margin: 0, textAlign: "center" }}>
                {newRows.length} new {newRows.length === 1 ? "piece" : "pieces"}
                {wornAgainIds.length > 0 && <> · {wornAgainIds.length} worn again</>}
              </p>
            )}
            <button className="btn" onClick={saveToCloset} disabled={saving || pendingMatches > 0}>
              {saving
                ? "Saving…"
                : newRows.length === 0 && wornAgainIds.length === 0
                  ? "Save result (no pieces)"
                  : "Save to closet"}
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

/* ---------- Photo with numbered dots ---------- */

function PhotoWithDots({
  ref,
  photo,
  rows,
  focusKey,
  loading,
  onDotTap,
}: {
  ref: React.Ref<HTMLDivElement>;
  photo: PreparedPhoto;
  rows: Row[];
  focusKey: string | null;
  loading: boolean;
  onDotTap: (key: string) => void;
}) {
  const imgRef = useRef<HTMLImageElement>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);

  // Track the photo's on-screen size so dots can be spaced in real pixels.
  useLayoutEffect(() => {
    const img = imgRef.current;
    if (!img) return;
    const measure = () => {
      if (img.clientWidth > 0) setSize({ w: img.clientWidth, h: img.clientHeight });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(img);
    return () => observer.disconnect();
  }, [photo.dataUrl]);

  // Dots are numbered by row position, so they match the checklist.
  const dotted = rows.map((r, i) => ({ row: r, number: i + 1 })).filter((d) => d.row.original);
  const positions = size ? layoutDots(dotted.map((d) => d.row.original!.box), size.w, size.h, DOT_SIZE) : [];
  const focused = dotted.find((d) => d.row.key === focusKey)?.row.original?.box;

  return (
    <div ref={ref} className={`photo-wrap${loading ? " loading" : ""}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img ref={imgRef} src={photo.dataUrl} alt="Your photo" onLoad={() => imgRef.current && setSize({ w: imgRef.current.clientWidth, h: imgRef.current.clientHeight })} />
      {focused && (
        <div
          className="box"
          aria-hidden
          style={{
            left: `${focused.x1 * 100}%`,
            top: `${focused.y1 * 100}%`,
            width: `${(focused.x2 - focused.x1) * 100}%`,
            height: `${(focused.y2 - focused.y1) * 100}%`,
          }}
        />
      )}
      {size &&
        dotted.map((d, i) => (
          <button
            key={d.row.key}
            className={`dot${d.row.ticked ? "" : " off"}${focusKey === d.row.key ? " focus" : ""}`}
            style={{ left: positions[i].x, top: positions[i].y, width: DOT_SIZE, height: DOT_SIZE }}
            onClick={() => onDotTap(d.row.key)}
            aria-label={`Piece ${d.number}: ${d.row.name}`}
          >
            {d.number}
          </button>
        ))}
      {loading && (
        <div className="status" role="status">
          <span className="spinner" aria-hidden />
          Finding the pieces… this can take up to a minute
        </div>
      )}
    </div>
  );
}

/* ---------- One checklist row ---------- */

function ChecklistRow({
  row: r,
  number,
  focused,
  closet,
  linkedPiece,
  onTap,
  onShowOnPhoto,
  onChange,
  onCategory,
  onRemove,
}: {
  row: Row;
  number: number | null;
  focused: boolean;
  closet: ClosetPiece[];
  linkedPiece: ClosetPiece | null;
  onTap: (e: React.MouseEvent) => void;
  onShowOnPhoto: () => void;
  onChange: (patch: Partial<Row>) => void;
  onCategory: (c: Category) => void;
  onRemove: () => void;
}) {
  const label = r.name || linkedPiece?.name || "this piece";
  const showFields = r.decision !== "pending" && !linkedPiece;
  const canLinkByHand = closet.length > 0 && r.decision !== "pending" && r.decision !== "same";

  return (
    <li
      id={`row-${r.key}`}
      className={`row${r.ticked ? "" : " off"}${focused ? " focus" : ""}`}
      onClick={onTap}
    >
      <label className="check">
        <input
          type="checkbox"
          checked={r.ticked}
          onChange={(e) => onChange({ ticked: e.target.checked })}
          aria-label={`Keep ${label}`}
        />
      </label>
      <div className="row-body">
        <div className="row-head">
          {number !== null ? (
            <button className="num" onClick={onShowOnPhoto} aria-label={`Show piece ${number} on the photo`}>
              {number}
            </button>
          ) : (
            <span className="badge pink">Added by you</span>
          )}
          {showFields && isEdited(r) && <span className="badge">Edited</span>}
          {linkedPiece && <span className="badge">Worn again</span>}
        </div>

        {/* The AI thinks this is already in the closet: ask. */}
        {r.match && r.decision === "pending" && (
          <div className="match">
            <PieceThumb piece={r.match} />
            <div className="match-text">
              <strong>Already in your closet: {r.match.name}</strong>
              {r.original?.matchReason && <span className="small muted">{r.original.matchReason}</span>}
              <span className="small muted">AI saw: {r.original?.name}</span>
            </div>
            <div className="match-actions">
              <button className="btn small-btn" onClick={() => onChange({ decision: "same" })}>
                Same piece
              </button>
              <button className="btn secondary small-btn" onClick={() => onChange({ decision: "different" })}>
                It&apos;s different
              </button>
            </div>
          </div>
        )}

        {/* Recorded against a closet piece (confirmed match or linked by hand). */}
        {linkedPiece && (
          <div className="match">
            <PieceThumb piece={linkedPiece} />
            <div className="match-text">
              <strong>{linkedPiece.name}</strong>
              <span className="small muted">Already in your closet. We&apos;ll record that you wore it again.</span>
            </div>
            <button
              className="remove"
              onClick={() => onChange(r.decision === "same" ? { decision: "pending" } : { handLinkId: null })}
            >
              Undo
            </button>
          </div>
        )}

        {showFields && (
          <>
            {r.match && r.decision === "different" && (
              <p className="small muted" style={{ margin: 0 }}>
                Not the same as {r.match.name}.{" "}
                <button className="link-btn" onClick={() => onChange({ decision: "pending" })}>
                  Change
                </button>
              </p>
            )}
            <div className="fields">
              <label className="field">
                Name
                <input
                  id={`name-${r.key}`}
                  type="text"
                  value={r.name}
                  placeholder="e.g. Green silk dupatta"
                  onChange={(e) => onChange({ name: e.target.value })}
                />
              </label>
              <label className="field">
                Category
                <select value={r.category} onChange={(e) => onCategory(e.target.value as Category)}>
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {CATEGORY_LABELS[c]}
                    </option>
                  ))}
                </select>
              </label>
              {r.category === "jewelry" && (
                <label className="field">
                  Type of jewelry
                  <select
                    value={r.subcategory ?? "other"}
                    onChange={(e) => onChange({ subcategory: e.target.value as JewelrySubcategory })}
                  >
                    {JEWELRY_SUBCATEGORIES.map((s) => (
                      <option key={s} value={s}>
                        {SUBCATEGORY_LABELS[s]}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
            {r.original && (
              <div className="details">
                {r.original.colors.length > 0 && <>Colors: {r.original.colors.join(", ")} · </>}
                Work: {r.original.work}
              </div>
            )}
          </>
        )}

        {canLinkByHand && !linkedPiece && !r.pickerOpen && (
          <button className="link-btn" onClick={() => onChange({ pickerOpen: true })}>
            This is already in my closet
          </button>
        )}
        {canLinkByHand && !linkedPiece && r.pickerOpen && (
          <ClosetPicker
            closet={closet}
            preferCategory={r.category}
            onPick={(id) => onChange({ handLinkId: id, pickerOpen: false })}
            onCancel={() => onChange({ pickerOpen: false })}
          />
        )}

        {!r.original && (
          <button className="remove" onClick={onRemove}>
            Remove
          </button>
        )}
      </div>
    </li>
  );
}

function PieceThumb({ piece }: { piece: ClosetPiece }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img className="thumb" src={piece.image} alt="" />;
}

function ClosetPicker({
  closet,
  preferCategory,
  onPick,
  onCancel,
}: {
  closet: ClosetPiece[];
  preferCategory: Category;
  onPick: (id: string) => void;
  onCancel: () => void;
}) {
  // Same category first, then everything else.
  const sorted = [
    ...closet.filter((p) => p.category === preferCategory),
    ...closet.filter((p) => p.category !== preferCategory),
  ];
  return (
    <div className="picker">
      <p className="small" style={{ margin: 0, fontWeight: 600 }}>
        Which piece is it?
      </p>
      <ul>
        {sorted.map((p) => (
          <li key={p.id}>
            <button onClick={() => onPick(p.id)}>
              <PieceThumb piece={p} />
              <span>
                {p.name}
                <span className="small muted"> · {CATEGORY_LABELS[p.category] ?? p.category}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      <button className="link-btn" onClick={onCancel}>
        Cancel
      </button>
    </div>
  );
}
