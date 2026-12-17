<script setup lang="ts">
import { computed } from 'vue'
import { whole } from './logic'
import { useSimulator } from './useSimulator'

// Reads the shared clock, so that a tick redraws this and nothing around it
const props = defineProps<{ seconds: number }>()
const sim = useSimulator()
const shown = computed(() => whole(Math.floor(Math.min(sim.elapsed.value, props.seconds) * 1000)))
</script>

<template>
    <!-- Never announced: the summary under the panes speaks once, when every pane has finished -->
    <span class="sim-counter" aria-hidden="true">
        <template v-if="sim.reduced.value">waiting</template>
        <template v-else>{{ shown }} ms</template>
    </span>
</template>
