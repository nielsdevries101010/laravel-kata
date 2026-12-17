<script setup lang="ts">
import { withBase } from 'vitepress'
import { data as runs } from '../runs.data'

// One finding from the latest ramp: the N+1 workload held the same rate on every target until the query was fixed
const WORKLOAD = 'Eloquent.eagerLoading'
const KIND_LABEL = { smoke: 'Smoke run, not a result', result: 'Result' }

const run = runs.find((candidate) => candidate.mode === 'ramp' && !candidate.stale)
const cells = run?.cells.filter((cell) => cell.workload === WORKLOAD) ?? []
const groups = [
    { title: 'Naive: one query per row', cells: cells.filter((cell) => cell.variant === 'a') },
    { title: 'Optimised: eager loading', cells: cells.filter((cell) => cell.variant === 'b') },
]
const [naive, eager] = groups.map((group) => group.cells.map((cell) => cell.value))
const scale = Math.max(...naive, ...eager)
const next = run?.settings.steps?.find((step) => step > naive[0])
const count = (value: number) => value.toLocaleString('en')

// The sentences below are written for one shape of result, so they are shown only while the data has that shape:
// every target held the same naive rate in every pass, and at least one held more once the query was fixed
const holds =
    naive.length > 1 &&
    next !== undefined &&
    groups[0].cells.every((cell) => cell.low === naive[0] && cell.high === naive[0]) &&
    Math.max(...eager) > naive[0]
</script>

<template>
    <section v-if="run && holds" class="lw-finding" aria-labelledby="lw-finding">
        <div class="lw-finding-box">
            <div>
                <p><strong class="lw-badge" :class="`is-${run.kind}`">{{ KIND_LABEL[run.kind] }}</strong></p>
                <h2 id="lw-finding">Rewriting an N+1 in a faster language did not raise what it held. Fixing the query did.</h2>
                <p>
                    With one query per row, {{ naive.length === 4 ? 'all four' : `all ${naive.length}` }} targets held {{ count(naive[0]) }} requests
                    per second and none held {{ count(next!) }}, the next step. With eager loading they held
                    {{ count(Math.min(...eager)) }} to {{ count(Math.max(...eager)) }}.
                </p>
                <p class="lw-finding-meta">
                    Highest rate held on <code>{{ WORKLOAD }}</code
                    >, on a ladder of fixed steps. {{ run.limits }} per target, same MySQL data. {{ run.date }}, commit
                    <a :href="run.commit_url">{{ run.commit }}</a
                    >.
                </p>
                <p><a :href="withBase('/results')">See the latest runs</a></p>
            </div>
            <div class="lw-finding-bars">
                <div v-for="group in groups" :key="group.title">
                    <h3>{{ group.title }}</h3>
                    <ul>
                        <li v-for="cell in group.cells" :key="cell.target">
                            <span>{{ run.targets[cell.target] ?? cell.target }}</span>
                            <span
                                class="lw-bar"
                                :class="{ 'is-spare': cell.spare !== undefined }"
                                :data-target="cell.target"
                                :style="{ '--lw-share': cell.value / scale }"
                                aria-hidden="true"
                                ><i
                            /></span>
                            <span class="num">
                                {{ count(cell.value) }}<template v-if="cell.spare !== undefined"
                                    ><span aria-hidden="true">†</span><span class="visually-hidden"> with CPU to spare</span></template
                                >
                            </span>
                        </li>
                    </ul>
                </div>
                <p class="lw-finding-meta">
                    Requests per second. Both groups share one scale.
                    <template v-if="cells.some((cell) => cell.spare !== undefined)">† The target still had CPU to spare at that rate.</template>
                </p>
            </div>
        </div>
    </section>
</template>
