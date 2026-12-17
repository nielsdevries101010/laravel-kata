// Self-check for model.ts and presets.ts. Not part of the site: nothing imports it.
//
//   node site/.vitepress/theme/simulator/model.check.ts [fixture.json]
//
// Without a fixture it checks the model against its own closed forms. With one it also back-tests the model
// against a real ramp. The per-step log a fixture needs is not in the repository, so build it from a run directory:
//
//   python3 -B - storage/app/laravel-kata/bench-<timestamp> > fixture.json <<'PY'
//   import collections, json, pathlib, statistics, sys
//   sys.path.insert(0, "bench")
//   from publish import ramp_cell
//   run = pathlib.Path(sys.argv[1])
//   ladder = json.loads((run / "run.json").read_text())["rates"]
//   cells = collections.defaultdict(list)
//   for line in (run / "results.jsonl").read_text().splitlines():
//       if line.strip():
//           row = json.loads(line)
//           cells[(row["target"], row["workload"], row["variant"])].append(row)
//   middle = lambda rows, key: round(statistics.median(row[key] for row in rows if row.get(key) is not None), 3)
//   out = []
//   for rows in cells.values():
//       steps = collections.defaultdict(list)
//       for row in rows:
//           steps[row["rate_target"]].append(row)
//       out.append({**ramp_cell(rows, ladder), "steps": [
//           {"rate": rate, "held": 2 * sum(row["sustained"] for row in at) > len(at), **{key: middle(at, key) for key in ("rate_achieved", "p50_ms", "p95_ms", "cpu_pct")}}
//           for rate, at in sorted(steps.items())]})
//   json.dump({"run": run.name, "ladder": ladder, "cells": out}, sys.stdout)
//   PY
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {
    ASSUMPTIONS,
    breakEven,
    burstable,
    capacity,
    capacityAtSlo,
    costPerMillion,
    defaults,
    deriveParams,
    emptyQueue,
    erlangC,
    instancesNeeded,
    mixEta,
    monthlyCost,
    overload,
    PROVENANCE,
    queueWait,
    sensitivity,
    steady,
    step,
    stepOptions,
    usl,
} from './model.ts'
import type { Action, Config, Machine, Params, RampCell, Stack } from './model.ts'
import { EC2_PRESETS, RDS_PRESETS } from './presets.ts'

const near = (actual: number, expected: number, tolerance = 1e-9) => assert.ok(Math.abs(actual - expected) <= tolerance * Math.max(1, Math.abs(expected)), `${actual} is not ${expected}`)
const oneCpu: Machine = { vcpus: 1, cores: 1, threadsPerCore: 1, score: null }
// The bench as it ran: one CPU, the bench host itself, 20 FPM workers, 4 Octane workers, a pool of 20, no database station
const bench = (stack: Stack, overrides: Partial<Config> = {}): Config => ({ stack, instances: 1, instance: oneCpu, database: null, hostScore: null, assumptions: defaults(), ...overrides })
const only = (params: Params): Action[] => [{ share: 1, params }]

// ---- Queue formulas against their closed forms
for (const rho of [0.1, 0.5, 0.9]) {
    near(erlangC(1, rho), rho) // M/M/1: an arrival waits with probability rho
    near(erlangC(2, 2 * rho), (2 * rho * rho) / (1 + rho)) // M/M/2
    near(queueWait(1, 0.01, rho / 0.01), (rho * 0.01) / (1 - rho)) // M/M/1 mean wait
}
assert.equal(queueWait(1, 0.01, 100), Infinity)
assert.equal(queueWait(1, 0.01, 0, 0.95), 0)
assert.ok(queueWait(4, 0.01, 300, 0.95) > queueWait(4, 0.01, 300, 0.5))
near(usl(1, 0.05, 0.001), 1)
near(usl(4, 0, 0), 4)
near(usl(2, 0.05, 0), 2 / 1.05)

// ---- Parameters from cells
const cell = (over: Partial<RampCell> = {}): RampCell => ({
    target: 'rust', workload: 'Test.cpu', variant: 'b', n: 100, passes: 3, max_rate: 800, max_rate_min: 800, max_rate_max: 800, capped: false,
    p50_ms: 6, p95_ms: 20, cpu_pct_at_limit: 99, cpu_pct_at_held: 80, db_cpu_pct_at_held: 40, rate_at_limit: 900, p50_min_ms: 3, p95_at_min_ms: 5, ...over,
})
const cpuBound = deriveParams(cell())
near(cpuBound.a as number, 0.001)
near(cpuBound.d as number, 0.0005)
assert.deepEqual(cpuBound.base, { p50: 0.003, p95: 0.005 })
assert.deepEqual(cpuBound.ceiling, { held: 800, next: 1200, low: 800, high: 800 })
assert.equal(cpuBound.limiter, 'app-cpu')
near(cpuBound.eta as number, (900 / 0.99) * 0.001)
assert.deepEqual(cpuBound.quality, [])

const spare = deriveParams(cell({ cpu_pct_at_limit: 40, cpu_pct_at_held: 30, db_cpu_pct_at_held: null, passes: 1 }))
assert.equal(spare.limiter, 'other')
assert.equal(spare.eta, null)
assert.equal(spare.d, null)
assert.equal(spare.quality.length, 4) // single pass, CPU sample under 50%, CPU to spare, no database CPU
assert.equal(deriveParams(cell({ capped: true, max_rate: 12800, cpu_pct_at_limit: null, rate_at_limit: null })).limiter, 'not-reached')
assert.equal(deriveParams(cell({ capped: true, max_rate: 12800 })).ceiling?.next, null)
// A run file from before the per-step fields: no cost per request, and the page is told why
const old = deriveParams({ target: 'go', workload: 'Test.old', variant: 'a', n: 100, passes: 3, max_rate: 800, max_rate_min: 800, max_rate_max: 800, capped: false, p50_ms: 6, p95_ms: 20, cpu_pct_at_limit: 95 })
assert.equal(old.a, null)
assert.equal(capacity(only(old), bench('go')).limit, null)

const oneClient = deriveParams(null, { target: 'php-fpm', workload: 'Concurrent.sequentialVsProcess', variant: 'b', n: 10, rate_target: '1 vus', rate_achieved: 0.6, passes: 3, p50_ms: 1600, p95_ms: 1700 })
assert.equal(oneClient.source, 'one-client')
assert.equal(oneClient.a, null)
assert.equal(oneClient.oneClientRate, 0.6)
assert.match(oneClient.quality[0], /one client only/)
const noCapacity = capacity(only(oneClient), bench('php-fpm'))
assert.equal(noCapacity.limit, null)
assert.equal(noCapacity.limitedBy, 'unmeasured')
assert.equal(steady(only(oneClient), bench('php-fpm'), 10).p50, 1.6) // still shows what was measured
assert.equal(instancesNeeded(only(oneClient), bench('php-fpm'), 100).reason, 'unmeasured')
assert.equal(overload(only(oneClient), bench('php-fpm')), null)
assert.equal(deriveParams(null, { target: 'go', workload: 'Test.latency', variant: 'a', n: 100, rate_target: 50, p50_ms: 5, p95_ms: 9 }).source, 'latency')
assert.throws(() => deriveParams(null))

// ---- Capacity scales as documented
const noLoss = { ...defaults(), sigma: 0, kappa: 0 }
const mix = only(cpuBound)
const one = capacity(mix, bench('rust'))
near(one.limit as number, 1000) // 1 / a on the bench's one CPU
assert.equal(one.limitedBy, 'app-cpu')
assert.equal(one.measuredTo, 800)
assert.equal(one.speedIsPlaceholder, true)
near(capacity(mix, bench('rust', { instances: 3 })).limit as number, 3000)
near(capacity(mix, bench('rust', { instance: { vcpus: 2, cores: 2, threadsPerCore: 1, score: null }, assumptions: noLoss })).limit as number, 2000)
near(capacity(mix, bench('rust', { instance: { vcpus: 2, cores: 2, threadsPerCore: 1, score: null } })).limit as number, 2000 / 1.05)
// One core with two hyperthreads does 1.25 cores of work, less the scaling loss on the quarter
near(capacity(mix, bench('rust', { instance: { vcpus: 2, cores: 1, threadsPerCore: 2, score: null } })).limit as number, (1000 * 1.25) / (1 + 0.05 * 0.25))
// A machine scoring half the bench host takes half the load
const half = capacity(mix, bench('rust', { instance: { ...oneCpu, score: 1000 }, hostScore: 2000 }))
near(half.limit as number, 500)
assert.equal(half.speedIsPlaceholder, false)
// The database is shared: 1 / d = 2000 a second on one core, however many app instances there are
const db: Machine = { vcpus: 1, cores: 1, threadsPerCore: 1, score: null }
assert.equal(capacity(mix, bench('rust', { database: db })).limitedBy, 'app-cpu')
const dbBound = capacity(mix, bench('rust', { database: db, instances: 4 }))
near(dbBound.limit as number, 2000)
assert.equal(dbBound.limitedBy, 'database')
assert.deepEqual(instancesNeeded(mix, bench('rust', { database: db }), 5000, 0), { instances: null, reason: 'shared-limit' })
assert.deepEqual(instancesNeeded(mix, bench('rust'), 5000, 0), { instances: 5, reason: null })
assert.deepEqual(instancesNeeded(mix, bench('rust'), 5000, 0.5), { instances: 10, reason: null })
// PHP is also capped by its workers: 2 workers held 3 ms each
const php = deriveParams(cell({ target: 'php-fpm' }))
const fewWorkers = capacity(only(php), bench('php-fpm', { workers: 2 }))
near(fewWorkers.limit as number, 2 / 0.003)
assert.equal(fewWorkers.limitedBy, 'workers')
// Rust and Go by their connections: 5 held for the 2 ms a request is not on the CPU plus 8 ms of network
const smallPool = capacity(mix, bench('rust', { assumptions: { ...defaults(), poolPerInstance: 5, networkMs: 8 } }))
near(smallPool.limit as number, 5 / 0.01)
assert.equal(smallPool.limitedBy, 'pool')
// A mix costs the share-weighted CPU of its actions
const heavy = deriveParams(cell({ workload: 'Test.heavy', max_rate: 200, cpu_pct_at_held: 80 }))
near(capacity([{ share: 3, params: cpuBound }, { share: 1, params: heavy }], bench('rust')).limit as number, 1 / (0.75 * 0.001 + 0.25 * 0.004))
// Where the target's own CPU was not the limit, no more is credited than the run showed, unless switched off
const capped = capacity(only(spare), bench('rust'))
near(capped.limit as number, 800)
assert.equal(capped.limitedBy, 'unmeasured')
assert.deepEqual(capped.unverified, ['Test.cpu'])
near(capacity(only(spare), bench('rust', { assumptions: { ...defaults(), capAtMeasured: 0 } })).limit as number, 800 / 0.3)

// ---- Steady state
const quiet = steady(mix, bench('rust'), 1)
near(quiet.p50 as number, 0.003, 1e-3)
const busy = steady(mix, bench('rust'), 900)
assert.ok((busy.p95 as number) > (busy.p50 as number) && (busy.p50 as number) > 0.003)
assert.equal(busy.clamped, false)
const over = steady(mix, bench('rust'), 2000)
assert.ok(over.saturated && over.clamped && Number.isFinite(over.p95))
near(over.p95 as number, steady(mix, bench('rust'), 950).p95 as number, 1e-6) // held at the edge of the valid range
assert.ok((steady(mix, bench('rust', { assumptions: { ...defaults(), variability: 2 } }), 900).p95 as number) > (busy.p95 as number))

// ---- The time-stepped queue
const options = stepOptions('php-fpm', 0.4, defaults())
const start = emptyQueue()
let run = step(start, 0.1, 500, 1000, options)
assert.deepEqual(start, emptyQueue()) // the caller's state is left alone
near(run.goodput, 500)
assert.equal(run.state.queued, 0)
let state = emptyQueue()
let arrived = 0
let answered = 0
for (let i = 0; i < 300; i++) {
    run = step(state, 0.1, 2000, 1000, options)
    state = run.state
    arrived += 2000 * 0.1
    answered += (run.goodput + run.errors) * 0.1
}
near(arrived, answered + state.queued, 1e-6) // every request is answered, refused or still waiting
near(run.goodput, 400, 0.01) // eta of the healthy 1000 once the backlog is full
near(state.queued, 511 - 400 * 0.1, 0.01) // the backlog is full when a step starts, less what the step then serves
for (let i = 0; i < 300; i++) state = (run = step(state, 0.1, 600, 1000, options)).state
assert.ok(run.stuck && run.goodput < 600) // under the limit, over the degraded capacity: the model's own hysteresis
for (let i = 0; i < 600; i++) state = (run = step(state, 0.1, 300, 1000, options)).state
assert.ok(!run.stuck && state.queued < 1) // drains once the load is under eta x limit
// A client that has gone: PHP still does the work, Rust drops it
const impatient = { ...defaults(), timeout: 0.2, queueLimit: 5000 }
const finishes = stepOptions('php-fpm', 1, impatient)
const drops = stepOptions('rust', 1, impatient)
let a = emptyQueue()
let b = emptyQueue()
let phpGood = 0
let rustGood = 0
for (let i = 0; i < 600; i++) {
    const left = step(a, 0.1, 1500, 1000, finishes)
    const right = step(b, 0.1, 1500, 1000, drops)
    a = left.state
    b = right.state
    if (i >= 500) {
        phpGood += left.goodput / 100
        rustGood += right.goodput / 100
    }
}
assert.ok(phpGood < 1, `PHP answered ${phpGood} in time`) // all its work goes on requests nobody is waiting for
assert.ok(rustGood > 900, `Rust answered ${rustGood} in time`)
near(mixEta(only(cpuBound)), cpuBound.eta as number)

// ---- Decision outputs
const slo = capacityAtSlo(mix, bench('rust'), { p95: 0.02, errorShare: 0.001 })
assert.equal(slo.boundBy, 'latency')
near(steady(mix, bench('rust'), slo.rate as number).p95 as number, 0.02, 1e-3)
assert.equal(capacityAtSlo(mix, bench('rust'), { p95: 10, errorShare: 0.001 }).boundBy, 'saturation')
assert.deepEqual(capacityAtSlo(mix, bench('rust'), { p95: 0.001, errorShare: 0.001 }), { rate: 0, boundBy: 'latency' })
const bill = monthlyCost({ hourly: 0.1, instances: 3, databaseHourly: 0.2, discount: 0.5 })
near(bill.app, 109.5)
near(bill.database, 73)
near(bill.total, 182.5)
near(costPerMillion(262.8, 100) as number, 1) // 100 a second is 262.8 million requests in a 730-hour month
near(breakEven(1000, 120000) as number, 120)
assert.equal(breakEven(0, 120000), null)
const pushed = overload(only(deriveParams(cell({ target: 'php-fpm', rate_at_limit: 400 }))), bench('php-fpm'))
assert.ok(pushed && pushed.goodput < 0.5 * 1000 && pushed.errorShare > 0.6)
// t3.medium flat out: 576 credits, spending 120 an hour and earning 24, last six hours; unlimited mode adds 8 cents an hour
const t3 = EC2_PRESETS.find((preset) => preset.type === 't3.medium')!
const flatOut = burstable(t3.burst!, t3.vcpus, 1)
assert.equal(flatOut.sustainedShare, 0.2)
near(flatOut.hoursOfCredit, 6)
near(flatOut.surchargeHourly, 0.08)
assert.equal(burstable(t3.burst!, t3.vcpus, 0.1).hoursOfCredit, Infinity)

// ---- Assumptions and their ranking
for (const item of ASSUMPTIONS) assert.ok(item.min <= item.default && item.default <= item.max && item.description.length > 20, item.key)
assert.equal(new Set(ASSUMPTIONS.map((item) => item.key)).size, Object.keys(defaults()).length)
const twoCores: Machine = { vcpus: 4, cores: 2, threadsPerCore: 2, score: null }
const ranked = sensitivity((assumptions) => capacity(mix, bench('rust', { instance: twoCores, assumptions })).limit)
assert.equal(ranked.length, ASSUMPTIONS.length)
assert.equal(ranked[0].key, 'speedError') // 0.75 to 1.3 moves capacity by more than half
assert.equal(ranked.find((item) => item.key === 'discount')?.spread, 0) // a price does not move a capacity
assert.ok(ranked.every((item, index) => index === 0 || (item.spread ?? -1) <= (ranked[index - 1].spread ?? -1)))
assert.ok(Object.values(PROVENANCE).every((kind) => ['measured', 'derived', 'assumed', 'modelled'].includes(kind)))

// ---- Presets hang together
for (const preset of [...EC2_PRESETS, ...RDS_PRESETS]) {
    assert.equal(preset.vcpus, preset.cores * preset.threadsPerCore, preset.type)
    assert.ok(preset.hourly > 0 && preset.memoryGiB > 0 && (preset.score === null || preset.score > 0), preset.type)
}
assert.equal(new Set(EC2_PRESETS.map((preset) => preset.type)).size, 10)
assert.ok(EC2_PRESETS.filter((preset) => preset.family === 'burstable').every((preset) => preset.burst))
console.log('model: closed forms, parameters, capacity scaling, queue, decision outputs, assumptions and presets hold')

// ---- Back-test against a real ramp
const fixturePath = process.argv[2]
if (!fixturePath || !fs.existsSync(fixturePath)) {
    console.log('back-test: SKIPPED, no fixture given. See the top of this file for how to build one from a run directory.')
    process.exit(0)
}

interface Step { rate: number; held: boolean; rate_achieved: number; p50_ms: number; p95_ms: number; cpu_pct: number }
const fixture: { run: string; ladder: number[]; cells: (RampCell & { steps: Step[] })[] } = JSON.parse(fs.readFileSync(fixturePath, 'utf8'))
const found = (target: string, workload: string, variant: string) => {
    const match = fixture.cells.find((candidate) => candidate.target === target && candidate.workload === workload && candidate.variant === variant)
    assert.ok(match, `the fixture has no ${target} ${workload}/${variant}`)

    return { cell: match, params: deriveParams(match, null, fixture.ladder) }
}
const label = (params: Params) => `${params.stack} ${params.workload}/${params.variant}`
console.log(`\nback-test against ${fixture.run}, ${fixture.cells.length} cells`)

// 1. Where the target's CPU was the limit, 1 / a should fall between the last step held and the first that was not
const cpuLimited = fixture.cells
    .map((candidate) => ({ cell: candidate, params: deriveParams(candidate, null, fixture.ladder) }))
    .filter(({ params }) => params.limiter === 'app-cpu' && params.a !== null)
const misses = cpuLimited.filter(({ params }) => 1 / (params.a as number) < params.ceiling!.held || 1 / (params.a as number) > (params.ceiling!.next ?? Infinity))
console.log(`1. capacity from CPU per request: ${cpuLimited.length - misses.length} of ${cpuLimited.length} CPU-bound cells fall inside the measured bracket`)
for (const { cell: missed, params } of misses) {
    console.log(
        `   MISS ${label(params)}: 1/a = ${Math.round(1 / (params.a as number))}/s, measured between ${params.ceiling!.held} and ${params.ceiling!.next}. ` +
            `CPU per request was read at ${missed.cpu_pct_at_held}% CPU.`,
    )
}
assert.ok(cpuLimited.length >= 10, 'too few CPU-bound cells to call this a back-test')
assert.ok(misses.length <= 0.15 * cpuLimited.length, 'more than 15% of the CPU-bound cells miss their bracket')

// 2. Steady-state p50 and p95 against held steps at 25% CPU or more, where the bench host is past its slow start.
// Asserted for two Rust cells. Rust and Go ran one worker thread, so they are one server on one CPU as the model
// assumes; the PHP targets ran many processes under a CPU quota, which is a different queue.
const P50_FACTOR = 1.5
const P95_FACTOR = 2
const compare = (target: Stack, workload: string, variant: string, enforce: boolean) => {
    const { cell: measured, params } = found(target, workload, variant)
    const config = bench(target)
    for (const at of measured.steps.filter((candidate) => candidate.held && candidate.cpu_pct >= 25)) {
        const model = steady(only(params), config, at.rate)
        const p50 = ((model.p50 as number) * 1000) / at.p50_ms
        const p95 = ((model.p95 as number) * 1000) / at.p95_ms
        const within = p50 <= P50_FACTOR && p50 >= 1 / P50_FACTOR && p95 <= P95_FACTOR && p95 >= 1 / P95_FACTOR
        console.log(
            `   ${within ? 'ok  ' : enforce ? 'FAIL' : 'off '} ${label(params)} @ ${at.rate}/s (${Math.round(at.cpu_pct)}% CPU): ` +
                `p50 ${((model.p50 as number) * 1000).toFixed(2)} ms against ${at.p50_ms}, p95 ${((model.p95 as number) * 1000).toFixed(2)} against ${at.p95_ms}${model.clamped ? ' (clamped)' : ''}`,
        )
        if (enforce) assert.ok(within, `${label(params)} @ ${at.rate}: outside the stated tolerance`)
    }
}
console.log(`2. steady state against held steps, tolerance: p50 within a factor of ${P50_FACTOR}, p95 within a factor of ${P95_FACTOR}`)
compare('rust', 'Eloquent.eagerLoading', 'b', true)
compare('rust', 'Eloquent.getCollectionAverage', 'a', true)
console.log('   not asserted, shown because some steps do not fit ("off"):')
compare('go', 'Eloquent.getCollectionAverage', 'a', false)
compare('go', 'Eloquent.eagerLoading', 'b', false)
compare('php-fpm', 'Eloquent.getCollectionAverage', 'b', false)
compare('php-octane', 'Bench.ping', 'a', false)

// 3. The queue under overload. Eta is derived from the failed step, so the level it settles at is the measurement
// read back, not a prediction. What the model adds is the path there and the contrast between targets.
const pushTo = (target: Stack, workload: string, variant: string, secondsLong: number) => {
    const { cell: measured, params } = found(target, workload, variant)
    const { limit } = capacity(only(params), bench(target))
    const offered = params.ceiling!.next as number
    const options = stepOptions(target, params.eta, defaults())
    let state = emptyQueue()
    let result = step(state, 0.1, offered, limit as number, options)
    for (let elapsed = 0.1; elapsed < secondsLong; elapsed += 0.1) state = (result = step(state, 0.1, offered, limit as number, options)).state
    console.log(
        `   ${label(params)}: capacity ${Math.round(limit as number)}/s, offered ${offered}/s for ${secondsLong} s: completing ${Math.round(result.goodput)}/s ` +
            `(measured ${measured.rate_at_limit}), eta ${(params.eta as number).toFixed(2)}`,
    )

    return { result, limit: limit as number, measured: measured.rate_at_limit as number }
}
console.log('3. overload at the first step that did not hold')
const fpm = pushTo('php-fpm', 'Eloquent.getCollectionAverage', 'a', 20)
assert.ok(fpm.result.goodput < 0.6 * fpm.limit, 'PHP-FPM should lose ground under overload')
near(fpm.result.goodput, fpm.measured, 0.1)
const rust = pushTo('rust', 'Eloquent.eagerLoading', 'b', 20)
assert.ok(rust.result.goodput > 0.9 * rust.limit, 'Rust should hold a plateau under overload')
near(rust.result.goodput, rust.measured, 0.1)

console.log('back-test: done')
