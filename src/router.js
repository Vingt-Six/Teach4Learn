import { useSyncExternalStore } from 'react'

// Routage minimal basé sur le hash (#/cours/123) : le bouton retour du navigateur
// fonctionne et un rafraîchissement garde la page courante.

function subscribe(callback) {
    window.addEventListener('hashchange', callback)
    return () => window.removeEventListener('hashchange', callback)
}

function getHash() {
    return window.location.hash.slice(1) || '/'
}

export function useRoute() {
    const hash = useSyncExternalStore(subscribe, getHash)
    const [path, query = ''] = hash.split('?')
    const segments = path.split('/').filter(Boolean)
    return { path, segments, query: new URLSearchParams(query) }
}

export function navigate(to) {
    window.location.hash = to
}
