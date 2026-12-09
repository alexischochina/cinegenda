import { parseLocalDate } from './localDate.js'

// Date de sortie exploitable d'un film, ou null si absente/invalide.
//
// **Source unique** du verdict « ce film est-il daté ? » : la section « Sans date » de la timeline,
// l'année de l'URL cible et le classement de la recherche doivent trancher à l'identique.
export function releaseDateOf(m) {
    if (!m?.release_date) return null
    const d = new Date(m.release_date)
    return isNaN(d) ? null : d
}

// Année de sortie effective d'un film, ou null si absente/invalide.
export function yearOfMovie(m) {
    const d = releaseDateOf(m)
    return d === null ? null : d.getFullYear()
}

export const MONTHS_SHORT = ['JAN', 'FÉV', 'MAR', 'AVR', 'MAI', 'JUN', 'JUL', 'AOÛ', 'SEP', 'OCT', 'NOV', 'DÉC']
export const WEEKDAYS_SHORT = ['Dim', 'Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam']

export function dayMonthShort(value) {
    if (value === null || value === undefined || value === '') return ''
    // `YYYY-MM-DD` lu en heure locale : `new Date()` le lirait en UTC, la veille à l'ouest de Greenwich.
    const date = value instanceof Date ? value : (parseLocalDate(value) ?? new Date(value))
    if (isNaN(date)) return ''
    return `${String(date.getDate()).padStart(2, '0')} ${MONTHS_SHORT[date.getMonth()]}`
}

// `Date` (ou chaîne parsable) → `YYYY-MM-DD` **en heure locale**.
//
// ⚠️ Surtout pas `toISOString().slice(0, 10)`, qui convertit en UTC : à l'est de Greenwich, une date
// à minuit local repart la veille.
export function toLocalIsoDay(value) {
    const date = new Date(value)
    if (isNaN(date)) return null
    const month = String(date.getMonth() + 1).padStart(2, '0')
    const day = String(date.getDate()).padStart(2, '0')
    return `${date.getFullYear()}-${month}-${day}`
}

// La date qui fait foi : l'override manuel s'il existe, la date TMDB stockée sinon.
//
// **Source unique** — ma timeline et celle d'un compte partagé doivent ranger un film au même
// endroit, et une seconde écriture le ferait apparaître en mars chez l'un et en avril chez l'autre.
export function effectiveReleaseDate(row) {
    return row?.manual_release_date
        ? toLocalIsoDay(row.manual_release_date)
        : (row?.release_date || null)
}

// La date TMDB d'un film peut-elle encore bouger ? Tout média, sans override manuel, sortie à venir
// ou inconnue, et pas déjà revérifié aujourd'hui (`lastChecked`). Jours en `YYYY-MM-DD` local.
export function needsDateRecheck(movie, today, lastChecked = null) {
    return lastChecked !== today && !movie?.manual_release_date && (!movie?.release_date || movie.release_date > today)
}

// Une valeur d'`<input type="date">` est-elle une date complète, donc enregistrable ?
//
// ⚠️ Chrome émet `change` **à chaque chiffre** du segment année, chaque fois avec une valeur
// complète et valide : taper `1988` produit d'abord `0001-…`, `0019-…`, `0198-…`, et un cinquième
// chiffre donne `19888-…`, que le type `date` de Postgres accepte. D'où les deux bornes.
export function isCompleteDateInput(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
    return Number(value.slice(0, 4)) >= 1000
}
