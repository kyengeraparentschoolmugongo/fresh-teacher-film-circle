import { useLayoutEffect } from "react";
import { createFileRoute, Outlet, useRouterState } from "@tanstack/react-router";
import { Navbar } from "@/components/freshflix/Navbar";
import { ScrollToTop } from "@/components/freshflix/ScrollToTop";
import { ThemeProvider } from "@/components/freshflix/ThemeProvider";
import { ADSENSE_BOOTSTRAP } from "@/lib/freshflix/adsense";

export const Route = createFileRoute("/freshflix")({
  staticData: { sitemap: false },
  head: () => ({
    scripts: [{ children: ADSENSE_BOOTSTRAP }],
    meta: [
      { name: "theme-color", content: "#171719" },
      { name: "application-name", content: "Freshflix" },
      { name: "apple-mobile-web-app-title", content: "Freshflix" },
      { name: "author", content: "Freshflix" },
    ],
    links: [
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      { rel: "preconnect", href: "https://image.tmdb.org" },
      { rel: "stylesheet", href: "https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,600;12..96,800&family=Manrope:wght@400;500;600;700&display=swap" },
    ],
  }),
  component: FreshflixLayout,
});

// Library pages leave their own captured stylesheets in <head> after client-side
// navigation; switch them off while Entertainment is open so they cannot restyle it.
function isLibraryOnlySheet(href: string) {
  if (/^https?:/.test(href)) return false;
  const file = (href.split("?")[0] ?? "").split("/").pop() ?? "";
  return !file.startsWith("styles");
}

function useIsolateFromLibraryStyles() {
  useLayoutEffect(() => {
    const muted = new Map<HTMLLinkElement, string | null>();
    const scan = () => {
      document.head.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]').forEach((link) => {
        if (link.media === "not all" || !isLibraryOnlySheet(link.getAttribute("href") ?? "")) return;
        if (!muted.has(link)) muted.set(link, link.getAttribute("media"));
        link.media = "not all";
      });
    };
    scan();
    const observer = new MutationObserver(scan);
    observer.observe(document.head, { childList: true, subtree: true, attributes: true, attributeFilter: ["media"] });
    return () => {
      observer.disconnect();
      muted.forEach((media, link) => {
        if (media === null) link.removeAttribute("media");
        else link.media = media;
      });
    };
  }, []);
}

function FreshflixLayout() {
  useIsolateFromLibraryStyles();
  return (
    <ThemeProvider>
      <RouteProgress />
      <Navbar />
      <main>
        <Outlet />
      </main>
      <ScrollToTop />
    </ThemeProvider>
  );
}

function RouteProgress() {
  const loading = useRouterState({ select: (s) => s.isLoading });
  return loading ? <div className="ff-route-progress" role="progressbar" aria-label="Loading page" /> : null;
}
