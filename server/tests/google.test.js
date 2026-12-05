import { describe, it, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { TestServer, OAUTH_COOKIE } from './helpers.js'

// Identifiants factices : aucun appel réseau vers Google n'est fait par ces tests
// (tous les callbacks testés échouent avant l'échange du code).
const FAKE = {
    GOOGLE_CLIENT_ID: 'client-de-test.apps.googleusercontent.com',
    GOOGLE_CLIENT_SECRET: 'secret-factice',
}

describe('Google désactivé', () => {
    const server = new TestServer()
    before(() => server.start())
    after(() => server.cleanup())

    it('/api/auth/config → google: false ; /api/auth/google → 404', async () => {
        assert.deepEqual((await server.client().get('/api/auth/config')).data, { google: false })
        assert.equal((await server.client().get('/api/auth/google?mode=login')).status, 404)
    })

    it('callback → redirection erreur=invalide vers APP_URL', async () => {
        const res = await server.client().get('/api/auth/google/callback?code=x&state=y')
        assert.equal(res.status, 302)
        assert.equal(res.headers.get('location'), `${server.appUrl}/#/connexion?erreur=invalide`)
    })
})

describe('Google configuré (identifiants factices)', () => {
    const server = new TestServer(FAKE)
    before(() => server.start())
    after(() => server.cleanup())

    it('/api/auth/config → google: true', async () => {
        assert.deepEqual((await server.client().get('/api/auth/config')).data, { google: true })
    })

    it('mode=login → 302 vers accounts.google.com avec state, nonce, PKCE S256 et cookie OAuth HttpOnly', async () => {
        const c = server.client()
        const res = await c.get('/api/auth/google?mode=login')
        assert.equal(res.status, 302)
        const url = new URL(res.headers.get('location'))
        assert.equal(url.protocol, 'https:')
        assert.equal(url.hostname, 'accounts.google.com')
        const p = url.searchParams
        assert.ok(p.get('state') && p.get('state').length >= 32, 'state')
        assert.ok(p.get('nonce') && p.get('nonce').length >= 32, 'nonce')
        assert.notEqual(p.get('state'), p.get('nonce'))
        assert.equal(p.get('code_challenge_method'), 'S256')
        assert.match(p.get('code_challenge') ?? '', /^[A-Za-z0-9_-]{43}$/)
        assert.equal(p.get('client_id'), FAKE.GOOGLE_CLIENT_ID)
        assert.equal(p.get('redirect_uri'), `${server.appUrl}/api/auth/google/callback`)
        assert.equal(p.get('response_type'), 'code')
        assert.ok(p.get('scope').split(' ').includes('openid'))
        assert.ok(!url.href.includes(FAKE.GOOGLE_CLIENT_SECRET), 'secret jamais exposé')

        const cookie = res.setCookies.find((l) => l.startsWith(`${OAUTH_COOKIE}=`))
        assert.ok(cookie, 'cookie OAuth posé')
        assert.match(cookie, /;\s*HttpOnly/i)
        assert.match(cookie, /;\s*SameSite=Lax/i)
        const value = cookie.split(';')[0].split('=')[1]
        assert.notEqual(value, p.get('state'), 'le cookie ne contient pas le state')
        assert.ok(!cookie.includes(p.get('nonce')))

        // Deux démarrages → state différents
        const res2 = await server.client().get('/api/auth/google?mode=login')
        assert.notEqual(new URL(res2.headers.get('location')).searchParams.get('state'), p.get('state'))
    })

    it('callback sans cookie → /#/connexion?erreur=invalide sur APP_URL', async () => {
        const c = server.client()
        const start = await c.get('/api/auth/google?mode=login')
        const state = new URL(start.headers.get('location')).searchParams.get('state')
        const res = await server.client().get(`/api/auth/google/callback?code=abc&state=${encodeURIComponent(state)}`)
        assert.equal(res.status, 302)
        assert.equal(res.headers.get('location'), `${server.appUrl}/#/connexion?erreur=invalide`)
        assert.ok(!res.setCookies.some((l) => /^f4l_session=[^;]+/.test(l) && !/Max-Age=0|1970/i.test(l)))
    })

    it('callback avec state falsifié → erreur=invalide ; la demande est à usage unique', async () => {
        const c = server.client()
        const start = await c.get('/api/auth/google?mode=login')
        const realState = new URL(start.headers.get('location')).searchParams.get('state')
        const forged = c.clone()

        const res = await c.get('/api/auth/google/callback?code=abc&state=etat-falsifie')
        assert.equal(res.status, 302)
        assert.equal(res.headers.get('location'), `${server.appUrl}/#/connexion?erreur=invalide`)
        assert.ok(res.setCookies.some((l) => l.startsWith(`${OAUTH_COOKIE}=`)), 'cookie OAuth effacé')

        // Rejouer le même cookie avec le vrai state : la demande a été consommée
        const replay = await forged.get(`/api/auth/google/callback?code=abc&state=${encodeURIComponent(realState)}`)
        assert.equal(replay.headers.get('location'), `${server.appUrl}/#/connexion?erreur=invalide`)
        assert.equal(server.readDb().users.length, 0)
        assert.equal(server.readDb().sessions.length, 0)
    })

    it('callback avec cookie OAuth inventé → erreur=invalide', async () => {
        const c = server.client()
        c.setCookie(OAUTH_COOKIE, 'identifiant-invente')
        const res = await c.get('/api/auth/google/callback?code=abc&state=xyz')
        assert.equal(res.headers.get('location'), `${server.appUrl}/#/connexion?erreur=invalide`)
    })

    it('callback avec error=access_denied → erreur=annule', async () => {
        const c = server.client()
        await c.get('/api/auth/google?mode=login')
        const res = await c.get('/api/auth/google/callback?error=access_denied')
        assert.equal(res.status, 302)
        assert.equal(res.headers.get('location'), `${server.appUrl}/#/connexion?erreur=annule`)
    })

    it('pas d\'open redirect : paramètres et en-têtes de redirection ignorés', async () => {
        const evil = 'https://evil.example/'
        const variants = [
            `/api/auth/google/callback?state=x&code=y&redirect=${encodeURIComponent(evil)}&next=${encodeURIComponent(evil)}&returnTo=${encodeURIComponent(evil)}`,
            `/api/auth/google/callback?error=${encodeURIComponent(evil)}`,
        ]
        for (const url of variants) {
            const c = server.client()
            await c.get('/api/auth/google?mode=login')
            const res = await c.get(url, { headers: { 'x-forwarded-host': 'evil.example', 'x-forwarded-proto': 'https', referer: evil } })
            assert.equal(res.status, 302)
            const location = res.headers.get('location')
            assert.ok(location.startsWith(`${server.appUrl}/#/`), location)
            assert.ok(!location.includes('evil'), location)
        }
        // Le démarrage du flux ne redirige que vers Google
        const start = await server.client().get(`/api/auth/google?mode=login&redirect_uri=${encodeURIComponent(evil)}`, { headers: { 'x-forwarded-host': 'evil.example' } })
        const p = new URL(start.headers.get('location')).searchParams
        assert.equal(p.get('redirect_uri'), `${server.appUrl}/api/auth/google/callback`)
    })

    it('GET ?mode=link supprimé : ne démarre aucun flux (avec ou sans session)', async () => {
        const anon = await server.client().get('/api/auth/google?mode=link')
        const c = server.client()
        await c.register({ email: 'getlink@exemple.fr' })
        const logged = await c.get('/api/auth/google?mode=link')
        for (const res of [anon, logged]) {
            assert.ok([302, 404].includes(res.status))
            const location = res.headers.get('location') ?? ''
            assert.ok(!location.includes('accounts.google.com'), location)
            if (location) assert.ok(location.startsWith(`${server.appUrl}/#/`), location)
            assert.ok(!res.setCookies.some((l) => l.startsWith(`${OAUTH_COOKIE}=`) && !/Max-Age=0|1970/i.test(l)))
        }
    })

    it('POST /api/account/google/link : sans session 401, mauvais mot de passe refusé', async () => {
        assert.equal((await server.client().post('/api/account/google/link', { password: 'x' })).status, 401)
        const c = server.client()
        await c.register({ email: 'lien-ko@exemple.fr', password: 'motdepasse-lien' })
        for (const body of [{}, { password: 'mauvais-mdp-xx' }]) {
            const res = await c.post('/api/account/google/link', body)
            assert.equal(res.status, 400)
            assert.ok(!res.data.url)
            assert.ok(!c.cookies.has(OAUTH_COOKIE), 'aucun flux OAuth démarré')
        }
    })

    it('POST /api/account/google/link : bon mot de passe → {url} Google (state, nonce, S256) + cookie ; callback falsifié ne lie rien', async () => {
        const c = server.client()
        await c.register({ email: 'lien@exemple.fr', password: 'motdepasse-lien' })
        const res = await c.post('/api/account/google/link', { password: 'motdepasse-lien' })
        assert.equal(res.status, 200, JSON.stringify(res.data))
        const url = new URL(res.data.url)
        assert.equal(url.hostname, 'accounts.google.com')
        const p = url.searchParams
        assert.ok(p.get('state')?.length >= 32)
        assert.ok(p.get('nonce')?.length >= 32)
        assert.equal(p.get('code_challenge_method'), 'S256')
        assert.equal(p.get('redirect_uri'), `${server.appUrl}/api/auth/google/callback`)
        const cookie = res.setCookies.find((l) => l.startsWith(`${OAUTH_COOKIE}=`))
        assert.ok(cookie)
        assert.match(cookie, /;\s*HttpOnly/i)
        assert.match(cookie, /;\s*SameSite=Lax/i)

        const cb = await c.get('/api/auth/google/callback?code=abc&state=faux')
        assert.equal(cb.headers.get('location'), `${server.appUrl}/#/compte?erreur=invalide`)
        assert.equal(server.readDb().users.find((u) => u.email === 'lien@exemple.fr').googleId, null)
        assert.equal((await c.get('/api/auth/me')).data.user.google, false)
    })

    it('POST /api/account/google/link : compte déjà lié → 400', async () => {
        const c = server.client()
        await c.register({ email: 'deja@exemple.fr', password: 'motdepasse-deja' })
        await server.editDb((db) => { db.users.find((u) => u.email === 'deja@exemple.fr').googleId = 'sub-deja' })
        assert.equal((await c.post('/api/account/google/link', { password: 'motdepasse-deja' })).status, 400)
    })

    it('POST /api/account/google/reauth : compte lié → {url} avec prompt « select_account consent » et max_age=0 ; non lié → 400', async () => {
        const c = server.client()
        await c.register({ email: 'reauth@exemple.fr' })
        assert.equal((await c.post('/api/account/google/reauth')).status, 400)
        await server.editDb((db) => { db.users.find((u) => u.email === 'reauth@exemple.fr').googleId = 'sub-reauth' })
        const res = await c.post('/api/account/google/reauth')
        assert.equal(res.status, 200)
        const p = new URL(res.data.url).searchParams
        assert.equal(p.get('prompt'), 'select_account consent')
        assert.equal(p.get('max_age'), '0')
        assert.equal(p.get('code_challenge_method'), 'S256')
        // Callback falsifié : /#/compte?erreur=reauth, pas de reauthUntil
        const cb = await c.get('/api/auth/google/callback?code=abc&state=faux')
        assert.equal(cb.headers.get('location'), `${server.appUrl}/#/compte?erreur=reauth`)
        const user = server.readDb().users.find((u) => u.email === 'reauth@exemple.fr')
        assert.ok(server.readDb().sessions.filter((s) => s.userId === user.id).every((s) => !s.reauthUntil))
    })
})

describe('Google : limiteur de démarrage', () => {
    const server = new TestServer({ ...FAKE, GOOGLE_START_RATE_LIMIT: '3' })
    before(() => server.start())
    after(() => server.cleanup())

    it('au-delà de GOOGLE_START_RATE_LIMIT démarrages par IP → 429', async () => {
        for (let i = 0; i < 3; i++) {
            assert.equal((await server.client().get('/api/auth/google?mode=login')).status, 302)
        }
        const res = await server.client().get('/api/auth/google?mode=login')
        assert.equal(res.status, 429)
        assert.ok(!res.setCookies.some((l) => l.startsWith(`${OAUTH_COOKIE}=`)))
    })
})
