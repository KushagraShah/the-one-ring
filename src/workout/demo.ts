import type { Exercise } from './ExerciseLibrary'
import type { Backup } from './backup'
import type { Workout, WorkoutExercise } from './WorkoutSession'
import type { ExerciseClassification } from './classification'
import type { Rotation } from './rotations'

type Day = { id?: string; name: string; subtitle: string; exercises: Exercise[] }

// Authored fictional demo metadata only. Unknown names stay unclassified.
const demoTaxonomy: Record<string, ExerciseClassification> = {
  'Chest press': { kind: 'strength', muscle: 'Chest', secondaryMuscles: ['Triceps', 'Shoulders'], familyId: 'demo-chest-press', familyName: 'Chest press', equipment: 'Basic machine', sessions: ['Push'], roles: ['Anchor'] },
  'Independent-arm chest press': { kind: 'strength', muscle: 'Chest', secondaryMuscles: ['Triceps', 'Shoulders'], familyId: 'demo-chest-press', familyName: 'Chest press', equipment: 'Fancy machine', sessions: ['Push'], roles: ['Anchor'] },
  'Chest fly': { kind: 'strength', muscle: 'Chest', familyId: 'demo-chest-fly', familyName: 'Chest fly', equipment: 'Basic machine', sessions: ['Push'], roles: ['Isolation'] },
  'Shoulder press': { kind: 'strength', muscle: 'Shoulders', secondaryMuscles: ['Triceps'], familyId: 'demo-shoulder-press', familyName: 'Shoulder press', equipment: 'Basic machine', sessions: ['Push'], roles: ['Anchor'] },
  'Lateral raises': { kind: 'strength', muscle: 'Shoulders', familyId: 'demo-lateral-raise', familyName: 'Lateral raise', equipment: 'Dumbbells', sessions: ['Push', 'Accessories'], roles: ['Accessory', 'Isolation'] },
  'Seated row': { kind: 'strength', muscle: 'Back', secondaryMuscles: ['Biceps'], familyId: 'demo-row', familyName: 'Row', equipment: 'Basic machine', sessions: ['Pull'], roles: ['Anchor'] },
  'Seated cable row': { kind: 'strength', muscle: 'Back', secondaryMuscles: ['Biceps'], familyId: 'demo-row', familyName: 'Row', equipment: 'Cable machine', sessions: ['Pull'], roles: ['Anchor'] },
  'Bicep curls': { kind: 'strength', muscle: 'Biceps', secondaryMuscles: ['Forearms'], familyId: 'demo-biceps-curl', familyName: 'Biceps curl', equipment: 'Dumbbells', sessions: ['Pull', 'Accessories'], roles: ['Accessory', 'Isolation'] },
  'Seated machine curl': { kind: 'strength', muscle: 'Biceps', secondaryMuscles: ['Forearms'], familyId: 'demo-biceps-curl', familyName: 'Biceps curl', equipment: 'Fancy machine', sessions: ['Pull', 'Accessories'], roles: ['Accessory', 'Isolation'] },
  'Hammer curls': { kind: 'strength', muscle: 'Biceps', secondaryMuscles: ['Forearms'], familyId: 'demo-hammer-curl', familyName: 'Hammer curl', equipment: 'Dumbbells', sessions: ['Pull', 'Accessories'], roles: ['Accessory'] },
  'Tricep pushdown': { kind: 'strength', muscle: 'Triceps', familyId: 'demo-pushdown', familyName: 'Triceps pushdown', equipment: 'Cable machine', sessions: ['Push', 'Accessories'], roles: ['Isolation'] },
  'Leg press': { kind: 'strength', muscle: 'Legs', secondaryMuscles: ['Glutes'], familyId: 'demo-leg-press', familyName: 'Leg press', equipment: 'Basic machine', sessions: ['Legs'], roles: ['Anchor'] },
  'Incline treadmill walk': { kind: 'cardio', familyId: 'demo-treadmill-walk', familyName: 'Treadmill walk', equipment: 'Treadmill', sessions: ['Accessories'], roles: ['Accessory'] },
}

const demoRelatedVariants = [
  { base: 'Chest press', exercise: { name: 'Independent-arm chest press', equipment: 'Independent-arm chest press machine', sets: '', kind: 'strength' as const } },
  { base: 'Seated row', exercise: { name: 'Seated cable row', equipment: 'Seated cable row station', sets: '', kind: 'strength' as const } },
  { base: 'Bicep curls', exercise: { name: 'Seated machine curl', equipment: 'Seated curl machine', sets: '', kind: 'strength' as const } },
]

/** Isolated, fictional history; identities are shared with this demo's library and routine. */
export function demoWorkoutBackup(source: Day[], today = new Date()): Backup {
  const library: Exercise[] = []
  const identify = (exercise: Exercise): Exercise => {
    let existing = library.find(item => item.name === exercise.name)
    if (!existing) { existing = { ...exercise, id: exercise.id || crypto.randomUUID(), kind: exercise.kind || (demoTaxonomy[exercise.name]?.kind === 'cardio' ? 'cardio' : 'strength'), classification: exercise.classification ?? (Object.prototype.hasOwnProperty.call(demoTaxonomy, exercise.name) ? demoTaxonomy[exercise.name] : undefined) }; library.push(existing) }
    return existing
  }
  const days = source.map(day => ({ ...day, id: crypto.randomUUID(), exercises: day.exercises.map(exercise => ({ ...identify(exercise), routineSlotId: crypto.randomUUID() })) }))
  for (const exercise of source.flatMap(day => day.exercises)) for (const name of exercise.alternatives || []) identify({ name, equipment: '', sets: '' })
  for (const variant of demoRelatedVariants) if (library.some(exercise => exercise.name === variant.base)) identify(variant.exercise)
  const workouts: Workout[] = Array.from({ length: 16 }, (_, index) => {
    const day = days[[0, 1, 3, 2][index % 4]]
    const at = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1 - index * 4, 12)
    const exercises: WorkoutExercise[] = day.exercises.slice(0, 3).map((exercise, position) => {
      const weight = [30, 20, 25][position] + Math.max(0, 3 - Math.floor(index / 4)) * 2.5
      return { id: crypto.randomUUID(), name: exercise.name, exerciseId: exercise.id, equipmentSnapshot: exercise.equipment, sessionSlotId: exercise.routineSlotId, source: 'planned', sets: [12, 10, 8].map(reps => ({ weight: String(weight), reps: String(reps), done: true })), skipped: false, note: index === 0 && position === 0 ? 'Example workout note.' : undefined }
    })
    if (day.name === 'Accessories') {
      const treadmill = day.exercises.find(exercise => /treadmill/i.test(exercise.name))
      if (treadmill) exercises.push({ id: crypto.randomUUID(), name: treadmill.name, exerciseId: treadmill.id, equipmentSnapshot: treadmill.equipment, sessionSlotId: treadmill.routineSlotId, source: 'planned', sets: [], skipped: false, cardio: { duration: String(20 + index % 3 * 5), speed: '5', incline: '8', done: true } })
    }
    return { id: crypto.randomUUID(), day: day.name, dayId: day.id, date: at.toISOString(), routineId: 'initial', routineName: 'My routine', exercises }
  })
  const rotations: Rotation[] = []
  const base = library.find(exercise => exercise.name === 'Chest press')
  const variant = library.find(exercise => exercise.name === 'Independent-arm chest press')
  const push = days.find(day => day.name === 'Push')
  if (base?.id && variant?.id && push) {
    const cycle: Rotation = { id: 'demo-press-cycle', name: 'Chest press variants', primaryDay: push.name, complementDay: '', days: [push.name], options: [base.id, variant.id], lastPrimaryId: base.id, remainingIds: [variant.id] }
    rotations.push(cycle)
    // Three authored selector events: one complete pass, then the first choice of this pass.
    const sessions = workouts.filter(workout => workout.dayId === push.id).slice(0, 3)
    sessions.forEach((workout, index) => {
      const chosen = index === 1 ? variant : base
      const result = workout.exercises.find(exercise => exercise.exerciseId === base.id)
      if (!result) return
      Object.assign(result, { name: chosen.name, exerciseId: chosen.id, equipmentSnapshot: chosen.equipment, source: 'cycle', cycleSelectionId: cycle.id, cycleSelectionAt: workout.date })
      workout.plan = workout.exercises.map(exercise => ({ slotId: exercise.sessionSlotId!, name: exercise.name, exerciseId: exercise.exerciseId, equipment: exercise.equipmentSnapshot || '', ...(exercise === result ? { cycleId: cycle.id, cycleName: cycle.name } : {}) }))
    })
  }
  const completed = ['Push']
  const latestPush = workouts.find(workout => workout.day === 'Push')
  const cycleHistory = latestPush ? [{ id: 'demo-completed-push', at: latestPush.date, type: 'completed' as const, day: 'Push', workoutId: latestPush.id, routineName: 'My routine', daysSnapshot: days.map(day => ({ id: day.id, name: day.name })), completedBefore: [], skippedBefore: [] }] : []
  return { version: 3, data: { completed, workouts, session: null }, warmupItems: [], days, library, routines: { active: 'initial', routines: [{ id: 'initial', name: 'My routine', days, completed, rotations, cycleHistory }] } }
}

export function seedDemoWorkouts(storage: Storage, source: Day[], today?: Date) {
  const snapshot = demoWorkoutBackup(source, today)
  const key = 'one-ring-demo-v1'
  storage.setItem(key, JSON.stringify(snapshot.data))
  storage.setItem(`${key}-routine`, JSON.stringify(snapshot.days))
  storage.setItem(`${key}-library`, JSON.stringify(snapshot.library))
  storage.setItem(`${key}-routine-book`, JSON.stringify(snapshot.routines))
  storage.setItem(`${key}-warmups`, JSON.stringify(snapshot.warmupItems))
}
