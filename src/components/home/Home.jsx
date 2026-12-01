import { useState } from 'react'
import './Home.css'
import CourseCard from './CourseCard'
import UploadBox from '../upload/UploadBox'
import { api } from '../../api'
import { useFetch } from '../../hooks/useFetch'
import { ErrorBanner } from '../ui/ui'

const suggestions = [
    { label: 'QCM rapide', type: 'qcm' },
    { label: 'Examen blanc', type: 'examen_blanc' },
    { label: 'Vrai ou Faux', type: 'vrai_faux' },
    { label: 'Questions ouvertes', type: 'ouvertes' },
    { label: 'Texte à trous', type: 'trous' },
    { label: 'Flashcards', type: 'flashcards' },
]

function Home() {
    const [preset, setPreset] = useState(null)
    const { data: courses, error } = useFetch(api.courses, [])

    return (
        <div className='home'>
            <section className='hero'>
                <h1>Transforme ton cours en examen blanc</h1>

                <UploadBox preset={preset} />

                <p className='hero-chips-label'>Tu sais déjà ce que tu veux ? Choisis, puis importe ton cours :</p>
                <div className='hero-chips'>
                    {suggestions.map((s) => (
                        <button
                            className={`hero-chip ${preset === s.type ? 'active' : ''}`}
                            key={s.type}
                            onClick={() => setPreset(preset === s.type ? null : s.type)}
                            aria-pressed={preset === s.type}
                        >
                            {s.label}
                        </button>
                    ))}
                </div>
            </section>

            <section className='recent'>
                <div className='recent-header'>
                    <h2>Mes cours récents</h2>
                    <a href="#/cours">Voir tout</a>
                </div>

                <ErrorBanner error={error} />
                {courses?.length === 0 && (
                    <div className='empty-state'>Tes cours importés apparaîtront ici.</div>
                )}
                <div className='recent-grid'>
                    {courses?.slice(0, 4).map((course, i) => (
                        <CourseCard key={course.id} course={course} index={i} />
                    ))}
                </div>
            </section>
        </div>
    )
}

export default Home;
