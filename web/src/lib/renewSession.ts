import { ApiError } from './api';
import { refreshAccount } from './auth';
import { moveOwnComments } from './comments';
import { clearSession, getSession, saveSession } from './session';

let running: Promise<void> | null = null;
let tellSignedOut: (reason: string) => void = () => {};

/** `listener` hears why the server ended this device's session, when it says (another device took its place). */
export function onSignedOutElsewhere(listener: (reason: string) => void) {
  tellSignedOut = listener;
  return () => { tellSignedOut = () => {}; };
}

async function renew() {
  const session = getSession();
  if (!session) return;
  // Nothing to do if the visitor signed out or into another account while this was in flight.
  const current = () => getSession()?.token === session.token;
  try {
    const account = await refreshAccount(session);
    if (!current()) return;
    moveOwnComments(session.id, account.id);
    saveSession(account);
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 401 || !current()) return;
    clearSession();
    if (error.code === 'device_limit') tellSignedOut(error.message);
  }
}

/** Gets the session's current role, token and ad-free pass from the server. Never rejects; calls meanwhile share one request. */
export function renewSession(): Promise<void> {
  running ||= renew().finally(() => { running = null; });
  return running;
}
