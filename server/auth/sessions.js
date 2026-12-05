import crypto from 'node:crypto'
import { db, save, newId } from '../db.js'
import { IS_PROD, SESSION_COOKIE } from '../config.js'
import { parseCookies } from '../http.js'

const HOUR = 60 * 60 * 1000
const IDLE_TIMEOUT = 7 * 24 * HOUR
const ABSOLUTE_TIMEOUT = 30 * 24 * HOUR

function hashToken(token) {
    return crypto.createHash('sha256').update(token).digest('hex')
}

export function cookieOptions(maxAgeMs) {
    return {
        httpOnly: true,
        secure: IS_PROD,
        sameSite: 'lax',
        path: '/',
        maxAge: maxAgeMs,
    }
}

function isExpired(session, now = Date.now()) {
    return Date.parse(session.expiresAt) <= now || Date.parse(session.lastSeenAt) + IDLE_TIMEOUT <= now
}

// Crée une session neuve (nouveau jeton à chaque connexion) et pose le cookie.
// L'éventuelle session précédente de ce navigateur est supprimée.
export function startSession(req, res, user) {
    if (req.session) destroySession(req.session.id)
    const token = crypto.randomBytes(32).toString('base64url')
    const now = new Date()
    db.sessions.push({
        id: newId(),
        userId: user.id,
        tokenHash: hashToken(token),
        createdAt: now.toISOString(),
        lastSeenAt: now.toISOString(),
        expiresAt: new Date(now.getTime() + ABSOLUTE_TIMEOUT).toISOString(),
        userAgent: String(req.get('user-agent') || '').slice(0, 200),
    })
    user.lastLoginAt = now.toISOString()
    save()
    res.cookie(SESSION_COOKIE, token, cookieOptions(ABSOLUTE_TIMEOUT))
}

export function destroySession(sessionId) {
    const before = db.sessions.length
    db.sessions = db.sessions.filter((s) => s.id !== sessionId)
    if (db.sessions.length !== before) save()
}

export function clearSessionCookie(res) {
    const { maxAge, ...options } = cookieOptions(0) // eslint-disable-line no-unused-vars
    res.clearCookie(SESSION_COOKIE, options)
}

// Révoque toutes les sessions d'un utilisateur, sauf éventuellement la session courante
export function revokeUserSessions(userId, exceptSessionId = null) {
    db.sessions = db.sessions.filter((s) => s.userId !== userId || s.id === exceptSessionId)
    save()
}

export function purgeExpiredSessions() {
    const now = Date.now()
    const before = db.sessions.length
    db.sessions = db.sessions.filter((s) => !isExpired(s, now))
    if (db.sessions.length !== before) save()
}

// Middleware : retrouve la session à partir du cookie et attache req.user / req.session
export function loadSession(req, res, next) {
    const token = parseCookies(req.headers.cookie)[SESSION_COOKIE]
    if (!token) return next()

    const tokenHash = hashToken(token)
    const session = db.sessions.find((s) => s.tokenHash === tokenHash)
    const user = session && db.users.find((u) => u.id === session.userId)

    if (!session || !user || user.disabled || isExpired(session)) {
        if (session) destroySession(session.id)
        clearSessionCookie(res)
        return next()
    }

    // Expiration glissante : on ne réécrit la base qu'au plus une fois par heure
    const now = Date.now()
    if (now - Date.parse(session.lastSeenAt) > HOUR) {
        session.lastSeenAt = new Date(now).toISOString()
        save()
    }

    req.session = session
    req.user = user
    next()
}
