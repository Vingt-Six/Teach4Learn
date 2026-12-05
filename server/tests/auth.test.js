import { describe, it, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { TestServer, SESSION_COOKIE } from './helpers.js'

const SENSITIVE = ['passwordHash', 'googleId', 'password', 'tokenHash', 'disabled']

function assertPublicUser(user) {
    assert.deepEqual(Object.keys(user).sort(), ['createdAt', 'email', 'google', 'hasPassword', 'id', 'name', 'role'])
    for (const key of SENSITIVE) assert.ok(!(key in user), `champ sensible exposé : ${key}`)
}

describe('Inscription, /me et déconnexion', () => {
    const server = new TestServer()
    before(() => server.start())
    after(() => server.cleanup())

    it('inscription : 201, cookie HttpOnly + SameSite=Lax, utilisateur public', async () => {
        const c = server.client()
        const res = await c.post('/api/auth/register', { name: '  Alice   Martin ', email: '  Alice@Exemple.FR ', password: 'motdepasse-solide' })
        assert.equal(res.status, 201)
        assertPublicUser(res.data.user)
        assert.equal(res.data.user.email, 'alice@exemple.fr', 'email normalisé')
        assert.equal(res.data.user.name, 'Alice Martin')
        assert.equal(res.data.user.role, 'user', "l'inscription locale ne donne jamais le rôle admin")
        assert.equal(res.data.user.hasPassword, true)
        assert.equal(res.data.user.google, false)

        const cookie = res.setCookies.find((l) => l.startsWith(`${SESSION_COOKIE}=`))
        assert.ok(cookie, 'cookie de session posé')
        assert.match(cookie, /;\s*HttpOnly/i)
        assert.match(cookie, /;\s*SameSite=Lax/i)
        assert.match(cookie, /;\s*Path=\//i)
        const token = cookie.split(';')[0].split('=')[1]
        assert.ok(token.length >= 40, 'jeton long et aléatoire')

        // Seul le SHA-256 du jeton est stocké
        const db = server.readDb()
        assert.ok(!JSON.stringify(db.sessions).includes(token), 'le jeton brut ne doit pas être en base')
        assert.match(db.users[0].passwordHash, /^scrypt\$131072\$8\$1\$/)

        const me = await c.get('/api/auth/me')
        assert.equal(me.status, 200)
        assertPublicUser(me.data.user)
        assert.equal(me.data.user.id, res.data.user.id)
        assert.equal(me.headers.get('cache-control'), 'no-store')
        assert.equal(me.headers.get('x-powered-by'), null)
    })

    it('doublon (même email, casse différente) → 409', async () => {
        const c = server.client()
        await c.register({ email: 'doublon@exemple.fr' })
        const res = await server.client().post('/api/auth/register', { name: 'Autre', email: 'DOUBLON@exemple.fr ', password: 'motdepasse-solide' })
        assert.equal(res.status, 409)
        assert.equal(res.data.error, 'Un compte existe déjà avec cet email.')
    })

    const invalid = [
        ['email invalide', { name: 'X', email: 'pas-un-email', password: 'motdepasse-solide' }],
        ['email vide', { name: 'X', email: '', password: 'motdepasse-solide' }],
        ['email trop long', { name: 'X', email: `${'a'.repeat(250)}@ex.fr`, password: 'motdepasse-solide' }],
        ['mot de passe de 9 caractères', { name: 'X', email: 'p9@exemple.fr', password: '123456789' }],
        ['mot de passe de 129 caractères', { name: 'X', email: 'p129@exemple.fr', password: 'a'.repeat(129) }],
        ['mot de passe non chaîne', { name: 'X', email: 'pnum@exemple.fr', password: 12345678901 }],
        ['nom vide', { name: '   ', email: 'nom@exemple.fr', password: 'motdepasse-solide' }],
        ['nom absent', { email: 'nom2@exemple.fr', password: 'motdepasse-solide' }],
        ['nom de 61 caractères', { name: 'n'.repeat(61), email: 'nom3@exemple.fr', password: 'motdepasse-solide' }],
    ]
    for (const [label, body] of invalid) {
        it(`validation : ${label} → 400 sans cookie`, async () => {
            const res = await server.client().post('/api/auth/register', body)
            assert.equal(res.status, 400)
            assert.equal(typeof res.data.error, 'string')
            assert.equal(res.setCookies.filter((l) => l.startsWith(`${SESSION_COOKIE}=`) && !/Max-Age=0|1970/i.test(l)).length, 0)
        })
    }

    it('bornes acceptées : mot de passe de 10 et de 128 caractères', async () => {
        assert.equal((await server.client().post('/api/auth/register', { name: 'A', email: 'p10@exemple.fr', password: 'a'.repeat(10) })).status, 201)
        assert.equal((await server.client().post('/api/auth/register', { name: 'B', email: 'p128@exemple.fr', password: 'a'.repeat(128) })).status, 201)
    })

    it('/me sans session → 401 ; cookie bidon → 401', async () => {
        assert.equal((await server.client().get('/api/auth/me')).status, 401)
        const c = server.client()
        c.setCookie(SESSION_COOKIE, 'jeton-invente')
        assert.equal((await c.get('/api/auth/me')).status, 401)
    })

    it('déconnexion : 204, cookie effacé, ancien cookie invalidé côté serveur', async () => {
        const c = server.client()
        await c.register()
        const stolen = c.clone()
        const res = await c.post('/api/auth/logout')
        assert.equal(res.status, 204)
        assert.ok(res.setCookies.some((l) => l.startsWith(`${SESSION_COOKIE}=;`) || /f4l_session=.*(Max-Age=0|1970)/i.test(l)), 'cookie effacé')
        assert.equal((await c.get('/api/auth/me')).status, 401)
        assert.equal((await stolen.get('/api/auth/me')).status, 401, "l'ancien cookie ne doit plus fonctionner")
        assert.equal((await stolen.get('/api/courses')).status, 401)
    })
})

describe('Connexion', () => {
    const server = new TestServer()
    let alice
    before(async () => {
        await server.start()
        alice = server.client()
        await alice.register({ email: 'alice@exemple.fr', password: 'motdepasse-alice' })
    })
    after(() => server.cleanup())

    it('succès : 200, utilisateur public, nouveau jeton à chaque connexion', async () => {
        const c = server.client()
        const res = await c.login(' ALICE@exemple.fr', 'motdepasse-alice')
        assert.equal(res.status, 200)
        assertPublicUser(res.data.user)
        const token = c.cookies.get(SESSION_COOKIE)
        assert.ok(token)
        assert.notEqual(token, alice.cookies.get(SESSION_COOKIE))
        assert.equal((await c.get('/api/auth/me')).data.user.email, 'alice@exemple.fr')

        // Reconnexion depuis le même navigateur : nouveau jeton, l'ancien est supprimé
        const old = c.clone()
        await c.login('alice@exemple.fr', 'motdepasse-alice')
        assert.notEqual(c.cookies.get(SESSION_COOKIE), token)
        assert.equal((await old.get('/api/auth/me')).status, 401)
    })

    it('mauvais mot de passe et email inconnu → même statut et même message', async () => {
        const wrong = await server.client().login('alice@exemple.fr', 'mauvais-mot-de-passe')
        const unknown = await server.client().login('inconnu@exemple.fr', 'mauvais-mot-de-passe')
        assert.equal(wrong.status, 401)
        assert.equal(unknown.status, 401)
        assert.deepEqual(wrong.data, unknown.data)
        assert.equal(wrong.data.error, 'Email ou mot de passe incorrect.')
        assert.equal(wrong.setCookies.filter((l) => l.startsWith(`${SESSION_COOKIE}=`) && !/Max-Age=0|1970/i.test(l)).length, 0)
    })

    it('champs manquants → 401 générique (pas de crash)', async () => {
        const res = await server.client().post('/api/auth/login', {})
        assert.equal(res.status, 401)
        assert.equal(res.data.error, 'Email ou mot de passe incorrect.')
    })

    it('compte désactivé → 403 et sessions existantes révoquées', async () => {
        const bob = server.client()
        await bob.register({ email: 'bob@exemple.fr', password: 'motdepasse-bob' })
        await server.editDb((db) => {
            db.users.find((u) => u.email === 'bob@exemple.fr').disabled = true
        })
        assert.equal((await bob.get('/api/auth/me')).status, 401, 'session d\'un compte désactivé refusée')
        const res = await server.client().login('bob@exemple.fr', 'motdepasse-bob')
        assert.equal(res.status, 403)
        assert.equal(res.data.error, 'Ce compte est désactivé.')
        // Mauvais mot de passe sur un compte désactivé : message générique (pas de fuite)
        const wrong = await server.client().login('bob@exemple.fr', 'pas-le-bon-mdp')
        assert.equal(wrong.status, 401)
    })
})

describe('Limitation de débit', () => {
    const server = new TestServer({ LOGIN_RATE_LIMIT: '3', REGISTER_RATE_LIMIT: '2' })
    before(() => server.start())
    after(() => server.cleanup())

    it('connexion : 429 après LOGIN_RATE_LIMIT échecs (même bon mot de passe ensuite)', async () => {
        const c = server.client()
        await c.register({ email: 'cible@exemple.fr', password: 'motdepasse-cible' })
        for (let i = 0; i < 3; i++) {
            assert.equal((await server.client().login('cible@exemple.fr', 'mauvais-mdp-xx')).status, 401)
        }
        const blocked = await server.client().login('cible@exemple.fr', 'mauvais-mdp-xx')
        assert.equal(blocked.status, 429)
        assert.equal(typeof blocked.data.error, 'string')
        const evenGood = await server.client().login('cible@exemple.fr', 'motdepasse-cible')
        assert.equal(evenGood.status, 429)
        // Clé IP + email : un autre email n'est pas bloqué
        assert.equal((await server.client().login('autre@exemple.fr', 'mauvais-mdp-xx')).status, 401)
    })

    it('inscription : 429 après REGISTER_RATE_LIMIT inscriptions', async () => {
        // 1 inscription déjà faite dans le test précédent
        assert.equal((await server.client().post('/api/auth/register', { name: 'A', email: 'r1@exemple.fr', password: 'motdepasse-solide' })).status, 201)
        const res = await server.client().post('/api/auth/register', { name: 'B', email: 'r2@exemple.fr', password: 'motdepasse-solide' })
        assert.equal(res.status, 429)
    })
})

describe('Expiration de session', () => {
    const server = new TestServer()
    before(() => server.start())
    after(() => server.cleanup())

    it('expiration absolue (expiresAt dépassé) → 401', async () => {
        const c = server.client()
        await c.register({ email: 'exp1@exemple.fr' })
        assert.equal((await c.get('/api/auth/me')).status, 200)
        await server.editDb((db) => {
            const user = db.users.find((u) => u.email === 'exp1@exemple.fr')
            for (const s of db.sessions.filter((x) => x.userId === user.id)) s.expiresAt = new Date(Date.now() - 1000).toISOString()
        })
        assert.equal((await c.get('/api/auth/me')).status, 401)
        assert.equal(server.readDb().sessions.filter((s) => s.userId === c.user.id).length, 0, 'session purgée')
    })

    it('inactivité de plus de 7 jours (lastSeenAt ancien) → 401', async () => {
        const c = server.client()
        await c.register({ email: 'exp2@exemple.fr' })
        await server.editDb((db) => {
            const user = db.users.find((u) => u.email === 'exp2@exemple.fr')
            for (const s of db.sessions.filter((x) => x.userId === user.id)) s.lastSeenAt = new Date(Date.now() - 8 * 24 * 3600e3).toISOString()
        })
        assert.equal((await c.get('/api/auth/me')).status, 401)
    })

    it('expiration pendant que le serveur tourne (sans redémarrage) → 401', async () => {
        const c = server.client()
        await c.register({ email: 'exp3@exemple.fr' })
        // Session presque expirée (inactivité de 7 j moins 1,5 s), écrite avant démarrage
        await server.editDb((db) => {
            const user = db.users.find((u) => u.email === 'exp3@exemple.fr')
            for (const s of db.sessions.filter((x) => x.userId === user.id)) s.expiresAt = new Date(Date.now() + 1500).toISOString()
        })
        assert.equal((await c.get('/api/auth/me')).status, 200)
        await new Promise((r) => setTimeout(r, 2000))
        assert.equal((await c.get('/api/auth/me')).status, 401)
    })

    it('session valide survit au redémarrage', async () => {
        const c = server.client()
        await c.register({ email: 'exp4@exemple.fr' })
        await server.restart()
        assert.equal((await c.get('/api/auth/me')).status, 200)
    })
})
