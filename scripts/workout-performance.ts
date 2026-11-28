/** Local synthetic measurements only. Run with Node 24: node --import tsx scripts/workout-performance.ts */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync } from 'node:fs'
import { cpus, loadavg, totalmem } from 'node:os'
import { performance } from 'node:perf_hooks'
import { parseArgs } from 'node:util'
import { parseBackup, type Backup } from '../src/workout/backup'
import { recentPerformances } from '../src/workout/sessionLogic'
import { serializeWorkspace, workspaceDocuments } from '../src/workout/workspace'
import type { Exercise } from '../src/workout/ExerciseLibrary'
import { sampleDays } from '../src/workout/sampleDays'

const { values } = parseArgs({ options: {
  browser: { type: 'boolean', default: false },
  url: { type: 'string', default: 'http://127.0.1.1:4180' },
  fixture: { type: 'string' },
  warmups: { type: 'string' },
  samples: { type: 'string' },
  help: { type: 'boolean', default: false },
} })
if (values.help) {
  console.log('node --import tsx scripts/workout-performance.ts [--fixture small|typical|stress] [--warmups N] [--samples N] [--browser --url http://127.0.1.1:4180]\nDefaults: Node 5 warmups/30 samples; browser 1 warmup/5 samples.')
  process.exit(0)
}
if (Number(process.versions.node.split('.')[0]) < 24) throw new Error('Node 24+ required')
const warmups = Number(values.warmups ?? (values.browser ? '1' : '5'))
const samples = Number(values.samples ?? (values.browser ? '5' : '30'))
assert(Number.isSafeInteger(warmups) && warmups >= 0, 'warmups must be a nonnegative integer')
assert(Number.isSafeInteger(samples) && samples > 0, 'samples must be a positive integer')
const sizes = [
  { name: 'small', workouts: 20, exercises: 4, library: 20, cachedBudget: 1, projectionBudget: 2 },
  { name: 'typical', workouts: 500, exercises: 6, library: 100, cachedBudget: 2, projectionBudget: 20 },
  { name: 'stress', workouts: 5000, exercises: 8, library: 300, cachedBudget: 5, projectionBudget: 200 },
]
const selected = sizes.filter(size => !values.fixture || size.name === values.fixture)
assert(selected.length, 'unknown fixture')
const cutoff = new Date('2026-01-02T12:00:00.000Z')
const owner = '10000000-0000-4000-8000-000000000001'
const operation = '10000000-0000-4000-8000-000000000002'
const uuid = (namespace: number, index: number) => `${namespace.toString(16).padStart(8, '0')}-0000-4000-8000-${index.toString(16).padStart(12, '0')}`

function fixture(size: typeof sizes[number]): Backup {
  const library: Exercise[] = Array.from({ length: size.library }, (_, index) => ({
    id: uuid(2, index), name: `Synthetic exercise ${index + 1}`, equipment: 'Machine', sets: '3 × 8–12', kind: 'strength',
  }))
  const days = [{ id: uuid(3, 0), name: 'Synthetic day', subtitle: 'Performance fixture', exercises: library.slice(0, size.exercises) }]
  const routine = { id: uuid(4, 0), name: 'Synthetic routine', days, completed: [], skippedDays: [] }
  const start = Date.UTC(2020, 0, 1), end = Date.UTC(2025, 11, 31, 12)
  const workouts = Array.from({ length: size.workouts }, (_, index) => ({
    id: uuid(5, index), day: days[0].name,
    date: new Date(start + Math.floor((end - start) * index / (size.workouts - 1))).toISOString(),
    exercises: Array.from({ length: size.exercises }, (_, offset) => {
      const exercise = library[(index * size.exercises + offset) % size.library]
      return { id: uuid(6, index * size.exercises + offset), name: exercise.name, exerciseId: exercise.id, equipmentSnapshot: exercise.equipment, source: 'planned', skipped: false,
        sets: Array.from({ length: 3 }, (_, set) => ({ weight: String(20 + index % 60), reps: String(8 + set), done: true })) }
    }),
  }))
  // Ascending history deliberately exercises the real ordering path. Parsing is outside timed queries.
  return parseBackup(JSON.stringify({ version: 2, data: { completed: [], skippedDays: [], workouts, session: null },
    warmupItems: [], days, library, routines: { active: routine.id, routines: [routine] } }))
}

function summary(times: number[]) {
  const sorted = [...times].sort((a, b) => a - b)
  const percentile = (p: number) => sorted[Math.max(0, Math.ceil(p * sorted.length) - 1)]
  return { p50Ms: percentile(.5), p95Ms: percentile(.95), minMs: sorted[0], maxMs: sorted.at(-1)!, samplesMs: times }
}

function measure<T>(prepare: () => T, run: (input: T) => unknown) {
  const times: number[] = []
  for (let index = -warmups; index < samples; index++) {
    const input = prepare()
    const started = performance.now()
    run(input)
    const elapsed = performance.now() - started
    if (index >= 0) times.push(elapsed)
  }
  return summary(times)
}

function nodeMeasurements(size: typeof sizes[number]) {
  const backup = fixture(size), workouts = backup.data.workouts, target = backup.library![0]
  const backupText = JSON.stringify(backup)
  const documents = workspaceDocuments(backup), serialized = JSON.stringify(documents)
  assert.equal(serializeWorkspace(backup), serialized, 'production serialization must preserve exact output')
  const rpcBody = JSON.stringify({ p_owner: owner, p_revision: 1, p_operation: operation, p_documents: documents })
  const expected = recentPerformances(workouts, target, Infinity, false, cutoff)
  assert(expected.length > 0)
  assert.deepEqual(recentPerformances([...workouts], target, Infinity, false, cutoff), expected)
  const backupParse = measure(() => backupText, text => parseBackup(text))
  // New array identity invalidates the cache; copying the array is outside the timed region.
  const recentFresh = measure(() => [...workouts], input => recentPerformances(input, target, Infinity, false, cutoff))
  const recentCached = measure(() => workouts, input => recentPerformances(input, target, Infinity, false, cutoff))
  // Populate at a later cutoff, then move backward to invalidate on the same immutable array.
  const recentCutoffInvalidation = measure(() => {
    const input = [...workouts]
    recentPerformances(input, target, Infinity, false, new Date(cutoff.getTime() + 1000))
    return input
  }, input => recentPerformances(input, target, Infinity, false, cutoff))
  const projectionSerialize = measure(() => backup, input => JSON.stringify(workspaceDocuments(input)))
  const productionSerialize = measure(() => backup, input => serializeWorkspace(input))
  const requestParse = measure(() => serialized, text => JSON.parse(text))
  const rpcSerialize = measure(() => documents, input => JSON.stringify({ p_owner: owner, p_revision: 1, p_operation: operation, p_documents: input }))
  return { fixture: size, counts: { workouts: workouts.length, exercises: size.workouts * size.exercises,
    sets: size.workouts * size.exercises * 3, library: backup.library!.length, documents: documents.length, matches: expected.length },
    bytes: { compactBackup: Buffer.byteLength(backupText), compactDocuments: Buffer.byteLength(serialized), compactRpcRequest: Buffer.byteLength(rpcBody),
      exceedsSqlGuardLowerBound: Buffer.byteLength(serialized) > 10_000_000 },
    metrics: { backupParse, recentFresh, recentCached, recentCutoffInvalidation, projectionSerialize, productionSerialize, requestParse, rpcSerialize },
    budgets: { recentCached: { p95Ms: size.cachedBudget, pass: recentCached.p95Ms <= size.cachedBudget },
      projectionSerialize: { p95Ms: size.projectionBudget, pass: projectionSerialize.p95Ms <= size.projectionBudget },
      productionSerialize: { p95Ms: size.projectionBudget, pass: productionSerialize.p95Ms <= size.projectionBudget } } }
}

async function browserMeasurements() {
  // The caller serves the mock-configured production bundle after the browser suite finishes.
  const base = new URL(values.url!)
  assert(['127.0.0.1', '127.0.1.1', 'localhost', '[::1]'].includes(base.hostname), 'browser URL must be loopback')
  const { chromium, expect } = await import('@playwright/test')
  const { createHistorySelectors, occurrenceKey } = await import('../src/workout/historySelectors')
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined })
  const results: unknown[] = []
  const domCounts: { scenario: string; initialView: number[]; session: number[]; trends: number[]; evidence: number[] }[] = []
  try {
    // Demo is measured separately; synthetic fixtures use a local fake account and intercepted RPCs.
    for (const scenario of [{ name: 'demo', size: null }, ...selected.map(size => ({ name: size.name, size }))]) {
      const homeTimes: number[] = [], sessionTimes: number[] = [], typingTimes: number[] = []
      const snapshots: unknown[] = []
      const dom = { scenario: scenario.name, initialView: [] as number[], session: [] as number[], trends: [] as number[], evidence: [] as number[] }
      const pointCounts: number[] = [], vertexCounts: number[] = [], evidenceRows: number[] = [], historyRows: number[] = []
      const source = scenario.size ? fixture(scenario.size) : null
      const chartTarget = source?.library![0] ?? sampleDays[0].exercises[0]
      const targetLibrary = source?.library ?? sampleDays.flatMap(day => day.exercises)
      assert.equal(targetLibrary.filter(item => item.name === chartTarget.name && item.equipment === chartTarget.equipment).length, 1,
        'chart target must be unique in the fixture model by name and equipment')
      const targetOccurrences = source ? new Set(createHistorySelectors().raw(source.data.workouts)
        .filter(record => record.exercise.exerciseId === chartTarget.id).map(record => occurrenceKey(record.ref))) : null
      const documents = source ? workspaceDocuments(source) : null
      for (let index = -warmups; index < samples; index++) {
        const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' })
        try {
          const page = await context.newPage()
          page.setDefaultTimeout(30_000)
          const pageErrors: string[] = []
          page.on('pageerror', error => pageErrors.push(error.message))
          let revision = 1, records = documents
          // Abort every nonlocal origin except the explicitly mocked backend.
          await page.route('**/*', async route => {
            const url = new URL(route.request().url())
            if (url.origin === base.origin) return route.continue()
            if (url.origin !== 'https://mock.invalid') return route.abort('blockedbyclient')
            const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
            if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
            let body: unknown
            if (url.pathname === '/auth/v1/user') body = { id: owner, email: 'perf@example.invalid', aud: 'authenticated', role: 'authenticated', user_metadata: {} }
            else if (url.pathname.endsWith('/tor_online_workout_read')) body = { revision, documents: records }
            else if (url.pathname.endsWith('/tor_online_workout_write')) {
              const input = route.request().postDataJSON()
              assert.equal(input.p_revision, revision)
              records = input.p_documents
              body = { status: 'ok', revision: ++revision }
            } else if (/\/tor_online_(habit|recipe)_read$/.test(url.pathname)) body = { revision: 0, data: null }
            else if (/\/tor_online_(habit|recipe)_write$/.test(url.pathname)) body = { status: 'ok', revision: route.request().postDataJSON().p_revision + 1 }
            else throw new Error(`Unexpected mock RPC: ${url.pathname}`)
            return route.fulfill({ status: 200, contentType: 'application/json', headers, body: JSON.stringify(body) })
          })
          if (scenario.size) await page.addInitScript(id => {
            const user = { id, email: 'perf@example.invalid', aud: 'authenticated', role: 'authenticated', user_metadata: {} }
            localStorage.setItem('sb-mock-auth-token', JSON.stringify({ access_token: 'fake-perf-token', refresh_token: 'fake-perf-refresh',
              token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user }))
          }, owner)
          const started = performance.now()
          await page.goto(base.href)
          if (!scenario.size) await page.getByRole('button', { name: 'Explore the demo', exact: true }).click()
          await page.locator('.app-strip:visible').getByRole('button', { name: 'Workouts', exact: true }).click()
          const start = page.getByRole('button', { name: 'Start workout', exact: true })
          await expect(start).toBeEnabled()
          const homeElapsed = performance.now() - started
          const initialView = await page.evaluate(() => {
            const memory = (performance as unknown as { memory?: { usedJSHeapSize: number; totalJSHeapSize: number } }).memory
            return { domElements: document.querySelectorAll('*').length,
              visibleElements: [...document.querySelectorAll('*')].filter(element => element.getClientRects().length > 0).length,
              heap: memory ? { usedBytes: memory.usedJSHeapSize, totalBytes: memory.totalJSHeapSize } : null }
          })
          const sessionStarted = performance.now()
          await start.click()
          const input = page.getByLabel('Reps', { exact: true }).first()
          await expect(input).toBeEditable()
          const sessionElapsed = performance.now() - sessionStarted
          const originalReps = await input.inputValue()
          await input.focus()
          // Real keyboard events; measure from each input event to the second rAF.
          // This spans a rendering opportunity, not a physical display or official INP measurement.
          await page.evaluate(() => {
            const state = { paints: [] as number[] }
            ;(window as unknown as { workoutPerf: typeof state }).workoutPerf = state
            document.addEventListener('input', () => {
              const started = performance.now()
              requestAnimationFrame(() => requestAnimationFrame(() => state.paints.push(performance.now() - started)))
            }, true)
          })
          for (const key of ['1', '2', 'Backspace', 'Backspace']) {
            await page.keyboard.press(key)
            await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
          }
          const snapshot = await page.evaluate(() => {
            const memory = (performance as unknown as { memory?: { usedJSHeapSize: number; totalJSHeapSize: number } }).memory
            return { domElements: document.querySelectorAll('*').length,
              visibleElements: [...document.querySelectorAll('*')].filter(element => element.getClientRects().length > 0).length,
              heap: memory ? { usedBytes: memory.usedJSHeapSize, totalBytes: memory.totalJSHeapSize } : null,
              inputToRenderingOpportunityMs: (window as unknown as { workoutPerf: { paints: number[] } }).workoutPerf.paints }
          })
          assert.deepEqual(pageErrors, [], 'browser page errors')
          assert.equal(snapshot.inputToRenderingOpportunityMs.length, 4)
          await expect(input).toHaveValue(originalReps)
          await page.getByRole('button', { name: 'Activity', exact: true }).click()
          await expect(page.getByRole('heading', { name: 'Activity.' })).toBeVisible()
          await expect(page.getByRole('dialog', { name: 'Discard workout drafts?', exact: true })).toHaveCount(0)
          await page.locator('.exercise-progress').getByRole('button', { name: 'Choose an exercise', exact: true }).click()
          const picker = page.getByRole('dialog', { name: 'Choose an exercise', exact: true })
          await picker.getByRole('searchbox').fill(chartTarget.name)
          const choices = picker.locator('.picker-list .sheet-row')
          // Match the row's exercise name exactly, without accepting similarly named variants.
          await expect(choices.first()).toBeVisible()
          const exactChoices = await choices.evaluateAll((buttons, target) => buttons.flatMap((button, index) =>
            button.querySelector('span')?.firstChild?.textContent === target.name &&
              button.querySelector('small')?.textContent?.startsWith(`${target.equipment || 'No equipment specified'} ·`)
              ? [index] : []), { name: chartTarget.name, equipment: chartTarget.equipment })
          assert.equal(exactChoices.length, 1, 'chart exercise must be an unambiguous exact picker entry')
          await choices.nth(exactChoices[0]).click()
          const progress = page.getByRole('dialog', { name: chartTarget.name, exact: true })
          await expect(progress).toBeVisible()
          await progress.getByRole('button', { name: 'Trends', exact: true }).click()
          const chart = progress.locator('.exercise-progress-trends .progress-chart')
          await expect(chart.locator('svg')).toBeVisible()
          const chartSnapshot = await chart.evaluate(element => {
            const svg = element.querySelector('svg')!
            const memory = (performance as unknown as { memory?: { usedJSHeapSize: number; totalJSHeapSize: number } }).memory
            return { domElements: document.querySelectorAll('*').length,
              visibleElements: [...document.querySelectorAll('*')].filter(item => item.getClientRects().length > 0).length,
              chartElements: element.querySelectorAll('*').length, svgCount: element.querySelectorAll('svg').length,
              svgElements: svg.querySelectorAll('*').length, pointGroups: svg.querySelectorAll('g[data-occurrence]').length,
              occurrenceKeys: [...svg.querySelectorAll('g[data-occurrence]')].map(point => point.getAttribute('data-occurrence')),
              circles: svg.querySelectorAll('circle').length,
              polylineVertices: svg.querySelector('polyline')?.getAttribute('points')?.trim().split(/\s+/).filter(Boolean).length ?? 0,
              listItems: element.querySelectorAll('li').length,
              historyRows: document.querySelectorAll('.exercise-progress-detail .context-history > .review-exercise').length,
              unopenedEvidenceRows: element.querySelectorAll('table > tbody > tr').length,
              heap: memory ? { usedBytes: memory.usedJSHeapSize, totalBytes: memory.totalJSHeapSize } : null }
          })
          if (targetOccurrences) {
            assert(chartSnapshot.occurrenceKeys.length > 0, 'chart must contain fixture result references')
            assert(chartSnapshot.occurrenceKeys.every(key => key !== null && targetOccurrences.has(key)), 'every chart point must belong to the exact fixture variant')
          }
          await chart.getByRole('button', { name: /^View \d+ recorded values$/ }).click()
          const evidence = page.getByRole('dialog', { name: 'Weight: recorded values', exact: true })
          await expect(evidence).toBeVisible()
          const evidenceSnapshot = await evidence.evaluate(element => {
            const table = element.querySelector(':scope > .detail-dialog-body > table.result-table')!
            const memory = (performance as unknown as { memory?: { usedJSHeapSize: number; totalJSHeapSize: number } }).memory
            return { domElements: document.querySelectorAll('*').length,
              visibleElements: [...document.querySelectorAll('*')].filter(item => item.getClientRects().length > 0).length,
              evidenceElements: element.querySelectorAll('*').length, tableElements: table.querySelectorAll('*').length,
              pageRows: table.querySelectorAll(':scope > tbody > tr').length,
              allTableRows: table.querySelectorAll('tr').length,
              openResultLinks: table.querySelectorAll('[data-occurrence]').length,
              occurrenceKeys: [...table.querySelectorAll('[data-occurrence]')].map(link => link.getAttribute('data-occurrence')),
              pageLabel: [...element.querySelectorAll('span')].map(item => item.textContent).find(text => /^Page \d+ of \d+$/.test(text || '')) ?? null,
              heap: memory ? { usedBytes: memory.usedJSHeapSize, totalBytes: memory.totalJSHeapSize } : null }
          })
          if (targetOccurrences) {
            assert.equal(evidenceSnapshot.occurrenceKeys.length, evidenceSnapshot.pageRows)
            assert(evidenceSnapshot.occurrenceKeys.every(key => key !== null && targetOccurrences.has(key)), 'every evidence row must belong to the exact fixture variant')
          }
          assert.deepEqual(pageErrors, [], 'browser page errors after chart/evidence navigation')
          if (index >= 0) {
            homeTimes.push(homeElapsed); sessionTimes.push(sessionElapsed)
            typingTimes.push(...snapshot.inputToRenderingOpportunityMs)
            snapshots.push({ initialView, session: snapshot, chartTarget: { id: chartTarget.id ?? null, name: chartTarget.name, equipment: chartTarget.equipment,
              identityEvidence: targetOccurrences ? 'unique fixture picker entry plus exact chart/evidence occurrence references' : 'unique demo model/picker name and equipment; runtime variant UUID not read' }, trends: chartSnapshot, evidence: evidenceSnapshot })
            dom.initialView.push(initialView.domElements); dom.session.push(snapshot.domElements)
            dom.trends.push(chartSnapshot.domElements); dom.evidence.push(evidenceSnapshot.domElements)
            pointCounts.push(chartSnapshot.pointGroups); vertexCounts.push(chartSnapshot.polylineVertices)
            historyRows.push(chartSnapshot.historyRows); evidenceRows.push(evidenceSnapshot.pageRows)
          }
        } finally { await context.close() }
      }
      const initialUsableWorkoutView = summary(homeTimes), sessionUsable = summary(sessionTimes), inputToRenderingOpportunity = summary(typingTimes)
      domCounts.push(dom)
      results.push({ scenario: scenario.name, viewport: { width: 390, height: 844 },
        initialUsableWorkoutView, sessionUsable, inputToRenderingOpportunity, snapshots,
        budgets: { initialUsable: { p95Ms: 2000, pass: initialUsableWorkoutView.p95Ms <= 2000 },
          keyboardToSecondRaf: { p95Ms: 100, pass: inputToRenderingOpportunity.p95Ms <= 100 },
          chartPoints: { maxObserved: Math.max(...pointCounts), bound: 100, pass: pointCounts.every(count => count > 0 && count <= 100) },
          polylineVertices: { maxObserved: Math.max(...vertexCounts), bound: 100, pass: vertexCounts.every(count => count > 0 && count <= 100) },
          historyRows: { maxObserved: Math.max(...historyRows), bound: 10, pass: historyRows.every(count => count <= 10) },
          evidenceRows: { maxObserved: Math.max(...evidenceRows), bound: 20, pass: evidenceRows.every(count => count > 0 && count <= 20) } } })
    }
    const small = domCounts.find(row => row.scenario === 'small'), stress = domCounts.find(row => row.scenario === 'stress')
    const growth = small && stress ? Object.fromEntries((['initialView', 'session', 'trends', 'evidence'] as const).map(view => {
      const nodes = Math.max(...stress[view]) - Math.min(...small[view])
      return [view, { nodes, budgetNodes: 200, pass: nodes <= 200 }]
    })) : null
    return { browserVersion: browser.version(), results, domGrowthSmallToStress: growth,
      heapBudget: null, workload: '390×844 Chromium on desktop host; routine exercise counts 4/6/8; warm OS and mock-configured production preview; fresh browser contexts. No physical device, Safari or screen reader.' }
  } finally { await browser.close() }
}

const sourcePaths = values.browser
  ? [...readdirSync('src', { recursive: true }).map(path => `src/${path}`).filter(path => /\.(tsx?|css)$/.test(path)),
    ...readdirSync('dist', { recursive: true }).map(path => `dist/${path}`).filter(path => /\.(js|css|html)$/.test(path)),
    'index.html', 'vite.config.ts', 'package.json'].sort()
  : ['src/workout/sessionLogic.ts', 'src/workout/historySelectors.ts', 'src/workout/workspace.ts', 'src/workout/online.ts', 'src/workout/backup.ts', 'src/workout/resultRules.ts', 'src/workout/workoutDates.ts']
const sourceFingerprint = () => createHash('sha256').update(sourcePaths.map(path => `${path}\n${readFileSync(path, 'utf8')}`).join('\n')).digest('hex')
const result = {
  mode: values.browser ? 'browser' : 'node',
  environment: { at: new Date().toISOString(), node: process.version, platform: process.platform, arch: process.arch,
    cpu: cpus()[0]?.model, logicalCpus: cpus().length, totalMemoryBytes: totalmem(), loadAverage: loadavg(),
    checkout: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
    sourceSha256: sourceFingerprint(), sourceUnchangedDuringRun: false, fingerprintFiles: sourcePaths,
    scriptSha256: createHash('sha256').update(readFileSync('scripts/workout-performance.ts')).digest('hex'),
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, warmups, samples, cutoff: cutoff.toISOString(),
    loadAverageAfter: [] as number[],
    conditions: 'Synthetic valid strength results; local process; no forced GC, CPU/network throttling or live service. Browser contexts are fresh; process and OS caches are warm.' },
  measurements: values.browser ? await browserMeasurements() : selected.map(nodeMeasurements),
}
result.environment.sourceUnchangedDuringRun = result.environment.sourceSha256 === sourceFingerprint()
result.environment.loadAverageAfter = loadavg()
console.log(JSON.stringify(result, null, 2))
