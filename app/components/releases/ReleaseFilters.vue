<script setup>
// Filtre de l'agenda selon ma liste, sur le contrôle segmenté des vues Séances et Événements.
defineProps({
    modelValue: {
        type: String,
        default: 'all',
    },
});

const emit = defineEmits(['update:modelValue']);

const options = LIST_FILTERS;
</script>

<template>
    <div class="release-filters" role="group" aria-label="Filtrer selon ma liste">
        <button v-for="option in options" :key="option.value" type="button" class="opt"
                :class="{ '-on': modelValue === option.value }" :aria-pressed="modelValue === option.value"
                @click="emit('update:modelValue', option.value)">{{ option.label }}</button>
    </div>
</template>

<style lang="scss" scoped>
.release-filters {
    // Trois libellés longs : à 320 px, la rangée doit pouvoir passer à la ligne.
    flex-wrap: wrap;
    max-width: 100%;
    @include segmented;
}
</style>
