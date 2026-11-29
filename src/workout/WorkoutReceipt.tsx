import type { Workout } from './WorkoutSession'
import { formatWorkoutDate } from './workoutDates'
import { receiptComparison } from './receiptComparison'

type Props = {
  workout: Workout
  workouts: Workout[]
  outcome: string
  workspaceLabel: string
  onReview: () => void
  onReturn: () => void
  returnLabel: string
}

export function WorkoutReceipt({ workout, workouts, outcome, workspaceLabel, onReview, onReturn, returnLabel }: Props) {
  const recorded = workout.exercises.filter(item => !item.skipped && (item.sets.length > 0 || item.cardio?.done))
  const skipped = workout.exercises.filter(item => item.skipped).length
  const unfinished = workout.exercises.length - recorded.length - skipped
  const strength = recorded.filter(item => !item.cardio)
  const cardio = recorded.filter(item => item.cardio?.done)
  const durations = cardio.map(item => Number(item.cardio!.duration))
  const minutes = durations.every(value => Number.isFinite(value) && value > 0) ? durations.reduce((sum, value) => sum + value, 0) : null
  const comparison = receiptComparison(workout, workouts)
  return <section className="latest-review workout-receipt">
    <h1>{recorded.length ? 'Workout recorded' : skipped && !unfinished ? 'Workout skipped' : 'Workout closed'}</h1>
    <p>{workout.routineName ? `${workout.routineName} · ` : ''}{workout.day} · {formatWorkoutDate(workout.date)}</p>
    <section className="receipt-results" aria-labelledby="receipt-results-heading">
      <h2 id="receipt-results-heading">Results</h2>
      <p>{recorded.length} recorded exercises · {strength.reduce((sum, item) => sum + item.sets.length, 0)} strength sets</p>
      {(skipped > 0 || unfinished > 0) && <p>{skipped} skipped · {unfinished} unfinished</p>}
      {cardio.length > 0 && <p>{cardio.length} cardio {cardio.length === 1 ? 'log' : 'logs'}{minutes === null ? '' : ` · ${Number(minutes.toFixed(2))} min recorded`}</p>}
      {comparison ? <div className="receipt-comparison"><h2>Compared with your last {workout.day} workout</h2><p>Same exercise variants, order, weights and set counts.</p><ul>{comparison.map((item, index) => <li key={index}>{item.name}: {item.difference > 0 ? '+' : ''}{item.difference} total reps</li>)}</ul></div> : <p className="receipt-neutral">No directly comparable previous workout.</p>}
    </section>
    <h2>Cycle</h2><p>{outcome}</p>
    <h2>Workspace status</h2><p role="status">{workspaceLabel}</p>
    <div className="receipt-actions"><button className="primary" onClick={onReview}>Review workout</button><button className="outline-button" onClick={onReturn}>{returnLabel}</button></div>
  </section>
}
