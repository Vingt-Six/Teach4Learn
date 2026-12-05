import { describe, it, before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { TestServer, SESSION_COOKIE, makeExam, makeAttempt, makeFlashcard, injectSession, makeUser } from './helpers.js'

describe('Mon compte', () => {
    const server = new TestServer()
    before(() => server.start())
    after(() => server.cleanup())

    it('renommer : 200, nom nettoyé ; nom invalide → 400', async () => {
        const c = server.client()
        await c.register({ name: 'Ancien' })
        const res = await c.patch('/api/account', { name: '  Nouveau   Nom ' })
        assert.equal(res.status, 200)
        assert.equal(res.data.user.name, 'Nouveau Nom')
        assert.ok(!('passwordHash' in res.data.user))
        assert.equal((await c.get('/api/auth/me')).data.user.name, 'Nouveau Nom')
        assert.equal((await c.patch('/api/account', { name: '' })).status, 400)
        assert.equal((await c.patch('/api/account', { name: 'x'.repeat(61) })).status, 400)
        assert.equal((await c.patch('/api/account', {})).status, 400)
        // Champs non prévus ignorés (pas d'élévation de privilège)
        const sneaky = await c.patch('/api/account', { name: 'Ok', role: 'admin', email: 'autre@exemple.fr' })
        assert.equal(sneaky.data.user.role, 'user')
        assert.notEqual(sneaky.data.user.email, 'autre@exemple.fr')
    })

    it('changer de mot de passe : mauvais mot de passe actuel → refus', async () => {
        const c = server.client()
        await c.register({ email: 'mdp1@exemple.fr', password: 'ancien-mot-de-passe' })
        const wrong = await c.post('/api/account/password', { currentPassword: 'pas-le-bon-mdp', newPassword: 'nouveau-mot-de-passe' })
        assert.equal(wrong.status, 400)
        const missing = await c.post('/api/account/password', { newPassword: 'nouveau-mot-de-passe' })
        assert.equal(missing.status, 400)
        const tooShort = await c.post('/api/account/password', { currentPassword: 'ancien-mot-de-passe', newPassword: 'court' })
        assert.equal(tooShort.status, 400)
        assert.equal((await server.client().login('mdp1@exemple.fr', 'ancien-mot-de-passe')).status, 200, 'mot de passe inchangé')
    })

    it('changer de mot de passe : succès → autres sessions révoquées, la courante survit', async () => {
        const c = server.client()
        await c.register({ email: 'mdp2@exemple.fr', password: 'ancien-mot-de-passe' })
        const other = server.client()
        assert.equal((await other.login('mdp2@exemple.fr', 'ancien-mot-de-passe')).status, 200)
        const third = server.client()
        await third.login('mdp2@exemple.fr', 'ancien-mot-de-passe')

        const res = await c.post('/api/account/password', { currentPassword: 'ancien-mot-de-passe', newPassword: 'nouveau-mot-de-passe' })
        assert.equal(res.status, 204)
        assert.equal((await c.get('/api/auth/me')).status, 200, 'session courante conservée')
        assert.equal((await other.get('/api/auth/me')).status, 401, 'autre session révoquée')
        assert.equal((await third.get('/api/auth/me')).status, 401, 'autre session révoquée')
        assert.equal((await server.client().login('mdp2@exemple.fr', 'ancien-mot-de-passe')).status, 401)
        assert.equal((await server.client().login('mdp2@exemple.fr', 'nouveau-mot-de-passe')).status, 200)
    })

    it('logout-all : révoque les autres sessions, garde la courante', async () => {
        const c = server.client()
        await c.register({ email: 'all@exemple.fr', password: 'motdepasse-all' })
        const other = server.client()
        await other.login('all@exemple.fr', 'motdepasse-all')
        const res = await c.post('/api/account/logout-all')
        assert.equal(res.status, 204)
        assert.equal((await c.get('/api/auth/me')).status, 200)
        assert.equal((await other.get('/api/auth/me')).status, 401)
    })

    it('délier Google : compte sans mot de passe → 400 ; mot de passe exigé et vérifié', async () => {
        const googleOnly = makeUser({ email: 'google@exemple.fr', googleId: 'sub-google-only' })
        const withPassword = server.client()
        await withPassword.register({ email: 'gpw@exemple.fr', password: 'motdepasse-gpw' })
        let tokenGoogle
        await server.editDb((db) => {
            db.users.push(googleOnly)
            tokenGoogle = injectSession(db, googleOnly.id)
            db.users.find((u) => u.email === 'gpw@exemple.fr').googleId = 'sub-with-password'
        })
        const g = server.client()
        g.setCookie(SESSION_COOKIE, tokenGoogle)
        const me = await g.get('/api/auth/me')
        assert.equal(me.status, 200)
        assert.equal(me.data.user.hasPassword, false)
        assert.equal(me.data.user.google, true)
        assert.ok(!('googleId' in me.data.user))

        const refused = await g.post('/api/account/google/unlink', { password: 'nimporte-quoi-xx' })
        assert.equal(refused.status, 400)
        assert.equal(server.readDb().users.find((u) => u.id === googleOnly.id).googleId, 'sub-google-only')

        assert.equal((await withPassword.post('/api/account/google/unlink')).status, 400, 'mot de passe absent')
        assert.equal((await withPassword.post('/api/account/google/unlink', { password: 'mauvais-mdp-xx' })).status, 400)
        assert.equal(server.readDb().users.find((u) => u.email === 'gpw@exemple.fr').googleId, 'sub-with-password')

        const ok = await withPassword.post('/api/account/google/unlink', { password: 'motdepasse-gpw' })
        assert.equal(ok.status, 200)
        assert.equal(ok.data.user.google, false)
        assert.equal(server.readDb().users.find((u) => u.email === 'gpw@exemple.fr').googleId, null)
    })

    it('définir un premier mot de passe (compte Google seul) : 403 reauth_required sans ré-auth, OK avec', async () => {
        const u = makeUser({ email: 'gset@exemple.fr', googleId: 'sub-gset' })
        let token
        await server.editDb((db) => {
            db.users.push(u)
            token = injectSession(db, u.id)
        })
        const g = server.client()
        g.setCookie(SESSION_COOKIE, token)
        const refused = await g.post('/api/account/password', { newPassword: 'mot-de-passe-defini' })
        assert.equal(refused.status, 403)
        assert.equal(refused.data.code, 'reauth_required')
        assert.equal(server.readDb().users.find((x) => x.id === u.id).passwordHash, null)

        // Ré-auth expirée : toujours refusé
        await server.editDb((db) => {
            db.sessions.find((s) => s.userId === u.id).reauthUntil = new Date(Date.now() - 1000).toISOString()
        })
        assert.equal((await g.post('/api/account/password', { newPassword: 'mot-de-passe-defini' })).status, 403)

        await server.editDb((db) => {
            db.sessions.find((s) => s.userId === u.id).reauthUntil = new Date(Date.now() + 5 * 60e3).toISOString()
        })
        const set = await g.post('/api/account/password', { newPassword: 'mot-de-passe-defini' })
        assert.equal(set.status, 204)
        assert.equal((await g.get('/api/auth/me')).data.user.hasPassword, true)
        assert.equal((await server.client().login('gset@exemple.fr', 'mot-de-passe-defini')).status, 200)
    })

    it('suppression de compte : mauvais mot de passe → 400, rien n\'est supprimé', async () => {
        const c = server.client()
        await c.register({ email: 'del0@exemple.fr', password: 'motdepasse-del0' })
        assert.equal((await c.del('/api/account', { password: 'mauvais-mdp' })).status, 400)
        assert.equal((await c.del('/api/account', { confirm: 'SUPPRIMER' })).status, 400, 'confirm ne remplace pas le mot de passe')
        assert.equal((await c.get('/api/auth/me')).status, 200)
    })

    it('suppression de compte : purge des données, du dossier d\'uploads, ancien cookie → 401', async () => {
        const c = server.client()
        await c.register({ email: 'del@exemple.fr', password: 'motdepasse-del' })
        const keeper = server.client()
        await keeper.register({ email: 'garde@exemple.fr' })
        const keepCourse = (await keeper.upload([{ name: 'garde.txt', content: 'garde' }])).data.id

        const course = await c.upload([{ name: 'a.txt', content: 'aaa' }])
        assert.equal(course.status, 201)
        const courseId = course.data.id
        const course2 = (await c.upload([{ name: 'b.txt', content: 'bbb' }])).data.id
        const other = server.client()
        await other.login('del@exemple.fr', 'motdepasse-del')
        const examId = crypto.randomUUID()
        await server.editDb((db) => {
            db.exams.push(makeExam({ id: examId, userId: c.user.id, courseId }))
            db.attempts.push(makeAttempt({ userId: c.user.id, courseId, examId }))
            db.flashcards.push(makeFlashcard({ userId: c.user.id, courseId }))
        })
        assert.ok(fs.existsSync(path.join(server.uploadsDir, courseId)))
        assert.ok(fs.existsSync(path.join(server.uploadsDir, course2)))

        const oldCookie = c.clone()
        const res = await c.del('/api/account', { password: 'motdepasse-del' })
        assert.equal(res.status, 204)

        const db = server.readDb()
        assert.ok(!db.users.some((u) => u.id === c.user.id))
        for (const coll of ['sessions', 'courses', 'exams', 'attempts', 'flashcards']) {
            assert.equal(db[coll].filter((x) => x.userId === c.user.id).length, 0, `${coll} non purgé`)
        }
        assert.ok(!fs.existsSync(path.join(server.uploadsDir, courseId)), 'dossier d\'uploads supprimé')
        assert.ok(!fs.existsSync(path.join(server.uploadsDir, course2)), 'dossier d\'uploads supprimé')
        assert.equal((await oldCookie.get('/api/auth/me')).status, 401)
        assert.equal((await other.get('/api/auth/me')).status, 401)
        assert.equal((await server.client().login('del@exemple.fr', 'motdepasse-del')).status, 401)

        // Les données des autres sont intactes
        assert.ok(fs.existsSync(path.join(server.uploadsDir, keepCourse)))
        assert.equal((await keeper.get(`/api/courses/${keepCourse}`)).status, 200)

        // L'email est de nouveau libre
        assert.equal((await server.client().post('/api/auth/register', { name: 'Re', email: 'del@exemple.fr', password: 'motdepasse-solide' })).status, 201)
    })

    it('suppression d\'un compte sans mot de passe : ré-auth Google récente + confirm "SUPPRIMER"', async () => {
        const u = makeUser({ email: 'gdel@exemple.fr', googleId: 'sub-del' })
        let token
        await server.editDb((db) => {
            db.users.push(u)
            token = injectSession(db, u.id)
        })
        const g = server.client()
        g.setCookie(SESSION_COOKIE, token)
        const refused = await g.del('/api/account', { confirm: 'SUPPRIMER' })
        assert.equal(refused.status, 403)
        assert.equal(refused.data.code, 'reauth_required')
        assert.ok(server.readDb().users.some((x) => x.id === u.id))

        await server.editDb((db) => {
            db.sessions.find((s) => s.userId === u.id).reauthUntil = new Date(Date.now() + 5 * 60e3).toISOString()
        })
        assert.equal((await g.del('/api/account', { confirm: 'oui' })).status, 400)
        assert.equal((await g.del('/api/account', {})).status, 400)
        assert.equal((await g.del('/api/account', { confirm: 'SUPPRIMER' })).status, 204)
        assert.equal((await g.get('/api/auth/me')).status, 401)
        assert.ok(!server.readDb().users.some((x) => x.id === u.id))
    })
})
