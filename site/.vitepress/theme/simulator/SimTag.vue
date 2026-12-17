<script setup lang="ts">
import type { Provenance } from './model'

// Every figure on the page wears one of these, so its class can be read without colour
defineProps<{ p: Provenance }>()
</script>

<template>
    <span class="sim-tag" :data-p="p">{{ p }}</span>
</template>
