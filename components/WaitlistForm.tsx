"use client";

import { useState } from "react";

const WEDDING_OPTIONS = [
  { value: "1", label: "1" },
  { value: "2-3", label: "2–3" },
  { value: "4+", label: "4 or more" },
];

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

type State =
  | { kind: "idle" }
  | { kind: "sending" }
  | { kind: "error"; message: string }
  | { kind: "done"; already: boolean };

export default function WaitlistForm() {
  const [email, setEmail] = useState("");
  const [city, setCity] = useState("");
  const [weddings, setWeddings] = useState("");
  const [company, setCompany] = useState(""); // hidden from people; bots fill it in
  const [state, setState] = useState<State>({ kind: "idle" });

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const cleanEmail = email.trim();
    if (!EMAIL_RE.test(cleanEmail) || cleanEmail.length > 254) {
      setState({ kind: "error", message: "Please enter a valid email address." });
      document.getElementById("wl-email")?.focus();
      return;
    }
    setState({ kind: "sending" });
    try {
      const res = await fetch("/api/waitlist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: cleanEmail, city, weddings: weddings || null, company }),
      });
      const data = (await res.json().catch(() => ({}))) as { status?: string; error?: string };
      if (res.ok && (data.status === "joined" || data.status === "already")) {
        setState({ kind: "done", already: data.status === "already" });
        return;
      }
      setState({ kind: "error", message: data.error ?? "Something went wrong. Please try again." });
    } catch {
      setState({ kind: "error", message: "We couldn't reach the server. Check your connection and try again." });
    }
  }

  if (state.kind === "done") {
    return (
      <div id="join" className="wl-card wl-thanks" role="status" tabIndex={-1}>
        {state.already ? (
          <>
            <h2>You&rsquo;re already on the list!</h2>
            <p>No need to sign up twice. We&rsquo;ll be in touch before your next function.</p>
          </>
        ) : (
          <>
            <h2>Thank you, you&rsquo;re on the list.</h2>
            <p>
              We&rsquo;ll email you as soon as Function Edit is ready for wedding season. In the meantime,
              follow along on{" "}
              <a href="https://instagram.com/functionedit.co" target="_blank" rel="noopener noreferrer">
                Instagram
              </a>
              .
            </p>
          </>
        )}
      </div>
    );
  }

  const sending = state.kind === "sending";
  return (
    <form id="join" className="wl-card wl-form" onSubmit={submit} noValidate>
      <label className="field" htmlFor="wl-email">
        <span>
          Email <span className="req">(required)</span>
        </span>
        <input
          id="wl-email"
          type="email"
          inputMode="email"
          autoComplete="email"
          required
          maxLength={254}
          placeholder="you@example.com"
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            if (state.kind === "error") setState({ kind: "idle" });
          }}
          aria-invalid={state.kind === "error" ? true : undefined}
          aria-describedby={state.kind === "error" ? "wl-error" : undefined}
        />
      </label>

      <label className="field" htmlFor="wl-city">
        <span>City</span>
        <input
          id="wl-city"
          type="text"
          autoComplete="address-level2"
          maxLength={100}
          placeholder="Mumbai, London, New Jersey…"
          value={city}
          onChange={(e) => setCity(e.target.value)}
        />
      </label>

      <fieldset className="field wl-choices">
        <legend>Weddings this season</legend>
        <div className="wl-choice-row">
          {WEDDING_OPTIONS.map((opt) => (
            <label key={opt.value} className={`wl-choice${weddings === opt.value ? " on" : ""}`}>
              <input
                type="radio"
                name="weddings"
                value={opt.value}
                checked={weddings === opt.value}
                onChange={() => setWeddings(opt.value)}
              />
              {opt.label}
            </label>
          ))}
        </div>
      </fieldset>

      <div className="wl-hp" aria-hidden="true">
        <label>
          Company
          <input tabIndex={-1} autoComplete="off" value={company} onChange={(e) => setCompany(e.target.value)} />
        </label>
      </div>

      {state.kind === "error" && (
        <p id="wl-error" className="form-error" role="alert">
          {state.message}
        </p>
      )}

      <button type="submit" className="btn" disabled={sending}>
        {sending ? "Joining…" : "Join the waitlist"}
      </button>
      <p className="muted small wl-note">No spam. Just one email when we launch.</p>
    </form>
  );
}
