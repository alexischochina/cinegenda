// Préchauffage de l'agenda des sorties : `GET /api/cron/releases?scope=near|far[&weeks=9,10,11]`
// (`weeks` = décalages en semaines par rapport à la semaine courante, sous-ensemble du périmètre).
import { serverSupabaseServiceRole } from '#supabase/server';

const SCOPES = {
    near: { from: -RELEASES_WEEKS_BEFORE, to: RELEASES_NEAR_WEEKS, everyMs: RELEASES_CRON_EVERY.near },
    far: { from: RELEASES_NEAR_WEEKS + 1, to: RELEASES_WEEKS_AFTER, everyMs: RELEASES_CRON_EVERY.far },
};

// Au-delà, l'appel risque la durée maximale d'une fonction : le workflow découpe par `weeks`.
const MAX_WEEKS_PER_CALL = 12;
const CONCURRENCY = 2;

export default defineEventHandler(async (event) => {
    rateLimit(event, { max: 20 });
    assertCronSecret(event);

    const { scope = 'near', weeks } = getQuery(event);
    const plan = SCOPES[String(scope)];
    if (!plan) throw createError({ statusCode: 400, statusMessage: 'Invalid scope' });

    const today = isoDay(0);
    let offsets = Array.from({ length: plan.to - plan.from + 1 }, (_, i) => plan.from + i);
    if (weeks !== undefined) {
        const wanted = String(weeks).split(',').map(Number);
        offsets = offsets.filter(offset => wanted.includes(offset));
        if (!offsets.length) throw createError({ statusCode: 400, statusMessage: 'Invalid weeks for scope' });
    }
    if (offsets.length > MAX_WEEKS_PER_CALL) {
        throw createError({ statusCode: 400, statusMessage: `Too many weeks (max ${MAX_WEEKS_PER_CALL}), slice with ?weeks=` });
    }

    const startedAt = Date.now();
    const current = releaseWeekOf(today);
    const targets = offsets.map(offset => addDays(current, 7 * offset));
    const client = serverSupabaseServiceRole(event);
    const freshAt = Date.now() + plan.everyMs;

    const summary = { scope, weeks: targets, refreshed: 0, skipped: 0, failures: 0, unmatched: 0, rereleases: 0, sourceErrors: 0 };

    await promisePool(targets.map(week => async () => {
        try {
            const { payload, refreshed, failed, partial } = await refreshReleaseWeek(client, week, { freshAt });
            if (failed) { summary.failures++; return; }
            if (!refreshed) { summary.skipped++; return; }
            summary.refreshed++;
            summary.unmatched += payload.stats?.unmatched ?? 0;
            summary.rereleases += payload.stats?.rereleases ?? 0;
            if (partial) summary.sourceErrors++;
        } catch (e) {
            summary.failures++;
            console.error(`[cron] Agenda non rafraîchi pour ${week}:`, e?.message ?? e);
        }
    }), CONCURRENCY);

    summary.ms = Date.now() - startedAt;
    console.log('[cron] Agenda des sorties', JSON.stringify(summary));
    return summary;
});
