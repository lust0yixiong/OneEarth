import { accountSignal, accountTab, accountLocal } from "../domain/account-runtime";

export function getSession(key: string) {
  try { return accountTab().getItem(key); } catch { return null; }
}
export function setSession(key: string, value: string) {
  if (accountSignal.aborted) return;
  try { accountTab().setItem(key, value); } catch { /* Browsing is available when optional local persistence fails. */ }
}

// The current tab keeps its own edits. Reopening a saved study in another tab
// may restore its last draft, but never an access key or a material payload.
export function readStudyValue(key: string) {
  const tab = getSession(key);
  if (tab !== null) return tab;
  try { return accountLocal().getItem(key); } catch { return null; }
}

export function writeStudyValue(key: string, value: string, durable = true) {
  if (accountSignal.aborted) return false;
  let tab = false;
  try { accountTab().setItem(key, value); tab = true; } catch { /* Try the browser copy. */ }
  if (!durable) return tab;
  try {
    accountLocal().setItem(key, value);
    if (!tab) {
      // Reads prefer this tab. Retire only its stale value, and only after the
      // durable write succeeded. Never discard the last copy on a quota error.
      const current = accountTab();
      const previous = current.getItem(key);
      if (previous !== null && previous !== value) current.removeItem(key);
    }
    return true;
  } catch { return false; }
}
