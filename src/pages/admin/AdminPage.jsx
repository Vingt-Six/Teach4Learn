import { useState } from 'react'
import './AdminPage.css'
import { api, formatDate } from '../../api'
import { useAuth } from '../../auth/context'
import { useFetch } from '../../hooks/useFetch'
import { ConfirmModal, ErrorBanner, Icon, PageLoading } from '../../components/ui/ui'

const STATS = [
    { key: 'users', label: 'utilisateurs' },
    { key: 'courses', label: 'cours importés' },
    { key: 'exams', label: 'tests générés' },
    { key: 'attempts', label: 'tests passés' },
    { key: 'flashcards', label: 'flashcards' },
]

function normalize(s) {
    return s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
}

function AdminPage() {
    const { user: me } = useAuth()
    const stats = useFetch(api.adminStats, [])
    const users = useFetch(api.adminUsers, [])
    const [query, setQuery] = useState('')
    const [pending, setPending] = useState(null) // { action, user }
    const [busyId, setBusyId] = useState(null)
    const [error, setError] = useState(null)

    if (users.loading) return <PageLoading />
    if (users.error) return <div className='page'><ErrorBanner error={users.error} /></div>

    const q = normalize(query)
    const visible = users.data.filter((u) => !q || normalize(u.name).includes(q) || normalize(u.email).includes(q))

    async function apply(action, user) {
        setPending(null)
        setBusyId(user.id)
        setError(null)
        try {
            if (action === 'delete') {
                await api.adminDeleteUser(user.id)
                users.setData((list) => list.filter((u) => u.id !== user.id))
            } else {
                const changes = action === 'role'
                    ? { role: user.role === 'admin' ? 'user' : 'admin' }
                    : { disabled: !user.disabled }
                const updated = await api.adminUpdateUser(user.id, changes)
                users.setData((list) => list.map((u) => (u.id === user.id ? { ...u, ...updated } : u)))
            }
            stats.reload()
        } catch (err) {
            setError(err)
        }
        setBusyId(null)
    }

    const confirmTexts = pending && {
        delete: {
            title: 'Supprimer cet utilisateur ?',
            message: `Le compte de ${pending.user.name} (${pending.user.email}) et toutes ses données seront définitivement supprimés.`,
            label: 'Supprimer',
        },
        role: pending.user.role === 'admin'
            ? { title: 'Retirer les droits admin ?', message: `${pending.user.name} redeviendra un utilisateur normal.`, label: 'Retirer' }
            : { title: 'Nommer administrateur ?', message: `${pending.user.name} pourra gérer tous les comptes du site.`, label: 'Nommer admin' },
        disabled: pending.user.disabled
            ? { title: 'Réactiver ce compte ?', message: `${pending.user.name} pourra de nouveau se connecter.`, label: 'Réactiver' }
            : { title: 'Désactiver ce compte ?', message: `${pending.user.name} sera déconnecté et ne pourra plus se connecter.`, label: 'Désactiver' },
    }[pending.action]

    return (
        <div className='page'>
            <div className='stats-row'>
                {STATS.map((s) => (
                    <div className='stat' key={s.key}>
                        <span className='stat-value'>{stats.data?.[s.key] ?? '–'}</span>
                        <span className='stat-label'>{s.label}</span>
                    </div>
                ))}
            </div>

            <section>
                <div className='admin-header'>
                    <h2 className='section-title'>Utilisateurs</h2>
                    <input
                        className='input admin-search'
                        type="search"
                        placeholder="Rechercher un nom ou un email…"
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        aria-label="Rechercher un utilisateur"
                    />
                </div>

                <ErrorBanner error={error || stats.error} />

                {visible.length === 0 && <div className='empty-state'>Aucun utilisateur ne correspond.</div>}

                <ul className='admin-users'>
                    {visible.map((u) => {
                        const isMe = u.id === me.id
                        return (
                            <li key={u.id} className={`admin-user ${u.disabled ? 'disabled' : ''}`}>
                                <span className='admin-avatar' aria-hidden="true">{u.name.trim().charAt(0).toUpperCase() || '?'}</span>
                                <div className='admin-user-main'>
                                    <span className='admin-user-name'>
                                        {u.name}
                                        {isMe && <span className='muted'> (toi)</span>}
                                    </span>
                                    <span className='admin-user-email'>{u.email}</span>
                                    <span className='admin-user-meta'>
                                        Inscrit le {formatDate(u.createdAt)}
                                        {u.lastLoginAt ? ` · dernière connexion le ${formatDate(u.lastLoginAt)}` : ''}
                                        {` · ${u.courseCount} cours · ${u.examCount} tests · ${u.flashcardCount} flashcards`}
                                    </span>
                                </div>
                                <div className='admin-badges'>
                                    {u.role === 'admin' && <span className='admin-badge admin'><Icon name="shield" size={12} /> Admin</span>}
                                    {u.google && <span className='admin-badge'>Google</span>}
                                    {u.disabled && <span className='admin-badge off'>Désactivé</span>}
                                </div>
                                {!isMe && (
                                    <div className='admin-actions'>
                                        <button className='btn btn-ghost btn-sm' disabled={busyId === u.id} onClick={() => setPending({ action: 'role', user: u })}>
                                            {u.role === 'admin' ? 'Retirer admin' : 'Nommer admin'}
                                        </button>
                                        <button className='btn btn-ghost btn-sm' disabled={busyId === u.id} onClick={() => setPending({ action: 'disabled', user: u })}>
                                            {u.disabled ? 'Réactiver' : 'Désactiver'}
                                        </button>
                                        <button className='icon-btn danger' aria-label={`Supprimer ${u.name}`} disabled={busyId === u.id} onClick={() => setPending({ action: 'delete', user: u })}>
                                            <Icon name="trash" size={16} />
                                        </button>
                                    </div>
                                )}
                            </li>
                        )
                    })}
                </ul>
            </section>

            {pending && (
                <ConfirmModal
                    title={confirmTexts.title}
                    message={confirmTexts.message}
                    confirmLabel={confirmTexts.label}
                    onConfirm={() => apply(pending.action, pending.user)}
                    onCancel={() => setPending(null)}
                />
            )}
        </div>
    )
}

export default AdminPage
