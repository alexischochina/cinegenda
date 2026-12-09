<script setup>
// Bouton d'une carte de l'agenda : « Ajouter », puis « Dans ta liste » qui retire au clic. Un seul
// `<button>` dont le contenu change : le focus reste dessus d'un état à l'autre, sans relais.
const props = defineProps({
    title: {
        type: String,
        required: true,
    },
    platform: {
        type: String,
        default: null,
    },
    owned: {
        type: Boolean,
        default: false,
    },
    pending: {
        type: Boolean,
        default: false,
    },
});

const emit = defineEmits(['toggle']);

const label = computed(() => (props.owned
    ? `Dans ta liste : retirer ${props.title} de ma liste`
    : `Ajouter ${props.title} à ma liste${props.platform ? ` (${props.platform})` : ''}`));

const onClick = () => {
    if (!props.pending) emit('toggle');
};
</script>

<template>
    <button type="button" class="release-toggle" :class="{ '-owned': owned }" :aria-label="label"
            :aria-disabled="pending" @click="onClick">
        <span v-if="pending" class="spin" aria-hidden="true" />
        <template v-else-if="owned">
            <Svg name="check" class="ico -state" aria-hidden="true" />
            <Svg name="close" class="ico -remove" aria-hidden="true" />
        </template>
        <Svg v-else name="add" class="ico" aria-hidden="true" />
        <span class="txt" aria-hidden="true">
            <span class="label -add">Ajouter</span>
            <span class="label -owned">Dans ta liste</span>
            <span class="label -remove">Retirer</span>
        </span>
    </button>
</template>

<style lang="scss" scoped>
.release-toggle {
    @include focusRing;
    display: inline-flex;
    align-items: center;
    gap: .6rem;
    min-height: 3.6rem;
    padding: 0 1.2rem;
    border: 1px solid $color-primary;
    border-radius: 9px;
    color: $color-primary-light;
    font: $semi-bold 1.25rem/1 $font-body;
    transition: background-color .18s ease, border-color .18s ease;

    > .ico,
    > .spin {
        flex: none;
        width: 1.3rem;
        height: 1.3rem;
    }

    > .spin {
        border: 2px solid currentColor;
        border-top-color: transparent;
        border-radius: 50%;

        @media (prefers-reduced-motion: no-preference) {
            animation: release-toggle-spin .7s linear infinite;
        }
    }

    > .ico.-remove { display: none; }

    // Les trois intitulés dans une même cellule : le bouton garde la largeur du plus long dans tous ses
    // états, et le titre voisin ne se recoupe pas au clic.
    > .txt {
        display: grid;
        justify-items: center;

        > .label {
            grid-area: 1 / 1;
            visibility: hidden;

            &.-add { visibility: visible; }
        }
    }

    &[aria-disabled="true"] { cursor: progress; }

    &.-owned {
        background: rgba($color-primary, .14);
        border-color: transparent;

        > .txt > .label.-add { visibility: hidden; }
        > .txt > .label.-owned { visibility: visible; }

        // Survol ou focus clavier : l'intitulé annonce l'action du clic plutôt que l'état.
        &:not([aria-disabled="true"]):focus-visible {
            border-color: $color-primary;

            > .ico.-state { display: none; }
            > .ico.-remove { display: block; }
            > .txt > .label.-owned { visibility: hidden; }
            > .txt > .label.-remove { visibility: visible; }
        }
    }

    @media (hover: hover) {
        &:not([aria-disabled="true"]):hover { background: rgba($color-primary, .14); }

        &.-owned:not([aria-disabled="true"]):hover {
            border-color: $color-primary;

            > .ico.-state { display: none; }
            > .ico.-remove { display: block; }
            > .txt > .label.-owned { visibility: hidden; }
            > .txt > .label.-remove { visibility: visible; }
        }
    }

    // Icône seule, nom porté par `aria-label`.
    @media #{$mobile} {
        justify-content: center;
        width: 3.6rem;
        height: 3.6rem;
        padding: 0;
        border-radius: 50%;

        > .ico,
        > .spin {
            width: 1.5rem;
            height: 1.5rem;
        }

        > .txt { display: none; }

        &:not(.-owned) {
            background: linear-gradient(145deg, $color-primary, $color-primary-warm);
            border-color: transparent;
            color: $color-bg;
            box-shadow: 0 .4rem 1.2rem rgba($color-primary, .3);
        }

        @media (hover: hover) {
            &:not(.-owned):not([aria-disabled="true"]):hover {
                background: linear-gradient(145deg, $color-primary-light, $color-primary-warm);
            }
        }
    }
}

@keyframes release-toggle-spin {
    to { transform: rotate(360deg); }
}
</style>
