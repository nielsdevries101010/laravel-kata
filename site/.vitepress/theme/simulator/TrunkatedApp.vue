<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { SCREENS } from './actions'
import type { Screen } from './actions'
import { COPY, ELEPHANTS, feed, icon, LINKS, photo, REPLIES, STAMPEDES, TREMORS } from './content'
import { whole } from './logic'
import SimAvatar from './SimAvatar.vue'
import { useSimulator } from './useSimulator'

// The app itself. Every pane draws the same content from the same shared state; only `status` differs between them.
// A mirror pane answers the mouse but stays out of the tab order and the accessibility tree: the keyboard and
// screen-reader path is the first pane and the action bar.
const props = defineProps<{
    mirror: boolean
    status: 'idle' | 'waiting' | 'answered' | 'refused' | 'timeout' | 'down' | 'unmeasured'
    // What the model says stopped the server, for the 502 page
    cause: string
}>()

const sim = useSimulator()
const { ui } = sim
const WALLOW = feed(100)
const PRERENDERED = 8
const ME = ELEPHANTS[0]
const THREAD = WALLOW[4]
const HOME: Record<Screen, string> = { wallow: 'feed', thread: 'thread', profile: 'profile' }

const action = computed(() => sim.chosen.value)
const tab = computed(() => (props.mirror ? -1 : undefined))
// A hundred bellows carry two hundred buttons that all do one of two things. Only the first bellow's are tab stops:
// the rest answer the mouse, and the keyboard has the same actions in the tabs above and in the action bar.
const rowTab = (index: number) => (props.mirror || index > 0 ? -1 : undefined)
const waiting = computed(() => props.status === 'waiting')
const failed = computed(() => props.status === 'refused' || props.status === 'timeout')
const shown = computed(() => !waiting.value && !failed.value)
const n = computed(() => sim.sizeOf(action.value))
const bellows = computed(() => {
    const words = ui.forage.trim().toLowerCase()

    // The page is prerendered with the top of the feed only, and the rest is drawn in the browser
    return words ? WALLOW.filter((bellow) => `${bellow.text} ${bellow.author.name}`.toLowerCase().includes(words)) : sim.mounted.value ? WALLOW : WALLOW.slice(0, PRERENDERED)
})
const invitees = computed(() => ui.invitees.split('\n').map((line) => line.trim()).filter(Boolean))
const valid = computed(() => invitees.value.filter((line) => /^\S+@\S+\.\S+$/.test(line)).length)

// Keyboard focus must not fall off the page when the thing that had it goes away: a button on a screen that was
// left, or the drawer once it has closed. Only the pane the keyboard drives ever moves focus.
const root = ref<HTMLElement | null>(null)
async function act(id: string) {
    sim.perform(id)
    await nextTick()
    if (!props.mirror && root.value && !root.value.contains(document.activeElement)) root.value.querySelector<HTMLElement>('.tk-body')?.focus()
}
function bellow() {
    ui.invalid = !ui.draft.trim()
    if (!ui.invalid) act('post')
}
watch(
    () => ui.composing,
    async (open) => {
        // Not when the drawer was closed from outside the app, as by a button of the action bar that has the focus
        if (props.mirror || !(root.value?.contains(document.activeElement) || document.activeElement === document.body)) return
        await nextTick()
        root.value?.querySelector<HTMLElement>(open ? '.tk-drawer textarea' : '.tk-prompt')?.focus()
    },
)
function remember() {
    ui.remember = !ui.remember
}
</script>

<template>
    <!-- A mouse press in a mirror must not move focus into a region hidden from assistive technology -->
    <div ref="root" class="tk" :aria-hidden="mirror || undefined" @mousedown="mirror && $event.preventDefault()">
        <header class="tk-top">
            <svg class="tk-mark" viewBox="0 0 32 32" width="26" height="26" aria-hidden="true">
                <rect width="32" height="32" rx="8" />
                <circle cx="12" cy="14" r="7" opacity="0.7" />
                <circle cx="19" cy="14" r="7" />
                <path d="M23 18c2 3 2 6 0 8s-5 1-5-2" />
                <circle class="tk-mark-eye" cx="21.5" cy="12.5" r="1.1" />
            </svg>
            <strong>Trunkated</strong>
            <span class="tk-tagline">{{ COPY.tagline }}</span>
        </header>
        <nav class="tk-nav" aria-label="Trunkated">
            <button v-for="(label, screen) in SCREENS" :key="screen" type="button" :tabindex="tab" :aria-current="action.screen === screen ? 'page' : undefined" @click="act(HOME[screen])">
                {{ label }}
            </button>
        </nav>

        <div v-if="status === 'down'" class="tk-body tk-502">
            <h4>502 Bad Gateway</h4>
            <p>{{ COPY.down.join(' ') }}</p>
            <p>{{ cause }}</p>
        </div>

        <div v-else class="tk-body" :aria-busy="waiting" :tabindex="mirror ? -1 : 0" role="group" aria-label="Trunkated, the current screen">
            <!-- What stays on each screen whatever was asked for -->
            <template v-if="action.screen === 'wallow'">
                <div class="tk-tools">
                    <label class="tk-forage">
                        <span class="tk-icon" aria-hidden="true" v-html="icon('search')" />
                        <span class="visually-hidden">Forage: search the bellows</span>
                        <input v-model="ui.forage" type="search" placeholder="Forage" :tabindex="tab" :readonly="mirror" />
                    </label>
                    <button type="button" class="tk-chip" :tabindex="tab" @click="act('stampedes')"><span class="tk-icon" aria-hidden="true" v-html="icon('trending-up')" />Stampedes</button>
                    <button type="button" class="tk-chip" :tabindex="tab" @click="act('stats')">Herd statistics</button>
                </div>
                <button type="button" class="tk-prompt" :tabindex="tab" @click="ui.composing = true"><SimAvatar :name="ME.name" :size="28" />{{ COPY.compose }}</button>
            </template>

            <template v-else-if="action.screen === 'thread'">
                <article class="tk-bellow is-lead">
                    <SimAvatar :name="THREAD.author.name" />
                    <div>
                        <p class="tk-who"><b>{{ THREAD.author.name }}</b> <span>@{{ THREAD.author.handle }}</span></p>
                        <p>{{ THREAD.text }}</p>
                        <div class="tk-acts">
                            <button type="button" :tabindex="tab" @click="act(ui.remember ? 'remembered' : 'flappers')">
                                <span class="tk-icon" aria-hidden="true" v-html="icon('heart')" />Who flapped this
                            </button>
                            <button type="button" :tabindex="tab" :aria-pressed="ui.remember" @click="remember">
                                <span class="tk-icon" aria-hidden="true" v-html="icon('bookmark')" />Remember {{ ui.remember ? 'on' : 'off' }}
                            </button>
                        </div>
                    </div>
                </article>
            </template>

            <template v-else>
                <img class="tk-banner" v-bind="photo('eye')" loading="lazy" decoding="async" />
                <div class="tk-profile">
                    <SimAvatar :name="ME.name" :size="56" />
                    <p class="tk-who"><b>{{ ME.name }}</b> <span>@{{ ME.handle }}</span></p>
                    <p>{{ ME.bio }}</p>
                </div>
                <div class="tk-tools">
                    <button type="button" class="tk-chip" :tabindex="tab" @click="act('active')">Count who has bellowed</button>
                    <button type="button" class="tk-chip" :tabindex="tab" @click="act('tremors')"><span class="tk-icon" aria-hidden="true" v-html="icon('bell')" />Mark all Tremors as felt</button>
                    <button type="button" class="tk-chip" :tabindex="tab" @click="act('invite')"><span class="tk-icon" aria-hidden="true" v-html="icon('user-plus')" />Invite elephants</button>
                    <button type="button" class="tk-chip" :tabindex="tab" @click="act('import')">Import a herd</button>
                    <button type="button" class="tk-chip" :tabindex="tab" @click="act('history')">Scroll back to the first bellow</button>
                </div>
            </template>

            <!-- What was asked for: the same skeleton in every pane until that pane's wait is over -->
            <section v-if="action.id !== 'feed' || !shown" class="tk-panel" :aria-label="action.label">
                <div v-if="waiting" class="tk-skeleton">
                    <p>{{ (sim.still.value ? COPY.stillLoading : COPY.loading).join(' ') }}</p>
                    <div v-for="row in 4" :key="row"><i /><span><i /><i /></span></div>
                </div>
                <p v-else-if="status === 'refused'" class="tk-error"><b>{{ COPY.overload[0] }}</b> {{ COPY.overload[1] }}</p>
                <p v-else-if="status === 'timeout'" class="tk-error">
                    <b>{{ COPY.timeout(sim.state.assumptions.timeout)[0] }}</b> {{ COPY.timeout(sim.state.assumptions.timeout)[1] }}
                </p>

                <table v-else-if="action.id === 'stampedes'" class="tk-table">
                    <caption>Stampedes</caption>
                    <thead>
                        <tr><th scope="col">Tag</th><th scope="col">Bellows</th><th scope="col">Fewest flaps</th><th scope="col">Most flaps</th></tr>
                    </thead>
                    <tbody>
                        <tr v-for="(tag, at) in STAMPEDES" :key="tag"><th scope="row">{{ tag }}</th><td>{{ 212 - at * 37 }}</td><td>{{ 1 + at }}</td><td>{{ 96 - at * 11 }}</td></tr>
                    </tbody>
                </table>

                <dl v-else-if="action.id === 'stats'" class="tk-counts">
                    <div><dt>flaps a bellow, on average</dt><dd>14.2</dd></div>
                    <div><dt>bellows an elephant, on average</dt><dd>10</dd></div>
                    <div><dt>in a herd, on average</dt><dd>312</dd></div>
                </dl>

                <template v-else-if="action.id === 'post'">
                    <p class="tk-toast"><b>{{ COPY.bellowed[0] }}</b> A Tremor sent to {{ n ? `each of the ${whole(n)}` : 'everyone' }} in your herd.</p>
                    <article class="tk-bellow">
                        <SimAvatar :name="ME.name" />
                        <div>
                            <p class="tk-who"><b>{{ ME.name }}</b> <span>now</span></p>
                            <p>{{ ui.posted }}</p>
                        </div>
                    </article>
                </template>

                <template v-else-if="action.id === 'previews'">
                    <p class="tk-note">Monty Slowroll shared ten links.</p>
                    <ul class="tk-links">
                        <li v-for="link in LINKS" :key="link"><span class="tk-icon" aria-hidden="true" v-html="icon('link')" />{{ link }}</li>
                    </ul>
                </template>

                <ul v-else-if="action.id === 'thread'" class="tk-list">
                    <li v-for="([first, text], at) in REPLIES" :key="at" class="tk-bellow">
                        <SimAvatar :name="ELEPHANTS.find((elephant) => elephant.name.startsWith(first))!.name" :size="28" />
                        <div>
                            <p class="tk-who"><b>{{ ELEPHANTS.find((elephant) => elephant.name.startsWith(first))!.name }}</b> <span>herd of {{ 12 + at * 31 }}</span></p>
                            <p>{{ text }}</p>
                        </div>
                    </li>
                </ul>

                <template v-else-if="action.id === 'flappers' || action.id === 'remembered'">
                    <p class="tk-note">
                        Flapped by {{ whole(n ?? ELEPHANTS.length) }} elephants<template v-if="action.id === 'remembered'">. <b>{{ COPY.remembered[0] }}</b></template>
                    </p>
                    <ul class="tk-list">
                        <li v-for="elephant in ELEPHANTS" :key="elephant.handle" class="tk-bellow">
                            <SimAvatar :name="elephant.name" :size="28" />
                            <div>
                                <p class="tk-who"><b>{{ elephant.name }}</b></p>
                                <p>{{ elephant.bio }}</p>
                            </div>
                        </li>
                    </ul>
                    <p v-if="(n ?? 0) > ELEPHANTS.length" class="tk-note">and {{ whole(n! - ELEPHANTS.length) }} more</p>
                </template>

                <dl v-else-if="action.id === 'profile'" class="tk-counts">
                    <div><dt>bellows</dt><dd>1,204</dd></div>
                    <div><dt>herd</dt><dd>312</dd></div>
                    <div><dt>trails</dt><dd>14</dd></div>
                </dl>

                <p v-else-if="action.id === 'active'" class="tk-note">847 of the 1,000 elephants here have bellowed at least once.</p>

                <template v-else-if="action.id === 'tremors'">
                    <p class="tk-toast"><span class="tk-icon" aria-hidden="true" v-html="icon('check-check')" />{{ n ? whole(n) : 'All' }} Tremors marked as felt.</p>
                    <ul class="tk-links">
                        <li v-for="tremor in TREMORS" :key="tremor">{{ tremor }}</li>
                    </ul>
                </template>

                <template v-else-if="action.id === 'invite'">
                    <label class="tk-field">
                        Invitees, one address a line
                        <textarea v-model="ui.invitees" rows="4" :tabindex="tab" :readonly="mirror" />
                    </label>
                    <p class="tk-toast">{{ valid }} of {{ invitees.length }} {{ invitees.length === 1 ? 'address' : 'addresses' }} passed validation.</p>
                </template>

                <p v-else-if="action.id === 'import'" class="tk-toast">{{ n ? whole(n) : 'The' }} elephants imported. Half were in the herd already and were updated.</p>

                <template v-else-if="action.id === 'history'">
                    <p class="tk-note">Paged back through every bellow to the first.</p>
                    <article class="tk-bellow">
                        <SimAvatar :name="WALLOW[14].author.name" />
                        <div>
                            <p class="tk-who"><b>{{ WALLOW[14].author.name }}</b> <span>the first bellow</span></p>
                            <p>{{ WALLOW[14].text }}</p>
                        </div>
                    </article>
                </template>
            </section>

            <!-- The feed is what the Wallow was asked for, or what was already there -->
            <template v-if="action.screen === 'wallow' && (action.id !== 'feed' || shown)">
                <p v-if="!bellows.length" class="tk-note">
                    <template v-if="ui.forage.trim()"><b>{{ COPY.emptySearch[0] }}</b> {{ COPY.emptySearch[1] }}</template>
                    <template v-else><b>{{ COPY.emptyFeed[0] }}</b> {{ COPY.emptyFeed[1] }}</template>
                </p>
                <ul class="tk-list" :class="{ 'is-stale': action.id !== 'feed' && !shown }">
                    <li v-for="(item, at) in bellows" :key="item.id" class="tk-bellow">
                        <SimAvatar :name="item.author.name" />
                        <div>
                            <p class="tk-who">
                                <b>{{ item.author.name }}</b> <span>@{{ item.author.handle }} · {{ 14 + ((item.author.name.length * 53) % 90) }} bellows</span>
                            </p>
                            <p>{{ item.text }}</p>
                            <img v-if="item.photo" class="tk-photo" v-bind="item.photo" loading="lazy" decoding="async" />
                            <button v-if="item.links" type="button" class="tk-chip" :tabindex="tab" @click="act('previews')">
                                <span class="tk-icon" aria-hidden="true" v-html="icon('link')" />Link previews for ten links
                            </button>
                            <div class="tk-acts">
                                <button type="button" :tabindex="rowTab(at)" :aria-label="`${item.replies} replies: open the thread`" @click="act('thread')">
                                    <span class="tk-icon" aria-hidden="true" v-html="icon('message-circle')" />{{ item.replies }}
                                </button>
                                <span><span class="tk-icon" aria-hidden="true" v-html="icon('repeat-2')" />{{ item.id % 6 }}<span class="visually-hidden"> rebellows</span></span>
                                <button type="button" :tabindex="rowTab(at)" :aria-label="`${item.flaps} flaps: who flapped this`" @click="act('flappers')">
                                    <span class="tk-icon" aria-hidden="true" v-html="icon('heart')" />{{ item.flaps }}
                                </button>
                            </div>
                        </div>
                    </li>
                </ul>
            </template>
        </div>

        <form v-if="ui.composing" class="tk-drawer" @submit.prevent="bellow">
            <label>
                {{ COPY.compose }}
                <textarea v-model="ui.draft" rows="3" maxlength="280" :tabindex="tab" :readonly="mirror" :aria-invalid="ui.invalid || undefined" />
            </label>
            <p v-if="ui.invalid" class="tk-error"><b>{{ COPY.validation[0] }}</b> {{ COPY.validation[1] }}</p>
            <div class="tk-acts">
                <button type="button" :tabindex="tab" @click="ui.composing = false">Close</button>
                <button type="submit" class="tk-send" :tabindex="tab"><span class="tk-icon" aria-hidden="true" v-html="icon('send')" />Bellow to the herd</button>
            </div>
        </form>
    </div>
</template>
