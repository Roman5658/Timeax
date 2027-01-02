// Smooth scrolling only for same-page anchor links (#features,
// #production-shifts, ...). The global CSS `scroll-behavior:smooth`
// also animated every programmatic scroll and fought the user's own
// touch gesture, so the page felt held for a couple of seconds.
// Anchor clicks keep their glide here; everything else is instant
// unless the caller explicitly asks for smooth.
let installed = false;

export function installSmoothAnchorScroll() {
  if (installed || typeof document === "undefined") return;
  installed = true;
  document.addEventListener("click", (event) => {
    if (event.defaultPrevented || event.button !== 0) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const target = event.target instanceof Element
      ? event.target.closest<HTMLAnchorElement>('a[href^="#"]')
      : null;
    if (!target) return;
    const hash = target.getAttribute("href") ?? "";
    if (hash.length < 2) return;
    let id = hash.slice(1);
    try { id = decodeURIComponent(id); } catch { /* keep raw id */ }
    const destination = document.getElementById(id);
    if (!destination) return;
    event.preventDefault();
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    destination.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" });
    // Keep the URL hash shareable without a second native jump.
    window.history.pushState(null, "", hash);
  });
}
