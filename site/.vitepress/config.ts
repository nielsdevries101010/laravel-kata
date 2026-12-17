import { writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig } from 'vitepress'

// GitHub Pages serves a project site under /<repo>/ and a custom domain at /.
// The Pages workflow sets both from where the site is actually deployed, so no domain is assumed here.
const origin = (process.env.SITE_URL ?? 'http://localhost:4173').replace(/\/$/, '')
const base = process.env.SITE_BASE ?? '/'
const url = (path = '') => `${origin}${base}${path}`

// The name and the domain are placeholders: SITE_NAME, SITE_URL and SITE_BASE set them at build time.
const title = process.env.SITE_NAME || 'LaraWars'
const description =
    'Laravel PHP, Laravel Rust and Laravel Go on the same tasks, each written badly and written well. An open, reproducible benchmark.'
const repo = 'https://github.com/HendrikPrinsZA/laravel-kata'

export default defineConfig({
    lang: 'en',
    title,
    description,
    base,
    cleanUrls: true,
    lastUpdated: true,
    sitemap: { hostname: url() },

    head: [
        ['link', { rel: 'icon', type: 'image/svg+xml', href: `${base}favicon.svg` }],
        ['meta', { name: 'theme-color', content: '#d6336c' }],
        ['meta', { property: 'og:type', content: 'website' }],
        ['meta', { property: 'og:site_name', content: title }],
        ['meta', { name: 'twitter:card', content: 'summary' }],
        [
            'script',
            { type: 'application/ld+json' },
            JSON.stringify({ '@context': 'https://schema.org', '@type': 'WebSite', name: title, description, url: url() }),
        ],
    ],

    // Per-page canonical URL and social tags
    transformPageData(page) {
        const path = page.relativePath.replace(/(^|\/)index\.md$/, '$1').replace(/\.md$/, '')
        const pageTitle = page.title ? `${page.title} | ${title}` : title
        const pageDescription = page.frontmatter.description ?? description

        if (page.frontmatter.hero) page.frontmatter.hero.name ??= title
        page.frontmatter.head ??= []
        page.frontmatter.head.push(
            ['link', { rel: 'canonical', href: url(path) }],
            ['meta', { property: 'og:url', content: url(path) }],
            ['meta', { property: 'og:title', content: pageTitle }],
            ['meta', { property: 'og:description', content: pageDescription }],
        )
    },

    buildEnd({ outDir }) {
        writeFileSync(resolve(outDir, 'robots.txt'), `User-agent: *\nAllow: /\n\nSitemap: ${url('sitemap.xml')}\n`)
    },

    themeConfig: {
        logo: '/favicon.svg',
        nav: [
            { text: 'Results', link: '/results' },
            { text: 'Findings', link: '/findings' },
            { text: 'Method', link: '/method' },
            { text: 'Workloads', link: '/workloads' },
            { text: 'Background', link: '/background' },
            { text: 'Roadmap', link: '/roadmap' },
        ],
        sidebar: [
            {
                text: 'The benchmark',
                items: [
                    { text: 'Results', link: '/results' },
                    { text: 'Findings', link: '/findings' },
                    { text: 'Method', link: '/method' },
                    { text: 'Workloads', link: '/workloads' },
                ],
            },
            {
                text: 'The project',
                items: [
                    { text: 'Background', link: '/background' },
                    { text: 'Roadmap', link: '/roadmap' },
                    { text: 'About', link: '/about' },
                ],
            },
        ],
        socialLinks: [{ icon: 'github', link: repo }],
        search: { provider: 'local' },
        editLink: { pattern: `${repo}/edit/main/site/:path`, text: 'Suggest a change to this page' },
        footer: {
            message: 'Independent project. Not affiliated with or endorsed by Laravel. Laravel is a trademark of its owner.',
            copyright: 'Code and data released under the MIT License.',
        },
    },
})
