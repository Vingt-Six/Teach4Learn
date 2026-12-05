import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))

function intEnv(name, fallback) {
    const value = Number.parseInt(process.env[name], 10)
    return Number.isFinite(value) && value > 0 ? value : fallback
}

// `true` ferait confiance à n'importe quel en-tête X-Forwarded-For (IP falsifiable,
// limiteurs contournables) : on exige un nombre de proxys ou une liste d'adresses.
function trustProxy(value) {
    if (value === undefined || value === '' || value === 'false') return false
    if (value === 'true') {
        throw new Error('TRUST_PROXY=true est refusé : indique le nombre de proxys (ex. 1) ou leurs adresses.')
    }
    if (/^\d+$/.test(value)) return Number(value)
    return value // ex. "loopback" ou une liste d'adresses
}

export const IS_PROD = process.env.NODE_ENV === 'production'
export const PORT = Number(process.env.PORT) || 3001

export const APP_URL = (process.env.APP_URL || 'http://localhost:5173').replace(/\/+$/, '')
export const APP_ORIGIN = new URL(APP_URL).origin

// Origines autorisées à envoyer des requêtes qui modifient des données (anti-CSRF).
// En développement on accepte aussi le serveur API ouvert directement.
export const ALLOWED_ORIGINS = new Set([
    APP_ORIGIN,
    ...(IS_PROD ? [] : [`http://localhost:${PORT}`, `http://127.0.0.1:${PORT}`]),
])

export const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(here, 'data'))
export const DIST_DIR = path.join(here, '..', 'dist')

export const TRUST_PROXY = trustProxy(process.env.TRUST_PROXY)

export const LIMITS = {
    login: intEnv('LOGIN_RATE_LIMIT', 10),
    loginIp: intEnv('LOGIN_IP_RATE_LIMIT', 30),
    loginDelayAfter: intEnv('LOGIN_DELAY_AFTER', 5),
    lockoutThreshold: intEnv('LOGIN_LOCKOUT_THRESHOLD', 20),
    register: intEnv('REGISTER_RATE_LIMIT', 5),
    aiPerHour: intEnv('AI_RATE_LIMIT_PER_HOUR', 30),
    aiNewAccountPerHour: intEnv('AI_NEW_ACCOUNT_RATE_LIMIT_PER_HOUR', 5),
    aiGlobalDaily: intEnv('AI_GLOBAL_DAILY_LIMIT', 300),
    uploadsPerHour: intEnv('UPLOAD_RATE_LIMIT_PER_HOUR', 30),
    uploadMaxInflightBytes: intEnv('UPLOAD_MAX_INFLIGHT_MB', 200) * 1024 * 1024,
    googleStart: intEnv('GOOGLE_START_RATE_LIMIT', 20),
    api: intEnv('API_RATE_LIMIT', 600),
    scryptConcurrency: intEnv('SCRYPT_MAX_CONCURRENT', 2),
}

export const GOOGLE = {
    clientId: process.env.GOOGLE_CLIENT_ID || '',
    clientSecret: process.env.GOOGLE_CLIENT_SECRET || '',
    get enabled() {
        return Boolean(this.clientId && this.clientSecret)
    },
    redirectUri: `${APP_URL}/api/auth/google/callback`,
}

export const ADMIN_EMAIL = (process.env.ADMIN_EMAIL || '').trim().toLowerCase()

// Cookies : en production, préfixe __Host- (impose Secure, Path=/ et aucun Domain)
export const COOKIE_PREFIX = IS_PROD ? '__Host-' : ''
export const SESSION_COOKIE = `${COOKIE_PREFIX}f4l_session`
export const OAUTH_COOKIE = `${COOKIE_PREFIX}f4l_oauth`
export const DEVICE_COOKIE = `${COOKIE_PREFIX}f4l_device`
