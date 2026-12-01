import fs from 'node:fs'
import path from 'node:path'
import express from 'express'
import multer from 'multer'
import Anthropic from '@anthropic-ai/sdk'
import { db, save, newId, UPLOADS_DIR } from './db.js'
import { EXAM_TYPES, SUPPORTED_EXTENSIONS, generateExam, generateFlashcards, gradeOpenAnswers } from './ai.js'

const PORT = process.env.PORT || 3001
const MAX_TOTAL_SIZE = 30 * 1024 * 1024 // limite de l'API Claude : 32 Mo par requête

const app = express()
app.use(express.json({ limit: '2mb' }))

const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_TOTAL_SIZE, files: 10 },
})

// Les routes async renvoient leurs erreurs au gestionnaire global
const route = (fn) => (req, res, next) => fn(req, res, next).catch(next)

class HttpError extends Error {
    constructor(status, message) {
        super(message)
        this.status = status
    }
}

function findOr404(collection, id, label) {
    const item = db[collection].find((x) => x.id === id)
    if (!item) throw new HttpError(404, `${label} introuvable.`)
    return item
}

// ---------- Cours ----------

function courseSummary(course) {
    const exams = db.exams.filter((e) => e.courseId === course.id)
    const attempts = db.attempts.filter((a) => a.courseId === course.id)
    const best = attempts.length ? Math.max(...attempts.map((a) => a.percent)) : null
    return {
        ...course,
        examCount: exams.length,
        attemptCount: attempts.length,
        flashcardCount: db.flashcards.filter((f) => f.courseId === course.id).length,
        bestScore: best,
    }
}

app.get('/api/courses', (req, res) => {
    const courses = [...db.courses].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    res.json(courses.map(courseSummary))
})

app.get('/api/courses/:id', (req, res) => {
    const course = findOr404('courses', req.params.id, 'Cours')
    const exams = db.exams
        .filter((e) => e.courseId === course.id)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .map(({ questions, ...exam }) => {
            const attempts = db.attempts.filter((a) => a.examId === exam.id)
            return {
                ...exam,
                questionCount: questions.length,
                attemptCount: attempts.length,
                bestScore: attempts.length ? Math.max(...attempts.map((a) => a.percent)) : null,
            }
        })
    res.json({ ...courseSummary(course), exams })
})

app.post('/api/courses', upload.array('files'), route(async (req, res) => {
    const files = req.files ?? []
    if (files.length === 0) throw new HttpError(400, 'Aucun fichier reçu.')

    const total = files.reduce((sum, f) => sum + f.size, 0)
    if (total > MAX_TOTAL_SIZE) throw new HttpError(400, 'Les fichiers dépassent 30 Mo au total.')

    for (const f of files) {
        // multer décode les noms en latin1 : on les remet en UTF-8 pour les accents
        f.originalname = Buffer.from(f.originalname, 'latin1').toString('utf8')
        const ext = path.extname(f.originalname).toLowerCase()
        if (!SUPPORTED_EXTENSIONS.includes(ext)) {
            throw new HttpError(400, `Format non supporté : ${f.originalname}`)
        }
    }

    const id = newId()
    const dir = path.join(UPLOADS_DIR, id)
    fs.mkdirSync(dir, { recursive: true })

    const storedFiles = files.map((f, i) => {
        const storedName = `${i}${path.extname(f.originalname).toLowerCase()}`
        fs.writeFileSync(path.join(dir, storedName), f.buffer)
        return { name: f.originalname, storedName, size: f.size }
    })

    const defaultTitle = files[0].originalname.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ')
    const course = {
        id,
        title: (req.body.title || '').trim() || defaultTitle,
        files: storedFiles,
        createdAt: new Date().toISOString(),
    }
    db.courses.push(course)
    save()
    res.status(201).json(courseSummary(course))
}))

app.patch('/api/courses/:id', (req, res) => {
    const course = findOr404('courses', req.params.id, 'Cours')
    if (typeof req.body.title === 'string' && req.body.title.trim()) {
        course.title = req.body.title.trim()
        save()
    }
    res.json(courseSummary(course))
})

app.delete('/api/courses/:id', (req, res) => {
    const course = findOr404('courses', req.params.id, 'Cours')
    db.courses = db.courses.filter((c) => c.id !== course.id)
    db.exams = db.exams.filter((e) => e.courseId !== course.id)
    db.attempts = db.attempts.filter((a) => a.courseId !== course.id)
    db.flashcards = db.flashcards.filter((f) => f.courseId !== course.id)
    save()
    fs.rmSync(path.join(UPLOADS_DIR, course.id), { recursive: true, force: true })
    res.status(204).end()
})

// ---------- Examens ----------

app.post('/api/courses/:id/exams', route(async (req, res) => {
    const course = findOr404('courses', req.params.id, 'Cours')
    const { type, difficulty = 'moyen', timed = false } = req.body
    const count = Math.max(3, Math.min(40, Number(req.body.count) || 10))
    if (!EXAM_TYPES[type]) throw new HttpError(400, 'Type de test inconnu.')
    if (!['facile', 'moyen', 'difficile'].includes(difficulty)) throw new HttpError(400, 'Difficulté inconnue.')

    const generated = await generateExam(course, { type, count, difficulty })
    const exam = {
        id: newId(),
        courseId: course.id,
        type,
        typeLabel: EXAM_TYPES[type].label,
        difficulty,
        // Environ 1 min 30 par question, 3 min pour une question ouverte
        durationMinutes: timed
            ? Math.ceil(generated.questions.reduce((t, q) => t + (q.type === 'ouverte' ? 3 : 1.5), 0))
            : null,
        title: generated.title,
        questions: generated.questions,
        createdAt: new Date().toISOString(),
    }
    db.exams.push(exam)
    save()
    res.status(201).json(exam)
}))

app.get('/api/exams/:id', (req, res) => {
    const exam = findOr404('exams', req.params.id, 'Examen')
    const course = db.courses.find((c) => c.id === exam.courseId)
    res.json({ ...exam, courseTitle: course?.title })
})

app.delete('/api/exams/:id', (req, res) => {
    const exam = findOr404('exams', req.params.id, 'Examen')
    db.exams = db.exams.filter((e) => e.id !== exam.id)
    db.attempts = db.attempts.filter((a) => a.examId !== exam.id)
    save()
    res.status(204).end()
})

// ---------- Tentatives / correction ----------

function normalize(s) {
    return String(s ?? '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .replace(/[^a-z0-9 ]+/g, ' ')
        .replace(/\b(le|la|les|l|un|une|des|du|de|d)\b/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
}

app.post('/api/exams/:id/attempts', route(async (req, res) => {
    const exam = findOr404('exams', req.params.id, 'Examen')
    const answers = Array.isArray(req.body.answers) ? req.body.answers : []

    const results = exam.questions.map((q, i) => {
        const answer = answers[i] ?? null
        if (q.type === 'qcm') return { answer, score: answer === q.correct_index ? 1 : 0 }
        if (q.type === 'vrai_faux') return { answer, score: answer === q.correct_bool ? 1 : 0 }
        if (q.type === 'trou') {
            const ok = answer != null && q.accepted_answers.some((a) => normalize(a) === normalize(answer))
            return { answer, score: ok ? 1 : 0 }
        }
        return { answer, score: 0 }
    })

    const open = exam.questions
        .map((q, i) => ({ ...q, index: i, answer: answers[i] }))
        .filter((q) => q.type === 'ouverte')
    if (open.length) {
        const answered = open.filter((q) => q.answer?.trim())
        const grades = answered.length ? await gradeOpenAnswers(answered) : new Map()
        for (const q of open) {
            const grade = grades.get(q.index)
            results[q.index].score = grade?.score ?? 0
            results[q.index].feedback = grade?.feedback ?? 'Pas de réponse.'
        }
    }

    const points = results.reduce((sum, r) => sum + r.score, 0)
    const attempt = {
        id: newId(),
        examId: exam.id,
        courseId: exam.courseId,
        results,
        points: Math.round(points * 10) / 10,
        total: exam.questions.length,
        percent: Math.round((points / exam.questions.length) * 100),
        durationSeconds: Number(req.body.durationSeconds) || null,
        createdAt: new Date().toISOString(),
    }
    db.attempts.push(attempt)
    save()
    res.status(201).json(attempt)
}))

app.get('/api/attempts', (req, res) => {
    const attempts = [...db.attempts]
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .map(({ results: _results, ...a }) => { // eslint-disable-line no-unused-vars
            const exam = db.exams.find((e) => e.id === a.examId)
            const course = db.courses.find((c) => c.id === a.courseId)
            return { ...a, examTitle: exam?.title, typeLabel: exam?.typeLabel, courseTitle: course?.title }
        })
    res.json(attempts)
})

app.get('/api/attempts/:id', (req, res) => {
    const attempt = findOr404('attempts', req.params.id, 'Résultat')
    const exam = db.exams.find((e) => e.id === attempt.examId)
    const course = db.courses.find((c) => c.id === attempt.courseId)
    res.json({ ...attempt, exam, courseTitle: course?.title })
})

// ---------- Flashcards ----------

app.get('/api/courses/:id/flashcards', (req, res) => {
    findOr404('courses', req.params.id, 'Cours')
    res.json(db.flashcards.filter((f) => f.courseId === req.params.id))
})

function makeCard(courseId, { front, back, topic = '' }, source) {
    return {
        id: newId(),
        courseId,
        front: String(front).trim(),
        back: String(back).trim(),
        topic: String(topic).trim(),
        source,
        mastery: 0, // 0 = nouvelle, augmente à chaque "je savais", retombe à 0 sinon
        createdAt: new Date().toISOString(),
    }
}

app.post('/api/courses/:id/flashcards/generate', route(async (req, res) => {
    const course = findOr404('courses', req.params.id, 'Cours')
    const count = Math.max(5, Math.min(60, Number(req.body.count) || 20))
    const existing = db.flashcards.filter((f) => f.courseId === course.id)
    const cards = (await generateFlashcards(course, { count, existing }))
        .map((c) => makeCard(course.id, c, 'ai'))
    db.flashcards.push(...cards)
    save()
    res.status(201).json(cards)
}))

app.post('/api/courses/:id/flashcards', (req, res) => {
    findOr404('courses', req.params.id, 'Cours')
    if (!req.body.front?.trim() || !req.body.back?.trim()) {
        throw new HttpError(400, 'Le recto et le verso sont obligatoires.')
    }
    const card = makeCard(req.params.id, req.body, 'manual')
    db.flashcards.push(card)
    save()
    res.status(201).json(card)
})

app.patch('/api/flashcards/:id', (req, res) => {
    const card = findOr404('flashcards', req.params.id, 'Flashcard')
    const changes = {}
    for (const key of ['front', 'back', 'topic']) {
        if (typeof req.body[key] === 'string') changes[key] = req.body[key].trim()
    }
    if (changes.front === '' || changes.back === '') throw new HttpError(400, 'Le recto et le verso sont obligatoires.')
    if (Number.isInteger(req.body.mastery)) changes.mastery = Math.max(0, Math.min(5, req.body.mastery))
    Object.assign(card, changes)
    card.updatedAt = new Date().toISOString()
    save()
    res.json(card)
})

app.delete('/api/flashcards/:id', (req, res) => {
    const card = findOr404('flashcards', req.params.id, 'Flashcard')
    db.flashcards = db.flashcards.filter((f) => f.id !== card.id)
    save()
    res.status(204).end()
})

// ---------- Site ----------

// Si le site a été construit (npm run build), le serveur l'affiche directement.
// Sinon (en développement), on renvoie vers le serveur Vite qui affiche le site.
const DIST_DIR = path.join(path.dirname(UPLOADS_DIR), '..', '..', 'dist')
if (fs.existsSync(path.join(DIST_DIR, 'index.html'))) {
    app.use(express.static(DIST_DIR))
} else {
    app.get('/', (req, res) => res.redirect(process.env.SITE_URL || 'http://localhost:5173'))
}

// ---------- Erreurs ----------

app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message })
    if (err instanceof multer.MulterError) {
        return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'Fichier trop volumineux (30 Mo max).' : err.message })
    }
    console.error(err)
    if (err instanceof Anthropic.AuthenticationError) {
        return res.status(500).json({ error: 'Clé API Anthropic invalide ou manquante (voir le fichier .env).' })
    }
    if (err instanceof Anthropic.RateLimitError) {
        return res.status(429).json({ error: "Trop de demandes à l'IA, réessaie dans une minute." })
    }
    if (err instanceof Anthropic.BadRequestError) {
        return res.status(400).json({ error: `L'IA n'a pas pu lire ce cours : ${err.message}` })
    }
    if (err instanceof Anthropic.APIError) {
        return res.status(502).json({ error: "L'IA est momentanément indisponible, réessaie." })
    }
    res.status(500).json({ error: err.message || 'Erreur serveur.' })
})

app.listen(PORT, () => {
    console.log(`API Fast4Learn sur http://localhost:${PORT}`)
    if (!process.env.ANTHROPIC_API_KEY) {
        console.warn('⚠️  ANTHROPIC_API_KEY absente : ajoute-la dans le fichier .env pour activer la génération.')
    }
})
