import { useState } from 'react'
import './CoursePage.css'
import { api, formatDate } from '../../api'
import { navigate } from '../../router'
import { useFetch } from '../../hooks/useFetch'
import { AiLoader, ConfirmModal, ErrorBanner, Icon, PageLoading } from '../../components/ui/ui'

const TEST_TYPES = [
    { id: 'qcm', label: 'QCM', desc: '4 propositions, une seule bonne réponse.' },
    { id: 'vrai_faux', label: 'Vrai ou Faux', desc: 'Des affirmations à valider ou à rejeter.' },
    { id: 'ouvertes', label: 'Questions ouvertes', desc: "Tu rédiges, l'IA corrige et commente." },
    { id: 'trous', label: 'Texte à trous', desc: 'Retrouve le mot clé qui manque.' },
    { id: 'examen_blanc', label: 'Examen blanc', desc: 'Un vrai sujet qui mélange tout, chronométré.' },
]

const DIFFICULTIES = [
    { id: 'facile', label: 'Facile' },
    { id: 'moyen', label: 'Moyen' },
    { id: 'difficile', label: 'Difficile' },
]

const EXAM_STEPS = [
    "L'IA lit ton cours en entier…",
    'Elle repère les notions importantes…',
    'Rédaction des questions…',
    'Préparation des corrections et explications…',
    'Presque fini, encore quelques secondes…',
]

const FLASHCARD_STEPS = [
    "L'IA lit ton cours en entier…",
    'Elle repère les définitions et notions clés…',
    'Rédaction des cartes recto / verso…',
    'Presque fini, encore quelques secondes…',
]

function CoursePage({ id, preset }) {
    const { data: course, error, loading, setData, reload } = useFetch(() => api.course(id), [id])

    const initialType = TEST_TYPES.some((t) => t.id === preset) ? preset : 'qcm'
    const [type, setType] = useState(initialType)
    const [count, setCount] = useState(initialType === 'examen_blanc' ? 20 : 10)
    const [difficulty, setDifficulty] = useState('moyen')
    const [timed, setTimed] = useState(initialType === 'examen_blanc')
    const [cardCount, setCardCount] = useState(20)

    const [busy, setBusy] = useState(null) // 'exam' | 'flashcards'
    const [actionError, setActionError] = useState(null)
    const [editingTitle, setEditingTitle] = useState(false)
    const [examToDelete, setExamToDelete] = useState(null)

    function chooseType(next) {
        setType(next)
        if (next === 'examen_blanc') {
            setTimed(true)
            setCount((c) => Math.max(c, 20))
        }
    }

    async function generateExam() {
        setBusy('exam')
        setActionError(null)
        try {
            const exam = await api.generateExam(id, { type, count, difficulty, timed })
            navigate(`/examen/${exam.id}`)
        } catch (err) {
            setActionError(err)
            setBusy(null)
        }
    }

    async function generateFlashcards() {
        setBusy('flashcards')
        setActionError(null)
        try {
            await api.generateFlashcards(id, cardCount)
            navigate(`/flashcards/${id}`)
        } catch (err) {
            setActionError(err)
            setBusy(null)
        }
    }

    async function saveTitle(e) {
        e.preventDefault()
        const title = new FormData(e.currentTarget).get('title')
        setEditingTitle(false)
        try {
            const updated = await api.renameCourse(id, title)
            setData((c) => ({ ...c, title: updated.title }))
        } catch (err) {
            setActionError(err)
        }
    }

    async function deleteExam() {
        const exam = examToDelete
        setExamToDelete(null)
        try {
            await api.deleteExam(exam.id)
            reload()
        } catch (err) {
            setActionError(err)
        }
    }

    if (loading) return <PageLoading />
    if (error) return <div className='page'><ErrorBanner error={error} /></div>

    return (
        <div className='page'>
            <a href="#/cours" className='page-back'><Icon name="back" size={16} /> Mes cours</a>

            <header className='course-header'>
                {editingTitle ? (
                    <form className='course-title-form' onSubmit={saveTitle}>
                        <input className='input' name="title" defaultValue={course.title} autoFocus onBlur={(e) => e.currentTarget.form.requestSubmit()} />
                    </form>
                ) : (
                    <div className='course-title'>
                        <h1>{course.title}</h1>
                        <button className='icon-btn' aria-label="Renommer le cours" onClick={() => setEditingTitle(true)}>
                            <Icon name="edit" size={16} />
                        </button>
                    </div>
                )}
                <div className='course-files'>
                    {course.files.map((f) => (
                        <span className='course-file' key={f.storedName}><Icon name="file" size={14} />{f.name}</span>
                    ))}
                    <span className='muted'>· importé le {formatDate(course.createdAt)}</span>
                </div>
            </header>

            <ErrorBanner error={actionError} />

            <div className='course-grid'>
                <section className='panel'>
                    <h2 className='panel-title'>Générer un entraînement</h2>
                    <p className='panel-sub'>Choisis le type de test : l'IA le crée à partir de ton cours, avec la correction.</p>

                    <div className='type-grid' role="radiogroup" aria-label="Type de test">
                        {TEST_TYPES.map((t) => (
                            <button
                                key={t.id}
                                role="radio"
                                aria-checked={type === t.id}
                                className={`type-card ${type === t.id ? 'active' : ''}`}
                                onClick={() => chooseType(t.id)}
                            >
                                <span className='type-card-label'>{t.label}</span>
                                <span className='type-card-desc'>{t.desc}</span>
                            </button>
                        ))}
                    </div>

                    <div className='exam-options'>
                        <div className='field'>
                            <span className='field-label'>Nombre de questions : {count}</span>
                            <input
                                type="range"
                                min="5"
                                max="40"
                                step="1"
                                value={count}
                                onChange={(e) => setCount(Number(e.target.value))}
                                className='range'
                            />
                        </div>

                        <div className='field'>
                            <span className='field-label'>Difficulté</span>
                            <div className='segmented'>
                                {DIFFICULTIES.map((d) => (
                                    <button key={d.id} className={difficulty === d.id ? 'active' : ''} onClick={() => setDifficulty(d.id)}>
                                        {d.label}
                                    </button>
                                ))}
                            </div>
                        </div>

                        <label className='toggle'>
                            <input type="checkbox" checked={timed} onChange={(e) => setTimed(e.target.checked)} />
                            <span className='toggle-track' />
                            <span>Chronométré</span>
                        </label>
                    </div>

                    <button className='btn btn-primary course-generate' onClick={generateExam} disabled={busy !== null}>
                        <Icon name="sparkle" size={16} /> Générer le test
                    </button>
                </section>

                <section className={`panel flashcards-panel ${preset === 'flashcards' ? 'highlight' : ''}`}>
                    <div className='flashcards-panel-icon'><Icon name="cards" size={22} /></div>
                    <h2 className='panel-title'>Flashcards</h2>
                    <p className='panel-sub'>
                        {course.flashcardCount
                            ? `Tu as ${course.flashcardCount} flashcards pour ce cours. Tu peux en générer d'autres, ou les modifier.`
                            : "L'IA transforme ton cours en cartes recto / verso. Tu pourras ensuite en ajouter, les modifier ou les supprimer."}
                    </p>

                    <div className='field'>
                        <span className='field-label'>Nombre de cartes : {cardCount}</span>
                        <input
                            type="range"
                            min="5"
                            max="60"
                            step="5"
                            value={cardCount}
                            onChange={(e) => setCardCount(Number(e.target.value))}
                            className='range'
                        />
                    </div>

                    <div className='flashcards-panel-actions'>
                        <button className='btn btn-primary' onClick={generateFlashcards} disabled={busy !== null}>
                            <Icon name="sparkle" size={16} /> {course.flashcardCount ? 'En générer plus' : 'Générer les flashcards'}
                        </button>
                        {course.flashcardCount > 0 && (
                            <a className='btn btn-soft' href={`#/flashcards/${id}`}>Réviser / gérer</a>
                        )}
                    </div>
                </section>
            </div>

            <section>
                <h2 className='section-title'>Mes entraînements sur ce cours</h2>
                {course.exams.length === 0 ? (
                    <div className='empty-state'>Aucun test généré pour l'instant. Choisis un type au-dessus pour commencer.</div>
                ) : (
                    <ul className='exam-list'>
                        {course.exams.map((exam) => (
                            <li key={exam.id} className='exam-row'>
                                <div className='exam-row-main'>
                                    <span className='exam-row-title'>{exam.title}</span>
                                    <span className='exam-row-meta'>
                                        {exam.typeLabel} · {exam.questionCount} questions · {exam.difficulty}
                                        {exam.durationMinutes ? ` · ${exam.durationMinutes} min` : ''} · {formatDate(exam.createdAt)}
                                    </span>
                                </div>
                                {exam.bestScore !== null && (
                                    <span className={`score-pill ${exam.bestScore >= 50 ? 'good' : 'bad'}`}>Meilleur : {exam.bestScore}%</span>
                                )}
                                <a className='btn btn-soft btn-sm' href={`#/examen/${exam.id}`}>
                                    {exam.attemptCount ? 'Refaire' : 'Commencer'}
                                </a>
                                <button className='icon-btn danger' aria-label="Supprimer ce test" onClick={() => setExamToDelete(exam)}>
                                    <Icon name="trash" size={16} />
                                </button>
                            </li>
                        ))}
                    </ul>
                )}
            </section>

            {busy === 'exam' && <AiLoader title="Création de ton test" steps={EXAM_STEPS} />}
            {busy === 'flashcards' && <AiLoader title="Création des flashcards" steps={FLASHCARD_STEPS} />}
            {examToDelete && (
                <ConfirmModal
                    title="Supprimer ce test ?"
                    message={`« ${examToDelete.title} » et ses résultats seront supprimés.`}
                    onConfirm={deleteExam}
                    onCancel={() => setExamToDelete(null)}
                />
            )}
        </div>
    )
}

export default CoursePage
