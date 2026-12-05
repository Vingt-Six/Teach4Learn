import './Sidebar.css'

const links = [
    {
        label: 'Accueil',
        section: 'home',
        href: '#/',
        icon: (
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M3 10.5 12 3l9 7.5" />
                <path d="M5 9.5V20a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1V9.5" />
            </svg>
        ),
    },
    {
        label: 'Mes Cours',
        section: 'courses',
        href: '#/cours',
        icon: (
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
                <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2Z" />
            </svg>
        ),
    },
    {
        label: 'Flashcards',
        section: 'flashcards',
        href: '#/flashcards',
        icon: (
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <rect x="3" y="7" width="14" height="14" rx="2" />
                <path d="M7 3h12a2 2 0 0 1 2 2v12" />
            </svg>
        ),
    },
    {
        label: 'Mes Résultats',
        section: 'results',
        href: '#/resultats',
        icon: (
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M3 3v18h18" />
                <path d="M7 15l4-5 3 3 5-7" />
            </svg>
        ),
    },
]

const adminLink = {
    label: 'Admin',
    section: 'admin',
    href: '#/admin',
    icon: (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 3 4 6v6c0 5 3.4 8.4 8 9 4.6-.6 8-4 8-9V6Z" />
        </svg>
    ),
}

function Sidebar({ active, isAdmin }) {
    return (
        <aside className='sidebar'>
            <a href="#/" className='sidebar-logo'>
                <span className='sidebar-logo-mark'>4</span>
                <h1>Fast4Learn</h1>
            </a>
            <nav className='sidebar-links'>
                {(isAdmin ? [...links, adminLink] : links).map((link) => (
                    <a href={link.href} key={link.label} className={link.section === active ? 'active' : ''}>
                        {link.icon}
                        <span>{link.label}</span>
                    </a>
                ))}
            </nav>
        </aside>
    )
}

export default Sidebar;
