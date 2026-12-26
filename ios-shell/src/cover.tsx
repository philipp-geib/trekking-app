// Startbild der App: Berg mit Logo vom Öffnen an, bis die Seite ihr eigenes (gleiches) Startbild zeigt – vorher stand so lange nur eine Farbfläche da
// (Nutzer 26.12.). Die Seite schickt ihr Bild in der eigenen Farbe, hell bzw. dunkel ({type:'cover', key, night, data}, app/src/lib/shellCover.ts);
// die App merkt es sich fürs nächste Öffnen. Vor dem ersten Mal: mitgeliefertes Bild (assets/cover.png, app/scripts/berg/huelle.js).
import { File, Paths } from 'expo-file-system';
import React from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { nextCovers, pickCover, type Covers } from './coverRules';

const memo = new File(Paths.document, 'covers.json');
const read = (): Covers => {
  try {
    return memo.exists ? (JSON.parse(memo.textSync()) as Covers) : {};
  } catch {
    return {};
  }
};
/** nur eigene, einfache Dateinamen im Dokumente-Ordner */
const fileOf = (name: string) => new File(Paths.document, name);

export function saveCover(m: Record<string, unknown>) {
  const head = 'data:image/png;base64,';
  if (typeof m.key !== 'string' || typeof m.data !== 'string' || !m.data.startsWith(head) || m.data.length > 6_000_000) return;
  try {
    const name = `cover-${Date.now()}.png`;
    fileOf(name).write(m.data.slice(head.length), { encoding: 'base64' });
    const { covers, drop } = nextCovers(read(), m.key, m.night === true, name);
    memo.write(JSON.stringify(covers));
    for (const f of drop) {
      const old = fileOf(f);
      if (old.exists) old.delete();
    }
  } catch {
    // kein Platz o. Ä. → beim nächsten Öffnen das alte Bild bzw. die Farbe
  }
}

/** Bild für diesen Start (einmal beim Öffnen) */
export function startCover(auto: boolean, dark: boolean, bg?: string) {
  try {
    const f = pickCover(read(), auto, dark, bg);
    if (!f) return null;
    if (f === 'default') return require('../assets/cover.png') as number;
    const file = fileOf(f);
    return file.exists ? { uri: file.uri } : null;
  } catch {
    return null;
  }
}

/** `top`/oben bündig wie das Startbild der Seite; nimmt keine Tipps an */
export function Cover({ source, color }: { source: ReturnType<typeof startCover>; color: string }) {
  if (!source) return null;
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: color }]}>
      <Image source={source} style={StyleSheet.absoluteFill} resizeMode="cover" fadeDuration={0} />
    </View>
  );
}
