<script setup lang="ts">
import { withBase } from 'vitepress'
import { computed } from 'vue'
import CapacityBar from './CapacityBar.vue'
import { baseSource, count, dotsOf, duration, LEVEL_LABEL, limitSentence, MAX_INSTANCES, SERVERS, STACK_LABEL, STACKS, times, whole } from './logic'
import SimCounter from './SimCounter.vue'
import SimTag from './SimTag.vue'
import TrunkatedApp from './TrunkatedApp.vue'
import type { PaneView } from './useSimulator'
import { CAPABLE, SLOW, useSimulator } from './useSimulator'

const props = defineProps<{ view: PaneView }>()
const sim = useSimulator()
const { state, ui, data } = sim

const index = computed(() => props.view.index)
const pane = computed(() => state.panes[index.value])
const outcome = computed(() => sim.run.value?.outcomes[index.value] ?? null)
const waiting = computed(() => Boolean(outcome.value && !sim.run.value!.done[index.value]))
const status = computed(() => (!outcome.value ? 'idle' : waiting.value ? 'waiting' : outcome.value.kind))
const live = computed(() => (props.view.level === 3 ? (sim.live.value[index.value] ?? null) : null))
const dots = computed(() => (live.value?.phase === 'shedding' ? dotsOf(live.value, state.load) : null))
const saturated = computed(() => props.view.saturated)
// Under the limit again, with a backlog from before still in the way
const behind = computed(() => !saturated.value && live.value !== null && live.value.phase !== 'ok')
const source = computed(() => (props.view.params?.source === 'ramp' ? data.ramp : data.latency))
const ratio = computed(() => (props.view.quiet && !saturated.value && !behind.value && Number.isFinite(sim.fastest.value) && sim.fastest.value > 0 ? props.view.quiet.p50 / sim.fastest.value : null))

const setInstances = (event: Event) => {
    pane.value.instances = Math.min(MAX_INSTANCES, Math.max(1, Math.round(Number((event.target as HTMLInputElement).value) || 1)))
}

// What the load does to this configuration, in one sentence, with a mark that does not rest on colour
const note = computed(() => {
    const { level, params, cap, inMix } = props.view
    const action = sim.chosen.value
    const load = count(state.load)
    if (!params) return { tone: 'none', mark: '?', text: `Not measured yet. ${action.workload} is not in a published run on ${STACK_LABEL[props.view.pane.stack]}, so there is no figure to show and no wait to simulate.` }
    if (params.source === 'one-client') {
        return { tone: 'none', mark: 'i', text: 'Measured with one client sending requests back to back. This workload cannot be ramped, so it has no modelled capacity and no load is applied to it.' }
    }
    if (level === 1) {
        return { tone: 'none', mark: 'i', text: `A response time only, measured at ${baseSource(params, data)} on the bench's one CPU. No ramp is published for this workload on the current setup, so it has no modelled capacity and no load is applied to it.` }
    }
    if (level === 2) {
        const { held, next } = params.ceiling!
        const relation = state.load <= held ? 'The offered load is within what it held there.' : next !== null && state.load >= next ? 'The offered load is more than it held there.' : 'The offered load falls between the two.'

        return {
            tone: 'none',
            mark: 'i',
            text: `On the bench's one CPU this held ${whole(held)} requests a second${next === null ? ', the top step' : ` and not ${whole(next)}`}. The run has no CPU per request, so what a server would hold is not modelled yet.${CAPABLE ? ` ${relation}` : ''}`,
        }
    }
    if (!inMix) return { tone: 'none', mark: 'i', text: 'This action is not part of the offered mix, so it is shown as it would answer with no load of its own.' }
    const now = live.value
    // Before the queue has been stepped, as in the prerendered page, the limit alone says which side the load is on
    if (!now && saturated.value) return { tone: 'bad', mark: '!', text: `Over the limit in the model: offered ${load} a second, limit about ${count(cap.limit ?? 0)}.` }
    if (!now || now.phase === 'ok') return { tone: 'ok', mark: '✓', text: `Keeping up in the model: offered ${load} a second, limit about ${count(cap.limit ?? 0)}.` }
    if (now.phase === 'queued') return { tone: 'warn', mark: '…', text: `A backlog in the model: offered ${load} a second, held about ${count(now.capacity)}. About ${count(now.queued)} requests waiting.` }
    if (now.phase === 'shedding') return { tone: 'bad', mark: '!', text: `Overloaded in the model: offered ${load} a second, held about ${count(now.goodput)}.` }

    return { tone: 'bad', mark: '×', text: `Nothing would be answered in time: offered ${load} a second, limit about ${count(cap.limit ?? 0)}.` }
})

const last = computed(() => {
    const run = sim.run.value
    const result = outcome.value
    if (!run || !result || waiting.value) return ''
    const how = run.skipped ? ' (wait skipped)' : run.slow ? ` (shown ${SLOW} times longer)` : ''
    const text = {
        answered: `answered in about ${duration(result.seconds ?? 0)}${result.queued ? ', time in the backlog included' : ''}`,
        refused: 'turned away at once, 503',
        timeout: `no answer after ${state.assumptions.timeout} s`,
        down: '502, nothing came back',
        unmeasured: 'shown at once, as there is no figure to wait for',
    }[result.kind]

    return `This click: ${text}${how}.`
})

const cause = computed(
    () => `Model only: at ${count(state.load)} requests a second every request would be turned away or wait past the ${state.assumptions.timeout} s timeout, so nothing comes back in time. No run has measured a target in this state.`,
)
// ponytail: the grid shows the queue as it is now, not as it was at the click, so the click's dot is ringed only
// while the two still agree. Keep the grid of the click itself if that ever reads as a glitch.
const ringed = computed(() => (dots.value && outcome.value && !waiting.value && outcome.value.dot < dots.value.answered === (outcome.value.kind === 'answered') ? outcome.value.dot : -1))
const stations = computed(() =>
    Object.entries(props.view.cap.stations)
        .filter(([, limit]) => limit !== null)
        .map(([name, limit]) => `${{ 'app-cpu': 'app CPU', workers: 'workers', pool: 'connection pool', database: 'database' }[name]} about ${count(limit as number)}`)
        .join(', '),
)
</script>

<template>
    <section class="sim-pane" :class="{ 'is-active': ui.active === index }" :aria-label="`Configuration ${view.letter}: ${view.name}`">
        <div class="sim-pane-grid">
        <header class="sim-pane-head">
            <span class="sim-letter">{{ view.letter }}</span>
            <span class="sim-mark" :data-target="view.pane.stack" aria-hidden="true" />
            <h3>{{ view.name }}</h3>
            <button v-if="state.panes.length > 1" type="button" class="sim-quiet" :aria-label="`Remove configuration ${view.letter}`" @click="sim.removePane(index)">Remove</button>
        </header>

        <fieldset class="sim-config">
            <legend class="visually-hidden">Configuration {{ view.letter }}</legend>
            <label>
                <span>Stack</span>
                <select v-model="pane.stack">
                    <option v-for="stack in STACKS" :key="stack" :value="stack">{{ STACK_LABEL[stack] }}</option>
                </select>
            </label>
            <div class="sim-radios" role="radiogroup" :aria-label="`Code quality, configuration ${view.letter}`">
                <span>Code</span>
                <label><input v-model="pane.variant" type="radio" :name="`sim-code-${index}`" value="a" /> naive</label>
                <label><input v-model="pane.variant" type="radio" :name="`sim-code-${index}`" value="b" /> optimised</label>
            </div>
            <label v-if="CAPABLE">
                <span>Server</span>
                <select v-model="pane.server">
                    <option v-for="preset in SERVERS" :key="preset.type" :value="preset.type">{{ preset.type }}: {{ preset.vcpus }} vCPU, {{ preset.memoryGiB }} GiB, ${{ preset.hourly }}/h</option>
                </select>
            </label>
            <label v-if="CAPABLE">
                <span>Instances</span>
                <input type="number" min="1" :max="MAX_INSTANCES" :value="pane.instances" @change="setInstances" />
            </label>
        </fieldset>
        <p v-if="CAPABLE && view.server.burst" class="sim-caveat">
            Burstable: each vCPU can be used at {{ view.server.burst.baseline * 100 }}% for as long as you like. Above that it spends credits or, in unlimited mode, costs
            ${{ view.server.burst.surchargePerVcpuHour }} a vCPU-hour more. Neither is in the model or in the cost below.
        </p>

        <TrunkatedApp :mirror="ui.active !== index" :status="status" :cause="cause" />

        <div class="sim-result">
            <p class="sim-figure">
                <SimCounter v-if="waiting" :seconds="outcome?.seconds ?? 0" />
                <b v-else-if="saturated" class="is-none">Over its limit</b>
                <b v-else-if="behind" class="is-none">Behind a backlog</b>
                <template v-else-if="view.quiet">
                    <span class="sim-figure-about">about</span> <b>{{ duration(view.quiet.p50) }}</b> <SimTag :p="view.provenance" />
                </template>
                <b v-else class="is-none">Not measured yet</b>
            </p>
            <p v-if="view.quiet && (saturated || behind)" class="sim-sub">
                No steady wait to show for “{{ sim.chosen.value.label }}”:
                {{ saturated ? 'the offered load is at or over the modelled limit' : 'the load is back under the limit, but the backlog from before is still there' }}, so the backlog decides what a
                visitor meets. {{ saturated ? 'Just under the limit' : 'Without it' }} the median would be about {{ duration(view.quiet.p50) }} <SimTag :p="view.provenance" />
            </p>
            <p v-else-if="view.quiet" class="sim-sub">
                Median for “{{ sim.chosen.value.label }}”; 95 in 100 within about {{ duration(view.quiet.p95) }}.
                <template v-if="ratio !== null && state.panes.length > 1">{{ ratio < 1.05 ? 'The fastest pane, or level with it.' : `${times(ratio)} the fastest pane.` }}</template>
            </p>
            <p v-if="last" class="sim-sub">{{ last }}</p>
            <p class="sim-status" :data-tone="note.tone">
                <span class="sim-status-mark" aria-hidden="true">{{ note.mark }}</span>
                <span>{{ note.text }}{{ sim.paused.value && live && live.phase !== 'ok' ? ' The queues are paused, so this is not moving.' : '' }}</span>
            </p>
            <p v-if="view.level === 3 && view.inMix && view.cap.limit !== null" class="sim-sub">
                {{ limitSentence(view.cap.limitedBy) }}
            </p>
            <p v-if="live?.stuck" class="sim-status" data-tone="warn">
                <span class="sim-status-mark" aria-hidden="true">~</span>
                <span>Model only: the backlog itself has cut what this configuration completes to below the offered load, so it would not drain. The bench measured the loss under overload, never whether a target recovers from it.</span>
            </p>

            <div v-if="dots" class="sim-dots">
                <p class="sim-sub">
                    Of 100 requests this second, {{ dots.answered }} answered and {{ 100 - dots.answered }} failed: {{ dots.refused }} turned away, {{ dots.late }} too late.
                    <template v-if="outcome && !waiting && outcome.kind !== 'unmeasured'">This click was one of the {{ outcome.kind === 'answered' ? 'answered' : 'failed' }}.</template>
                </p>
                <div class="sim-dot-grid" aria-hidden="true">
                    <i v-for="dot in 100" :key="dot" :class="{ 'is-failed': dot > dots.answered, 'is-click': dot - 1 === ringed }" />
                </div>
            </div>

            <CapacityBar :view="view" />

            <p v-if="view.floor !== null" class="sim-sub">Floor, an empty request: about {{ duration(view.floor) }} <SimTag :p="view.floorTag" /></p>
            <p class="sim-sub">Data for this action: {{ LEVEL_LABEL[view.level] }}.</p>

            <details class="sim-why">
                <summary>Where these figures come from</summary>
                <ul>
                    <li v-if="view.params && source">
                        <SimTag p="measured" /> {{ view.params.source === 'ramp' ? 'Throughput ramp' : 'Latency run' }} {{ source.id }} of {{ source.date }}, commit
                        <a :href="source.commit_url">{{ source.commit }}</a
                        >{{ source.commit_dirty ? ' with uncommitted changes' : '' }}, {{ source.kind === 'smoke' ? 'a smoke run' : 'a result' }} with {{ source.limits }} per target (<a
                            :href="withBase('/results')"
                            >results</a
                        >). {{ view.params.workload }}, {{ view.pane.variant === 'a' ? 'naive' : 'optimised' }}, n = {{ whole(view.params.n) }}. Response time with no queue read at
                        {{ baseSource(view.params, data) }}: median {{ duration(view.params.base?.p50 ?? 0) }}.
                    </li>
                    <li v-if="view.params?.a != null">
                        <SimTag p="derived" /> CPU per request = the target's CPU share at the last step it held ÷ the rate it completed there =
                        {{ duration(view.params.a) }}<template v-if="view.params.d != null">; for the database, {{ duration(view.params.d) }}</template>.
                    </li>
                    <li v-if="view.cap.limit !== null">
                        <SimTag p="modelled" /> Limit = the lowest of what each station could complete a second ({{ stations }}) = about {{ count(view.cap.limit) }}.
                        {{ limitSentence(view.cap.limitedBy) }} A CPU station completes cores of work × core speed ÷ CPU per request, for each instance.
                    </li>
                    <li v-if="view.level === 3 && view.quiet">
                        <SimTag p="modelled" /> Response time = the measured time with no queue, its CPU part scaled by core speed, plus the wait for a free CPU, worker or connection at
                        the offered load (an M/M/c queue at each station).
                    </li>
                    <li v-for="line in view.params?.quality ?? []" :key="line">{{ line }}</li>
                    <li v-for="line in view.level === 3 ? view.cap.notes : []" :key="line">{{ line }}</li>
                </ul>
            </details>
        </div>
        </div>
    </section>
</template>
