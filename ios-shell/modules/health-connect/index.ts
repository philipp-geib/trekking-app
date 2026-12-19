// Android: Health Connect lesen (modules/health-connect) – Trainings, Schlaf, Ruhepuls, HRV aus den Uhren-Apps. iPhone/alte Apps: nichts.
import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';

export type HealthKind = 'exercise' | 'route' | 'hr' | 'sleep' | 'restHr' | 'hrv';
type HealthConnect = {
  state: () => 'ok' | 'update' | 'missing';
  granted: () => Promise<HealthKind[]>;
  ask: (kinds: HealthKind[]) => Promise<HealthKind[]>;
  workouts: (from: number, to: number) => Promise<unknown[]>;
  heart: (from: number, to: number) => Promise<[number, number][]>;
  recovery: (from: number, to: number) => Promise<unknown>;
};
export const healthConnect = Platform.OS === 'android' ? requireOptionalNativeModule<HealthConnect>('HealthConnect') : null;
