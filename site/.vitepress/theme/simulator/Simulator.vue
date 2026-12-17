<script setup lang="ts">
import { withBase } from 'vitepress'
import { computed } from 'vue'
import { ACTIONS, PING, SCREENS } from './actions'
import type { ActionDef, Screen } from './actions'
import AssumptionsPanel from './AssumptionsPanel.vue'
import DecisionPanel from './DecisionPanel.vue'
import { comparisons, decode, LEVEL_LABEL, levelOf, LOADS, MAX_PANES, noticeFor, paramsFor, STACKS, tieNotice, whole } from './logic'
import { RDS_PRESETS } from './presets'
// Inlined, so the styles travel with this page's chunk. VitePress puts every imported stylesheet into the one file all pages load.
import css from './simulator.css?inline'
import SimCredits from './SimCredits.vue'
import SimPane from './SimPane.vue'
import SimTag from './SimTag.vue'
import SimTimeline from './SimTimeline.vue'
import { CAPABLE, provideSimulator, SLOW } from './useSimulator'

// A page can start the simulator in a view of its own: the same string a shared link carries
const props = defineProps<{ query?: string }>()
const sim = provideSimulator(props.query === undefined ? undefined : decode(props.query))
const { state, data } = sim

const groups = (Object.keys(SCREENS) as Screen[]).map((screen) => ({ screen, label: SCREENS[screen], actions: ACTIONS.filter((action) => action.screen === screen) }))
// The data is fixed at build time: how much of it each action has, over every stack and both variants
const span = (action: ActionDef) => {
    const levels = STACKS.flatMap((stack) => (['a', 'b'] as const).map((variant) => levelOf(paramsFor(data, stack, action.workload, variant))))

    return { low: Math.min(...levels), high: Math.max(...levels) }
}
const spans = Object.fromEntries(ACTIONS.map((action) => [action.id, span(action)]))
const sizes = Object.fromEntries(ACTIONS.map((action) => [action.id, sim.sizeOf(action)]))

const slider = computed(() => LOADS.reduce((best, load, index) => (Math.abs(Math.log(load / state.load)) < Math.abs(Math.log(LOADS[best] / state.load)) ? index : best), 0))
const setLoad = (event: Event, steps: boolean) => {
    const value = Number((event.target as HTMLInputElement).value)
    if (Number.isFinite(value)) state.load = steps ? LOADS[value] : Math.min(100000, Math.max(1, Math.round(value)))
}

const setSlo = (event: Event) => {
    const value = Number((event.target as HTMLInputElement).value)
    if (Number.isFinite(value)) state.slo = Math.min(60000, Math.max(1, value))
}

const offered = computed(() => comparisons(state, data))
// Sentences about the chosen action, each only where the data has the shape it describes
const notices = computed(() => {
    const action = sim.chosen.value
    const stacks = [...new Set(state.panes.map((pane) => pane.stack))]
    const variants = [...new Set(state.panes.map((pane) => pane.variant))]

    return [...variants.map((variant) => tieNotice(data, action, variant)), ...stacks.map((stack) => noticeFor(data, action, stack))].filter(Boolean) as string[]
})
const shares = computed(() => {
    const total = sim.mix.value.entries.reduce((sum, entry) => sum + entry.share, 0)

    return sim.mix.value.entries.map((entry) => `${entry.action.label} ${Math.round((entry.share / total) * 100)}%`).join(', ')
})
</script>

<template>
    <div class="sim">
        <component :is="'style'" v-html="css" />
        <header class="sim-head">
            <h1>Simulator</h1>
            <p class="sim-lede">
                Trunkated is a made-up social network for elephants. Every button in it stands for one workload of the benchmark. Choose a stack and the quality of the code{{ CAPABLE ? ', a server and a load' : '' }}, press
                a button, and each pane waits as long as that configuration {{ CAPABLE ? 'would in the model' : 'took on the bench' }}.
            </p>
        </header>

        <p class="sim-banner" role="note">
            <template v-if="CAPABLE">
                <strong>A model, not a measurement.</strong>
                <span class="sim-wide"> Extrapolated from smoke runs on a laptop, with one CPU per target. It is a way to think about the question, not a forecast for your system. </span>
                <span class="sim-narrow"> From laptop smoke runs. </span>
            </template>
            <template v-else>
                <strong>Smoke runs replayed, not a forecast.</strong>
                <span class="sim-wide">
                    Medians from a laptop with one CPU per target. Capacity, overload and cost are not modelled yet:
                    {{ data.ramp ? 'the published throughput ramp has no CPU per request' : 'no throughput ramp is published on the current setup' }}.
                </span>
                <span class="sim-narrow"> No capacity or cost modelled yet. </span>
            </template>
            <a :href="withBase('/method')">Method</a>, <a :href="withBase('/results')">results</a>.
        </p>

        <section class="sim-bar" aria-labelledby="sim-controls">
            <h2 id="sim-controls" class="visually-hidden">Actions and shared controls</h2>
            <div class="sim-actions">
                <div v-for="group in groups" :key="group.screen" role="group" :aria-label="group.label">
                    <span class="sim-group-name">{{ group.label }}</span>
                    <button v-for="action in group.actions" :key="action.id" type="button" class="sim-action" :aria-pressed="state.action === action.id" @click="sim.perform(action.id)">
                        {{ action.label }}<small v-if="spans[action.id].high === 0"> (no data yet)</small>
                    </button>
                </div>
            </div>


            <fieldset v-if="CAPABLE" class="sim-fields">
                <legend class="visually-hidden">Load, database and target</legend>
                <div class="sim-load">
                    <label for="sim-load">Offered load, requests a second across the whole app <SimTag p="assumed" /></label>
                    <span>
                        <input id="sim-load" type="range" min="0" :max="LOADS.length - 1" step="1" :value="slider" :aria-valuetext="`${whole(state.load)} requests a second`" @input="setLoad($event, true)" />
                        <input type="number" min="1" max="100000" aria-label="Offered load, exact" :value="state.load" @change="setLoad($event, false)" />
                    </span>
                </div>
                <fieldset class="sim-radios">
                    <legend>What the load is made of <SimTag p="assumed" /></legend>
                    <label><input v-model="state.mix" type="radio" name="sim-mix" value="action" /> Everyone does the chosen action</label>
                    <label><input v-model="state.mix" type="radio" name="sim-mix" value="browsing" /> Typical browsing, an assumed mix</label>
                </fieldset>
                <label>
                    <span>Database: MySQL, the only engine for now <SimTag p="assumed" /></span>
                    <select v-model="state.database">
                        <option v-for="preset in RDS_PRESETS" :key="preset.type" :value="preset.type">{{ preset.type }}: {{ preset.vcpus }} vCPU, {{ preset.memoryGiB }} GiB, ${{ preset.hourly }}/h</option>
                    </select>
                </label>
                <label>
                    <span>Target: 95 in 100 within, ms <SimTag p="assumed" /></span>
                    <input type="number" min="1" max="60000" :value="state.slo" @change="setSlo" />
                </label>
                <p class="sim-fixed"><span>Cache</span> Redis, fixed. It is the bench's cache store, and is neither sized nor priced here.</p>
            </fieldset>
            <p v-if="state.mix === 'browsing'" class="sim-sub">
                <template v-if="sim.mix.value.entries.length">The mix, by share of requests: {{ shares }}. The shares are made up for this app, not measured from a real one. </template>
                <template v-else>No action has a measured cost per request on every pane yet, so the mix is empty and no capacity is modelled. </template>
                <template v-if="sim.mix.value.left.length">Left out: {{ sim.mix.value.left.map((item) => `${item.action.label}, which ${item.reason}`).join('; ') }}.</template>
            </p>

            <div class="sim-row">
                <span class="sim-group-name">Compare</span>
                <button v-for="comparison in offered" :key="comparison.label" type="button" class="sim-action" :title="comparison.note" @click="sim.apply(comparison.patch, comparison.relevel)">{{ comparison.label }}</button>
                <button type="button" class="sim-quiet" :disabled="state.panes.length >= MAX_PANES" @click="sim.addPane()">Add a configuration</button>
                <button type="button" class="sim-quiet" @click="sim.reset()">Start again</button>
                <span class="sim-row sim-gap">
                    <span class="sim-group-name">Time</span>
                    <button v-if="CAPABLE" type="button" class="sim-quiet" :aria-pressed="sim.paused.value" @click="sim.paused.value = !sim.paused.value">{{ sim.paused.value ? 'Paused: resume the queues' : 'Pause the queues' }}</button>
                    <label><input v-model="sim.slow.value" type="checkbox" /> Slow motion: show each wait {{ SLOW }} times longer than it is</label>
                    <button v-if="sim.run.value && !sim.run.value.finished && sim.long.value" type="button" class="sim-action" @click="sim.finish(true)">Skip the wait</button>
                </span>
            </div>
        </section>

        <div class="sim-panes">
            <SimPane v-for="view in sim.views.value" :key="view.index" :view="view" />
        </div>
        <!-- Spoken once, when every pane has finished. Never the counters. -->
        <p class="visually-hidden" aria-live="polite">{{ sim.summary.value }}</p>

        <SimTimeline />

        <section class="sim-section sim-about" aria-labelledby="sim-notice">
            <h2 id="sim-notice">What to notice</h2>
            <p>
                <strong>{{ sim.chosen.value.label }}</strong> stands for <code>{{ sim.chosen.value.workload }}</code
                >{{ sizes[sim.chosen.value.id] === null ? ', which is not in a published run yet' : `, measured at n = ${whole(sizes[sim.chosen.value.id]!)}` }}. {{ sim.chosen.value.plain }}. Naive:
                {{ sim.chosen.value.naive }}. Optimised: {{ sim.chosen.value.optimised }}. <a :href="withBase('/workloads')">The workloads</a>.
            </p>
            <ul v-if="notices.length" class="sim-bullets" aria-label="What to notice">
                <li v-for="notice in notices" :key="notice">{{ notice }}</li>
            </ul>
            <p v-else class="sim-sub">Nothing to notice yet: no published run has timed both variants of this workload on these stacks.</p>
            <p class="sim-sub">The address of this page carries these settings, so copying it shares this view.</p>
            <ul class="sim-legend" aria-label="What the marks beside the figures mean">
                <li><SimTag p="measured" /> copied from a published run, which names its commit</li>
                <li><SimTag p="derived" /> worked out from measured figures alone</li>
                <li><SimTag p="assumed" /> an input you can change</li>
                <li><SimTag p="modelled" /> worked out through one or more assumptions</li>
            </ul>
        </section>

        <DecisionPanel />
        <AssumptionsPanel />

        <section class="sim-section" aria-labelledby="sim-mapping">
            <h2 id="sim-mapping">What each action stands for</h2>
            <p class="sim-lede">
                One workload an action, each with the naive code people write first and the optimised code they should have written. <a :href="withBase('/workloads')">Workloads</a> lists all 27;
                <code>{{ PING }}</code> is not an action, and shows as each pane's floor.
            </p>
            <div class="sim-scroll" role="region" tabindex="0" aria-labelledby="sim-mapping">
                <table class="sim-table">
                    <thead>
                        <tr>
                            <th scope="col">Action</th>
                            <th scope="col">Workload</th>
                            <th scope="col" class="num">n</th>
                            <th scope="col">Naive</th>
                            <th scope="col">Optimised</th>
                            <th scope="col" class="num">Share of browsing, %</th>
                            <th scope="col">Data today</th>
                        </tr>
                    </thead>
                    <tbody>
                        <tr v-for="action in ACTIONS" :key="action.id">
                            <th scope="row">{{ action.label }}<br /><small>{{ action.plain }}</small></th>
                            <td><code>{{ action.workload }}</code></td>
                            <td class="num">{{ sizes[action.id] === null ? '' : whole(sizes[action.id]!) }}</td>
                            <td>{{ action.naive }}</td>
                            <td>{{ action.optimised }}</td>
                            <td class="num">{{ action.browsing }}</td>
                            <td>{{ spans[action.id].low === spans[action.id].high ? LEVEL_LABEL[spans[action.id].high] : `from ${LEVEL_LABEL[spans[action.id].low]} to ${LEVEL_LABEL[spans[action.id].high]}` }}</td>
                        </tr>
                    </tbody>
                </table>
            </div>
        </section>

        <SimCredits />
    </div>
</template>
