import { api } from '../../api'
import { useFetch } from '../../hooks/useFetch'
import { ErrorBanner, Icon, PageLoading } from '../../components/ui/ui'
import './Flashcards.css'

function FlashcardsHub() {
    const { data: courses, error, loading } = useFetch(api.courses, [])

    if (loading) return <PageLoading />

    return (
        <div className='page'>
            <p className='muted'>Choisis un cours pour réviser ses flashcards, ou pour en créer à partir du cours.</p>
            <ErrorBanner error={error} />

            {courses?.length === 0 && (
                <div className='empty-state'>
                    Importe un cours pour que l'IA en fasse des flashcards.
                    <a className='btn btn-primary' href="#/">Importer un cours</a>
                </div>
            )}

            <div className='deck-grid'>
                {courses?.map((c) => (
                    <a key={c.id} className='deck-card' href={c.flashcardCount ? `#/flashcards/${c.id}` : `#/cours/${c.id}?type=flashcards`}>
                        <div className='deck-card-stack' aria-hidden="true"><span /><span /><span /></div>
                        <h3>{c.title}</h3>
                        <p className='muted'>
                            {c.flashcardCount ? `${c.flashcardCount} cartes` : 'Pas encore de flashcards'}
                        </p>
                        <span className='deck-card-cta'>
                            {c.flashcardCount ? 'Réviser' : 'Créer les flashcards'} <Icon name="arrowRight" size={14} />
                        </span>
                    </a>
                ))}
            </div>
        </div>
    )
}

export default FlashcardsHub
