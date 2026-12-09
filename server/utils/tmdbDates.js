// Résolution de la date FR théâtrale à partir de la réponse TMDB `release_dates`.
// Source unique de vérité, partagée par la route serveur `/api/movies/[id]/full`
// (auto-import Nitro) et le script `scripts/backfill-movies.mjs` (import explicite).

export const formatDate = (fullDate) => {
    const date = new Date(fullDate);
    const year = date.getFullYear();
    const month = date.getMonth() + 1;
    const day = date.getDate();
    return `${year}-${month.toString().padStart(2, '0')}-${day.toString().padStart(2, '0')}`;
};

// ⚠️ Copie de `platformOfNote` et `hasOtherFrenchDigitalRelease` (shared/utils/releaseRules.js) : un
// import relatif casse le bundle Nitro de dev, et le script de backfill n'a pas l'auto-import. Les tests
// de la famille 26 vérifient que les deux copies rendent la même chose.
const PLATFORM_NOTE = /^(netflix|(amazon )?prime vid[eé]o|disney\+|disney plus)$/i;
const isOtherDigitalNote = (date) => (date.type === 4 || date.type === 5)
    && String(date.note ?? '').trim() !== '' && !PLATFORM_NOTE.test(String(date.note).trim());

// type 3 = sortie théâtrale ; sinon les notes CNC / plateformes / vides, festivals (type 1) exclus ; à
// défaut, la date US « Netflix » (Netflix sort ses films partout le même jour), sauf sortie FR en salle
// ou sur un autre canal numérique — même règle que `directStreamingRelease` dans l'agenda.
export const resolveFrenchReleaseDate = (releaseDates) => {
    const datesOf = (country) => releaseDates?.results?.find(r => r.iso_3166_1 === country)?.release_dates;
    const frenchDates = datesOf('FR') ?? [];
    let frenchDate = '';

    const theatrical = frenchDates.find(d => d.type === 3);
    if (theatrical) {
        frenchDate = theatrical.release_date;
    } else {
        frenchDates.forEach((date) => {
            if (date.type === 1) return;
            const note = String(date.note ?? '').trim();
            // « Amazon » seul date bien une sortie française, même si l'agenda n'en tire pas de plateforme.
            if (note === '' || /CNC/i.test(note) || /^amazon$/i.test(note) || PLATFORM_NOTE.test(note)) {
                frenchDate = date.release_date;
            }
        });
    }
    const blocksUsFallback = frenchDates.some(d => d.type === 2 || d.type === 3 || isOtherDigitalNote(d));
    if (!frenchDate && !blocksUsFallback) {
        frenchDate = datesOf('US')?.find(d => d.type === 4 && String(d.note ?? '').trim().toLowerCase() === 'netflix')?.release_date ?? '';
    }

    return frenchDate ? formatDate(frenchDate) : null;
};

// Réalisateur(s) à partir de la réponse TMDB `credits` (append_to_response=credits).
// Joint les noms si plusieurs Director ; null si aucun.
export const extractDirector = (credits) => {
    const directors = credits?.crew?.filter(c => c.job === 'Director').map(c => c.name) ?? [];
    return directors.length ? directors.join(', ') : null;
};

// Noms FR des genres (déjà localisés par language=fr-FR) ; [] si aucun.
export const extractGenres = (movie) => {
    return movie?.genres?.map(g => g.name) ?? [];
};

// Codes ISO 3166-1 des pays de production ; [] si aucun.
export const extractCountries = (movie) => {
    return movie?.production_countries?.map(c => c.iso_3166_1) ?? [];
};
