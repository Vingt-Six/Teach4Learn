import { useEffect, useRef, useState } from 'react'
import './Topbar.css'
import { navigate } from '../../router'
import { useAuth } from '../../auth/context'
import { Icon } from '../ui/ui'

function UserMenu() {
    const { user, isAdmin, logout } = useAuth()
    const [open, setOpen] = useState(false)
    const ref = useRef(null)

    // Fermeture au clic extérieur ou avec Échap
    useEffect(() => {
        if (!open) return
        function onPointer(e) {
            if (!ref.current?.contains(e.target)) setOpen(false)
        }
        function onKey(e) {
            if (e.key === 'Escape') {
                setOpen(false)
                ref.current?.querySelector('.topbar-avatar')?.focus()
            }
        }
        document.addEventListener('mousedown', onPointer)
        document.addEventListener('keydown', onKey)
        return () => {
            document.removeEventListener('mousedown', onPointer)
            document.removeEventListener('keydown', onKey)
        }
    }, [open])

    const initial = user.name.trim().charAt(0).toUpperCase() || '?'

    return (
        <div className='user-menu' ref={ref}>
            <button
                className='topbar-avatar'
                onClick={() => setOpen(!open)}
                aria-haspopup="menu"
                aria-expanded={open}
                aria-label={`Menu de ${user.name}`}
            >
                {initial}
            </button>
            {open && (
                <div className='user-menu-panel' role="menu">
                    <div className='user-menu-header'>
                        <span className='user-menu-name'>{user.name}</span>
                        <span className='user-menu-email'>{user.email}</span>
                    </div>
                    <a href="#/compte" role="menuitem" onClick={() => setOpen(false)}>
                        <Icon name="user" size={16} /> Mon compte
                    </a>
                    {isAdmin && (
                        <a href="#/admin" role="menuitem" onClick={() => setOpen(false)}>
                            <Icon name="shield" size={16} /> Administration
                        </a>
                    )}
                    <button role="menuitem" onClick={logout}>
                        <Icon name="logout" size={16} /> Se déconnecter
                    </button>
                </div>
            )}
        </div>
    )
}

function Topbar({ title }) {
    const { user } = useAuth()
    const firstName = user.name.trim().split(/\s+/)[0]

    function handleSearch(e) {
        e.preventDefault()
        const q = new FormData(e.currentTarget).get('q').trim()
        navigate(q ? `/cours?q=${encodeURIComponent(q)}` : '/cours')
    }

    return (
        <header className='topbar'>
            <div>
                <p className='topbar-eyebrow'>Bon retour {firstName} 👋</p>
                <h2>{title ?? "Qu'est-ce qu'on révise aujourd'hui ?"}</h2>
            </div>

            <div className='topbar-actions'>
                <form className='topbar-search' onSubmit={handleSearch} role="search">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <circle cx="11" cy="11" r="7" />
                        <path d="m21 21-4.3-4.3" />
                    </svg>
                    <input type="text" name="q" placeholder="Rechercher un cours..." />
                </form>
                <UserMenu />
            </div>
        </header>
    )
}

export default Topbar;
