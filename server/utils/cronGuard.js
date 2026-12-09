// Garde des routes planifiées : secret partagé, et fermée par défaut (503 sans secret configuré).
import { createHash, timingSafeEqual } from 'node:crypto';

// Empreintes et non valeurs : `timingSafeEqual` lève sur deux longueurs différentes, ce qui ferait fuiter la longueur.
const digest = (value) => createHash('sha256').update(String(value ?? ''), 'utf8').digest();

const secretMatches = (given, expected) => timingSafeEqual(digest(given), digest(expected));

export const assertCronSecret = (event) => {
    const secret = useRuntimeConfig(event).cronSecret;

    if (!secret) {
        console.error('[cron] NUXT_CRON_SECRET absent — préchauffage désactivé.');
        throw createError({ statusCode: 503, statusMessage: 'Cron not configured' });
    }

    const given = String(getRequestHeader(event, 'authorization') ?? '').replace(/^Bearer\s+/i, '');
    if (!secretMatches(given, secret)) {
        throw createError({ statusCode: 401, statusMessage: 'Unauthorized' });
    }
};
