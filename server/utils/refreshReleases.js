// Rafraîchissement d'une semaine de l'agenda des sorties — partagé par la route visiteur et le cron :
// une divergence ici s'écrirait en base. Cycle : relire → décider → rafraîchir → réécrire.
import { fetchAgendaWeek } from './allocineAgenda.js';
import { matchAllocineFilm, refreshTmdbFacts, discoverStreaming } from './tmdbReleases.js';
import { promisePool } from './promisePool.js';
import { withLetterboxdPeople } from './letterboxdPeople.js';

const MATCH_TTL = 7 * 24 * 60 * 60 * 1000;
const MATCH_CONCURRENCY = 4;

const isStale = (row) => !row || Date.now() - (Date.parse(row.checked_at) || 0) > MATCH_TTL;

// Correspondances Allociné → TMDB : relues une fois par semaine au plus. Un échec réseau garde l'ancienne
// ligne telle quelle, il n'écrit jamais « introuvable ». `unreachable` : TMDB n'a pas répondu pour au
// moins un film jamais rapproché.
const resolveMatches = async (client, films) => {
    if (!films.length) return { known: new Map(), unreachable: false };
    const ids = films.map(f => f.allocineId);
    const { data, error } = await client.from('allocine_tmdb').select('allocine_id, tmdb_id, facts, checked_at').in('allocine_id', ids);
    if (error) console.error('[agenda] Correspondances illisibles:', error.message);
    const known = new Map((data ?? []).map(row => [Number(row.allocine_id), row]));

    let unreachable = false;
    const updates = (await promisePool(films.map(film => async () => {
        const row = known.get(film.allocineId);
        if (!isStale(row)) return null;

        if (row?.tmdb_id) {
            const facts = await refreshTmdbFacts(row.tmdb_id);
            return facts ? { ...row, facts, checked_at: new Date().toISOString() } : null;
        }
        const match = await matchAllocineFilm(film);
        if (!match) {
            if (!row) unreachable = true;
            return null;
        }
        return { allocine_id: film.allocineId, tmdb_id: match.tmdbId, facts: match.facts ?? null, checked_at: new Date().toISOString() };
    }), MATCH_CONCURRENCY)).filter(Boolean);

    for (const row of updates) known.set(Number(row.allocine_id), row);
    if (updates.length) {
        const { error: writeError } = await client.from('allocine_tmdb').upsert(updates, { onConflict: 'allocine_id' });
        if (writeError) console.error('[agenda] Correspondances non écrites:', writeError.message);
    }
    return { known, unreachable };
};

// `null` si TMDB a failli : la moitié précédente vaut mieux qu'une moitié amputée en silence.
const cinemaSection = async (client, films, week) => {
    const { known, unreachable } = await resolveMatches(client, films);
    if (unreachable) return null;
    const cards = [];
    let unmatched = 0;
    let rereleases = 0;

    for (const film of films) {
        const row = known.get(film.allocineId);
        if (!row?.tmdb_id) { unmatched++; continue; }
        if (isReRelease(row.facts, week)) { rereleases++; continue; }
        cards.push({
            key: `a${film.allocineId}`,
            allocineId: film.allocineId,
            tmdbId: row.tmdb_id,
            title: film.title,
            posterPath: row.facts?.posterPath ?? null,
            date: week,
            platform: null,
            genres: film.genres,
            directors: film.directors,
            cast: film.cast,
        });
    }
    return { cards, unmatched, rereleases };
};

const streamingCard = (film) => ({ key: `t${film.tmdbId}`, allocineId: null, ...film });

// Sous ce nombre de films, une semaine qui n'en a plus aucun peut être réelle ; au-delà, c'est le gabarit.
const SUSPICIOUS_EMPTY_FROM = 3;

const readWeek = (client, week) => client.from('releases_cache').select('payload, fetched_at').eq('week', week).maybeSingle();

// Semaine absente : une ligne vide réservée, que `/api/releases` ne sert pas (`payload.pending`).
const placeholderOf = (claim) => ({ pending: true, claimedAt: claim, cinema: [], streaming: [], errors: {}, stats: {} });
const EPOCH = new Date(0).toISOString();

// Ligne réservée, ou `null` si un autre relevé a créé la semaine entre-temps (`23505`).
const insertPlaceholder = async (client, week, claim) => {
    const row = { week, payload: placeholderOf(claim), fetched_at: EPOCH };
    const { error } = await client.from('releases_cache').insert(row);
    if (!error) return row;
    if (error.code !== '23505') console.error('[agenda] Réserve de la semaine refusée:', week, error.message);
    return null;
};

const asIs = (row) => ({
    payload: row.payload, fetchedAt: row.fetched_at, refreshed: false, failed: false, partial: isPartialPayload(row.payload),
});

// Réserve la ligne pour ce relevé (`payload.claimedAt`) : les autres servent l'ancienne au lieu de tout
// refaire en parallèle. `true` si elle est à nous ; l'`update` conditionnel n'en laisse passer qu'un.
const claimWeek = async (client, week, cached, claim) => {
    const previous = cached.payload?.claimedAt ?? null;
    if (isClaimAlive(cached.payload)) return false;
    const query = client.from('releases_cache').update({ payload: { ...cached.payload, claimedAt: claim } })
        .eq('week', week).eq('fetched_at', cached.fetched_at);
    const { data, error } = await (previous ? query.eq('payload->>claimedAt', previous) : query.is('payload->>claimedAt', null)).select('week');
    if (error) console.error('[agenda] Réserve de la semaine refusée:', week, error.message);
    return !error && data?.length > 0;
};

const failure = (payload = null, fetchedAt = null) => ({ payload, fetchedAt, refreshed: false, failed: true, partial: false });

// Ligne de départ réservée (`{ base }`), ou le résultat à rendre tel quel quand un autre relevé la tient.
const reserveWeek = async (client, week, cached, claim) => {
    if (cached) return await claimWeek(client, week, cached, claim) ? { base: cached } : { result: asIs(cached) };
    const base = await insertPlaceholder(client, week, claim);
    if (base) return { base };
    const { data: winner } = await readWeek(client, week);
    return { result: winner ? asIs(winner) : failure() };
};

// Les deux sources, `null` pour une moitié en échec (`cinemaError` dit pourquoi).
const fetchSources = async (client, week, base) => {
    const [agenda, streaming] = await Promise.all([
        fetchAgendaWeek(week),
        discoverStreaming(week, addDays(week, 6)),
    ]);
    const emptied = !agenda.error && !agenda.films.length
        && (base.payload?.cinema?.length ?? 0) >= SUSPICIOUS_EMPTY_FROM;
    const cinemaError = agenda.error ?? (emptied ? 'empty' : null);
    const cinema = cinemaError ? null : await cinemaSection(client, agenda.films, week);
    return { cinema, cinemaError, streaming };
};

// Payload à écrire : une moitié en échec garde l'ancienne. Horodatage par moitié, c'est lui qui départage
// un film repoussé même quand l'autre moitié a failli.
const buildPayload = async (base, { cinema, cinemaError, streaming }, people) => {
    const now = new Date().toISOString();
    const previousCards = [...(base.payload?.cinema ?? []), ...(base.payload?.streaming ?? [])];
    const linked = (cards) => withLetterboxdPeople(cards, previousCards, { fetch: people });
    const sectionAt = (fresh, key) => (fresh ? now : (base.payload?.[key] ?? base.fetched_at ?? EPOCH));
    return {
        ...mergeWeekPayload(base.payload, {
            cinema: cinema ? await linked(cinema.cards) : null,
            streaming: streaming ? await linked(streaming.map(streamingCard)) : null,
            errors: {
                ...(cinema ? {} : { cinema: cinemaError ?? 'tmdb' }),
                ...(streaming ? {} : { streaming: 'unreachable' }),
            },
            stats: cinema ? { unmatched: cinema.unmatched, rereleases: cinema.rereleases } : (base.payload?.stats ?? {}),
        }),
        cinemaAt: sectionAt(cinema, 'cinemaAt'),
        streamingAt: sectionAt(streaming, 'streamingAt'),
        attemptedAt: now,
    };
};

// `{ payload, fetchedAt, refreshed, failed, partial }`. `failed` : rien d'écrit (deux sources en échec,
// cache illisible ou écriture refusée) ; `partial` : une moitié gardée de l'ancien relevé. `people` faux :
// les liens Letterboxd sont recopiés, pas relus (relevé fait pour un visiteur).
export const refreshReleaseWeek = async (client, week, { freshAt, people = true } = {}) => {
    const { data: cached, error: readError } = await readWeek(client, week);
    // Sans l'ancienne ligne, une source en échec écraserait sa moitié par du vide : on ne relève rien.
    if (readError) {
        console.error('[agenda] Cache illisible:', readError.message);
        return failure();
    }
    if (cached && !releaseWeekNeedsRefresh(cached, week, freshAt)) return asIs(cached);

    const claim = new Date().toISOString();
    const { base, result } = await reserveWeek(client, week, cached, claim);
    if (result) return result;

    const sources = await fetchSources(client, week, base);
    if (!sources.cinema && !sources.streaming) return failure(cached?.payload, cached?.fetched_at);

    const payload = await buildPayload(base, sources, people);
    // Relevé partiel : l'horodatage de la semaine n'avance pas, elle reste à relever (après
    // `RELEASES_RETRY_AFTER`).
    const partial = isPartialPayload(payload);
    const fetchedAt = partial ? (base.fetched_at ?? EPOCH) : payload.attemptedAt;

    // N'écrit que si la réserve est toujours la nôtre.
    const { data: written, error } = await client.from('releases_cache').update({ payload, fetched_at: fetchedAt })
        .eq('week', week).eq('payload->>claimedAt', claim).select('week');
    if (error) {
        console.error('[agenda] Semaine non écrite:', week, error.message);
        return { payload, fetchedAt, refreshed: false, failed: true, partial };
    }
    if (!written?.length) {
        const { data: winner } = await readWeek(client, week);
        return winner ? asIs(winner) : { payload, fetchedAt, refreshed: false, failed: false, partial };
    }
    return { payload, fetchedAt, refreshed: true, failed: false, partial };
};
