import { useRef, useState } from "react";
import { Link, useLocation } from "@tanstack/react-router";
import { Search } from "lucide-react";
import { ThemeToggle } from "./ThemeToggle";
import { NavigationDrawer } from "./NavigationDrawer";
import { Wordmark } from "./Wordmark";
import { QuickSearch } from "./QuickSearch";

export function Navbar() {
  const [searchOpen, setSearchOpen] = useState(false);
  const searchTrigger = useRef<HTMLButtonElement>(null);
  const onSearchPage = useLocation({ select: (location) => location.pathname === "/freshflix/search" });
  return (
    <header className="glass-bar fixed inset-x-0 top-0 z-50">
      <nav className="mx-auto flex h-16 items-center justify-between px-5 sm:px-10">
        <div className="flex min-w-0 items-center gap-2 sm:gap-3">
          <NavigationDrawer />
          <Link to="/freshflix" aria-label="FRESHFLIX home" className="flex min-w-0 items-center"><Wordmark /></Link>
        </div>
        <div className="flex items-center gap-1 text-sm">
          <button
            ref={searchTrigger}
            type="button"
            aria-label="Search"
            aria-haspopup="dialog"
            aria-expanded={searchOpen}
            aria-keyshortcuts="Meta+K Control+K /"
            className={`nav-pill ${onSearchPage ? "nav-pill-active" : ""}`}
            onClick={() => setSearchOpen(true)}
          >
            <Search className="h-4 w-4" /><span className="hidden sm:inline">Search</span>
          </button>
          <ThemeToggle />
        </div>
      </nav>
      <QuickSearch open={searchOpen} onOpenChange={setSearchOpen} triggerRef={searchTrigger} />
    </header>
  );
}
