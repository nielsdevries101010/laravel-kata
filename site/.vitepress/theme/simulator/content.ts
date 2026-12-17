// Everything Trunkated says and shows. The same in every pane: only the wait differs.
import credits from './assets/CREDITS.md?raw'

const photos = import.meta.glob<string>('./assets/photos/*.webp', { eager: true, import: 'default' })
const icons = import.meta.glob<string>('./assets/icons/*.svg', { eager: true, query: '?raw', import: 'default' })

export const icon = (name: string) => icons[`./assets/icons/${name}.svg`] ?? ''

export interface Photo {
    src: string
    alt: string
    width: number
    height: number
}

const PHOTOS: Record<string, [alt: string, height: number]> = {
    bathing: ['An elephant half under water in a river.', 576],
    eye: ["Close view of an elephant's eye and wrinkled skin.", 638],
    'face-close': ["Close view of an elephant's face and trunk.", 640],
    'face-front': ["An elephant's face seen from the front.", 720],
    grazing: ['A young elephant walking through grass near trees.', 640],
    'mother-and-calf-mud': ['An adult elephant and a calf walking side by side, both muddy.', 721],
    'red-dust': ['An elephant covered in red dust, walking across grass.', 640],
    'savanna-bull': ['An elephant standing in open grassland with its trunk curled.', 640],
    'tiepolo-drawing': ['A sepia drawing of an elephant in a landscape.', 708],
    'two-in-the-bush': ['Two elephants among bushes under a blue sky.', 640],
}

export const photo = (name: string): Photo => ({ src: photos[`./assets/photos/${name}.webp`], alt: PHOTOS[name][0], width: 960, height: PHOTOS[name][1] })

export interface Elephant {
    name: string
    handle: string
    bio: string
}

const elephant = (name: string, bio: string): Elephant => ({ name, handle: name.toLowerCase().replace(/[^a-z]+/g, ''), bio })

export const ELEPHANTS: Elephant[] = [
    elephant('Agnes Thunderfoot', 'Matriarch of fourteen. Knows where the water is.'),
    elephant('Bertram Tuskworthy', 'Retired bull. Opinions on mud, mostly favourable.'),
    elephant('Prudence Longmemory', 'Remembers everything. Brings it up at reunions.'),
    elephant('Dot', 'Eleven months old. Still working out the trunk.'),
    elephant('Old Mossback', 'Has walked this route since before the fence. Not taking questions about the fence.'),
    elephant('Hector Underbrush', 'Forest elephant. Smaller ears, since you ask.'),
    elephant('Pip Marula', 'Forager and fruit critic. 4,200 trees reviewed.'),
    elephant('Winifred Sandbar', 'Unblocks things at the waterhole. Professionally.'),
    elephant('Monty Slowroll', 'Arrives when he arrives. Lives in the 99th percentile.'),
    elephant('Elsie Plush', 'Small, lives on a desk. Pronounced dead most years; feels fine.'),
]

const by = (first: string) => ELEPHANTS.find((candidate) => candidate.name.startsWith(first))!

export interface Bellow {
    id: number
    author: Elephant
    text: string
    photo?: Photo
    // The bellow that carries the ten links
    links?: true
    flaps: number
    replies: number
}

const SEED: [author: string, text: string, photo?: string][] = [
    ['Agnes', 'Walked thirty kilometres to the good waterhole. It was fine. The old one was also fine. Nobody say anything.', 'bathing'],
    ['Dot', 'Stood on my own trunk again.', 'mother-and-calf-mud'],
    ['Bertram', 'The mud by the fallen baobab was better before everyone found out about it.'],
    ['Prudence', 'Nineteen years ago today Bertram said the river would never move. Just leaving this here.', 'face-close'],
    ['Winifred', 'We were late because someone asked the matriarch where each calf was, one calf at a time. Ask once. Get a list.'],
    ['Hector', 'Somebody counted the herd by walking round and looking at each of us. Agnes just knows the number. Be like Agnes.', 'two-in-the-bush'],
    ['Agnes', 'I have remembered where the water is so you need not ask the river every time. It may be slightly out of date.'],
    ['Monty', 'Queue at the salt lick is forty deep. Nobody is being slow. There is one salt lick.'],
    ['Winifred', 'Carried the logs all at once instead of one at a time. Same logs. One trip. Years, we did it the other way.'],
    ['Elsie', 'They say I am slow. It depends what you ask me to carry, and whether you asked a hundred times.'],
    ['Old', 'They have put up a new fence. I have taken down a new fence.', 'tiepolo-drawing'],
    ['Pip', 'Marula, fermented, slightly trodden. Four stars. Would forage again.', 'grazing'],
    ['Dot', 'Is it normal for ears to do this in the wind. Asking for me.', 'face-front'],
    ['Bertram', 'Dust bath, mud bath, dust bath. The young ones skip the second dust bath. It shows.', 'red-dust'],
    ['Monty', 'Reached the waterhole. Everyone had gone. The median elephant took ten minutes; I am the tail.', 'savanna-bull'],
]

// The feed repeats the fifteen bellows in order. The counts are fixed by position, not random.
export const feed = (rows: number): Bellow[] =>
    Array.from({ length: rows }, (_, index) => {
        const [author, text, picture] = SEED[index % SEED.length]

        return {
            id: index + 1,
            author: by(author),
            text,
            // A photograph the first time a bellow comes round: enough to look like a feed, without loading them a hundred times over
            photo: picture && index < SEED.length ? photo(picture) : undefined,
            links: index === 7 ? true : undefined,
            flaps: 3 + ((index * 7) % 23),
            replies: (index * 5) % 9,
        }
    })

export const STAMPEDES = ['#MudSeason', '#WhoMovedTheRiver', '#SaltLickQueue', '#TrunkControl', '#FenceWatch']

export const REPLIES: [author: string, text: string][] = [
    ['Agnes', 'I answered every time. Thirteen times.'],
    ['Bertram', 'I was asked where I was. I was standing next to her.'],
    ['Prudence', 'This also happened in the dry season of the long drought. I have the dates.'],
    ['Dot', 'It was me. I was the last calf. Sorry.'],
    ['Monty', 'I was not late. I was the tail.'],
    ['Hector', 'In the forest we just shout once.'],
    ['Pip', 'There were marulas on the way. I regret nothing.'],
    ['Elsie', 'Nobody asked where I was. I was on the desk.'],
]

export const TREMORS = [
    'Dot flapped your bellow.',
    'Bertram Tuskworthy rebellowed you, with a remark about mud.',
    'Prudence Longmemory remembered something you said in the long drought.',
    'Monty Slowroll joined your herd. Eventually.',
    'Old Mossback replied: "No."',
    'Pip Marula reviewed a tree near you.',
]

export const LINKS = [
    'waterhole.example/levels',
    'baobab.example/fallen',
    'saltlick.example/queue',
    'marula.example/reviews',
    'fence.example/watch',
    'mud.example/season',
    'river.example/moved',
    'herd.example/census',
    'trunk.example/control',
    'dust.example/bath',
]

// Each playful line is followed by a plain one
export const COPY = {
    tagline: 'Short posts. Long memories.',
    compose: 'Have a bellow',
    emptyFeed: ['Nothing here yet. The herd is elsewhere, probably eating.', 'There are no bellows to show.'],
    emptySearch: ['Foraged everywhere. Found nothing.', 'No results.'],
    loading: ['Asking the herd.', 'Loading.'],
    stillLoading: ['Still walking.', 'Still loading.'],
    timeout: (seconds: number) => ['No answer.', `Timed out after ${seconds} s.`],
    overload: ['Too many elephants, not enough waterhole.', '503: this request was turned away.'],
    // The model has no stopped server, only one that answers nothing in time. The page says what the model says.
    down: ['The herd is not answering.', '502: nothing came back in time.'],
    validation: ['That bellow is empty. Even elephants say something.', 'The text is required.'],
    bellowed: ['Bellowed.', 'Posted.'],
    remembered: ['Remembered.', 'Saved.'],
}

// The photograph rows of CREDITS.md, so the page and the file cannot disagree
export const PHOTO_CREDITS = credits
    .split('\n')
    .filter((line) => line.startsWith('| `photos/'))
    .map((line) => {
        const [, commons, author, terms] = line.split('|').slice(1, -1).map((cell) => cell.trim())
        const file = commons.replace(/`/g, '')

        return { title: file.replace(/^File:/, '').replace(/\.[A-Za-z]+$/, '').replace(/_/g, ' '), url: `https://commons.wikimedia.org/wiki/${encodeURI(file)}`, author, terms }
    })
