<script setup lang="ts">
import { withBase } from 'vitepress'
import { computed } from 'vue'
import { ASSUMPTION_LABEL, count, duration, LIMITED_BY, money, paramsFor, percent, SLO_ERRORS, STACK_LABEL, STACKS, times, VARIANT_LABEL, whole } from './logic'
import type { Variant } from './logic'
import { ASSUMPTIONS, capacity, HOURS_PER_MONTH, PROVENANCE as P, steady } from './model'
import type { Stack } from './model'
import { CHECKED } from './presets'
import SimTag from './SimTag.vue'
import { CAPABLE, useSimulator } from './useSimulator'

const sim = useSimulator()
const { state, data } = sim
const rows = computed(() => sim.decisions.value)

const set = (target: Record<string, any>, key: string, event: Event, min: number, max: number, scale = 1) => {
    const value = Number((event.target as HTMLInputElement).value)
    if (Number.isFinite(value)) target[key] = Math.min(max, Math.max(min, value / scale))
}
const setRewrite = (event: Event) => {
    const text = (event.target as HTMLInputElement).value.trim()
    state.rewrite = text === '' || !Number.isFinite(Number(text)) ? null : Math.min(1e9, Math.max(0, Number(text)))
}
const rangeOf = (key: string) => ASSUMPTIONS.find((item) => item.key === key)!

const FLEET = {
    unmeasured: 'not measured yet',
    'shared-limit': 'no number of app servers is enough in the model: the database, which they share, is the limit',
}
const BOUND = { latency: 'the p95 target', errors: 'the share of failures', saturation: 'the limit itself', unmeasured: '' }

// Code quality against stack for the chosen action, on configuration A's servers. The other stack is the first
// different one among the panes, or failing that the one a rewrite would most likely go to or come from.
const grid = computed(() => {
    const first = sim.views.value[0]
    const action = sim.chosen.value
    const other: Stack = state.panes.find((pane) => pane.stack !== first.pane.stack)?.stack ?? (first.pane.stack === 'rust' ? 'php-fpm' : 'rust')
    const cell = (stack: Stack, variant: Variant) => {
        const params = paramsFor(data, stack, action.workload, variant)
        const config = { ...first.config, stack, instances: 1 }
        const limit = params ? capacity([{ share: 1, params }], config).limit : null

        return {
            stack,
            variant,
            median: params?.base ? steady([{ share: 1, params }], config, 0).p50 : null,
            limit,
            held: params?.ceiling?.held ?? null,
            // One number to compare cells by, higher is better: the modelled limit, else the step held, else speed
            score: limit ?? params?.ceiling?.held ?? (params?.base ? 1 / params.base.p50 : null),
            kind: limit !== null ? 'limit' : params?.ceiling ? 'held' : params?.base ? 'speed' : null,
            tag: limit !== null || state.assumptions.networkMs > 0 ? ('modelled' as const) : ('measured' as const),
        }
    }
    const cells = (['a', 'b'] as const).map((variant) => [cell(first.pane.stack, variant), cell(other, variant)])
    const [start, moved, fixed] = [cells[0][0], cells[0][1], cells[1][0]]
    // The sentence compares like with like, and states both moves without ranking them
    let verdict = ''
    if (start.score && moved.score && fixed.score && start.kind === moved.kind && start.kind === fixed.kind) {
        const measure = { limit: 'modelled capacity', held: "the rate held on the bench's one CPU, which is a step on a ladder", speed: 'the speed of one request' }[start.kind as 'limit']
        // The optimised code is not always the better one by this measure, so the sentence does not assume a gain
        const move = (ratio: number) => (ratio >= 1.1 ? `gives about ${times(ratio)}` : ratio > 0.9 ? 'changes little' : `lowers it to about ${times(ratio)}`)
        verdict = `On these figures, by ${measure}: the optimised code on ${STACK_LABEL[start.stack]} ${move(fixed.score / start.score)}, and taking the naive code to ${STACK_LABEL[other]} ${move(moved.score / start.score)}.`
    }

    return { stacks: [first.pane.stack, other], cells, verdict }
})
</script>

<template>
    <section class="sim-section" aria-labelledby="sim-decision">
        <h2 id="sim-decision">What a decision would rest on</h2>
        <p v-if="!CAPABLE" class="sim-lede">
            Capacity, the servers a peak would need, their cost and what happens under overload are <strong>not modelled yet</strong>. They need a throughput ramp with CPU per request on the
            current benchmark setup, and none is published. Until then a decision can rest on two things only: the response times below, and what no benchmark sees.
        </p>
        <template v-else>
        <p class="sim-lede">
            For the offered load taken as your peak and the target set above, with the same mix of requests. Every figure in the table is marked with its class, and none is a quote.
        </p>

        <div class="sim-fields">
            <label>
                <span>Headroom kept free, % <SimTag p="assumed" /></span>
                <input type="number" :min="rangeOf('headroom').min * 100" :max="rangeOf('headroom').max * 100" :value="Math.round(state.assumptions.headroom * 100)" @change="set(state.assumptions, 'headroom', $event, rangeOf('headroom').min, rangeOf('headroom').max, 100)" />
            </label>
            <label>
                <span>Discount on list price, % <SimTag p="assumed" /></span>
                <input type="number" :min="rangeOf('discount').min * 100" :max="rangeOf('discount').max * 100" :value="Math.round(state.assumptions.discount * 100)" @change="set(state.assumptions, 'discount', $event, rangeOf('discount').min, rangeOf('discount').max, 100)" />
            </label>
            <label>
                <span>What a rewrite would cost you, $</span>
                <input type="number" min="0" placeholder="your figure" :value="state.rewrite ?? ''" @change="setRewrite" />
            </label>
        </div>

        <div class="sim-scroll" role="region" tabindex="0" aria-labelledby="sim-decision-caption">
            <table class="sim-table">
                <caption id="sim-decision-caption">
                    At {{ whole(state.load) }} requests a second, 95 in 100 within {{ whole(state.slo) }} ms and fewer than {{ percent(SLO_ERRORS) }} failing
                </caption>
                <thead>
                    <tr>
                        <th scope="col">Per configuration</th>
                        <th v-for="row in rows" :key="row.view.index" scope="col">{{ row.view.letter }}: {{ row.view.name }}<br /><small>{{ row.view.server.type }}</small></th>
                    </tr>
                </thead>
                <tbody>
                    <tr>
                        <th scope="row">Capacity of one instance, requests a second</th>
                        <td v-for="row in rows" :key="row.view.index">
                            <template v-if="row.single.limit !== null">
                                about {{ count(row.single.limit) }} <SimTag :p="P['capacity.limit']" />
                                <small v-if="row.range"> {{ count(row.range.low) }} to {{ count(row.range.high) }} across the range of “{{ ASSUMPTION_LABEL[row.range.key].toLowerCase() }}”</small>
                            </template>
                            <template v-else>not measured yet</template>
                        </td>
                    </tr>
                    <tr>
                        <th scope="row">What holds it there</th>
                        <td v-for="row in rows" :key="row.view.index">{{ row.single.limit === null ? '' : LIMITED_BY[row.single.limitedBy] }}</td>
                    </tr>
                    <tr>
                        <th scope="row">Highest load within the target, as configured</th>
                        <td v-for="row in rows" :key="row.view.index">
                            <template v-if="row.atSlo.rate !== null">about {{ count(row.atSlo.rate) }} <SimTag :p="P['slo.rate']" /><small> stopped by {{ BOUND[row.atSlo.boundBy] }}</small></template>
                            <template v-else>not measured yet</template>
                        </td>
                    </tr>
                    <tr>
                        <th scope="row">Instances for the peak, with {{ percent(state.assumptions.headroom) }} kept free</th>
                        <td v-for="row in rows" :key="row.view.index">
                            <template v-if="row.fleet.instances !== null">{{ row.fleet.instances }} <SimTag :p="P['instances.instances']" /></template>
                            <template v-else>{{ FLEET[row.fleet.reason ?? 'unmeasured'] }}</template>
                        </td>
                    </tr>
                    <tr>
                        <th scope="row">App servers, a month</th>
                        <td v-for="row in rows" :key="row.view.index">
                            <template v-if="row.cost">{{ money(row.cost.app) }} <SimTag :p="P['cost.app']" /></template>
                        </td>
                    </tr>
                    <tr>
                        <th scope="row">Database ({{ sim.database.value.type }}), a month</th>
                        <td v-for="row in rows" :key="row.view.index">
                            <template v-if="row.cost">{{ money(row.cost.database) }} <SimTag :p="P['cost.database']" /></template>
                        </td>
                    </tr>
                    <tr>
                        <th scope="row">Per million requests, if the peak lasted all month</th>
                        <td v-for="row in rows" :key="row.view.index">
                            <template v-if="row.perMillion != null">{{ money(row.perMillion) }} <SimTag :p="P['cost.perMillion']" /></template>
                        </td>
                    </tr>
                    <tr>
                        <th scope="row">Offered 1.5 times its limit</th>
                        <td v-for="row in rows" :key="row.view.index">
                            <template v-if="row.over">
                                about {{ count(row.over.goodput) }} a second answered in time, {{ percent(row.over.errorShare) }} failing <SimTag :p="P['overload.goodput']" />
                            </template>
                        </td>
                    </tr>
                    <tr>
                        <th scope="row">Months for a rewrite to pay for itself, against A</th>
                        <td v-for="(row, at) in rows" :key="row.view.index">
                            <template v-if="at === 0">what runs today</template>
                            <template v-else-if="row.saving === null">no figure: one of the two has no modelled cost</template>
                            <template v-else-if="row.saving <= 0">never on these figures: it would cost {{ row.saving === 0 ? 'the same' : `${money(-row.saving)} a month more` }}</template>
                            <template v-else-if="row.months === null">saves about {{ money(row.saving) }} a month; enter a rewrite cost</template>
                            <template v-else>about {{ count(row.months) }} <SimTag :p="P['breakEven.months']" /><small> saving about {{ money(row.saving) }} a month</small></template>
                        </td>
                    </tr>
                </tbody>
            </table>
        </div>

        <details class="sim-why">
            <summary>How these are worked out</summary>
            <ul>
                <li><SimTag p="modelled" /> Instances: the fewest whose highest load within the target, less the headroom, still covers the peak.</li>
                <li v-for="row in rows.filter((candidate) => candidate.cost)" :key="row.view.index">
                    {{ row.view.letter }}: app servers ${{ row.view.server.hourly }} an hour × {{ row.fleet.instances }} × {{ HOURS_PER_MONTH }} hours × (1 − {{ percent(state.assumptions.discount) }}) =
                    {{ money(row.cost!.app) }}. Database ${{ sim.database.value.hourly }} × {{ HOURS_PER_MONTH }} × (1 − {{ percent(state.assumptions.discount) }}) = {{ money(row.cost!.database) }}. Per million:
                    {{ money(row.cost!.total) }} ÷ ({{ whole(state.load) }} × {{ HOURS_PER_MONTH }} × 3,600 ÷ 1,000,000) = {{ money(row.perMillion ?? 0) }}.
                </li>
                <li>
                    <SimTag p="assumed" /> Prices are on-demand list prices for Linux in us-east-1, read on {{ CHECKED }}. The database is a single instance in one zone, without storage or I/O; two
                    zones cost about twice as much. A real month is not spent at the peak, so a million requests cost more than shown.
                </li>
                <li><SimTag p="modelled" /> Overload: the model's queue run for a minute at 1.5 times the limit of the sized fleet, read over its last ten seconds.</li>
                <li>Break-even: your rewrite cost ÷ the monthly saving against configuration A. The model has no figure for the rewrite itself.</li>
            </ul>
        </details>

        </template>

        <div class="sim-two">
            <div>
                <h3>Code quality against stack, for “{{ sim.chosen.value.label }}”</h3>
                <div class="sim-scroll" role="region" tabindex="0" aria-label="Code quality against stack">
                    <table class="sim-table is-grid">
                        <thead>
                            <tr>
                                <td />
                                <th v-for="stack in grid.stacks" :key="stack" scope="col"><span class="sim-mark" :data-target="stack" aria-hidden="true" />{{ STACK_LABEL[stack] }}</th>
                            </tr>
                        </thead>
                        <tbody>
                            <tr v-for="line in grid.cells" :key="line[0].variant">
                                <th scope="row">{{ VARIANT_LABEL[line[0].variant] }}<br /><small>{{ line[0].variant === 'a' ? sim.chosen.value.naive : sim.chosen.value.optimised }}</small></th>
                                <td v-for="cell in line" :key="cell.stack">
                                    <template v-if="cell.median === null">not measured yet</template>
                                    <template v-else>
                                        <b>{{ duration(cell.median) }}</b> a request <SimTag :p="cell.tag" /><br />
                                        <small v-if="cell.limit !== null">about {{ count(cell.limit) }} a second an instance <SimTag p="modelled" /></small>
                                        <small v-else-if="cell.held !== null">held {{ whole(cell.held) }} a second on the bench's one CPU <SimTag p="measured" /></small>
                                        <small v-else>no ceiling measured</small>
                                    </template>
                                </td>
                            </tr>
                        </tbody>
                    </table>
                </div>
                <p v-if="grid.verdict" class="sim-callout">{{ grid.verdict }}</p>
            </div>
            <div>
                <h3>What the benchmark cannot see</h3>
                <ul class="sim-bullets">
                    <li>What a rewrite costs, how long features stand still while it happens, and what breaks on the way.</li>
                    <li>Whether you can hire for Rust or Go, and who is on call for it.</li>
                    <li>Running it: deploys, observability, the libraries you depend on.</li>
                    <li>
                        How mature the frameworks are. Laravel Rust and Laravel Go are 0.x releases, and porting 27 workloads turned up missing helpers and behaviour that differs from
                        Laravel PHP. <a :href="withBase('/findings')">Findings</a> lists what was hit.
                    </li>
                    <li>Your own code. These are small workloads, each written two ways, on a small dataset.</li>
                </ul>
            </div>
        </div>
    </section>
</template>
