import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))

export const DATA_DIR = path.join(here, 'data')
export const UPLOADS_DIR = path.join(DATA_DIR, 'uploads')
const DB_FILE = path.join(DATA_DIR, 'db.json')

fs.mkdirSync(UPLOADS_DIR, { recursive: true })

const empty = { courses: [], exams: [], attempts: [], flashcards: [] }

function load() {
    try {
        return { ...empty, ...JSON.parse(fs.readFileSync(DB_FILE, 'utf8')) }
    } catch {
        return structuredClone(empty)
    }
}

export const db = load()

// Écriture atomique : on écrit dans un fichier temporaire puis on renomme
export function save() {
    const tmp = DB_FILE + '.tmp'
    fs.writeFileSync(tmp, JSON.stringify(db, null, 2))
    fs.renameSync(tmp, DB_FILE)
}

export function newId() {
    return crypto.randomUUID()
}
