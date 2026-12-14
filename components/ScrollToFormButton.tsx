"use client";

export default function ScrollToFormButton() {
  function go(event: React.MouseEvent<HTMLAnchorElement>) {
    const form = document.getElementById("join");
    if (!form) return;
    event.preventDefault();
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    form.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "center" });
    const email = document.getElementById("wl-email") as HTMLInputElement | null;
    // Focus without a second jump; the smooth scroll is already on its way.
    email?.focus({ preventScroll: true });
  }

  return (
    <a href="#join" className="btn" onClick={go}>
      Join the waitlist
    </a>
  );
}
