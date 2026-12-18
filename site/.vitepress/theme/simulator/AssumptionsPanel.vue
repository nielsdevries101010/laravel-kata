<script setup lang="ts">
import { withBase } from 'vitepress'
import { computed } from 'vue'
import { ASSUMPTION_LABEL, count, exact, sig } from './logic'
import { ASSUMPTIONS } from './model'
import type { Assumption } from './model'
import SimTag from './SimTag.vue'
import { SOURCES } from './presets'
import { CAPABLE, HOST, SPEEDS, useSimulator } from './useSimulator'

const sim = useSimulator()
const { state } = sim

const stepOf = (item: Assumption) => (['workers', 'connections', 'requests', 's'].includes(item.unit) ? 1 : item.key === 'kappa' ? 0.001 : item.key === 'networkMs' ? 0.5 : 0.01)
const set = (item: Assumption, event: Event) => {
    const input = event.target as HTMLInputElement
    const value = item.unit === 'on/off' ? Number(input.checked) : Number(input.value)
    if (Number.isFinite(value)) state.assumptions[item.key] = Math.min(item.max, Math.max(item.min, value))
}
// Settings are printed as set: the two significant figures are for results
const plain = (item: Assumption, value: number) => (item.unit === 'share' ? exact(Math.round(value * 1000) / 10) : exact(value))
const unit = (item: Assumption) => (item.unit === 'share' ? '%' : item.unit === 'factor' ? '×' : ` ${item.unit}`)
const shown = (item: Assumption, value: number) => (item.unit === 'on/off' ? (value ? 'on' : 'off') : `${plain(item, value)}${unit(item)}`)
const changed = computed(() => ASSUMPTIONS.filter((item) => state.assumptions[item.key] !== item.default).length)
const reset = () => {
    for (const item of ASSUMPTIONS) state.assumptions[item.key] = item.default
}
// Only what moves the figure is ranked. Null where the data supports no capacity to move.
const ranking = computed(() => sim.ranking.value.filter((entry) => entry.spread && count(entry.low!) !== count(entry.high!)))
const first = computed(() => sim.views.value[0])
</script>

<template>
    <section class="sim-section" aria-labelledby="sim-assumptions">
        <h2 id="sim-assumptions">Assumptions</h2>
        <p class="sim-lede">
            Everything about a machine that was not on the bench is one of these. Each has a default and a range, and you can move it. {{ changed ? `${changed} changed from the default.` : 'All are at their defaults.' }}
            <button v-if="changed" type="button" class="sim-quiet" @click="reset">Back to the defaults</button>
        </p>
        <p v-if="!CAPABLE" class="sim-sub">Today only the network time and the client timeout change anything on this page: the rest feed a capacity, and none is modelled yet.</p>
        <ul class="sim-assumptions">
            <li v-for="item in ASSUMPTIONS" :key="item.key">
                <label :for="`sim-a-${item.key}`">{{ ASSUMPTION_LABEL[item.key] }} <SimTag p="assumed" /></label>
                <span class="sim-assumption-input">
                    <input v-if="item.unit === 'on/off'" :id="`sim-a-${item.key}`" type="checkbox" :checked="Boolean(state.assumptions[item.key])" @change="set(item, $event)" />
                    <input v-else :id="`sim-a-${item.key}`" type="range" :min="item.min" :max="item.max" :step="stepOf(item)" :value="state.assumptions[item.key]" :aria-valuetext="shown(item, state.assumptions[item.key])" @input="set(item, $event)" />
                    <output :for="`sim-a-${item.key}`">{{ shown(item, state.assumptions[item.key]) }}</output>
                </span>
                <small v-if="item.key === 'speedError' && SPEEDS">
                    How fast a core of a server is against a core of the bench host{{ HOST.cpu ? ` (${HOST.cpu})` : '' }} comes from one test, stress-ng's div16. On it the servers offered here
                    score {{ sig(SPEEDS.low) }} to {{ sig(SPEEDS.high) }} of the bench host. One test is a narrow basis, and other single-core benchmarks rank processors differently, in either direction. This
                    correction moves every modelled capacity in proportion, so try both ends of it. The bench host was scored with
                    stress-ng {{ HOST.tool ?? 'of an unrecorded version' }} and the servers with {{ SOURCES.scores.toolVersion }}.
                </small>
                <small v-else-if="item.key === 'speedError'">The bench host has no score yet, so every server is taken to be as fast, core for core, as the bench host.</small>
                <small>{{ item.description }} Default {{ shown(item, item.default) }}<template v-if="item.unit !== 'on/off'">, range {{ plain(item, item.min) }} to {{ shown(item, item.max) }}</template>.</small>
            </li>
        </ul>

        <div class="sim-two">
            <div>
                <h3>Which assumptions matter most</h3>
                <p v-if="!ranking.length" class="sim-sub">
                    Nothing to rank yet: no capacity is modelled for configuration {{ first.letter }} on this action at the data it has, so no assumption can move one.
                </p>
                <template v-else>
                    <p class="sim-sub">
                        The modelled limit of configuration {{ first.letter }} ({{ first.name }}), with each assumption taken to the two ends of its range in turn. Widest effect first.
                    </p>
                    <ol class="sim-ranking">
                        <li v-for="entry in ranking" :key="entry.key">
                            <span>{{ ASSUMPTION_LABEL[entry.key] }}</span>
                            <span class="sim-ranking-bar" aria-hidden="true"><i :style="{ width: `${Math.min(100, (entry.spread! / ranking[0].spread!) * 100)}%` }" /></span>
                            <span class="num">{{ count(Math.min(entry.low!, entry.high!)) }} to {{ count(Math.max(entry.low!, entry.high!)) }} <SimTag p="modelled" /></span>
                        </li>
                    </ol>
                </template>
            </div>
            <div>
                <h3>Not in the model</h3>
                <ul class="sim-bullets">
                    <li>Middleware, authentication and sessions. The benchmark route skips them, and is exempt from the rate limiter.</li>
                    <li>The network between app and database, unless you set it above. On the bench both were on one machine.</li>
                    <li>Memory. Every target had 1 GiB, and the model never runs out of it. In an earlier run PHP-FPM did, on the fan-out.</li>
                    <li>More than one CPU. Nothing was measured on more than one, so how work spreads over cores is an assumption, not a result.</li>
                    <li>A database of your size. The bench has 1,000 users and 10,000 blogs, on a MySQL with its default settings. Storage and I/O are not modelled.</li>
                    <li>Whether a server recovers after an overload. The model has a view, which is labelled where it shows, and no run behind it.</li>
                    <li>Burstable credits, autoscaling, deploys, cold starts, TLS and the load balancer.</li>
                    <li>A real mix of requests. The percentiles of a mix are share-weighted here, which is exact for one action only.</li>
                    <li>How PHP workers behave once busy. The worker limit uses the time a request takes on a quiet server; Octane stopped sooner than that on the bench.</li>
                </ul>
                <p class="sim-sub"><a :href="withBase('/method')">Method</a> says how the runs were made and where they fall short.</p>
            </div>
        </div>
    </section>
</template>
