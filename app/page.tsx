import WaitlistForm from "@/components/WaitlistForm";
import ScrollToFormButton from "@/components/ScrollToFormButton";

const STEPS = [
  {
    title: "Add your weddings",
    text: "Add each wedding and its functions, from the mehendi to the reception, with dates and dress codes.",
  },
  {
    title: "Snap your closet",
    text: "Take photos of your outfits, jewelry and shoes. We sort them into your closet for you.",
  },
  {
    title: "Get the look",
    text: "Plan a look for every function, and see what you wore last time so you never repeat it in front of the same crowd.",
  },
];

export default function WaitlistPage() {
  return (
    <div className="wl">
      <header className="wl-header">
        <a href="/" className="wordmark" aria-label="Function Edit home">
          Function <em>Edit</em>
        </a>
      </header>

      <section className="wl-hero" aria-labelledby="hero-title">
        <p className="eyebrow">For wedding season guests</p>
        <h1 id="hero-title">What to wear to every function.</h1>
        <p className="wl-sub">
          Plan outfits, jewelry and shoes for every upcoming wedding, and keep track of what you wore to
          the last one.
        </p>
        <WaitlistForm />
      </section>

      <section className="wl-band" aria-label="Four weddings. Fifteen functions. Zero repeats.">
        <p className="wl-band-line">
          <span>Four weddings.</span> <span>Fifteen functions.</span> <span className="accent">Zero repeats.</span>
        </p>
      </section>

      <section className="wl-section" aria-labelledby="how-title">
        <h2 id="how-title">How it works</h2>
        <ol className="wl-steps">
          {STEPS.map((step, i) => (
            <li key={step.title}>
              <span className="wl-step-num" aria-hidden="true">
                {i + 1}
              </span>
              <div>
                <h3>{step.title}</h3>
                <p>{step.text}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <section className="wl-insta" aria-labelledby="insta-title">
        <h2 id="insta-title">Follow along</h2>
        <p>Looks, function by function, while we build.</p>
        <a
          className="btn secondary wl-insta-link"
          href="https://instagram.com/functionedit.co"
          target="_blank"
          rel="noopener noreferrer"
        >
          @functionedit.co on Instagram
        </a>
      </section>

      <section className="wl-final" aria-labelledby="final-title">
        <h2 id="final-title">Your next function is closer than you think.</h2>
        <ScrollToFormButton />
      </section>

      <footer className="wl-footer">
        <p className="wordmark small-mark">
          Function <em>Edit</em>
        </p>
        <p className="muted small">© {new Date().getFullYear()} Function Edit</p>
      </footer>
    </div>
  );
}
