import { useEffect, useState } from 'react'
import './Flashcards.css'
import { api } from '../../api'
import { useFetch } from '../../hooks/useFetch'
import { AiLoader, ConfirmModal, ErrorBanner, Icon, PageLoading } from '../../components/ui/ui'

const GENERATE_STEPS = [
    "L'IA relit ton cours…",
    'Elle cherche les notions pas encore couvertes…',
    'Rédaction des nouvelles cartes…',
]

const MASTERED = 3 // nombre de "je savais" d'affilée pour considérer une carte acquise

function FlashcardsPage({ courseId }) {
    const course = useFetch(() => api.course(courseId), [courseId])
    const cards = useFetch(() => api.flashcards(courseId), [courseId])
    const [mode, setMode] = useState(null)

    if (course.loading || cards.loading) return <PageLoading />
    if (course.error || cards.error) return <div className='page'><ErrorBanner error={course.error || cards.error} /></div>

    const currentMode = mode ?? (cards.data.length ? 'study' : 'manage')
    const mastered = cards.data.filter((c) => c.mastery >= MASTERED).length

    function updateCard(card) {
        cards.setData((list) => list.map((c) => (c.id === card.id ? card : c)))
    }

    return (
        <div className='page'>
            <a href={`#/cours/${courseId}`} className='page-back'><Icon name="back" size={16} /> {course.data.title}</a>

            <header className='fc-header'>
                <div>
                    <h1>Flashcards</h1>
                    <p className='muted'>
                        {cards.data.length} cartes · {mastered} acquise{mastered > 1 ? 's' : ''}
                    </p>
                </div>
                <div className='segmented'>
                    <button className={currentMode === 'study' ? 'active' : ''} onClick={() => setMode('study')} disabled={!cards.data.length}>
                        Réviser
                    </button>
                    <button className={currentMode === 'manage' ? 'active' : ''} onClick={() => setMode('manage')}>
                        Gérer les cartes
                    </button>
                </div>
            </header>

            {currentMode === 'study'
                ? <StudyMode cards={cards.data} onUpdate={updateCard} onManage={() => setMode('manage')} />
                : <ManageMode courseId={courseId} cards={cards.data} setCards={cards.setData} />}
        </div>
    )
}

// ---------- Révision ----------

function shuffle(list) {
    const copy = [...list]
    for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]]
    }
    return copy
}

// Les cartes les moins maîtrisées passent en premier
function buildDeck(cards, filter) {
    const pool = filter === 'review' ? cards.filter((c) => c.mastery < MASTERED) : cards
    return shuffle(pool).sort((a, b) => a.mastery - b.mastery).map((c) => c.id)
}

function StudyMode({ cards, onUpdate, onManage }) {
    const [filter, setFilter] = useState('all')
    const [deck, setDeck] = useState(() => buildDeck(cards, 'all'))
    const [index, setIndex] = useState(0)
    const [flipped, setFlipped] = useState(false)
    const [tally, setTally] = useState({ known: 0, again: 0 })
    const [error, setError] = useState(null)

    const card = cards.find((c) => c.id === deck[index])
    const done = index >= deck.length

    function restart(nextFilter = filter, nextDeck = buildDeck(cards, nextFilter)) {
        setFilter(nextFilter)
        setDeck(nextDeck)
        setIndex(0)
        setFlipped(false)
        setTally({ known: 0, again: 0 })
    }

    async function answer(known) {
        const mastery = known ? Math.min(card.mastery + 1, 5) : 0
        setTally((t) => ({ known: t.known + (known ? 1 : 0), again: t.again + (known ? 0 : 1) }))
        setFlipped(false)
        setIndex((i) => i + 1)
        onUpdate({ ...card, mastery })
        try {
            await api.updateFlashcard(card.id, { mastery })
        } catch (err) {
            setError(err)
        }
    }

    // Raccourcis clavier : espace pour retourner, ← à revoir, → je savais
    useEffect(() => {
        function onKey(e) {
            if (done || !card || e.target.closest('input, textarea')) return
            if (e.key === ' ') {
                e.preventDefault()
                setFlipped((f) => !f)
            } else if (flipped && e.key === 'ArrowRight') answer(true)
            else if (flipped && e.key === 'ArrowLeft') answer(false)
        }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
    })

    if (deck.length === 0) {
        return (
            <div className='empty-state'>
                Toutes tes cartes sont acquises 🎉
                <button className='btn btn-primary' onClick={() => restart('all')}>Tout réviser quand même</button>
            </div>
        )
    }

    if (done) {
        const toReview = deck.filter((id) => (cards.find((c) => c.id === id)?.mastery ?? 0) === 0)
        return (
            <div className='study-done panel'>
                <h2>Session terminée !</h2>
                <p className='muted'>
                    {tally.known} carte{tally.known > 1 ? 's' : ''} sue{tally.known > 1 ? 's' : ''} · {tally.again} à revoir
                </p>
                <div className='study-done-actions'>
                    {toReview.length > 0 && (
                        <button className='btn btn-primary' onClick={() => restart(filter, shuffle(toReview))}>
                            Revoir les {toReview.length} ratées
                        </button>
                    )}
                    <button className='btn btn-ghost' onClick={() => restart()}>Recommencer</button>
                </div>
            </div>
        )
    }

    return (
        <div className='study'>
            <div className='study-toolbar'>
                <div className='segmented'>
                    <button className={filter === 'all' ? 'active' : ''} onClick={() => restart('all')}>Toutes</button>
                    <button className={filter === 'review' ? 'active' : ''} onClick={() => restart('review')}>Non acquises</button>
                </div>
                <span className='muted'>{index + 1} / {deck.length}</span>
                <button className='icon-btn' aria-label="Mélanger" title="Mélanger" onClick={() => restart(filter, shuffle(deck))}>
                    <Icon name="shuffle" size={18} />
                </button>
            </div>

            <div className='study-progress'><div style={{ transform: `scaleX(${index / deck.length})` }} /></div>

            <button
                className={`flashcard ${flipped ? 'flipped' : ''}`}
                onClick={() => setFlipped(!flipped)}
                aria-label={flipped ? 'Voir le recto' : 'Voir la réponse'}
            >
                <div className='flashcard-inner'>
                    <div className='flashcard-face flashcard-front'>
                        {card.topic && <span className='flashcard-topic'>{card.topic}</span>}
                        <p>{card.front}</p>
                        <span className='flashcard-hint'>Clique ou appuie sur espace pour retourner</span>
                    </div>
                    <div className='flashcard-face flashcard-back'>
                        {card.topic && <span className='flashcard-topic'>{card.topic}</span>}
                        <p>{card.back}</p>
                    </div>
                </div>
            </button>

            <div className={`study-answers ${flipped ? 'visible' : ''}`}>
                <button className='btn study-again' onClick={() => answer(false)} disabled={!flipped}>
                    <Icon name="rotate" size={16} /> À revoir
                </button>
                <button className='btn study-known' onClick={() => answer(true)} disabled={!flipped}>
                    <Icon name="check" size={16} /> Je savais
                </button>
            </div>

            <div className='study-footer'>
                <ErrorBanner error={error} />
                <button className='study-edit' onClick={onManage}>
                    <Icon name="edit" size={14} /> Modifier les cartes
                </button>
            </div>
        </div>
    )
}

// ---------- Gestion ----------

function CardForm({ initial = { front: '', back: '' }, submitLabel, onSubmit, onCancel }) {
    const [front, setFront] = useState(initial.front)
    const [back, setBack] = useState(initial.back)
    const [saving, setSaving] = useState(false)

    async function handleSubmit(e) {
        e.preventDefault()
        setSaving(true)
        const ok = await onSubmit({ front, back })
        setSaving(false)
        if (ok && !onCancel) {
            setFront('')
            setBack('')
        }
    }

    return (
        <form className='card-form' onSubmit={handleSubmit}>
            <label className='field'>
                <span className='field-label'>Recto (question)</span>
                <textarea className='textarea' value={front} onChange={(e) => setFront(e.target.value)} rows={2} required />
            </label>
            <label className='field'>
                <span className='field-label'>Verso (réponse)</span>
                <textarea className='textarea' value={back} onChange={(e) => setBack(e.target.value)} rows={2} required />
            </label>
            <div className='card-form-actions'>
                {onCancel && <button type="button" className='btn btn-ghost btn-sm' onClick={onCancel}>Annuler</button>}
                <button className='btn btn-primary btn-sm' disabled={saving || !front.trim() || !back.trim()}>{submitLabel}</button>
            </div>
        </form>
    )
}

function ManageMode({ courseId, cards, setCards }) {
    const [editingId, setEditingId] = useState(null)
    const [toDelete, setToDelete] = useState(null)
    const [query, setQuery] = useState('')
    const [count, setCount] = useState(10)
    const [generating, setGenerating] = useState(false)
    const [error, setError] = useState(null)

    const q = query.toLowerCase()
    const visible = cards.filter((c) => !q || c.front.toLowerCase().includes(q) || c.back.toLowerCase().includes(q))

    async function add(card) {
        setError(null)
        try {
            const created = await api.addFlashcard(courseId, card)
            setCards((list) => [created, ...list])
            return true
        } catch (err) {
            setError(err)
            return false
        }
    }

    async function save(id, changes) {
        setError(null)
        try {
            const updated = await api.updateFlashcard(id, changes)
            setCards((list) => list.map((c) => (c.id === id ? updated : c)))
            setEditingId(null)
            return true
        } catch (err) {
            setError(err)
            return false
        }
    }

    async function confirmDelete() {
        const card = toDelete
        setToDelete(null)
        try {
            await api.deleteFlashcard(card.id)
            setCards((list) => list.filter((c) => c.id !== card.id))
        } catch (err) {
            setError(err)
        }
    }

    async function generateMore() {
        setGenerating(true)
        setError(null)
        try {
            const created = await api.generateFlashcards(courseId, count)
            setCards((list) => [...created, ...list])
        } catch (err) {
            setError(err)
        }
        setGenerating(false)
    }

    return (
        <div className='manage'>
            <div className='manage-top'>
                <section className='panel'>
                    <h2 className='panel-title'>Ajouter une carte</h2>
                    <CardForm submitLabel="Ajouter" onSubmit={add} />
                </section>
                <section className='panel manage-generate'>
                    <h2 className='panel-title'>Générer avec l'IA</h2>
                    <p className='panel-sub'>L'IA relit ton cours et crée des cartes sur ce qui n'est pas encore couvert.</p>
                    <label className='field'>
                        <span className='field-label'>Nombre de cartes : {count}</span>
                        <input type="range" className='range' min="5" max="40" step="5" value={count} onChange={(e) => setCount(Number(e.target.value))} />
                    </label>
                    <button className='btn btn-soft' onClick={generateMore} disabled={generating}>
                        <Icon name="sparkle" size={16} /> Générer {count} cartes
                    </button>
                </section>
            </div>

            <ErrorBanner error={error} />

            <div className='manage-list-header'>
                <h2 className='section-title'>Toutes les cartes</h2>
                {cards.length > 5 && (
                    <input className='input manage-search' placeholder="Filtrer…" value={query} onChange={(e) => setQuery(e.target.value)} />
                )}
            </div>

            {cards.length === 0 && <div className='empty-state'>Aucune carte pour l'instant : ajoute-en une ou laisse l'IA les créer.</div>}

            <ul className='card-list'>
                {visible.map((card) => (
                    <li key={card.id} className='card-item'>
                        {editingId === card.id ? (
                            <CardForm
                                initial={card}
                                submitLabel="Enregistrer"
                                onSubmit={(changes) => save(card.id, changes)}
                                onCancel={() => setEditingId(null)}
                            />
                        ) : (
                            <>
                                <div className='card-item-sides'>
                                    <p className='card-item-front'>{card.front}</p>
                                    <p className='card-item-back'>{card.back}</p>
                                </div>
                                <div className='card-item-meta'>
                                    <span className='card-source'>{card.source === 'ai' ? 'IA' : 'Perso'}</span>
                                    <span className='mastery' title={`Maîtrise : ${Math.min(card.mastery, MASTERED)} / ${MASTERED}`}>
                                        {Array.from({ length: MASTERED }, (_, i) => (
                                            <span key={i} className={i < card.mastery ? 'on' : ''} />
                                        ))}
                                    </span>
                                    <button className='icon-btn' aria-label="Modifier" onClick={() => setEditingId(card.id)}>
                                        <Icon name="edit" size={16} />
                                    </button>
                                    <button className='icon-btn danger' aria-label="Supprimer" onClick={() => setToDelete(card)}>
                                        <Icon name="trash" size={16} />
                                    </button>
                                </div>
                            </>
                        )}
                    </li>
                ))}
            </ul>

            {generating && <AiLoader title="Nouvelles flashcards" steps={GENERATE_STEPS} />}
            {toDelete && (
                <ConfirmModal
                    title="Supprimer cette carte ?"
                    message={`« ${toDelete.front} »`}
                    onConfirm={confirmDelete}
                    onCancel={() => setToDelete(null)}
                />
            )}
        </div>
    )
}

export default FlashcardsPage
