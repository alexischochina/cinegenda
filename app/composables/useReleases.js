// Agenda des sorties (`/sorties`) : lit toute la fenêtre en une requête, puis relève les semaines
// périmées — celle du jour demandé d'abord, les autres en fond. L'état vit en `useState` : revenir
// sur l'onglet ne relit rien.

const REFRESH_CONCURRENCY = 2
// Issue d'un relevé : `PARTIAL`, une source en panne et l'autre moitié gardée ; `BUSY`, premier relevé
// de la semaine en cours ailleurs.
const STATUS = Object.freeze({ OK: 'ok', PARTIAL: 'partial', BUSY: 'busy', FAILED: 'failed' })
// Un premier relevé dure de quelques secondes à une minute : quatre nouvelles demandes, 15 s d'écart.
const BUSY_RETRIES = 4
const BUSY_DELAY = 15000

// File de la visite, côté client seulement : au niveau module, Nitro la partagerait entre visiteurs.
const queue = []
let workers = 0

export function useReleases() {
    const weeks = useState('releasesWeeks', () => [])
    const loaded = useState('releasesLoaded', () => false)
    const loading = useState('releasesLoading', () => false)
    const error = useState('releasesError', () => false)
    const unavailable = useState('releasesUnavailable', () => false)
    const refreshing = useState('releasesRefreshing', () => [])
    // Semaine demandée en cours de relevé ailleurs (`awaiting`), ou toujours pas relevée après les
    // nouvelles demandes (`slow`, qui accompagne alors `error`).
    const awaiting = useState('releasesAwaiting', () => false)
    const slow = useState('releasesSlow', () => false)

    const days = computed(() => releaseDays(weeks.value))

    // Rend un `STATUS`.
    const refreshWeek = async (week) => {
        refreshing.value = [...refreshing.value, week]
        try {
            const res = await $fetch('/api/releases/refresh', { query: { week } })
            if (res?.busy) return STATUS.BUSY
            weeks.value = [
                ...weeks.value.filter(w => w.week !== week),
                { week, fetchedAt: res.fetchedAt, cinemaAt: res.cinemaAt, streamingAt: res.streamingAt, cinema: res.cinema ?? [], streaming: res.streaming ?? [] },
            ]
            return res.failed ? STATUS.FAILED : res.partial ? STATUS.PARTIAL : STATUS.OK
        } catch (e) {
            console.error('Agenda : semaine non relevée', week, e)
            return STATUS.FAILED
        } finally {
            refreshing.value = refreshing.value.filter(w => w !== week)
        }
    }

    // Semaine demandée en cours de relevé ailleurs : elle est redemandée, `awaiting` le dit à la page.
    // `load` le remet à faux après avoir posé `error`, que la page lit pour annoncer l'issue.
    const refreshFocus = async (week) => {
        for (let attempt = 0; ; attempt++) {
            const status = await refreshWeek(week)
            if (status !== STATUS.BUSY) return status
            if (attempt >= BUSY_RETRIES) {
                slow.value = true
                return status
            }
            awaiting.value = true
            await new Promise(resolve => setTimeout(resolve, BUSY_DELAY))
        }
    }

    const work = async () => {
        workers++
        try {
            while (queue.length) {
                // Une panne, même d'une seule source, ne se rejoue pas sur cinquante semaines : le
                // préchauffage prendra le relais.
                const status = await refreshWeek(queue.shift())
                if (status === STATUS.PARTIAL || status === STATUS.FAILED) queue.length = 0
            }
        } finally {
            workers--
        }
    }

    // Rappelée après une erreur, elle recommence.
    const load = async (wantedDay = null) => {
        if (import.meta.server || loading.value || (loaded.value && !error.value)) return
        loading.value = true
        error.value = false
        slow.value = false
        try {
            const res = await $fetch('/api/releases')
            unavailable.value = Boolean(res?.unavailable)
            weeks.value = res?.weeks ?? []
            loaded.value = true

            const focus = focusWeek(wantedDay, isoDay(0))
            const stale = refreshOrder(res?.stale, focus)
            // Semaine demandée absente du cache : rien à montrer tant qu'elle n'est pas relevée.
            if (stale[0] === focus && !weeks.value.some(w => w.week === focus)) {
                error.value = await refreshFocus(stale.shift()) !== STATUS.OK && !weeks.value.some(w => w.week === focus)
                awaiting.value = false
            }
            if (!error.value) queue.push(...stale.filter(week => !queue.includes(week)))
        } catch (e) {
            error.value = true
            awaiting.value = false
            console.error('Agenda des sorties illisible', e)
        } finally {
            loading.value = false
        }
        while (workers < REFRESH_CONCURRENCY && queue.length) work()
    }

    return { days, loaded, loading, error, unavailable, refreshing, awaiting, slow, load }
}
