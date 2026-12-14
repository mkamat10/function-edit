"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { addDesigner, cleanHandle, getDesigners, updateDesigner, type Designer } from "@/lib/designers";
import { getAllPieces } from "@/lib/storage";

interface Draft {
  name: string;
  instagram: string;
  website: string;
  aliases: string; // comma-separated while editing
}

const toDraft = (d?: Designer): Draft => ({
  name: d?.name ?? "",
  instagram: d?.instagram ?? "",
  website: d?.website ?? "",
  aliases: d?.aliases.join(", ") ?? "",
});

const splitAliases = (s: string) =>
  s
    .split(",")
    .map((a) => a.trim())
    .filter(Boolean);

/** The designers table: name, Instagram handle, website and aliases. */
export default function DesignersPage() {
  const [designers, setDesigners] = useState<Designer[] | null>(null);
  const [counts, setCounts] = useState<Map<string, number>>(new Map());
  const [editing, setEditing] = useState<string | null>(null); // designer id, or "new"
  const [draft, setDraft] = useState<Draft>(toDraft());
  const [query, setQuery] = useState("");

  function load() {
    setDesigners(getDesigners());
    const c = new Map<string, number>();
    for (const p of getAllPieces()) if (p.designerId) c.set(p.designerId, (c.get(p.designerId) ?? 0) + 1);
    setCounts(c);
  }

  useEffect(load, []);

  function startEdit(d?: Designer) {
    setEditing(d ? d.id : "new");
    setDraft(toDraft(d));
  }

  function save() {
    if (!draft.name.trim()) return;
    const fields = {
      name: draft.name.trim(),
      instagram: cleanHandle(draft.instagram),
      website: draft.website.trim(),
      aliases: splitAliases(draft.aliases),
    };
    if (editing === "new") addDesigner(fields);
    else if (editing) updateDesigner({ id: editing, ...fields });
    setEditing(null);
    load();
  }

  if (designers === null) return null;

  const q = query.trim().toLowerCase();
  const shown = designers
    .filter(
      (d) =>
        !q ||
        d.name.toLowerCase().includes(q) ||
        d.instagram.toLowerCase().includes(q.replace(/^@/, "")) ||
        d.aliases.some((a) => a.toLowerCase().includes(q)),
    )
    .sort((a, b) => (counts.get(b.id) ?? 0) - (counts.get(a.id) ?? 0) || a.name.localeCompare(b.name));

  const form = (
    <div className="add-designer">
      <label className="field">
        Name
        <input type="text" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
      </label>
      <label className="field">
        Instagram handle
        <input
          type="text"
          value={draft.instagram}
          autoCapitalize="off"
          placeholder="e.g. monishajaising"
          onChange={(e) => setDraft({ ...draft, instagram: e.target.value })}
        />
      </label>
      <label className="field">
        Website
        <input
          type="url"
          value={draft.website}
          autoCapitalize="off"
          onChange={(e) => setDraft({ ...draft, website: e.target.value })}
        />
      </label>
      <label className="field">
        Aliases (other spellings or handles, separated by commas)
        <input type="text" value={draft.aliases} onChange={(e) => setDraft({ ...draft, aliases: e.target.value })} />
      </label>
      <div className="ask-actions">
        <button className="btn small-btn" onClick={save} disabled={!draft.name.trim()}>
          Save
        </button>
        <button className="btn quiet small-btn" onClick={() => setEditing(null)}>
          Cancel
        </button>
      </div>
    </div>
  );

  return (
    <>
      <div className="title-row">
        <h1>Designers</h1>
        <Link className="link-btn" href="/test/closet">
          Back to closet
        </Link>
      </div>
      <p className="muted small">
        The AI matches what it reads in screenshots against this list, by name, Instagram handle and aliases.
      </p>

      {editing === "new" ? (
        form
      ) : (
        <button className="btn secondary" onClick={() => startEdit()} style={{ marginBottom: 16 }}>
          + Add a designer
        </button>
      )}

      <label className="field" style={{ margin: "16px 0" }}>
        Search
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Name or handle" />
      </label>

      <ul className="designer-list">
        {shown.map((d) => (
          <li key={d.id}>
            {editing === d.id ? (
              form
            ) : (
              <button className="designer-row" onClick={() => startEdit(d)}>
                <span>
                  <strong>{d.name}</strong>
                  <span className="small muted">
                    {[d.instagram && `@${d.instagram}`, d.website, d.aliases.length ? `aka ${d.aliases.join(", ")}` : ""]
                      .filter(Boolean)
                      .join(" · ") || "No handle or website yet"}
                  </span>
                </span>
                <span className="small muted">
                  {counts.get(d.id) ? `${counts.get(d.id)} ${counts.get(d.id) === 1 ? "piece" : "pieces"}` : ""}
                </span>
              </button>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}
