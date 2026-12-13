"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { getCloset, removeClosetPiece } from "@/lib/storage";
import {
  CATEGORY_LABELS,
  JEWELRY_SUBCATEGORIES,
  SUBCATEGORY_FILTER_LABELS,
  SUBCATEGORY_LABELS,
  timesWorn,
  type Category,
  type ClosetPiece,
  type JewelrySubcategory,
} from "@/lib/types";

const FILTERS: { label: string; category: Category | null }[] = [
  { label: "All", category: null },
  { label: "Outfits", category: "outfit" },
  { label: "Jewelry", category: "jewelry" },
  { label: "Bags", category: "bag" },
  { label: "Shoes", category: "shoes" },
];

export default function ClosetPage() {
  const [pieces, setPieces] = useState<ClosetPiece[] | null>(null);
  const [filter, setFilter] = useState<Category | null>(null);
  const [subFilter, setSubFilter] = useState<JewelrySubcategory | null>(null);

  useEffect(() => {
    setPieces(getCloset());
  }, []);

  function remove(piece: ClosetPiece) {
    if (!window.confirm(`Remove "${piece.name}" from your closet?`)) return;
    removeClosetPiece(piece.id);
    setPieces(getCloset());
  }

  if (pieces === null) return null; // first render, before localStorage is read

  // Jewelry saved before subcategories existed counts as "other".
  const subOf = (p: ClosetPiece) => p.subcategory ?? "other";
  const shown = pieces.filter(
    (p) =>
      (!filter || p.category === filter) && (filter !== "jewelry" || !subFilter || subOf(p) === subFilter),
  );

  return (
    <>
      <h1>Closet</h1>
      <p className="muted small">
        {pieces.length} {pieces.length === 1 ? "piece" : "pieces"} saved on this phone.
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

      {pieces.length === 0 ? (
        <div className="stack">
          <p className="muted">Nothing here yet. Add a photo to start your closet.</p>
          <Link className="btn" href="/">
            Add from a photo
          </Link>
        </div>
      ) : shown.length === 0 ? (
        <p className="muted">No pieces in this category yet.</p>
      ) : (
        <div className="grid">
          {shown.map((p) => (
            <article key={p.id} className="card">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={p.image} alt={p.name} />
              <div className="card-body">
                <strong>{p.name}</strong>
                <span className="small muted">
                  {p.category === "jewelry"
                    ? SUBCATEGORY_LABELS[subOf(p)].replace(/ \(.*\)$/, "")
                    : (CATEGORY_LABELS[p.category] ?? p.category)}
                  {p.work && p.work !== "none" ? ` · ${p.work}` : ""}
                </span>
                {p.colors.length > 0 && <span className="small muted">{p.colors.join(", ")}</span>}
                {timesWorn(p) > 1 && <span className="badge worn">Worn {timesWorn(p)} times</span>}
                <button className="remove" onClick={() => remove(p)}>
                  Remove
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </>
  );
}
