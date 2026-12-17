// Renders the simulator on the server in many states, against whatever run files are published. Not part of the
// site: nothing imports it. It needs no browser and no new dependency, only what VitePress already brings.
//
//   node site/.vitepress/theme/simulator/render.check.mjs
//
// The build prerenders one state, the default. This draws the rest: every action, both mixes, loads from idle to far
// past any limit, one to four panes, and clicks in every outcome the data allows, and fails on a template that throws
// or prints a missing value. It cannot see layout: that needs a browser.
import assert from 'node:assert/strict'
import path from 'node:path'
import { createServer } from 'vitepress'
import { h } from 'vue'
import { renderToString } from 'vue/server-renderer'

const here = import.meta.dirname
// The run engine asks for animation frames. Here nothing is animated: a click is finished by hand.
globalThis.requestAnimationFrame = () => 0
globalThis.cancelAnimationFrame = () => {}

const server = await createServer(path.resolve(here, '../../..'), { middlewareMode: true, hmr: false, ws: false, watch: null })
const load = (file) => server.ssrLoadModule(path.join(here, file))

try {
    const { default: Simulator } = await load('Simulator.vue')
    const { default: SimPane } = await load('SimPane.vue')
    const { default: SimTimeline } = await load('SimTimeline.vue')
    const { default: DecisionPanel } = await load('DecisionPanel.vue')
    const { default: AssumptionsPanel } = await load('AssumptionsPanel.vue')
    const { provideSimulator } = await load('useSimulator.ts')
    const { decode } = await load('logic.ts')
    const { ACTIONS } = await load('actions.ts')
    const { createSSRApp } = await server.ssrLoadModule('vue')

    const text = (html) =>
        html
            .replace(/<style[\s\S]*?<\/style>/g, '')
            .replace(/<[^>]+>/g, ' ')
            .replace(/&[a-z]+;|&#\d+;/g, ' ')
    const sound = (html, name) => {
        const missing = text(html).match(/.{0,60}\b(NaN|undefined|Infinity|null|\[object)\b.{0,40}/)
        assert.ok(!missing, `${name} prints a missing value: ${missing?.[0]}`)
        // A list price is exact, and is the one figure allowed more than two significant digits
        const precise = text(html).match(/.{0,60}(?<![$\d.])\d+\.\d{4,}\b.{0,20}/)
        assert.ok(!precise, `${name} prints a figure with false precision: ${precise?.[0]}`)
    }

    const PANES = [
        'php-fpm_b_m7g.large_2~rust_b_m7g.large_2',
        'php-fpm_a_t3.medium_1~php-octane_b_c8g.2xlarge_3~rust_a_m7i.large_1~go_b_t4g.medium_50',
        'go_a_c7g.xlarge_1',
    ]
    const LOADS = [1, 50, 100, 400, 3200, 100000]

    // ---- The whole page, as a link would open it
    let pages = 0
    for (const action of ACTIONS) {
        for (const mix of ['action', 'browsing']) {
            for (const [at, panes] of PANES.entries()) {
                const query = `panes=${panes}&action=${action.id}&mix=${mix}&load=${LOADS[(pages + at) % LOADS.length]}&rewrite=${at ? 250000 : ''}&database=db.t4g.medium`
                const html = await renderToString(createSSRApp(Simulator, { query }))
                sound(html, query)
                assert.equal(html.match(/class="sim-pane[ "]/g).length, panes.split('~').length, query)
                assert.match(html, /A model, not a measurement|Smoke runs replayed, not a forecast/)
                assert.ok(html.includes(action.workload), query)
                pages++
            }
        }
    }

    // ---- Clicks. The queue is settled as it is for a visitor who asked for no motion, so overload shows at once.
    const seen = { kinds: new Set(), phases: new Set(), levels: new Set() }
    let clicks = 0
    const Harness = {
        props: ['query', 'action', 'finished'],
        setup(props) {
            const sim = provideSimulator(decode(props.query))
            sim.reduced.value = true
            sim.mounted.value = true
            // Several clicks, so that the shared luck lands on more than one of the hundred dots
            for (let i = 0; i < 1 + (clicks % 5); i++) sim.perform(props.action)
            if (props.finished) sim.finish(clicks % 2 === 0)
            for (const outcome of sim.run.value.outcomes) seen.kinds.add(outcome.kind)
            for (const entry of sim.live.value) seen.phases.add(entry?.phase ?? 'not modelled')
            for (const view of sim.views.value) seen.levels.add(view.level)

            return () => h('div', [...sim.views.value.map((view) => h(SimPane, { view, key: view.index })), h(SimTimeline), h(DecisionPanel), h(AssumptionsPanel)])
        },
    }
    const EXTRA = ['', '&a.timeout=1&a.queueLimit=5000', '&a.networkMs=5&a.capAtMeasured=0&a.headroom=0.6&a.discount=0.5', '&mix=browsing']
    for (const action of ACTIONS) {
        for (const panes of PANES) {
            for (const load of LOADS) {
                const query = `panes=${panes}&action=${action.id}&load=${load}${EXTRA[clicks % EXTRA.length]}`
                for (const finished of [false, true]) {
                    const html = await renderToString(createSSRApp(Harness, { query, action: action.id, finished }))
                    sound(html, `${query} (${finished ? 'finished' : 'waiting'})`)
                    // A pane with a figure waits behind the same skeleton as the others, and shows the screen once it has finished
                    if (finished) assert.ok(!html.includes('tk-skeleton'), query)
                }
                clicks++
            }
        }
    }

    console.log(`render: ${pages} pages and ${clicks * 2} clicked states drawn without a missing value`)
    console.log(`   data levels met: ${[...seen.levels].sort().join(', ')} · queue phases: ${[...seen.phases].join(', ')} · click outcomes: ${[...seen.kinds].join(', ')}`)
} finally {
    await server.close()
}
