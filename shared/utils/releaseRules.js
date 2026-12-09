// Règles de l'agenda des sorties, partagées app / serveur / scripts : aucune dépendance.

const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;
const WEDNESDAY = 3;

export const RELEASES_WEEKS_BEFORE = 1;
export const RELEASES_WEEKS_AFTER = 52;
export const RELEASES_NEAR_WEEKS = 8;
// ⚠️ Les cadences de `.github/workflows/warm-releases.yml` suivent ces deux valeurs.
// Une heure de plus que la cadence du cron (12 h) : son retard habituel ne laisse pas la semaine périmée.
export const RELEASES_FRESH_NEAR = 13 * HOUR;
export const RELEASES_FRESH_FAR = 3 * 24 * HOUR;
// Semaines +5 à +8 : elles bougent peu, relevées un passage `near` sur deux (24 h + 1 h de marge).
export const RELEASES_FRESH_MID = 25 * HOUR;
export const RELEASES_MID_FROM = 5;
// Cadence du préchauffage par périmètre (`/api/cron/releases`), égale aux crons de `warm-releases.yml`.
// Toujours plus courte que le TTL des semaines visitées : vérifié par `npm test`.
export const RELEASES_CRON_EVERY = { near: 12 * HOUR, far: 24 * HOUR };
// Une semaine relevée à moitié n'est retentée qu'après ce délai : pendant une panne, chaque visite
// relancerait sinon toute la fenêtre.
export const RELEASES_RETRY_AFTER = HOUR;

// Nouveauté la plus ancienne observée : 28 mois ; reprise la plus récente : 74.
export const RERELEASE_MAX_AGE_MONTHS = 48;
export const RERELEASE_FR_TOLERANCE_DAYS = 30;

export const STREAMING_PLATFORMS = {
    netflix: { label: 'Netflix', media: 'netflix' },
    prime: { label: 'Prime Video', media: 'primeVideo' },
    disney: { label: 'Disney+', media: 'disney+' },
};

const pad = (n) => String(n).padStart(2, '0');
const formatDay = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
// Midi : décaler de N jours traverse les changements d'heure sans glisser d'un jour.
const noonOf = (iso) => {
    const [y, m, d] = String(iso).split('-').map(Number);
    return new Date(y, m - 1, d, 12, 0, 0, 0);
};

export const isIsoDay = (value) => /^\d{4}-\d{2}-\d{2}$/.test(String(value ?? ''))
    && formatDay(noonOf(value)) === value;

export const localIsoOf = (ms) => formatDay(new Date(ms));

export const addDays = (iso, n) => {
    const d = noonOf(iso);
    d.setDate(d.getDate() + n);
    return formatDay(d);
};

export const daysBetweenIso = (from, to) => Math.round((noonOf(to) - noonOf(from)) / DAY);

export const releaseWeekOf = (iso) => {
    const d = noonOf(iso);
    d.setDate(d.getDate() - ((d.getDay() - WEDNESDAY + 7) % 7));
    return formatDay(d);
};

export const releaseWindowWeeks = (today) => {
    const start = releaseWeekOf(today);
    return Array.from(
        { length: RELEASES_WEEKS_BEFORE + RELEASES_WEEKS_AFTER + 1 },
        (_, i) => addDays(start, 7 * (i - RELEASES_WEEKS_BEFORE)),
    );
};

export const isWithinReleaseWindow = (week, today) => isIsoDay(week) && releaseWindowWeeks(today).includes(week);

export const releaseWeekOffset = (week, today) => Math.round(daysBetweenIso(releaseWeekOf(today), week) / 7);

// Les semaines passées ne bougent plus : TTL long, comme le lointain.
export const releaseWeekTtl = (week, today) => {
    const offset = releaseWeekOffset(week, today);
    if (offset < 0 || offset > RELEASES_NEAR_WEEKS) return RELEASES_FRESH_FAR;
    return offset >= RELEASES_MID_FROM ? RELEASES_FRESH_MID : RELEASES_FRESH_NEAR;
};

// `at` dans le futur = « tiendra-t-elle jusque-là ? » (préchauffage), comme `isShowtimesFresh`. Le TTL
// le plus court des deux instants : la semaine courante devient « passée » (TTL long) dès mercredi,
// mais les visiteurs d'ici là la jugent au TTL court.
export const isReleaseWeekFresh = (fetchedAt, week, at = Date.now(), now = Date.now()) => {
    const written = Date.parse(fetchedAt ?? '');
    if (!Number.isFinite(written)) return false;
    const ttl = Math.min(releaseWeekTtl(week, localIsoOf(now)), releaseWeekTtl(week, localIsoOf(at)));
    return at - written < ttl;
};

export const isPartialPayload = (payload) => Object.keys(payload?.errors ?? {}).length > 0;

// Réserve d'un relevé en cours (`payload.claimedAt`). Au-delà de ce délai, plus long que la durée
// maximale d'une fonction (le cron s'arrête à 300 s), c'est celle d'un relevé mort.
export const RELEASES_CLAIM_TTL = 6 * 60 * 1000;

export const isClaimAlive = (payload, now = Date.now()) =>
    now - (Date.parse(payload?.claimedAt ?? '') || 0) < RELEASES_CLAIM_TTL;

// Ligne vide réservée par le premier relevé d'une semaine absente : jamais servie comme une semaine.
export const isPendingPayload = (payload) => payload?.pending === true;

// Ligne `releases_cache` (`{ fetched_at, payload }`) à relever ? Absente ou périmée, sauf relevé partiel
// tenté il y a moins de `RELEASES_RETRY_AFTER`.
export const releaseWeekNeedsRefresh = (row, week, at = Date.now(), now = Date.now()) => {
    if (!row) return true;
    if (isReleaseWeekFresh(row.fetched_at, week, at, now)) return false;
    const tried = Date.parse(row.payload?.attemptedAt ?? '');
    return !(isPartialPayload(row.payload) && Number.isFinite(tried) && now - tried < RELEASES_RETRY_AFTER);
};

const flattenReleaseDates = (releaseDates) => (releaseDates?.results ?? []).flatMap(r =>
    (r.release_dates ?? []).map(x => ({
        country: r.iso_3166_1,
        type: x.type,
        note: x.note ?? '',
        day: String(x.release_date ?? '').slice(0, 10),
    })))
    .filter(x => isIsoDay(x.day));

// Les festivals (type 1) ne sont jamais une sortie salle : 25 nouveautés sur 44 en ont une.
export const releaseFactsOf = (releaseDates) => {
    const all = flattenReleaseDates(releaseDates);
    return {
        frTheatrical: all.filter(x => x.country === 'FR' && (x.type === 2 || x.type === 3)).map(x => x.day).sort(),
        firstRelease: all.filter(x => x.type >= 1 && x.type <= 3).map(x => x.day).sort()[0] ?? null,
    };
};

export const isReRelease = (facts, week) => {
    if (!facts || !isIsoDay(week)) return false;
    if ((facts.frTheatrical ?? []).some(day => daysBetweenIso(day, week) > RERELEASE_FR_TOLERANCE_DAYS)) return true;
    if (!isIsoDay(facts.firstRelease)) return false;
    const limit = noonOf(week);
    limit.setMonth(limit.getMonth() - RERELEASE_MAX_AGE_MONTHS);
    return facts.firstRelease < formatDay(limit);
};

export const platformOfNote = (note) => {
    const n = String(note ?? '').trim().toLowerCase();
    if (n === 'netflix') return 'netflix';
    if (/^(amazon )?prime vid[eé]o$/.test(n)) return 'prime';
    if (n === 'disney+' || n === 'disney plus') return 'disney';
    return null;
};

// Une date numérique française d'un autre canal (« iTunes », « Canal+ ») : le film n'est pas sur la
// plateforme américaine en France, le repli US n'a pas lieu. Même règle que `resolveFrenchReleaseDate`.
export const hasOtherFrenchDigitalRelease = (dates) => (dates ?? []).some(x => x.country === 'FR'
    && (x.type === 4 || x.type === 5) && String(x.note ?? '').trim() && !platformOfNote(x.note));

// Repli US réservé à Netflix, qui sort partout le même jour ; Prime et Disney+ ont des catalogues régionaux.
export const directStreamingRelease = (releaseDates, from, to) => {
    const all = flattenReleaseDates(releaseDates);
    if (all.some(x => x.country === 'FR' && (x.type === 2 || x.type === 3))) return null;

    const inRange = (x) => x.day >= from && x.day <= to;
    const frStreaming = all.filter(x => x.country === 'FR' && x.type === 4 && platformOfNote(x.note));
    // Une date française hors de la semaine fait foi : le repli US listerait le film deux fois.
    if (frStreaming.length) {
        const fr = frStreaming.find(inRange);
        return fr ? { date: fr.day, platform: platformOfNote(fr.note) } : null;
    }
    if (hasOtherFrenchDigitalRelease(all)) return null;
    const pick = all.find(x => x.country === 'US' && x.type === 4 && inRange(x) && platformOfNote(x.note) === 'netflix');
    return pick ? { date: pick.day, platform: platformOfNote(pick.note) } : null;
};

// Une source en échec (`null`) garde sa moitié précédente : une panne ne vide jamais une semaine.
export const mergeWeekPayload = (previous, fresh) => ({
    cinema: fresh?.cinema ?? previous?.cinema ?? [],
    streaming: fresh?.streaming ?? previous?.streaming ?? [],
    errors: fresh?.errors ?? {},
    stats: fresh?.stats ?? {},
});
