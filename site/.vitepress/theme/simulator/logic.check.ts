// Self-check for logic.ts and actions.ts. Not part of the site: nothing imports it.
//
//   node site/.vitepress/theme/simulator/logic.check.ts [ramp.json]
//
// It reads the published runs as they are, so it also says which level of data each action has today. Give it a
// ramp file carrying the per-step CPU fields (bench/publish.py writes one) to exercise the levels above that.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { ACTIONS, PING, WORKLOADS } from './actions.ts'
import {
    comparisons, count, decode, defaultState, dotsOf, duration, encode, findTie, hash, levelOf, liveOf, mixFor, modelMix, money, noticeFor,
    outcomeOf, paramsFor, percent, random, SERVERS, sig, STACKS, tieNotice, tieOf, times,
} from './logic.ts'
import type { Live, State } from './logic.ts'
import { ASSUMPTIONS, capacity, defaults, emptyQueue, step, stepOptions } from './model.ts'
import type { SimData } from './sim.data.ts'

// ---- The mapping
assert.equal(new Set(ACTIONS.map((action) => action.id)).size, ACTIONS.length)
assert.equal(new Set(WORKLOADS).size, WORKLOADS.length, 'one action per workload')
assert.ok(ACTIONS.every((action) => /^[A-Z][A-Za-z]+\.[a-zA-Z]+$/.test(action.workload) && action.workload !== PING))
assert.ok(ACTIONS.every((action) => !/toot|trumpet|rumble/i.test(action.label + action.plain)))

// ---- A link round-trips, and survives nonsense
const fresh = defaultState()
assert.deepEqual(decode(encode(fresh)), fresh)
assert.deepEqual(decode(''), fresh)
const busy: State = {
    panes: [
        { stack: 'php-octane', variant: 'a', server: 't4g.medium', instances: 7 },
        { stack: 'go', variant: 'b', server: 'c8g.2xlarge', instances: 1 },
        { stack: 'rust', variant: 'a', server: 'm7i.large', instances: 50 },
    ],
    action: 'previews',
    load: 1234,
    mix: 'browsing',
    database: 'db.m7g.2xlarge',
    slo: 350,
    rewrite: 250000,
    assumptions: { ...defaults(), sigma: 0.1, networkMs: 2.5, capAtMeasured: 0, timeout: 10 },
}
assert.deepEqual(decode(encode(busy)), busy)
assert.doesNotMatch(encode(busy), /[\s"<>]/)
assert.equal(encode(fresh), 'panes=php-fpm_b_m7g.large_2~rust_b_m7g.large_2') // defaults stay out of the link
const hostile = decode('panes=cobol_a_x_1~rust_z_m7g.large_2~go_b_c7a.xlarge_9999~go_a~go_a~go_a~go_a~go_a&action=<script>&load=-5&mix=everything&database=db.huge&slo=abc&rewrite=NaN&a.sigma=99&a.timeout=-1&a.nonsense=1')
assert.deepEqual(hostile.panes[0], { stack: 'go', variant: 'b', server: 'm7g.large', instances: 50 }) // unknown stack and variant dropped, c7a not offered, instances clamped
assert.equal(hostile.panes.length, 4)
assert.equal(hostile.action, 'feed')
assert.equal(hostile.load, 1)
assert.equal(hostile.mix, 'action')
assert.equal(hostile.database, fresh.database)
assert.equal(hostile.slo, fresh.slo)
assert.equal(hostile.rewrite, null)
assert.equal(hostile.assumptions.sigma, 0.15)
assert.equal(hostile.assumptions.timeout, 1)
assert.equal(Object.keys(hostile.assumptions).length, ASSUMPTIONS.length)
assert.ok(!SERVERS.some((preset) => preset.type === 'c7a.xlarge'))

// ---- Figures as text
assert.equal(sig(1234), 1200)
assert.equal(duration(0.00549), '5.5 ms')
assert.equal(duration(0.0823), '82 ms')
assert.equal(duration(1.5851), '1.6 s')
assert.equal(duration(0.9996), '1 s')
assert.equal(duration(0.00065), '0.65 ms')
assert.equal(count(12345), '12,000')
assert.equal(times(15.4), '15×')
assert.equal(percent(0.433), '43%')
assert.equal(percent(0.0002), 'under 0.1%')
assert.equal(money(1795), '$1,800')

// ---- What a click meets
const live = (over: Partial<Live>): Live => ({ phase: 'ok', queued: 0, goodput: 100, shed: 0, late: 0, wait: 0, capacity: 100, stuck: false, ...over })
assert.deepEqual(outcomeOf(null, null, 100, 0.5, 30), { kind: 'unmeasured', seconds: null, queued: false, dot: 50 })
assert.deepEqual(outcomeOf(0.01, null, 100, 0.5, 30), { kind: 'answered', seconds: 0.01, queued: false, dot: 50 })
assert.equal(outcomeOf(45, null, 100, 0.5, 30).kind, 'timeout') // slower than the client will wait, with no queue at all
assert.deepEqual(outcomeOf(0.01, live({ phase: 'queued', queued: 200, wait: 2 }), 200, 0.99, 30), { kind: 'answered', seconds: 2.01, queued: true, dot: 99 })
const shedding = live({ phase: 'shedding', goodput: 57, shed: 33, late: 10, wait: 5 })
assert.deepEqual(dotsOf(shedding, 100), { answered: 57, refused: 33, late: 10 })
assert.equal(outcomeOf(0.01, shedding, 100, 0.565, 30).kind, 'answered')
assert.deepEqual(outcomeOf(0.01, shedding, 100, 0.575, 30), { kind: 'refused', seconds: 0, queued: false, dot: 57 })
assert.deepEqual(outcomeOf(0.01, shedding, 100, 0.905, 30), { kind: 'timeout', seconds: 30, queued: true, dot: 90 })
assert.equal(outcomeOf(0.01, live({ phase: 'down', goodput: 0, shed: 100 }), 100, 0.1, 30).kind, 'down')
// The phases, from the model's own queue: under the limit, a backlog building, a full backlog, and nothing in time
const options = stepOptions('php-fpm', 0.5, defaults())
assert.equal(liveOf(step(emptyQueue(), 0.2, 50, 100, options), 50).phase, 'ok')
let queue = emptyQueue()
let result = step(queue, 0.2, 200, 100, options)
assert.equal(liveOf(result, 200).phase, 'queued')
for (let i = 0; i < 300; i++) queue = (result = step(queue, 0.2, 200, 100, options)).state
assert.equal(liveOf(result, 200).phase, 'shedding')
const failed = dotsOf(liveOf(result, 200), 200)
assert.equal(failed.answered, 25) // eta 0.5 of 100 a second, offered 200
assert.equal(failed.answered + failed.refused + failed.late, 100)
queue = emptyQueue()
const impatient = stepOptions('php-fpm', 1, { ...defaults(), timeout: 1 })
for (let i = 0; i < 300; i++) queue = (result = step(queue, 0.2, 400, 100, impatient)).state
assert.equal(liveOf(result, 400).phase, 'down') // PHP finishes work nobody is waiting for
assert.ok(random(1) !== random(2) && random(7) === random(7) && [1, 2, 3, 4, 5].every((seed) => random(seed) >= 0 && random(seed) < 1))
assert.equal(hash('Agnes Thunderfoot'), hash('Agnes Thunderfoot'))
assert.notEqual(hash('Agnes Thunderfoot'), hash('Dot'))

// ---- Against run files
const directory = path.resolve(import.meta.dirname, '../../../data/runs')
const runs = fs.readdirSync(directory).filter((file) => file.endsWith('.json')).map((file) => JSON.parse(fs.readFileSync(path.join(directory, file), 'utf8')))
// As sim.data.ts does: the latest run of each mode, and not at all if it was made on an older setup than the newest run
const newest = [...runs].sort((a, b) => b.id.localeCompare(a.id))[0]
const latest = (mode: string) => {
    const run = runs.filter((candidate) => (candidate.mode ?? 'latency') === mode).sort((a, b) => b.id.localeCompare(a.id))[0]

    return run && run.setup === newest.setup ? run : null
}
const published: SimData = { latency: latest('latency'), ramp: latest('ramp') }

function checkData(data: SimData, name: string) {
    const state = defaultState()
    const levels = ACTIONS.map((action) => `${action.id} ${STACKS.map((stack) => levelOf(paramsFor(data, stack, action.workload, 'b'))).join('')}`)
    console.log(`${name}: level per action, optimised, on ${STACKS.join(', ')} (0 none, 1 latency, 2 ramp, 3 ramp with CPU)\n   ${levels.join(' · ')}`)

    for (const action of ACTIONS) {
        for (const stack of STACKS) {
            for (const variant of ['a', 'b'] as const) {
                const params = paramsFor(data, stack, action.workload, variant)
                const level = levelOf(params)
                // No capacity is ever modelled below level 3
                const limit = params ? capacity([{ share: 1, params }], { stack, instances: 2, instance: SERVERS[0], database: null, hostScore: null, assumptions: defaults() }).limit : null
                assert.equal(limit !== null, level === 3, `${stack} ${action.workload}/${variant}: level ${level} with limit ${limit}`)
            }
            const sentence = noticeFor(data, action, stack)
            if (sentence) assert.match(sentence, /^On (PHP-FPM|Octane|Rust|Go), .*\.$/)
            // Nothing is said about a pair the data does not have
            if (!paramsFor(data, stack, action.workload, 'a') || !paramsFor(data, stack, action.workload, 'b')) assert.equal(sentence, null)
        }
        for (const variant of ['a', 'b'] as const) assert.equal(tieNotice(data, action, variant) !== null, tieOf(data, action.workload, variant)?.next != null)
    }

    // The browsing mix keeps only what was measured for every pane, and accounts for the rest
    const browsing = mixFor({ ...state, mix: 'browsing' }, data)
    assert.equal(browsing.entries.length + browsing.left.length, ACTIONS.filter((action) => action.browsing > 0).length)
    for (const item of state.panes) assert.ok(modelMix(browsing, data, item).every((entry) => entry.params.a !== null))
    assert.deepEqual(mixFor(state, data).entries.map((entry) => entry.action.id), [state.action])

    const offered = comparisons(state, data)
    assert.equal(offered.length, findTie(data) ? 4 : 3)
    for (const comparison of offered) assert.deepEqual(decode(encode({ ...state, ...comparison.patch })), { ...state, ...comparison.patch })
    console.log(`   mix: ${browsing.entries.length} actions kept, ${browsing.left.length} left out · tie: ${findTie(data)?.action.workload ?? 'none'} · ${noticeFor(data, ACTIONS[0], 'php-fpm') ?? 'nothing to say about the feed on PHP-FPM'}`)
}

checkData({ latency: null, ramp: null }, 'no runs')
checkData({ latency: published.latency, ramp: null }, 'latency only')
checkData(published, 'published runs')
if (process.argv[2]) checkData({ latency: published.latency, ramp: JSON.parse(fs.readFileSync(process.argv[2], 'utf8')) }, path.basename(process.argv[2]))
console.log('logic: the mapping, link state, figures, click outcomes, mix, captions and comparisons hold')
