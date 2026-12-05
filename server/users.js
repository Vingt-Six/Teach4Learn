import fs from 'node:fs'
import path from 'node:path'
import { db, save, newId, UPLOADS_DIR } from './db.js'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function normalizeEmail(email) {
    return typeof email === 'string' ? email.trim().toLowerCase() : ''
}

export function validateEmail(email) {
    if (!email || email.length > 254 || !EMAIL_RE.test(email)) return 'Adresse email invalide.'
    return null
}

export function cleanName(name) {
    return typeof name === 'string' ? name.trim().replace(/\s+/g, ' ') : ''
}

export function validateName(name) {
    const length = [...name].length
    if (length < 1 || length > 60) return 'Le nom doit faire entre 1 et 60 caractères.'
    return null
}

// Ce que le client a le droit de voir d'un utilisateur (jamais le hash ni l'identifiant Google)
export function publicUser(user) {
    return {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        hasPassword: Boolean(user.passwordHash),
        google: Boolean(user.googleId),
        createdAt: user.createdAt,
    }
}

export function findUserByEmail(email) {
    return db.users.find((u) => u.email === email)
}

export function createUser({ name, email, passwordHash = null, googleId = null, role = 'user' }) {
    const user = {
        id: newId(),
        name,
        email,
        role,
        passwordHash,
        googleId,
        disabled: false,
        createdAt: new Date().toISOString(),
        lastLoginAt: null,
    }
    db.users.push(user)
    save()
    return user
}

export function adminCount() {
    return db.users.filter((u) => u.role === 'admin' && !u.disabled).length
}

// Supprime un utilisateur et tout ce qui lui appartient (données + fichiers importés)
export function purgeUser(userId) {
    const courseIds = db.courses.filter((c) => c.userId === userId).map((c) => c.id)
    db.users = db.users.filter((u) => u.id !== userId)
    db.sessions = db.sessions.filter((s) => s.userId !== userId)
    db.courses = db.courses.filter((c) => c.userId !== userId)
    db.exams = db.exams.filter((e) => e.userId !== userId)
    db.attempts = db.attempts.filter((a) => a.userId !== userId)
    db.flashcards = db.flashcards.filter((f) => f.userId !== userId)
    save()
    for (const id of courseIds) {
        fs.rmSync(path.join(UPLOADS_DIR, id), { recursive: true, force: true })
    }
}

export function userStats(userId) {
    const count = (collection) => db[collection].filter((x) => x.userId === userId).length
    return {
        courseCount: count('courses'),
        examCount: count('exams'),
        attemptCount: count('attempts'),
        flashcardCount: count('flashcards'),
    }
}
