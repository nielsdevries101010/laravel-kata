import { computed, inject, onBeforeUnmount, onMounted, provide, reactive, ref, watch } from 'vue'
import type { InjectionKey } from 'vue'
import { ACTIONS, actionById, PING } from './actions'
import type { ActionDef } from './actions'
import {
    count, decode, defaultState, duration, encode, levelOf, liveOf, LOADS, MAX_PANES, mixFor, modelMix, outcomeOf, paramsFor, random, SERVERS, SLO_ERRORS, STACK_LABEL, STACKS, VARIANT_LABEL,
} from './logic'
import type { Level, Live, Outcome, Pane, State } from './logic'
import { breakEven, capacity, capacityAtSlo, costPerMillion, emptyQueue, instancesNeeded, mixEta, monthlyCost, overload, sensitivity, steady, step, stepOptions } from './model'
import type { Action, Capacity, Config, Params, Provenance, QueueState } from './model'
import { HOST_SCORE, RDS_PRESETS } from './presets'
import type { Ec2Preset } from './presets'
import { data } from './sim.data'

// The run the model is fed by says how fast a core of the bench host is, on the test the presets were scored with.
// A run without the score falls back to the other run, then to the constant, and only then to no score at all.
const scored = [data.ramp, data.latency].map((run) => run?.host.stress_ng_div16).find((score) => typeof score === 'number')
export const HOST = {
    score: (scored as number | undefined) ?? HOST_SCORE,
    // The version of stress-ng behind the host's score. The presets' scores name theirs in presets.ts.
    tool: [data.ramp, data.latency].map((run) => run?.host.stress_ng).find(Boolean) ?? null,
    cpu: (data.ramp ?? data.latency)?.host.cpu ?? null,
}
// A core of each server on offer against a core of the bench host, by the one test both were scored with
const speeds = HOST.score ? SERVERS.flatMap((preset) => (preset.score ? [preset.score / (HOST.score as number)] : [])) : []
export const SPEEDS = speeds.length ? { low: Math.min(...speeds), high: Math.max(...speeds) } : null
// Whether any action on any stack has a cost per request, which is what a capacity needs. False while only latency
// figures are published: then nothing is modelled, and the controls that feed the model are switched off.
export const CAPABLE = ACTIONS.some((action) => STACKS.some((stack) => (['a', 'b'] as const).some((variant) => levelOf(paramsFor(data, stack, action.workload, variant)) === 3)))

// What the action bar posts when nothing has been typed
const STOCK_BELLOW = 'Found the good waterhole. Telling the herd.'

// Seconds of the model's queue per step, and how far a visitor who asked for no motion is taken ahead at once
const DT = 0.1
const SETTLE = 60
const TICK_MS = 200
export const SLOW = 10

export interface PaneView {
    index: number
    letter: string
    pane: Pane
    server: Ec2Preset
    name: string
    config: Config
    // The chosen action on this stack, and the empty request beside it
    params: Params | null
    level: Level
    floor: number | null
    floorTag: Provenance
    mix: Action[]
    // The chosen action is part of the offered load
    inMix: boolean
    cap: Capacity
    // The offered load is at or over the modelled limit: the steady figures stop at the edge of it, and the queue takes over
    saturated: boolean
    // The response time of the chosen action with no backlog, seconds
    quiet: { p50: number; p95: number } | null
    provenance: Provenance
}

export interface Run {
    id: number
    action: ActionDef
    load: number
    slow: boolean
    outcomes: Outcome[]
    done: boolean[]
    finished: boolean
    skipped: boolean
}

function create(initial?: State) {
    const state = reactive<State>(initial ?? defaultState())
    // What the visitor is doing inside the app. The same in every pane, and not part of a link.
    const ui = reactive({
        active: 0,
        draft: '',
        posted: STOCK_BELLOW,
        composing: false,
        invalid: false,
        remember: false,
        forage: '',
        invitees: 'dot@herd.example\nbertram@herd.example\nprudence@herd.example\nmonty, at the waterhole',
    })
    const paused = ref(false)
    const slow = ref(false)
    const reduced = ref(false)
    const mounted = ref(false)

    const chosen = computed(() => actionById(state.action) ?? ACTIONS[0])
    const mix = computed(() => mixFor(state, data))
    const database = computed(() => RDS_PRESETS.find((preset) => preset.type === state.database) ?? RDS_PRESETS[0])

    const views = computed<PaneView[]>(() =>
        state.panes.map((pane, index) => {
            const server = SERVERS.find((preset) => preset.type === pane.server) ?? SERVERS[0]
            const config: Config = { stack: pane.stack, instances: pane.instances, instance: server, database: database.value, hostScore: HOST.score, assumptions: state.assumptions }
            const params = paramsFor(data, pane.stack, chosen.value.workload, pane.variant)
            const actions = modelMix(mix.value, data, pane)
            const inMix = params !== null && mix.value.entries.some((entry) => entry.action.id === chosen.value.id)
            // Outside the mix the action is shown at no load of its own
            const own = params?.base ? (inMix ? steady(actions, config, state.load) : steady([{ share: 1, params }], config, 0)).actions.find((entry) => entry.workload === params.workload) : null
            const ping = paramsFor(data, pane.stack, PING, pane.variant)
            const cap = capacity(actions, config)
            // A measured figure stops being one as soon as the model scales it or an assumption is added to it
            const tag = (level: Level): Provenance => (level === 3 || state.assumptions.networkMs > 0 ? 'modelled' : 'measured')

            return {
                index,
                letter: 'ABCD'[index],
                pane,
                server,
                name: `${STACK_LABEL[pane.stack]}, ${VARIANT_LABEL[pane.variant]}`,
                config,
                params,
                level: levelOf(params),
                floor: ping?.base ? steady([{ share: 1, params: ping }], config, 0).p50 : null,
                floorTag: tag(levelOf(ping)),
                mix: actions,
                inMix,
                cap,
                saturated: inMix && cap.limit !== null && state.load >= cap.limit,
                quiet: own ? { p50: own.p50, p95: own.p95 } : null,
                provenance: tag(levelOf(params)),
            }
        }),
    )

    // The view a visitor starts from. Where a capacity is modelled the load starts just under the lowest limit among
    // the panes, which is where configurations begin to differ; a load far below every limit shows nothing.
    function level(fresh: State): State {
        const limits = fresh.panes.flatMap((pane) => {
            const params = paramsFor(data, pane.stack, (actionById(fresh.action) ?? ACTIONS[0]).workload, pane.variant)
            const server = SERVERS.find((preset) => preset.type === pane.server) ?? SERVERS[0]
            const limit = params ? capacity([{ share: 1, params }], { stack: pane.stack, instances: pane.instances, instance: server, database: database.value, hostScore: HOST.score, assumptions: fresh.assumptions }).limit : null

            return limit === null ? [] : [limit]
        })
        if (limits.length) fresh.load = [...LOADS].reverse().find((load) => load <= 0.9 * Math.min(...limits)) ?? LOADS[0]

        return fresh
    }
    const start = () => level(defaultState())
    if (!initial) Object.assign(state, start())

    const fastest = computed(() => Math.min(...views.value.flatMap((view) => (view.quiet && !view.saturated ? [view.quiet.p50] : []))))
    // The input size the chosen action was measured at. The same on every target of a run.
    const sizeOf = (action: ActionDef) => [...(data.ramp?.cells ?? []), ...(data.latency?.cells ?? [])].find((cell) => cell.workload === action.workload)?.n ?? null

    // ---- The model's queue, one per pane, stepped in real time while a pane is at or over its limit
    const queues: QueueState[] = []
    const live = ref<(Live | null)[]>([])
    // A backlog somewhere: the queues have to be stepped until it has gone
    const moving = ref(false)

    function advance(seconds: number) {
        live.value = views.value.map((view, index) => {
            const limit = view.cap.limit
            if (limit === null) {
                queues[index] = emptyQueue()

                return null
            }
            const options = stepOptions(view.pane.stack, mixEta(view.mix), state.assumptions)
            let result = step((queues[index] ??= emptyQueue()), DT, state.load, limit, options)
            for (let elapsed = DT; elapsed < seconds - 1e-9; elapsed += DT) result = step(result.state, DT, state.load, limit, options)
            queues[index] = result.state

            // An action outside the offered mix is shown with no load of its own, so it meets no queue either
            return view.inMix ? liveOf(result, state.load) : null
        })
        queues.length = views.value.length
        moving.value = queues.some((queue) => queue.queued >= 1)
    }
    // Without motion the queue is not animated: each change jumps to where a minute of it leads
    const sync = () => advance(reduced.value ? SETTLE : DT)

    // ---- One action, performed in every pane at once
    const run = ref<Run | null>(null)
    // Modelled seconds since the click, and whether a real second has passed
    const elapsed = ref(0)
    const still = ref(false)
    // Three real seconds in: time to offer a way out
    const long = ref(false)
    const summary = ref('')
    let clicks = 0
    let frame = 0
    let started = 0

    const describe = (view: PaneView, outcome: Outcome) =>
        `${view.letter}, ${view.name}: ` +
        (outcome.kind === 'answered'
            ? `about ${duration(outcome.seconds as number)}`
            : { refused: 'turned away, 503', timeout: `no answer after ${state.assumptions.timeout} s`, down: 'nothing answered in time, 502', unmeasured: 'not measured yet' }[outcome.kind])

    function finish(skipped = false) {
        const current = run.value
        if (!current || current.finished) return
        cancelAnimationFrame(frame)
        current.done = current.done.map(() => true)
        current.finished = true
        current.skipped = skipped
        elapsed.value = Infinity
        const under = current.outcomes.every((outcome) => outcome.kind === 'answered' && (outcome.seconds as number) < 0.1)
        summary.value =
            `${current.action.label}${CAPABLE ? `, at ${count(current.load)} requests a second` : ''}. ` +
            views.value.map((view, index) => describe(view, current.outcomes[index])).join('. ') +
            (under && current.outcomes.length > 1 ? '. All under 100 ms: most people could not tell them apart.' : '.')
    }

    function loop(now: number) {
        const current = run.value
        if (!current) return
        const real = (now - started) / 1000
        elapsed.value = real / (current.slow ? SLOW : 1)
        still.value = real >= 1
        long.value = real >= 3
        current.outcomes.forEach((outcome, index) => {
            if (!current.done[index] && elapsed.value >= (outcome.seconds ?? 0)) current.done[index] = true
        })
        if (current.done.every(Boolean)) finish()
        else frame = requestAnimationFrame(loop)
    }

    function perform(id: string) {
        const action = actionById(id)
        if (!action) return
        if (run.value && !run.value.finished) finish(true)
        state.action = id
        if (id === 'remembered') ui.remember = true
        if (id === 'flappers') ui.remember = false
        if (id === 'post') Object.assign(ui, { posted: ui.draft.trim() || STOCK_BELLOW, draft: '', composing: false, invalid: false })
        sync()
        // ponytail: a click waits the median, and meets the queue as it stands at that instant (the wait of the requests
        // being answered now). Drawing each click from the modelled distribution would show the tail; it needs the
        // whole distribution, which the model does not give for a mix.
        const u = random(++clicks)
        const outcomes = views.value.map((view, index) => outcomeOf(view.quiet?.p50 ?? null, live.value[index] ?? null, state.load, u, state.assumptions.timeout))
        run.value = { id: clicks, action, load: state.load, slow: slow.value, outcomes, done: outcomes.map(() => false), finished: false, skipped: false }
        elapsed.value = 0
        still.value = false
        long.value = false
        summary.value = ''
        started = performance.now()
        frame = requestAnimationFrame(loop)
    }

    // ---- Panes
    function addPane() {
        if (state.panes.length < MAX_PANES) state.panes.push({ ...state.panes[state.panes.length - 1] })
    }
    function removePane(index: number) {
        if (state.panes.length < 2) return
        state.panes.splice(index, 1)
        queues.splice(index, 1)
        ui.active = Math.min(ui.active, state.panes.length - 1)
    }
    function apply(patch: Partial<State>, relevel = false) {
        Object.assign(state, JSON.parse(JSON.stringify(patch)))
        if (relevel) level(state)
        ui.active = 0
    }
    const reset = () => apply(start())

    // ---- What a decision would rest on, per pane, for the offered load taken as the peak
    // ponytail: recomputed on every change, a few milliseconds for four panes. If dragging the load slider ever
    // stutters, compute this from a debounced copy of the state.
    const decisions = computed(() => {
        const slo = { p95: state.slo / 1000, errorShare: SLO_ERRORS }
        const rows = views.value.map((view) => {
            const single = capacity(view.mix, { ...view.config, instances: 1 })
            // The assumption that moves this capacity most gives the range shown beside it
            const widest = sensitivity((assumptions) => capacity(view.mix, { ...view.config, instances: 1, assumptions }).limit, state.assumptions)[0]
            const fleet = instancesNeeded(view.mix, view.config, state.load, state.assumptions.headroom, slo)
            const sized = fleet.instances === null ? null : { ...view.config, instances: fleet.instances }
            const cost = sized ? monthlyCost({ hourly: view.server.hourly, instances: sized.instances, databaseHourly: database.value.hourly, discount: state.assumptions.discount }) : null

            return {
                view,
                single,
                range: widest?.spread && widest.low !== null && widest.high !== null ? { key: widest.key, low: Math.min(widest.low, widest.high), high: Math.max(widest.low, widest.high) } : null,
                atSlo: capacityAtSlo(view.mix, view.config, slo),
                fleet,
                cost,
                perMillion: cost ? costPerMillion(cost.total, state.load) : null,
                over: sized ? overload(view.mix, sized) : null,
                saving: null as number | null,
                months: null as number | null,
            }
        })
        // Break-even is against configuration A, taken as what runs today
        const today = rows[0].cost
        for (const row of rows.slice(1)) {
            if (!today || !row.cost) continue
            row.saving = today.total - row.cost.total
            row.months = state.rewrite === null ? null : breakEven(row.saving, state.rewrite)
        }

        return rows
    })
    const ranking = computed(() => sensitivity((assumptions) => capacity(views.value[0].mix, { ...views.value[0].config, assumptions }).limit, state.assumptions))

    // Timers, the address bar and the motion preference exist only in a browser
    let timer: ReturnType<typeof setInterval> | undefined
    let motion: MediaQueryList | undefined
    const readMotion = () => (reduced.value = motion?.matches ?? false)

    onMounted(() => {
        mounted.value = true
        if (location.search.length > 1) Object.assign(state, decode(location.search.slice(1)))
        motion = matchMedia('(prefers-reduced-motion: reduce)')
        readMotion()
        motion.addEventListener('change', readMotion)
        sync()

        timer = setInterval(() => {
            // Nothing is stepped while every pane is under its limit with no backlog: the page is then at rest
            if (!paused.value && !reduced.value && (moving.value || views.value.some((view) => view.cap.limit !== null && state.load >= view.cap.limit))) advance(TICK_MS / 1000)
        }, TICK_MS)
        // The state a link carries. history.state is VitePress's own (scroll position) and is passed through.
        watch(state, () => history.replaceState(history.state, '', `${location.pathname}?${encode(state)}${location.hash}`), { deep: true })
        watch([() => state.load, () => views.value.map((view) => view.cap.limit).join()], () => {
            if (reduced.value || !moving.value) sync()
        })
    })
    onBeforeUnmount(() => {
        clearInterval(timer)
        cancelAnimationFrame(frame)
        motion?.removeEventListener('change', readMotion)
    })

    return {
        data, state, ui, paused, slow, reduced, mounted, chosen, mix, database, views, fastest, sizeOf, live, moving, run, elapsed, still, long, summary,
        perform, finish, addPane, removePane, apply, reset, decisions, ranking,
    }
}

export type Simulator = ReturnType<typeof create>
const KEY: InjectionKey<Simulator> = Symbol('simulator')

export function provideSimulator(initial?: State) {
    const simulator = create(initial)
    provide(KEY, simulator)

    return simulator
}

export const useSimulator = () => inject(KEY) as Simulator
