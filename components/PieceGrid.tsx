"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { getDesigners, type Designer } from "@/lib/designers";
import { getAllPieces, movePiece, removeClosetPiece } from "@/lib/storage";
import {
  CATEGORY_LABELS,
  JEWELRY_SUBCATEGORIES,
  SUBCATEGORY_FILTER_LABELS,
  SUBCATEGORY_LABELS,
  listOf,
  timesWorn,
  type Category,
  type ClosetPiece,
  type JewelrySubcategory,
  type PieceList,
} from "@/lib/types";

const FILTERS: { label: string; category: Category | null }[] = [
  { label: "All", category: null },
  { label: "Outfits", category: "outfit" },
  { label: "Jewelry", category: "jewelry" },
  { label: "Bags", category: "bag" },
  { label: "Shoes", category: "shoes" },
];

const NO_DESIGNER = "__none__";

/** The Closet and Wishlist screens: a filterable grid of saved pieces. */
export default function PieceGrid({ list }: { list: PieceList }) {
  const [pieces, setPieces] = useState<ClosetPiece[] | null>(null);
  const [designers, setDesigners] = useState<Designer[]>([]);
  const [filter, setFilter] = useState<Category | null>(null);
  const [subFilter, setSubFilter] = useState<JewelrySubcategory | null>(null);
  const [designerFilter, setDesignerFilter] = useState<string>(""); // "" = all

  function load() {
    setPieces(getAllPieces().filter((p) => listOf(p) === list));
  }

  useEffect(() => {
    load();
    setDesigners(getDesigners());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list]);

  function remove(piece: ClosetPiece) {
    if (!window.confirm(`Remove "${piece.name}" from your ${list}?`)) return;
    removeClosetPiece(piece.id);
    load();
  }

  function moveToCloset(piece: ClosetPiece) {
    movePiece(piece.id, "closet");
    load();
  }

  if (pieces === null) return null; // first render, before localStorage is read

  const designerById = new Map(designers.map((d) => [d.id, d]));
  const designerOf = (p: ClosetPiece) => (p.designerId ? designerById.get(p.designerId) : undefined);
  // Jewelry saved before subcategories existed counts as "other".
  const subOf = (p: ClosetPiece) => p.subcategory ?? "other";

  // Designer filter options: only designers with pieces in this list.
  const designerCounts = new Map<string, number>();
  let noDesigner = 0;
  for (const p of pieces) {
    const d = designerOf(p);
    if (d) designerCounts.set(d.id, (designerCounts.get(d.id) ?? 0) + 1);
    else noDesigner++;
  }
  const designerOptions = [...designerCounts.keys()]
    .map((id) => designerById.get(id)!)
    .sort((a, b) => a.name.localeCompare(b.name));

  const shown = pieces.filter(
    (p) =>
      (!filter || p.category === filter) &&
      (filter !== "jewelry" || !subFilter || subOf(p) === subFilter) &&
      (!designerFilter ||
        (designerFilter === NO_DESIGNER ? !designerOf(p) : designerOf(p)?.id === designerFilter)),
  );

  const title = list === "wishlist" ? "Wishlist" : "Closet";
  const where = list === "wishlist" ? "on your wishlist" : "saved on this phone";

  return (
    <>
      <div className="title-row">
        <h1>{title}</h1>
        <Link className="link-btn" href="/test/designers">
          Designers
        </Link>
      </div>
      <p className="muted small">
        {pieces.length} {pieces.length === 1 ? "piece" : "pieces"} {where}.
      </p>

      <div className="filters" role="group" aria-label="Filter by category">
        {FILTERS.map((f) => (
          <button
            key={f.label}
            className={`chip${filter === f.category ? " active" : ""}`}
            onClick={() => {
              setFilter(f.category);
              setSubFilter(null);
            }}
            aria-pressed={filter === f.category}
          >
            {f.label}
          </button>
        ))}
      </div>

      {filter === "jewelry" && (
        <div className="filters sub" role="group" aria-label="Filter jewelry by type">
          {[null, ...JEWELRY_SUBCATEGORIES].map((s) => (
            <button
              key={s ?? "all"}
              className={`chip${subFilter === s ? " active" : ""}`}
              onClick={() => setSubFilter(s)}
              aria-pressed={subFilter === s}
            >
              {s ? SUBCATEGORY_FILTER_LABELS[s] : "All jewelry"}
            </button>
          ))}
        </div>
      )}

      {pieces.length > 0 && (
        <label className="field designer-filter">
          Designer
          <select value={designerFilter} onChange={(e) => setDesignerFilter(e.target.value)}>
            <option value="">All designers</option>
            {designerOptions.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name} ({designerCounts.get(d.id)})
              </option>
            ))}
            {noDesigner > 0 && <option value={NO_DESIGNER}>No designer ({noDesigner})</option>}
          </select>
        </label>
      )}

      {pieces.length === 0 ? (
        <div className="stack">
          <p className="muted">
            {list === "wishlist"
              ? "Nothing here yet. When you save pieces from a photo, choose “Wishlist” to add them here."
              : "Nothing here yet. Add a photo to start your closet."}
          </p>
          <Link className="btn" href="/test">
            Add from a photo
          </Link>
        </div>
      ) : shown.length === 0 ? (
        <p className="muted">No pieces match these filters.</p>
      ) : (
        <div className="grid">
          {shown.map((p) => {
            const d = designerOf(p);
            return (
              <article key={p.id} className="card">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={p.image} alt={p.name} />
                <div className="card-body">
                  <strong>{p.name}</strong>
                  {d && <span className="designer-name">{d.name}</span>}
                  <span className="small muted">
                    {p.category === "jewelry"
                      ? SUBCATEGORY_LABELS[subOf(p)].replace(/ \(.*\)$/, "")
                      : (CATEGORY_LABELS[p.category] ?? p.category)}
                    {p.work && p.work !== "none" ? ` · ${p.work}` : ""}
                  </span>
                  {p.colors.length > 0 && <span className="small muted">{p.colors.join(", ")}</span>}
                  {(p.collection || p.price) && (
                    <span className="small muted">{[p.collection, p.price].filter(Boolean).join(" · ")}</span>
                  )}
                  {list === "closet" && timesWorn(p) > 1 && (
                    <span className="badge worn">Worn {timesWorn(p)} times</span>
                  )}
                  {list === "wishlist" && (
                    <button className="link-btn" onClick={() => moveToCloset(p)}>
                      I bought it: move to closet
                    </button>
                  )}
                  <button className="remove" onClick={() => remove(p)}>
                    Remove
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </>
  );
}
