import { Icon } from "../components/icons";
import { Logo } from "../components/Logo";

const FEATURES = [
  {
    icon: "dashboard",
    title: "Channel dashboard",
    body: "Subscribers, views, engagement and recent upload performance in one view, with saved trends as PerfectIQ observes your channel.",
  },
  {
    icon: "video",
    title: "Watch-page insights",
    body: "A docked panel beside every video with Outlier, velocity, metadata checks and first-24-hour, 7-day, 28-day and all-time view curves.",
  },
  {
    icon: "seo",
    title: "Studio pre-publish coach",
    body: "Inline title, description and tag checks, ranked suggestions, Magic Fill and a public-data view forecast with fixes that stay inside your upload flow.",
  },
  {
    icon: "video",
    title: "Video analytics",
    body: "Sort every upload by views, velocity, engagement or score. Spot the winners and the ones quietly dragging you down.",
  },
  {
    icon: "search",
    title: "Keyword research",
    body: "Demand, competition and opportunity for any topic, plus related terms and a local research mode that works without a key.",
  },
  {
    icon: "seo",
    title: "SEO studio",
    body: "Score a title, description and tag set before publishing. Every check comes with the exact fix.",
  },
  {
    icon: "image",
    title: "Thumbnail studio",
    body: "Build concepts, preview them at feed size and download 1280×720 images. Local previews are free; Google image generation is optional, billed by Google and never required.",
  },
  {
    icon: "dna",
    title: "Title DNA",
    body: "See which title patterns your own best-performing uploads share, then score the next title against that evidence.",
  },
  {
    icon: "target",
    title: "Creator Fit",
    body: "Test whether an idea belongs on your channel using your catalogue, audience and publishing history.",
  },
  {
    icon: "ideas",
    title: "A/B test planner",
    body: "Save title and thumbnail hypotheses locally, then open YouTube's Test & Compare when the plan is ready.",
  },
  {
    icon: "competitors",
    title: "Competitor analysis",
    body: "Compare up to four channels side by side and find the gap in reach, cadence or engagement you can take.",
  },
  {
    icon: "trends",
    title: "Trends and idea engine",
    body: "See what is rising by region and category, then turn your best-performing topics into the next upload plan.",
  },
];

const PLANS = [
  {
    name: "Everything",
    price: "$0",
    per: "forever",
    blurb: "PerfectIQ tools are free to use, with no subscription, credits or card. Third-party API quotas still apply.",
    features: [
      "Unlimited local analysis, keyword research, ideas and SEO scorecards",
      "Free AI Coach, ranked Studio suggestions and local thumbnail previews",
      "Live YouTube requests use your API key and Google's quota",
      "Optional Google AI image generation is billed by Google, not PerfectIQ",
      "Install guides for Brave, Chrome, Helium, Arc, Edge and Firefox",
    ],
    cta: "Download PerfectIQ",
    featured: true,
  },
];

function scrollToSection(id: string) {
  document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
}

export default function Home({ onOpen }: { onOpen: () => void }) {
  return (
    <div className="site">
      <header className="site-nav">
        <a className="brand" href="#/home" aria-label="PerfectIQ home">
          <Logo />
        </a>
        <nav className="site-nav-links">
          <a href="#features" onClick={(event) => { event.preventDefault(); scrollToSection("features"); }}>Features</a>
          <a href="#how" onClick={(event) => { event.preventDefault(); scrollToSection("how"); }}>How it works</a>
          <a href="#pricing" onClick={(event) => { event.preventDefault(); scrollToSection("pricing"); }}>Pricing</a>
          <a href="#/dashboard">Studio</a>
          <a href="#/install">Install</a>
          <a href="#/account">Account</a>
        </nav>
        <a className="btn btn-primary" href="#/download">
          Download
        </a>
      </header>

      <section className="hero">
        <div className="hero-copy">
          <span className="eyebrow">
            <Icon name="bolt" size={13} filled /> YouTube growth, decoded
          </span>
          <h1>
            Know exactly what to <span className="grad">publish next.</span>
          </h1>
          <p className="hero-sub">
            PerfectIQ turns any channel into a growth plan — keyword demand, competitor gaps,
            metadata scorecards and a score for every single upload.
          </p>
          <div className="hero-actions">
            <button className="btn btn-primary btn-lg" type="button" onClick={onOpen}>
              Open the studio <Icon name="external" size={16} />
            </button>
            <a className="btn btn-ghost btn-lg" href="#/download">
              <Icon name="download" size={16} /> Download extension
            </a>
            <a className="btn btn-ghost btn-lg" href="#how">
              See how it works
            </a>
          </div>
          <ul className="hero-points">
            <li>
              <Icon name="check" size={14} /> Download without an account
            </li>
            <li>
              <Icon name="check" size={14} /> Sign-in required to use the extension
            </li>
            <li>
              <Icon name="check" size={14} /> Works on any public channel
            </li>
          </ul>
        </div>

        <div className="hero-preview">
          <div className="preview-card">
            <div className="preview-top">
              <div className="preview-avatar">CL</div>
              <div>
                <strong>Creator Labs</strong>
                <span>@creatorlabs · 412K subscribers</span>
              </div>
              <span className="pill-live" title="Illustrative sample data">Sample</span>
            </div>

            <div className="preview-stats">
              <div>
                <span>Views 30d</span>
                <strong>2.4M</strong>
                <em className="up">+18.2%</em>
              </div>
              <div>
                <span>Engagement</span>
                <strong>6.4%</strong>
                <em className="up">+0.8%</em>
              </div>
              <div>
                <span>PerfectIQ</span>
                <strong>84</strong>
                <em>Strong</em>
              </div>
            </div>

            <div className="preview-chart">
              <svg viewBox="0 0 320 90" preserveAspectRatio="none" aria-hidden="true">
                <defs>
                  <linearGradient id="hero-grad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#c9ff4a" stopOpacity="0.35" />
                    <stop offset="100%" stopColor="#c9ff4a" stopOpacity="0" />
                  </linearGradient>
                </defs>
                <path
                  d="M0,72 L28,64 L56,68 L84,55 L112,58 L140,44 L168,47 L196,32 L224,36 L252,24 L280,27 L320,14 L320,90 L0,90 Z"
                  fill="url(#hero-grad)"
                />
                <path
                  d="M0,72 L28,64 L56,68 L84,55 L112,58 L140,44 L168,47 L196,32 L224,36 L252,24 L280,27 L320,14"
                  fill="none"
                  stroke="#c9ff4a"
                  strokeWidth="2"
                />
              </svg>
            </div>

            <div className="preview-rows">
              {[
                { t: "I Tried YouTube SEO for 30 Days", v: "184K", s: 86 },
                { t: "Why Your Thumbnails Stop Working", v: "96K", s: 74 },
                { t: "7 Shorts Mistakes Killing Reach", v: "41K", s: 58 },
              ].map((row) => (
                <div className="preview-row" key={row.t}>
                  <span className="preview-dot" />
                  <span className="preview-row-title">{row.t}</span>
                  <span className="preview-row-views">{row.v}</span>
                  <span className="preview-row-score">{row.s}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="preview-float">
            <Icon name="search" size={15} />
            <div>
              <strong>youtube thumbnail design</strong>
              <span>Opportunity 78 · Competition 34</span>
            </div>
          </div>
        </div>
      </section>

      <section className="stats-strip">
        {[
          { value: "12", label: "growth tools in one place" },
          { value: "0", label: "YouTube accounts required" },
          { value: "100", label: "point score on every upload" },
          { value: "4", label: "channels compared side by side" },
        ].map((s) => (
          <div key={s.label}>
            <strong>{s.value}</strong>
            <span>{s.label}</span>
          </div>
        ))}
      </section>

      <section className="section" id="features">
        <div className="section-head">
          <span className="eyebrow">The toolkit</span>
          <h2>Every lever that moves a channel</h2>
          <p>Research, packaging, publishing and review — the whole loop, without switching tabs.</p>
        </div>
        <div className="features">
          {FEATURES.map((f) => (
            <article className="feature" key={f.title}>
              <span className="feature-icon">
                <Icon name={f.icon} size={18} />
              </span>
              <h3>{f.title}</h3>
              <p>{f.body}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="section" id="how">
        <div className="section-head">
          <span className="eyebrow">How it works</span>
          <h2>Three steps to a real plan</h2>
        </div>
        <div className="steps">
          {[
            {
              n: "01",
              title: "Drop in a channel",
              body: "Paste a URL, @handle or channel ID. PerfectIQ pulls the stats, the catalogue and the signal in them.",
            },
            {
              n: "02",
              title: "Find the gap",
              body: "Keywords, competitors and trends tell you where demand exists and where the competition is soft.",
            },
            {
              n: "03",
              title: "Package and publish",
              body: "Score the title, description and tags before you hit publish, then track how the upload performs.",
            },
          ].map((s) => (
            <article className="step" key={s.n}>
              <span>{s.n}</span>
              <h3>{s.title}</h3>
              <p>{s.body}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="auth-band" aria-labelledby="auth-heading">
        <div>
          <span className="eyebrow">Install first, account optional</span>
          <h2 id="auth-heading">Pairing is per device, and never required.</h2>
          <p>Download and install first. If this deployment enables accounts, sign in with an email magic link and generate one pairing code per device. Each code expires after ten minutes, pairs a single device, and does not replace the codes for your other devices.</p>
        </div>
        <div className="auth-band-actions">
          <a className="btn btn-primary" href="#/install">Choose your browser</a>
          <a className="btn btn-ghost" href="#/account">Account and pairing</a>
          <small>Pairing only appears after the website's Supabase project and pairing function are configured and deployed. The panels, watchlist and alerts work without an account either way.</small>
        </div>
      </section>

      <section className="section" id="pricing">
        <div className="section-head">
          <span className="eyebrow">Pricing</span>
          <h2>Free PerfectIQ tools. No upgrade or paywall.</h2>
          <p>Local analysis and planning have no PerfectIQ usage cap. Live third-party services keep their own quotas and billing.</p>
        </div>
        <div className="plans">
          {PLANS.map((p) => (
            <article className={`plan ${p.featured ? "featured" : ""}`} key={p.name}>
              {p.featured && <span className="plan-tag">Free forever</span>}
              <h3>{p.name}</h3>
              <div className="plan-price">
                <strong>{p.price}</strong>
                <span>{p.per}</span>
              </div>
              <p className="plan-blurb">{p.blurb}</p>
              <ul>
                {p.features.map((f) => (
                  <li key={f}>
                    <Icon name="check" size={14} /> {f}
                  </li>
                ))}
              </ul>
              <a className={`btn ${p.featured ? "btn-primary" : "btn-ghost"} btn-block`} href="#/download">
                {p.cta} <Icon name="download" size={14} />
              </a>
            </article>
          ))}
        </div>
      </section>

      <section className="cta-band">
        <div>
          <h2>The next upload is the one that compounds.</h2>
          <p>Open the studio and score your channel in under a minute.</p>
        </div>
        <button className="btn btn-primary btn-lg" type="button" onClick={onOpen}>
          Open PerfectIQ <Icon name="external" size={16} />
        </button>
      </section>

      <footer className="site-footer">
        <div className="brand small">
          <Logo />
        </div>
        <p>
          An independent YouTube analytics studio. Not affiliated with YouTube or Google. Metrics
          are estimates derived from public data.
        </p>
      </footer>
    </div>
  );
}
