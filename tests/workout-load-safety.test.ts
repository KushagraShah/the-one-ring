import { test } from 'node:test'
import assert from 'node:assert/strict'
import { canDepartWorkout, type WorkoutLoadState } from '../src/workout/loadSafety'

test('sign-out and update require a confirmed initial failure when no workout handle exists', () => {
  for (const action of ['signOut', 'update'] as const) {
    assert.equal(canDepartWorkout(null, 'loading', action), false)
    assert.equal(canDepartWorkout(null, 'failed', action), true)
    // Starting a retry revokes the exception, including before a handle mounts.
    assert.equal(canDepartWorkout(null, 'loading', action), false)
    assert.equal(canDepartWorkout(null, 'ready', action), false)
  }
})

test('a mounted workout always retains its live draft and pending-save guards', () => {
  let ready = false
  const handle = { canSignOut: () => ready, canUpdate: () => ready }
  for (const state of ['loading', 'failed', 'ready'] satisfies WorkoutLoadState[]) {
    for (const action of ['signOut', 'update'] as const) {
      assert.equal(canDepartWorkout(handle, state, action), false)
      ready = true
      assert.equal(canDepartWorkout(handle, state, action), true)
      ready = false
      assert.equal(canDepartWorkout(handle, state, action), false)
    }
  }
})

test('the loaded workout update screen guard remains stricter than sign-out', () => {
  const editingScreen = { canSignOut: () => true, canUpdate: () => false }
  assert.equal(canDepartWorkout(editingScreen, 'ready', 'signOut'), true)
  assert.equal(canDepartWorkout(editingScreen, 'ready', 'update'), false)
})
