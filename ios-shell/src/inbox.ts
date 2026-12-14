// Mitteilungen der Seite ({type:'note'}) und Zahl der ungelesenen ({type:'badge'}) → modules/inbox-note.
// Android 13+: Erlaubnis für Mitteilungen erst fragen, wenn wirklich eine kommt (iPhone fragt das Modul selbst).
import { PermissionsAndroid, Platform } from 'react-native';
import { setInboxBadge, showInboxNote } from '../modules/inbox-note';

const ask = Platform.OS === 'android' && Number(Platform.Version) >= 33;

export async function inboxNote(m: Record<string, unknown>) {
  if (typeof m.id !== 'string' || typeof m.title !== 'string') return;
  if (ask) await PermissionsAndroid.request('android.permission.POST_NOTIFICATIONS').catch(() => undefined);
  void showInboxNote(m.id, m.title, typeof m.body === 'string' ? m.body : '', typeof m.url === 'string' ? m.url : '/');
}

export function inboxBadge(n: unknown) {
  if (typeof n === 'number' && Number.isFinite(n)) void setInboxBadge(n);
}
