import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { DATA_DIR } from './config.js'

export { DATA_DIR }
export const UPLOADS_DIR = path.join(DATA_DIR, 'uploads')
export const DB_FILE = path.join(DATA_DIR, 'db.json')

fs.mkdirSync(UPLOADS_DIR, { recursive: true, mode: 0o700 })
// Les droits sont aussi resserrés sur un dossier déjà existant (mkdir ne les change pas)
fs.chmodSync(DATA_DIR, 0o700)
fs.chmodSync(UPLOADS_DIR, 0o700)
if (fs.existsSync(DB_FILE)) fs.chmodSync(DB_FILE, 0o600)

const COLLECTIONS = ['users', 'sessions', 'courses', 'exams', 'attempts', 'flashcards']

export function readDbFile() {
    let data = {}
    try {
        data = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'))
    } catch (err) {
        if (err.code !== 'ENOENT') throw err
    }
    for (const name of COLLECTIONS) {
        if (!Array.isArray(data[name])) data[name] = []
    }
    // Anciens champs de verrouillage par compte (remplacés par un ralentissement en mémoire)
    for (const user of data.users) {
        delete user.failedLogins
        delete user.lockedUntil
    }
    // Compteur du quota quotidien de l'IA (tous utilisateurs)
    if (typeof data.aiUsage !== 'object' || data.aiUsage === null) data.aiUsage = { day: '', count: 0 }
    return data
}

export const db = readDbFile()

// Écriture atomique : on écrit dans un fichier temporaire puis on renomme.
// Le fichier contient des hash de mots de passe : lisible par le propriétaire seulement.
export function writeDbFile(data) {
    const tmp = `${DB_FILE}.${process.pid}.tmp`
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), { mode: 0o600 })
    fs.renameSync(tmp, DB_FILE)
}

export function save() {
    writeDbFile(db)
}

export function newId() {
    return crypto.randomUUID()
}
