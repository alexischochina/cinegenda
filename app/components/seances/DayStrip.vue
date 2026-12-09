<script setup>
// Bande de jours (Séances, agenda des sorties). Scroll horizontal natif + flèches, comme les autres
// bandes du projet (`stripScroll` / `useHorizontalStrip`), pour que le comportement mobile soit
// identique partout.
const props = defineProps({
    days: {
        type: Array,
        default: () => [],
    },
    activeIndex: {
        type: Number,
        default: 0,
    },
    label: {
        type: String,
        default: 'Choisir le jour',
    },
    // Bande longue : le jour actif peut naître hors champ (lien profond, « Revenir à cette semaine »).
    centerActive: {
        type: Boolean,
        default: false,
    },
    // Bande longue : un seul arrêt de tabulation, les flèches parcourent les jours (barre d'outils).
    roving: {
        type: Boolean,
        default: false,
    },
});

const emit = defineEmits(['select']);

const { stripEl, atStart, atEnd, nudge, updateEdges } = useHorizontalStrip(() => props.days.length, { step: 4 });

// Les trois lignes d'une cellule (« Auj. », « 12 », « AOÛ ») se lisent d'une traite au lecteur
// d'écran : « Auj.12AOÛ ». On lui donne la date en clair, le visuel restant compact.
const MONTHS_FR = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

const dayLabel = (day) => {
    if (day.spoken) return day.spoken;
    const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day.date ?? '');
    if (!parts) return day.dow;
    const spoken = `${Number(parts[3])} ${MONTHS_FR[Number(parts[2]) - 1]}`;
    return day.today ? `Aujourd'hui, ${spoken}` : spoken;
};

// Rectangles plutôt qu'`offsetLeft`, qui se mesure depuis le premier ancêtre positionné et non depuis la bande.
const centerOnActive = (behavior) => {
    const strip = stripEl.value;
    const cell = strip?.querySelector('.cell.-active');
    if (!cell) return;
    const offset = cell.getBoundingClientRect().left - strip.getBoundingClientRect().left;
    strip.scrollTo({ left: strip.scrollLeft + offset - (strip.clientWidth - cell.offsetWidth) / 2, behavior });
};

// Suivi de la date et non de l'index : des jours insérés avant le jour actif décalent son index.
const activeDate = computed(() => props.days.find(day => day.index === props.activeIndex)?.date ?? null);

onMounted(() => { if (props.centerActive) centerOnActive('instant'); });

const recenter = () => centerOnActive(isReduceMotion() ? 'instant' : 'smooth');

watch(activeDate, () => {
    if (props.centerActive) nextTick(recenter);
});

defineExpose({ recenter });

// Date qui porte l'arrêt de tabulation en mode `roving` : le jour choisi, puis celui où les flèches ont
// mené le focus. Une date et non un index, pour que des jours arrivés en fond ne le déplacent pas.
const focusDate = ref(activeDate.value);
watch(activeDate, (date) => { focusDate.value = date; });

// Aucun jour choisi (date hors bande) : le premier garde l'arrêt, la bande reste atteignable.
const tabStop = computed(() => (props.days.some(d => d.date === focusDate.value) ? focusDate.value : props.days[0]?.date));
const tabindexOf = (day) => (!props.roving ? undefined : day.date === tabStop.value ? 0 : -1);

const KEY_STEPS = { ArrowLeft: -1, ArrowRight: 1 };

const onKeydown = (event) => {
    if (!props.roving || !props.days.length) return;
    const last = props.days.length - 1;
    const at = Math.max(0, props.days.findIndex(d => d.date === tabStop.value));
    let next = null;
    if (event.key in KEY_STEPS) next = Math.min(last, Math.max(0, at + KEY_STEPS[event.key]));
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = last;
    if (next === null) return;
    event.preventDefault();
    focusDate.value = props.days[next].date;
    nextTick(() => {
        const cell = stripEl.value?.querySelectorAll('.cell')[next];
        cell?.focus({ preventScroll: true });
        cell?.scrollIntoView({ behavior: isReduceMotion() ? 'instant' : 'smooth', inline: 'nearest', block: 'nearest' });
    });
};
</script>

<template>
    <div class="seances-daystrip">
        <div ref="stripEl" class="strip" :role="roving ? 'toolbar' : 'group'" :aria-label="label"
             @scroll.passive="updateEdges" @keydown="onKeydown">
            <button v-for="day in days" :key="day.date" class="cell" type="button"
                    :class="{ '-active': day.index === activeIndex, '-marked': day.marked }"
                    :aria-pressed="day.index === activeIndex" :aria-label="dayLabel(day)"
                    :tabindex="tabindexOf(day)"
                    @click="focusDate = day.date; emit('select', day.index)">
                <span class="dow" aria-hidden="true">{{ day.dow }}</span>
                <span class="dd" aria-hidden="true">{{ day.dd }}</span>
                <span class="mon" aria-hidden="true">{{ day.month }}</span>
            </button>
        </div>

        <div class="nav">
            <button type="button" class="arrow -prev" aria-label="Jours précédents"
                    :aria-disabled="atStart" @click="nudge(-1)"><Svg name="chevron" aria-hidden="true" /></button>
            <button type="button" class="arrow -next" aria-label="Jours suivants"
                    :aria-disabled="atEnd" @click="nudge(1)"><Svg name="chevron" aria-hidden="true" /></button>
        </div>
    </div>
</template>

<style lang="scss" scoped>
.seances-daystrip {
    display: flex;
    align-items: center;
    gap: 1rem;
    min-width: 0;

    > .strip {
        flex: 1;
        min-width: 0;
        padding-bottom: .4rem;
        @include stripScroll(2.4rem, .8rem);

        > .cell {
            @include focusRing;
            width: 6rem;
            padding: 1rem 0;
            background: $color-surface-1;
            border: 1px solid $color-border-2;
            border-radius: 1.2rem;
            text-align: center;
            cursor: pointer;
            transition: border-color .18s ease;

            > .dow {
                display: block;
                color: $color-text-quiet;
                font: $semi-bold 1.05rem/1 $font-body;
                letter-spacing: .06rem;
                text-transform: uppercase;
            }

            > .dd {
                display: block;
                margin-top: .2rem;
                color: $color-text-body;
                font: $bold 1.7rem/1 $font-mono;
            }

            > .mon {
                display: block;
                color: $color-text-quiet;
                font: $normal .95rem/1 $font-body;
            }

            // Repère discret (point + bordure) du jour de référence, quand un autre jour est choisi.
            &.-marked:not(.-active) {
                position: relative;
                border-color: rgba($color-primary, .6);

                &::after {
                    content: '';
                    position: absolute;
                    top: .5rem;
                    right: .5rem;
                    width: .6rem;
                    height: .6rem;
                    border-radius: 50%;
                    background: $color-primary;
                }
            }

            &.-active {
                background: linear-gradient(145deg, $color-primary, $color-primary-warm);
                border-color: transparent;

                > .dow { color: rgba($color-white, .85); }
                > .dd { color: $color-white; }
                > .mon { color: rgba($color-white, .7); }
            }

            @media (hover: hover) {
                &:not(.-active, .-marked):hover { border-color: $color-border-5; }
                &.-marked:not(.-active):hover { border-color: $color-primary; }
            }
        }
    }

    > .nav {
        display: flex;
        flex: none;
        @include stripArrows();

        > .arrow { @include focusRing; }
    }
}

// Les flèches ne servent à rien sans souris : le doigt fait défiler la bande directement.
@media (max-width: 999px) {
    .seances-daystrip > .nav { display: none; }
}
</style>
