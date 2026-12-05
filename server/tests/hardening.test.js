// Protections ajoutées par la revue de sécurité (ADDENDUM v2 de la spécification)
import { describe, it, before, after } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import { spawn } from 'node:child_process'
import path from 'node:path'
import { TestServer, ROOT, DEVICE_COOKIE, makeExam, makeAttempt } from './helpers.js'

describe('Taille des entrées sur /api/auth et /api/account', () => {
    const server = new TestServer()
    before(() => server.start())
    after(() => server.cleanup())

    it('email > 254 caractères → 400 (inscription et connexion)', async () => {
        const email = `${'a'.repeat(250)}@ex.fr`
        assert.equal((await server.client().post('/api/auth/register', { name: 'X', email, password: 'motdepasse-solide' })).status, 400)
        assert.equal((await server.client().login(email, 'motdepasse-solide')).status, 400)
    })

    it('mot de passe > 1024 caractères → 400 (connexion, pas 401)', async () => {
        const res = await server.client().login('quelquun@exemple.fr', 'a'.repeat(1025))
        assert.equal(res.status, 400)
        assert.equal((await server.client().post('/api/auth/register', { name: 'X', email: 'long@exemple.fr', password: 'a'.repeat(1025) })).status, 400)
    })

    it('corps JSON > 10 ko → 413 sur /api/auth et /api/account', async () => {
        const pad = 'x'.repeat(11 * 1024)
        assert.equal((await server.client().post('/api/auth/login', { email: 'a@exemple.fr', password: 'motdepasse', pad })).status, 413)
        assert.equal((await server.client().post('/api/auth/register', { name: 'A', email: 'b@exemple.fr', password: 'motdepasse-solide', pad })).status, 413)
        const c = server.client()
        await c.register()
        assert.equal((await c.patch('/api/account', { name: 'Nom', pad })).status, 413)
        // Les autres routes gardent la limite de 2 Mo
        const course = await c.upload([{ name: 'c.txt', content: 'cours' }])
        assert.equal((await c.post(`/api/courses/${course.data.id}/flashcards`, { front: 'F', back: 'B', pad })).status, 201)
    })
})

describe('Limiteur de connexion par IP seule', () => {
    const server = new TestServer({ LOGIN_IP_RATE_LIMIT: '3' })
    before(() => server.start())
    after(() => server.cleanup())

    it('échecs sur des emails différents → 429 au-delà de LOGIN_IP_RATE_LIMIT, même depuis un appareil de confiance', async () => {
        const trusted = server.client()
        await trusted.register({ email: 'titulaire-ip@exemple.fr', password: 'motdepasse-titulaire' })
        assert.ok(trusted.cookies.has(DEVICE_COOKIE), 'cookie appareil posé à l\'inscription')
        for (let i = 0; i < 3; i++) {
            assert.equal((await server.client().login(`victime${i}@exemple.fr`, 'motdepasse-commun')).status, 401)
        }
        const res = await server.client().login('victime99@exemple.fr', 'motdepasse-commun')
        assert.equal(res.status, 429)
        assert.equal((await trusted.login('titulaire-ip@exemple.fr', 'motdepasse-titulaire')).status, 429)
    })
})

// LOGIN_DELAY_AFTER=3 : délai de 2^(n-3) s à partir de 3 échecs ; LOGIN_LOCKOUT_THRESHOLD=4 : 429 à partir de 4
describe('Ralentissement progressif par email et appareil de confiance', () => {
    const server = new TestServer({ LOGIN_DELAY_AFTER: '3', LOGIN_LOCKOUT_THRESHOLD: '4' })
    let owner, other
    before(async () => {
        await server.start()
        owner = server.client()
        await owner.register({ email: 'titulaire@exemple.fr', password: 'motdepasse-titulaire' })
        other = server.client()
        await other.register({ email: 'autre@exemple.fr', password: 'motdepasse-autre' })
    })
    after(() => server.cleanup())

    async function timedLogin(email, password, client = server.client()) {
        const t0 = performance.now()
        const res = await client.login(email, password)
        return { status: res.status, error: res.data?.error, ms: performance.now() - t0, res }
    }

    it('même séquence de statuts et délais comparables pour un email existant et un email inconnu', async () => {
        const known = []
        const unknown = []
        for (let i = 0; i < 5; i++) {
            const [a, b] = await Promise.all([
                timedLogin('titulaire@exemple.fr', `mauvais-${i}-xxxx`),
                timedLogin('inconnu@exemple.fr', `mauvais-${i}-xxxx`),
            ])
            known.push(a)
            unknown.push(b)
        }
        assert.deepEqual(known.map((r) => r.status), [401, 401, 401, 401, 429])
        assert.deepEqual(unknown.map((r) => r.status), known.map((r) => r.status))
        assert.deepEqual(unknown.map((r) => r.error), known.map((r) => r.error))
        // 4e essai : délai d'environ 1 s ; 5e : environ 2 s
        for (const list of [known, unknown]) {
            assert.ok(list[3].ms >= 900, `4e essai trop rapide (${Math.round(list[3].ms)} ms)`)
            assert.ok(list[4].ms >= 1900, `5e essai trop rapide (${Math.round(list[4].ms)} ms)`)
        }
        for (let i = 0; i < 5; i++) {
            const diff = Math.abs(known[i].ms - unknown[i].ms)
            assert.ok(diff < 1000, `essai ${i + 1} : ${Math.round(known[i].ms)} ms contre ${Math.round(unknown[i].ms)} ms`)
        }
    })

    it('au-delà du seuil : bon mot de passe SANS cookie appareil → 429', async () => {
        const res = await timedLogin('titulaire@exemple.fr', 'motdepasse-titulaire')
        assert.equal(res.status, 429)
        assert.ok(!res.res.setCookies.some((l) => l.startsWith('f4l_session=') && !/Max-Age=0|1970/i.test(l)))
    })

    it('cookie appareil falsifié ou d\'un autre compte → 429', async () => {
        const fromOther = server.client()
        fromOther.setCookie(DEVICE_COOKIE, other.cookies.get(DEVICE_COOKIE))
        assert.equal((await fromOther.login('titulaire@exemple.fr', 'motdepasse-titulaire')).status, 429)

        // Charge utile désignant le titulaire, signature inventée
        const [, signature] = owner.cookies.get(DEVICE_COOKIE).split('.')
        const payload = Buffer.from(JSON.stringify({ u: owner.user.id, n: 'x', e: Date.now() + 1e9 })).toString('base64url')
        for (const value of [`${payload}.${signature}`, `${payload}.AAAA`, payload, 'n.importe.quoi']) {
            const forged = server.client()
            forged.setCookie(DEVICE_COOKIE, value)
            assert.equal((await forged.login('titulaire@exemple.fr', 'motdepasse-titulaire')).status, 429, value)
        }
    })

    it('avec le cookie appareil de ce compte → 200, sans délai', async () => {
        const device = server.client()
        device.setCookie(DEVICE_COOKIE, owner.cookies.get(DEVICE_COOKIE))
        const res = await timedLogin('titulaire@exemple.fr', 'motdepasse-titulaire', device)
        assert.equal(res.status, 200)
        assert.ok(res.ms < 1500, `${Math.round(res.ms)} ms`)
        // Le cookie appareil n'exempte pas d'un mauvais mot de passe
        assert.equal((await device.login('titulaire@exemple.fr', 'pas-le-bon-xx')).status, 401)
    })

    it('le succès du titulaire ne libère pas l\'attaquant', async () => {
        assert.equal((await server.client().login('titulaire@exemple.fr', 'motdepasse-titulaire')).status, 429)
    })

    it('aucun compteur d\'échecs en base (failedLogins / lockedUntil)', async () => {
        for (const u of server.readDb().users) {
            assert.ok(!('failedLogins' in u), 'failedLogins')
            assert.ok(!('lockedUntil' in u), 'lockedUntil')
        }
        assert.ok(!JSON.stringify(server.readDb()).includes('inconnu@exemple.fr'))
    })
})

describe('Réponses des examens, ADMIN_EMAIL, stats admin, create-admin', () => {
    const ADMIN = { email: 'chef@exemple.fr', name: 'Chef', password: 'motdepasse-chef' }
    const server = new TestServer({ ADMIN_EMAIL: 'reserve@exemple.fr' })
    before(async () => {
        await server.createAdmin(ADMIN)
        await server.start()
    })
    after(() => server.cleanup())

    it('inscription locale avec ADMIN_EMAIL → 409, même message qu\'un email pris', async () => {
        const res = await server.client().post('/api/auth/register', { name: 'Pirate', email: ' Reserve@Exemple.fr ', password: 'motdepasse-pirate' })
        assert.equal(res.status, 409)
        assert.equal(res.data.error, 'Un compte existe déjà avec cet email.')
        assert.ok(!server.readDb().users.some((u) => u.email === 'reserve@exemple.fr'))
    })

    it('GET /api/exams/:id sans les réponses ; GET /api/attempts/:id avec', async () => {
        const c = server.client()
        await c.register({ email: 'eleve@exemple.fr' })
        const courseId = (await c.upload([{ name: 'c.txt', content: 'cours' }])).data.id
        const examId = crypto.randomUUID()
        const attemptId = crypto.randomUUID()
        await server.editDb((db) => {
            const exam = makeExam({ id: examId, userId: c.user.id, courseId })
            exam.questions.push(
                { type: 'trou', question: 'Capitale : ___', options: [], correct_index: null, correct_bool: null, accepted_answers: ['Paris'], expected_answer: '', explanation: 'Paris', topic: 'Géo' },
                { type: 'ouverte', question: 'Explique', options: [], correct_index: null, correct_bool: null, accepted_answers: [], expected_answer: 'Réponse modèle', explanation: 'Détail', topic: 'Géo' },
            )
            db.exams.push(exam)
            db.attempts.push({ ...makeAttempt({ id: attemptId, userId: c.user.id, courseId, examId }), total: 4 })
        })
        const exam = await c.get(`/api/exams/${examId}`)
        assert.equal(exam.status, 200)
        assert.equal(exam.data.questions.length, 4)
        const text = JSON.stringify(exam.data)
        for (const key of ['correct_index', 'correct_bool', 'accepted_answers', 'expected_answer', 'explanation']) {
            assert.ok(!text.includes(`"${key}"`), `GET /api/exams/:id expose ${key}`)
        }
        assert.deepEqual(exam.data.questions[0].options, ['1', '2', '3', '4'], 'les propositions du QCM restent visibles')

        // La liste des examens du cours ne contient pas non plus les questions
        assert.ok(!JSON.stringify((await c.get(`/api/courses/${courseId}`)).data).includes('correct_index'))

        const attempt = await c.get(`/api/attempts/${attemptId}`)
        assert.equal(attempt.status, 200)
        const qs = attempt.data.exam.questions
        assert.equal(qs[0].correct_index, 1)
        assert.equal(qs[1].correct_bool, true)
        assert.deepEqual(qs[2].accepted_answers, ['Paris'])
        assert.equal(qs[3].expected_answer, 'Réponse modèle')
        assert.ok(qs.every((q) => q.explanation))
    })

    it('stats admin : `admins` exclut les admins désactivés', async () => {
        const admin = server.client()
        assert.equal((await admin.login(ADMIN.email, ADMIN.password)).status, 200)
        const other = server.client()
        await other.register({ email: 'admin2@exemple.fr' })
        assert.equal((await admin.get('/api/admin/stats')).data.admins, 1)
        await admin.patch(`/api/admin/users/${other.user.id}`, { role: 'admin' })
        assert.equal((await admin.get('/api/admin/stats')).data.admins, 2)
        await admin.patch(`/api/admin/users/${other.user.id}`, { disabled: true })
        assert.equal((await admin.get('/api/admin/stats')).data.admins, 1)
    })

    it('create-admin sur un compte existant (serveur démarré) : nouveau mot de passe imposé, sessions révoquées, Google délié', async () => {
        const victim = server.client()
        await victim.register({ name: 'Squatteur', email: 'futur-admin@exemple.fr', password: 'ancien-mot-de-passe' })
        const second = server.client()
        await second.login('futur-admin@exemple.fr', 'ancien-mot-de-passe')
        await server.editDb((db) => { db.users.find((u) => u.email === 'futur-admin@exemple.fr').googleId = 'sub-squatteur' })
        assert.equal((await victim.get('/api/auth/me')).status, 200)

        const out = await server.createAdmin({ email: 'futur-admin@exemple.fr', password: 'nouveau-mot-de-passe', existing: true })
        assert.match(out, /promu/i)

        assert.equal((await victim.get('/api/auth/me')).status, 401, 'session révoquée')
        assert.equal((await second.get('/api/auth/me')).status, 401, 'session révoquée')
        assert.equal((await server.client().login('futur-admin@exemple.fr', 'ancien-mot-de-passe')).status, 401)
        const c = server.client()
        const res = await c.login('futur-admin@exemple.fr', 'nouveau-mot-de-passe')
        assert.equal(res.status, 200)
        assert.equal(res.data.user.role, 'admin')
        assert.equal(res.data.user.google, false)
        assert.equal(server.readDb().users.find((u) => u.email === 'futur-admin@exemple.fr').googleId, null)
    })

    it('create-admin sur un compte existant (serveur arrêté) : même effet', async () => {
        const u = server.client()
        await u.register({ email: 'hors-ligne@exemple.fr', password: 'ancien-mot-de-passe' })
        await server.stop()
        await server.createAdmin({ email: 'hors-ligne@exemple.fr', password: 'nouveau-mot-de-passe', existing: true })
        await server.start()
        assert.equal((await u.get('/api/auth/me')).status, 401)
        assert.equal((await server.client().login('hors-ligne@exemple.fr', 'ancien-mot-de-passe')).status, 401)
        assert.equal((await server.client().login('hors-ligne@exemple.fr', 'nouveau-mot-de-passe')).data.user.role, 'admin')
    })
})

describe('Quota IA global journalier', () => {
    const server = new TestServer({ AI_GLOBAL_DAILY_LIMIT: '1' })
    before(() => server.start())
    after(() => server.cleanup())

    it('au-delà de AI_GLOBAL_DAILY_LIMIT générations (tous utilisateurs) → 429', async () => {
        const a = server.client()
        await a.register({ email: 'ia1@exemple.fr' })
        const courseA = (await a.upload([{ name: 'c.txt', content: 'cours' }])).data.id
        // Sans clé Anthropic, la génération échoue (500) mais consomme le quota
        assert.notEqual((await a.post(`/api/courses/${courseA}/exams`, { type: 'qcm' })).status, 429)

        const b = server.client()
        await b.register({ email: 'ia2@exemple.fr' })
        const courseB = (await b.upload([{ name: 'c.txt', content: 'cours' }])).data.id
        const res = await b.post(`/api/courses/${courseB}/flashcards/generate`, {})
        assert.equal(res.status, 429)
        assert.equal(res.data.error, "Le quota quotidien de l'IA est atteint, réessaie demain.")

        // Le compteur est conservé en base : toujours bloqué après redémarrage
        await server.restart()
        assert.equal((await b.post(`/api/courses/${courseB}/exams`, { type: 'qcm' })).status, 429)
    })
})

describe('Démarrage', () => {
    it('TRUST_PROXY=true → le serveur refuse de démarrer', async () => {
        const server = new TestServer({ TRUST_PROXY: 'true' })
        try {
            await assert.rejects(() => server.start(), /TRUST_PROXY/)
        } finally {
            await server.cleanup()
        }
    })

    it('TRUST_PROXY=1 → démarrage normal', async () => {
        const server = new TestServer({ TRUST_PROXY: '1' })
        try {
            await server.start()
            assert.equal((await server.client().get('/api/auth/config')).status, 200)
        } finally {
            await server.cleanup()
        }
    })
})

// Vérifie que create-admin ne laisse pas passer un compte existant sans nouveau mot de passe
describe('create-admin : mot de passe obligatoire pour un compte existant', () => {
    const server = new TestServer()
    after(() => server.cleanup())

    it('mot de passe vide → échec, compte inchangé', async () => {
        await server.start()
        const u = server.client()
        await u.register({ email: 'sans-mdp@exemple.fr', password: 'ancien-mot-de-passe' })
        await server.stop()
        const code = await new Promise((resolve) => {
            const child = spawn(process.execPath, [path.join(ROOT, 'server', 'scripts', 'create-admin.js')], {
                cwd: ROOT, env: server.env(), stdio: ['pipe', 'ignore', 'ignore'],
            })
            child.on('exit', resolve)
            child.stdin.end('sans-mdp@exemple.fr\no\n\n\n')
        })
        assert.notEqual(code, 0)
        const user = server.readDb().users.find((x) => x.email === 'sans-mdp@exemple.fr')
        assert.equal(user.role, 'user')
    })
})
