import { Router } from 'express'
import { db, save } from '../db.js'
import { HttpError } from '../http.js'
import { revokeUserSessions } from '../auth/sessions.js'
import { publicUser, purgeUser, userStats, adminCount } from '../users.js'

const router = Router()

function adminView(user) {
    return { ...publicUser(user), disabled: Boolean(user.disabled), lastLoginAt: user.lastLoginAt ?? null, ...userStats(user.id) }
}

function findOtherUser(req) {
    const user = db.users.find((u) => u.id === req.params.id)
    if (!user) throw new HttpError(404, 'Utilisateur introuvable.')
    if (user.id === req.user.id) throw new HttpError(400, 'Tu ne peux pas faire ça sur ton propre compte.')
    return user
}

router.get('/stats', (req, res) => {
    res.json({
        users: db.users.length,
        admins: adminCount(),
        courses: db.courses.length,
        exams: db.exams.length,
        attempts: db.attempts.length,
        flashcards: db.flashcards.length,
    })
})

router.get('/users', (req, res) => {
    const users = [...db.users].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    res.json(users.map(adminView))
})

router.patch('/users/:id', (req, res) => {
    const user = findOtherUser(req)
    const { role, disabled } = req.body ?? {}

    if (role !== undefined && !['user', 'admin'].includes(role)) throw new HttpError(400, 'Rôle inconnu.')
    if (disabled !== undefined && typeof disabled !== 'boolean') throw new HttpError(400, 'Valeur invalide.')

    if (role !== undefined) user.role = role
    if (disabled !== undefined) user.disabled = disabled
    save()
    if (user.disabled) revokeUserSessions(user.id)
    res.json(adminView(user))
})

router.delete('/users/:id', (req, res) => {
    const user = findOtherUser(req)
    purgeUser(user.id)
    res.status(204).end()
})

export default router
