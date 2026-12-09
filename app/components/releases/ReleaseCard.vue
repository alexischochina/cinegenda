<script setup>
// Carte d'un film de l'agenda des sorties. Ajout et retrait sont émis : la page écrit, annonce, puis
// repasse `owned`.
const props = defineProps({
    film: {
        type: Object,
        required: true,
    },
    owned: {
        type: Boolean,
        default: false,
    },
    // Dans ma liste avec un historique : pastille inerte, pas de retrait.
    locked: {
        type: Boolean,
        default: false,
    },
    pending: {
        type: Boolean,
        default: false,
    },
    headingLevel: {
        type: Number,
        default: 3,
    },
});

const emit = defineEmits(['add', 'remove']);

const url = computed(() => letterboxdFilmUrl(props.film.tmdbId));
const platform = computed(() => platformLabel(props.film.platform));
const poster = computed(() => posterUrl(props.film.posterPath, 'w342'));

const titleEl = ref(null);
const toggleEl = ref(null);
// Bouton remplacé par la pastille sous le focus (ligne verrouillée découverte après coup) : le focus
// passe au titre plutôt que de tomber sur `<body>`. Avant le rendu, le bouton est encore là.
watch(() => props.owned && props.locked, (locked) => {
    if (locked && toggleEl.value?.$el === document.activeElement) nextTick(() => titleEl.value?.focus());
});
const tags = computed(() => [
    ...(platform.value ? [{ label: `Sur ${platform.value}`, platform: true }] : []),
    ...(props.film.genres ?? []).map(label => ({ label, platform: false })),
]);
</script>

<template>
    <li class="release-card">
        <!-- Doublon du lien titre : hors tabulation et hors lecture. -->
        <a :href="url" target="_blank" rel="noopener noreferrer" class="poster" tabindex="-1" aria-hidden="true">
            <NuxtImg v-if="poster" :src="poster" alt=""
                     class="img" loading="lazy" />
        </a>

        <div class="info">
            <div class="head">
                <component :is="`h${headingLevel}`" class="title">
                    <a ref="titleEl" :href="url" target="_blank" rel="noopener noreferrer" class="link">{{ film.title }}<span
                        class="sr">, fiche Letterboxd (nouvel onglet)</span></a>
                </component>

                <p v-if="owned && locked" class="kept">
                    <Svg name="check" class="ico" aria-hidden="true" /><span class="txt">Dans ta liste</span>
                </p>
                <ReleasesReleaseToggle v-else ref="toggleEl" class="toggle" :title="film.title" :platform="platform" :owned="owned"
                                       :pending="pending" @toggle="emit(owned ? 'remove' : 'add', film)" />
            </div>

            <ul v-if="tags.length > 1" class="tags" role="list">
                <li v-for="tag in tags" :key="tag.label" class="tag" :class="{ '-platform': tag.platform }">{{ tag.label }}</li>
            </ul>
            <p v-else-if="tags.length" class="tags">
                <span class="tag" :class="{ '-platform': tags[0].platform }">{{ tags[0].label }}</span>
            </p>

            <ReleasesReleasePeople :directors="film.directors" :cast="film.cast" :links="film.lbPeople" />
        </div>
    </li>
</template>

<style lang="scss" scoped>
.release-card {
    display: flex;
    gap: 1.6rem;
    min-width: 0;
    padding: 1.4rem;
    background: $color-surface-1;
    border: 1px solid $color-border-2;
    border-radius: 14px;

    > .poster {
        flex: none;
        width: 10.4rem;
        aspect-ratio: 2 / 3;
        overflow: hidden;
        background: $color-hover;
        border: 1px solid $color-border-4;
        border-radius: 8px;

        > .img {
            display: block;
            width: 100%;
            height: 100%;
            object-fit: cover;
        }
    }

    > .info {
        flex: 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
        gap: .9rem;

        > .head {
            display: flex;
            align-items: flex-start;
            justify-content: space-between;
            gap: 1rem;

            > .title {
                min-width: 0;
                color: $color-text;
                font: 800 1.9rem/1.15 $font-title;
                letter-spacing: -.03rem;
                overflow-wrap: anywhere;

                > .link {
                    @include focusRing;
                    transition: color .2s linear;
                }
            }

            > .toggle { flex: none; }

            > .kept {
                flex: none;
                display: inline-flex;
                align-items: center;
                gap: .6rem;
                min-height: 3.6rem;
                padding: 0 1.2rem;
                border-radius: 9px;
                background: rgba($color-primary, .14);
                color: $color-primary-light;
                font: $semi-bold 1.25rem/1 $font-body;

                > .ico {
                    flex: none;
                    width: 1.3rem;
                    height: 1.3rem;
                }
            }
        }

        > .tags {
            display: flex;
            flex-wrap: wrap;
            gap: .6rem;

            > .tag {
                padding: .4rem .8rem;
                background: $color-hover;
                border: 1px solid $color-border-4;
                border-radius: 6px;
                color: $color-text-dim;
                font: $normal 1.15rem/1.2 $font-body;

                &.-platform {
                    background: $color-hover-strong;
                    border-color: transparent;
                    color: $color-text;
                    font-weight: $semi-bold;
                }
            }
        }
    }

    // L'affiche mène au même lien que le titre : survoler l'une allume l'autre.
    @media (hover: hover) {
        &:has(> .poster:hover, .title > .link:hover) .title > .link { color: $color-primary-light; }
    }

    .link > .sr { @include srOnly; }

    @media #{$mobile} {
        gap: 1.2rem;
        padding: 1.2rem;

        > .poster { width: 8.4rem; }

        > .info {
            gap: .8rem;

            > .head {
                > .title { font-size: 1.7rem; }

                > .kept {
                    justify-content: center;
                    width: 3.6rem;
                    height: 3.6rem;
                    padding: 0;
                    border-radius: 50%;

                    > .ico {
                        width: 1.5rem;
                        height: 1.5rem;
                    }

                    > .txt { @include srOnly; }
                }
            }
        }
    }
}
</style>
