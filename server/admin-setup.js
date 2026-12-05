import { newId } from './db.js'

// Crée ou promeut le compte administrateur, puis lui rattache les données
// créées avant l'arrivée des comptes (sans userId).
// Travaille sur un objet base passé en paramètre : utilisé par le serveur (base en mémoire)
// et par le script create-admin (base lue depuis le disque quand le serveur est arrêté).
export function applyAdminSetup(data, { email, name, passwordHash }) {
    if (!passwordHash) throw new Error('Mot de passe requis.')
    let user = data.users.find((u) => u.email === email)
    let created = false

    if (user) {
        // Compte existant : il a pu être créé par quelqu'un d'autre avec cet email.
        // On reprend la main : nouveau mot de passe, Google délié, sessions révoquées.
        user.role = 'admin'
        user.disabled = false
        user.passwordHash = passwordHash
        user.googleId = null
        data.sessions = data.sessions.filter((s) => s.userId !== user.id)
    } else {
        if (!name) throw new Error('Nom requis pour créer le compte.')
        user = {
            id: newId(),
            name,
            email,
            role: 'admin',
            passwordHash,
            googleId: null,
            disabled: false,
            createdAt: new Date().toISOString(),
            lastLoginAt: null,
        }
        data.users.push(user)
        created = true
    }

    let orphans = 0
    for (const collection of ['courses', 'exams', 'attempts', 'flashcards']) {
        for (const item of data[collection]) {
            if (!item.userId) {
                item.userId = user.id
                orphans++
            }
        }
    }
    return { created, userId: user.id, orphans }
}
