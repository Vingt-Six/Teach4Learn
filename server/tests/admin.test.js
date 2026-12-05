import { describe, it, before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { TestServer, makeExam, makeFlashcard } from './helpers.js'

const ADMIN = { email: 'admin@exemple.fr', name: 'Admin', password: 'motdepasse-admin' }

describe('Administration', () => {
    const server = new TestServer()
    let admin, user, orphanCourse
    const fakeId = crypto.randomUUID()

    before(async () => {
        // Donnée « d'avant les comptes » (sans userId) : rattachée à l'admin par create-admin
        orphanCourse = crypto.randomUUID()
        fs.writeFileSync(server.dbFile, JSON.stringify({
            courses: [{ id: orphanCourse, title: 'Cours historique', files: [], createdAt: new Date().toISOString() }],
        }))
        await server.createAdmin(ADMIN)
        await server.start()
        admin = server.client()
        const res = await admin.login(ADMIN.email, ADMIN.password)
        assert.equal(res.status, 200, JSON.stringify(res.data))
        assert.equal(res.data.user.role, 'admin')
        admin.user = res.data.user
        user = server.client()
        await user.register({ name: 'Normal', email: 'normal@exemple.fr', password: 'motdepasse-normal' })
    })
    after(() => server.cleanup())

    it('create-admin (sans TTY) crée l\'admin et lui rattache les données orphelines', async () => {
        const courses = await admin.get('/api/courses')
        assert.deepEqual(courses.data.map((c) => c.id), [orphanCourse])
        assert.equal((await user.get(`/api/courses/${orphanCourse}`)).status, 404)
    })

    const routes = [
        ['get', '/api/admin/stats'],
        ['get', '/api/admin/users'],
        ['patch', () => `/api/admin/users/${admin.user.id}`, { role: 'user' }],
        ['patch', () => `/api/admin/users/${user.user.id}`, { role: 'admin' }],
        ['del', () => `/api/admin/users/${admin.user.id}`],
        ['patch', `/api/admin/users/${fakeId}`, { disabled: true }],
    ]
    for (const [method, url, body] of routes) {
        it(`utilisateur normal → 403 sur ${method.toUpperCase()} ${typeof url === 'string' ? url : 'users/:id'}`, async () => {
            const res = await user[method](typeof url === 'function' ? url() : url, body)
            assert.equal(res.status, 403)
        })
    }

    it('après les tentatives de l\'utilisateur normal, rien n\'a changé', async () => {
        const db = server.readDb()
        assert.equal(db.users.find((u) => u.email === ADMIN.email).role, 'admin')
        assert.equal(db.users.find((u) => u.email === 'normal@exemple.fr').role, 'user')
    })

    it('stats', async () => {
        const res = await admin.get('/api/admin/stats')
        assert.equal(res.status, 200)
        assert.deepEqual(res.data, { users: 2, admins: 1, courses: 1, exams: 0, attempts: 0, flashcards: 0 })
    })

    it('liste des utilisateurs sans hash ni googleId, avec compteurs', async () => {
        await user.upload([{ name: 'n.txt', content: 'note' }])
        const res = await admin.get('/api/admin/users')
        assert.equal(res.status, 200)
        assert.equal(res.data.length, 2)
        const text = JSON.stringify(res.data)
        assert.ok(!text.includes('scrypt$'), 'aucun hash')
        for (const u of res.data) {
            for (const key of ['passwordHash', 'googleId', 'tokenHash']) assert.ok(!(key in u), key)
            for (const key of ['id', 'name', 'email', 'role', 'hasPassword', 'google', 'createdAt', 'disabled', 'lastLoginAt', 'courseCount', 'examCount', 'attemptCount', 'flashcardCount']) {
                assert.ok(key in u, `champ manquant ${key}`)
            }
        }
        const normal = res.data.find((u) => u.email === 'normal@exemple.fr')
        assert.equal(normal.courseCount, 1)
        assert.equal(normal.disabled, false)
    })

    it('actions sur soi-même → 400', async () => {
        assert.equal((await admin.patch(`/api/admin/users/${admin.user.id}`, { role: 'user' })).status, 400)
        assert.equal((await admin.patch(`/api/admin/users/${admin.user.id}`, { disabled: true })).status, 400)
        assert.equal((await admin.del(`/api/admin/users/${admin.user.id}`)).status, 400)
        assert.equal((await admin.get('/api/auth/me')).data.user.role, 'admin')
    })

    it('utilisateur inexistant → 404 ; valeurs invalides → 400', async () => {
        assert.equal((await admin.patch(`/api/admin/users/${fakeId}`, { role: 'admin' })).status, 404)
        assert.equal((await admin.del(`/api/admin/users/${fakeId}`)).status, 404)
        assert.equal((await admin.patch(`/api/admin/users/${user.user.id}`, { role: 'superadmin' })).status, 400)
        assert.equal((await admin.patch(`/api/admin/users/${user.user.id}`, { disabled: 'oui' })).status, 400)
        assert.equal(server.readDb().users.find((u) => u.id === user.user.id).role, 'user')
    })

    it('promouvoir puis rétrograder', async () => {
        const up = await admin.patch(`/api/admin/users/${user.user.id}`, { role: 'admin' })
        assert.equal(up.status, 200)
        assert.equal(up.data.role, 'admin')
        assert.ok(!('passwordHash' in up.data))
        assert.equal((await user.get('/api/admin/stats')).status, 200)
        const down = await admin.patch(`/api/admin/users/${user.user.id}`, { role: 'user' })
        assert.equal(down.data.role, 'user')
        assert.equal((await user.get('/api/admin/stats')).status, 403)
    })

    it('désactiver révoque les sessions de la cible ; réactiver permet de se reconnecter', async () => {
        const second = server.client()
        await second.login('normal@exemple.fr', 'motdepasse-normal')
        const res = await admin.patch(`/api/admin/users/${user.user.id}`, { disabled: true })
        assert.equal(res.status, 200)
        assert.equal(res.data.disabled, true)
        assert.equal((await user.get('/api/auth/me')).status, 401)
        assert.equal((await second.get('/api/auth/me')).status, 401)
        assert.equal(server.readDb().sessions.filter((s) => s.userId === user.user.id).length, 0)
        assert.equal((await server.client().login('normal@exemple.fr', 'motdepasse-normal')).status, 403)
        assert.equal((await admin.get('/api/auth/me')).status, 200, 'la session admin n\'est pas touchée')

        await admin.patch(`/api/admin/users/${user.user.id}`, { disabled: false })
        const again = await user.login('normal@exemple.fr', 'motdepasse-normal')
        assert.equal(again.status, 200)
    })

    it('supprimer un utilisateur : purge complète', async () => {
        const victim = server.client()
        await victim.register({ email: 'victime@exemple.fr', password: 'motdepasse-victime' })
        const courseId = (await victim.upload([{ name: 'v.txt', content: 'v' }])).data.id
        await server.editDb((db) => {
            db.exams.push(makeExam({ userId: victim.user.id, courseId }))
            db.flashcards.push(makeFlashcard({ userId: victim.user.id, courseId }))
        })
        const res = await admin.del(`/api/admin/users/${victim.user.id}`)
        assert.equal(res.status, 204)
        const db = server.readDb()
        assert.ok(!db.users.some((u) => u.id === victim.user.id))
        for (const coll of ['sessions', 'courses', 'exams', 'attempts', 'flashcards']) {
            assert.equal(db[coll].filter((x) => x.userId === victim.user.id).length, 0, coll)
        }
        assert.ok(!fs.existsSync(path.join(server.uploadsDir, courseId)))
        assert.equal((await victim.get('/api/auth/me')).status, 401)
    })

    it('le dernier admin ne peut pas supprimer son compte ; possible s\'il y a un autre admin', async () => {
        const res = await admin.del('/api/account', { password: ADMIN.password })
        assert.equal(res.status, 400)
        assert.equal((await admin.get('/api/auth/me')).status, 200)

        // Un admin désactivé ne compte pas comme « autre admin »
        const other = server.client()
        await other.register({ email: 'admin2@exemple.fr', password: 'motdepasse-admin2' })
        await admin.patch(`/api/admin/users/${other.user.id}`, { role: 'admin', disabled: true })
        assert.equal((await admin.del('/api/account', { password: ADMIN.password })).status, 400)

        await admin.patch(`/api/admin/users/${other.user.id}`, { disabled: false })
        await other.login('admin2@exemple.fr', 'motdepasse-admin2')
        assert.equal((await other.get('/api/admin/stats')).status, 200)
        assert.equal((await admin.del('/api/account', { password: ADMIN.password })).status, 204)
        assert.equal((await other.get('/api/admin/stats')).data.admins, 1)
    })
})
