// Ajouts et retraits depuis l'agenda en cours : un double clic partirait avant que `movies` ne suive.
// Écrit au clic seulement, donc jamais partagé entre visiteurs côté serveur.
const releaseWritesInFlight = new Set()
const rechecksInFlight = new Set()

// Ajouts et retraits faits pendant un `getMovies` : il les rejoue sur la liste relue, qu'il assignerait
// sinon par-dessus avec un état antérieur à ces écritures. Côté client seulement, comme ci-dessus.
const changesDuringLoad = { loads: 0, added: new Map(), removed: new Set() }

const replayChanges = (list) => [
    ...list.filter(m => !changesDuringLoad.removed.has(m.id)),
    ...[...changesDuringLoad.added.values()].filter(m => !changesDuringLoad.removed.has(m.id) && !list.some(x => x.id === m.id)),
]

// Promotions « en salle » calculées sur une copie, reportées sur la liste courante : un ajout ou un
// retrait fait pendant l'`await` n'est pas écrasé.
const mergePromotions = (current, promoted) => {
    const promotedIds = new Set(promoted.filter(m => m.state === 'inTheaters').map(m => m.id))
    return current.map(m => (m.state === 'unseen' && promotedIds.has(m.id) ? { ...m, state: 'inTheaters' } : m))
}

// Revérification TMDB au plus une fois par jour et par film, mémorisée dans le navigateur : un film qui
// n'aura jamais de date française coûterait sinon un appel à chaque chargement.
const RECHECK_KEY = 'cinegenda:date-recheck'

const readRechecks = () => {
    try { return JSON.parse(localStorage.getItem(RECHECK_KEY) ?? '{}') ?? {} } catch { return {} }
}

const writeRechecks = (map) => {
    try { localStorage.setItem(RECHECK_KEY, JSON.stringify(map)) } catch { /* stockage plein ou refusé : on revérifiera */ }
}

export function useMovieCalendar() {
    const client = useSupabaseClient()
    const user = useSupabaseUser()
    const store = useMoviesStore()
    // State singleton (useState) partagé entre layout et pages.
    const movies = useState('movies', () => [])
    const sortedMovies = useState('sortedMovies', () => ({}))
    const moviesWithoutDate = useState('moviesWithoutDate', () => [])
    const prioDisabled = useState('prioDisabled', () => false)

    // Le regroupement est une règle pure (`app/utils/moviesGrouping.js`), partagée avec la vue d'une
    // liste partagée. Ne restent ici que les filtres du store et l'écriture des `useState`.
    const sortMovies = (list) => {
        const filtered = list.filter(m => matchesFilters(m, store.filters));
        const { grouped, undated } = groupByYearMonthDay(filtered);

        moviesWithoutDate.value = undated;
        sortedMovies.value = grouped;
    }

    const applyAutoInTheaters = async (movieList) => {
        const d = new Date();
        const todayStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        const currentYear = d.getFullYear();

        // Sorties cinéma de l'année en cours, déjà sorties, non vues → « en salle maintenant ».
        // Garde-fou `>= currentYear` : on ne (re)flague jamais un film d'une année précédente.
        //
        // ⚠️ Promotion **optimiste et provisoire** : elle ne vaut que tant qu'Allociné n'a rien dit.
        // Dès qu'une ligne a été contrôlée (`in_theaters_checked_at`), `useInTheatersSync` est seul
        // à décider — sans cette garde, un film retiré de l'affiche par le contrôle serait re-flaggé
        // au chargement suivant, puis re-retiré la semaine d'après : un va-et-vient perpétuel.
        const toUpdate = movieList.filter(m =>
            m.media === 'cinema' &&
            m.state === 'unseen' &&
            !m.in_theaters_checked_at &&
            m.release_date &&
            m.release_date <= todayStr &&
            yearOf(m.release_date) >= currentYear
        );

        if (!toUpdate.length) return movieList;

        const ids = toUpdate.map(m => m.id);
        await client.from('calendar').update({ state: 'inTheaters' }).in('id', ids);

        return movieList.map(m => ids.includes(m.id) ? { ...m, state: 'inTheaters' } : m);
    }

    // Appelé au montage du layout (une fois par montage ; un retour depuis une page `bare` rafraîchit).
    //
    // ⚠️⚠️ **`.eq('user_id', …)` ne se retire pas.** Depuis les listes partagées, la lecture de
    // `calendar` n'est plus cloisonnée par RLS : un `select('*')` nu ramène **leur** liste dans ma
    // timeline, sans erreur et sans signal. Le cloisonnement est porté par le code, et `userIdOf` est
    // obligatoire (cf. `app/utils/currentUser.js`).
    const getMovies = async () => {
        const userId = userIdOf(user.value);
        if (!userId) return;

        changesDuringLoad.loads++;
        let loaded;
        try {
            loaded = await loadMovies(userId);
        } finally {
            if (!--changesDuringLoad.loads) {
                changesDuringLoad.added.clear();
                changesDuringLoad.removed.clear();
            }
        }
        if (!loaded) return;
        // Avant `recheckUpcomingReleases`, qui réassigne `movies` depuis une copie et effacerait les transferts.
        await reconcilePrio();
        recheckUpcomingReleases();
    }

    // `false` si la lecture a échoué : `movies` garde alors l'état précédent.
    const loadMovies = async (userId) => {
        const { data, error } = await client.from('calendar').select('*').eq('user_id', userId);
        if (error) {
            console.error('Lecture de la liste échouée:', error.message);
            return false;
        }

        // `select('*')` ne lève pas sur une colonne absente, il ne la ramène pas.
        if (data.length) {
            if ('prio' in data[0]) prioDisabled.value = false;
            else disablePrio();
        }

        // Filet de sécurité : lignes ajoutées pendant la transition, sans métadonnées.
        // Cas résiduel — on les résout à la volée via /full et on persiste.
        const missing = data.filter(m => !m.title);
        if (missing.length) {
            await promisePool(missing.map(row => async () => {
                try {
                    const meta = await $fetch(`/api/movies/${row.movie_id}/full`);
                    await client.from('calendar')
                        .update({ title: meta.title, poster_path: meta.poster_path, release_date: meta.release_date, director: meta.director, genres: meta.genres, countries: meta.countries, tmdb_vote: meta.vote_average })
                        .eq('id', row.id);
                    row.title = meta.title;
                    row.poster_path = meta.poster_path;
                    row.release_date = meta.release_date;
                    row.director = meta.director;
                    row.genres = meta.genres;
                    row.countries = meta.countries;
                    row.tmdb_vote = meta.vote_average;
                } catch (e) {
                    console.error('Filet de sécurité: résolution échouée pour', row.movie_id, e);
                }
            }), 8);
        }

        // `release_date` local = date effective (triable) ; `_tmdbReleaseDate` conserve
        // la date TMDB stockée en base (pour `recheckUpcomingReleases` et le retrait d'un override).
        const withDates = data.map(movie => ({
            ...movie,
            _tmdbReleaseDate: movie.release_date || null,
            release_date: effectiveReleaseDate(movie),
        }));
        const updated = replayChanges(await applyAutoInTheaters(withDates));
        movies.value = updated;
        sortMovies(updated);
        return true;
    }

    // Une date que TMDB ne donne plus est effacée, sauf si l'agenda des sorties liste le film cette
    // semaine-là : c'est alors Allociné qui la porte, avant que TMDB ait une date française. Lecture en
    // échec → date gardée.
    const agendaConfirms = async (movie) => {
        const { data, error } = await client.from('releases_cache').select('payload')
            .eq('week', releaseWeekOf(movie._tmdbReleaseDate)).maybeSingle();
        if (error) return true;
        const cards = [...(data?.payload?.cinema ?? []), ...(data?.payload?.streaming ?? [])];
        return cards.some(card => Number(card.tmdbId) === Number(movie.movie_id));
    }

    // Revérifie les métadonnées (date, titre, poster) des sorties à venir, salle comme streaming —
    // seul cas où elles peuvent encore bouger côté TMDB (cf. `needsDateRecheck`).
    const recheckUpcomingReleases = async () => {
        const today = isoDay(0);
        const checked = readRechecks();
        const toCheck = movies.value.filter(m => needsDateRecheck(m, today, checked[m.id]) && !rechecksInFlight.has(m.id));
        if (!toCheck.length) return;
        toCheck.forEach(m => rechecksInFlight.add(m.id));
        // Seuls les films auxquels TMDB a répondu (404 compris) attendent demain ; un échec réseau se retente.
        const answered = [];

        // On accumule les patchs et on ne réassigne `movies.value` qu'une seule fois à la fin,
        // pour éviter un re-rendu par film modifié.
        const patches = new Map();
        await promisePool(toCheck.map(movie => async () => {
            try {
                const meta = await $fetch(`/api/movies/${movie.movie_id}/full`);
                answered.push(movie.id);
                const fresh = meta.release_date || null;
                const patch = {};
                if (fresh !== (movie._tmdbReleaseDate || null) && (fresh || !await agendaConfirms(movie))) {
                    patch.release_date = fresh;
                }
                if (meta.title && meta.title !== movie.title) patch.title = meta.title;
                if (meta.poster_path !== movie.poster_path) patch.poster_path = meta.poster_path;
                if (meta.director !== movie.director) patch.director = meta.director;
                // genres/countries stables côté TMDB mais absents des lignes pré-backfill : on les
                // renseigne si manquants (coût nul, /full les renvoie déjà).
                if ((!movie.genres || !movie.genres.length) && meta.genres?.length) patch.genres = meta.genres;
                if ((!movie.countries || !movie.countries.length) && meta.countries?.length) patch.countries = meta.countries;
                if ((movie.tmdb_vote == null) && meta.vote_average != null) patch.tmdb_vote = meta.vote_average;
                if (!Object.keys(patch).length) return;

                await client.from('calendar').update(patch).eq('id', movie.id);
                patches.set(movie.id, { patch, fresh });
            } catch (e) {
                if ((e?.statusCode ?? e?.response?.status) === 404) answered.push(movie.id);
                console.error('Revérif film à venir échouée pour', movie.movie_id, e);
            } finally {
                rechecksInFlight.delete(movie.id);
            }
        }), 8);
        writeRechecks(Object.fromEntries([
            ...Object.entries(readRechecks()).filter(([, day]) => day === today),
            ...answered.map(id => [id, today]),
        ]));

        if (!patches.size) return;

        movies.value = movies.value.map(m => {
            const entry = patches.get(m.id);
            if (!entry) return m;
            const next = { ...m, ...entry.patch };
            // toCheck exclut les overrides manuels → release_date effective = date TMDB fraîche.
            if ('release_date' in entry.patch) next._tmdbReleaseDate = entry.fresh;
            return next;
        });
        const resorted = mergePromotions(movies.value, await applyAutoInTheaters(movies.value));
        movies.value = resorted;
        sortMovies(resorted);
    }

    const handleMovieAdded = async (event) => {
        const newEntry = event.detail?.newEntry;
        if (!newEntry) return;
        // newEntry porte déjà title / poster_path / release_date (persistés à l'ajout).
        const newMovie = {
            ...newEntry,
            _tmdbReleaseDate: newEntry.release_date || null,
            release_date: effectiveReleaseDate(newEntry),
        };
        const [resolved] = await applyAutoInTheaters([newMovie]);
        if (changesDuringLoad.loads) changesDuringLoad.added.set(resolved.id, resolved);
        movies.value = [...movies.value.filter(m => m.id !== resolved.id), resolved];
        sortMovies(movies.value);
    }

    // Marque / démarque un film « à rattraper ». Patch local sans refetch.
    // `catchup_at` = horodatage d'ajout (ordre du slider, le dernier ajouté à droite) ; null au retrait.
    const setCatchup = async (id, value) => {
        const catchup_at = value ? new Date().toISOString() : null;
        const { error } = await client.from('calendar').update({ catchup: value, catchup_at }).eq('id', id);
        if (error) { console.error('Toggle catchup échoué pour', id, error.message); return; }
        movies.value = movies.value.map(m => m.id === id ? { ...m, catchup: value, catchup_at } : m);
        // Re-trie pour rafraîchir les références d'objets exposées via sortedMovies (la timeline
        // lit `catchup` par ce biais) ; le tri lui-même est inchangé (catchup n'affecte pas l'ordre).
        sortMovies(movies.value);
    }

    const disablePrio = () => {
        if (prioDisabled.value) return;
        prioDisabled.value = true;
        console.warn('[prio ciné] Colonne `prio` absente — joue _ressources/sql/2611181315-add-prio-column.sql pour activer la liste.');
    }

    const applyListPatches = (patches) => {
        if (!patches.size) return;
        const next = movies.value.map(m => (patches.has(m.id) ? { ...m, ...patches.get(m.id) } : m));
        movies.value = next;
        sortMovies(next);
    }

    const writeListPatch = async (id, patch, what) => {
        const { data, error } = await client.from('calendar').update(patch).eq('id', id).select('id');
        if (error) {
            if ('prio' in patch && isMissingSchema(error)) disablePrio();
            else console.error(`${what} échoué pour`, id, error.message);
            return false;
        }
        // RLS refuse sans lever : zéro ligne touchée, et l'écran mentirait.
        if (!data?.length) { console.error(`${what} refusé pour`, id); return false; }
        applyListPatches(new Map([[id, patch]]));
        return true;
    }

    const setPrio = async (id, value) => {
        const movie = movies.value.find(m => m.id === id);
        if (!movie) return false;
        if (Boolean(movie.prio) === value) return true;
        if (prioDisabled.value) return false;
        if (value && !canAddToPrio(movie)) return false;

        const patch = value ? (returnToTheatersPatch(movie) ?? { prio: true }) : { prio: false };
        return writeListPatch(id, patch, 'Prio ciné');
    }

    const setState = async (id, state) => {
        const movie = movies.value.find(m => m.id === id);
        const patch = { state, ...(movie ? prioExitPatch({ ...movie, state }) : null) };
        return writeListPatch(id, patch, 'Changement d\'état');
    }

    const setMedia = async (id, media) => {
        const movie = movies.value.find(m => m.id === id);
        const patch = { media, ...(movie ? prioExitPatch({ ...movie, media }) : null) };
        return writeListPatch(id, patch, 'Changement de média');
    }

    const writeTransfers = async (entries, what) => {
        if (prioDisabled.value) return;
        const pending = entries.filter(entry => entry.patch);
        if (!pending.length) return;

        const applied = new Map();
        await promisePool(pending.map(({ id, patch }) => async () => {
            const { data, error } = await client.from('calendar').update(patch).eq('id', id).select('id');
            if (error) {
                if (isMissingSchema(error)) disablePrio();
                else console.error(`[prio ciné] ${what} échoué pour`, id, error.message);
                return;
            }
            if (data?.length) applied.set(id, patch);
        }), 8);
        applyListPatches(applied);
    }

    const reconcilePrio = () => writeTransfers(
        movies.value.map(movie => ({ id: movie.id, patch: prioExitPatch(movie) })),
        'Transfert vers À rattraper',
    )

    // ⚠️ Réservée à la synchro Allociné (preuve de séances) : au chargement, « en salle » peut n'être
    // qu'une promotion optimiste (`applyAutoInTheaters`).
    const promoteReturnedToPrio = (ids) => {
        const seen = new Set(ids);
        return writeTransfers(
            movies.value
                .filter(movie => seen.has(movie.id))
                .map(movie => ({ id: movie.id, patch: returnToTheatersPatch(movie) })),
            'Ressortie en prio',
        );
    }

    // Rafraîchit les notes Letterboxd des films non vus & sortis de l'année donnée.
    // Skip les notes fraîches (< 7 j). Throttlé (8), un seul réassign de movies.value.
    const refreshLetterboxdRatings = async (year) => {
        const todayStr = today();
        const staleBefore = Date.now() - 7 * 24 * 60 * 60 * 1000;

        // Gate sur l'ancienneté du dernier check (jamais checké OU périmé > 7 j). Un film jamais
        // noté avec succès n'est pas horodaté (voir plus bas) → il repasse ici à chaque ouverture
        // jusqu'à obtenir une note ; les films notés sont mis en cache 7 j.
        //
        // ⚠️ Ne **pas** y ajouter « ou les liens réalisateurs manquent » : sans porte de sortie, un
        // film que Letterboxd ne crédite pas repasserait à chaque ouverture, pour toujours. Ces
        // liens sont acquis à l'insertion et par le backfill ; ici ils sont ramassés au passage.
        const toCheck = movies.value.filter(m =>
            m.state !== 'seen' &&
            m.release_date &&
            m.release_date <= todayStr &&
            yearOf(m.release_date) === year &&
            (!m.letterboxd_rating_at || new Date(m.letterboxd_rating_at).getTime() < staleBefore)
        );
        if (!toCheck.length) return;

        const nowIso = new Date().toISOString();
        const patches = new Map();
        await promisePool(toCheck.map(movie => async () => {
            try {
                const { rating, directors } = await $fetch(`/api/movies/${movie.movie_id}/letterboxd`);
                let patch = null;
                if (rating != null) {
                    patch = { letterboxd_rating: rating, letterboxd_rating_at: nowIso };
                } else if (movie.letterboxd_rating != null) {
                    // Scrape transitoirement raté mais note déjà en base : on la garde et on
                    // repousse le prochain check en rafraîchissant seulement l'horodatage.
                    patch = { letterboxd_rating_at: nowIso };
                }
                // Écrits même si la note manque : les liens, eux, ne périment pas.
                if (directors?.length) patch = { ...patch, letterboxd_directors: directors };
                // Ni note ni liens → on n'horodate pas : nouvelle tentative à la prochaine ouverture.
                if (!patch) return;

                const applied = await patchCalendarRow(client, movie.id, patch);
                if (applied) patches.set(movie.id, applied);
            } catch (e) {
                console.error('Refresh note Letterboxd échoué pour', movie.movie_id, e);
            }
        }), 8);

        if (!patches.size) return;
        movies.value = movies.value.map(m => {
            const patch = patches.get(m.id);
            return patch ? { ...m, ...patch } : m;
        });
    }

    // Ajoute un film « à rattraper » : réutilise la ligne existante si présente (toggle catchup),
    // sinon insère une nouvelle ligne calendar (comme MovieAddForm) avec catchup=true.
    // `year` = année de la vue Listes d'où part l'ajout : persistée en `catchup_year`, elle sert de
    // repli d'année pour les films sans date FR résolue (voir filtre dans Catchup.vue).
    // Retourne l'entrée à intégrer localement (ou null si simple toggle d'un film déjà là).
    const addCatchupMovie = async ({ movieId, media = 'cinema', year = null }) => {
        // `.limit(1)` + repli sur le premier plutôt que `.maybeSingle()` : tolère d'éventuels
        // doublons de `movie_id` sans lever. Enveloppé pour ne jamais casser l'ajout.
        //
        // ⚠️ `.eq('user_id', …)` : sans lui, ce contrôle matche la ligne de **l'autre compte**, et
        // l'`update` qui suit ne touche aucune ligne — sans lever.
        let existing = null;
        try {
            const { data } = await client
                .from('calendar')
                .select('id')
                .eq('movie_id', movieId)
                .eq('user_id', userIdOf(user.value))
                .order('id')
                .limit(1);
            existing = data?.[0] ?? null;
        } catch (e) {
            console.error('Lecture ligne catchup existante échouée:', e);
        }
        const catchup_at = new Date().toISOString();
        if (existing) {
            const { error } = await client
                .from('calendar')
                .update({ catchup: true, catchup_year: year, catchup_at })
                .eq('id', existing.id);
            if (error) { console.error('Toggle catchup (ligne existante) échoué:', error.message); return null; }
            movies.value = movies.value.map(m => m.id === existing.id ? { ...m, catchup: true, catchup_year: year, catchup_at } : m);
            sortMovies(movies.value);
            return null;
        }

        let meta = null;
        try {
            meta = await $fetch(`/api/movies/${movieId}/full`);
        } catch (e) {
            console.error('Métadonnées TMDB indisponibles à l\'ajout catchup, résolution différée:', e);
        }
        // Cf. la note du jumeau dans `nav/MovieAddForm.vue` : `user_id` explicite, pas laissé au
        // `default auth.uid()` de la colonne.
        const row = {
            ...calendarRowFromMeta(meta, { userId: userIdOf(user.value), movieId, media }),
            catchup: true,
            catchup_year: year,
            catchup_at,
        };
        const { data: inserted, error } = await client
            .from('calendar')
            .insert(row)
            .select()
            .single();
        if (error) { console.error('Insert film catchup échoué:', error.message); return null; }

        const entry = { ...row, id: inserted.id };
        // Sans `await` : l'ajout ne doit pas attendre Letterboxd.
        void resolveLetterboxdDirectors(client, entry);
        return entry;
    }

    // Recopie chez moi un film vu dans la liste d'un autre compte. Seul point d'insertion dans
    // `calendar` qui ne paie **aucun** aller-retour réseau : les métadonnées TMDB sont déjà dans sa
    // ligne.
    //
    // Ce qui se recopie et ce qui ne se recopie pas : `_ressources/README-listes-partagees.md` (§3).
    // En deux mots : les faits sur le film oui, son visionnage et ses corrections non.
    const addFromSharedList = async (row) => {
        const movieId = Number(row?.movie_id);
        if (!Number.isFinite(movieId)) return null;

        // Idempotence sur l'état local : `movies` est déjà chargé et fait autorité.
        if (movies.value.some(m => Number(m.movie_id) === movieId)) return null;

        // ⚠️ Même forme que les deux autres points d'insertion. Les colonnes Letterboxd sont posées
        // juste après, par `patchCalendarRow` : les écrire ici obligerait à doubler l'insertion d'un
        // repli maison pour le cas « colonne absente », que le helper porte déjà.
        const payload = {
            user_id: userIdOf(user.value),
            movie_id: movieId,
            media: row.media || 'cinema',
            state: 'unseen',
            title: row.title ?? null,
            poster_path: row.poster_path ?? null,
            // ⚠️ La date **TMDB**, pas la date effective : recopier son override me l'imposerait.
            release_date: row.manual_release_date ? null : (row.release_date ?? null),
            director: row.director ?? null,
            genres: row.genres ?? null,
            countries: row.countries ?? null,
            tmdb_vote: row.tmdb_vote ?? null,
        };

        const { data: inserted, error } = await client
            .from('calendar')
            .insert(payload)
            .select()
            .single();

        if (error) { console.error('Ajout depuis une liste partagée échoué:', error.message); return null; }

        const entry = { ...payload, id: inserted.id, _tmdbReleaseDate: payload.release_date };

        // Note et liens réalisateurs recopiés depuis sa ligne, donc **sans scraper**.
        const extras = {
            ...(row.letterboxd_rating != null ? { letterboxd_rating: row.letterboxd_rating } : {}),
            ...(row.letterboxd_directors?.length ? { letterboxd_directors: row.letterboxd_directors } : {}),
        };

        if (Object.keys(extras).length) {
            try {
                Object.assign(entry, await patchCalendarRow(client, entry.id, extras) ?? {});
            } catch (e) {
                // L'ajout est acquis ; la note se rattrapera au prochain passage en Stats.
                console.error('Note Letterboxd non recopiée pour', movieId, e.message);
            }
        } else {
            // Sa ligne ne les portait pas : on les résout comme ailleurs, sans `await`.
            void resolveLetterboxdDirectors(client, entry);
        }

        return entry;
    }

    // Ajoute un film depuis l'agenda des sorties, avec le média de sa section. La date est celle de
    // `/full` ; à défaut, le jour de l'agenda (`date`), qui peut donc différer d'une date TMDB future.
    // Rend `{ status }` : `added`, `exists` (déjà dans la liste, rapatrié dans `movies` au besoin),
    // `pending` (ajout déjà en cours) ou `failed`.
    const addFromRelease = async ({ movieId, allocineId = null, media, date = null }) => {
        const id = Number(movieId);
        if (!Number.isInteger(id) || id <= 0) return { status: 'failed' };
        if (releaseWritesInFlight.has(id)) return { status: 'pending' };
        // Même règle que `isOwned` : un film des Séances peut n'être connu que par son id Allociné.
        if (movies.value.some(m => Number(m.movie_id) === id || (allocineId && Number(m.allocine_id) === Number(allocineId)))) {
            return { status: 'exists' };
        }

        releaseWritesInFlight.add(id);
        // Métadonnées demandées en parallèle du contrôle de doublon : un aller-retour de moins.
        const metaRequest = $fetch(`/api/movies/${id}/full`);
        metaRequest.catch(() => {});
        try {
            // `movies` peut ne pas être chargé encore : la base tranche le doublon. Une lecture en échec
            // n'autorise pas l'insertion, qui pourrait doubler la ligne.
            const known = Number.isInteger(Number(allocineId)) && Number(allocineId) > 0 ? `,allocine_id.eq.${Number(allocineId)}` : '';
            const { data: existing, error: readError } = await client.from('calendar').select('*')
                .eq('user_id', userIdOf(user.value)).or(`movie_id.eq.${id}${known}`).limit(1);
            if (readError) { console.error('Ajout depuis l\'agenda : contrôle du doublon impossible:', readError.message); return { status: 'failed' }; }
            if (existing?.length) {
                if (!movies.value.some(m => m.id === existing[0].id)) await handleMovieAdded({ detail: { newEntry: existing[0] } });
                return { status: 'exists' };
            }

            // Sans métadonnées, pas d'insertion : le film tomberait sans titre dans « Sans date ».
            const meta = await metaRequest;
            const row = calendarRowFromMeta(meta, { userId: userIdOf(user.value), movieId: id, media });
            if (!row.release_date && isIsoDay(date)) row.release_date = date;
            const { data: inserted, error } = await client.from('calendar').insert(row).select().single();
            if (error) { console.error('Ajout depuis l\'agenda échoué:', error.message); return { status: 'failed' }; }

            const entry = { ...row, id: inserted.id };
            void resolveLetterboxdDirectors(client, entry);
            await handleMovieAdded({ detail: { newEntry: entry } });
            return { status: 'added' };
        } catch (e) {
            console.error('Ajout depuis l\'agenda échoué pour', id, e);
            return { status: 'failed' };
        } finally {
            releaseWritesInFlight.delete(id);
        }
    }

    // Retire de ma liste un film de l'agenda (retrouvé par TMDB, sinon par Allociné), en supprimant la
    // ligne. Rend `{ status }` : `removed`, `locked` (ligne avec historique, cf. `isBlankRow`), `pending`
    // ou `failed`.
    const removeFromRelease = async ({ tmdbId, allocineId }) => {
        const row = movies.value.find(m => Number(m.movie_id) === Number(tmdbId))
            ?? (allocineId ? movies.value.find(m => Number(m.allocine_id) === Number(allocineId)) : null);
        if (!row) return { status: 'failed' };
        if (!isBlankRow(row)) return { status: 'locked' };
        if (releaseWritesInFlight.has(Number(row.movie_id))) return { status: 'pending' };

        releaseWritesInFlight.add(Number(row.movie_id));
        try {
            // `select` : sous RLS, une suppression qui ne touche rien ne lève pas.
            const userId = userIdOf(user.value);
            const { data, error } = await client.from('calendar').delete()
                .eq('id', row.id).eq('user_id', userId).select('id');
            if (error) {
                console.error('Retrait depuis l\'agenda échoué:', error.message);
                return { status: 'failed' };
            }
            // Aucune ligne touchée : déjà supprimée ailleurs (autre onglet), ou refusée. La relecture tranche.
            if (!data?.length) {
                const { data: still, error: readError } = await client.from('calendar').select('id')
                    .eq('id', row.id).eq('user_id', userId).maybeSingle();
                if (readError || still) {
                    console.error('Retrait depuis l\'agenda refusé:', readError?.message ?? 'ligne toujours présente');
                    return { status: 'failed' };
                }
            }
            handleMovieDeleted(row.id);
            return { status: 'removed' };
        } finally {
            releaseWritesInFlight.delete(Number(row.movie_id));
        }
    }

    const handleMovieExists = (event) => event.detail?.movieId

    const handleMovieDeleted = (id) => {
        if (changesDuringLoad.loads) changesDuringLoad.removed.add(id);
        movies.value = movies.value.filter(m => m.id !== id);
        sortMovies(movies.value);
    }

    const handleReleaseDateUpdated = async ({ id, manual_release_date }) => {
        const movie = movies.value.find(m => m.id === id);
        if (!movie) return;
        // Override posé → date manuelle ; override retiré → on retombe sur la date TMDB stockée.
        const release_date = manual_release_date
            ? toLocalIsoDay(manual_release_date)
            : (movie._tmdbReleaseDate || null);
        movies.value = movies.value.map(m =>
            m.id === id ? { ...m, manual_release_date, release_date } : m
        );
        sortMovies(movies.value);
    }

    // Bornes de lecture des événements datés. ⚠️ Lues à chaque réévaluation et non capturées, pour
    // suivre le jour et la semaine — mais elles ne bougent pas d'elles-mêmes tant que la liste ne
    // change pas.
    const eventBounds = () => ({ freshSince: lastWednesday(), today: isoDay(0) })

    // Rubrique « Événements à venir » du rail : les films qui ont une séance événement devant eux —
    // avant-première, séance unique, label de programmation — triés par imminence.
    //
    // ⚠️ Ces films ne sont **pas** forcément `inTheaters`, et c'est tout l'intérêt de la rubrique : une
    // avant-première a lieu *avant* la sortie (cf. `useUpcomingEvents`). Filtrer sur l'état, comme le
    // fait `cinemaNow`, les aurait tous manqués.
    const eventSoon = computed(() => {
        const bounds = eventBounds()
        return movies.value
            .filter(m => hasUpcomingEvent(m, bounds))
            .sort((a, b) => {
                const [ea, eb] = [nextMovieEvent(a, bounds), nextMovieEvent(b, bounds)]
                return String(ea?.date).localeCompare(String(eb?.date))
                    || String(a.title).localeCompare(String(b.title))
            })
    })

    // Films actuellement en salle (rail droit desktop + bande mobile). L'état est tenu à jour par
    // `useInTheatersSync` : ce sont les films qui ont au moins une séance à Paris dans les 7 jours
    // qui viennent, donc exactement ceux que la vue Séances sait montrer.
    //
    // Ceux que la rubrique « Événements à venir » a pris en charge en sortent : les afficher aux deux
    // endroits ferait lire deux fois le même film au même endroit de l'écran, et la version datée est
    // strictement plus informative.
    const cinemaNow = computed(() => {
        const featured = new Set(eventSoon.value.map(m => m.id))
        return movies.value
            .filter(m => m.state === 'inTheaters' && !featured.has(m.id))
            .sort((a, b) => new Date(a.release_date) - new Date(b.release_date))
    })

    // Périmètre de la vue Séances : **les deux rubriques du rail réunies**, celles à événement devant.
    //
    // ⚠️ Et surtout pas `cinemaNow` seul, qui retire les films pris en charge par « Événements à venir »
    // pour ne pas les afficher deux fois : le film ouvrait alors `/seances?film=…` sans y être trouvé,
    // donc ni cadré ni chargé.
    const seanceFilms = computed(() => {
        const out = [...eventSoon.value]
        const seen = new Set(out.map(m => m.id))
        for (const m of cinemaNow.value) if (!seen.has(m.id)) out.push(m)
        return out
    })

    return {
        movies,
        sortedMovies,
        moviesWithoutDate,
        cinemaNow,
        eventSoon,
        seanceFilms,
        eventBounds,
        getMovies,
        sortMovies,
        handleMovieAdded,
        handleMovieExists,
        handleMovieDeleted,
        handleReleaseDateUpdated,
        setCatchup,
        setPrio,
        setState,
        setMedia,
        reconcilePrio,
        promoteReturnedToPrio,
        refreshLetterboxdRatings,
        addCatchupMovie,
        addFromSharedList,
        addFromRelease,
        removeFromRelease,
    }
}
