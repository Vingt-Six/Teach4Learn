// Utilitaires communs aux tests d'intégration de l'API.
// Chaque fichier de test démarre son propre serveur (sous-processus) sur un port libre,
// avec un DATA_DIR temporaire, sans clé Anthropic.
import fs from 'node:fs'
import os from 'node:os'
import net from 'node:net'
import path from 'node:path'
import crypto from 'node:crypto'
import http from 'node:http'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
export const ROOT = path.resolve(here, '..', '..')
const SERVER_ENTRY = path.join(ROOT, 'server', 'index.js')
const CREATE_ADMIN = path.join(ROOT, 'server', 'scripts', 'create-admin.js')

const FORBIDDEN_PORTS = new Set([3001, 5173])

export async function freePort() {
    for (;;) {
        const port = await new Promise((resolve, reject) => {
            const srv = net.createServer()
            srv.unref()
            srv.on('error', reject)
            srv.listen(0, '127.0.0.1', () => {
                const { port } = srv.address()
                srv.close(() => resolve(port))
            })
        })
        if (!FORBIDDEN_PORTS.has(port)) return port
    }
}

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

// Environnement « propre » : on retire tout ce qui pourrait venir du .env de l'utilisateur
function baseEnv() {
    const env = { ...process.env }
    for (const key of [
        'ANTHROPIC_API_KEY', 'CLAUDE_MODEL', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'ADMIN_EMAIL',
        'TRUST_PROXY', 'LOGIN_RATE_LIMIT', 'REGISTER_RATE_LIMIT', 'AI_RATE_LIMIT_PER_HOUR', 'API_RATE_LIMIT',
        'LOGIN_IP_RATE_LIMIT', 'LOGIN_LOCKOUT_THRESHOLD', 'AI_GLOBAL_DAILY_LIMIT', 'UPLOAD_RATE_LIMIT_PER_HOUR',
        'GOOGLE_START_RATE_LIMIT', 'SCRYPT_MAX_CONCURRENT', 'LOGIN_DELAY_AFTER', 'AI_NEW_ACCOUNT_RATE_LIMIT_PER_HOUR',
        'DEVICE_COOKIE_SECRET', 'UPLOAD_MAX_INFLIGHT_MB',
        'NODE_ENV', 'NODE_OPTIONS', 'NODE_TEST_CONTEXT',
    ]) delete env[key]
    env.ANTHROPIC_API_KEY = ''
    return env
}

export class TestServer {
    constructor(env = {}) {
        this.dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'f4l-test-'))
        this.extraEnv = env
        this.proc = null
        this.port = null
        this.output = ''
    }

    get base() {
        return `http://localhost:${this.port}`
    }

    get appUrl() {
        return this.base
    }

    get dbFile() {
        return path.join(this.dataDir, 'db.json')
    }

    get uploadsDir() {
        return path.join(this.dataDir, 'uploads')
    }

    env() {
        return {
            ...baseEnv(),
            PORT: String(this.port),
            DATA_DIR: this.dataDir,
            APP_URL: this.appUrl,
            LOGIN_RATE_LIMIT: '1000',
            REGISTER_RATE_LIMIT: '1000',
            AI_RATE_LIMIT_PER_HOUR: '1000',
            API_RATE_LIMIT: '100000',
            LOGIN_IP_RATE_LIMIT: '1000',
            LOGIN_LOCKOUT_THRESHOLD: '1000',
            AI_GLOBAL_DAILY_LIMIT: '1000',
            UPLOAD_RATE_LIMIT_PER_HOUR: '1000',
            GOOGLE_START_RATE_LIMIT: '1000',
            LOGIN_DELAY_AFTER: '1000',
            AI_NEW_ACCOUNT_RATE_LIMIT_PER_HOUR: '1000',
            ...this.extraEnv,
        }
    }

    async start() {
        if (!this.port) this.port = await freePort()
        this.output = ''
        this.proc = spawn(process.execPath, [SERVER_ENTRY], {
            cwd: ROOT,
            env: this.env(),
            stdio: ['ignore', 'pipe', 'pipe'],
        })
        this.proc.stdout.on('data', (d) => { this.output += d })
        this.proc.stderr.on('data', (d) => { this.output += d })
        const exited = new Promise((resolve) => this.proc.once('exit', resolve))
        this.exited = exited

        for (let i = 0; i < 100; i++) {
            if (this.proc.exitCode !== null) throw new Error(`Le serveur s'est arrêté :\n${this.output}`)
            try {
                const res = await fetch(`${this.base}/api/auth/config`)
                if (res.ok) return this
            } catch {
                // pas encore prêt
            }
            await delay(100)
        }
        throw new Error(`Le serveur n'a pas démarré :\n${this.output}`)
    }

    async stop() {
        if (!this.proc || this.proc.exitCode !== null) return
        this.proc.kill('SIGTERM')
        await Promise.race([this.exited, delay(5000)])
        if (this.proc.exitCode === null) this.proc.kill('SIGKILL')
        this.proc = null
    }

    async restart() {
        await this.stop()
        await this.start()
    }

    async cleanup() {
        await this.stop()
        fs.rmSync(this.dataDir, { recursive: true, force: true })
    }

    readDb() {
        if (!fs.existsSync(this.dbFile)) return { users: [], sessions: [], courses: [], exams: [], attempts: [], flashcards: [] }
        return JSON.parse(fs.readFileSync(this.dbFile, 'utf8'))
    }

    writeDb(data) {
        fs.writeFileSync(this.dbFile, JSON.stringify(data, null, 2))
    }

    // Modifie db.json serveur arrêté, puis redémarre (le serveur garde la base en mémoire)
    async editDb(fn) {
        await this.stop()
        const data = fs.existsSync(this.dbFile) ? this.readDb() : {}
        for (const c of ['users', 'sessions', 'courses', 'exams', 'attempts', 'flashcards']) data[c] ??= []
        fn(data)
        this.writeDb(data)
        await this.start()
    }

    // Crée un admin via le script officiel (entrée redirigée, sans TTY). Serveur arrêté.
    async createAdmin({ email, name, password, existing = false }) {
        if (!this.port) this.port = await freePort()
        return new Promise((resolve, reject) => {
            const child = spawn(process.execPath, [CREATE_ADMIN], {
                cwd: ROOT,
                env: this.env(),
                stdio: ['pipe', 'pipe', 'pipe'],
            })
            let out = ''
            child.stdout.on('data', (d) => { out += d })
            child.stderr.on('data', (d) => { out += d })
            child.on('exit', (code) => (code === 0 ? resolve(out) : reject(new Error(`create-admin a échoué (${code}) :\n${out}`))))
            child.stdin.end(existing ? `${email}\no\n${password}\n${password}\n` : `${email}\n${name}\n${password}\n${password}\n`)
        })
    }

    client() {
        return new Client(this)
    }
}

// Client HTTP avec gestion manuelle des cookies
export class Client {
    constructor(server) {
        this.server = server
        this.cookies = new Map()
    }

    get cookieHeader() {
        return [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ')
    }

    setCookie(name, value) {
        this.cookies.set(name, value)
    }

    clone() {
        const c = new Client(this.server)
        c.cookies = new Map(this.cookies)
        return c
    }

    absorb(res) {
        for (const line of res.headers.getSetCookie()) {
            const [pair] = line.split(';')
            const i = pair.indexOf('=')
            const name = pair.slice(0, i).trim()
            const value = pair.slice(i + 1).trim()
            const expired = /max-age=0\b/i.test(line) || /expires=Thu, 01 Jan 1970/i.test(line)
            if (expired || value === '') this.cookies.delete(name)
            else this.cookies.set(name, value)
        }
    }

    async request(method, url, { json, body, headers = {}, origin = true, redirect = 'manual' } = {}) {
        const h = { ...headers }
        if (this.cookies.size) h.cookie = this.cookieHeader
        if (origin && !['GET', 'HEAD'].includes(method) && !('origin' in h)) h.origin = this.server.appUrl
        let payload = body
        if (json !== undefined) {
            h['content-type'] = 'application/json'
            payload = JSON.stringify(json)
        }
        const res = await fetch(`${this.server.base}${url}`, { method, headers: h, body: payload, redirect })
        this.absorb(res)
        const text = await res.text()
        let data
        try {
            data = text ? JSON.parse(text) : null
        } catch {
            data = text
        }
        return { status: res.status, headers: res.headers, data, setCookies: res.headers.getSetCookie() }
    }

    get(url, opts) { return this.request('GET', url, opts) }
    post(url, json, opts = {}) { return this.request('POST', url, { json, ...opts }) }
    patch(url, json, opts = {}) { return this.request('PATCH', url, { json, ...opts }) }
    del(url, json, opts = {}) { return this.request('DELETE', url, { json, ...opts }) }

    async register({ name = 'Testeur', email, password = 'motdepasse-solide' } = {}) {
        email ??= `u-${crypto.randomUUID()}@exemple.fr`
        const res = await this.post('/api/auth/register', { name, email, password })
        if (res.status !== 201) throw new Error(`Inscription impossible : ${res.status} ${JSON.stringify(res.data)}`)
        this.user = res.data.user
        this.email = email
        this.password = password
        return res
    }

    async login(email, password) {
        return this.post('/api/auth/login', { email, password })
    }

    async upload(files, { title } = {}) {
        const form = new FormData()
        for (const f of files) form.append('files', new Blob([f.content]), f.name)
        if (title) form.append('title', title)
        return this.request('POST', '/api/courses', { body: form })
    }
}

export const SESSION_COOKIE = 'f4l_session'
export const OAUTH_COOKIE = 'f4l_oauth'
export const DEVICE_COOKIE = 'f4l_device'

export const MINI_PDF = Buffer.from(
    '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n'
    + '3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n',
    'latin1',
)

// Examen sans question ouverte : la correction n'appelle pas l'IA
export function makeExam({ userId, courseId, id = crypto.randomUUID() }) {
    return {
        id,
        userId,
        courseId,
        type: 'qcm',
        typeLabel: 'QCM',
        difficulty: 'moyen',
        durationMinutes: null,
        title: `Examen ${id.slice(0, 4)}`,
        questions: [
            { type: 'qcm', question: '1 + 1 ?', options: ['1', '2', '3', '4'], correct_index: 1, correct_bool: null, accepted_answers: [], expected_answer: '', explanation: '2', topic: 'Calcul' },
            { type: 'vrai_faux', question: 'Le ciel est bleu', options: [], correct_index: null, correct_bool: true, accepted_answers: [], expected_answer: '', explanation: 'oui', topic: 'Ciel' },
        ],
        createdAt: new Date().toISOString(),
    }
}

export function makeAttempt({ userId, courseId, examId, id = crypto.randomUUID() }) {
    return {
        id,
        userId,
        examId,
        courseId,
        results: [{ answer: 1, score: 1 }, { answer: true, score: 1 }],
        points: 2,
        total: 2,
        percent: 100,
        durationSeconds: 30,
        createdAt: new Date().toISOString(),
    }
}

export function makeFlashcard({ userId, courseId, id = crypto.randomUUID() }) {
    return {
        id,
        userId,
        courseId,
        front: 'Recto secret',
        back: 'Verso secret',
        topic: 'Thème',
        source: 'manual',
        mastery: 0,
        createdAt: new Date().toISOString(),
    }
}

// Recherche récursive de fichiers dont le nom correspond
export function findFiles(dir, predicate) {
    const out = []
    if (!fs.existsSync(dir)) return out
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name)
        if (entry.isDirectory()) out.push(...findFiles(full, predicate))
        else if (predicate(entry.name, full)) out.push(full)
    }
    return out
}

// Crée directement en base une session pour un utilisateur (à utiliser dans editDb).
// Renvoie le jeton brut à placer dans le cookie.
export function injectSession(db, userId, { expiresAt, lastSeenAt, reauthUntil } = {}) {
    const token = crypto.randomBytes(32).toString('base64url')
    const now = new Date()
    db.sessions.push({
        id: crypto.randomUUID(),
        userId,
        tokenHash: crypto.createHash('sha256').update(token).digest('hex'),
        createdAt: now.toISOString(),
        lastSeenAt: lastSeenAt ?? now.toISOString(),
        expiresAt: expiresAt ?? new Date(now.getTime() + 30 * 24 * 3600e3).toISOString(),
        userAgent: 'test',
        ...(reauthUntil ? { reauthUntil } : {}),
    })
    return token
}

export function makeUser({ id = crypto.randomUUID(), name = 'Utilisateur', email, role = 'user', passwordHash = null, googleId = null, disabled = false }) {
    return { id, name, email, role, passwordHash, googleId, disabled, createdAt: new Date().toISOString(), lastLoginAt: null }
}

// Requête HTTP brute (en-têtes non recalculés, ex. Content-Length mensonger ou corps « chunked »).
// Renvoie le statut dès que le serveur répond, sans attendre la fin de l'envoi.
export function rawRequest(server, { method = 'POST', path: urlPath, headers = {}, body = '', chunked = false }) {
    return new Promise((resolve, reject) => {
        const req = http.request({ host: 'localhost', port: server.port, method, path: urlPath, headers }, (res) => {
            let text = ''
            res.setEncoding('utf8')
            res.on('data', (d) => { text += d })
            res.on('end', () => {
                let data
                try {
                    data = JSON.parse(text)
                } catch {
                    data = text
                }
                resolve({ status: res.statusCode, data })
                req.destroy()
            })
        })
        req.on('error', reject)
        if (chunked) req.write(body)
        else req.end(body)
        if (chunked) setTimeout(() => req.end(), 200)
    })
}

// Ouvre un import et le laisse « en cours » : en-têtes envoyés avec un Content-Length,
// seule une partie du corps est transmise. abort() coupe la connexion.
export function openUpload(server, client, { length = 1024 * 1024 } = {}) {
    const req = http.request({
        host: 'localhost',
        port: server.port,
        method: 'POST',
        path: '/api/courses',
        headers: {
            cookie: client.cookieHeader,
            origin: server.appUrl,
            'content-type': 'multipart/form-data; boundary=xyz',
            'content-length': String(length),
        },
    })
    let response = null
    req.on('response', (res) => {
        response = res.statusCode
        res.resume()
    })
    req.on('error', () => {})
    req.write('--xyz\r\nContent-Disposition: form-data; name="files"; filename="lent.txt"\r\n\r\n')
    return {
        get status() { return response },
        abort: () => req.destroy(),
    }
}
