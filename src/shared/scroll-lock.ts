// One shared counter for body scroll locks. Dialogs, legal sheets and
// drawers used to save/restore document.body.style.overflow each on
// their own: closing them out of order could restore "hidden" and
// leave the page unscrollable until reload. Now the first lock saves
// the original overflow, nested locks only count, and the last
// release restores it — order of closing no longer matters.
let locks = 0;
let savedOverflow = "";

export function lockBodyScroll(): () => void {
  if (typeof document === "undefined") return () => {};
  if (locks === 0) {
    savedOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
  }
  locks += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    locks = Math.max(0, locks - 1);
    if (locks === 0) document.body.style.overflow = savedOverflow;
  };
}
