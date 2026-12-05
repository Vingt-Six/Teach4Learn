import { describe, it, before, after } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import { TestServer } from './helpers.js'

const id = crypto.randomUUID()

const PROTECTED = [
    ['GET', '/api/courses'],
    ['POST', '/api/courses'],
    ['GET', `/api/courses/${id}`],
    ['PATCH', `/api/courses/${id}`],
    ['DELETE', `/api/courses/${id}`],
    ['POST', `/api/courses/${id}/exams`],
    ['GET', `/api/courses/${id}/flashcards`],
    ['POST', `/api/courses/${id}/flashcards`],
    ['POST', `/api/courses/${id}/flashcards/generate`],
    ['GET', `/api/exams/${id}`],
    ['DELETE', `/api/exams/${id}`],
    ['POST', `/api/exams/${id}/attempts`],
    ['GET', '/api/attempts'],
    ['GET', `/api/attempts/${id}`],
    ['PATCH', `/api/flashcards/${id}`],
    ['DELETE', `/api/flashcards/${id}`],
    ['GET', '/api/auth/me'],
    ['PATCH', '/api/account'],
    ['POST', '/api/account/password'],
    ['POST', '/api/account/logout-all'],
    ['POST', '/api/account/google/unlink'],
    ['DELETE', '/api/account'],
    ['GET', '/api/admin/stats'],
    ['GET', '/api/admin/users'],
    ['PATCH', `/api/admin/users/${id}`],
    ['DELETE', `/api/admin/users/${id}`],
]

describe('Routes protégées sans session → 401', () => {
    const server = new TestServer()
    before(() => server.start())
    after(() => server.cleanup())

    for (const [method, url] of PROTECTED) {
        it(`${method} ${url.replace(id, ':id')} → 401`, async () => {
            const res = await server.client().request(method, url, { json: method === 'GET' ? undefined : {} })
            assert.equal(res.status, 401, `${method} ${url} : ${res.status}`)
            assert.equal(typeof res.data?.error, 'string')
        })
    }

    it('route API inconnue (connecté) → 404 JSON', async () => {
        const c = server.client()
        await c.register()
        const res = await c.get('/api/nexiste-pas')
        assert.equal(res.status, 404)
        assert.equal(typeof res.data.error, 'string')
    })
})

describe('Anti-CSRF', () => {
    const server = new TestServer()
    let c
    before(async () => {
        await server.start()
        c = server.client()
        await c.register({ email: 'csrf@exemple.fr', password: 'motdepasse-csrf' })
    })
    after(() => server.cleanup())

    it('POST avec Origin étranger → 403 (même authentifié)', async () => {
        const res = await c.post('/api/account/logout-all', {}, { headers: { origin: 'https://evil.example' } })
        assert.equal(res.status, 403)
        const rename = await c.patch('/api/account', { name: 'Piraté' }, { headers: { origin: 'https://evil.example' } })
        assert.equal(rename.status, 403)
        assert.equal((await c.get('/api/auth/me')).data.user.name, 'Testeur')
    })

    it('Origin proche mais différent (sous-domaine, schéma, port) → 403', async () => {
        const u = new URL(server.appUrl)
        for (const origin of [
            `${u.protocol}//evil.${u.host}`,
            `https://${u.host}`,
            `${u.protocol}//${u.hostname}:1`,
            `${server.appUrl}.evil.example`,
            'null',
        ]) {
            const res = await c.patch('/api/account', { name: 'Piraté' }, { headers: { origin } })
            assert.equal(res.status, 403, `Origin ${origin} accepté`)
        }
    })

    it('login / register / logout avec Origin étranger → 403', async () => {
        const evil = { headers: { origin: 'https://evil.example' } }
        assert.equal((await server.client().post('/api/auth/login', { email: 'csrf@exemple.fr', password: 'motdepasse-csrf' }, evil)).status, 403)
        assert.equal((await server.client().post('/api/auth/register', { name: 'x', email: 'x@exemple.fr', password: 'motdepasse-solide' }, evil)).status, 403)
        assert.equal((await c.post('/api/auth/logout', {}, evil)).status, 403)
        assert.equal((await c.get('/api/auth/me')).status, 200, 'session toujours valide')
    })

    it('sans Origin avec Sec-Fetch-Site: cross-site → 403', async () => {
        const res = await c.request('PATCH', '/api/account', { json: { name: 'Piraté' }, origin: false, headers: { 'sec-fetch-site': 'cross-site' } })
        assert.equal(res.status, 403)
        const del = await c.request('DELETE', '/api/account', { json: { password: 'motdepasse-csrf' }, origin: false, headers: { 'sec-fetch-site': 'cross-site' } })
        assert.equal(del.status, 403)
        assert.equal((await c.get('/api/auth/me')).status, 200)
    })

    it('Origin = APP_URL → accepté ; GET cross-site non bloqué', async () => {
        assert.equal((await c.patch('/api/account', { name: 'Légitime' })).status, 200)
        const res = await c.get('/api/courses', { headers: { origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' } })
        assert.equal(res.status, 200)
    })

    it('en-têtes de sécurité (helmet) présents', async () => {
        const res = await c.get('/api/auth/me')
        assert.ok(res.headers.get('content-security-policy'))
        assert.equal(res.headers.get('x-content-type-options'), 'nosniff')
        assert.equal(res.headers.get('x-powered-by'), null)
    })
})
