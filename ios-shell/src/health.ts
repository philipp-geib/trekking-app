// Health Connect für die Seite: {type:'health', op, id, …} → window.__trekkingHealth(id, Ergebnis | null).
// op: status → { state, granted } · ask (kinds) → { state, granted } · workouts/heart/recovery (from, to in ms) → Rohwerte des Moduls.
import { healthConnect, type HealthKind } from '../modules/health-connect';

export const healthOk = () => !!healthConnect;

const KINDS: HealthKind[] = ['exercise', 'route', 'hr', 'sleep', 'restHr', 'hrv'];
const MONTH = 31 * 24 * 3600 * 1000;

export async function health(m: Record<string, unknown>): Promise<unknown> {
  const h = healthConnect;
  if (!h) return null;
  const state = h.state();
  const from = Number(m.from), to = Number(m.to);
  // ohne eigenes Verlaufs-Recht gibt Health Connect nur die letzten 30 Tage heraus
  const range = Number.isFinite(from) && Number.isFinite(to) && to > from && to - from <= MONTH;
  switch (m.op) {
    case 'status':
      return { state, granted: state === 'ok' ? await h.granted() : [] };
    case 'ask': {
      const kinds = Array.isArray(m.kinds) ? KINDS.filter((k) => (m.kinds as unknown[]).includes(k)) : [];
      return { state, granted: state === 'ok' ? await h.ask(kinds) : [] };
    }
    case 'workouts':
      return state === 'ok' && range ? h.workouts(from, to) : null;
    case 'heart':
      return state === 'ok' && range ? h.heart(from, to) : null;
    case 'recovery':
      return state === 'ok' && range ? h.recovery(from, to) : null;
    default:
      return null;
  }
}
