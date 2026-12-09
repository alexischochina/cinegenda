// Seul test « animations réduites » côté JS ; `false` au rendu serveur.
export const isReduceMotion = () =>
    typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

// Valeur `behavior` d'un `scrollTo` / `scrollBy` qui respecte la préférence.
export const scrollBehavior = () => (isReduceMotion() ? 'auto' : 'smooth')
