// Règles d'affichage de l'agenda des sorties (`/sorties`). Les helpers de dates viennent de
// `shared/utils/releaseRules.js` par auto-import.
import { MONTHS_SHORT, WEEKDAYS_SHORT } from './movieDate.js'

export const LIST_FILTERS = [
    { value: 'all', label: 'Toutes' },
    { value: 'other', label: 'Pas dans ma liste' },
    { value: 'mine', label: 'Dans ma liste' },
]

const SECTIONS = ['cinema', 'streaming']
// Horodatage de la moitié (`cinemaAt`, `streamingAt`), celui de la semaine pour un relevé plus ancien.
const stamp = (week, section) => Date.parse(week?.[`${section}At`] ?? week?.fetchedAt) || 0

// Un film repoussé peut figurer dans deux semaines relevées à des moments différents : la moitié
// relevée le plus récemment fait foi. Une journée garde l'ordre de sa source.
export const releaseDays = (weeks) => {
    const winner = new Map()
    for (const week of weeks ?? []) {
        for (const section of SECTIONS) {
            for (const film of week?.[section] ?? []) {
                if (!film?.tmdbId || !isIsoDay(film.date)) continue
                const at = stamp(week, section)
                if (!winner.has(film.tmdbId) || at > winner.get(film.tmdbId).at) winner.set(film.tmdbId, { week, section, at })
            }
        }
    }

    const byDate = new Map()
    for (const week of weeks ?? []) {
        for (const section of SECTIONS) {
            for (const film of week?.[section] ?? []) {
                const won = winner.get(film?.tmdbId)
                if (!isIsoDay(film?.date) || won?.week !== week || won.section !== section) continue
                winner.delete(film.tmdbId)
                if (!byDate.has(film.date)) byDate.set(film.date, { date: film.date, cinema: [], streaming: [] })
                byDate.get(film.date)[section].push(film)
            }
        }
    }
    return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date))
}

export const isDocumentary = (film) => (film?.genres ?? []).some(genre => /^documentaire$/i.test(String(genre).trim()))

// Sans les documentaires : un jour qui n'en avait que disparaît de la bande.
export const withoutDocumentaries = (days) => (days ?? [])
    .map(day => ({ ...day, cinema: day.cinema.filter(f => !isDocumentary(f)), streaming: day.streaming.filter(f => !isDocumentary(f)) }))
    .filter(day => day.cinema.length || day.streaming.length)

const BLANK_STATES = ['unseen', 'inTheaters']

// Ligne sans historique, la seule que l'agenda peut retirer : son retrait supprime toute la ligne. Vue,
// en prio, à rattraper ou datée à la main, elle ne se retire que depuis la Timeline.
export const isBlankRow = (movie) => BLANK_STATES.includes(movie?.state ?? 'unseen')
    && !movie?.prio && !movie?.catchup && !movie?.manual_release_date

const keysOf = (movies) => ({
    tmdb: new Set((movies ?? []).map(m => Number(m.movie_id)).filter(Number.isFinite)),
    allocine: new Set((movies ?? []).map(m => Number(m.allocine_id)).filter(id => Number.isFinite(id) && id > 0)),
})

// `locked` : les films de ma liste que l'agenda ne retire pas (`isBlankRow`).
export const ownedKeys = (movies) => ({
    ...keysOf(movies),
    locked: keysOf((movies ?? []).filter(m => !isBlankRow(m))),
})

const matches = (film, keys) => keys.tmdb.has(Number(film?.tmdbId))
    || (Boolean(film?.allocineId) && keys.allocine.has(Number(film.allocineId)))

export const isOwned = (film, owned) => matches(film, owned)

export const isLocked = (film, owned) => Boolean(owned.locked) && matches(film, owned.locked)

// `keep` : films ajoutés ou retirés depuis le dernier changement de filtre, gardés à l'écran pour que
// le focus ne tombe pas sur `<body>` quand leur carte disparaîtrait.
export const filterByList = (films, mode, owned, keep = new Set()) => {
    if (mode === 'mine') return (films ?? []).filter(f => isOwned(f, owned) || keep.has(f.tmdbId))
    if (mode === 'other') return (films ?? []).filter(f => !isOwned(f, owned) || keep.has(f.tmdbId))
    return films ?? []
}

export const ownedRank = (film, owned) => isOwned(film, owned) ? 0 : 1

// Films de ma liste en tête, ordre d'origine conservé sinon. `frozen` (tmdbId → rang) : films ajoutés ou
// retirés depuis le dernier changement de jour ou de filtre, figés au rang d'avant le clic pour ne pas
// sauter sous le curseur.
export const ownedFirst = (films, owned, frozen = new Map()) => (films ?? [])
    .map((film, i) => ({ film, i, rank: frozen.get(film.tmdbId) ?? ownedRank(film, owned) }))
    .sort((a, b) => a.rank - b.rank || a.i - b.i)
    .map(({ film }) => film)

export const emptyMessage = (dayHasFilms, mode) => {
    if (!dayHasFilms) return 'Aucune sortie ce jour-là.'
    if (mode === 'other') return 'Toutes les sorties de ce jour sont déjà dans ta liste.'
    if (mode === 'mine') return 'Aucune sortie de ce jour dans ta liste.'
    return 'Aucune sortie ce jour-là.'
}

const firstFrom = (days, from) => days.find(d => d.date >= from)?.date ?? null

// `?jour=` s'il est lisible (au besoin le jour de sortie suivant), sinon le premier jour de sortie à
// partir d'aujourd'hui, sinon le dernier connu.
export const initialDay = (days, today, wanted = null) => {
    if (!days?.length) return null
    if (isIsoDay(wanted)) {
        const fromWanted = firstFrom(days, wanted)
        if (fromWanted) return fromWanted
    }
    return firstFrom(days, today) ?? days.at(-1).date
}

export const currentWeekDay = (days, today) => {
    if (!days?.length) return null
    return firstFrom(days, releaseWeekOf(today)) ?? days.at(-1).date
}

// Semaine à relever en premier : celle de `?jour=` si elle est dans la fenêtre, sinon la courante.
export const focusWeek = (wanted, today) => {
    const week = isIsoDay(wanted) ? releaseWeekOf(wanted) : null
    return week && isWithinReleaseWindow(week, today) ? week : releaseWeekOf(today)
}

// De la plus proche de `focus` à la plus lointaine ; à distance égale, la future d'abord.
export const refreshOrder = (stale, focus) => [...new Set(stale ?? [])]
    .filter(isIsoDay)
    .sort((a, b) => Math.abs(daysBetweenIso(focus, a)) - Math.abs(daysBetweenIso(focus, b)) || b.localeCompare(a))

const LONG_DAY = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })

// « mercredi 13 janvier ».
export const longDay = (iso) => {
    const [y, m, d] = String(iso).split('-').map(Number)
    return LONG_DAY.format(new Date(y, m - 1, d, 12))
}

// Au format de `SeancesDayStrip`, avec le nom parlé de la maquette (« Sorties du mercredi 13 janvier : cinéma »).
// `marked` : le jour où mène « Revenir à cette semaine », signalé dans la bande.
export const toStripDays = (days, today = null, marked = null) => (days ?? []).map((day, index) => {
    const [y, m, d] = day.date.split('-').map(Number)
    const date = new Date(y, m - 1, d, 12)
    const kinds = [day.cinema?.length && 'cinéma', day.streaming?.length && 'streaming'].filter(Boolean)
    return {
        index,
        date: day.date,
        dow: WEEKDAYS_SHORT[date.getDay()],
        dd: String(d).padStart(2, '0'),
        month: MONTHS_SHORT[m - 1],
        today: day.date === today,
        marked: day.date === marked,
        // La date d'abord, comme à l'écran (« Mer 13 JAN ») : le nom commence par ce qu'on voit.
        spoken: `${longDay(day.date)}${day.date === today ? ', aujourd\'hui' : ''} : sorties ${kinds.join(', ')}${day.date === marked ? ' (cette semaine)' : ''}`,
    }
})

export const platformLabel = (platform) => STREAMING_PLATFORMS[platform]?.label ?? null
// `vod` en repli : seule valeur générique que le sélecteur de média connaît.
export const platformMedia = (platform) => STREAMING_PLATFORMS[platform]?.media ?? 'vod'
