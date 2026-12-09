<script setup>
// Réalisateurs et acteurs d'une carte de l'agenda, liés à leur fiche Letterboxd quand le relevé l'a
// trouvée (`lbPeople`, nom → URL).
const props = defineProps({
    directors: {
        type: Array,
        default: () => [],
    },
    cast: {
        type: Array,
        default: () => [],
    },
    links: {
        type: Object,
        default: null,
    },
});

// URL revalidée au rendu : elle sort du cache pour entrer dans un `href`.
const withLinks = (names, links) => (names ?? []).map((name, i) => ({
    name,
    sep: i ? ', ' : '',
    url: isLetterboxdPersonUrl(links?.[name]) ? links[name] : null,
}));

const rows = computed(() => [
    { key: 'directors', label: 'De', people: withLinks(props.directors, props.links?.directors) },
    { key: 'cast', label: 'Avec', people: withLinks(props.cast, props.links?.cast) },
].filter(row => row.people.length));
</script>

<template>
    <dl v-if="rows.length" class="release-people">
        <div v-for="row in rows" :key="row.key" class="row" :class="`-${row.key}`">
            <dt class="label">{{ row.label }}</dt>
            <dd class="names">
                <template v-for="(person, i) in row.people" :key="`${i}-${person.name}`">{{ person.sep }}<a v-if="person.url"
                    :href="person.url" target="_blank" rel="noopener noreferrer" class="person">{{ person.name }}<span
                    class="sr"> (Letterboxd, nouvel onglet)</span></a><template v-else>{{ person.name }}</template></template>
            </dd>
        </div>
    </dl>
</template>

<style lang="scss" scoped>
.release-people {
    display: flex;
    flex-direction: column;
    gap: .9rem;
    color: $color-text-body;
    font: $normal 1.3rem/1.45 $font-body;

    > .row {
        &.-cast { color: $color-text-dim; }

        > .label {
            display: inline;
            margin-right: .4rem;
            color: $color-text-quiet;
        }

        > .names {
            display: inline;
            margin: 0;

            > .person {
                @include focusRing;
                transition: color .2s linear;

                @media (hover: hover) {
                    &:hover { color: $color-primary-light; }
                }

                > .sr { @include srOnly; }
            }
        }
    }

    @media #{$mobile} {
        gap: .8rem;
        font-size: 1.25rem;
    }
}
</style>
