import { useCallback, useEffect, useRef, useState } from 'react'
import './ExamPage.css'
import { api } from '../../api'
import { navigate } from '../../router'
import { useFetch } from '../../hooks/useFetch'
import { QUESTION_LABELS } from '../../labels'
import { AiLoader, ConfirmModal, ErrorBanner, Icon, PageLoading } from '../../components/ui/ui'

const GRADING_STEPS = [
    'Correction de tes réponses…',
    "L'IA relit tes réponses rédigées…",
    'Préparation des commentaires…',
]

function isAnswered(answer) {
    return answer !== null && answer !== undefined && answer !== ''
}

function formatTime(totalSeconds) {
    const s = Math.max(0, totalSeconds)
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

function ExamPage({ id }) {
    const { data: exam, error, loading } = useFetch(() => api.exam(id), [id])
    if (loading) return <PageLoading />
    if (error) return <div className='page'><ErrorBanner error={error} /></div>
    return <ExamPlayer exam={exam} />
}

function ExamPlayer({ exam }) {
    const total = exam.questions.length
    const [answers, setAnswers] = useState(() => Array(total).fill(null))
    const [current, setCurrent] = useState(0)
    const [elapsed, setElapsed] = useState(0)
    const [confirming, setConfirming] = useState(false)
    const [submitting, setSubmitting] = useState(false)
    const [submitError, setSubmitError] = useState(null)
    const submitted = useRef(false)

    const limit = exam.durationMinutes ? exam.durationMinutes * 60 : null
    const remaining = limit !== null ? limit - elapsed : null
    const question = exam.questions[current]
    const answeredCount = answers.filter(isAnswered).length
    const hasOpen = exam.questions.some((q) => q.type === 'ouverte')

    const submit = useCallback(async () => {
        if (submitted.current) return
        submitted.current = true
        setConfirming(false)
        setSubmitting(true)
        setSubmitError(null)
        try {
            const attempt = await api.submitAttempt(exam.id, answers, elapsed)
            navigate(`/resultat/${attempt.id}`)
        } catch (err) {
            submitted.current = false
            setSubmitError(err)
            setSubmitting(false)
        }
    }, [exam.id, answers, elapsed])

    const submitRef = useRef(submit)
    useEffect(() => {
        submitRef.current = submit
    })

    useEffect(() => {
        const start = Date.now()
        const timer = setInterval(() => {
            const seconds = Math.floor((Date.now() - start) / 1000)
            setElapsed(seconds)
            // Temps écoulé : on rend la copie automatiquement
            if (limit !== null && seconds >= limit) {
                clearInterval(timer)
                submitRef.current()
            }
        }, 1000)
        return () => clearInterval(timer)
    }, [limit])

    function setAnswer(value) {
        setAnswers((list) => list.map((a, i) => (i === current ? value : a)))
    }

    function finish() {
        if (answeredCount < total) setConfirming(true)
        else submit()
    }

    return (
        <div className='page exam-page'>
            <header className='exam-header'>
                <a href={`#/cours/${exam.courseId}`} className='page-back'><Icon name="back" size={16} /> {exam.courseTitle ?? 'Retour au cours'}</a>
                <div className='exam-header-row'>
                    <div>
                        <p className='exam-type'>{exam.typeLabel} · {exam.difficulty}</p>
                        <h1>{exam.title}</h1>
                    </div>
                    <div className={`exam-timer ${remaining !== null && remaining < 60 ? 'urgent' : ''}`}>
                        <Icon name="clock" size={18} />
                        {remaining !== null ? formatTime(remaining) : formatTime(elapsed)}
                    </div>
                </div>
                <div className='exam-progress'>
                    <div style={{ transform: `scaleX(${answeredCount / total})` }} />
                </div>
            </header>

            <div className='exam-body'>
                <section className='question-card'>
                    <div className='question-top'>
                        <span className='question-number'>Question {current + 1} / {total}</span>
                        <span className='question-badge'>{QUESTION_LABELS[question.type]}</span>
                    </div>

                    <QuestionInput question={question} answer={answers[current]} onChange={setAnswer} />

                    <div className='question-nav'>
                        <button className='btn btn-ghost' onClick={() => setCurrent(current - 1)} disabled={current === 0}>
                            Précédent
                        </button>
                        {current < total - 1 ? (
                            <button className='btn btn-primary' onClick={() => setCurrent(current + 1)}>
                                Suivant <Icon name="arrowRight" size={16} />
                            </button>
                        ) : (
                            <button className='btn btn-primary' onClick={finish} disabled={submitting}>
                                Terminer et corriger
                            </button>
                        )}
                    </div>
                </section>

                <aside className='exam-sidebar'>
                    <p className='field-label'>{answeredCount} / {total} répondues</p>
                    <div className='question-dots'>
                        {exam.questions.map((q, i) => (
                            <button
                                key={i}
                                className={`question-dot ${i === current ? 'current' : ''} ${isAnswered(answers[i]) ? 'done' : ''}`}
                                onClick={() => setCurrent(i)}
                                aria-label={`Aller à la question ${i + 1}`}
                            >
                                {i + 1}
                            </button>
                        ))}
                    </div>
                    <button className='btn btn-soft' onClick={finish} disabled={submitting}>Rendre ma copie</button>
                    <ErrorBanner error={submitError} />
                </aside>
            </div>

            {confirming && (
                <ConfirmModal
                    title="Rendre ta copie ?"
                    message={`Tu n'as pas répondu à ${total - answeredCount} question${total - answeredCount > 1 ? 's' : ''}. Elles compteront comme fausses.`}
                    confirmLabel="Rendre quand même"
                    onConfirm={submit}
                    onCancel={() => setConfirming(false)}
                />
            )}
            {submitting && hasOpen && <AiLoader title="Correction en cours" steps={GRADING_STEPS} />}
        </div>
    )
}

function QuestionInput({ question, answer, onChange }) {
    if (question.type === 'qcm') {
        return (
            <>
                <h2 className='question-text'>{question.question}</h2>
                <div className='options'>
                    {question.options.map((opt, i) => (
                        <button
                            key={i}
                            className={`option ${answer === i ? 'selected' : ''}`}
                            onClick={() => onChange(i)}
                            aria-pressed={answer === i}
                        >
                            <span className='option-letter'>{String.fromCharCode(65 + i)}</span>
                            <span>{opt}</span>
                        </button>
                    ))}
                </div>
            </>
        )
    }

    if (question.type === 'vrai_faux') {
        return (
            <>
                <h2 className='question-text'>{question.question}</h2>
                <div className='options options-tf'>
                    {[true, false].map((value) => (
                        <button
                            key={String(value)}
                            className={`option option-tf ${answer === value ? 'selected' : ''}`}
                            onClick={() => onChange(value)}
                            aria-pressed={answer === value}
                        >
                            <Icon name={value ? 'check' : 'x'} size={20} />
                            {value ? 'Vrai' : 'Faux'}
                        </button>
                    ))}
                </div>
            </>
        )
    }

    if (question.type === 'trou') {
        const [before, ...rest] = question.question.split(/_{2,}/)
        return (
            <>
                <h2 className='question-text'>
                    {before}
                    {rest.length > 0 && <span className='blank'>{answer || '?'}</span>}
                    {rest.join('____')}
                </h2>
                <input
                    className='input answer-input'
                    placeholder="Le mot manquant…"
                    value={answer ?? ''}
                    onChange={(e) => onChange(e.target.value)}
                    autoFocus
                />
            </>
        )
    }

    return (
        <>
            <h2 className='question-text'>{question.question}</h2>
            <textarea
                className='textarea answer-textarea'
                placeholder="Rédige ta réponse…"
                value={answer ?? ''}
                onChange={(e) => onChange(e.target.value)}
            />
        </>
    )
}

export default ExamPage
