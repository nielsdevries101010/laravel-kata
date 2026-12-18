// The simulator's own logic that is not queueing: the state a link carries, the mix of actions, what one click
// meets, and the sentences built from the data. Pure, like the model: logic.check.ts runs it under Node.
// Imports carry their extension so that Node can run this file as it is.
import { ASSUMPTIONS, defaults, deriveParams, LADDER } from './model.ts'
import type { Action, Assumptions, Params, Stack, StepResult } from './model.ts'
import { ACTIONS, actionById } from './actions.ts'
import type { ActionDef } from './actions.ts'
import { EC2_PRESETS, RDS_PRESETS } from './presets.ts'
import type { SimData, SimLatencyCell } from './sim.data.ts'

export type Variant = 'a' | 'b'

export const STACKS: Stack[] = ['php-fpm', 'php-octane', 'rust', 'go']
export const STACK_LABEL: Record<Stack, string> = { 'php-fpm': 'PHP-FPM', 'php-octane': 'Octane', rust: 'Rust', go: 'Go' }
export const VARIANT_LABEL: Record<Variant, string> = { a: 'naive', b: 'optimised' }
// stress-ng div16 flatters the AMD preset far more than other benchmarks do, so it is not offered
export const SERVERS = EC2_PRESETS.filter((preset) => preset.type !== 'c7a.xlarge')
export const MAX_PANES = 4
export const MAX_INSTANCES = 50
// The steps of the load slider. The number box beside it takes anything in between.
export const LOADS = [1, 2, 5, 10, 25, 50, 100, 200, 400, 800, 1200, 1600, 2400, 3200, 4800, 6400, 9600, 12800, 25000, 50000]
// What holds a configuration to its modelled limit, in the words the page uses
export const LIMITED_BY: Record<string, string> = {
    'app-cpu': 'the CPU of the app servers',
    workers: 'the PHP workers, each held for the whole of a request',
    pool: 'the pool of database connections',
    database: 'the database, which every app server shares: more app servers would not help',
    unmeasured: "not measured beyond here: the run stopped before this stack's CPU was full, so the model credits it with no more than the run showed",
}
// The same, as a sentence about a limit just named
export const limitSentence = (limitedBy: string) =>
    limitedBy === 'unmeasured'
        ? "That limit is only what the run showed: the ramp ended, or something else gave out, before this stack's CPU was full, so its real ceiling may be higher."
        : `The limit is set by ${LIMITED_BY[limitedBy]}.`
export const ASSUMPTION_LABEL: Record<keyof Assumptions, string> = {
    smtYield: 'Work two hyperthreads do',
    sigma: 'Work that does not spread over cores',
    kappa: 'Cost of cores keeping in step',
    fpmWorkersPerVcpu: 'PHP-FPM workers per vCPU',
    octaneWorkersPerVcpu: 'Octane workers per vCPU',
    poolPerInstance: 'Database connections per Rust or Go instance',
    speedError: 'Core speed correction',
    networkMs: 'Network time between app and database',
    variability: 'Unevenness of arrivals and requests',
    capAtMeasured: 'Never credit more than a run showed',
    queueLimit: 'Requests that may wait',
    timeout: 'Client timeout',
    qRef: 'Backlog at which overload loss is full',
    headroom: 'Headroom kept free at the peak',
    discount: 'Discount on list price',
}
export const LEVEL_LABEL = ['no data yet', 'latency only', 'ramp, no CPU per request', 'ramp with CPU per request']
// The share of failed requests the target allows, beside its p95
export const SLO_ERRORS = 0.001

// ---------------------------------------------------------------------------------------------------------
// State, and the query string that carries it
// ---------------------------------------------------------------------------------------------------------

export interface Pane {
    stack: Stack
    variant: Variant
    server: string
    instances: number
}

export interface State {
    panes: Pane[]
    action: string
    // Requests per second across the whole app
    load: number
    mix: 'action' | 'browsing'
    database: string
    // p95 target, ms
    slo: number
    // What a rewrite would cost, in dollars. The visitor's figure: there is no default.
    rewrite: number | null
    assumptions: Assumptions
}

const pane = (stack: Stack, variant: Variant): Pane => ({ stack, variant, server: 'm7g.large', instances: 2 })

export const defaultState = (): State => ({
    panes: [pane('php-fpm', 'b'), pane('rust', 'b')],
    action: 'feed',
    load: 50,
    mix: 'action',
    database: 'db.m7g.large',
    slo: 200,
    rewrite: null,
    assumptions: defaults(),
})

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))
const numberFrom = (text: string | null | undefined, fallback: number, min: number, max: number) =>
    text === null || text === undefined || text.trim() === '' || !Number.isFinite(Number(text)) ? fallback : clamp(Number(text), min, max)

export function encode(state: State): string {
    const base = defaultState()
    const pairs: [string, string | number][] = [['panes', state.panes.map((item) => [item.stack, item.variant, item.server, item.instances].join('_')).join('~')]]
    for (const key of ['action', 'load', 'mix', 'database', 'slo'] as const) {
        if (state[key] !== base[key]) pairs.push([key, state[key]])
    }
    if (state.rewrite !== null) pairs.push(['rewrite', state.rewrite])
    for (const item of ASSUMPTIONS) {
        if (state.assumptions[item.key] !== item.default) pairs.push([`a.${item.key}`, state.assumptions[item.key]])
    }

    return pairs.map(([key, value]) => `${key}=${encodeURIComponent(value)}`).join('&')
}

// A link is somebody else's input: anything it carries that is unknown or out of range falls back to the default
export function decode(query: string): State {
    const params = new URLSearchParams(query)
    const state = defaultState()

    const panes = (params.get('panes') ?? '')
        .split('~')
        .map((text): Pane | null => {
            const [stack, variant, server, instances] = text.split('_')
            if (!STACKS.includes(stack as Stack) || (variant !== 'a' && variant !== 'b')) return null

            return {
                stack: stack as Stack,
                variant,
                server: SERVERS.some((preset) => preset.type === server) ? server : 'm7g.large',
                instances: Math.round(numberFrom(instances, 2, 1, MAX_INSTANCES)),
            }
        })
        .filter((item): item is Pane => item !== null)
        .slice(0, MAX_PANES)
    if (panes.length) state.panes = panes

    const action = params.get('action')
    if (action && actionById(action)) state.action = action
    state.load = numberFrom(params.get('load'), state.load, 1, 100000)
    if (params.get('mix') === 'browsing') state.mix = 'browsing'
    const database = params.get('database')
    if (RDS_PRESETS.some((preset) => preset.type === database)) state.database = database as string
    state.slo = numberFrom(params.get('slo'), state.slo, 1, 60000)
    const rewrite = numberFrom(params.get('rewrite'), -1, 0, 1e9)
    state.rewrite = rewrite < 0 ? null : rewrite
    for (const item of ASSUMPTIONS) state.assumptions[item.key] = numberFrom(params.get(`a.${item.key}`), item.default, item.min, item.max)

    return state
}

// ---------------------------------------------------------------------------------------------------------
// From the published runs to what the model takes
// ---------------------------------------------------------------------------------------------------------

const cellOf = <Cell extends { target: string; workload: string; variant: string }>(cells: Cell[] | undefined, stack: Stack, workload: string, variant: Variant) =>
    cells?.find((cell) => cell.target === stack && cell.workload === workload && cell.variant === variant) ?? null

// Null where no published run has timed this workload on this stack
export function paramsFor(data: SimData, stack: Stack, workload: string, variant: Variant): Params | null {
    const ramp = cellOf(data.ramp?.cells, stack, workload, variant)
    const latency = cellOf(data.latency?.cells, stack, workload, variant)

    return ramp || latency ? deriveParams(ramp, latency, data.ramp?.settings.steps ?? LADDER) : null
}

// How much the data says about an action: 0 nothing yet, 1 a latency figure only, 2 a ramp with no CPU per request
// (the ceiling's bracket is known, the cost of a request is not), 3 a ramp the model can derive a capacity from
export type Level = 0 | 1 | 2 | 3
export const levelOf = (params: Params | null): Level => (!params ? 0 : params.source !== 'ramp' ? 1 : params.a === null ? 2 : 3)

export interface Mix {
    entries: { action: ActionDef; share: number }[]
    // Actions of the browsing mix with no measured cost in one of the configurations, and why
    left: { action: ActionDef; reason: string }[]
}

const LEFT_OUT = ['is not in a published run yet', 'has a latency figure only', 'has a ramp without CPU per request']

// The requests the offered load is made of. Every configuration gets the same mix, so the browsing mix keeps only
// the actions whose cost per request was measured for all of them, and says which it left out.
export function mixFor(state: State, data: SimData): Mix {
    const chosen = actionById(state.action) ?? ACTIONS[0]
    if (state.mix === 'action') return { entries: [{ action: chosen, share: 1 }], left: [] }

    const mix: Mix = { entries: [], left: [] }
    for (const action of ACTIONS.filter((candidate) => candidate.browsing > 0)) {
        const all = state.panes.map((item) => paramsFor(data, item.stack, action.workload, item.variant))
        const worst = Math.min(...all.map(levelOf))
        if (worst === 3) mix.entries.push({ action, share: action.browsing })
        else mix.left.push({ action, reason: all.some((params) => params?.source === 'one-client') ? 'was measured with one client only' : LEFT_OUT[worst] })
    }

    return mix
}

export const modelMix = (mix: Mix, data: SimData, item: Pane): Action[] =>
    mix.entries.flatMap(({ action, share }) => {
        const params = paramsFor(data, item.stack, action.workload, item.variant)

        return params ? [{ share, params }] : []
    })

// ---------------------------------------------------------------------------------------------------------
// What one click meets
// ---------------------------------------------------------------------------------------------------------

export type Phase = 'ok' | 'queued' | 'shedding' | 'down'

// A step of the model's queue, as the page shows it
export interface Live {
    phase: Phase
    queued: number
    goodput: number
    shed: number
    late: number
    // Seconds the requests answered in the step had queued
    wait: number
    capacity: number
    // The model's own hysteresis: under the limit and still not draining. No run has measured it.
    stuck: boolean
}

export function liveOf(result: StepResult, rate: number): Live {
    const errors = result.shed + result.late
    const phase: Phase = rate > 0 && errors > 0 && result.goodput < 0.005 * rate ? 'down' : errors > 0.005 * rate ? 'shedding' : result.state.queued >= 1 ? 'queued' : 'ok'

    return { phase, queued: result.state.queued, goodput: result.goodput, shed: result.shed, late: result.late, wait: result.wait, capacity: result.capacity, stuck: result.stuck }
}

// Of 100 requests arriving in the same second: how many are answered, refused at once, or answered too late
export function dotsOf(live: Live, rate: number) {
    const failed = rate > 0 ? clamp(Math.round((100 * (live.shed + live.late)) / rate), 0, 100) : 0
    const refused = rate > 0 ? Math.min(failed, Math.round((100 * live.shed) / rate)) : 0

    return { answered: 100 - failed, refused, late: failed - refused }
}

export interface Outcome {
    kind: 'answered' | 'refused' | 'timeout' | 'down' | 'unmeasured'
    // How long the pane waits before it shows the outcome. Null where there is no figure at all.
    seconds: number | null
    // The request sat in a backlog first
    queued: boolean
    // Which of the 100 dots the click is
    dot: number
}

// `quiet` is the response time with no backlog, `u` a number in [0, 1) shared by every pane so that they meet the same luck
export function outcomeOf(quiet: number | null, live: Live | null, rate: number, u: number, timeout: number): Outcome {
    const dot = clamp(Math.floor(u * 100), 0, 99)
    if (quiet === null) return { kind: 'unmeasured', seconds: null, queued: false, dot }
    if (!live || live.phase === 'ok') return { kind: quiet > timeout ? 'timeout' : 'answered', seconds: Math.min(quiet, timeout), queued: false, dot }
    if (live.phase === 'down') return { kind: 'down', seconds: 0, queued: false, dot }

    const dots = dotsOf(live, rate)
    if (dot >= dots.answered + dots.refused) return { kind: 'timeout', seconds: timeout, queued: true, dot }
    if (dot >= dots.answered) return { kind: 'refused', seconds: 0, queued: false, dot }
    const seconds = live.wait + quiet

    return { kind: seconds > timeout ? 'timeout' : 'answered', seconds: Math.min(seconds, timeout), queued: true, dot }
}

// One number in [0, 1) per seed (mulberry32). Nothing on the page calls Math.random, so the server and the browser agree.
export function random(seed: number): number {
    let t = (seed + 0x6d2b79f5) | 0
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)

    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

// FNV-1a, for the avatars
export function hash(text: string): number {
    let value = 0x811c9dc5
    for (let i = 0; i < text.length; i++) value = Math.imul(value ^ text.charCodeAt(i), 0x01000193)

    return value >>> 0
}

// ---------------------------------------------------------------------------------------------------------
// Figures as text: two significant figures, never more
// ---------------------------------------------------------------------------------------------------------

export const sig = (value: number, digits = 2) => Number(value.toPrecision(digits))
const group = (value: number) => value.toLocaleString('en-GB', { maximumFractionDigits: 6 })
export const count = (value: number) => group(sig(value))
// A setting is shown as it was set, not rounded
export const exact = (value: number) => group(value)
// Steps of the ladder and other exact counts
export const whole = (value: number) => group(Math.round(value))
export const times = (ratio: number) => `${count(ratio)}×`
export const percent = (share: number) => `${share > 0 && share < 0.001 ? 'under 0.1' : count(share * 100)}%`
export const money = (dollars: number) => `$${count(dollars)}`

export function duration(seconds: number): string {
    const ms = sig(seconds * 1000)
    // One CPU sample a step cannot tell a few microseconds a request from an idle server
    if (ms > 0 && ms < 0.01) return 'under 0.01 ms'

    return ms >= 1000 ? `${group(sig(seconds))} s` : `${group(ms)} ms`
}

// ---------------------------------------------------------------------------------------------------------
// Sentences from the data. Each is written for one shape of result and is not said when the data lacks that shape.
// ---------------------------------------------------------------------------------------------------------

const BENCH = "on the bench's one CPU"

// Where the response time of a figure with no queue was read
export function baseSource(params: Params, data: SimData): string {
    if (params.source === 'one-client') return 'one client sending requests back to back'
    if (params.source === 'latency') return `${data.latency?.settings.rate ?? 'a fixed number of'} requests a second`
    const cell = cellOf(data.ramp?.cells, params.stack, params.workload, params.variant)

    return cell?.p50_min_ms != null ? 'the fastest step it held' : `the last step it held, ${whole(params.ceiling?.held ?? 0)} requests a second`
}

// Naive against optimised on one stack
export function noticeFor(data: SimData, action: ActionDef, stack: Stack): string | null {
    const naive = paramsFor(data, stack, action.workload, 'a')
    const optimised = paramsFor(data, stack, action.workload, 'b')
    if (!naive?.base || !optimised?.base || naive.source !== optimised.source) return null
    const name = STACK_LABEL[stack]

    if (naive.ceiling && optimised.ceiling) {
        const [low, high] = [naive.ceiling, optimised.ceiling]
        if (high.held === low.held) return `On ${name}, ${action.optimised} and ${action.naive} held the same step of the ramp ${BENCH}: ${whole(low.held)} requests a second.`
        if (high.held < low.held) return `On ${name}, ${action.optimised} held less than ${action.naive} ${BENCH}: ${whole(high.held)} against ${whole(low.held)} requests a second.`
        // Both figures are steps, and each real ceiling lies between its step and the next
        const least = Math.max(1, high.held / (low.next ?? low.held))
        const most = high.next ? high.next / low.held : null

        return (
            `On ${name}, ${action.optimised} held ${whole(high.held)} requests a second ${BENCH} and ${action.naive} held ${whole(low.held)}: ` +
            `${!most ? `at least ${times(least)}` : least > 1 ? `between ${times(least)} and ${times(most)}` : `up to ${times(most)}`} as much, since both are steps on a ladder.`
        )
    }

    const spans = (['a', 'b'] as const).map((variant) => cellOf<SimLatencyCell>(data.latency?.cells, stack, action.workload, variant))
    const overlap = spans.every((cell) => cell?.p50_min !== undefined && cell?.p50_max !== undefined) && spans[0]!.p50_min! <= spans[1]!.p50_max! && spans[1]!.p50_min! <= spans[0]!.p50_max!
    const where = `at ${baseSource(naive, data)}`
    if (overlap) return `On ${name}, the passes of the two variants overlap at about ${duration(optimised.base.p50)}, ${where}: nothing to notice at this input size.`
    const ratio = naive.base.p50 / optimised.base.p50
    if (!Number.isFinite(ratio) || ratio <= 0) return null
    // Under a tenth apart is not worth a ratio
    if (Math.max(ratio, 1 / ratio) < 1.1) {
        return `On ${name}, ${action.optimised} and ${action.naive} answered within a tenth of each other, ${where}: about ${duration(optimised.base.p50)} and ${duration(naive.base.p50)}. Little to notice at this input size.`
    }

    return (
        `On ${name}, ${action.optimised} answered in about ${duration(optimised.base.p50)} against ${duration(naive.base.p50)} for ${action.naive}, ${where}: ` +
        `about ${times(Math.max(ratio, 1 / ratio))} ${ratio >= 1 ? 'faster' : 'slower'}.`
    )
}

export interface Tie {
    held: number
    next: number | null
    // How many of the stacks still had CPU to spare at the first step they did not hold
    spare: number
}

// Every stack held the same step, in every pass
export function tieOf(data: SimData, workload: string, variant: Variant): Tie | null {
    const cells = STACKS.map((stack) => cellOf(data.ramp?.cells, stack, workload, variant))
    const held = cells[0]?.max_rate
    if (!held || cells.some((cell) => !cell || cell.capped || cell.max_rate_min !== held || cell.max_rate_max !== held)) return null

    return {
        held,
        next: (data.ramp?.settings.steps ?? LADDER).find((rate) => rate > held) ?? null,
        spare: cells.filter((cell) => cell!.cpu_pct_at_limit != null && cell!.cpu_pct_at_limit < 80).length,
    }
}

export function tieNotice(data: SimData, action: ActionDef, variant: Variant): string | null {
    const tie = tieOf(data, action.workload, variant)
    if (!tie || tie.next === null) return null
    const spare = tie.spare === STACKS.length ? ', and none had filled its CPU' : tie.spare ? `, and ${tie.spare} of the ${STACKS.length} had CPU to spare` : ''

    return (
        `With ${variant === 'a' ? action.naive : action.optimised}, all ${STACKS.length} stacks held ${whole(tie.held)} requests a second ${BENCH} and none held ${whole(tie.next)}${spare}. ` +
        `On these runs a faster language would not have raised that ceiling.`
    )
}

// The first action on which the stacks tie and none of them was short of CPU: the limit was something they share
export function findTie(data: SimData): { action: ActionDef; variant: Variant; tie: Tie } | null {
    for (const action of ACTIONS) {
        for (const variant of ['a', 'b'] as const) {
            const tie = tieOf(data, action.workload, variant)
            if (tie && tie.spare === STACKS.length) return { action, variant, tie }
        }
    }

    return null
}

export interface Comparison {
    label: string
    note: string
    patch: Partial<State>
    // Start the load again just under the lowest limit of the new panes
    relevel?: true
}

export function comparisons(state: State, data: SimData): Comparison[] {
    const first = state.panes[0]
    const tie = findTie(data)

    return [
        { label: 'Same code, different stack', note: `The ${VARIANT_LABEL[first.variant]} code on all four stacks`, patch: { panes: STACKS.map((stack) => ({ ...first, stack })) } },
        { label: 'Same stack, better code', note: `${STACK_LABEL[first.stack]}, naive against optimised`, patch: { panes: [{ ...first, variant: 'a' }, { ...first, variant: 'b' }] } },
        {
            label: 'Naive Rust against optimised PHP',
            note: 'A rewrite that kept the slow query, against a fix that kept the language',
            patch: { panes: [{ ...first, stack: 'rust', variant: 'a' }, { ...first, stack: 'php-fpm', variant: 'b' }] },
        },
        ...(tie
            ? [
                  {
                      label: 'Where the stacks tie',
                      note: `${tie.action.label}, ${VARIANT_LABEL[tie.variant]}: every stack held ${whole(tie.tie.held)} requests a second with CPU to spare`,
                      patch: { action: tie.action.id, mix: 'action' as const, panes: STACKS.map((stack) => ({ ...first, stack, variant: tie.variant })) },
                      relevel: true as const,
                  },
              ]
            : []),
    ]
}
