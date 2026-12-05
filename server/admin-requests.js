import fs from 'node:fs'
import path from 'node:path'
import { db, save, DATA_DIR } from './db.js'
import { applyAdminSetup } from './admin-setup.js'

// Quand le serveur tourne, il est le seul à écrire db.json (il garde la base en mémoire).
// Le script `npm run create-admin` lui transmet donc sa demande via un fichier déposé
// dans ce dossier ; le serveur l'applique et écrit la réponse à côté.
export const REQUESTS_DIR = path.join(DATA_DIR, 'admin-requests')
export const PID_FILE = path.join(DATA_DIR, 'server.pid')

const ID_RE = /^[0-9a-f-]{36}\.json$/

function processRequests() {
    let names
    try {
        names = fs.readdirSync(REQUESTS_DIR)
    } catch {
        return
    }
    for (const name of names.filter((n) => ID_RE.test(n))) {
        const file = path.join(REQUESTS_DIR, name)
        let result
        try {
            const request = JSON.parse(fs.readFileSync(file, 'utf8'))
            result = { ok: true, ...applyAdminSetup(db, request) }
            save()
        } catch (err) {
            result = { ok: false, error: err.message }
        }
        fs.rmSync(file, { force: true })
        fs.writeFileSync(file.replace(/\.json$/, '.result'), JSON.stringify(result), { mode: 0o600 })
    }
}

export function watchAdminRequests() {
    fs.mkdirSync(REQUESTS_DIR, { recursive: true, mode: 0o700 })
    processRequests()
    setInterval(processRequests, 1000).unref()
}

// Fichier témoin indiquant au script qu'un serveur utilise cette base
export function writePidFile() {
    fs.writeFileSync(PID_FILE, String(process.pid), { mode: 0o600 })
    const cleanup = () => {
        try {
            if (fs.readFileSync(PID_FILE, 'utf8') === String(process.pid)) fs.rmSync(PID_FILE)
        } catch {
            // déjà supprimé
        }
    }
    process.on('exit', cleanup)
    for (const signal of ['SIGINT', 'SIGTERM']) {
        process.once(signal, () => process.exit(0))
    }
}
