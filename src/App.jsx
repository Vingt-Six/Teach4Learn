import { useEffect } from 'react'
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
import AuthPage from './pages/auth/AuthPage'
import AccountPage from './pages/account/AccountPage'
import AdminPage from './pages/admin/AdminPage'
import { useAuth } from './auth/context'
import { navigate, useRoute } from './router'

function getPage({ segments, query }, isAdmin) {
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
        case 'compte':
            return { section: 'account', title: 'Mon compte', element: <AccountPage query={query} /> }
        case 'admin':
            return isAdmin
                ? { section: 'admin', title: 'Administration', element: <AdminPage /> }
                : { section: 'home', element: <Home /> }
        default:
            return { section: 'home', element: <Home /> }
    }
}

const AUTH_SECTIONS = ['connexion', 'inscription']

function App() {
    const route = useRoute()
    const { status, isAdmin } = useAuth()
    const section = route.segments[0]

    // Connecté mais sur une page de connexion (ex. après Google) : direction l'accueil
    useEffect(() => {
        if (status === 'authenticated' && AUTH_SECTIONS.includes(section)) navigate('/')
    }, [status, section])

    if (status === 'loading') {
        return <div className='app-loading'><div className='spinner' /></div>
    }

    if (status === 'anonymous') {
        return (
            <AuthPage
                key={section}
                mode={section === 'inscription' ? 'register' : 'login'}
                errorCode={section === 'connexion' ? route.query.get('erreur') : null}
            />
        )
    }

    const page = getPage(route, isAdmin)

    return (
        <>
            <Sidebar active={page.section} isAdmin={isAdmin} />
            <main className='app-main'>
                {!page.hideTopbar && <Topbar title={page.title} />}
                {page.element}
            </main>
        </>
    )
}

export default App
