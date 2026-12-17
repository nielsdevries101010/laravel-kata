<script setup lang="ts">
import { useData } from 'vitepress'
import DefaultTheme from 'vitepress/theme'
import HomeFinding from './components/HomeFinding.vue'

const { theme } = useData()
</script>

<template>
    <DefaultTheme.Layout>
        <template #home-hero-after><HomeFinding /></template>
        <!-- The footer carries this line too, but VitePress hides the footer on pages with a sidebar -->
        <template #doc-after>
            <p class="lw-disclaimer">{{ theme.footer.message }}</p>
        </template>
    </DefaultTheme.Layout>
</template>
