// Lecture de l'agenda des sorties sur toute la fenêtre. Ne sort jamais sur le réseau : les semaines
// absentes ou périmées sont listées dans `stale`, à rafraîchir par `/api/releases/refresh`.
import { serverSupabaseClient } from '#supabase/server';

export default defineEventHandler(async (event) => {
    rateLimit(event);

    const windowWeeks = releaseWindowWeeks(isoDay(0));
    const client = await serverSupabaseClient(event);
    const { data, error } = await client
        .from('releases_cache')
        .select('week, payload, fetched_at')
        .gte('week', windowWeeks[0])
        .lte('week', windowWeeks.at(-1))
        .order('week');

    if (error) {
        if (isMissingSchema(error)) return { unavailable: true, weeks: [], stale: [] };
        console.error('[agenda] Lecture du cache échouée:', error.message);
        return { weeks: [], stale: windowWeeks };
    }

    // Les périmées sont servies quand même : un agenda d'hier vaut mieux qu'un écran vide pendant le rafraîchissement.
    const rows = data ?? [];
    const known = new Map(rows.map(row => [row.week, row]));
    return {
        // Semaine réservée par un premier relevé en cours : rien à montrer, elle reste dans `stale`.
        weeks: rows.filter(row => !isPendingPayload(row.payload)).map(row => ({
            week: row.week,
            fetchedAt: row.fetched_at,
            cinemaAt: row.payload?.cinemaAt ?? null,
            streamingAt: row.payload?.streamingAt ?? null,
            cinema: row.payload?.cinema ?? [],
            streaming: row.payload?.streaming ?? [],
        })),
        stale: windowWeeks.filter(week => releaseWeekNeedsRefresh(known.get(week), week)),
    };
});
