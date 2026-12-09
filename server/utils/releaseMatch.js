// Rapprochement d'un film de l'agenda Allociné avec TMDB. Pur : le réseau vit dans `tmdbReleases.js`.
import { titleSimilarity } from './allocine.js';

export const MATCH_CANDIDATES = 4;
// Sans réalisateur pour trancher, seul un titre quasi identique est accepté.
const TITLE_ONLY_SIMILARITY = 0.8;

const similarityOf = (film, candidate) => Math.max(
    titleSimilarity(film.title, candidate.title),
    titleSimilarity(film.title, candidate.original_title),
    titleSimilarity(film.originalTitle ?? film.title, candidate.original_title),
);

// La similarité ordonne, elle ne filtre pas : certains films n'existent chez TMDB que sous leur titre
// original non latin (« I'm Still Kind of a Daydreamer » → « 女孩白日夢 »).
export const rankTmdbCandidates = (film, results, limit = MATCH_CANDIDATES) => {
    const seen = new Set();
    return (results ?? [])
        .filter(c => Number.isFinite(c?.id) && !seen.has(c.id) && seen.add(c.id))
        .map(c => ({ candidate: c, similarity: similarityOf(film, c) }))
        .sort((a, b) => b.similarity - a.similarity || (b.candidate.popularity ?? 0) - (a.candidate.popularity ?? 0))
        .slice(0, limit);
};

export const isTmdbMatch = (film, { candidate, similarity }, tmdbDirectors) => {
    const wanted = (film.directors ?? []).map(personKey).filter(Boolean);
    if (!wanted.length) return similarity >= TITLE_ONLY_SIMILARITY && Boolean(candidate);
    const known = new Set((tmdbDirectors ?? []).map(personKey));
    return wanted.some(name => known.has(name));
};

// `checked` : candidats classés, chacun avec les réalisateurs lus chez TMDB.
export const pickTmdbMatch = (film, checked) =>
    (checked ?? []).find(entry => isTmdbMatch(film, entry, entry.directors))?.candidate ?? null;
