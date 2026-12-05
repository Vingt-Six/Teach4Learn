import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { DATA_DIR, LIMITS, IS_PROD, DEVICE_COOKIE } from '../config.js'
import { parseCookies } from '../http.js'

// ---------- Ralentissement progressif par identifiant de connexion ----------
// Indexé par le hash de l'email (qu'un compte existe ou non : aucune différence observable).
// Il ne bloque jamais définitivement le titulaire : il ralentit les essais, puis renvoie
// un 429 générique au-delà de LIMITS.lockoutThreshold échecs en 15 minutes.

const WINDOW = 15 * 60 * 1000
const MAX_KEYS = 100_000
const failures = new Map() // clé → horodatages des échecs récents

export const THROTTLE_MESSAGE = 'Trop de tentatives, réessaie dans quelques minutes.'

export function loginKey(email) {
    return crypto.createHash('sha256').update(email).digest('hex').slice(0, 32)
}

function recentFailures(key) {
    const now = Date.now()
    const list = (failures.get(key) ?? []).filter((t) => now - t < WINDOW)
    if (list.length) failures.set(key, list)
    else failures.delete(key)
    return list.length
}

// Délai à attendre avant de vérifier le mot de passe : min(2^(n-5), 30) s après 5 échecs
export function throttleState(key) {
    const count = recentFailures(key)
    const over = count - LIMITS.loginDelayAfter
    return {
        blocked: count >= LIMITS.lockoutThreshold,
        delayMs: over >= 0 ? Math.min(2 ** over, 30) * 1000 : 0,
    }
}

export function recordFailure(key) {
    const list = failures.get(key) ?? []
    list.push(Date.now())
    failures.delete(key) // réinsertion : la Map reste triée du plus ancien au plus récent
    failures.set(key, list.slice(-100))
    for (const oldest of failures.keys()) {
        if (failures.size <= MAX_KEYS) break
        failures.delete(oldest)
    }
}

export function clearFailures(key) {
    failures.delete(key)
}

setInterval(() => {
    for (const key of failures.keys()) recentFailures(key)
}, WINDOW).unref()

// ---------- Appareil de confiance (OWASP) ----------
// Après une connexion réussie, un cookie signé désigne ce navigateur comme connu pour ce compte :
// il échappe alors au ralentissement de ce compte (une attaque ne peut pas bloquer le titulaire).

const DEVICE_MAX_AGE = 90 * 24 * 60 * 60 * 1000

function loadSecret() {
    if (process.env.DEVICE_COOKIE_SECRET) return process.env.DEVICE_COOKIE_SECRET
    const file = path.join(DATA_DIR, 'secret')
    fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 })
    try {
        return fs.readFileSync(file, 'utf8').trim()
    } catch {
        const secret = crypto.randomBytes(32).toString('hex')
        fs.writeFileSync(file, secret, { mode: 0o600 })
        return secret
    }
}

const secret = loadSecret()

function sign(payload) {
    return crypto.createHmac('sha256', secret).update(payload).digest('base64url')
}

export function setTrustedDevice(res, user) {
    const payload = Buffer.from(JSON.stringify({
        u: user.id,
        n: crypto.randomBytes(12).toString('base64url'),
        e: Date.now() + DEVICE_MAX_AGE,
    })).toString('base64url')
    res.cookie(DEVICE_COOKIE, `${payload}.${sign(payload)}`, {
        httpOnly: true, secure: IS_PROD, sameSite: 'lax', path: '/', maxAge: DEVICE_MAX_AGE,
    })
}

// Identifiant du compte pour lequel ce navigateur est de confiance, ou null
export function trustedDeviceUserId(req) {
    const value = parseCookies(req.headers.cookie)[DEVICE_COOKIE]
    if (!value) return null
    const [payload, signature] = value.split('.')
    if (!payload || !signature) return null
    const expected = Buffer.from(sign(payload))
    const given = Buffer.from(signature)
    if (expected.length !== given.length || !crypto.timingSafeEqual(expected, given)) return null
    try {
        const { u, e } = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'))
        return typeof u === 'string' && e > Date.now() ? u : null
    } catch {
        return null
    }
}
