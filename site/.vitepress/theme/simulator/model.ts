// The simulator's model. Pure functions over the published ramp and latency cells: nothing here reads the
// clock, the DOM or a random number, so it runs the same on the server, in the browser and in model.check.ts.
//
// The model is an open queueing network: one CPU station per app instance, one shared database station,
// and a pool of workers (PHP) or connections (Rust, Go) per instance. What a request costs at each station
// comes from the throughput ramp; everything about a machine that was not on the bench is an assumption
// from ASSUMPTIONS. Times are seconds and rates are requests per second unless a name says otherwise.

export type Stack = 'php-fpm' | 'php-octane' | 'rust' | 'go'

// measured: copied from a run file. derived: computed from measured figures alone.
// assumed: an adjustable input. modelled: derived, but through one or more assumptions.
export type Provenance = 'measured' | 'derived' | 'assumed' | 'modelled'

// The class of every figure the functions below return, by "result.field"
export const PROVENANCE: Record<string, Provenance> = {
    'params.a': 'derived',
    'params.d': 'derived',
    'params.base': 'measured',
    'params.eta': 'derived',
    'params.ceiling': 'measured',
    'params.oneClientRate': 'measured',
    'capacity.limit': 'modelled',
    'capacity.stations': 'modelled',
    'capacity.measuredTo': 'derived',
    'capacity.speed': 'modelled',
    'steady.p50': 'modelled',
    'steady.p95': 'modelled',
    'steady.errorShare': 'modelled',
    'step.goodput': 'modelled',
    'step.errors': 'modelled',
    'step.wait': 'modelled',
    // Staying degraded after the load falls back is a consequence of the model. No run has measured it.
    'step.stuck': 'modelled',
    'slo.rate': 'modelled',
    'instances.instances': 'modelled',
    'cost.app': 'modelled',
    'cost.database': 'modelled',
    'cost.perMillion': 'modelled',
    'overload.goodput': 'modelled',
    'overload.errorShare': 'modelled',
    'breakEven.months': 'modelled',
}

// The steps bench/run.sh offers in a ramp. A run file carries its own in settings.steps.
export const LADDER = [10, 25, 50, 100, 200, 400, 800, 1200, 1600, 2400, 3200, 4800, 6400, 9600, 12800]

// Below this at the first failed step, the target still had CPU to spare: something else gave out (as on the results page)
const CPU_EXHAUSTED = 80
// Below this at the last held step, CPU per request is still falling with the rate on the bench host
const CPU_TRUSTED = 50
// The queue formulas assume a steady state, which a station this busy takes minutes to reach
const RHO_CLAMP = 0.95

const BLOCKING: Record<Stack, boolean> = { 'php-fpm': true, 'php-octane': true, rust: false, go: false }

// What a server does with a request whose client has gone (findings: dropped handlers). PHP runs it to the end.
// Laravel Rust stops the handler. Laravel Go cancels the request's context and the handler decides: taken as dropped.
export const ON_TIMEOUT: Record<Stack, 'finish' | 'drop'> = { 'php-fpm': 'finish', 'php-octane': 'finish', rust: 'drop', go: 'drop' }

// ---------------------------------------------------------------------------------------------------------
// Assumptions
// ---------------------------------------------------------------------------------------------------------

export interface Assumptions {
    smtYield: number
    sigma: number
    kappa: number
    fpmWorkersPerVcpu: number
    octaneWorkersPerVcpu: number
    poolPerInstance: number
    speedError: number
    networkMs: number
    variability: number
    capAtMeasured: number
    queueLimit: number
    timeout: number
    qRef: number
    headroom: number
    discount: number
}

export interface Assumption {
    key: keyof Assumptions
    default: number
    min: number
    max: number
    unit: string
    description: string
}

export const ASSUMPTIONS: Assumption[] = [
    { key: 'smtYield', default: 1.25, min: 1, max: 1.4, unit: 'cores', description: 'How many cores of work two hyperthreads on one core do together.' },
    { key: 'sigma', default: 0.05, min: 0, max: 0.15, unit: 'share', description: 'Share of the work that cannot be spread over more cores. Nothing was measured on more than one CPU.' },
    { key: 'kappa', default: 0, min: 0, max: 0.01, unit: 'share', description: 'Extra cost of cores keeping each other in step, which makes large machines scale worse.' },
    { key: 'fpmWorkersPerVcpu', default: 20, min: 5, max: 50, unit: 'workers', description: 'PHP-FPM workers per vCPU. The bench ran 20 on one CPU.' },
    { key: 'octaneWorkersPerVcpu', default: 4, min: 1, max: 16, unit: 'workers', description: 'Octane workers per vCPU. The bench ran 4 on one CPU.' },
    { key: 'poolPerInstance', default: 20, min: 5, max: 100, unit: 'connections', description: 'Database connections each Rust or Go instance may hold. The bench ran 20.' },
    { key: 'speedError', default: 1, min: 0.75, max: 1.75, unit: 'factor', description: 'Correction to the speed of a core relative to the bench host. The scores come from one narrow test, and other benchmarks rank processors differently.' },
    { key: 'networkMs', default: 0, min: 0, max: 10, unit: 'ms', description: 'Network time per request between app and database that the bench, on one machine, did not have.' },
    { key: 'variability', default: 1, min: 0.5, max: 3, unit: 'factor', description: 'How uneven arrivals and request sizes are. 1 is the textbook case, higher means longer queues.' },
    { key: 'capAtMeasured', default: 1, min: 0, max: 1, unit: 'on/off', description: 'Never credit a stack with more per CPU than a run showed, where its own CPU was not the limit.' },
    { key: 'queueLimit', default: 511, min: 50, max: 5000, unit: 'requests', description: "Requests that may wait before new ones are refused. PHP-FPM's default backlog on Linux is 511." },
    { key: 'timeout', default: 30, min: 1, max: 120, unit: 's', description: 'How long a client waits before giving up.' },
    { key: 'qRef', default: 500, min: 100, max: 2000, unit: 'requests', description: 'Backlog at which the measured loss under overload applies in full. The bench allowed 500 in flight.' },
    { key: 'headroom', default: 0.3, min: 0, max: 0.6, unit: 'share', description: 'Share of capacity kept free at the peak.' },
    { key: 'discount', default: 0, min: 0, max: 0.7, unit: 'share', description: 'Discount on the on-demand price, for savings plans, reserved or spot capacity.' },
]

export const defaults = (): Assumptions => Object.fromEntries(ASSUMPTIONS.map((item) => [item.key, item.default])) as unknown as Assumptions

export interface Sensitivity {
    key: keyof Assumptions
    base: number | null
    low: number | null
    high: number | null
    // Relative width of the output across the assumption's range, null where the output could not be computed
    spread: number | null
}

// Reruns one headline output with each assumption at the ends of its range, widest effect first
export function sensitivity(output: (assumptions: Assumptions) => number | null, base: Assumptions = defaults()): Sensitivity[] {
    const reference = output(base)

    return ASSUMPTIONS.map((item) => {
        const low = output({ ...base, [item.key]: item.min })
        const high = output({ ...base, [item.key]: item.max })
        const spread = reference && low !== null && high !== null ? Math.abs(high - low) / Math.abs(reference) : null

        return { key: item.key, base: reference, low, high, spread }
    }).sort((a, b) => (b.spread ?? -1) - (a.spread ?? -1))
}

// ---------------------------------------------------------------------------------------------------------
// From a run file to parameters
// ---------------------------------------------------------------------------------------------------------

// A cell of a ramp run, as bench/publish.py ramp_cell writes it. Runs published before the per-step fields
// existed lack the optional ones, and no capacity is derived from those.
export interface RampCell {
    target: string
    workload: string
    variant: 'a' | 'b'
    n: number
    passes: number
    max_rate: number
    max_rate_min: number
    max_rate_max: number
    capped: boolean
    p50_ms: number | null
    p95_ms: number | null
    cpu_pct_at_limit: number | null
    cpu_pct_at_held?: number | null
    db_cpu_pct_at_held?: number | null
    db_cpu_pct_at_limit?: number | null
    // CPU-seconds per request, taken per pass: the form to prefer, since passes can hold different steps
    cpu_s_per_req?: number | null
    db_cpu_s_per_req?: number | null
    rate_at_limit?: number | null
    p50_min_ms?: number | null
    p95_at_min_ms?: number | null
}

// A cell of a latency run. rate_target is "1 vus" for a workload measured with one client sending back to back.
export interface LatencyCell {
    target: string
    workload: string
    variant: 'a' | 'b'
    n: number
    rate_target: number | string
    rate_achieved?: number
    passes?: number
    p50_ms: number
    p95_ms: number
}

export interface Params {
    stack: Stack
    workload: string
    variant: 'a' | 'b'
    n: number
    // Where the figures come from. Only "ramp" supports a capacity.
    source: 'ramp' | 'latency' | 'one-client'
    // CPU-seconds one request costs the target, and the database, on the bench host
    a: number | null
    d: number | null
    // Response time with no queue: the fastest held step of the ramp, or the latency run where there is no ramp
    base: { p50: number; p95: number } | null
    // Share of its capacity the target still delivered when overloaded. Null where its CPU was not the limit.
    eta: number | null
    // The measured ceiling lies between held and next. low and high are the slowest and fastest pass.
    ceiling: { held: number; next: number | null; low: number; high: number } | null
    limiter: 'app-cpu' | 'other' | 'not-reached' | 'unknown'
    // Requests per second one client got through, for workloads with no ramp
    oneClientRate: number | null
    // Plain sentences on where these figures are weak, for the page to show
    quality: string[]
}

const seconds = (ms: number | null | undefined) => (ms === null || ms === undefined ? null : ms / 1000)

export function deriveParams(ramp: RampCell | null, latency: LatencyCell | null = null, ladder: number[] = LADDER): Params {
    const cell = ramp ?? latency
    if (!cell) throw new Error('deriveParams needs a ramp cell or a latency cell')

    const head = { stack: cell.target as Stack, workload: cell.workload, variant: cell.variant, n: cell.n }
    const quality: string[] = []
    const passes = (count: number | undefined) => {
        if ((count ?? 1) < 2) quality.push('Measured in a single pass, so there is no range to check it against.')
    }

    if (!ramp || !ramp.max_rate) {
        const oneClient = typeof latency?.rate_target === 'string'
        if (ramp) quality.push('The target held no step of the ramp.')
        quality.push(
            oneClient
                ? 'Measured at one client only. There is no ramp for this workload, so no capacity is modelled.'
                : 'No ramp for this workload yet. Only its latency at one fixed rate is known, so no capacity is modelled.',
        )
        passes(latency?.passes)

        return {
            ...head,
            source: oneClient ? 'one-client' : 'latency',
            a: null,
            d: null,
            base: latency ? { p50: latency.p50_ms / 1000, p95: latency.p95_ms / 1000 } : null,
            eta: null,
            ceiling: null,
            limiter: 'unknown',
            oneClientRate: oneClient ? (latency?.rate_achieved ?? null) : null,
            quality,
        }
    }

    const held = ramp.max_rate
    const cpuHeld = ramp.cpu_pct_at_held ?? null
    const cpuLimit = ramp.cpu_pct_at_limit ?? null
    const a = ramp.cpu_s_per_req ?? (cpuHeld === null ? null : cpuHeld / 100 / held)
    const dbHeld = ramp.db_cpu_pct_at_held ?? null
    const limiter = ramp.capped ? 'not-reached' : cpuLimit === null ? 'unknown' : cpuLimit >= CPU_EXHAUSTED ? 'app-cpu' : 'other'
    const rateAtLimit = ramp.rate_at_limit ?? null
    const next = ladder.find((rate) => rate > held) ?? null

    passes(ramp.passes)
    if (a === null) quality.push('This run file predates the per-step CPU figures, so the cost of a request cannot be derived from it.')
    if (cpuHeld !== null && cpuHeld < CPU_TRUSTED) {
        quality.push(`CPU per request was read at ${Math.round(cpuHeld)}% CPU. On the bench host it keeps falling as the rate rises, so the true cost may be lower.`)
    }
    if (ramp.max_rate_min !== ramp.max_rate_max && ramp.cpu_s_per_req == null) quality.push('The passes did not agree on the highest step held, so the CPU figure mixes two steps.')
    if (limiter === 'other') quality.push(`The target had CPU to spare (${Math.round(cpuLimit as number)}%) when it stopped keeping up. Something else was the limit.`)
    if (limiter === 'not-reached') quality.push('The target held the top step of the ramp. Its ceiling was not found.')
    if (dbHeld === null) quality.push('Database CPU was not measured in this run, so the database is left out of the model.')

    return {
        ...head,
        source: 'ramp',
        a,
        d: ramp.db_cpu_s_per_req ?? (dbHeld === null ? null : dbHeld / 100 / held),
        base: { p50: seconds(ramp.p50_min_ms ?? ramp.p50_ms) ?? 0, p95: seconds(ramp.p95_at_min_ms ?? ramp.p95_ms) ?? 0 },
        // Completed per CPU-second when overloaded, against the same figure when keeping up
        eta: limiter === 'app-cpu' && a !== null && rateAtLimit && cpuLimit ? Math.min(1, (rateAtLimit / (cpuLimit / 100)) * a) : null,
        ceiling: { held, next, low: ramp.max_rate_min, high: ramp.max_rate_max },
        limiter,
        oneClientRate: null,
        quality,
    }
}

// ---------------------------------------------------------------------------------------------------------
// Queueing
// ---------------------------------------------------------------------------------------------------------

// Probability that an arrival has to queue at a station of c servers offered E = rate x service time, E < c.
// Erlang B by its inverse recursion, which stays stable for hundreds of servers, then B to C.
export function erlangC(servers: number, offered: number): number {
    let inverseB = 1
    for (let j = 1; j <= servers; j++) inverseB = 1 + (j / offered) * inverseB
    const b = 1 / inverseB
    const rho = offered / servers

    return b / (1 - rho * (1 - b))
}

// Time spent queueing at an M/M/c station: the mean, or the given percentile (0.95 for p95). Infinite at or past saturation.
export function queueWait(servers: number, service: number, rate: number, percentile?: number): number {
    const rho = (rate * service) / servers
    if (rho >= 1) return Infinity
    if (rate <= 0) return 0
    const c = erlangC(servers, rate * service)
    const scale = service / (servers * (1 - rho))

    return percentile === undefined ? c * scale : Math.max(0, Math.log(c / (1 - percentile))) * scale
}

// Universal Scalability Law: how many cores of work n cores do
export const usl = (n: number, sigma: number, kappa: number) => n / (1 + sigma * (n - 1) + kappa * n * (n - 1))

// ---------------------------------------------------------------------------------------------------------
// Capacity of a configuration
// ---------------------------------------------------------------------------------------------------------

// The part of an EC2 or RDS preset the model reads. score is the single-core benchmark figure, see presets.ts.
export interface Machine {
    vcpus: number
    cores: number
    threadsPerCore: number
    score: number | null
}

export interface Action {
    share: number
    params: Params
}

export interface Config {
    stack: Stack
    instances: number
    instance: Machine
    // Null leaves the database out, as do actions whose database CPU was not measured
    database: Machine | null
    // The bench host's score on the same benchmark as the presets. Null is a placeholder that makes every
    // machine exactly as fast as the bench host, which is wrong: the page must say so until it is measured.
    hostScore: number | null
    // Workers per instance for the PHP stacks, where the visitor sets it. Otherwise from the assumptions.
    workers?: number
    assumptions: Assumptions
}

export type StationName = 'app-cpu' | 'workers' | 'pool' | 'database'

interface Station {
    name: StationName
    servers: number
    // Seconds one server is busy per request
    service: number
    perInstance: boolean
}

export interface Capacity {
    // Requests per second the configuration is modelled to take. Null where an action has no measured cost.
    limit: number | null
    station: StationName | null
    // "unmeasured": the limit rests on a cost per request from a run in which the target's CPU never filled
    limitedBy: StationName | 'unmeasured'
    stations: Record<StationName, number | null>
    // Highest rate this mix was actually measured at, on the bench's one CPU. Anything beyond is extrapolation.
    measuredTo: number | null
    // Workloads in the mix whose own limit on the bench was not the target's CPU
    unverified: string[]
    speed: number
    speedIsPlaceholder: boolean
    notes: string[]
}

export const speedFactor = (score: number | null, hostScore: number | null) => (score && hostScore ? score / hostScore : 1)

const mixOf = (mix: Action[]) => {
    const total = mix.reduce((sum, action) => sum + action.share, 0)

    return mix.filter((action) => action.share > 0).map((action) => ({ weight: action.share / total, params: action.params }))
}

// Cores of work a machine does: hyperthreaded pairs count for less than two, and more cores lose some to each other
const coresOfWork = (machine: Machine, assumptions: Assumptions) =>
    usl(machine.cores * (machine.threadsPerCore > 1 ? assumptions.smtYield : 1), assumptions.sigma, assumptions.kappa)

function stationsOf(mix: Action[], config: Config): { stations: Station[]; speed: number; complete: boolean; database: boolean } {
    const actions = mixOf(mix)
    const { assumptions, instance, database, stack } = config
    const speed = speedFactor(instance.score, config.hostScore) * assumptions.speedError
    const network = assumptions.networkMs / 1000
    const complete = actions.length > 0 && actions.every(({ params }) => params.a !== null && params.base !== null)
    if (!complete) return { stations: [], speed, complete, database: false }

    const sum = (pick: (params: Params) => number) => actions.reduce((total, { weight, params }) => total + weight * pick(params), 0)
    // Where the target's CPU was not the limit, its cost per request was never seen to fill a CPU. Unless switched
    // off, such an action is charged at least what its measured ceiling implies.
    const cost = (params: Params) =>
        assumptions.capAtMeasured && params.limiter !== 'app-cpu' && params.ceiling ? Math.max(params.a as number, 1 / params.ceiling.held) : (params.a as number)
    const wait = (params: Params) => Math.max(0, (params.base as { p50: number }).p50 - (params.a as number))

    const stations: Station[] = [{ name: 'app-cpu', servers: instance.cores, service: (sum(cost) * instance.cores) / (speed * coresOfWork(instance, assumptions)), perInstance: true }]

    if (BLOCKING[stack]) {
        // A PHP worker is held for the whole request, waiting on the database included
        const perVcpu = stack === 'php-fpm' ? assumptions.fpmWorkersPerVcpu : assumptions.octaneWorkersPerVcpu
        const workers = Math.max(1, Math.round(config.workers ?? perVcpu * instance.vcpus))
        stations.push({ name: 'workers', servers: workers, service: sum((params) => wait(params) + (params.a as number) / speed) + network, perInstance: true })
    } else {
        // ponytail: all the time a request is not on the CPU is counted as holding a connection, which is too much
        // for requests that barely touch the database. It errs low on capacity. Replace with database time per request
        // once the harness records it.
        const hold = sum(wait) + network
        if (hold > 0) stations.push({ name: 'pool', servers: Math.max(1, Math.round(assumptions.poolPerInstance)), service: hold, perInstance: true })
    }

    const hasDatabase = database !== null && actions.every(({ params }) => params.d !== null)
    if (hasDatabase && sum((params) => params.d as number) > 0) {
        const dbSpeed = speedFactor(database.score, config.hostScore) * assumptions.speedError
        stations.push({ name: 'database', servers: database.cores, service: (sum((params) => params.d as number) * database.cores) / (dbSpeed * coresOfWork(database, assumptions)), perInstance: false })
    }

    return { stations, speed, complete, database: hasDatabase }
}

const stationLimit = (station: Station, instances: number) => ((station.perInstance ? instances : 1) * station.servers) / station.service

export function capacity(mix: Action[], config: Config): Capacity {
    const actions = mixOf(mix)
    const { stations, speed, complete, database } = stationsOf(mix, config)
    const limits: Record<StationName, number | null> = { 'app-cpu': null, workers: null, pool: null, database: null }
    for (const station of stations) limits[station.name] = stationLimit(station, config.instances)

    const binding = stations.reduce<Station | null>((lowest, station) => (!lowest || stationLimit(station, config.instances) < stationLimit(lowest, config.instances) ? station : lowest), null)
    const unverified = actions.filter(({ params }) => params.limiter !== 'app-cpu').map(({ params }) => params.workload)
    const measured = actions.every(({ params }) => params.ceiling)
    const notes: string[] = []

    if (!complete) notes.push('At least one action has no measured cost per request, so no capacity is modelled for this mix.')
    if (config.hostScore === null) notes.push('The bench host has no benchmark score yet: every machine is taken to be as fast as the bench host.')
    if (complete && !database) notes.push('The database is not in this figure: its CPU per request was not measured for every action, or no database was chosen.')
    if (BLOCKING[config.stack]) notes.push('The worker limit uses the time a request takes when the server is quiet. Octane stopped sooner than that on the bench.')

    return {
        limit: binding ? stationLimit(binding, config.instances) : null,
        station: binding?.name ?? null,
        limitedBy: !binding || (binding.name === 'app-cpu' && unverified.length > 0) ? 'unmeasured' : binding.name,
        stations: limits,
        measuredTo: measured ? 1 / actions.reduce((total, { weight, params }) => total + weight / (params.ceiling as { held: number }).held, 0) : null,
        unverified,
        speed,
        speedIsPlaceholder: config.hostScore === null || config.instance.score === null,
        notes,
    }
}

// ---------------------------------------------------------------------------------------------------------
// Steady-state response time
// ---------------------------------------------------------------------------------------------------------

export interface Steady {
    rate: number
    limit: number | null
    // Offered rate over the limit
    rho: number | null
    // Share-weighted over the actions. ponytail: that is not the percentile of the mixture, which would need the
    // whole distribution. It is exact for a single action; show per-action figures where the mix is uneven.
    p50: number | null
    p95: number | null
    // Share of requests modelled to wait longer than the client's timeout
    errorShare: number
    // A station was above the range the queue formulas hold for, and was held at that edge
    clamped: boolean
    // The offered rate is at or over the limit: the queue grows without end and step() is the model to use
    saturated: boolean
    actions: { workload: string; p50: number; p95: number }[]
}

export function steady(mix: Action[], config: Config, rate: number): Steady {
    const { limit } = capacity(mix, config)
    const { stations, speed } = stationsOf(mix, config)
    const { assumptions } = config
    let clamped = false
    let errorShare = 0
    const waits = { p50: 0, p95: 0 }

    for (const station of stations) {
        const edge = (RHO_CLAMP * station.servers) / station.service
        const offered = rate / (station.perInstance ? config.instances : 1)
        const arriving = Math.min(offered, edge)
        clamped ||= offered > edge
        // Queue waits grow in proportion to how uneven arrivals and service are (Kingman, Allen and Cunneen)
        waits.p50 += queueWait(station.servers, station.service, arriving, 0.5) * assumptions.variability
        waits.p95 += queueWait(station.servers, station.service, arriving, 0.95) * assumptions.variability
        if (arriving > 0) {
            const rho = (arriving * station.service) / station.servers
            errorShare += erlangC(station.servers, arriving * station.service) * Math.exp((-station.servers * (1 - rho) * assumptions.timeout) / (station.service * assumptions.variability))
        }
    }

    // On another machine the CPU part of the quiet response time scales with the speed of a core
    const quiet = (params: Params, key: 'p50' | 'p95') => {
        const base = (params.base as { p50: number; p95: number })[key]
        const a = params.a ?? 0

        return Math.max(base - a, 0) + a / speed + assumptions.networkMs / 1000
    }
    const actions = mixOf(mix).filter(({ params }) => params.base)
    const perAction = actions.map(({ params }) => ({ workload: params.workload, p50: quiet(params, 'p50') + waits.p50, p95: quiet(params, 'p95') + waits.p95 }))
    const weighted = (key: 'p50' | 'p95') => (actions.length ? actions.reduce((total, { weight }, index) => total + weight * perAction[index][key], 0) : null)

    return {
        rate,
        limit,
        rho: limit ? rate / limit : null,
        p50: weighted('p50'),
        p95: weighted('p95'),
        errorShare: Math.min(1, errorShare),
        clamped,
        saturated: limit !== null && rate >= limit,
        actions: perAction,
    }
}

// ---------------------------------------------------------------------------------------------------------
// Time-stepped queue, for the live view and for overload
// ---------------------------------------------------------------------------------------------------------

export interface QueueState {
    t: number
    queued: number
    // Requests waiting, oldest first, grouped by when they arrived
    cohorts: { t: number; n: number }[]
}

export interface StepOptions {
    // Share of capacity left under a full backlog, from Params.eta. 1 where it was not measured.
    eta: number
    qRef: number
    queueLimit: number
    timeout: number
    onTimeout: 'finish' | 'drop'
}

export interface StepResult {
    state: QueueState
    // Requests per second, over this step: answered in time, refused at once, and answered too late or abandoned
    goodput: number
    shed: number
    late: number
    errors: number
    // Seconds the requests answered in this step had queued. Add the steady-state response time for a figure to show.
    wait: number
    // What the configuration can complete per second at this backlog
    capacity: number
    // The offered rate is under the limit and the backlog still does not drain, because the backlog itself has cut
    // capacity. MODEL ONLY: the bench measured the loss under overload, never whether a target recovers after it.
    stuck: boolean
}

export const emptyQueue = (): QueueState => ({ t: 0, queued: 0, cohorts: [] })

// Arrivals within this many seconds share a cohort, which bounds the list however small the time step
const COHORT = 0.1

export const stepOptions = (stack: Stack, eta: number | null, assumptions: Assumptions): StepOptions => ({
    eta: eta ?? 1,
    qRef: assumptions.qRef,
    queueLimit: assumptions.queueLimit,
    timeout: assumptions.timeout,
    onTimeout: ON_TIMEOUT[stack],
})

// One step of a fluid first-come-first-served queue: `rate` requests per second arrive for dt seconds at a
// configuration that completes `limit` per second when healthy. Returns a new state and leaves the old one alone.
export function step(state: QueueState, dt: number, rate: number, limit: number, options: StepOptions): StepResult {
    const t = state.t + dt
    const cohorts = state.cohorts.map((cohort) => ({ ...cohort }))
    let queued = state.queued

    const shed = Math.max(0, queued + rate * dt - options.queueLimit)
    const arrivals = rate * dt - shed
    if (arrivals > 0) {
        const last = cohorts[cohorts.length - 1]
        if (last && t - last.t < COHORT) last.n += arrivals
        else cohorts.push({ t, n: arrivals })
        queued += arrivals
    }

    // The measured loss under overload, phased in as the backlog builds
    const capacity = limit * (1 - (1 - options.eta) * Math.min(1, queued / options.qRef))
    let budget = capacity * dt
    let good = 0
    let late = 0
    let waited = 0

    while (cohorts.length && budget > 1e-12) {
        const head = cohorts[0]
        const wait = t - head.t
        const expired = wait > options.timeout
        if (expired && options.onTimeout === 'drop') {
            // The client has gone and the server stops: an error, but no work
            late += head.n
            queued -= head.n
            cohorts.shift()
            continue
        }
        const served = Math.min(head.n, budget)
        budget -= served
        head.n -= served
        queued -= served
        if (expired) late += served
        else {
            good += served
            waited += served * wait
        }
        if (head.n <= 1e-12) cohorts.shift()
    }

    return {
        state: { t, queued: Math.max(0, queued), cohorts },
        goodput: good / dt,
        shed: shed / dt,
        late: late / dt,
        errors: (shed + late) / dt,
        wait: good ? waited / good : 0,
        capacity,
        stuck: rate < limit && rate >= capacity,
    }
}

// The loss under overload for a mix: each action keeps its own share of capacity
export function mixEta(mix: Action[]): number {
    const actions = mixOf(mix).filter(({ params }) => params.a !== null)
    const healthy = actions.reduce((total, { weight, params }) => total + weight * (params.a as number), 0)
    const overloaded = actions.reduce((total, { weight, params }) => total + (weight * (params.a as number)) / (params.eta ?? 1), 0)

    return overloaded ? healthy / overloaded : 1
}

// ---------------------------------------------------------------------------------------------------------
// Decision outputs
// ---------------------------------------------------------------------------------------------------------

export interface Slo {
    // Seconds
    p95: number
    errorShare: number
}

export interface SloCapacity {
    rate: number | null
    // What stops it going higher. "saturation": the target is met right up to the edge of what the formulas cover.
    boundBy: 'latency' | 'errors' | 'saturation' | 'unmeasured'
}

// Highest rate at which the modelled p95 and error share stay within the target
export function capacityAtSlo(mix: Action[], config: Config, slo: Slo): SloCapacity {
    const { limit } = capacity(mix, config)
    if (limit === null) return { rate: null, boundBy: 'unmeasured' }

    const failure = (rate: number) => {
        const at = steady(mix, config, rate)

        return (at.p95 ?? Infinity) > slo.p95 ? 'latency' : at.errorShare > slo.errorShare ? 'errors' : null
    }
    const quiet = failure(0)
    if (quiet) return { rate: 0, boundBy: quiet }

    let low = 0
    let high = RHO_CLAMP * limit
    if (!failure(high)) return { rate: high, boundBy: 'saturation' }
    for (let i = 0; i < 40; i++) {
        const middle = (low + high) / 2
        if (failure(middle)) high = middle
        else low = middle
    }

    return { rate: low, boundBy: failure(high) as 'latency' | 'errors' }
}

export interface Fleet {
    instances: number | null
    // Why no number of instances is enough, where that is so
    reason: 'unmeasured' | 'shared-limit' | null
}

const MAX_INSTANCES = 500

// Fewest instances that carry the peak with the given share of capacity kept free
export function instancesNeeded(mix: Action[], config: Config, peak: number, headroom: number = config.assumptions.headroom, slo?: Slo): Fleet {
    let previous = -1
    for (let instances = 1; instances <= MAX_INSTANCES; instances++) {
        const sized = { ...config, instances }
        const rate = slo ? capacityAtSlo(mix, sized, slo).rate : capacity(mix, sized).limit
        if (rate === null) return { instances: null, reason: 'unmeasured' }
        if (rate * (1 - headroom) >= peak) return { instances, reason: null }
        // More instances stopped helping: the database, shared by all of them, is the limit
        if (rate <= previous) return { instances: null, reason: 'shared-limit' }
        previous = rate
    }

    return { instances: null, reason: 'shared-limit' }
}

export const HOURS_PER_MONTH = 730

export interface CostInput {
    // On-demand price of one app instance and of the database, per hour
    hourly: number
    instances: number
    databaseHourly?: number
    // Share taken off both lines
    discount?: number
}

export function monthlyCost({ hourly, instances, databaseHourly = 0, discount = 0 }: CostInput) {
    const app = hourly * instances * HOURS_PER_MONTH * (1 - discount)
    const database = databaseHourly * HOURS_PER_MONTH * (1 - discount)

    return { app, database, total: app + database }
}

// Cost of a million requests when the configuration serves `rate` on average, all month
export const costPerMillion = (monthly: number, rate: number) => (rate > 0 ? monthly / ((rate * HOURS_PER_MONTH * 3600) / 1e6) : null)

// What a burstable instance offers, from the credit figures in presets.ts
export interface Burst {
    // Share of each vCPU that can be used indefinitely
    baseline: number
    creditsPerHour: number
    maxCredits: number
    surchargePerVcpuHour: number
}

export function burstable(burst: Burst, vcpus: number, utilisation: number) {
    // One credit is one vCPU flat out for a minute
    const spentPerHour = utilisation * vcpus * 60

    return {
        // In standard mode, the share of full capacity left once the credits are gone
        sustainedShare: burst.baseline,
        // Hours a full balance lasts at this utilisation. Infinite at or under the baseline.
        hoursOfCredit: spentPerHour > burst.creditsPerHour ? burst.maxCredits / (spentPerHour - burst.creditsPerHour) : Infinity,
        // In unlimited mode, what sustained use above the baseline adds to the hourly price
        surchargeHourly: Math.max(0, utilisation - burst.baseline) * vcpus * burst.surchargePerVcpuHour,
    }
}

export interface Overload {
    offered: number
    goodput: number
    errorShare: number
    queued: number
    // Seconds the requests being answered had queued
    wait: number
}

// The configuration offered `factor` times its limit for a while: what still comes back, averaged over the last ten seconds
export function overload(mix: Action[], config: Config, factor = 1.5, duration = 60): Overload | null {
    const { limit } = capacity(mix, config)
    if (limit === null) return null

    const dt = 0.1
    const offered = factor * limit
    const options = stepOptions(config.stack, mixEta(mix), config.assumptions)
    const tail = Math.min(duration, 10)
    let state = emptyQueue()
    let good = 0
    let wait = 0
    for (let elapsed = 0; elapsed < duration - 1e-9; elapsed += dt) {
        const result = step(state, dt, offered, limit, options)
        state = result.state
        if (elapsed >= duration - tail - 1e-9) good += result.goodput * dt
        wait = result.wait
    }
    const goodput = good / tail

    return { offered, goodput, errorShare: 1 - goodput / offered, queued: state.queued, wait }
}

// Months until a monthly saving has paid for a rewrite. The cost is the visitor's figure: the model has none.
export const breakEven = (monthlySaving: number, rewriteCost: number) => (monthlySaving > 0 ? rewriteCost / monthlySaving : null)
