-- Agenda des sorties. Idempotent, à exécuter dans le SQL editor Supabase.

-- `week` = toujours le mercredi de la semaine ciné (Allociné redirige toute autre date vers lui).
create table if not exists releases_cache (
  week       date        primary key,
  payload    jsonb       not null,
  fetched_at timestamptz not null default now()
);

-- `tmdb_id` null = cherché et introuvable ; ligne absente = jamais cherché.
create table if not exists allocine_tmdb (
  allocine_id bigint      primary key,
  tmdb_id     integer,
  facts       jsonb,
  checked_at  timestamptz not null default now()
);

alter table releases_cache enable row level security;
alter table allocine_tmdb enable row level security;

-- Tout supprimer avant de recréer : une policy permissive oubliée annulerait ce fichier sans bruit.
do $$
declare p record;
begin
  for p in select tablename, policyname from pg_policies where schemaname = 'public' and tablename in ('releases_cache', 'allocine_tmdb')
  loop
    execute format('drop policy %I on %I', p.policyname, p.tablename);
  end loop;
end $$;

-- Aucune policy d'écriture : seul le service-role écrit (cron, et route de rafraîchissement après requireUser).
-- Lecture ouverte à tout compte connecté, approuvé ou non, comme `showtimes_cache` : l'agenda est une donnée
-- publique (Allociné, TMDB) et ne contient rien des comptes.
create policy "releases_cache: lecture authentifiée" on releases_cache
  for select to authenticated using (true);
