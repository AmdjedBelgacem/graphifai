export function initialsOf(user: { displayName?: string | null; email?: string | null } | null | undefined): string {
  const fromName = user?.displayName
    ?.split(" ")
    .map((n) => n[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
  return fromName || user?.email?.charAt(0)?.toUpperCase() || "U";
}

/** Opens the command palette (listened for by FloatingActions). */
export function openCommandPalette() {
  window.dispatchEvent(new Event("graphifai:command"));
}
