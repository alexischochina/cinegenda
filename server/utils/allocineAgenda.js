// Agenda des sorties Allociné, une page par semaine ciné. `/film/agenda/` est autorisé par leur
// `robots.txt` (seul `/_/` est interdit). Pas de JSON-LD sur ces pages : découpage sur le marqueur de
// carte, comme `parseUgcTiles`. Titre ou cartes illisibles → erreur `format` ; une semaine qui se vide
// d'un coup est en plus refusée par `refreshReleaseWeek`.
import { decodeEntities } from './exhibitorText.js';

const ALLOCINE_ORIGIN = 'https://www.allocine.fr';
// Honnête, jamais une chaîne de navigateur — cf. `allocine.js`.
const USER_AGENT = 'cinegenda/1.0';
const TIMEOUT = 8000;
const CAST_SIZE = 3;

const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

// « Agenda cinéma : Films du 1 décembre 2027 » → '2027-12-01'. Sert de preuve qu'on lit la bonne semaine :
// Allociné redirige toute date vers le mercredi de sa semaine.
const headingWeek = (html) => {
    const heading = /<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(html);
    const text = decodeEntities(heading?.[1] ?? '').toLowerCase();
    const found = /agenda cinéma\s*:\s*films du (\d{1,2})(?:er)? (\S+) (\d{4})/.exec(text);
    if (!found) return null;
    const month = MONTHS.indexOf(found[2]);
    if (month < 0) return null;
    return `${found[3]}-${String(month + 1).padStart(2, '0')}-${found[1].padStart(2, '0')}`;
};

const bodyItem = (card, cls) => new RegExp(`class="meta-body-item ${cls}[^"]*"[^>]*>([\\s\\S]*?)</div>`).exec(card)?.[1] ?? '';

const linkedNames = (html) => [...html.matchAll(/class="[^"]*dark-grey-link[^"]*"[^>]*>([^<]+)</g)]
    .map(m => decodeEntities(m[1]))
    .filter(Boolean);

// `{ films }` ou `{ error }` : `format` (gabarit inconnu), `week` (Allociné a servi une autre semaine).
export const parseAgendaCards = (html, week = null) => {
    const page = String(html ?? '');
    const shown = headingWeek(page);
    if (!shown) return { error: 'format' };
    if (week && shown !== week) return { error: 'week' };

    const films = [];
    const seen = new Set();
    // Attributs lus un par un : leur ordre dans la balise n'est pas un contrat.
    const cards = page.split(/<div class="(?:[^"]*\s)?entity-card(?=[\s"])[^"]*"/).slice(1);
    for (const card of cards) {
        const tag = /<a\b[^>]*\bmeta-title-link\b[^>]*>([^<]+)</.exec(card);
        const id = tag && /href="\/film\/fichefilm_gen_cfilm=(\d+)\.html"/.exec(tag[0]);
        if (!id || seen.has(id[1])) continue;
        seen.add(id[1]);
        const original = /Titre original\s*<\/span>\s*<span[^>]*>([^<]+)</.exec(card);
        films.push({
            allocineId: Number(id[1]),
            title: decodeEntities(tag[1]),
            originalTitle: original ? decodeEntities(original[1]) : null,
            genres: linkedNames(bodyItem(card, 'meta-body-info')),
            directors: linkedNames(bodyItem(card, 'meta-body-direction')),
            cast: linkedNames(bodyItem(card, 'meta-body-actor')).slice(0, CAST_SIZE),
        });
    }
    // Des liens de film présents mais aucun lisible : le gabarit a changé, pas la semaine.
    if (!films.length && page.includes('meta-title-link')) return { error: 'format' };
    return { films };
};

export const fetchAgendaWeek = async (week) => {
    const url = `${ALLOCINE_ORIGIN}/film/agenda/sem-${week}/`;
    try {
        const html = await $fetch(url, {
            headers: { 'User-Agent': USER_AGENT },
            signal: AbortSignal.timeout(TIMEOUT),
            responseType: 'text',
        });
        return parseAgendaCards(html, week);
    } catch (e) {
        console.error('[agenda] Page injoignable', url, e?.message ?? e);
        return { error: 'unreachable' };
    }
};
