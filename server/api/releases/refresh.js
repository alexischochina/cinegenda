// Rafraîchissement d'une semaine de l'agenda : `GET /api/releases/refresh?week=YYYY-MM-DD` (un mercredi
// de la fenêtre). Sort chez Allociné et TMDB, d'où `requireUser` ; écrit en service-role, seule
// autorisée par RLS sur `releases_cache`.
import { serverSupabaseServiceRole } from '#supabase/server';

export default defineEventHandler(async (event) => {
    await requireUser(event);

    const week = String(getQuery(event).week ?? '');
    if (!isWithinReleaseWindow(week, isoDay(0))) {
        throw createError({ statusCode: 400, statusMessage: 'Invalid week' });
    }

    rateLimit(event);
    // Letterboxd reste au préchauffage : le visiteur n'attend pas une fiche par film.
    const { payload, fetchedAt, failed, partial } = await refreshReleaseWeek(serverSupabaseServiceRole(event), week, { people: false });
    if (!payload) throw createError({ statusCode: 503, statusMessage: 'Releases unavailable' });
    // Premier relevé de la semaine en cours ailleurs : ni panne ni semaine vide, à redemander.
    if (isPendingPayload(payload)) return { week, busy: true };

    return {
        week, fetchedAt, failed, partial, cinemaAt: payload.cinemaAt ?? null, streamingAt: payload.streamingAt ?? null,
        cinema: payload.cinema ?? [], streaming: payload.streaming ?? [],
    };
});
