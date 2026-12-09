// Gruppentour bei gesperrtem Bildschirm (1.12.): die Web-App schläft dann, ihr 5-s-Abgleich (app/src/lib/groups.ts) steht – die anderen sahen
// einen nach 30 s grau, nach 3 min gar nicht mehr. Die Hülle schickt deshalb im Hintergrund selbst Position + Strecke auf der Tour (alle 15 s)
// per RPC group_live (supabase/schema.sql) mit einem Schlüssel je Tour (kein Anmelde-Token, das liefe nach 1 h ab). Vorn sendet die Web-App.
// Lange Touren (6.12.): Einstellung auch in einer Datei – beendet das System die App im Hintergrund (Speicher) und startet sie nur für die
// Ortung neu, war sie weg und es wurde nichts mehr gesendet. Der Schlüssel gilt 2 Tage (schema.sql), danach lehnt die DB still ab.
import { File, Paths } from 'expo-file-system';
import { guideAlong } from './guide';
import type { Loc } from './location';

type Cfg = { url: string; anon: string; key: string; group: string };
const file = new File(Paths.document, 'group-live.json');
let cfg: Cfg | null = (() => {
  try {
    return file.exists ? (JSON.parse(file.textSync()) as Cfg) : null;
  } catch {
    return null;
  }
})();
let lastSent = 0;
let busy = false;

function keep(c: Cfg | null) {
  try {
    if (!c) {
      if (file.exists) file.delete();
      return;
    }
    if (!file.exists) file.create();
    file.write(JSON.stringify(c));
  } catch {
    /* bleibt im Speicher */
  }
}

/** {type:'groupLive', url, anon, key, group} von der Seite; key null = Gruppentour vorbei */
export function setGroupLive(m: Record<string, unknown>) {
  const ok = typeof m.key === 'string' && typeof m.url === 'string' && typeof m.anon === 'string' && typeof m.group === 'string';
  cfg = ok ? { url: m.url as string, anon: m.anon as string, key: m.key as string, group: m.group as string } : null;
  keep(cfg);
  lastSent = 0;
}

export function clearGroupLive() {
  cfg = null;
  keep(null);
}

/** Neuester Punkt im Hintergrund – höchstens alle 15 s, bricht nach 10 s ab (Funkloch). */
export async function groupLiveBackground(l: Loc) {
  const c = cfg;
  if (!c || busy || l.timestamp - lastSent < 15_000) return;
  busy = true;
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 10_000);
  try {
    const speed = l.coords.speed != null && l.coords.speed >= 0 ? l.coords.speed : null;
    const res = await fetch(`${c.url}/rest/v1/rpc/group_live`, {
      method: 'POST',
      headers: { apikey: c.anon, Authorization: `Bearer ${c.anon}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ k: c.key, lat: l.coords.latitude, lng: l.coords.longitude, speed, along: guideAlong(c.group), at: new Date(l.timestamp).toISOString() }),
      signal: abort.signal,
    });
    if (res.ok) lastSent = l.timestamp;
  } catch {
    // kein Netz: nächster Punkt versucht es wieder
  } finally {
    clearTimeout(timer);
    busy = false;
  }
}
