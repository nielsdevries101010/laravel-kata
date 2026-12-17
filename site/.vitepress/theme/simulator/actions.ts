// What each thing a visitor can do in Trunkated stands for in the benchmark. This is the one place that mapping
// lives: the app, the action bar, the data loader and the table on the page all read it. Nothing here is a result.

export type Screen = 'wallow' | 'thread' | 'profile'

export interface ActionDef {
    id: string
    screen: Screen
    // The button, in the app's own words, and the same thing said plainly
    label: string
    plain: string
    workload: string
    // What the two variants of the workload do, from the workloads page
    naive: string
    optimised: string
    // Rows the screen draws. The input size a figure was measured at comes from the run, not from here.
    rows: number
    // Share of requests in the "typical browsing" mix. An assumption about a made-up app, shown as one.
    browsing: number
}

// Not an action: an empty request, shown as each configuration's floor
export const PING = 'Bench.ping'

export const ACTIONS: ActionDef[] = [
    {
        id: 'feed',
        screen: 'wallow',
        label: 'Open the Wallow',
        plain: 'The feed: 100 bellows, each with a figure for its author',
        workload: 'Eloquent.eagerLoading',
        naive: 'one query per row (N+1)',
        optimised: 'eager loading',
        rows: 100,
        browsing: 40,
    },
    {
        id: 'stampedes',
        screen: 'wallow',
        label: 'Stampedes',
        plain: 'Trending: a count, a lowest and a highest figure per group',
        workload: 'Eloquent.groupByVersusLoop',
        naive: 'one query per figure per group',
        optimised: 'one GROUP BY',
        rows: 5,
        browsing: 5,
    },
    {
        id: 'stats',
        screen: 'wallow',
        label: 'Herd statistics',
        plain: 'An average over every row',
        workload: 'Eloquent.getCollectionAverage',
        naive: 'loading every row and averaging in memory',
        optimised: 'AVG in SQL',
        rows: 3,
        browsing: 3,
    },
    {
        id: 'post',
        screen: 'wallow',
        label: 'Bellow to the herd',
        plain: 'Post: one notification row written per herd member',
        workload: 'Write.insertRowsVersusBulk',
        naive: 'one insert per row',
        optimised: 'one insert for all rows',
        rows: 1,
        browsing: 4,
    },
    {
        id: 'previews',
        screen: 'wallow',
        label: 'Link previews for ten links',
        plain: 'Ten small waits, one per link',
        workload: 'Concurrent.sequentialVsProcess',
        naive: 'the tasks one after another',
        optimised: 'the tasks fanned out',
        rows: 10,
        browsing: 1,
    },
    {
        id: 'thread',
        screen: 'thread',
        label: 'Open a thread',
        plain: 'Replies, and for each replier a related figure',
        workload: 'Eloquent.nestedEagerLoading',
        naive: 'two queries per row, two levels deep',
        optimised: 'eager loading both levels',
        rows: 8,
        browsing: 10,
    },
    {
        id: 'flappers',
        screen: 'thread',
        label: 'Who flapped this',
        plain: 'A card for each elephant that liked the bellow',
        workload: 'Eloquent.findVersusFindMany',
        naive: 'one lookup per id',
        optimised: 'one query for all ids',
        rows: 10,
        browsing: 8,
    },
    {
        id: 'remembered',
        screen: 'thread',
        label: 'Who flapped this, with Remember on',
        plain: 'The same cards, read through a cache',
        workload: 'Cache.remember',
        naive: 'a query on every lookup',
        optimised: 'reading through a Redis cache',
        rows: 10,
        browsing: 8,
    },
    {
        id: 'profile',
        screen: 'profile',
        label: 'View a profile',
        plain: 'The counts in the header',
        workload: 'Eloquent.withCount',
        naive: 'loading every related row and counting in memory',
        optimised: 'counting in SQL',
        rows: 3,
        browsing: 12,
    },
    {
        id: 'active',
        screen: 'profile',
        label: 'Count who has bellowed',
        plain: 'How many of the herd have posted at all',
        workload: 'Eloquent.getCollectionRelatedCount',
        naive: 'loading every user and filtering in memory',
        optimised: 'filtering and counting in SQL',
        rows: 1,
        browsing: 3,
    },
    {
        id: 'tremors',
        screen: 'profile',
        label: 'Mark all Tremors as felt',
        plain: 'Notifications: every unread row updated',
        workload: 'Write.updateRowsVersusMass',
        naive: 'loading the models and saving each',
        optimised: 'one update',
        rows: 6,
        browsing: 3,
    },
    {
        id: 'invite',
        screen: 'profile',
        label: 'Invite elephants',
        plain: 'A form with a list of invitees, validated. No database.',
        workload: 'Laravel.validation',
        naive: 'one validator per item',
        optimised: 'one validator with nested rules',
        rows: 4,
        browsing: 1,
    },
    {
        id: 'import',
        screen: 'profile',
        label: 'Import a herd',
        plain: 'Rows written, half of which exist already',
        workload: 'Write.upsert',
        naive: 'looking each row up, then inserting or updating',
        optimised: 'one upsert',
        rows: 6,
        browsing: 1,
    },
    {
        id: 'history',
        screen: 'profile',
        label: 'Scroll back to the first bellow',
        plain: 'The whole history, a page at a time',
        workload: 'Eloquent.chunkVersusChunkById',
        naive: 'paging by offset',
        optimised: 'paging by the last id seen',
        rows: 3,
        browsing: 1,
    },
]

export const SCREENS: Record<Screen, string> = { wallow: 'The Wallow', thread: 'Thread', profile: 'Profile' }

export const actionById = (id: string) => ACTIONS.find((action) => action.id === id)

// What the loader ships: the workloads the actions use, and the ping
export const WORKLOADS = [PING, ...ACTIONS.map((action) => action.workload)]
