import type { Theme } from 'vitepress'
import DefaultTheme from 'vitepress/theme'
import RunResults from './components/RunResults.vue'
import './custom.css'

export default {
    extends: DefaultTheme,
    enhanceApp({ app }) {
        app.component('RunResults', RunResults)
    },
} satisfies Theme
