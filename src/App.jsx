import './App.css'
import Sidebar from './components/sidebar/Sidebar'
import Topbar from './components/topbar/Topbar'
import Home from './components/home/Home'
import CoursesPage from './pages/courses/CoursesPage'
import CoursePage from './pages/course/CoursePage'
import ExamPage from './pages/exam/ExamPage'
import ResultPage from './pages/result/ResultPage'
import ResultsPage from './pages/results/ResultsPage'
import FlashcardsHub from './pages/flashcards/FlashcardsHub'
import FlashcardsPage from './pages/flashcards/FlashcardsPage'
import { useRoute } from './router'

function getPage({ segments, query }) {
    const [section, id] = segments
    switch (section) {
        case undefined:
            return { section: 'home', element: <Home /> }
        case 'cours':
            return id
                ? { section: 'courses', element: <CoursePage key={id} id={id} preset={query.get('type')} /> }
                : { section: 'courses', title: 'Mes cours', element: <CoursesPage search={query.get('q') ?? ''} /> }
        case 'examen':
            return { section: 'courses', element: <ExamPage key={id} id={id} />, hideTopbar: true }
        case 'resultat':
            return { section: 'results', element: <ResultPage key={id} id={id} /> }
        case 'resultats':
            return { section: 'results', title: 'Mes résultats', element: <ResultsPage /> }
        case 'flashcards':
            return id
                ? { section: 'flashcards', element: <FlashcardsPage key={id} courseId={id} /> }
                : { section: 'flashcards', title: 'Flashcards', element: <FlashcardsHub /> }
        default:
            return { section: 'home', element: <Home /> }
    }
}

function App() {
    const route = useRoute()
    const page = getPage(route)

    return (
        <>
            <Sidebar active={page.section} />
            <main className='app-main'>
                {!page.hideTopbar && <Topbar title={page.title} />}
                {page.element}
            </main>
        </>
    )
}

export default App
