---
layout: page
sidebar: false
pageClass: lw-simulator
title: Simulator
description: Trunkated, a made-up social network for elephants, waits as long as the benchmark says each stack would. Compare PHP-FPM, Octane, Rust and Go, side by side.
lastUpdated: false
---

<script setup>
import { defineAsyncComponent } from 'vue'

// VitePress prefetches this page's own chunk from every page that links to it, which the top navigation makes every
// page. So that chunk is kept to these few lines, and the simulator itself loads only once this page is open.
const Simulator = defineAsyncComponent(() => import('./.vitepress/theme/simulator/Simulator.vue'))
</script>

<Simulator />
