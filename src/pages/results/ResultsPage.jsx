import './ResultsPage.css'
import { api, formatDate } from '../../api'
import { useFetch } from '../../hooks/useFetch'
import { ErrorBanner, PageLoading } from '../../components/ui/ui'

function ResultsPage() {
    const { data: attempts, error, loading } = useFetch(api.attempts, [])

    if (loading) return <PageLoading />

    const average = attempts?.length
        ? Math.round(attempts.reduce((sum, a) => sum + a.percent, 0) / attempts.length)
        : null

    return (
        <div className='page'>
            <ErrorBanner error={error} />

            {attempts?.length > 0 && (
                <div className='stats-row'>
                    <div className='stat'>
                        <span className='stat-value'>{attempts.length}</span>
                        <span className='stat-label'>tests passés</span>
                    </div>
                    <div className='stat'>
                        <span className='stat-value'>{average}%</span>
                        <span className='stat-label'>score moyen</span>
                    </div>
                    <div className='stat'>
                        <span className='stat-value'>{Math.max(...attempts.map((a) => a.percent))}%</span>
                        <span className='stat-label'>meilleur score</span>
                    </div>
                </div>
            )}

            {attempts?.length === 0 ? (
                <div className='empty-state'>
                    Tu n'as encore passé aucun test.
                    <a className='btn btn-primary' href="#/">Importer un cours</a>
                </div>
            ) : (
                <ul className='exam-list'>
                    {attempts?.map((a) => (
                        <li key={a.id}>
                            <a className='exam-row result-row' href={`#/resultat/${a.id}`}>
                                <div className='exam-row-main'>
                                    <span className='exam-row-title'>{a.examTitle ?? 'Test supprimé'}</span>
                                    <span className='exam-row-meta'>{a.courseTitle} · {a.typeLabel} · {formatDate(a.createdAt)}</span>
                                </div>
                                <span className='muted result-row-points'>{a.points} / {a.total}</span>
                                <span className={`score-pill ${a.percent >= 50 ? 'good' : 'bad'}`}>{a.percent}%</span>
                            </a>
                        </li>
                    ))}
                </ul>
            )}
        </div>
    )
}

export default ResultsPage
