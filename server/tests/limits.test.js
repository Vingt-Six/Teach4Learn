import { describe, it, before, after } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import { TestServer, makeExam, makeUser, injectSession, SESSION_COOKIE } from './helpers.js'

describe('Limitations complémentaires', () => {
    // Pas de clé Anthropic : chaque génération échoue (500) AVANT tout appel réseau,
    // mais consomme quand même le quota IA.
    const server = new TestServer({ LOGIN_RATE_LIMIT: '3', AI_RATE_LIMIT_PER_HOUR: '2' })
    before(() => server.start())
    after(() => server.cleanup())

    it('connexion : X-Forwarded-For ne permet pas de contourner la limite (TRUST_PROXY absent)', async () => {
        await server.client().register({ email: 'xff@exemple.fr', password: 'motdepasse-xff' })
        for (let i = 0; i < 3; i++) {
            const res = await server.client().post('/api/auth/login', { email: 'xff@exemple.fr', password: 'mauvais-mdp-xx' }, { headers: { 'x-forwarded-for': `203.0.113.${i}` } })
            assert.equal(res.status, 401)
        }
        const res = await server.client().post('/api/auth/login', { email: 'xff@exemple.fr', password: 'mauvais-mdp-xx' }, { headers: { 'x-forwarded-for': '198.51.100.7' } })
        assert.equal(res.status, 429)
    })

    it('connexion : un compte Google sans mot de passe → 401 générique', async () => {
        await server.editDb((db) => db.users.push(makeUser({ email: 'gonly@exemple.fr', googleId: 'sub-gonly' })))
        const res = await server.client().login('gonly@exemple.fr', 'nimporte-quoi-xx')
        assert.equal(res.status, 401)
        assert.equal(res.data.error, 'Email ou mot de passe incorrect.')
    })

    it('Mon compte : vérifications du mot de passe actuel limitées (429)', async () => {
        const c = server.client()
        await c.register({ email: 'brute@exemple.fr', password: 'motdepasse-brute' })
        for (let i = 0; i < 3; i++) {
            assert.equal((await c.post('/api/account/password', { currentPassword: `essai-${i}-xxxxx`, newPassword: 'nouveau-mot-de-passe' })).status, 400)
        }
        assert.equal((await c.post('/api/account/password', { currentPassword: 'motdepasse-brute', newPassword: 'nouveau-mot-de-passe' })).status, 429)
        assert.equal((await c.del('/api/account', { password: 'motdepasse-brute' })).status, 429)
        assert.equal((await c.get('/api/auth/me')).status, 200)
    })

    it('génération IA : quota par utilisateur (429 au-delà), un autre utilisateur n\'est pas bloqué', async () => {
        const a = server.client()
        await a.register({ email: 'ia-a@exemple.fr' })
        const course = (await a.upload([{ name: 'c.txt', content: 'cours' }])).data.id
        const statuses = []
        for (let i = 0; i < 2; i++) statuses.push((await a.post(`/api/courses/${course}/exams`, { type: 'qcm' })).status)
        assert.ok(statuses.every((s) => s !== 429), `quota atteint trop tôt : ${statuses}`)
        assert.equal((await a.post(`/api/courses/${course}/exams`, { type: 'qcm' })).status, 429)
        assert.equal((await a.post(`/api/courses/${course}/flashcards/generate`, {})).status, 429)

        const b = server.client()
        await b.register({ email: 'ia-b@exemple.fr' })
        const courseB = (await b.upload([{ name: 'c.txt', content: 'cours' }])).data.id
        assert.notEqual((await b.post(`/api/courses/${courseB}/exams`, { type: 'qcm' })).status, 429)
    })

    it('correction sans question ouverte : ne consomme pas le quota IA', async () => {
        const u = makeUser({ email: 'quiz@exemple.fr' })
        const courseId = crypto.randomUUID()
        const examId = crypto.randomUUID()
        let token
        await server.editDb((db) => {
            db.users.push(u)
            token = injectSession(db, u.id)
            db.courses.push({ id: courseId, userId: u.id, title: 'Quiz', files: [], createdAt: new Date().toISOString() })
            db.exams.push(makeExam({ id: examId, userId: u.id, courseId }))
        })
        const c = server.client()
        c.setCookie(SESSION_COOKIE, token)
        for (let i = 0; i < 4; i++) {
            assert.equal((await c.post(`/api/exams/${examId}/attempts`, { answers: [1, true] })).status, 201)
        }
    })

    it('flashcard : PATCH ne permet pas de changer userId / courseId (mass assignment)', async () => {
        const a = server.client()
        await a.register({ email: 'mass-a@exemple.fr' })
        const b = server.client()
        await b.register({ email: 'mass-b@exemple.fr' })
        const courseA = (await a.upload([{ name: 'a.txt', content: 'a' }])).data.id
        const courseB = (await b.upload([{ name: 'b.txt', content: 'b' }])).data.id
        const card = (await a.post(`/api/courses/${courseA}/flashcards`, { front: 'F', back: 'B', userId: b.user.id, courseId: courseB })).data
        assert.equal(card.courseId, courseA)
        await a.patch(`/api/flashcards/${card.id}`, { userId: b.user.id, courseId: courseB, id: 'x' })
        const stored = server.readDb().flashcards.find((f) => f.id === card.id)
        assert.equal(stored.userId, a.user.id)
        assert.equal(stored.courseId, courseA)
        assert.equal((await b.get(`/api/courses/${courseB}/flashcards`)).data.length, 0)
    })
})
