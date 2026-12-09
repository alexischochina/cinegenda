// Liens Letterboxd exacts des réalisateurs et acteurs d'un film de l'agenda, lus sur sa fiche :
// Letterboxd n'a pas de redirection TMDB pour les personnes, et le slug deviné tombe sur des homonymes.
import { promisePool } from './promisePool.js';

const TIMEOUT = 8000;
const CONCURRENCY = 3;
const TTL = 7 * 24 * 60 * 60 * 1000;
const FAILURE_TTL = 24 * 60 * 60 * 1000;

// `{ directors, cast }`, `null` si la fiche n'a pas pu être lue (à retenter), listes vides si
// Letterboxd ne connaît pas le film.
const fetchLetterboxdPeople = async (tmdbId) => {
    try {
        const html = String(await $fetch(`https://letterboxd.com/tmdb/${tmdbId}/`, {
            headers: { 'User-Agent': 'Mozilla/5.0 (compatible; cinegenda/1.0)' },
            signal: AbortSignal.timeout(TIMEOUT),
            responseType: 'text',
        }));
        if (!hasLetterboxdFilmData(html)) {
            console.error('[agenda] Fiche Letterboxd sans données de film', tmdbId);
            return null;
        }
        return { directors: parseLetterboxdFilm(html).directors, cast: parseLetterboxdCast(html) };
    } catch (e) {
        if ((e?.statusCode ?? e?.response?.status) === 404) return { directors: [], cast: [] };
        console.error('[agenda] Fiche Letterboxd illisible', tmdbId, e?.message ?? e);
        return null;
    }
};

const within = (stamp, ttl) => Date.now() - (Date.parse(stamp ?? '') || 0) < ttl;
const carried = (card, seen) => ({
    ...card,
    ...(seen?.lbPeople ? { lbPeople: seen.lbPeople, lbCheckedAt: seen.lbCheckedAt } : {}),
    ...(seen?.lbFailedAt ? { lbFailedAt: seen.lbFailedAt } : {}),
});

// Ajoute `lbPeople` (`{ directors, cast }`, nom → URL) et `lbCheckedAt` aux cartes. Recopié sans réseau
// depuis `previous` : un relevé de moins de 7 jours, un échec de moins de 24 h (`lbFailedAt`), ou tout
// ce qui est connu quand `fetch` est faux (relevé fait pour un visiteur, qui n'attend pas Letterboxd).
export const withLetterboxdPeople = async (cards, previous = [], { fetch = true } = {}) => {
    const known = new Map((previous ?? []).map(card => [card.tmdbId, card]));
    return promisePool(cards.map(card => async () => {
        const seen = known.get(card.tmdbId);
        if (!fetch || within(seen?.lbCheckedAt, TTL) || within(seen?.lbFailedAt, FAILURE_TTL)) return carried(card, seen);
        const people = await fetchLetterboxdPeople(card.tmdbId);
        if (!people) return { ...carried(card, seen), lbFailedAt: new Date().toISOString() };
        return {
            ...card,
            lbPeople: {
                directors: letterboxdPeopleMap(card.directors, people.directors),
                cast: letterboxdPeopleMap(card.cast, people.cast),
            },
            lbCheckedAt: new Date().toISOString(),
        };
    }), CONCURRENCY);
};
