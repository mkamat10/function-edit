"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { clearResults, getResults } from "@/lib/storage";
import { isGroupPhoto, type PhotoResult } from "@/lib/types";

const GOAL_SHARE = 0.8;
const GOAL_PHOTOS = 50;

function pct(n: number): string {
  return `${Math.round(n * 100)}%`;
}

export default function ResultsPage() {
  const [results, setResults] = useState<PhotoResult[] | null>(null);

  useEffect(() => {
    setResults(getResults());
  }, []);

  if (results === null) return null;

  const totals = results.reduce(
    (t, r) => ({
      found: t.found + r.found,
      keptUnedited: t.keptUnedited + r.keptUnedited,
      edited: t.edited + r.edited,
      unticked: t.unticked + r.unticked,
      addedByHand: t.addedByHand + r.addedByHand,
      matchesSuggested: t.matchesSuggested + (r.matchesSuggested ?? 0),
      matchesConfirmed: t.matchesConfirmed + (r.matchesConfirmed ?? 0),
      duplicatesMissed: t.duplicatesMissed + (r.duplicatesMissed ?? 0),
    }),
    {
      found: 0,
      keptUnedited: 0,
      edited: 0,
      unticked: 0,
      addedByHand: 0,
      matchesSuggested: 0,
      matchesConfirmed: 0,
      duplicatesMissed: 0,
    },
  );
  const share = totals.found > 0 ? totals.keptUnedited / totals.found : null;
  const photos = results.length;
  const groupPhotos = results.filter(isGroupPhoto).length;
  const described = results.filter((r) => r.pickedRightFirstTry === true || r.pickedRightFirstTry === false);
  const rightFirstTry = described.filter((r) => r.pickedRightFirstTry === true).length;
  const met = share !== null && share >= GOAL_SHARE;

  function reset() {
    if (!window.confirm("Clear all test results? Your closet stays as it is.")) return;
    clearResults();
    setResults([]);
  }

  return (
    <>
      <h1>Test results</h1>

      <section className={`headline${met ? " met" : ""}`} aria-label="Headline result">
        <div className="big-number">{share === null ? "—" : pct(share)}</div>
        <p style={{ margin: "8px 0 0", fontWeight: 600 }}>of found pieces kept without edits</p>
        <p className="small muted" style={{ margin: "4px 0 0" }}>
          Goal: {pct(GOAL_SHARE)} or more across {GOAL_PHOTOS} photos
          {share !== null && (met ? " · on target" : " · below target")}
        </p>
      </section>

      <p style={{ marginBottom: 0, fontWeight: 600 }}>
        {photos} of {GOAL_PHOTOS} photos tested
      </p>
      <div className="progress" aria-hidden>
        <div style={{ width: `${Math.min(100, (photos / GOAL_PHOTOS) * 100)}%` }} />
      </div>
      <p className="small muted">
        {photos >= GOAL_PHOTOS ? "You've reached the sample size." : `${GOAL_PHOTOS - photos} to go.`}
      </p>

      <div className="stats">
        <Stat value={totals.found} label="Pieces found by AI" />
        <Stat value={totals.keptUnedited} label="Kept without edits" />
        <Stat value={totals.edited} label="Kept but edited" />
        <Stat value={totals.unticked} label="Unticked (wrong)" />
        <Stat value={totals.addedByHand} label="Missed, added by hand" />
        <Stat
          value={totals.found + totals.addedByHand > 0 ? pct(totals.found / (totals.found + totals.addedByHand)) : "—"}
          label="Share of real pieces the AI spotted"
        />
      </div>

      <h3>Closet matches</h3>
      <p className="small muted">How well the AI recognises pieces you&apos;ve already saved.</p>
      <div className="stats">
        <Stat value={totals.matchesSuggested} label="Matches suggested" />
        <Stat value={totals.matchesConfirmed} label="Matches you confirmed" />
        <Stat value={totals.duplicatesMissed} label="Duplicates it missed" />
        <Stat
          value={totals.matchesSuggested > 0 ? pct(totals.matchesConfirmed / totals.matchesSuggested) : "—"}
          label="Suggested matches that were right"
        />
      </div>

      <h3>Group photos</h3>
      <p className="small muted">
        Photos with 2 or more people, and how often the AI picked the person you described on the first try.
      </p>
      <div className="stats">
        <Stat value={groupPhotos} label="Group photos tested" />
        <Stat
          value={described.length > 0 ? pct(rightFirstTry / described.length) : "—"}
          label={
            described.length > 0
              ? `Right person on the first try (${rightFirstTry} of ${described.length})`
              : "Right person on the first try (describe someone to measure this)"
          }
        />
      </div>

      {photos === 0 ? (
        <div className="stack">
          <p className="muted">No photos tested yet. Each photo you save adds a row here.</p>
          <Link className="btn" href="/test">
            Add from a photo
          </Link>
        </div>
      ) : (
        <>
          <h3>Photo by photo</h3>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>#</th>
                  <th>Found</th>
                  <th>Kept</th>
                  <th>Edited</th>
                  <th>Unticked</th>
                  <th>Added</th>
                  <th>Matches</th>
                  <th>Missed dup.</th>
                  <th>People</th>
                  <th>Score</th>
                </tr>
              </thead>
              <tbody>
                {results.map((r, i) => (
                  <tr key={r.id}>
                    <td>{i + 1}</td>
                    <td>{r.found}</td>
                    <td>{r.keptUnedited}</td>
                    <td>{r.edited}</td>
                    <td>{r.unticked}</td>
                    <td>{r.addedByHand}</td>
                    <td>
                      {r.matchesConfirmed ?? 0}/{r.matchesSuggested ?? 0}
                    </td>
                    <td>{r.duplicatesMissed ?? 0}</td>
                    <td>
                      {isGroupPhoto(r)
                        ? `${r.peopleAnalyzed ? r.peopleAnalyzed : "all"} of ${r.peopleFound}${
                            r.pickedRightFirstTry === true ? " ✓" : r.pickedRightFirstTry === false ? " ✗" : ""
                          }`
                        : "—"}
                    </td>
                    <td>{r.found > 0 ? pct(r.keptUnedited / r.found) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <button className="btn quiet" onClick={reset}>
            Clear test results
          </button>
        </>
      )}
    </>
  );
}

function Stat({ value, label }: { value: number | string; label: string }) {
  return (
    <div className="stat">
      <div className="value">{value}</div>
      <div className="label">{label}</div>
    </div>
  );
}
