<script setup lang="ts">
import { computed } from 'vue'
import { hash } from './logic'

const props = defineProps<{ name: string; size?: number }>()

// Warm greys and browns. No blue: a blue elephant is somebody else's mascot.
const TONES = ['#8d8379', '#a08a74', '#77706b', '#b09a86', '#6c625a', '#96897f']
const look = computed(() => {
    const value = hash(props.name)

    return { tone: TONES[value % TONES.length], ear: 6 + ((value >>> 3) % 3) * 2, tusks: ((value >>> 6) & 1) === 1 }
})
</script>

<template>
    <svg class="tk-avatar" :width="size ?? 36" :height="size ?? 36" viewBox="0 0 40 40" aria-hidden="true">
        <circle cx="20" cy="20" r="20" class="tk-avatar-bg" />
        <ellipse cx="9" cy="18" :rx="look.ear" ry="10" :fill="look.tone" opacity="0.75" />
        <ellipse cx="31" cy="18" :rx="look.ear" ry="10" :fill="look.tone" opacity="0.75" />
        <circle cx="20" cy="18" r="10" :fill="look.tone" />
        <path d="M20 22v8q0 4-4 3" fill="none" :stroke="look.tone" stroke-width="5" stroke-linecap="round" />
        <g v-if="look.tusks" stroke="#fbf6ee" stroke-width="2" stroke-linecap="round">
            <path d="M15 25l-2 4" />
            <path d="M25 25l2 4" />
        </g>
        <circle cx="16" cy="17" r="1.3" fill="#2a2521" />
        <circle cx="24" cy="17" r="1.3" fill="#2a2521" />
    </svg>
</template>
