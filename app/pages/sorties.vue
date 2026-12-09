<script setup>
// Agenda des sorties : les nouveaux films, en salle et en streaming direct, jour par jour (France).
definePageMeta({ middleware: ['auth'] })

useHead({ title: 'Les sorties' })

const route = useRoute()
const router = useRouter()
const { movies, addFromRelease, removeFromRelease } = useMovieCalendar()
const { days: allDays, loaded, loading, error, unavailable, refreshing, awaiting, slow, load } = useReleases()

const today = isoDay(0)
const filter = ref('all')
const showDocumentaries = ref(false)
const pickedDay = ref(null)
const pending = ref(new Set())
// Films ajoutés sous « Pas dans ma liste » ou retirés sous « Dans ma liste » : ils restent affichés
// jusqu'au prochain changement de filtre, pour ne pas disparaître sous le focus.
const kept = ref(new Set())
const frozen = ref(new Map())
const liveMessage = ref('')
const actionError = ref('')
const retrying = ref(false)
const headingEl = ref(null)
const stripEl = ref(null)

const wanted = computed(() => String(route.query.jour ?? '') || null)

const days = computed(() => showDocumentaries.value ? allDays.value : withoutDocumentaries(allDays.value))

// Tant que rien n'a été choisi, le jour suit `?jour=` puis aujourd'hui, y compris pendant que les
// semaines arrivent.
const selectedDate = computed(() => days.value.some(d => d.date === pickedDay.value)
    ? pickedDay.value
    : initialDay(days.value, today, wanted.value))
const selectedDay = computed(() => days.value.find(d => d.date === selectedDate.value) ?? null)

const stripDays = computed(() => toStripDays(days.value, today, currentWeekDay(days.value, today)))
const activeIndex = computed(() => stripDays.value.findIndex(d => d.date === selectedDate.value))

const owned = computed(() => ownedKeys(movies.value))

const sections = computed(() => {
    const day = selectedDay.value
    if (!day) return []
    return [
        { key: 'cinema', title: 'Au cinéma', films: day.cinema },
        { key: 'streaming', title: 'En streaming', films: day.streaming },
    ].map(section => ({
        ...section,
        films: ownedFirst(filterByList(section.films, filter.value, owned.value, kept.value), owned.value, frozen.value),
    })).filter(section => section.films.length)
})

const dayHasFilms = computed(() => Boolean(selectedDay.value?.cinema.length || selectedDay.value?.streaming.length))

const updating = computed(() => Boolean(selectedDate.value) && refreshing.value.includes(releaseWeekOf(selectedDate.value)))

// Vidée puis réécrite : un même message répété doit être relu.
const announce = (message) => {
    liveMessage.value = ''
    requestAnimationFrame(() => { liveMessage.value = message })
}

const announceSelection = () => {
    if (!selectedDate.value) return
    const count = sections.value.reduce((sum, section) => sum + section.films.length, 0)
    announce(count
        ? `${count} sortie${count > 1 ? 's' : ''} le ${longDay(selectedDate.value)}`
        : `${longDay(selectedDate.value)} : ${emptyMessage(dayHasFilms.value, filter.value)}`)
}

// `replace` : changer de jour ne doit pas empiler l'historique.
const pick = (date) => {
    if (!date) return
    actionError.value = ''
    pickedDay.value = date
    frozen.value = new Map()
    router.replace({ query: { ...route.query, jour: date } })
    announceSelection()
}

const selectDay = (index) => pick(stripDays.value[index]?.date)
// Recentrage explicite : le jour peut être déjà choisi, la bande défilée ailleurs.
const backToThisWeek = () => {
    pick(currentWeekDay(days.value, today))
    nextTick(() => stripEl.value?.recenter())
}

// Le bouton reste affiché pendant l'essai : retiré sous le focus, il le ferait tomber sur `<body>`.
// Réussi, le focus passe au titre de la page, au-dessus de ce qui vient d'apparaître.
const retry = async () => {
    if (retrying.value) return
    retrying.value = true
    try {
        await load(wanted.value)
    } finally {
        retrying.value = false
    }
    if (error.value) {
        announce('L\'agenda des sorties n\'a toujours pas pu être chargé.')
    } else {
        announce('Agenda des sorties chargé')
        nextTick(() => headingEl.value?.focus())
    }
}

watch(filter, () => {
    actionError.value = ''
    kept.value = new Set()
    frozen.value = new Map()
    announceSelection()
})
watch(showDocumentaries, announceSelection)

const ADD_MESSAGES = {
    added: (title) => `« ${title} » ajouté à ta liste`,
    exists: (title) => `« ${title} » est déjà dans ta liste`,
    failed: (title) => `« ${title} » n'a pas pu être ajouté à ta liste. Réessaie dans un instant.`,
}

const REMOVE_MESSAGES = {
    removed: (title) => `« ${title} » retiré de ta liste`,
    locked: (title) => `« ${title} » a un historique dans ta liste (vu, prio, à rattraper ou date choisie) : retire-le depuis la Timeline.`,
    failed: (title) => `« ${title} » n'a pas pu être retiré de ta liste. Réessaie dans un instant.`,
}

const keep = (film) => { kept.value = new Set(kept.value).add(film.tmdbId) }
// Premier clic seulement : un film ajouté puis retiré garde sa place d'origine.
const freeze = (film) => {
    if (frozen.value.has(film.tmdbId)) return
    frozen.value = new Map(frozen.value).set(film.tmdbId, ownedRank(film, owned.value))
}

const withPending = async (film, write) => {
    pending.value = new Set(pending.value).add(film.tmdbId)
    try {
        return await write()
    } finally {
        const next = new Set(pending.value)
        next.delete(film.tmdbId)
        pending.value = next
    }
}

// Figé avant l'écriture : la liste change avant que la promesse rende la main.
const toggleOwned = async (film, write) => {
    freeze(film)
    const { status } = await withPending(film, write)
    return status
}

// L'échec s'affiche aussi à l'écran : le bouton revenu à son état précédent ne dit rien à lui seul.
const report = (messages, status, film) => {
    if (!messages[status]) return
    const message = messages[status](film.title)
    actionError.value = status === 'failed' || status === 'locked' ? message : ''
    announce(message)
}

const add = async (film, media) => {
    if (filter.value === 'other') keep(film)
    report(ADD_MESSAGES, await toggleOwned(film, () => addFromRelease({ movieId: film.tmdbId, allocineId: film.allocineId, media, date: film.date })), film)
}

const remove = async (film) => {
    if (filter.value === 'mine') keep(film)
    report(REMOVE_MESSAGES, await toggleOwned(film, () => removeFromRelease({ tmdbId: film.tmdbId, allocineId: film.allocineId })), film)
}

const mediaOf = (section, film) => section.key === 'cinema' ? 'cinema' : platformMedia(film.platform)

// L'issue de l'attente s'annonce aussi : sinon la zone live garderait « en cours de relevé ».
watch(awaiting, (now, before) => {
    if (now) announce('La semaine demandée est en cours de relevé.')
    else if (before) {
        announce(!error.value ? 'Semaine demandée chargée'
            : slow.value ? 'Le relevé de la semaine demandée prend plus de temps que prévu.'
                : 'La semaine demandée n\'a pas pu être chargée.')
    }
})

// Le squelette est en `aria-hidden` : le chargement s'annonce, puis sa fin remplace l'annonce.
const LOADING_MESSAGE = 'Chargement de l\'agenda des sorties…'
watch(() => allDays.value.length > 0 || unavailable.value || Boolean(error.value) || (loaded.value && !loading.value), (ready) => {
    if (ready && liveMessage.value === LOADING_MESSAGE) announce(allDays.value.length ? 'Agenda des sorties chargé' : '')
})

onMounted(() => {
    if (!loaded.value) liveMessage.value = LOADING_MESSAGE
    load(wanted.value)
})
</script>

<template>
    <div class="releases-page scr">
        <div class="head">
            <h1 ref="headingEl" class="title" tabindex="-1">Les sorties</h1>
            <p v-if="updating" class="sub">Mise à jour…</p>
            <button v-if="allDays.length" class="back" type="button" @click="backToThisWeek">Revenir à cette semaine</button>
        </div>

        <p v-if="awaiting && allDays.length" class="notice">La semaine demandée est en cours de relevé…</p>

        <p v-if="(error || retrying) && allDays.length" class="notice">
            {{ slow ? 'Le relevé de la semaine demandée prend plus de temps que prévu.' : 'La semaine demandée n\'a pas pu être chargée.' }}
            <button class="retry" type="button" :aria-disabled="retrying" @click="retry">
                {{ retrying ? 'Nouvel essai…' : 'Réessayer' }}
            </button>
        </p>

        <div v-if="(error || retrying) && !allDays.length" class="state">
            <p class="msg">{{ slow ? 'Le relevé de l\'agenda prend plus de temps que prévu.' : 'L\'agenda des sorties n\'a pas pu être chargé.' }}</p>
            <button class="action" type="button" :aria-disabled="retrying" @click="retry">
                {{ retrying ? 'Nouvel essai…' : 'Réessayer' }}
            </button>
        </div>

        <!-- Rendu serveur compris : rien n'est lu avant le montage, et « pas encore disponible »
             clignoterait avant le chargement. -->
        <div v-else-if="!allDays.length && (loading || !loaded)" class="skeleton" aria-hidden="true">
            <span v-for="n in 3" :key="n" class="ghost" />
        </div>

        <div v-else-if="unavailable || !allDays.length" class="state">
            <p class="msg">L'agenda des sorties n'est pas encore disponible.</p>
            <p class="hint">Il se remplit au fil des relevés Allociné et TMDB : reviens un peu plus tard.</p>
        </div>

        <template v-else>
            <SeancesDayStrip ref="stripEl" class="days" :days="stripDays" :active-index="activeIndex"
                             label="Choisir le jour de sortie" center-active roving @select="selectDay" />

            <div class="controls">
                <ReleasesReleaseFilters v-model="filter" />
                <button class="docs" :class="{ '-on': showDocumentaries }" type="button" role="switch"
                        :aria-checked="showDocumentaries" @click="showDocumentaries = !showDocumentaries">
                    <span class="box" aria-hidden="true">
                        <Svg v-if="showDocumentaries" name="check" class="ico" />
                    </span>
                    Documentaires
                </button>
            </div>

            <p v-if="actionError" class="notice -action">{{ actionError }}</p>

            <div class="results" :aria-busy="updating">
                <section v-for="section in sections" :key="section.key" class="section"
                         :aria-labelledby="`releases-${section.key}`">
                    <h2 :id="`releases-${section.key}`" class="heading">{{ section.title }}</h2>
                    <ul class="cards" role="list">
                        <ReleasesReleaseCard v-for="film in section.films" :key="film.key" :film="film"
                                             :owned="isOwned(film, owned)" :locked="isLocked(film, owned)"
                                             :pending="pending.has(film.tmdbId)"
                                             @add="add(film, mediaOf(section, film))" @remove="remove(film)" />
                    </ul>
                </section>

                <p v-if="!sections.length" class="empty">{{ emptyMessage(dayHasFilms, filter) }}</p>
            </div>
        </template>

        <p class="sr" role="status">{{ liveMessage }}</p>
    </div>
</template>

<style lang="scss" scoped>
// Chrome de page repris de `/seances` et `/evenements` : même gouttière, même en-tête, mêmes états.
.releases-page {
    flex: 1;
    min-width: 0;
    min-height: 0;
    overflow-y: auto;
    overflow-x: hidden;
    padding: 1.6rem 2.4rem 11rem;

    > .head {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 1.2rem;
        margin-bottom: 1.6rem;

        > .title {
            @include focusRing;
            color: $color-text;
            font: 800 2.6rem/1 $font-title;
            letter-spacing: -.06rem;
        }

        > .sub {
            color: $color-text-quiet;
            font: $normal 1.3rem/1 $font-body;
        }

        > .back {
            @include focusRing;
            display: inline-flex;
            align-items: center;
            min-height: 3.6rem;
            margin-left: auto;
            padding: 0 1.4rem;
            border: 1px solid $color-border-4;
            border-radius: 10px;
            color: $color-text-dim;
            font: $normal 1.3rem/1.2 $font-body;
            transition: border-color .18s ease, color .18s ease;

            @media (hover: hover) {
                &:hover { border-color: $color-primary; color: $color-text; }
            }
        }
    }

    > .days { margin-bottom: 1.6rem; }

    > .notice {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: .4rem 1.2rem;
        margin-bottom: 1.6rem;
        padding: 1rem 1.4rem;
        background: $color-surface-1;
        border: 1px solid $color-border-4;
        border-left: 3px solid $color-primary;
        border-radius: 1rem;
        color: $color-text-body;
        font: $normal 1.3rem/1.45 $font-body;

        > .retry {
            @include focusRing;
            color: $color-primary-light;
            font-weight: $semi-bold;
            text-decoration: underline;
            text-underline-offset: .2em;

            &[aria-disabled="true"] { cursor: progress; }
        }

        &.-action { margin-top: -1.2rem; }
    }

    > .controls {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 1.2rem;
        margin-bottom: 2.4rem;

        > .docs { @include checkPill; }
    }

    > .results {
        display: flex;
        flex-direction: column;
        gap: 2.4rem;

        > .section {
            display: flex;
            flex-direction: column;
            gap: 1.2rem;

            > .heading {
                color: $color-text;
                font: 800 1.8rem/1 $font-title;
            }

            > .cards {
                display: grid;
                grid-template-columns: repeat(auto-fill, minmax(min(44rem, 100%), 1fr));
                gap: 1.4rem;
            }
        }

        > .empty {
            padding: 3.2rem;
            border: 1px dashed $color-border-4;
            border-radius: 14px;
            color: $color-text-muted;
            font: $normal 1.4rem/1.5 $font-body;
            text-align: center;
        }
    }

    > .skeleton {
        display: flex;
        flex-direction: column;
        gap: 1.4rem;

        > .ghost {
            height: 9.8rem;
            background: $color-surface-1;
            border: 1px solid $color-border-2;
            border-radius: 1.6rem;

            @media (prefers-reduced-motion: no-preference) {
                animation: releasesghost 1.4s ease-in-out infinite;
            }
        }
    }

    > .state {
        padding: 6rem 0;
        text-align: center;

        > .msg {
            color: $color-text-muted;
            font: $normal 1.4rem/1.5 $font-body;
        }

        > .hint {
            margin-top: .8rem;
            color: $color-text-quiet;
            font: $normal 1.25rem/1.5 $font-body;
        }

        > .action {
            @include focusRing;
            margin-top: 1.6rem;
            padding: .8rem 1.6rem;
            background: $color-surface-1;
            border: 1px solid $color-primary;
            border-radius: 1rem;
            color: $color-primary-light;
            font: $semi-bold 1.25rem/1 $font-body;
            transition: color .18s ease;

            &[aria-disabled="true"] { cursor: progress; }

            @media (hover: hover) {
                &:hover { color: $color-primary-lighter; }
            }
        }
    }

    > .sr { @include srOnly; }

    @media #{$shell-compact} {
        padding: 1.4rem 1.4rem 11rem;
    }
}

@keyframes releasesghost {
    0%, 100% { opacity: 1; }
    50% { opacity: .55; }
}
</style>
