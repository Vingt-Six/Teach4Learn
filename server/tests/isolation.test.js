import { describe, it, before, after } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import { TestServer, makeExam, makeAttempt, makeFlashcard } from './helpers.js'

// Deux utilisateurs A et B : aucune donnée de A ne doit être accessible par B (404, jamais 403)
describe('Isolation stricte entre utilisateurs', () => {
    const server = new TestServer()
    let A, B
    const ids = {}

    before(async () => {
        await server.start()
        A = server.client()
        B = server.client()
        await A.register({ name: 'Alice', email: 'a@exemple.fr' })
        await B.register({ name: 'Bob', email: 'b@exemple.fr' })

        const upA = await A.upload([{ name: 'cours-alice.txt', content: 'Contenu privé de Alice' }], { title: 'Cours secret Alice' })
        assert.equal(upA.status, 201, JSON.stringify(upA.data))
        ids.courseA = upA.data.id
        const upB = await B.upload([{ name: 'cours-bob.txt', content: 'Contenu de Bob' }], { title: 'Cours Bob' })
        assert.equal(upB.status, 201)
        ids.courseB = upB.data.id

        // Examens, tentatives et flashcards insérés directement en base (pas d'appel à l'IA)
        ids.examA = crypto.randomUUID()
        ids.attemptA = crypto.randomUUID()
        ids.cardA = crypto.randomUUID()
        ids.examB = crypto.randomUUID()
        ids.attemptB = crypto.randomUUID()
        ids.cardB = crypto.randomUUID()
        await server.editDb((db) => {
            db.exams.push(makeExam({ id: ids.examA, userId: A.user.id, courseId: ids.courseA }))
            db.attempts.push(makeAttempt({ id: ids.attemptA, userId: A.user.id, courseId: ids.courseA, examId: ids.examA }))
            db.flashcards.push(makeFlashcard({ id: ids.cardA, userId: A.user.id, courseId: ids.courseA }))
            db.exams.push(makeExam({ id: ids.examB, userId: B.user.id, courseId: ids.courseB }))
            db.attempts.push(makeAttempt({ id: ids.attemptB, userId: B.user.id, courseId: ids.courseB, examId: ids.examB }))
            db.flashcards.push(makeFlashcard({ id: ids.cardB, userId: B.user.id, courseId: ids.courseB }))
        })
    })
    after(() => server.cleanup())

    it('le propriétaire accède bien à ses données (contrôle positif)', async () => {
        const course = await A.get(`/api/courses/${ids.courseA}`)
        assert.equal(course.status, 200)
        assert.equal(course.data.exams.length, 1)
        assert.ok(!('userId' in course.data.exams[0]))
        assert.equal((await A.get(`/api/exams/${ids.examA}`)).status, 200)
        const attempt = await A.get(`/api/attempts/${ids.attemptA}`)
        assert.equal(attempt.status, 200)
        assert.ok(!('userId' in attempt.data))
        const cards = await A.get(`/api/courses/${ids.courseA}/flashcards`)
        assert.equal(cards.status, 200)
        assert.equal(cards.data.length, 1)
        assert.ok(!('userId' in cards.data[0]))
    })

    it('listes /api/courses et /api/attempts : uniquement ses propres données', async () => {
        const coursesB = await B.get('/api/courses')
        assert.equal(coursesB.status, 200)
        assert.deepEqual(coursesB.data.map((c) => c.id), [ids.courseB])
        assert.ok(!JSON.stringify(coursesB.data).includes('Alice'))

        const attemptsB = await B.get('/api/attempts')
        assert.equal(attemptsB.status, 200)
        assert.deepEqual(attemptsB.data.map((a) => a.id), [ids.attemptB])

        const coursesA = await A.get('/api/courses')
        assert.deepEqual(coursesA.data.map((c) => c.id), [ids.courseA])
        const attemptsA = await A.get('/api/attempts')
        assert.deepEqual(attemptsA.data.map((a) => a.id), [ids.attemptA])
    })

    const cases = [
        ['GET cours', 'get', () => `/api/courses/${ids.courseA}`],
        ['PATCH cours', 'patch', () => `/api/courses/${ids.courseA}`, { title: 'Piraté' }],
        ['GET flashcards du cours', 'get', () => `/api/courses/${ids.courseA}/flashcards`],
        ['POST flashcard dans le cours', 'post', () => `/api/courses/${ids.courseA}/flashcards`, { front: 'x', back: 'y' }],
        ['POST génération de flashcards', 'post', () => `/api/courses/${ids.courseA}/flashcards/generate`, { count: 5 }],
        ['POST génération d\'examen', 'post', () => `/api/courses/${ids.courseA}/exams`, { type: 'qcm' }],
        ['GET examen', 'get', () => `/api/exams/${ids.examA}`],
        ['POST tentative sur l\'examen', 'post', () => `/api/exams/${ids.examA}/attempts`, { answers: [1, true] }],
        ['GET tentative', 'get', () => `/api/attempts/${ids.attemptA}`],
        ['PATCH flashcard', 'patch', () => `/api/flashcards/${ids.cardA}`, { front: 'Piraté', mastery: 5 }],
        ['DELETE flashcard', 'del', () => `/api/flashcards/${ids.cardA}`],
        ['DELETE examen', 'del', () => `/api/exams/${ids.examA}`],
        ['DELETE cours', 'del', () => `/api/courses/${ids.courseA}`],
    ]
    for (const [label, method, url, body] of cases) {
        it(`B → ${label} de A : 404`, async () => {
            const res = await B[method](url(), body)
            assert.equal(res.status, 404, `${label} : ${res.status} ${JSON.stringify(res.data)}`)
            assert.ok(!JSON.stringify(res.data).includes('Alice'))
        })
    }

    it('après toutes ces tentatives, les données de A sont intactes', async () => {
        const db = server.readDb()
        const course = db.courses.find((c) => c.id === ids.courseA)
        assert.equal(course.title, 'Cours secret Alice')
        assert.ok(db.exams.find((e) => e.id === ids.examA))
        assert.ok(db.attempts.find((a) => a.id === ids.attemptA))
        const card = db.flashcards.find((f) => f.id === ids.cardA)
        assert.equal(card.front, 'Recto secret')
        assert.equal(card.mastery, 0)
        assert.equal(db.flashcards.filter((f) => f.courseId === ids.courseA).length, 1)
        assert.equal(db.attempts.filter((a) => a.examId === ids.examA).length, 1)
        assert.equal(db.exams.filter((e) => e.courseId === ids.courseA).length, 1)
    })

    it('données orphelines (sans userId) invisibles', async () => {
        const orphanCourse = crypto.randomUUID()
        await server.editDb((db) => {
            db.courses.push({ id: orphanCourse, title: 'Orphelin', files: [], createdAt: new Date().toISOString() })
        })
        assert.equal((await A.get(`/api/courses/${orphanCourse}`)).status, 404)
        assert.ok(!(await B.get('/api/courses')).data.some((c) => c.id === orphanCourse))
    })

    it('le propriétaire peut modifier et supprimer ses données ; correction sans IA', async () => {
        const created = await A.post(`/api/courses/${ids.courseA}/flashcards`, { front: 'Q', back: 'R' })
        assert.equal(created.status, 201)
        assert.equal((await A.patch(`/api/flashcards/${created.data.id}`, { mastery: 3 })).data.mastery, 3)
        assert.equal((await A.del(`/api/flashcards/${created.data.id}`)).status, 204)

        const attempt = await A.post(`/api/exams/${ids.examA}/attempts`, { answers: [1, false] })
        assert.equal(attempt.status, 201)
        assert.equal(attempt.data.percent, 50)

        assert.equal((await A.patch(`/api/courses/${ids.courseA}`, { title: 'Renommé' })).data.title, 'Renommé')
        assert.equal((await A.del(`/api/courses/${ids.courseA}`)).status, 204)
        const db = server.readDb()
        assert.ok(!db.exams.some((e) => e.courseId === ids.courseA))
        assert.ok(!db.attempts.some((a) => a.courseId === ids.courseA))
        assert.ok(!db.flashcards.some((f) => f.courseId === ids.courseA))
        // Les données de B sont intactes
        assert.equal((await B.get(`/api/courses/${ids.courseB}`)).status, 200)
    })
})
