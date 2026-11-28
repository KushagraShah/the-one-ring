import type { SaveStatus } from './online'

/** Workspace acknowledgement is not a per-routine receipt. */
export function routineSaveLabel(demo: boolean, state: SaveStatus, storeState: SaveStatus | undefined, localPending: boolean): string {
  if (demo) return 'Demo only · resets on refresh'
  if (state === 'error' || state === 'conflict' || storeState === 'error' || storeState === 'conflict') return 'Workspace save needs attention'
  if (state === 'saving' || storeState === 'saving' || localPending) return 'Confirmed locally · saving workspace'
  return 'Workout workspace saved'
}
