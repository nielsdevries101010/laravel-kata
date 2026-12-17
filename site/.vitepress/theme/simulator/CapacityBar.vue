<script setup lang="ts">
import { computed } from 'vue'
import { count, whole } from './logic'
import type { PaneView } from './useSimulator'
import { CAPABLE, useSimulator } from './useSimulator'

// Offered load against capacity on one axis. Three kinds of mark, kept apart: what a run measured on the bench's one
// CPU (a band between the last step held and the next), what the model says for this configuration (a line), and
// where no run has been (hatched).
const props = defineProps<{ view: PaneView }>()
const sim = useSimulator()

const bar = computed(() => {
    const { cap, params, level, inMix } = props.view
    // With nothing modelled there is no load control, and so no load to draw
    const load = CAPABLE ? sim.state.load : 0
    // The band belongs to one workload, so it is drawn only when the offered load is that workload alone
    const single = inMix && props.view.mix.length === 1
    const ceiling = single && level >= 2 ? (params?.ceiling ?? null) : null
    // Nothing was offered past the first step that did not hold. A mix has no such step, only the rate it was measured to.
    const measuredTo = ceiling ? (ceiling.next ?? ceiling.held) : level === 3 ? cap.measuredTo : null
    if (measuredTo === null && cap.limit === null) return null
    const max = Math.max(load, cap.limit ?? 0, measuredTo ?? 0) * 1.15
    const at = (rate: number) => `${Math.min(100, (rate / max) * 100)}%`

    return {
        max,
        load: at(load),
        over: cap.limit !== null && load >= cap.limit,
        limit: cap.limit === null ? null : at(cap.limit),
        // A target that held the top step has no bracket: its ceiling was not found
        band: ceiling?.next ? { left: at(ceiling.held), width: `${((ceiling.next - ceiling.held) / max) * 100}%` } : null,
        unmeasured: measuredTo === null ? null : at(measuredTo),
        ceiling,
    }
})
</script>

<template>
    <figure v-if="bar" class="sim-cap">
        <div class="sim-cap-plot" aria-hidden="true">
            <i v-if="bar.unmeasured" class="sim-cap-unmeasured" :style="{ left: bar.unmeasured }" />
            <i v-if="bar.band" class="sim-cap-band" :style="{ left: bar.band.left, width: bar.band.width }" />
            <i v-if="CAPABLE" class="sim-cap-load" :class="{ 'is-over': bar.over }" :style="{ width: bar.load }" />
            <i v-if="bar.limit" class="sim-cap-limit" :style="{ left: bar.limit }" />
        </div>
        <div class="sim-cap-axis" aria-hidden="true"><span>0</span><span>{{ count(bar.max) }} a second</span></div>
        <figcaption>
            <span v-if="CAPABLE"><i class="sim-key is-load" /> offered {{ count(sim.state.load) }}</span>
            <span v-if="bar.limit"><i class="sim-key is-limit" /> modelled limit about {{ count(view.cap.limit!) }}</span>
            <span v-if="bar.band"><i class="sim-key is-band" /> measured on the bench's one CPU: held {{ whole(bar.ceiling!.held) }}, not {{ whole(bar.ceiling!.next!) }}</span>
            <span v-else-if="bar.ceiling">On the bench's one CPU it held the top step, {{ whole(bar.ceiling.held) }}: its ceiling was not found.</span>
            <span v-if="bar.unmeasured"><i class="sim-key is-unmeasured" /> not measured</span>
        </figcaption>
    </figure>
</template>
