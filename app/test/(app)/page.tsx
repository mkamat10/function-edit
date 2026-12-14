"use client";

import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { layoutDots } from "@/lib/dots";
import {
  annotatePeople,
  cropBoxToPhoto,
  cropPerson,
  cropThumbnail,
  loadOriginal,
  preparePhoto,
  withMargin,
  type PreparedPhoto,
} from "@/lib/image";
import DesignerField, { initialDesignerValue, type DesignerValue } from "@/components/DesignerField";
import { addAlias, addDesigner, findDesigner, getDesigners, learnHandle, type Designer } from "@/lib/designers";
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
  type Person,
  type PhotoResult,
  type PieceList,
} from "@/lib/types";

type Phase = "start" | "loading" | "error" | "pick" | "review" | "saved";
type Decision = "pending" | "same" | "different";
/** What to look for pieces in: the whole photo, or chosen people (indexes into `people`). */
type Target = { kind: "whole" } | { kind: "people"; indices: number[] };

const MAX_CLOSET_SENT = 300;
const DOT_SIZE = 36;
const PARALLEL_PEOPLE = 3; // people analyzed at once, to stay clear of rate limits

/** One checklist row: either a piece the AI found, or one added by hand. */
interface Row {
  key: string;
  original: FoundPiece | null; // null when added by hand
  /** Index into `people` of whose look this is; null when the whole photo was analyzed. */
  person: number | null;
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
  designer: DesignerValue;
  collection: string;
  price: string;
}

/** How picking by description went, for the accuracy tracker. */
interface PickTracking {
  descriptions: number; // times the guest asked the AI to pick
  firstPickKept: boolean; // the first pick was a real pick and nothing changed after it
}

interface SavedSummary {
  list: PieceList;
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

function newRow(
  person: number | null,
  piece: FoundPiece | null,
  designers: Designer[],
  match: ClosetPiece | null = null,
): Row {
  return {
    key: newId(),
    original: piece,
    person,
    name: piece?.name ?? "",
    category: piece?.category ?? "outfit",
    subcategory: piece?.subcategory ?? null,
    ticked: true,
    match,
    decision: match ? "pending" : null,
    handLinkId: null,
    pickerOpen: false,
    designer: initialDesignerValue(piece?.designer, designers),
    collection: piece?.collection ?? "",
    price: piece?.price ?? "",
  };
}

function personTitle(index: number, people: Person[]): string {
  const label = people[index]?.label;
  return label ? `Person ${index + 1} · ${label}` : `Person ${index + 1}`;
}

/** POSTs JSON and returns the JSON answer, or throws an Error with a friendly message. */
async function postJson<T>(url: string, body: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error("We couldn't reach the server. Check your connection and try again.");
  }
  let data: (T & { error?: string }) | null = null;
  try {
    data = await res.json();
  } catch {
    // The server (or Vercel) sent something that isn't JSON, e.g. a timeout page.
  }
  if (!res.ok || !data) {
    throw new Error(
      data?.error ??
        (res.status === 504
          ? "The AI took too long with this photo. Please try again."
          : "Something went wrong reading this photo. Please try again."),
    );
  }
  return data;
}

/** Runs `fn` over `items`, at most `limit` at a time, keeping the order. */
async function mapLimited<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

export default function HomePage() {
  const fileInput = useRef<HTMLInputElement>(null);
  const photoRef = useRef<HTMLDivElement>(null);
  const originalRef = useRef<HTMLImageElement | null>(null); // full-resolution photo, for crops
  const [phase, setPhase] = useState<Phase>("start");
  const [loadingText, setLoadingText] = useState("");
  const [photo, setPhoto] = useState<PreparedPhoto | null>(null);
  const [people, setPeople] = useState<Person[]>([]);
  const [selected, setSelected] = useState<number[]>([]);
  const [description, setDescription] = useState("");
  const [describing, setDescribing] = useState(false);
  const [pickMessage, setPickMessage] = useState<{ text: string; ok: boolean } | null>(null);
  const [pickTracking, setPickTracking] = useState<PickTracking>({ descriptions: 0, firstPickKept: false });
  const [target, setTarget] = useState<Target>({ kind: "whole" });
  const [failedStep, setFailedStep] = useState<"detect" | "analyse">("detect");
  const [closet, setCloset] = useState<ClosetPiece[]>([]);
  const [designers, setDesigners] = useState<Designer[]>([]);
  const [pageText, setPageText] = useState(""); // text the AI read off the whole photo, for crops
  const [askOwnership, setAskOwnership] = useState(false);
  const [rows, setRows] = useState<Row[]>([]);
  const [error, setError] = useState("");
  const [focusKey, setFocusKey] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<SavedSummary | null>(null);

  useEffect(() => {
    setCloset(getCloset());
    setDesigners(getDesigners());
  }, []);

  function pickPhoto() {
    fileInput.current?.click();
  }

  function resetForNewPhoto() {
    setError("");
    setRows([]);
    setFocusKey(null);
    setPeople([]);
    setSelected([]);
    setDescription("");
    setPickMessage(null);
    setPickTracking({ descriptions: 0, firstPickKept: false });
    setTarget({ kind: "whole" });
  }

  async function onFileChosen(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ""; // let the same photo be chosen again
    if (!file) return;
    resetForNewPhoto();
    setLoadingText("Getting your photo ready…");
    setPhase("loading");
    let prepared: PreparedPhoto;
    try {
      const original = await loadOriginal(file);
      originalRef.current = original;
      prepared = preparePhoto(original);
      setPhoto(prepared);
    } catch (err) {
      setPhoto(null);
      setError(err instanceof Error ? err.message : "This photo couldn't be opened.");
      setPhase("error");
      return;
    }
    await detectPeople(prepared);
  }

  /** Step 1: find the people. One person (or none) goes straight to piece detection. */
  async function detectPeople(prepared: PreparedPhoto) {
    setPhase("loading");
    setLoadingText("Looking for people…");
    setError("");
    try {
      const data = await postJson<{ people: Person[]; pageText?: string }>("/api/people", {
        mode: "detect",
        image: prepared.base64,
        width: prepared.width,
        height: prepared.height,
      });
      const found = Array.isArray(data.people) ? data.people : [];
      setPeople(found);
      setPageText(typeof data.pageText === "string" ? data.pageText : "");
      if (found.length >= 2) {
        setPhase("pick");
      } else {
        await analyse({ kind: "whole" }, prepared, found);
      }
    } catch (err) {
      setFailedStep("detect");
      setError(err instanceof Error ? err.message : "Something went wrong. Please try again.");
      setPhase("error");
    }
  }

  /** Step 2 (group photos): ask the AI which person the guest described. */
  async function describePerson() {
    if (!photo || !description.trim() || describing) return;
    setDescribing(true);
    setPickMessage(null);
    const attempt = pickTracking.descriptions + 1;
    try {
      const annotated = await annotatePeople(
        photo,
        people.map((p) => p.box),
      );
      const data = await postJson<{ picked: number[]; reason: string }>("/api/people", {
        mode: "pick",
        image: annotated.base64,
        width: annotated.width,
        height: annotated.height,
        people,
        description: description.trim(),
      });
      const picked = (data.picked ?? []).filter((i) => i >= 0 && i < people.length);
      setPickTracking({ descriptions: attempt, firstPickKept: attempt === 1 && picked.length > 0 });
      if (picked.length > 0) {
        setSelected(picked);
        const who = picked.map((i) => `Person ${i + 1}`).join(" and ");
        setPickMessage({
          ok: true,
          text: `I picked ${who}.${data.reason ? ` ${data.reason}` : ""} Tap the photo to change it.`,
        });
      } else {
        setPickMessage({
          ok: false,
          text: "I couldn't tell who you mean. Tap them on the photo, or describe them another way.",
        });
      }
    } catch (err) {
      // A failed request isn't a pick, so it doesn't count as an attempt.
      setPickMessage({ ok: false, text: err instanceof Error ? err.message : "That didn't work. Please try again." });
    } finally {
      setDescribing(false);
    }
  }

  function togglePerson(index: number) {
    setSelected((prev) => (prev.includes(index) ? prev.filter((i) => i !== index) : [...prev, index].sort((a, b) => a - b)));
    // Any change after the AI picked means its first pick wasn't right.
    if (pickTracking.descriptions > 0) setPickTracking((t) => ({ ...t, firstPickKept: false }));
  }

  /** Step 3: find the pieces, in the whole photo or in a crop around each chosen person. */
  async function analyse(next: Target, prepared = photo, peopleList = people) {
    if (!prepared) return;
    setTarget(next);
    setPhase("loading");
    setError("");
    const count = next.kind === "people" ? next.indices.length : 0;
    setLoadingText(
      count > 1 ? `Finding the pieces for ${count} people… this can take up to a minute` : "Finding the pieces… this can take up to a minute",
    );
    const currentCloset = getCloset();
    setCloset(currentCloset);
    const closetSent = currentCloset.slice(0, MAX_CLOSET_SENT).map(toSummary);
    const byId = new Map(currentCloset.map((p) => [p.id, p]));
    const currentDesigners = getDesigners();
    setDesigners(currentDesigners);
    const toRows = (pieces: FoundPiece[], person: number | null) =>
      pieces.map((p) => newRow(person, p, currentDesigners, p.matchId ? (byId.get(p.matchId) ?? null) : null));

    try {
      let found: Row[];
      if (next.kind === "whole") {
        const data = await postJson<{ pieces: FoundPiece[] }>("/api/extract", {
          image: prepared.base64,
          width: prepared.width,
          height: prepared.height,
          closet: closetSent,
        });
        found = toRows(data.pieces ?? [], null);
      } else {
        const original = originalRef.current;
        if (!original) throw new Error("Please choose the photo again.");
        // Pass the guest's description along only for people the AI picked from it.
        const describedFor = pickTracking.descriptions > 0 ? new Set(selected) : new Set<number>();
        const perPerson = await mapLimited(next.indices, PARALLEL_PEOPLE, async (index) => {
          const crop = withMargin(peopleList[index].box);
          const cropped = cropPerson(original, crop);
          const data = await postJson<{ pieces: FoundPiece[] }>("/api/extract", {
            image: cropped.base64,
            width: cropped.width,
            height: cropped.height,
            closet: closetSent,
            person: {
              label: peopleList[index].label,
              // Captions and handles may sit outside the crop.
              pageText,
              description: describedFor.has(index) ? description.trim() : "",
            },
          });
          // Boxes come back relative to the crop: move them onto the full photo.
          const pieces = (data.pieces ?? []).map((p) => ({ ...p, box: cropBoxToPhoto(p.box, crop) }));
          return toRows(pieces, index);
        });
        found = perPerson.flat();
      }
      setRows(found);
      setFocusKey(null);
      setPhase("review");
    } catch (err) {
      setFailedStep("analyse");
      setError(err instanceof Error ? err.message : "Something went wrong. Please try again.");
      setPhase("error");
    }
  }

  function startAnalysingSelected() {
    if (selected.length === 0) return;
    analyse({ kind: "people", indices: [...selected].sort((a, b) => a - b) });
  }

  function analyseWholePhoto() {
    // Giving up on the AI's pick for the whole photo means its pick didn't stick.
    if (pickTracking.descriptions > 0) setPickTracking((t) => ({ ...t, firstPickKept: false }));
    analyse({ kind: "whole" });
  }

  function retry() {
    if (!photo) return;
    if (failedStep === "detect") detectPeople(photo);
    else analyse(target);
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

  /** Adds a blank row at the end of that person's group (or the list). */
  function addMissedPiece(person: number | null) {
    const row = newRow(person, null, designers);
    setRows((prev) => {
      let at = prev.length;
      if (person !== null) {
        const last = prev.map((r) => r.person).lastIndexOf(person);
        if (last >= 0) at = last + 1;
      }
      return [...prev.slice(0, at), row, ...prev.slice(at)];
    });
    setFocusKey(row.key);
    // Focus the new name field once it renders.
    setTimeout(() => document.getElementById(`name-${row.key}`)?.focus(), 50);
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
    resetForNewPhoto();
    setPhase("start");
    setPhoto(null);
    originalRef.current = null;
    setSaved(null);
  }

  const aiRows = rows.filter((r) => r.original);
  const handRows = rows.filter((r) => !r.original);
  const closetById = new Map(closet.map((p) => [p.id, p]));
  const pendingMatches = rows.filter((r) => r.ticked && r.decision === "pending").length;
  const blankHandRows = rows.some((r) => !r.original && r.ticked && !linkedId(r) && !r.name.trim());
  const newRows = rows.filter((r) => r.ticked && !linkedId(r) && r.name.trim());
  const wornAgainIds = [...new Set(rows.filter((r) => r.ticked && linkedId(r)).map((r) => linkedId(r)!))];

  // Dots and checklist share numbers: AI pieces counted in checklist order.
  const numbers = new Map<string, number>();
  aiRows.forEach((r, i) => numbers.set(r.key, i + 1));
  // Checklist groups: one per analyzed person, or a single unlabeled group.
  const groups: (number | null)[] = target.kind === "people" ? target.indices : [null];

  /** Turns a row's designer field into a designer id, adding what the guest typed if it's new. */
  function resolveDesigner(r: Row): string | null {
    const { designerId, text } = r.designer;
    let id = designerId;
    if (!id && text.trim()) {
      // The guest typed a name without picking one: use a match, or add it (their words, not a guess).
      id = (findDesigner(getDesigners(), text) ?? addDesigner({ name: text, instagram: "", website: "", aliases: [] })).id;
    }
    // Learn the AI's spelling when it read a name clearly but it didn't match.
    const reading = r.original?.designer;
    if (id && reading?.confidence === "high") {
      if (reading.handle) addAlias(id, reading.handle);
      if (reading.name) addAlias(id, reading.name);
      if (reading.handle) learnHandle(id, reading.handle);
    }
    return id;
  }

  async function saveToCloset(list: PieceList) {
    if (!photo || pendingMatches > 0) return;
    setAskOwnership(false);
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
          // Hand-added pieces in a group photo get the person's crop rather than the whole photo.
          image: await cropThumbnail(
            photo.dataUrl,
            r.original?.box ?? (r.person !== null && people[r.person] ? people[r.person].box : null),
          ),
          addedByHand: !r.original,
          savedAt: now,
          wornOn: list === "closet" ? [now] : [],
          list,
          designerId: resolveDesigner(r),
          collection: r.collection.trim(),
          price: r.price.trim(),
        })),
      );
      // Pieces already in the closet are recorded as worn again only when you own what's in the photo.
      const wornAgain = list === "closet" ? wornAgainIds : [];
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
        peopleFound: people.length,
        peopleAnalyzed: target.kind === "people" ? target.indices.length : 0,
        pickedRightFirstTry: pickTracking.descriptions > 0 ? pickTracking.firstPickKept : null,
      };
      saveSession(pieces, wornAgain, now, result);
      setCloset(getCloset());
      setDesigners(getDesigners());
      setSaved({ list, result, newPieces: pieces.length, wornAgain: wornAgain.length });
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
            added to your {saved.list === "wishlist" ? "wishlist" : "closet"}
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
            {r.pickedRightFirstTry !== null && r.pickedRightFirstTry !== undefined && (
              <> It {r.pickedRightFirstTry ? "picked the right person" : "didn't pick the right person"} on the first try.</>
            )}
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
          <Link className="btn secondary" href={saved.list === "wishlist" ? "/test/wishlist" : "/test/closet"}>
            {saved.list === "wishlist" ? "See my wishlist" : "See my closet"}
          </Link>
          <Link className="btn quiet" href="/test/results">
            See test results
          </Link>
        </div>
      </>
    );
  }

  if (phase === "pick" && photo) {
    const n = selected.length;
    return (
      <>
        {hiddenInput}
        <h2>Whose look should I save?</h2>
        <p className="muted small">
          I found {people.length} people. Tap one or more of them, on the photo or in the list.
        </p>
        <PeoplePicker photo={photo} people={people} selected={selected} onToggle={togglePerson} />

        <ul className="people-list">
          {people.map((p, i) => (
            <li key={i}>
              <button
                className={`person-btn${selected.includes(i) ? " on" : ""}`}
                onClick={() => togglePerson(i)}
                aria-pressed={selected.includes(i)}
              >
                <span className="person-num">{i + 1}</span>
                <span className="person-label">{p.label || `Person ${i + 1}`}</span>
                <span className="person-check" aria-hidden>
                  {selected.includes(i) ? "✓" : ""}
                </span>
              </button>
            </li>
          ))}
        </ul>

        <form
          className="describe"
          onSubmit={(e) => {
            e.preventDefault();
            describePerson();
          }}
        >
          <label className="field" htmlFor="describe-input">
            Or describe them
          </label>
          <div className="describe-row">
            <input
              id="describe-input"
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="e.g. the woman in the pink saree"
              enterKeyHint="search"
            />
            <button className="btn secondary small-btn" type="submit" disabled={!description.trim() || describing}>
              {describing ? "Looking…" : "Find"}
            </button>
          </div>
          {describing && (
            <p className="small muted" role="status" style={{ margin: 0 }}>
              <span className="spinner" aria-hidden />
              Finding who you mean…
            </p>
          )}
          {pickMessage && (
            <p className={`small pick-message${pickMessage.ok ? "" : " bad"}`} role="status">
              {pickMessage.text}
            </p>
          )}
        </form>

        <div className="stack">
          <button className="btn" onClick={startAnalysingSelected} disabled={n === 0 || describing}>
            {n === 0
              ? "Choose someone first"
              : n === 1
                ? `Find pieces for Person ${selected[0] + 1}`
                : `Find pieces for ${n} people`}
          </button>
          <button className="btn secondary" onClick={analyseWholePhoto} disabled={describing}>
            Use the whole photo instead
          </button>
          <button className="btn quiet" onClick={startOver} disabled={describing}>
            Discard this photo
          </button>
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
          rows={phase === "review" ? aiRows : []}
          numbers={numbers}
          focusKey={focusKey}
          loadingText={phase === "loading" ? loadingText : null}
          onDotTap={focusRowFromDot}
        />
      )}

      {phase === "loading" && !photo && (
        <p className="muted" role="status">
          <span className="spinner" aria-hidden />
          {loadingText}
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
              <button className="btn" onClick={retry}>
                Try again
              </button>
            )}
            {photo && failedStep === "analyse" && people.length >= 2 && (
              <button className="btn secondary" onClick={() => setPhase("pick")}>
                Choose different people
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
                The AI didn&apos;t spot any pieces. If it missed some, add them below so they count in the test.
              </p>
            </div>
          ) : (
            <p className="muted small">
              The AI found {aiRows.length} {aiRows.length === 1 ? "piece" : "pieces"}
              {groups.length > 1 ? ` on ${groups.length} people` : ""}. Tap a dot to find its row, or tap a row to
              see its piece outlined. Untick anything that&apos;s wrong, fix names and categories, and add anything
              it missed.
            </p>
          )}

          {groups.map((person) => {
            const groupRows = rows.filter((r) => r.person === person);
            return (
              <section key={person ?? "all"} className={person !== null ? "person-group" : undefined}>
                {person !== null && <h3 className="person-heading">{personTitle(person, people)}</h3>}
                {person !== null && groupRows.length === 0 && (
                  <p className="small muted">No pieces found for this person.</p>
                )}
                <ul className="checklist">
                  {groupRows.map((r) => (
                    <ChecklistRow
                      key={r.key}
                      row={r}
                      number={numbers.get(r.key) ?? null}
                      focused={focusKey === r.key}
                      closet={closet}
                      designers={designers}
                      onDesignerAdded={() => setDesigners(getDesigners())}
                      linkedPiece={linkedId(r) ? (closetById.get(linkedId(r)!) ?? null) : null}
                      onTap={(e) => onRowTap(e, r)}
                      onShowOnPhoto={() => showOnPhoto(r.key)}
                      onChange={(patch) => updateRow(r.key, patch)}
                      onCategory={(c) => changeCategory(r, c)}
                      onRemove={() => removeRow(r.key)}
                    />
                  ))}
                </ul>
                <button className="btn secondary add-missed" onClick={() => addMissedPiece(person)}>
                  {person !== null && groups.length > 1
                    ? `+ Add a missed piece for Person ${person + 1}`
                    : "+ Add a missed piece"}
                </button>
              </section>
            );
          })}

          <div className="stack">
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
            {askOwnership ? (
              <div className="own-question" role="group" aria-labelledby="own-q">
                <p id="own-q" className="own-title">
                  Do you own this?
                </p>
                <button className="btn" onClick={() => saveToCloset("closet")}>
                  In my closet
                </button>
                <button className="btn secondary" onClick={() => saveToCloset("wishlist")}>
                  Wishlist
                </button>
                {wornAgainIds.length > 0 && (
                  <p className="small muted" style={{ margin: 0 }}>
                    With Wishlist, the {wornAgainIds.length} {wornAgainIds.length === 1 ? "piece" : "pieces"} you
                    marked as already in your closet won&apos;t be recorded as worn again.
                  </p>
                )}
                <button className="link-btn" style={{ alignSelf: "center" }} onClick={() => setAskOwnership(false)}>
                  Cancel
                </button>
              </div>
            ) : (
              <button
                className="btn"
                onClick={() => (newRows.length === 0 && wornAgainIds.length === 0 ? saveToCloset("closet") : setAskOwnership(true))}
                disabled={saving || pendingMatches > 0}
              >
                {saving ? "Saving…" : newRows.length === 0 && wornAgainIds.length === 0 ? "Save result (no pieces)" : "Save"}
              </button>
            )}
            <button className="btn quiet" onClick={startOver} disabled={saving}>
              Discard this photo
            </button>
          </div>
        </>
      )}
    </>
  );
}

/* ---------- Choose people in a group photo ---------- */

function PeoplePicker({
  photo,
  people,
  selected,
  onToggle,
}: {
  photo: PreparedPhoto;
  people: Person[];
  selected: number[];
  onToggle: (index: number) => void;
}) {
  // Draw bigger boxes first so smaller ones sit on top and stay tappable.
  const order = people
    .map((p, i) => ({ i, area: (p.box.x2 - p.box.x1) * (p.box.y2 - p.box.y1) }))
    .sort((a, b) => b.area - a.area);
  return (
    <div className="photo-wrap">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={photo.dataUrl} alt="Your photo" />
      {order.map(({ i }) => {
        const b = people[i].box;
        const on = selected.includes(i);
        return (
          <button
            key={i}
            className={`person-box${on ? " on" : ""}`}
            style={{
              left: `${b.x1 * 100}%`,
              top: `${b.y1 * 100}%`,
              width: `${(b.x2 - b.x1) * 100}%`,
              height: `${(b.y2 - b.y1) * 100}%`,
            }}
            onClick={() => onToggle(i)}
            aria-pressed={on}
            aria-label={`Person ${i + 1}${people[i].label ? `: ${people[i].label}` : ""}`}
          >
            <span className="person-num">{i + 1}</span>
          </button>
        );
      })}
    </div>
  );
}

/* ---------- Photo with numbered dots ---------- */

function PhotoWithDots({
  ref,
  photo,
  rows,
  numbers,
  focusKey,
  loadingText,
  onDotTap,
}: {
  ref: React.Ref<HTMLDivElement>;
  photo: PreparedPhoto;
  /** AI-found pieces to mark. */
  rows: Row[];
  /** Each row's number, matching the checklist. */
  numbers: Map<string, number>;
  focusKey: string | null;
  /** Shown over the photo while the AI works; null when idle. */
  loadingText: string | null;
  onDotTap: (key: string) => void;
}) {
  const loading = loadingText !== null;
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

  const dotted = rows
    .filter((r) => r.original)
    .map((r) => ({ row: r, number: numbers.get(r.key) ?? 0 }));
  const positions = size ? layoutDots(dotted.map((d) => d.row.original!.box), size.w, size.h, DOT_SIZE) : [];
  const focused = dotted.find((d) => d.row.key === focusKey)?.row.original?.box;

  return (
    <div ref={ref} className={`photo-wrap${loading ? " loading" : ""}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        ref={imgRef}
        src={photo.dataUrl}
        alt="Your photo"
        onLoad={() => imgRef.current && setSize({ w: imgRef.current.clientWidth, h: imgRef.current.clientHeight })}
      />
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
          {loadingText}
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
  designers,
  onDesignerAdded,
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
  designers: Designer[];
  onDesignerAdded: () => void;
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
            <DesignerField
              id={`designer-${r.key}`}
              value={r.designer}
              reading={r.original?.designer}
              designers={designers}
              onChange={(designer) => onChange({ designer })}
              onDesignerAdded={onDesignerAdded}
            />
            {(r.original?.collection || r.original?.price || r.collection || r.price) && (
              <div className="fields two">
                <label className="field">
                  Collection
                  <input type="text" value={r.collection} onChange={(e) => onChange({ collection: e.target.value })} />
                </label>
                <label className="field">
                  Price
                  <input type="text" value={r.price} onChange={(e) => onChange({ price: e.target.value })} />
                </label>
              </div>
            )}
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
