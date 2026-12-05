import { ALLOWED_ORIGINS } from '../config.js'

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

// Anti-CSRF : en plus du cookie SameSite=Lax, une requête qui modifie des données
// doit venir du site lui-même.
export function checkOrigin(req, res, next) {
    if (SAFE_METHODS.has(req.method)) return next()
    const origin = req.get('origin')
    if (origin ? !ALLOWED_ORIGINS.has(origin) : req.get('sec-fetch-site') === 'cross-site') {
        return res.status(403).json({ error: 'Requête refusée (origine non autorisée).' })
    }
    next()
}

export function requireAuth(req, res, next) {
    if (!req.user) return res.status(401).json({ error: 'Tu dois être connecté.' })
    next()
}

export function requireAdmin(req, res, next) {
    if (!req.user) return res.status(401).json({ error: 'Tu dois être connecté.' })
    if (req.user.role !== 'admin') return res.status(403).json({ error: 'Accès réservé aux administrateurs.' })
    next()
}
