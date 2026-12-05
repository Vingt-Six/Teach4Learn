import crypto from 'node:crypto'
import { rateLimit, ipKeyGenerator } from 'express-rate-limit'
import { LIMITS } from './config.js'
import { db, save } from './db.js'
import { normalizeEmail } from './users.js'

const MINUTE = 60 * 1000

export const LOGIN_LIMIT_MESSAGE = 'Trop de tentatives de connexion. Réessaie dans 15 minutes.'

function limiter({ windowMs, limit, message, ...options }) {
    return rateLimit({
        windowMs,
        limit,
        standardHeaders: 'draft-8',
        legacyHeaders: false,
        message: { error: message },
        ...options,
    })
}

// L'email n'apparaît pas en clair dans les clés gardées en mémoire
const emailKey = (email) => crypto.createHash('sha256').update(normalizeEmail(email)).digest('hex').slice(0, 16)

export const apiLimiter = limiter({
    windowMs: 15 * MINUTE,
    limit: LIMITS.api,
    message: 'Trop de requêtes, réessaie dans quelques minutes.',
})

// Seuls les échecs comptent : un utilisateur légitime n'est pas bloqué
export const loginLimiter = limiter({
    windowMs: 15 * MINUTE,
    limit: LIMITS.login,
    skipSuccessfulRequests: true,
    keyGenerator: (req) => `${ipKeyGenerator(req.ip)}|${emailKey(req.body?.email)}`,
    // Un appareil de confiance pour ce compte n'est pas freiné par les limites liées au compte
    skip: (req) => req.trustedDevice === true,
    message: LOGIN_LIMIT_MESSAGE,
})

// Par IP seule, tous emails confondus (essais d'un même mot de passe sur beaucoup de comptes)
export const loginIpLimiter = limiter({
    windowMs: 15 * MINUTE,
    limit: LIMITS.loginIp,
    skipSuccessfulRequests: true,
    message: LOGIN_LIMIT_MESSAGE,
})

// Utilisable aussi depuis le retour Google : on lui demande alors de ne pas répondre
// lui-même (req.softRateLimit) mais de marquer la requête (req.rateLimited).
export const registerLimiter = limiter({
    windowMs: 60 * MINUTE,
    limit: LIMITS.register,
    message: "Trop d'inscriptions depuis cet appareil. Réessaie plus tard.",
    handler: (req, res, next, options) => {
        if (req.softRateLimit) {
            req.rateLimited = true
            return next()
        }
        res.status(options.statusCode).json(options.message)
    },
})

export function checkLimiter(middleware, req, res) {
    req.softRateLimit = true
    req.rateLimited = false
    return new Promise((resolve, reject) => middleware(req, res, (err) => (err ? reject(err) : resolve(!req.rateLimited))))
}

export const googleStartLimiter = limiter({
    windowMs: 15 * MINUTE,
    limit: LIMITS.googleStart,
    message: 'Trop de tentatives de connexion avec Google. Réessaie dans quelques minutes.',
})

// Vérifications de mot de passe depuis « Mon compte » (changement, suppression, Google)
export const passwordCheckLimiter = limiter({
    windowMs: 15 * MINUTE,
    limit: LIMITS.login,
    skipSuccessfulRequests: true,
    keyGenerator: (req) => `user:${req.user.id}`,
    message: 'Trop de tentatives. Réessaie dans 15 minutes.',
})

export const uploadLimiter = limiter({
    windowMs: 60 * MINUTE,
    limit: LIMITS.uploadsPerHour,
    keyGenerator: (req) => `user:${req.user.id}`,
    message: "Tu as importé beaucoup de cours en peu de temps. Réessaie dans un moment.",
})

// Protège les crédits de l'API Claude : quota de générations par utilisateur…
// (quota réduit pour les comptes de moins de 24 h : limite l'intérêt de créer des comptes jetables)
const DAY = 24 * 60 * MINUTE
const isNewAccount = (user) => Date.now() - Date.parse(user.createdAt) < DAY

const aiUserLimiter = limiter({
    windowMs: 60 * MINUTE,
    limit: (req) => (isNewAccount(req.user) ? Math.min(LIMITS.aiNewAccountPerHour, LIMITS.aiPerHour) : LIMITS.aiPerHour),
    keyGenerator: (req) => `user:${req.user.id}`,
    message: "Tu as atteint la limite de générations par l'IA pour cette heure. Réessaie un peu plus tard.",
})

// … et quota global par jour, tous utilisateurs confondus (conservé dans la base)
function aiGlobalLimiter(req, res, next) {
    const day = new Date().toISOString().slice(0, 10)
    if (db.aiUsage.day !== day) db.aiUsage = { day, count: 0 }
    if (db.aiUsage.count >= LIMITS.aiGlobalDaily) {
        return res.status(429).json({ error: "Le quota quotidien de l'IA est atteint, réessaie demain." })
    }
    db.aiUsage.count++
    save()
    next()
}

export function aiLimiter(req, res, next) {
    aiUserLimiter(req, res, (err) => (err ? next(err) : aiGlobalLimiter(req, res, next)))
}
