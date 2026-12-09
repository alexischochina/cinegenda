# Agenda des sorties — page `/sorties`

## Summary of intent

Une page « Les sorties » qui montre, jour par jour, les **nouveaux films** qui sortent en France :
au cinéma (à leur date de sortie en salle) et en streaming direct sur Netflix, Prime Video et
Disney+ (à leur date de mise en ligne). Les ressorties sont écartées. On y navigue de deux semaines
en arrière à un an devant, on filtre selon sa liste (« Toutes / Pas dans ma liste / Dans ma liste »)
et on ajoute un film à sa liste d'un clic. C'est fini quand la page tourne sur le cache durable
préchauffé par une tâche planifiée, avec des règles pures couvertes par `npm test`, et sans qu'un
visiteur paie l'aller-retour Allociné / TMDB dans le cas courant.

## Related context

- **Goal / issue :** demande d'Alexis du 06/12/2026, maquette `~/Downloads/Les-sorties.html`
  (« Cinégenda », rail + bande de jours + cartes). Cadrage par Claire puis vérification de la piste
  Allociné dans la même conversation.
- **Branch :** `feature/agenda-des-sorties`
- **Décisions validées :**
  | # | Décision |
  |---|----------|
  | Source ciné | Agenda Allociné `/film/agenda/sem-AAAA-MM-JJ/` (autorisé par `robots.txt`, seul `/_/` est interdit) : date, genres, réalisateur et 3 acteurs par film. Rapproché de TMDB pour l'affiche, le statut « dans ma liste » et le lien Letterboxd. |
  | Source streaming | TMDB : sorties numériques FR **directes** (sans sortie salle FR), Netflix / Prime Video / Disney+, à leur date de mise en ligne. Arrivées de catalogue hors périmètre. |
  | Ressorties | Règle pure appliquée au film rapproché de TMDB : écarté s'il a une sortie salle FR antérieure de plus de 30 jours, ou si sa première sortie connue a plus de **48 mois** (calibré au Step 1 — l'agenda Allociné **contient** des reprises, la règle fait le tri). Les films de festival sortis tard restent. |
  | Données | Cache durable en base, préchauffé par une tâche planifiée. Les dates qui bougent sont suivies : un film repoussé change de jour au rafraîchissement suivant. |
  | Fenêtre | De 2 semaines avant le mercredi courant à 1 an après. Ouverture sur le jour de sortie le plus proche, aujourd'hui ou après. |
  | Ajout | « Ajouter » écrit le film avec le média de sa section, en `unseen`. « Dans ta liste » est une pastille inerte, sans retrait possible depuis la page. |
  | Cartes | 3 acteurs affichés, jamais écrits dans `calendar`. Affiche et titre mènent à la fiche Letterboxd. **Affiche = celle de la Timeline / des Listes** : même `poster_path` TMDB, même appel (`language=fr-FR&region=FR`), même rendu `NuxtImg` `w342`. |
  | Film introuvable sur TMDB | **Masqué** pour le moment (pas d'affiche commune, pas d'ajout possible). Compté dans le résumé du cron pour rester visible. |
  | Média à l'ajout | `cinema` pour la section ciné ; celui de la plateforme pour le streaming (`netflix`, `primeVideo`, `disney+`). |
  | URL | `/sorties?jour=AAAA-MM-JJ`, hors `[year]`, nationale (sans ville). |
  | Mobile | Onglet « Sorties » dans la bande, jours défilants, cartes sur une colonne. Seuls les jours avec ≥ 1 sortie sont affichés. |
  | Liste | La revérification TMDB des dates s'étend aux films à venir **en streaming** (plus seulement `cinema`), hors date manuelle. |
- **Mesures déjà faites (06/12/2026, User-Agent `cinegenda/1.0`) :** semaine du 13/01/2027 = 19 films,
  dont des documentaires confidentiels ; aucune reprise repérée sur ~60 films (⚠️ **démenti au
  Step 1** : la semaine du 09/12/2026 en compte 14, cf. « Mesures du Step 1 ») ; pas de rubrique
  « reprises » séparée (404) ; aucun JSON-LD sur la page, donc lecture des cartes HTML. La date d'une
  carte est la **première** date du film (Bulakna : streaming Tënk le 28/09/2026, salle le
  14/01/2027) → c'est la **semaine** de la page qui fait foi, jamais la date de la carte. Densité :
  26 films (sem. du 09/12/2026), 18 (mars), 4 (juin), 1 (sept.), 1 (déc. 2027). Le lointain est creux
  quelle que soit la source. Pas d'agenda streaming chez Allociné (seulement `/mois/` et `/usa/`).
- **Rules pertinentes :**
  - [`.claude/rules/f-a11y-markup.md`](../../.claude/rules/f-a11y-markup.md) — balises de texte,
    `ul[role=list]`, `<button>` pour une action, focus jamais sur `<body>` après un ajout, zone live
    persistante, contraste et focus visible.
  - `CLAUDE.md` : `.eq('user_id', userIdOf(user.value))` sur toute lecture de `calendar`, jamais
    `user.value.id` ; `requireUser` sur toute route qui sort sur le réseau et `rateLimit` sur une
    route de lecture de cache ; une route planifiée se garde par secret partagé et **échoue fermée** ;
    `shared/utils/` reste sans dépendance ; `isMissingSchema` pour une table absente (`PGRST205`).
- **Code existant réutilisé (cf. `f-plan` Step 1.7) :**
  | Comportement | Décision | Code |
  |---|---|---|
  | Bande de jours + flèches + défilement | **Réutilisé**, plus une prop `label` et le recentrage du jour actif | `app/components/seances/DayStrip.vue`, `useHorizontalStrip` |
  | Recentrage d'un élément actif dans une bande | **Réutilisé** (même geste) | `centerActive` de `nav/ViewTabs.vue` |
  | Semaine ciné, dates locales | **Réutilisé** | `shared/utils/cineWeek.js` (`isoDay`, `lastWednesdayDay`) |
  | Rapprochement de titres | **Extrait** (export de `titleSimilarity`) | `server/utils/allocine.js` (`normalizeTitle`, `titleSimilarity`) |
  | Lecture HTML tolérante (découpage sur marqueur) | **Réutilisé** (même approche) | `parseUgcTiles` de `server/utils/ugc.js` |
  | Date FR, réalisateur, genres TMDB | **Réutilisé** | `server/utils/tmdbDates.js`, `/api/movies/[id]/full` |
  | Cache durable + route de lecture + route de rafraîchissement | **Réutilisé** (même découpage) | `server/api/allocine/{showtimes,refresh}.js`, `refreshShowtimes.js` |
  | Garde du cron par secret | **Extrait** en util partagé | `secretMatches` de `server/api/cron/warm.js` |
  | Workflow de préchauffage | **Réutilisé** (même gabarit) | `.github/workflows/warm-showtimes.yml` |
  | Insertion dans `calendar` | **Extrait** (constructeur de ligne pur) | `addCatchupMovie` de `useMovieCalendar.js` |
  | Revérification des dates | **Étendu** | `recheckUpcomingCinema` de `useMovieCalendar.js` |
  | Lien Letterboxd d'un film | **Extrait** (2 copies aujourd'hui) | `MovieListItem.vue:151`, `lists/TopRated.vue:30` |
  | Contrôle segmenté (filtre 3 positions) | **Extrait** en mixin SCSS (2 copies aujourd'hui) | `.seg` de `events/EventFilters.vue`, `seances/SeanceFilters.vue` |
  | Navigation hors année | **Étendu** | `YEARLESS_VIEWS` / `VIEW_BY_ROUTE` de `useCalendarNav.js`, `nav/ViewTabs.vue`, `nav/SideNav.vue` |
  | Affiche TMDB | **Réutilisé** | `NuxtImg` + `image.tmdb.org` comme `MovieListItem.vue` |
  | Liste des films de l'utilisateur | **Réutilisé** | `movies` de `useMovieCalendar`, chargé par `layouts/default.vue` |
  | Lien de tiers dans un `href` | **Réutilisé** | `shared/utils/safeUrl.js` |
  | Parsing de l'agenda, découverte streaming, règle de ressortie, regroupement par jour | **Neuf** | rien d'équivalent |
- **Skills mobilisées (cf. `f-plan` Step 1.5) :** `f-a11y` (Steps 18–19) → `f-visual-test`
  (Step 20) → `f-review` (Step 22).
  Écartées après lecture de leur description, toutes propres au Starter WordPress v5 (helper PHP
  `SVG::g`, `breakpoints.json`, grille `.grid`, mixins `typography-mixins.*`) : `f-use-svg`,
  `f-use-mediaquery`, `f-use-grid`, `f-use-flex`, `f-use-wrapper`, `f-typography-mixins`,
  `f-figma-to-scss` (et pas de Figma : la maquette est un HTML). L'icône existe déjà
  (`app/assets/svg/calendar.svg`).

## Proposed implementation flow

```mermaid
flowchart TD
  S0[0 · Branche] --> S1[1 · Mesures : streaming, rapprochement, ressorties]
  S1 --> S2[2 · SQL : cache + correspondances]
  S1 --> S3[3 · Règles pures partagées]
  S1 --> S5[5 · Lecture de l'agenda Allociné]
  S1 --> S6[6 · Client TMDB : recherche, détails, streaming]
  S4[4 · Export titleSimilarity + choix du candidat] --> S7
  S2 --> S7[7 · Cycle refreshReleases]
  S3 --> S7
  S5 --> S7
  S6 --> S7
  S8[8 · Garde cron extraite] --> S9[9 · Cron + workflow]
  S7 --> S9
  S7 --> S10[10 · Routes visiteur]
  S11[11 · Règles pures côté app] --> S12[12 · useReleases]
  S10 --> S12
  S13[13 · Lien Letterboxd extrait] --> S18
  S14[14 · Mixin segmented] --> S18
  S15[15 · Navigation] --> S19
  S16[16 · addFromRelease] --> S18
  S17[17 · Revérif étendue]
  S12 --> S19
  S18[18 · Composants] --> S19[19 · Page /sorties]
  S19 --> S20[20 · Vérifications]
  S17 --> S20
  S9 --> S20
  S20 --> S21[21 · Docs]
  S21 --> S22[22 · Revue]
```

## Implementation steps

### Step 0 — Créer la branche

- [x] **Todo :** Créer `feature/agenda-des-sorties` depuis `main` à jour.
- **Files :** —
- **Réutilise :** —
- **Acceptance :** `git branch --show-current` rend `feature/agenda-des-sorties`.

### Step 1 — Mesurer avant de coder (streaming, rapprochement, ressorties)

- [x] **Todo :** Avec des scripts jetables dans le scratchpad (jamais dans le projet), mesurer et
  consigner dans ce plan (section « Mesures du Step 1 ») :
  1. **Streaming :** sur une dizaine de vrais titres Netflix / Prime / Disney+ (sortis ces 3 derniers
     mois et annoncés), quelle requête TMDB les retrouve à la bonne date FR : `discover/movie`
     `region=FR&with_release_type=4` sur une plage de dates, et ce que valent les repli (date US
     quand la FR manque, note de la date contre société de production contre `watch/providers`)
     pour nommer la plateforme ;
  2. **Rapprochement Allociné → TMDB :** sur 3 semaines d'agenda (proche, +1 mois, +3 mois), le taux
     de films retrouvés par recherche titre FR puis titre original, et les faux positifs (contrôle
     sur le réalisateur) ;
  3. **Ressorties :** sur les films rapprochés, ce que donnent les deux signaux (sortie salle FR
     antérieure, sortie mondiale > 24 mois). Cas « Jean Cocteau » (production 2024, sortie
     13/01/2027) à garder dans la mesure.
- **Files :** `_ressources/plans/2612061504-agenda-des-sorties.md` (modify : résultats)
- **Réutilise :** clé TMDB de `.env` (`NUXT_API_KEY`, `NUXT_API_BASE_URL`), User-Agent honnête
  `cinegenda/1.0`, volume dérisoire (≤ 10 pages Allociné).
- **Acceptance :** la requête streaming, le seuil de ressortie et le seuil de similarité de titre
  sont choisis **sur des chiffres** et écrits dans le plan. Si la couverture streaming est
  mauvaise, je reviens vers Alexis avant le Step 6.

### Step 2 — Migration SQL : cache des semaines et correspondances

- [x] **Todo :** _(écrit ; exécution par Alexis en attente)_ Écrire `_ressources/sql/2612061504-add-releases-cache.sql`, idempotent :
  `releases_cache` (`week date primary key` = mercredi de la semaine ciné, `payload jsonb` =
  `{ cinema: [], streaming: [], errors: {} }`, `fetched_at timestamptz`) et `allocine_tmdb`
  (`allocine_id bigint primary key`, `tmdb_id integer` nullable = introuvable, `poster_path`,
  `checked_at`, plus les champs dont la règle de ressortie a besoin). RLS : **lecture**
  `authenticated`, **aucune** policy d'écriture (seul le service-role écrit, cron comme route de
  rafraîchissement). Alexis l'exécute dans le SQL editor.
- **Files :** `_ressources/sql/2612061504-add-releases-cache.sql` (create)
- **Réutilise :** forme et commentaires de `2608121539-add-allocine-showtimes.sql`.
- **Rules :** `CLAUDE.md`, la partie `isMissingSchema` : le code doit tolérer la table absente
  (`PGRST205`).
- **Acceptance :** le script se rejoue sans erreur ; un client `anon` ne lit rien ; un compte
  connecté lit mais ne peut pas écrire.

### Step 3 — Règles pures partagées (ressortie, streaming, fenêtre, fraîcheur)

- [x] **Todo :** Créer `shared/utils/releaseRules.js`, sans dépendance :
  - `releaseWeekOf(isoDate)` : le mercredi de la semaine ciné qui contient une date ;
  - `releaseWindowWeeks(today)` : les mercredis de −2 semaines à +52 semaines ;
  - `isReRelease(tmdbFacts, weekDate)` : sortie salle FR antérieure, ou écart de plus de N mois, N
    venant du Step 1 ;
  - `directStreamingRelease(releaseDates, from, to)` : date et plateforme d'une sortie streaming
    directe, ou `null` ;
  - `isReleaseWeekFresh(fetchedAt, week, now)`, avec les TTL **exportés** : semaines proches
    (≤ +8) 12 h, au-delà 3 jours.

  Ajouter la famille de tests correspondante à `scripts/test-seances-rules.mjs`, en-tête compris.
- **Files :** `shared/utils/releaseRules.js` (create), `shared/utils/cineWeek.js` (modify si
  `releaseWeekOf` y a mieux sa place), `scripts/test-seances-rules.mjs` (modify)
- **Réutilise :** `cineWeek.js` (règle du mercredi, `formatDay` midi/minuit).
- **Acceptance :** `npm test` vert, avec les cas limites : changement d'heure, semaine à cheval sur
  deux mois, Jean Cocteau (gardé), film à deux dates salle FR (écarté), Netflix sans date FR.

### Step 4 — Choix du candidat TMDB pour un film Allociné

- [x] **Todo :** Exporter `titleSimilarity` de `server/utils/allocine.js` (sans changer son
  comportement). Écrire une fonction pure `pickTmdbMatch(allocineFilm, candidates)` qui choisit
  parmi les résultats de recherche selon le titre FR ou original, l'année (±1) et le réalisateur
  quand il est connu ; `null` sous le seuil du Step 1. Tests.
- **Files :** `server/utils/allocine.js` (modify : export), `server/utils/releaseMatch.js` (create),
  `scripts/test-seances-rules.mjs` (modify)
- **Réutilise :** `normalizeTitle`, `titleSimilarity`, `MIN_TITLE_SIMILARITY` de `allocine.js`.
- **Acceptance :** tests verts sur homonymes, titre traduit contre titre original, et film absent
  de TMDB (→ `null`).

### Step 5 — Lecture de l'agenda Allociné

- [x] **Todo :** Créer `server/utils/allocineAgenda.js` :
  - `fetchAgendaWeek(week)` : User-Agent honnête, timeout dur, aucune pagination observée ;
  - `parseAgendaCards(html)`, pure, découpée sur le marqueur de carte comme `parseUgcTiles` :
    `allocineId`, titre, titre original, genres, réalisateurs, 3 acteurs, affiche passée par
    `safeUrl`.

  Elle distingue **semaine vide** (titre « Sorties cinéma du … » présent, zéro carte) et **format
  inconnu** (titre absent → `error`, jamais `[]`). Test sur un extrait HTML réduit, écrit dans le
  test lui-même.
- **Files :** `server/utils/allocineAgenda.js` (create), `scripts/test-seances-rules.mjs` (modify)
- **Réutilise :** `USER_AGENT` / `TIMEOUT` et le commentaire `robots.txt` de `allocine.js`,
  `decode` de `ugc.js` (à importer, ou à déplacer dans `exhibitorText.js` s'il n'est pas exporté),
  `safeUrl`.
- **Acceptance :** les 19 films du 13/01/2027 sortent du HTML réel ; un gabarit modifié donne
  `error`, pas une semaine vide.

### Step 6 — Client TMDB : recherche, détails, streaming

- [x] **Todo :** Créer `server/utils/tmdbReleases.js` :
  - `searchTmdbFilm(title, year)` ;
  - `tmdbFacts(id)` : un seul appel `language=fr-FR&region=FR&append_to_response=release_dates,credits`
    — **mêmes paramètres que `/api/movies/[id]/full`**, pour que le `poster_path` soit celui que la
    Timeline stockera à l'ajout —, qui rend `poster_path`, les dates FR et la date mondiale pour `isReRelease`, et le réalisateur ;
  - `discoverStreaming(from, to)` : la requête retenue au Step 1, filtrée par
    `directStreamingRelease`.

  Concurrence bornée par `promisePool`.
- **Files :** `server/utils/tmdbReleases.js` (create)
- **Réutilise :** `resolveFrenchReleaseDate` / `extractDirector` / `extractGenres` de
  `tmdbDates.js`, `server/utils/promisePool.js`, runtime config `apiBaseUrl` / `apiKey`.
- **Acceptance :** sur la semaine du 13/01/2027, la sortie est conforme aux mesures du Step 1.

### Step 7 — Cycle de rafraîchissement d'une semaine (source unique)

- [x] **Todo :** Créer `server/utils/refreshReleases.js` → `refreshReleaseWeek(client, week,
  { freshAt | force })`, qui relit la ligne, décide, rafraîchit puis réécrit. Il enchaîne :
  1. agenda Allociné et streaming TMDB de la semaine ;
  2. rapprochement via `allocine_tmdb`, en ne cherchant que les films inconnus ou vérifiés il y a
     plus de 7 jours ;
  3. retrait des ressorties ;
  4. charge utile normalisée : celle que lit le front, pas le brut. Les films sans `tmdb_id` en sont
     **exclus**, et leur nombre remonte dans `unmatched` ;
  5. upsert.

  ⚠️ Une source en erreur **garde** la moitié précédente : règle pure `mergeWeekPayload(previous,
  fresh)`, testée. Une panne Allociné ne doit jamais vider une semaine.
- **Files :** `server/utils/refreshReleases.js` (create), `shared/utils/releaseRules.js` (modify :
  `mergeWeekPayload`), `scripts/test-seances-rules.mjs` (modify)
- **Réutilise :** forme de `refreshShowtimes.js` (le même cycle relire → décider → rafraîchir →
  réécrire, `refreshed` rendu pour le cron).
- **Acceptance :** un premier passage sur une semaine écrit la ligne ; le second, frais, ne sort
  pas ; un Allociné injoignable laisse le `cinema` précédent intact.

### Step 8 — Extraire la garde du cron

- [x] **Todo :** Déplacer `digest` / `secretMatches` et la séquence 503 / 401 de
  `server/api/cron/warm.js` vers `server/utils/cronGuard.js` (`assertCronSecret(event)`), puis
  brancher `warm.js` dessus **sans changer son comportement**.
- **Files :** `server/utils/cronGuard.js` (create), `server/api/cron/warm.js` (modify)
- **Réutilise :** le code actuel de `warm.js`, à l'identique.
- **Acceptance :** `warm.js` répond toujours 503 sans secret configuré, 401 sur un mauvais secret,
  200 sur le bon (contrôle local par `curl`).

### Step 9 — Route planifiée des sorties et son workflow

- [x] **Todo :** Créer `server/api/cron/releases.js`. Elle reprend les mêmes garanties que
  `warm.js` (`rateLimit`, `assertCronSecret`, client service-role, plafond bruyant, résumé
  journalisé) et sert deux périmètres :
  - `near` : semaines −2 → +8, toutes les 12 h ;
  - `far` : +9 → +52, une fois par jour, découpable par `?weeks=` pour tenir dans la durée d'une
    fonction.

  Workflow `.github/workflows/warm-releases.yml` calqué sur `warm-showtimes.yml`, avec les mêmes
  secrets et un groupe de concurrence distinct. Les cadences sont commentées comme **suivant** les
  TTL du Step 3.
- **Files :** `server/api/cron/releases.js` (create), `.github/workflows/warm-releases.yml` (create)
- **Réutilise :** `warm.js`, `warm-showtimes.yml`, `cronGuard.js`, `refreshReleaseWeek`.
- **Rules :** `CLAUDE.md`, l'exception cron : elle échoue fermée.
- **Acceptance :** un appel local avec le secret remplit les semaines du périmètre. Un premier
  passage `far` complet tient dans les tranches prévues (durée mesurée et notée).

### Step 10 — Routes visiteur : lecture et rafraîchissement

- [x] **Todo :** Créer deux routes :
  - `server/api/releases/index.js` : `GET ?from&to`, `rateLimit`, **jamais** de réseau sortant.
    Elle lit `releases_cache` en une requête et rend `{ weeks, stale }`, ou
    `{ unavailable: true }` si la table manque ;
  - `server/api/releases/refresh.js` : `GET ?week`, `requireUser`, semaine validée **dans la
    fenêtre**, écriture en service-role via `refreshReleaseWeek`.
- **Files :** `server/api/releases/index.js` (create), `server/api/releases/refresh.js` (create)
- **Réutilise :** `server/api/allocine/showtimes.js` (lecture groupée) et `refresh.js` (garde),
  `isMissingSchema`.
- **Acceptance :** sans session, `refresh` répond 401 ; une semaine hors fenêtre répond 400 ; la
  lecture ne déclenche aucun appel Allociné ni TMDB (vérifié dans les logs).

### Step 11 — Règles pures côté app

- [x] **Todo :** Créer `app/utils/releases.js` :
  - `releaseDays(weeks)` : aplatit par jour et **dédoublonne** un film présent dans deux semaines
    (film repoussé, deux semaines rafraîchies à des moments différents). La semaine relevée le plus
    récemment l'emporte ;
  - `ownership(film, movies)` : par `tmdb_id`, sinon par `allocine_id` déjà connu de `calendar` ;
  - `filterByList(films, mode, owned)` et `emptyMessage(...)` : les 3 messages de la maquette ;
  - `initialDay(days, today, wanted)` : `?jour=` valide, sinon le jour le plus proche, aujourd'hui
    ou après ;
  - `currentWeekDay(days, today)` : pour « Revenir à cette semaine » ;
  - `toStripDays(days)` : au format de `SeancesDayStrip`.

  Tests.
- **Files :** `app/utils/releases.js` (create), `scripts/test-seances-rules.mjs` (modify)
- **Réutilise :** `cineWeek.js`, le format de jour de `useSeanceDays` (`dow`, `dd`, `month`).
- **Acceptance :** `npm test` vert, y compris pour le doublon de semaines, un `?jour=` invalide ou
  passé, une fenêtre vide.

### Step 12 — Composable `useReleases`

- [x] **Todo :** Créer `app/composables/useReleases.js`. Il lit la fenêtre en une requête, puis
  rafraîchit les semaines `stale` : d'abord celle du jour choisi, puis les autres en fond, deux à la
  fois. Il expose `days`, `loading`, `unavailable` et `refreshing`. L'état est en `useState` pour
  survivre à un aller-retour entre onglets.
- **Files :** `app/composables/useReleases.js` (create)
- **Réutilise :** schéma de `useShowtimes` (lecture groupée puis éventail de rafraîchissements),
  sans son instantané L0 : rien ne le justifie ici.
- **Acceptance :** cache chaud → 1 seule requête réseau à l'ouverture ; cache froid → la semaine
  affichée arrive en premier.

### Step 13 — Extraire le lien Letterboxd d'un film

- [x] **Todo :** Ajouter `letterboxdFilmUrl(movieId)` à `app/utils/movieHelpers.js` et remplacer
  les deux copies, **sans changement de rendu**.
- **Files :** `app/utils/movieHelpers.js`, `app/components/MovieListItem.vue`,
  `app/components/lists/TopRated.vue` (modify)
- **Réutilise :** l'URL `https://letterboxd.com/tmdb/{id}/` existante.
- **Acceptance :** `grep -rn "letterboxd.com/tmdb" app` ne rend plus que `movieHelpers.js`.

### Step 14 — Extraire le contrôle segmenté en mixin

- [x] **Todo :** Écrire un `@mixin segmented()` dans `app/assets/styles/_functions.scss` à partir
  du `.seg` de `EventFilters.vue` et `SeanceFilters.vue`, puis brancher les deux dessus. Le markup
  ne change pas, et le visuel non plus.
- **Files :** `app/assets/styles/_functions.scss`, `app/components/events/EventFilters.vue`,
  `app/components/seances/SeanceFilters.vue` (modify)
- **Réutilise :** les deux `.seg` existants (à comparer avant de fusionner : s'ils divergent, je
  le signale au lieu de choisir).
- **Acceptance :** captures avant / après identiques sur `/seances` et `/evenements` (comparaison
  pixel du Step 20).

### Step 15 — Navigation : groupe « Découvrir »

- [x] **Todo :**
  - `useCalendarNav.js` : ajouter `releases: '/sorties'` à `YEARLESS_VIEWS` et la route `sorties`
    à `VIEW_BY_ROUTE`. Introduire une famille **ville** explicite (`isCityView` : `seances`,
    `events`), pour que `/sorties`, hors année mais hors ville, n'affiche pas les cinémas favoris
    dans le rail ;
  - `SideNav.vue` : passer sur `isCityView` ;
  - `ViewTabs.vue` : nouveau groupe « Découvrir », onglet `calendar` avec le libellé « Les sorties »
    sur le rail et « Sorties » sur la bande mobile.
- **Files :** `app/composables/useCalendarNav.js`, `app/components/nav/SideNav.vue`,
  `app/components/nav/ViewTabs.vue` (modify)
- **Réutilise :** la partition existante (source unique `YEARLESS_VIEWS`), `centerActive`.
- **Acceptance :** depuis `/sorties`, choisir une année ramène sur sa timeline ; le rail n'affiche
  ni années ni favoris ; l'onglet est actif (`aria-current="page"`) et recentré sur mobile.

### Step 16 — Insertion depuis l'agenda : `addFromRelease`

- [x] **Todo :**
  - Extraire de `addCatchupMovie` un constructeur pur `calendarRowFromMeta(meta, { userId,
    movieId, media })`, dans `app/utils/`, et l'y rebrancher ;
  - Ajouter `addFromRelease({ movieId, media })` à `useMovieCalendar`. Il est idempotent sur
    `movies`, passe par `/api/movies/:id/full` (même date TMDB que la revérification, donc pas de
    divergence), insère avec `user_id: userIdOf(user.value)`, déclenche
    `resolveLetterboxdDirectors` sans `await` et ajoute l'entrée à `movies` ;
  - Média : `cinema` pour la section ciné, celui de la plateforme pour le streaming (`netflix`,
    `primeVideo`, `disney+`, déjà connus de `MovieListItem`).
- **Files :** `app/utils/calendarRow.js` (create), `app/composables/useMovieCalendar.js` (modify),
  `scripts/test-seances-rules.mjs` (modify)
- **Réutilise :** `addCatchupMovie` et `addFromSharedList` (forme, idempotence, Letterboxd).
- **Rules :** `CLAUDE.md` : `userIdOf`, jamais `user.value.id`.
- **Acceptance :** un ajout apparaît aussitôt dans la timeline à la date TMDB ; un second clic ne
  crée pas de doublon ; `addCatchupMovie` se comporte comme avant.

### Step 17 — Étendre la revérification des dates au streaming

- [x] **Todo :** Remplacer le filtre `m.media === 'cinema'` de `recheckUpcomingCinema` par une
  règle pure `needsDateRecheck(movie, today)` : tout média, sans `manual_release_date`, avec une
  date future ou absente. Renommer la fonction `recheckUpcomingReleases` et mettre à jour ses
  appelants. Tests.
- **Files :** `app/composables/useMovieCalendar.js`, `app/utils/movieDate.js` (modify),
  `scripts/test-seances-rules.mjs` (modify)
- **Réutilise :** le corps existant de la revérification (patchs groupés, un seul re-rendu).
- **Acceptance :** un film `netflix` à venir sans date manuelle est revérifié ; un film déjà sorti
  ne l'est pas ; `applyAutoInTheaters` reste réservé au cinéma.

### Step 18 — Composants de la page

- [x] **Todo :**
  - `SeancesDayStrip` : prop `label` (défaut inchangé, « Choisir le jour ») et recentrage du jour
    actif quand il change, comme `centerActive` ;
  - `releases/ReleaseCard.vue` : affiche TMDB rendue exactement comme `MovieListItem.vue`
    (`NuxtImg`, `image.tmdb.org/t/p/w342`), titre et affiche liés à Letterboxd, étiquette « Sur Netflix » et genres,
    « De … » / « Avec … ». Action « Ajouter » en `<button>` ; une fois ajouté, pastille inerte
    « Dans ta liste » : le focus y est déplacé (`tabindex="-1"`) et l'ajout est annoncé dans la zone
    live de la page ;
  - `releases/ReleaseFilters.vue` : les 3 positions sur le mixin `segmented()`.
- **Files :** `app/components/seances/DayStrip.vue` (modify),
  `app/components/releases/ReleaseCard.vue`, `app/components/releases/ReleaseFilters.vue` (create)
- **Réutilise :** `SeancesDayStrip`, `letterboxdFilmUrl`, `safeUrl`, `Svg` (`add`, `check`),
  `NuxtImg` comme `MovieListItem`, les variables de `_variables.scss` (aucune couleur en dur).
- **Skill :** `f-a11y`
- **Rules :** `.claude/rules/f-a11y-markup.md`
- **Acceptance :** chaque carte est un `li` d'une `ul[role=list]` ; le titre est un `h3` sous le
  `h2` de section ; les noms accessibles suivent la maquette (« Ajouter X à ma liste (Netflix) ») ;
  le focus est visible partout ; `/seances` est inchangé.

### Step 19 — Page `/sorties`

- [x] **Todo :** Créer `app/pages/sorties.vue` avec :
  - `middleware: ['auth']`, titre « Les sorties », `h1` et bouton « Revenir à cette semaine » ;
  - la bande de jours, les filtres, puis les sections « Au cinéma » / « En streaming » (`h2`), sur
    une grille `minmax(min(44rem, 100%), 1fr)` ;
  - les 3 messages vides, un état « agenda pas encore disponible » (table absente ou cache vide)
    et un état de chargement ;
  - `?jour=` synchronisé par `router.replace`, sans entrée d'historique par clic ;
  - une zone live persistante.
- **Files :** `app/pages/sorties.vue` (create)
- **Réutilise :** structure de `pages/seances.vue` (lecture de `?jour` au montage, `replace`),
  `useReleases`, `releases.js`, `addFromRelease`.
- **Skill :** `f-a11y`
- **Rules :** `.claude/rules/f-a11y-markup.md`
- **Acceptance :** `/sorties?jour=2027-01-13` ouvre ce jour ; un `?jour` invalide ouvre le jour le
  plus proche ; « Pas dans ma liste » masque les films déjà ajoutés ; un ajout fait passer la carte
  en « Dans ta liste » sans recharger la page.

### Step 20 — Vérifications

- [x] **Todo :** _(fait, sauf le parcours réel : il attend la migration du Step 2 et une session —
  à refaire par Alexis)_
  - `npm test` ;
  - compilation des SFC sans serveur (`@vue/compiler-sfc` + `sass`) ;
  - test visuel et a11y à 1440 / 1024 / 768 / 375 avec axe, via une page d'aperçu **temporaire**
    (vrais composants, fausses données) **supprimée ensuite** ;
  - comparaison pixel avant / après de `/seances` et `/evenements` pour les Steps 14 et 18 ;
  - parcours réel sur le serveur de dev d'Alexis (pas le mien) : ouverture, choix d'un jour,
    filtre, ajout.
- **Files :** `app/pages/<apercu-temporaire>.vue` (create puis delete), captures dans le scratchpad
- **Réutilise :** script du skill copié et patché dans le scratchpad (`channel: 'chrome'`,
  `headless: true`, `try/finally`), dépendances de `~/.cache/fcinq-visual-test`.
- **Skill :** `f-visual-test`
- **Acceptance :** tests verts, axe sans violation sérieuse, aucune différence pixel sur les écrans
  existants. La page d'aperçu n'existe plus.

### Step 21 — Documentation

- [x] **Todo :** _(et le commentaire de `NUXT_CRON_SECRET` dans `.env.example`, qui ne nommait que
  le préchauffage des séances)_
  - Écrire `_ressources/README-sorties.md` : sources et leur légitimité (`robots.txt`), forme du
    cache, cadences contre TTL, rapprochement, règle de ressortie, mesures du Step 1, pièges ;
  - Mettre à jour `CLAUDE.md` : section dédiée, *Key pages*, liste de `npm test`, nouveau workflow
    (mêmes secrets) ;
  - Corriger l'accent indiqué dans *Styling* (`#FF3D77`, plus `#ec008b`).
- **Files :** `_ressources/README-sorties.md` (create), `CLAUDE.md` (modify)
- **Réutilise :** structure de `README-seances.md` et `README-listes-prio-cine.md`.
- **Acceptance :** un lecteur sans contexte sait ajouter une plateforme, changer une cadence et
  retrouver pourquoi un film est absent.

### Step 22 — Revue du diff

- [x] **Todo :** _(revue faite : 5 défauts de comportement ouverts, corrections en attente du go d'Alexis)_ Passer le diff de la branche en revue. Points à contrôler en priorité : les
  filtres `user_id`, les gardes réseau, la tolérance à la table absente et `payloadFor` contre
  `livePayloadFor` si un instantané s'est glissé. Laisser Alexis relire avant `/f-commit`.
- **Files :** —
- **Réutilise :** —
- **Skill :** `f-review`
- **Acceptance :** rapport sans point bloquant ouvert.

## Dependencies and ordering

- Le Step 1 conditionne les Steps 3, 4, 5 et 6 : les seuils et la requête streaming en sortent.
  Une couverture streaming insuffisante arrête le plan et me ramène vers Alexis.
- Le Step 2 (exécuté par Alexis) doit être passé avant les essais réels des Steps 7, 9 et 10. Le
  code, lui, tolère son absence.
- Les extractions (Steps 8, 13, 14, la prop de `DayStrip` au Step 18, le constructeur du Step 16)
  se font **avant** leur premier usage et sans changement de comportement de l'existant. Le
  Step 20 le vérifie.
- Le Step 9 suit le Step 7 (`refreshReleaseWeek`) et le Step 8 (garde).
- Le Step 19 suit les Steps 11, 12, 15, 16 et 18.
- Je n'enchaîne aucun commit : Alexis relit, puis `/f-commit`.

## Risks and unknowns

| Risk / unknown | Mitigation |
|----------------|------------|
| Allociné change le gabarit de l'agenda | `parseAgendaCards` distingue semaine vide et format inconnu ; `mergeWeekPayload` garde la dernière version connue ; le résumé du cron le rend visible. |
| Volume et politesse envers Allociné | ~11 pages / 12 h (`near`) + ~44 / jour (`far`), concurrence 2, User-Agent honnête, timeout dur ; zone autorisée par `robots.txt` (vérifié le 06/12/2026). |
| Mauvais rapprochement Allociné → TMDB (homonymes, titres traduits) | Seuil et contrôle par réalisateur calibrés au Step 1 ; correspondance mémorisée ; film introuvable **masqué** et compté (`unmatched`) dans le résumé du cron et la réponse de refresh. |
| Couverture streaming TMDB incomplète (petits titres, date FR manquante) | Mesurée au Step 1, repli sur la date US des originaux si la mesure le justifie ; limite documentée. |
| Date Allociné ≠ date TMDB pour un film déjà dans la liste | La liste garde la date TMDB (revérification) ; l'écart est documenté. À reconsidérer seulement s'il se voit souvent. |
| Faux positif « ressortie » (festival ancien) | Signal « sortie salle FR antérieure » prioritaire ; seuil d'âge calibré ; cas Jean Cocteau en test. |
| Lointain clairsemé (1 film/semaine en sept.–déc. 2027) | Attendu, quelle que soit la source ; la bande n'affiche que les jours avec sorties. |
| Premier passage `far` trop long pour une fonction | Découpage `?weeks=` ; correspondances mémorisées → les passages suivants ne refont que les nouveautés. |
| Workflow désactivé après 60 jours sans activité | Déjà vrai pour les séances ; les routes visiteur rafraîchissent les semaines `stale` en repli. |
| Extractions qui touchent des écrans livrés (`DayStrip`, `.seg`, lien Letterboxd, `addCatchupMovie`) | Comportement inchangé par construction, comparaison pixel et `npm test` au Step 20. |
| Charge utile d'un an (~500 films, ~175 Ko brut) | Compression déjà active ; si ça pèse, découpage par trimestre. |

## Questions ouvertes

Aucune — tranchées le 06/12/2026 (film introuvable masqué, média de la plateforme à l'ajout).

## Mesures du Step 1

Mesuré le 06/12/2026 (scripts jetables dans le scratchpad, ~10 pages Allociné, ~600 appels TMDB).

**1. Rapprochement Allociné → TMDB** — 3 semaines (09/12/2026, 13/01/2027, 03/03/2027), 63 films.
- Recherche `search/movie` (titre FR puis titre original, `language=fr-FR`, 5 premiers résultats de
  chacune), classement par similarité de titre puis popularité, **confirmation par le réalisateur**
  sur les 4 meilleurs (`append_to_response=credits,release_dates`).
- **58 / 63 rapprochés (92 %), tous confirmés par le réalisateur, zéro faux positif.** Introuvables :
  2 films récents à titre original non latin (réalisateur absent ou écrit autrement chez TMDB),
  1 absent de TMDB, 1 captation de la Comédie-Française, 1 reprise soviétique.
- ⚠️ La similarité de titre **ne peut pas** être un filtre : `I'm Still Kind of a Daydreamer` n'existe
  chez TMDB que sous `女孩白日夢`. Elle ne sert qu'à **ordonner** les candidats ; c'est le réalisateur
  qui décide. Sans réalisateur côté Allociné : similarité ≥ 0,8 exigée.
- ⚠️ L'année ne peut pas filtrer non plus : `search/movie?region=FR` rend la date **française**
  (La La Land → 2017), et une reprise doit être **rapprochée** pour être reconnue comme telle.
- Coût : 153 appels pour 63 films (~2,4 par film), une seule fois grâce à `allocine_tmdb`.
- Affiche : 8 nouveautés sur 44 n'ont pas encore d'affiche TMDB → même repli visuel que la Timeline.
- Dates : TMDB et Allociné divergent parfois (Le Faux Soir : 13/01 chez Allociné, 27/01 chez TMDB ;
  Elsinore : 03/03 contre 10/03).

**2. Ressorties — ⚠️ l'agenda Allociné en contient, contrairement à ce que laissait penser le premier
échantillon.** La semaine du 09/12/2026 porte La La Land, Casino Royale, une rétrospective Carax,
deux films indiens des années 1990-2000, une captation d'opéra. La règle n'est donc pas un filet : elle
fait le tri.
- Règle retenue : **ressortie** si une date de sortie salle FR (type 2 ou 3) précède la semaine de
  plus de **30 jours** (tolérance aux dates TMDB approximatives), **ou** si la première sortie connue
  (types 1 à 3, tous pays) a plus de **48 mois**.
- Résultat : **14 / 14 reprises écartées, 0 nouveauté écartée.** La nouveauté la plus ancienne vue a
  28 mois (Jean Cocteau, Venise 2024) ; la reprise la plus récente par l'âge, 74 mois. Le seuil de
  24 mois prévu au plan aurait écarté Jean Cocteau : il passe à 48.
- Un film sans aucune date chez TMDB (Gaza Year Zero) est traité comme une nouveauté.
- Les festivals (type 1) ne comptent **jamais** comme sortie salle antérieure : 25 nouveautés sur 44 en
  ont une.

**3. Streaming** — vérité terrain : les 131 films disponibles en abonnement FR sur Netflix / Prime
Video / Disney+ et sortis entre le 01/09 et le 06/12/2026 (`with_watch_providers`).
- Seuls ~40 % ont une date numérique **FR** (type 4) avec la plateforme en note. Les originaux Netflix
  sans entrée FR ont presque tous une date **US** type 4 notée « Netflix » — Netflix sortant ses films
  partout le même jour, cette date vaut pour la France.
- Règle retenue (`directStreamingRelease`) : aucune sortie salle FR (type 2 ou 3) ; puis date FR type 4
  dont la note nomme Netflix, Prime Video ou Disney+ ; à défaut, date **US** type 4 notée exactement
  « Netflix ». Pas de repli US pour Prime Video et Disney+ : catalogues régionaux, et les notes US
  mélangent (« Prime Video and iTunes », « Amazon » en location).
- Couverture estimée : ~85 % de la vérité terrain ; le reste n'a de date nulle part (surtout des
  films indiens de catalogue).
- Candidats : `discover/movie` type 4, `region=FR` **et** `region=US`, sur la semaine. Volume : 28 à 54
  (FR) + 106 à 132 (US) par semaine → ~175 lectures de `release_dates`, ~20 films gardés en fin
  novembre. Le type 6 (télé) est exclu : il ramène TF1.
- Notes rencontrées : `Netflix`, `Prime Video`, `Prime vidéo`, `Disney+`, et beaucoup de vides.

**4. Allociné**
- Une date qui n'est pas un mercredi est redirigée (301) vers le mercredi de sa semaine. Le `h1`
  (« Agenda cinéma : Films du 24 novembre 2027 ») porte la date : on vérifie qu'elle correspond à la
  semaine demandée, sinon la lecture est rejetée.
- Aucun JSON-LD ; cartes découpées sur `<div class="card entity-card`, identifiant dans le lien
  `fichefilm_gen_cfilm=`, personnes et genres dans des `span … dark-grey-link`.

## Handoff to implementation

- **Plan file :** `_ressources/plans/2612061504-agenda-des-sorties.md`
- **First todo :** Step 0 — Créer la branche, puis Step 1 — Mesurer avant de coder
- **Out of scope :** retrait d'un film depuis l'agenda ; arrivées de catalogue sur les
  plateformes ; Canal+, Apple TV+ et Max ; séries ; agenda par ville ; notifications ; refonte des
  trois autres points d'insertion de `calendar`.

**Next action :** Work implementation steps in order, checking off each `- [ ]` as completed.
