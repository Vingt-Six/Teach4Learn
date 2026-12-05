import crypto from 'node:crypto'
import { OAuth2Client, CodeChallengeMethod } from 'google-auth-library'
import { GOOGLE, OAUTH_COOKIE, IS_PROD } from '../config.js'
import { parseCookies } from '../http.js'

const TTL = 10 * 60 * 1000
const MAX_PENDING = 10_000

// Demandes de connexion Google en cours, gardées côté serveur (usage unique, 10 min)
const pending = new Map()

function client() {
    return new OAuth2Client({
        clientId: GOOGLE.clientId,
        clientSecret: GOOGLE.clientSecret,
        redirectUri: GOOGLE.redirectUri,
    })
}

function purgePending() {
    const now = Date.now()
    for (const [id, entry] of pending) {
        if (entry.expiresAt <= now) pending.delete(id)
    }
}

function oauthCookieOptions(maxAge) {
    return { httpOnly: true, secure: IS_PROD, sameSite: 'lax', path: '/', maxAge }
}

// Prépare l'URL de consentement Google (state + nonce + PKCE) et pose le cookie de suivi.
// mode : "login" (connexion / inscription), "link" (lier au compte courant),
// "reauth" (confirmer son identité avant une opération sensible).
export async function startGoogleFlow(res, { mode, userId = null, sessionId = null }) {
    purgePending()
    // Map pleine : on évince les demandes les plus anciennes (ordre d'insertion)
    for (const id of pending.keys()) {
        if (pending.size < MAX_PENDING) break
        pending.delete(id)
    }

    const oauth = client()
    const { codeVerifier, codeChallenge } = await oauth.generateCodeVerifierAsync()
    const id = crypto.randomBytes(32).toString('base64url')
    const state = crypto.randomBytes(32).toString('base64url')
    const nonce = crypto.randomBytes(32).toString('base64url')

    pending.set(id, { state, nonce, codeVerifier, mode, userId, sessionId, expiresAt: Date.now() + TTL })
    res.cookie(OAUTH_COOKIE, id, oauthCookieOptions(TTL))

    return oauth.generateAuthUrl({
        scope: ['openid', 'email', 'profile'],
        state,
        nonce,
        code_challenge_method: CodeChallengeMethod.S256,
        code_challenge: codeChallenge,
        // Ré-authentification : Google redemande le choix du compte et l'accord ; max_age=0
        // demande une authentification fraîche (auth_time renvoyé quand Google le fournit)
        ...(mode === 'reauth' ? { prompt: 'select_account consent', max_age: 0 } : { prompt: 'select_account' }),
    })
}

// Récupère (et consomme) la demande liée à ce navigateur
export function takePendingFlow(req, res) {
    const id = parseCookies(req.headers.cookie)[OAUTH_COOKIE]
    const { maxAge, ...options } = oauthCookieOptions(0) // eslint-disable-line no-unused-vars
    res.clearCookie(OAUTH_COOKIE, options)
    if (!id) return null
    const entry = pending.get(id)
    pending.delete(id)
    if (!entry || entry.expiresAt <= Date.now()) return null
    return entry
}

function safeEqual(a, b) {
    const bufA = Buffer.from(String(a))
    const bufB = Buffer.from(String(b))
    return bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB)
}

// Échange le code contre les jetons et vérifie l'ID token. Renvoie le profil Google vérifié.
export async function finishGoogleFlow(entry, { code, state }) {
    if (typeof code !== 'string' || typeof state !== 'string' || !safeEqual(state, entry.state)) {
        throw new Error('state invalide')
    }
    const oauth = client()
    const { tokens } = await oauth.getToken({ code, codeVerifier: entry.codeVerifier })
    if (!tokens.id_token) throw new Error('id_token absent')

    const ticket = await oauth.verifyIdToken({ idToken: tokens.id_token, audience: GOOGLE.clientId })
    const payload = ticket.getPayload()
    if (!payload?.sub || !safeEqual(payload.nonce ?? '', entry.nonce)) throw new Error('nonce invalide')
    if (payload.email_verified !== true || !payload.email) throw new Error('email non vérifié')

    return {
        sub: payload.sub,
        email: payload.email.trim().toLowerCase(),
        name: (payload.name || payload.given_name || payload.email.split('@')[0]).trim().slice(0, 60),
        authTime: Number.isFinite(payload.auth_time) ? payload.auth_time * 1000 : null,
    }
}
