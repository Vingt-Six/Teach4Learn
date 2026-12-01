import './CourseCard.css'
import { formatDate } from '../../api'

const accents = ['#665FAF', '#8D85D6', '#514A8C', '#A39BE3']

function CourseCard({ course, index = 0, onDelete }) {
    const accent = accents[index % accents.length]
    const progress = course.bestScore
    const meta = [
        `${course.files.length} fichier${course.files.length > 1 ? 's' : ''}`,
        course.flashcardCount ? `${course.flashcardCount} flashcards` : null,
        `importé le ${formatDate(course.createdAt)}`,
    ].filter(Boolean).join(' · ')

    return (
        <div className='course-card'>
            <div className='course-card-top'>
                <div className='course-card-icon' style={{ backgroundColor: accent }}>
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
                        <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2Z" />
                    </svg>
                </div>
                {onDelete && (
                    <button className='icon-btn danger' aria-label={`Supprimer ${course.title}`} onClick={() => onDelete(course)}>
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M3 6h18" /><path d="M8 6V4h8v2" /><path d="M19 6l-1 14H6L5 6" />
                        </svg>
                    </button>
                )}
            </div>

            <h3>{course.title}</h3>
            <p className='course-card-meta'>{meta}</p>

            <div className='course-card-footer'>
                {progress === null ? (
                    <span className='course-card-badge new'>Non commencé</span>
                ) : (
                    <div className='course-card-progress' title="Meilleur score">
                        <div className='course-card-progress-bar'>
                            <div style={{ width: `${progress}%`, backgroundColor: accent }} />
                        </div>
                        <span>{progress}%</span>
                    </div>
                )}
                <a className='course-card-btn' href={`#/cours/${course.id}`}>
                    {progress === null ? 'Commencer' : 'Reprendre'}
                </a>
            </div>
        </div>
    )
}

export default CourseCard;
