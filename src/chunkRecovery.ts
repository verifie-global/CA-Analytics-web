const reloadKey = "ca-analytics:chunk-reload";
const cooldownMs = 60_000;

export function isChunkFailure(error: unknown) {
  return error instanceof Error &&
    /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Unable to preload CSS for/i.test(error.message);
}

// Reload the current route to get the new deployment's asset names.
// Keep the guard across startup because the same lazy route may fail again.
export function recoverChunk(error: unknown, reload = () => location.reload()) {
  if (!isChunkFailure(error) || !navigator.onLine) return;
  try {
    const now = Date.now();
    const last = Number(sessionStorage.getItem(reloadKey));
    if (last && now - last < cooldownMs) return;
    sessionStorage.setItem(reloadKey, String(now));
  } catch {
    // Without a persistent guard, only offer a manual retry.
    return;
  }
  reload();
}

export function handleStaffLoadError(error: unknown) {
  if (!isChunkFailure(error)) throw error;
  const message = document.createElement("p");
  message.setAttribute("role", "alert");
  message.textContent = "This page couldn’t load. Check your connection and try again.";
  const retry = document.createElement("button");
  retry.textContent = "Reload page";
  retry.onclick = () => location.reload();
  document.getElementById("root")!.replaceChildren(message, retry);
  recoverChunk(error);
}
