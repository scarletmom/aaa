// The workspace this tab works in. Each tab keeps its own (sessionStorage), so switching in one tab never
// sends another tab's saves to a different project; a new tab opens the last one picked (localStorage).
const KEY = "studio:workspace";
export const DEFAULT_WORKSPACE = "default";

function read() {
  try {
    return sessionStorage.getItem(KEY) || localStorage.getItem(KEY) || DEFAULT_WORKSPACE;
  } catch {
    return DEFAULT_WORKSPACE;
  }
}

let currentId = read();

export const workspaceId = () => currentId;

/** Keeps the id the server actually used, e.g. the default after the picked workspace was removed. */
export function rememberWorkspace(id) {
  currentId = id || DEFAULT_WORKSPACE;
  try {
    sessionStorage.setItem(KEY, currentId);
    localStorage.setItem(KEY, currentId);
  } catch {}
}

/** Reloads the page in another workspace, so no list or form from the old one stays on screen. */
export function switchWorkspace(id, to = "/content") {
  rememberWorkspace(id);
  window.location.assign(to);
}

// Media saved by workflows is served at /media/… for the default workspace and /ws/<id>/media/… for others.
export const isPrivateMediaUrl = (url) => /^\/(?:ws\/[^/]+\/)?media\//.test(String(url || ""));
