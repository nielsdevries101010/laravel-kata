<script setup lang="ts">
import { PHOTO_CREDITS } from './content'
import { sig } from './logic'
import { CHECKED, SOURCES } from './presets'
import { HOST, SPEEDS } from './useSimulator'
</script>

<template>
    <section class="sim-section" aria-labelledby="sim-credits">
        <h2 id="sim-credits">Credits and sources</h2>
        <div class="sim-two">
            <div>
                <h3>Photographs</h3>
                <p class="sim-sub">From Wikimedia Commons, resized. None is covered by this project's licence; each keeps the terms beside it.</p>
                <ul class="sim-bullets">
                    <li v-for="credit in PHOTO_CREDITS" :key="credit.url">
                        <a :href="credit.url" rel="noopener">{{ credit.title }}</a>, {{ credit.author }}. {{ credit.terms }}.
                    </li>
                </ul>
            </div>
            <div>
                <h3>Icons</h3>
                <p class="sim-sub">
                    From <a href="https://github.com/lucide-icons/lucide" rel="noopener">Lucide</a>, unmodified, under the ISC License; the search and link icons derive from Feather, under the MIT
                    License. The elephant mark and the avatars are drawn for this page.
                </p>
                <h3>Servers, prices and speeds</h3>
                <ul class="sim-bullets">
                    <li>
                        {{ SOURCES.scores.attribution.replace(/ \(https[^)]*\)/, '') }} <a :href="SOURCES.scores.url" rel="noopener">Source</a>,
                        <a :href="SOURCES.scores.licenceUrl" rel="noopener">{{ SOURCES.scores.licence }}</a>.
                    </li>
                    <li>
                        The score is stress-ng's div16 test on one vCPU. It flatters AMD's c7a far more than other benchmarks do, so c7a.xlarge is not offered. A database class has no score of
                        its own: it takes that of the EC2 type with the same processor.
                    </li>
                    <li v-if="SPEEDS">
                        The bench host{{ HOST.cpu ? `, an ${HOST.cpu},` : '' }} scored {{ HOST.score?.toLocaleString('en-GB') }} on the same test, which puts a core of the servers offered here at
                        {{ sig(SPEEDS.low) }} to {{ sig(SPEEDS.high) }} of one of its own. It was scored with stress-ng {{ HOST.tool ?? 'of an unrecorded version' }}, the servers with
                        {{ SOURCES.scores.toolVersion }}. One test is a narrow basis, and other single-core benchmarks rank these processors differently; the assumptions carry a core speed correction for that.
                    </li>
                    <li v-else>
                        <strong>Instance speed is not anchored yet.</strong> The bench host has not been scored with the same test, so the model takes a core of every server to be exactly as fast as
                        a core of the bench host. Until it is, choosing a faster processor changes the price and not the speed.
                    </li>
                    <li>
                        Prices are AWS on-demand list prices for Linux in us-east-1, in US dollars, read on {{ CHECKED }} from the
                        <a :href="SOURCES.ec2Prices.url" rel="noopener">EC2</a> and <a :href="SOURCES.rdsPrices.url" rel="noopener">RDS</a> price lists.
                    </li>
                </ul>
                <p class="sim-sub">Trunkated is made up for this page. It is not a product, and any likeness to a real network or a real elephant is a coincidence.</p>
            </div>
        </div>
    </section>
</template>
