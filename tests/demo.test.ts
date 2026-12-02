import { test } from 'node:test'
import assert from 'node:assert/strict'
import { demoHabitData } from '../src/habits/demo'
import { eligible, localDate, parseHabits } from '../src/habits/model'
import { demoWorkoutBackup, seedDemoWorkouts } from '../src/workout/demo'
import { memoryStorage } from '../src/workout/online'
import { parseBackup } from '../src/workout/backup'
import { recentPerformances } from '../src/workout/sessionLogic'
import { sampleDays } from '../src/workout/sampleDays'
import { recordedCycleSelections } from '../src/workout/cycleSelections'
import { advanceRotations, remainingRotationOptions } from '../src/workout/rotations'

const exercise = (name: string) => ({ name, equipment: 'Example machine', sets: '' })
const days = [
  { name: 'Push', subtitle: '', exercises: [exercise('Press'), exercise('Fly'), exercise('Raise')] },
  { name: 'Pull', subtitle: '', exercises: [exercise('Row'), exercise('Pulldown'), exercise('Curl')] },
  { name: 'Accessories', subtitle: '', exercises: [exercise('Crunch'), exercise('Extension'), exercise('Curl'), exercise('Treadmill')] },
  { name: 'Legs', subtitle: '', exercises: [exercise('Leg press'), exercise('Leg extension'), exercise('Squat')] },
]
const today = new Date(2026, 10, 8, 12)

test('demo workout history is valid, relative, and linked to exact library identities', () => {
  const backup = demoWorkoutBackup(days, today)
  assert.deepEqual(parseBackup(JSON.stringify(backup)), JSON.parse(JSON.stringify(backup)))
  assert.ok(backup.data.workouts.length >= 8)
  assert.ok(backup.data.workouts.every(workout => new Date(workout.date).getTime() < today.getTime()))
  const press = backup.library!.find(item => item.name === 'Press')!
  assert.ok(recentPerformances(backup.data.workouts, press).length >= 3)
  assert.ok(backup.data.workouts.some(workout => workout.exercises.some(item => item.cardio?.done)))
  const storage = memoryStorage(); seedDemoWorkouts(storage, days, today)
  assert.ok(storage.getItem('one-ring-demo-v1'))
  assert.equal(storage.getItem('one-ring-user-demo'), null)
})

test('demo habit history is valid, eligible, varied and not in the future', () => {
  const data = demoHabitData(today)
  assert.deepEqual(parseHabits(JSON.stringify(data)), data)
  assert.equal(data.habits.length, 3)
  assert.deepEqual(new Set(data.habits.map(habit => habit.schedules[0].kind)), new Set(['fixed', 'flexible']))
  assert.deepEqual(new Set(data.entries.map(entry => entry.outcome)), new Set(['done', 'partial', 'missed', 'skipped']))
  assert.ok(data.entries.every(entry => entry.date <= localDate(today) && eligible(data.habits.find(habit => habit.id === entry.habitId)!, entry.date)))
  assert.ok(data.entries.some(entry => entry.date === localDate(today)))
})

test('demo exercise cycle definitions, current coverage and authored history share exact identities', () => {
  const backup = demoWorkoutBackup(sampleDays, today)
  assert.deepEqual(parseBackup(JSON.stringify(backup)), JSON.parse(JSON.stringify(backup)))
  const routine = backup.routines!.routines[0]
  const cycle = routine.rotations![0]
  const events = recordedCycleSelections(backup.data.workouts).sort((a, b) => a.at.localeCompare(b.at))
  assert.equal(events.length, 3)
  assert.deepEqual(events.map(event => event.exerciseId), [cycle.options[0], cycle.options[1], cycle.options[0]])
  assert.deepEqual(remainingRotationOptions(cycle), [cycle.options[1]])
  for (const event of events) {
    const session = backup.data.workouts.find(workout => workout.id === event.workoutId)!
    const result = session.exercises.find(result => result.id === event.resultId)!
    assert.equal(result.exerciseId, event.exerciseId)
    assert.equal(session.routineId, routine.id)
    assert.ok(cycle.days!.includes(session.day))
    assert.equal(result.cycleSelectionAt, session.date)
    assert.equal(session.plan!.find(item => item.slotId === result.sessionSlotId)?.cycleId, cycle.id)
  }
  const chosen = backup.library!.find(exercise => exercise.id === cycle.options[1])!
  const completed = { ...chosen, rotationGroupId: cycle.id, cycleSelectionId: cycle.id }
  assert.deepEqual(advanceRotations([cycle], [completed], [chosen.name])[0].remainingIds, cycle.options, 'finishing the due choice starts a fresh pass')
  assert.equal(advanceRotations([cycle], [completed], [])[0], cycle, 'unfinished or cancelled selection does not advance')
  assert.equal(advanceRotations([cycle], [{ ...chosen, rotationGroupId: cycle.id }], [chosen.name])[0], cycle, 'a normal replacement cannot advance coverage')
})

test('recipe demo is valid, fresh, synthetic and self-contained', async () => {
  const { demoRecipes } = await import('../src/recipes/demo')
  const { parseRecipeData, recipeView } = await import('../src/recipes/model')
  const a = demoRecipes(), b = demoRecipes()
  assert.deepEqual(parseRecipeData(JSON.stringify(a)), a)
  assert.notDeepEqual(a.recipes.map(r => r.id), b.recipes.map(r => r.id))
  const ready = a.recipes.filter(r => !a.meta[r.id]?.idea && !a.meta[r.id]?.archived)
  assert.ok(ready.filter(r => a.meta[r.id].rotation).length >= 2)
  assert.ok(ready.filter(r => !a.meta[r.id].rotation).length >= 2)
  assert.ok(ready.every(r => recipeView(r).ingredients.length && recipeView(r).steps.length && !recipeView(r).macros))
  assert.ok(a.recipes.some(r => a.meta[r.id]?.idea))
  assert.ok(a.recipes.some(r => a.meta[r.id]?.archived))
  assert.ok(ready.some(r => !a.meta[r.id].cuisines?.length))
  a.recipes[0].markdown = 'changed'
  assert.notEqual(b.recipes[0].markdown, 'changed')
})
