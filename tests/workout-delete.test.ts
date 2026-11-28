import { test } from 'node:test'
import assert from 'node:assert/strict'
import { deletionBlock, recheckDeletion } from '../src/workout/deleteExercise'

test('deletion fails closed for references, ambiguity and busy workspace', () => {
  const target = { id: 'a', name: 'Press', equipment: '', sets: '' }
  const book = { routines: [{ name: 'Routine', days: [{ name: 'Day', exercises: [] as typeof target[] }], rotations: [] }] }
  assert.equal(deletionBlock(target, [target], book, false), null)
  assert.match(deletionBlock(target, [target], book, true)!, /workout/)
  assert.match(deletionBlock(target, [target, { ...target }], book, false)!, /identity/)
  assert.match(deletionBlock(target, [target], { routines: [{ ...book.routines[0], days: [{ name: 'Day', exercises: [target] }] }] }, false)!, /Routine \/ Day/)
  assert.match(deletionBlock(target, [target], { routines: [{ ...book.routines[0], days: [{ name: 'Day', exercises: [{ ...target, id: '' }] }] }] }, false)!, /Routine \/ Day/)
  assert.match(deletionBlock(target, [target], { routines: [{ ...book.routines[0], rotations: [{ id: 'c', name: 'Cycle', primaryDay: '', complementDay: '', options: ['a'] }] }] }, false)!, /cycle Cycle/)
  assert.match(deletionBlock(target, [target], { routines: [{ ...book.routines[0], days: [{ name: 'Day', exercises: [{ ...target, id: 'b', alternatives: ['Press'] }] }] }] }, false)!, /Routine \/ Day/)
  assert.match(deletionBlock(target, [target], { routines: [{ ...book.routines[0], name: 'Inactive', days: [{ name: 'Other', exercises: [{ ...target, id: 'b', alternatives: [' press '] }] }] }] }, false)!, /Inactive \/ Other/)
  assert.match(deletionBlock(target, [target], { routines: [{ ...book.routines[0], rotations: [{ id: 'c', name: 'Cycle', primaryDay: '', complementDay: '', options: ['b'], remainingIds: ['a'] }] }] }, false)!, /cycle Cycle/)
  assert.match(deletionBlock(target, [target], { routines: [{ ...book.routines[0], days: [{ name: 'Day', exercises: [{ ...target, id: 'b', plannedName: 'Press' }] }] }] }, false)!, /Routine \/ Day/)
  assert.match(deletionBlock(target, [target], { routines: [{ ...book.routines[0], days: null as never }] }, false)!, /cannot be verified/)
})

test('confirmation rechecks references, readiness and the original workspace', () => {
  const target = { id: 'a', name: 'Press', equipment: '', sets: '' }
  const state = { library: [target], book: { routines: [{ name: 'Routine', days: [{ name: 'Day', exercises: [] as typeof target[] }] }] }, busy: false }
  const baseline = JSON.stringify(state)
  assert.equal(recheckDeletion(baseline, target.id, state), null)
  assert.match(recheckDeletion(baseline, target.id, { ...state, busy: true })!, /workout/)
  assert.match(recheckDeletion(baseline, target.id, { ...state, book: { routines: [{ name: 'Routine', days: [{ name: 'Day', exercises: [target] }] }] } })!, /Routine \/ Day/)
  assert.match(recheckDeletion(baseline, target.id, { ...state, library: [{ ...target, note: 'Changed' }] })!, /changed while confirming/)
  assert.match(recheckDeletion(baseline, target.id, { ...state, library: [] })!, /no longer available/)
})
