// Mitteilungen der Seite (Nachricht, Einladung zur Tour, Freundschaftsanfrage …) als echte Mitteilung + Zahl am App-Symbol.
// Die WebView kennt weder Notification noch setAppBadge. iPhone: Zahl direkt am Symbol; Android: Punkt/Zahl zeigt der Launcher
// nach den offenen Mitteilungen (setNumber). Antippen öffnet trekking://open?to=<url>.
import { requireOptionalNativeModule } from 'expo';

type Mod = { show: (id: string, title: string, body: string, url: string) => Promise<boolean>; badge: (n: number) => Promise<boolean> };
const mod = requireOptionalNativeModule<Mod>('InboxNote');

export function showInboxNote(id: string, title: string, body: string, url: string) {
  return mod ? mod.show(id, title, body, url).catch(() => false) : Promise.resolve(false);
}

export function setInboxBadge(n: number) {
  return mod ? mod.badge(Math.max(0, Math.round(n))).catch(() => false) : Promise.resolve(false);
}
