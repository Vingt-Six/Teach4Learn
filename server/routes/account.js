import { Router } from 'express'
import { save } from '../db.js'
import { GOOGLE } from '../config.js'
import { HttpError, route } from '../http.js'
import { hashPassword, verifyPassword, validatePassword } from '../auth/password.js'
import { revokeUserSessions, clearSessionCookie } from '../auth/sessions.js'
import { startGoogleFlow } from '../auth/google.js'
import { passwordCheckLimiter, googleStartLimiter } from '../limits.js'
import { publicUser, cleanName, validateName, purgeUser, adminCount } from '../users.js'

const router = Router()

async function checkCurrentPassword(user, password, message = 'Mot de passe actuel incorrect.') {
    if (!user.passwordHash || typeof password !== 'string' || !(await verifyPassword(password, user.passwordHash))) {
        throw new HttpError(400, message)
    }
}

// Compte sans mot de passe (Google seul) : les opérations sensibles exigent
// une confirmation Google récente sur cette session.
function requireRecentReauth(req) {
    const until = Date.parse(req.session.reauthUntil ?? '')
    if (!(until > Date.now())) {
        throw new HttpError(403, 'Confirme ton identité avec Google pour continuer.', 'reauth_required')
    }
}

function requireGoogle() {
    if (!GOOGLE.enabled) throw new HttpError(404, 'Connexion Google non configurée.')
}

router.patch('/', (req, res) => {
    const name = cleanName(req.body?.name)
    const invalid = validateName(name)
    if (invalid) throw new HttpError(400, invalid)
    req.user.name = name
    save()
    res.json({ user: publicUser(req.user) })
})

router.post('/password', passwordCheckLimiter, route(async (req, res) => {
    const { currentPassword, newPassword } = req.body ?? {}
    if (req.user.passwordHash) await checkCurrentPassword(req.user, currentPassword)
    else requireRecentReauth(req)

    const invalid = validatePassword(newPassword)
    if (invalid) throw new HttpError(400, invalid)

    req.user.passwordHash = await hashPassword(newPassword)
    // Une confirmation Google ne sert qu'à une seule opération sensible
    delete req.session.reauthUntil
    save()
    revokeUserSessions(req.user.id, req.session.id)
    res.status(204).end()
}))

router.post('/logout-all', (req, res) => {
    revokeUserSessions(req.user.id, req.session.id)
    res.status(204).end()
})

// ---------- Google ----------

router.post('/google/link', googleStartLimiter, passwordCheckLimiter, route(async (req, res) => {
    requireGoogle()
    if (req.user.googleId) throw new HttpError(400, 'Un compte Google est déjà associé.')
    await checkCurrentPassword(req.user, req.body?.password, 'Mot de passe incorrect.')
    const url = await startGoogleFlow(res, { mode: 'link', userId: req.user.id, sessionId: req.session.id })
    res.json({ url })
}))

router.post('/google/unlink', passwordCheckLimiter, route(async (req, res) => {
    if (!req.user.passwordHash) {
        throw new HttpError(400, "Définis d'abord un mot de passe, sinon tu ne pourrais plus te connecter.")
    }
    await checkCurrentPassword(req.user, req.body?.password, 'Mot de passe incorrect.')
    req.user.googleId = null
    save()
    res.json({ user: publicUser(req.user) })
}))

router.post('/google/reauth', googleStartLimiter, route(async (req, res) => {
    requireGoogle()
    if (!req.user.googleId) throw new HttpError(400, "Aucun compte Google n'est associé.")
    const url = await startGoogleFlow(res, { mode: 'reauth', userId: req.user.id, sessionId: req.session.id })
    res.json({ url })
}))

// ---------- Suppression ----------

router.delete('/', passwordCheckLimiter, route(async (req, res) => {
    const { password, confirm } = req.body ?? {}
    if (req.user.passwordHash) {
        await checkCurrentPassword(req.user, password)
    } else {
        requireRecentReauth(req)
        if (confirm !== 'SUPPRIMER') throw new HttpError(400, 'Écris SUPPRIMER pour confirmer.')
    }

    if (req.user.role === 'admin' && adminCount() <= 1) {
        throw new HttpError(400, 'Tu es le dernier administrateur : nomme un autre admin avant de supprimer ton compte.')
    }

    purgeUser(req.user.id)
    clearSessionCookie(res)
    res.status(204).end()
}))

export default router
