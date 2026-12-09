// Ligne `calendar` d'un film ajouté, à partir des métadonnées de `/api/movies/:id/full`.
export const calendarRowFromMeta = (meta, { userId, movieId, media = 'cinema' }) => ({
    user_id: userId,
    movie_id: movieId,
    media,
    state: 'unseen',
    title: meta?.title ?? null,
    poster_path: meta?.poster_path ?? null,
    release_date: meta?.release_date ?? null,
    director: meta?.director ?? null,
    genres: meta?.genres ?? null,
    countries: meta?.countries ?? null,
    tmdb_vote: meta?.vote_average ?? null,
})
