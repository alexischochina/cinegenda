# Déploiement

## Mode : Vercel, automatique

Aucun tag, aucune commande : le projet Vercel est branché sur le dépôt GitHub, et c'est le push qui
déploie.

| Cible | Déclencheur | Environnement GitHub | Adresse |
|---|---|---|---|
| Preprod (recette) | push sur une branche autre que `main` | `Preview` | URL de preview générée par Vercel, affichée dans la PR |
| Prod | push (ou merge de PR) sur `main` | `Production` | https://cinegenda.alexis-chochina.fr — chaque build a aussi son URL `cine-calendar-<hash>-alexis-projects-fdbda265.vercel.app` |

- Région : `fra1` (`vercel.json`).
- Le déploiement GitHub est créé par `vercel[bot]` : c'est lui la trace, rien à créer à la main.
- `main` reflète toujours la prod. Ne jamais y pousser ce qui n'est pas prêt à sortir.

## Écarts à `f-release-strategy`

- **Pas de tags `vX.Y.Z` ni `-rc`** : exception « front sur plateforme à previews » de la règle. La
  recette est la preview Vercel de la branche, et la prod suit le **merge sur `main`**, pas un tag.
- **`main` n'est pas protégée** : projet perso, les correctifs courts y sont poussés directement et
  partent en prod sans preview. Les chantiers passent par une branche et une PR.
- **`/f-deploy` ne lance rien** : il vérifie les garde-fous, puis suit le déploiement Vercel du commit
  (`gh api repos/alexischochina/cinegenda/commits/<sha>/status`, contexte `Vercel`).
- Une mise en prod se fait donc en **mergeant la PR recettée**, pas en relançant un déploiement.

## Variables à poser sur Vercel

Celles de `.env.example`, en particulier, pour la prod :

- `NUXT_SUPABASE_SECRET_KEY` : requise par le préchauffage et l'agenda des sorties (cf. `CLAUDE.md`).
- `NUXT_CRON_SECRET` : vide = routes `/api/cron/*` en 503 ; même valeur que le secret GitHub `CRON_SECRET`.
- `NUXT_PUBLIC_SITE_URL` : sert au lien de réinitialisation du mot de passe ; vide, il est faux en prod.

Côté GitHub (Settings → Secrets and variables → Actions), pour les crons `warm-showtimes.yml` et
`warm-releases.yml` : variable `SITE_URL`, secret `CRON_SECRET`, et secret optionnel
`VERCEL_AUTOMATION_BYPASS_SECRET` si la Deployment Protection intercepte l'URL.

## Après un déploiement en prod

1. Statut `Vercel` du commit en `success` (ou déploiement `Production` en `success`).
2. La timeline s'ouvre sur l'année courante, sans décalage ; dans la console, le shell ne doit pas déborder :
   `(s => s.scrollHeight - s.clientHeight)(document.querySelector('.timeline-shell'))` → `0`.
3. Si des routes serveur ont changé : déclencher à la main `Préchauffage des séances` (`workflow_dispatch`)
   et vérifier qu'il répond en JSON, pas en page d'authentification Vercel.

Aucun cache de pages à vider : Vercel invalide à chaque déploiement.
