import fs from 'node:fs'
import path from 'node:path'
import express from 'express'
import helmet from 'helmet'
import multer from 'multer'
import Anthropic from '@anthropic-ai/sdk'
import { PORT, IS_PROD, APP_URL, DIST_DIR, TRUST_PROXY, GOOGLE } from './config.js'
import { HttpError } from './http.js'
import { loadSession, purgeExpiredSessions } from './auth/sessions.js'
import { initDummyHash } from './auth/password.js'
import { checkOrigin, requireAuth, requireAdmin } from './auth/middleware.js'
import { apiLimiter } from './limits.js'
import { watchAdminRequests, writePidFile } from './admin-requests.js'
import authRoutes from './routes/auth.js'
import accountRoutes from './routes/account.js'
import adminRoutes from './routes/admin.js'
import learningRoutes from './routes/learning.js'

const app = express()
app.disable('x-powered-by')
app.set('trust proxy', TRUST_PROXY)

app.use(helmet({
    contentSecurityPolicy: {
        directives: {
            defaultSrc: ["'self'"],
            scriptSrc: ["'self'"],
            styleSrc: ["'self'", "'unsafe-inline'"],
            imgSrc: ["'self'", 'data:'],
            fontSrc: ["'self'", 'data:'],
            connectSrc: ["'self'"],
            objectSrc: ["'none'"],
            baseUri: ["'self'"],
            frameAncestors: ["'none'"],
            formAction: ["'self'"],
            upgradeInsecureRequests: IS_PROD ? [] : null,
        },
    },
    strictTransportSecurity: IS_PROD,
}))

// ---------- API ----------

const api = express.Router()
api.use(apiLimiter)
api.use(checkOrigin)
// Authentification et compte : corps minuscules, un parseur dédié plus strict passe en premier
api.use(['/auth', '/account'], express.json({ limit: '10kb' }))
api.use(express.json({ limit: '2mb' }))
api.use(loadSession)
// Les réponses de l'API contiennent des données personnelles : jamais en cache
api.use((req, res, next) => {
    res.set('Cache-Control', 'no-store')
    next()
})

api.use('/auth', authRoutes)
api.use('/account', requireAuth, accountRoutes)
api.use('/admin', requireAdmin, adminRoutes)
api.use(requireAuth, learningRoutes)
api.use((req, res) => res.status(404).json({ error: 'Route introuvable.' }))

app.use('/api', api)

// ---------- Site ----------

// Si le site a été construit (npm run build), le serveur l'affiche directement.
// Sinon (en développement), on renvoie vers le serveur Vite qui affiche le site.
if (fs.existsSync(path.join(DIST_DIR, 'index.html'))) {
    app.use(express.static(DIST_DIR))
} else {
    app.get('/', (req, res) => res.redirect(APP_URL))
}

// ---------- Erreurs ----------

app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
    if (err instanceof HttpError) {
        return res.status(err.status).json(err.code ? { error: err.message, code: err.code } : { error: err.message })
    }
    if (err instanceof multer.MulterError) {
        return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'Fichier trop volumineux (30 Mo max).' : 'Envoi de fichiers invalide.' })
    }
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Requête invalide.' })
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Requête trop volumineuse.' })

    console.error(err)
    if (err instanceof Anthropic.AuthenticationError) {
        return res.status(500).json({ error: 'Clé API Anthropic invalide ou manquante (voir le fichier .env).' })
    }
    if (err instanceof Anthropic.RateLimitError) {
        return res.status(429).json({ error: "Trop de demandes à l'IA, réessaie dans une minute." })
    }
    if (err instanceof Anthropic.BadRequestError) {
        return res.status(400).json({ error: "L'IA n'a pas pu lire ce cours." })
    }
    if (err instanceof Anthropic.APIError) {
        return res.status(502).json({ error: "L'IA est momentanément indisponible, réessaie." })
    }
    // En production, on ne renvoie pas le détail des erreurs internes
    res.status(500).json({ error: IS_PROD ? 'Erreur serveur.' : err.message || 'Erreur serveur.' })
})

// ---------- Démarrage ----------

purgeExpiredSessions()
initDummyHash()
setInterval(purgeExpiredSessions, 60 * 60 * 1000).unref()
watchAdminRequests()

app.listen(PORT, () => {
    writePidFile()
    console.log(`API Fast4Learn sur http://localhost:${PORT}`)
    if (!process.env.ANTHROPIC_API_KEY) {
        console.warn('⚠️  ANTHROPIC_API_KEY absente : ajoute-la dans le fichier .env pour activer la génération.')
    }
    console.log(GOOGLE.enabled ? 'Connexion Google activée.' : 'Connexion Google désactivée (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET absents).')
    if (IS_PROD && !APP_URL.startsWith('https://')) {
        console.warn('⚠️  En production, APP_URL doit être en https://')
    }
    if (IS_PROD && TRUST_PROXY === false) {
        console.warn('⚠️  TRUST_PROXY absent : derrière un proxy (Render, Railway…), indique le nombre de proxys, sinon toutes les requêtes semblent venir de la même IP.')
    }
})
