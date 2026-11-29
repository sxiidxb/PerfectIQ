import type { ReactNode } from "react";
import { Logo } from "./Logo";

export function PublicLayout({
  children,
  active,
}: {
  children: ReactNode;
  active: "download" | "install" | "account" | "connect";
}) {
  return (
    <div className="site public-page">
      <header className="site-nav">
        <a className="brand" href="#/home" aria-label="PerfectIQ home"><Logo /></a>
        <nav className="site-nav-links" aria-label="PerfectIQ">
          <a href="#/download">Download</a>
          <a href="#/install">Install</a>
          <a className={active === "account" || active === "connect" ? "active" : ""} href="#/account">Account</a>
        </nav>
        <a className="btn btn-primary" href="#/download">Get PerfectIQ</a>
      </header>
      <main>{children}</main>
      <footer className="site-footer">
        <div className="brand small"><Logo /></div>
        <p>Independent YouTube analytics. Not affiliated with YouTube or Google.</p>
      </footer>
    </div>
  );
}
