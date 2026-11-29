export type WorkoutLoadState = 'loading' | 'failed' | 'ready'

type DepartureHandle = { canSignOut: () => boolean; canUpdate: () => boolean }

/** Only an initial load failure with no mounted workspace can bypass its save guard. */
export function canDepartWorkout(handle: DepartureHandle | null, loadState: WorkoutLoadState, action: 'signOut' | 'update'): boolean {
  if (handle) return action === 'update' ? handle.canUpdate() : handle.canSignOut()
  return loadState === 'failed'
}
