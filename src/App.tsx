import { useCallback, useEffect, useState } from "react";
import { Icon } from "./components/icons";
import { Logo } from "./components/Logo";
import { Avatar, Badge, Spinner } from "./components/ui";
import { useStudio } from "./lib/studio";
import { isExtension } from "./lib/api";
import Home from "./pages/Home";
import Dashboard from "./pages/Dashboard";
import Videos from "./pages/Videos";
import Watchlist from "./pages/Watchlist";
import Thumbnails from "./pages/Thumbnails";
import Dna from "./pages/Dna";
import Fit from "./pages/Fit";
import Keywords from "./pages/Keywords";
import SeoStudio from "./pages/SeoStudio";
import Competitors from "./pages/Competitors";
import Trends from "./pages/Trends";
import Ideas from "./pages/Ideas";
import Coach from "./pages/Coach";
import Shorts from "./pages/Shorts";
import DownloadPage from "./pages/Download";
import InstallPage from "./pages/Install";
import AccountPage from "./pages/Account";
import HelpPage from "./pages/Help";
import PrivacyPage from "./pages/Privacy";
import ChangelogPage from "./pages/Changelog";
import ShareReportPage from "./pages/ShareReport";
import { isBrowserId, type BrowserId } from "./lib/downloads";

const ROUTES = [
  { id: "dashboard", label: "Dashboard", icon: "dashboard" },
  { id: "videos", label: "Videos", icon: "video" },
  { id: "watchlist", label: "Watchlist", icon: "eye" },
  { id: "coach", label: "AI Coach", icon: "spark" },
  { id: "shorts", label: "Shorts scorecard", icon: "video" },
  { id: "thumbnails", label: "AI thumbnails", icon: "image" },
  { id: "fit", label: "Creator Fit", icon: "target" },
  { id: "dna", label: "Title DNA", icon: "dna" },
  { id: "keywords", label: "Keyword research", icon: "search" },
  { id: "seo", label: "SEO studio", icon: "seo" },
  { id: "competitors", label: "Competitors", icon: "competitors" },
  { id: "trends", label: "Trends", icon: "trends" },
  { id: "ideas", label: "Idea engine", icon: "ideas" },
] as const;

type RouteId =
  | (typeof ROUTES)[number]["id"]
  | "home"
  | "download"
  | "install"
  | "account"
  | "connect"
  | "help"
  | "privacy"
  | "changelog"
  | `install:${BrowserId}`
  | `share:${string}`;

function currentRoute(): RouteId {
  const raw = window.location.hash.replace(/^#\/?/, "").split("?")[0];
  if (!raw) return isExtension ? "dashboard" : "home";
  if (raw === "home") return "home";
  if (
    raw === "download" ||
    raw === "install" ||
    raw === "account" ||
    raw === "connect" ||
    raw === "help" ||
    raw === "privacy" ||
    raw === "changelog"
  ) {
    return raw;
  }
  if (raw.startsWith("install/")) {
    const browser = raw.slice("install/".length);
    return isBrowserId(browser) ? `install:${browser}` : "install";
  }
  if (raw.startsWith("share/")) return `share:${raw.slice("share/".length)}`;
  return (ROUTES.find((r) => r.id === raw)?.id ?? (isExtension ? "dashboard" : "home")) as RouteId;
}

export default function App() {
  const [route, setRoute] = useState<RouteId>(currentRoute);
  const [navOpen, setNavOpen] = useState(false);
  const [search, setSearch] = useState("");
  const { status, channel, query, setQuery, loading } = useStudio();

  useEffect(() => {
    const onHash = () => {
      setRoute(currentRoute());
      setNavOpen(false);
      window.scrollTo({ top: 0 });
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const navigate = useCallback((id: string) => {
    window.location.hash = `#/${id}`;
  }, []);

  if (route === "home") {
    return <Home onOpen={() => navigate("dashboard")} />;
  }
  if (route === "download") return <DownloadPage />;
  if (route === "install") return <InstallPage />;
  if (route.startsWith("install:")) return <InstallPage browser={route.slice("install:".length) as BrowserId} />;
  if (route === "account") return <AccountPage />;
  if (route === "connect") return <AccountPage connect />;
  if (route === "help") return <HelpPage />;
  if (route === "privacy") return <PrivacyPage />;
  if (route === "changelog") return <ChangelogPage />;
  if (route.startsWith("share:")) return <ShareReportPage code={route.slice("share:".length)} />;

  const page = (() => {
    switch (route) {
      case "videos":
        return <Videos />;
      case "watchlist":
        return <Watchlist />;
      case "coach":
        return <Coach />;
      case "shorts":
        return <Shorts />;
      case "thumbnails":
        return <Thumbnails />;
      case "dna":
        return <Dna />;
      case "fit":
        return <Fit />;
      case "keywords":
        return <Keywords />;
      case "seo":
        return <SeoStudio />;
      case "competitors":
        return <Competitors />;
      case "trends":
        return <Trends />;
      case "ideas":
        return <Ideas />;
      default:
        return <Dashboard />;
    }
  })();

  return (
    <div className={`app ${navOpen ? "nav-open" : ""}`}>
      <aside className="sidebar">
        <a className="brand" href="#/home" aria-label="PerfectIQ home">
          <Logo />
        </a>

        <nav className="nav">
          <p className="nav-label">Studio</p>
          {ROUTES.map((r) => (
            <button
              key={r.id}
              type="button"
              className={`nav-item ${route === r.id ? "active" : ""}`}
              onClick={() => navigate(r.id)}
            >
              <Icon name={r.icon} size={17} />
              <span>{r.label}</span>
            </button>
          ))}
        </nav>

        <div className="sidebar-foot">
          {channel ? (
            <button
              type="button"
              className="channel-chip"
              onClick={() => navigate("dashboard")}
              title={channel.title}
            >
              <Avatar name={channel.title} src={channel.thumbnail} size={32} />
              <span className="channel-chip-text">
                <strong>{channel.title}</strong>
                <small>{channel.handle || "channel"}</small>
              </span>
            </button>
          ) : (
            <div className="channel-chip muted">
              <span className="channel-chip-text">
                <strong>No channel</strong>
                <small>Search above</small>
              </span>
            </div>
          )}
          <div className="mode-card">
            <div className="mode-row">
              <Badge tone={status?.mode === "live" ? "good" : "violet"} dot>
                {status?.mode === "live" ? "Live data" : "Demo data"}
              </Badge>
              {loading && <Spinner size={12} />}
            </div>
            <p>
              {status?.mode === "live"
                ? "Connected to the YouTube Data API."
                : isExtension
                ? "Sample data. Add your YouTube API key for live data."
                : "Sample data. Add YOUTUBE_API_KEY to .env for live YouTube data."}
            </p>
            {isExtension && !status?.hasKey && (
              <button
                type="button"
                className="btn btn-ghost btn-sm mode-key-btn"
                onClick={() => chrome.runtime.openOptionsPage()}
              >
                <Icon name="seo" size={13} /> Add API key
              </button>
            )}
          </div>
        </div>
      </aside>

      <div className="main">
        <header className="topbar">
          <button
            type="button"
            className="icon-btn menu-btn"
            onClick={() => setNavOpen((v) => !v)}
            aria-label="Toggle navigation"
          >
            <Icon name="menu" size={18} />
          </button>

          <form
            className="search"
            onSubmit={(e) => {
              e.preventDefault();
              if (!search.trim()) return;
              setQuery(search);
              setSearch("");
              navigate("dashboard");
            }}
          >
            <Icon name="search" size={16} />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search a channel, @handle or YouTube URL"
              aria-label="Search a channel"
            />
            <button type="submit" className="search-submit">
              Analyze
            </button>
          </form>

          <div className="topbar-right">
            <span className="topbar-current" title={query}>
              {query}
            </span>
            <a className="btn btn-ghost btn-sm" href="#/home">
              <Icon name="home" size={14} /> About
            </a>
            {!isExtension && (
              <>
                <a className="btn btn-ghost btn-sm" href="#/download">
                  <Icon name="download" size={14} /> Download
                </a>
                <a className="btn btn-ghost btn-sm" href="#/account">
                  <Icon name="users" size={14} /> Account
                </a>
              </>
            )}
          </div>
        </header>

        <main className="content">{page}</main>
      </div>
    </div>
  );
}
