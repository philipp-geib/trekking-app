// Welches Startbild zeigt die App, bis die Seite steht? (rein, Test: app/src/lib/__tests__/shellCover.test.ts)
/** von der Seite geschickte Bilder je Tag/Nacht (Dateiname), `key` = Farben, für die sie gelten, `night` = zuletzt gezeigt */
export type Covers = { key?: string; day?: string; night?: string; last?: 'day' | 'night' };

/** Neues Bild einsortieren; andere Farbe → das Gegenstück gilt nicht mehr. `drop` = Dateien, die weg können */
export function nextCovers(c: Covers, key: string, night: boolean, file: string): { covers: Covers; drop: string[] } {
  const same = c.key === key, slot = night ? 'night' : 'day', other = night ? 'day' : 'night';
  const keep = same ? c[other] : undefined;
  const covers: Covers = { key, last: slot, [slot]: file, ...(keep ? { [other]: keep } : {}) };
  return { covers, drop: [c.day, c.night].filter((f): f is string => !!f && f !== file && f !== keep) };
}

/** Datei fürs Startbild, 'default' = mitgeliefertes Bild, null = nur Farbe. `auto` = Hell/Dunkel folgt dem Gerät (`dark`), sonst gilt der letzte Stand.
 *  `bg` = gemerkter Hintergrund einer eigenen Farbe: ohne eigenes Bild lieber die Farbe als der Berg im falschen Ton. */
export function pickCover(c: Covers, auto: boolean, dark: boolean, bg?: string): string | 'default' | null {
  const want = auto && c.day && c.night ? (dark ? 'night' : 'day') : c.last;
  const file = want && c[want];
  if (file) return file;
  return !bg || bg.toLowerCase() === '#0f6d68' ? 'default' : null;
}
