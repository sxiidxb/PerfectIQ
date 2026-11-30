import type { ReactNode } from "react";
import { Logo } from "./Logo";

export function PublicLayout({
  children,
  active,
}: {
  children: ReactNode;
  active:
    | "download"
    | "install"
    | "account"
    | "connect"
    | "help"
    | "privacy"
    | "changelog"
    | "share";
}) {
  return (
    <div className="site public-page">
      <header className="site-nav">
        <a className="brand" href="#/home" aria-label="PerfectIQ home"><Logo /></a>
        <nav className="site-nav-links" aria-label="PerfectIQ">
          <a className={active === "download" ? "active" : ""} href="#/download">Download</a>
          <a className={active === "install" ? "active" : ""} href="#/install">Install</a>
          <a className={active === "help" ? "active" : ""} href="#/help">Help</a>
          <a href="#/dashboard">Studio</a>
          <a className={active === "account" || active === "connect" ? "active" : ""} href="#/account">Account</a>
        </nav>
        <a className="btn btn-primary" href="#/download">Get PerfectIQ</a>
      </header>
      <main>{children}</main>
      <footer className="site-footer">
        <div className="brand small"><Logo /></div>
        <nav className="site-footer-links" aria-label="PerfectIQ information">
          <a className={active === "changelog" ? "active" : ""} href="#/changelog">Changelog</a>
          <a className={active === "privacy" ? "active" : ""} href="#/privacy">Privacy</a>
          <a className={active === "help" ? "active" : ""} href="#/help">Help</a>
        </nav>
        <p>Independent YouTube analytics. Not affiliated with YouTube or Google.</p>
      </footer>
    </div>
  );
}
