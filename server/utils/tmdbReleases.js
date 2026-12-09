// Côté TMDB de l'agenda des sorties : rapprochement des films Allociné et sorties streaming directes.
// ⚠️ `null` = TMDB injoignable, à ne jamais confondre avec « introuvable » : l'appelant mémorise
// l'introuvable pendant 7 jours.
import { rankTmdbCandidates, pickTmdbMatch } from './releaseMatch.js';
import { promisePool } from './promisePool.js';

const TIMEOUT = 8000;
const CONCURRENCY = 4;
// Plafond de l'instance, tous relevés confondus (cron et visiteurs) : TMDB tolère ~50 requêtes/s.
const MAX_IN_FLIGHT = 8;
const RETRIES = 2;
const RETRY_STATUSES = new Set([429, 500, 502, 503, 504]);
const MAX_RETRY_DELAY = 10000;
const MAX_DISCOVER_PAGES = 10;
const CAST_SIZE = 3;

let inFlight = 0;
const waiting = [];
const acquire = () => (inFlight < MAX_IN_FLIGHT ? (inFlight++, Promise.resolve()) : new Promise(resolve => waiting.push(resolve)));
const release = () => {
    const next = waiting.shift();
    if (next) next();
    else inFlight--;
};

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));
const statusOf = (e) => e?.statusCode ?? e?.response?.status;
// `Retry-After` de TMDB s'il est donné, sinon 1 s puis 2 s.
const retryDelayOf = (e, attempt) => {
    const seconds = Number(e?.response?.headers?.get?.('retry-after'));
    return Number.isFinite(seconds) && seconds > 0 ? Math.min(seconds * 1000, MAX_RETRY_DELAY) : 1000 * 2 ** attempt;
};

// Reprises faites ici et non par ofetch : il réutilise le signal d'expiration d'une tentative à
// l'autre, et une reprise après un délai dépassé partirait déjà annulée.
const tmdbGet = async (path, params = {}) => {
    const config = useRuntimeConfig();
    for (let attempt = 0; ; attempt++) {
        let error;
        await acquire();
        try {
            return await $fetch(`${config.apiBaseUrl}${path}`, {
                query: { api_key: config.apiKey, ...params },
                signal: AbortSignal.timeout(TIMEOUT),
                retry: false,
            });
        } catch (e) {
            error = e;
        } finally {
            release();
        }
        // Statut absent = réseau ou délai dépassé : on retente aussi.
        const status = statusOf(error);
        if (attempt >= RETRIES || (status && !RETRY_STATUSES.has(status))) throw error;
        await sleep(retryDelayOf(error, attempt));
    }
};

const isNotFound = (e) => statusOf(e) === 404;

// Mêmes paramètres que `/api/movies/[id]/full` : l'affiche doit être celle que la Timeline stockera.
const filmDetails = (id, extra) => tmdbGet(`/movie/${id}`, {
    language: 'fr-FR', region: 'FR', append_to_response: extra,
});

const directorsOf = (credits) => (credits?.crew ?? []).filter(p => p.job === 'Director').map(p => p.name);

export const tmdbFactsOf = (details) => ({
    posterPath: details?.poster_path ?? null,
    ...releaseFactsOf(details?.release_dates),
});

// `{ tmdbId, facts }`, `{ tmdbId: null }` si introuvable, `null` si TMDB n'a pas répondu.
export const matchAllocineFilm = async (film) => {
    try {
        const queries = [...new Set([film.title, film.originalTitle].filter(Boolean))];
        const results = [];
        for (const query of queries) {
            const found = await tmdbGet('/search/movie', { query, language: 'fr-FR' });
            results.push(...(found?.results ?? []).slice(0, 5));
        }

        for (const ranked of rankTmdbCandidates(film, results)) {
            // Un candidat supprimé chez TMDB est écarté, il ne rend pas tout le rapprochement injoignable.
            const details = await filmDetails(ranked.candidate.id, 'credits,release_dates')
                .catch(e => { if (isNotFound(e)) return null; throw e; });
            if (!details) continue;
            if (pickTmdbMatch(film, [{ ...ranked, directors: directorsOf(details.credits) }])) {
                return { tmdbId: details.id, facts: tmdbFactsOf(details) };
            }
        }
        return { tmdbId: null };
    } catch (e) {
        console.error('[agenda] Rapprochement TMDB impossible pour', film.title, e?.message ?? e);
        return null;
    }
};

export const refreshTmdbFacts = async (tmdbId) => {
    try {
        return tmdbFactsOf(await filmDetails(tmdbId, 'release_dates'));
    } catch (e) {
        console.error('[agenda] Faits TMDB illisibles pour', tmdbId, e?.message ?? e);
        return null;
    }
};

// `truncated` : plus de pages que `MAX_DISCOVER_PAGES`, les moins populaires sont laissés de côté.
const discoverPages = async (region, from, to) => {
    const ids = [];
    for (let page = 1; page <= MAX_DISCOVER_PAGES; page++) {
        const found = await tmdbGet('/discover/movie', {
            region, with_release_type: '4', 'release_date.gte': from, 'release_date.lte': to, page,
        });
        ids.push(...(found?.results ?? []).map(r => r.id));
        if (page >= (found?.total_pages ?? 0)) return { ids, truncated: false };
    }
    return { ids, truncated: true };
};

// Une semaine trop garnie pour `MAX_DISCOVER_PAGES` est redemandée jour par jour ; `truncated` seulement
// si un jour déborde encore.
const discoverDigital = async (region, from, to) => {
    const week = await discoverPages(region, from, to);
    if (!week.truncated) return week;
    const days = [];
    for (let day = from; day <= to; day = addDays(day, 1)) days.push(await discoverPages(region, day, day));
    return { ids: [...new Set(days.flatMap(d => d.ids))], truncated: days.some(d => d.truncated) };
};

// Sorties streaming directes entre `from` et `to`, ou `null` si TMDB a failli ou si la découverte a été
// tronquée : une liste partielle effacerait des films en silence, l'ancienne est gardée.
export const discoverStreaming = async (from, to) => {
    try {
        const fr = await discoverDigital('FR', from, to);
        // ⚠️ Pas de filtre `with_watch_providers` : il lit les disponibilités JustWatch, vides pour un
        // film à venir. Mesuré le 09/12/2026, il perdait tous les films Netflix US des semaines futures.
        const us = await discoverDigital('US', from, to);
        if (fr.truncated || us.truncated) {
            console.warn('[agenda] Découverte TMDB tronquée', from, to);
            return null;
        }
        const ids = [...new Set([...fr.ids, ...us.ids])];

        // Un film supprimé chez TMDB entre la recherche et le détail est sauté, pas toute la semaine.
        const skipNotFound = (e) => { if (isNotFound(e)) return null; throw e; };
        const releases = await promisePool(ids.map(id => async () => {
            const found = await tmdbGet(`/movie/${id}/release_dates`).catch(skipNotFound);
            const release = found && directStreamingRelease({ results: found.results }, from, to);
            return release ? { id, release } : null;
        }), CONCURRENCY);

        const kept = releases.filter(Boolean);
        const films = await promisePool(kept.map(({ id, release }) => async () => {
            const details = await filmDetails(id, 'credits').catch(skipNotFound);
            if (!details) return null;
            return {
                tmdbId: id,
                title: details.title,
                posterPath: details.poster_path ?? null,
                date: release.date,
                platform: release.platform,
                genres: (details.genres ?? []).map(g => g.name),
                directors: directorsOf(details.credits),
                cast: (details.credits?.cast ?? []).slice(0, CAST_SIZE).map(p => p.name),
            };
        }), CONCURRENCY);
        return films.filter(Boolean);
    } catch (e) {
        console.error('[agenda] Streaming TMDB illisible', from, to, e?.message ?? e);
        return null;
    }
};
