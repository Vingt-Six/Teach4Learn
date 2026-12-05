import { useState } from 'react'
import './AccountPage.css'
import { api, authErrorMessage } from '../../api'
import { useAuth } from '../../auth/context'
import { ErrorBanner, Icon } from '../../components/ui/ui'
import PasswordField from '../../components/ui/PasswordField'

function SuccessBanner({ message }) {
    if (!message) return null
    return (
        <div className='success-banner' role="status">
            <Icon name="check" />
            <span>{message}</span>
        </div>
    )
}

// Petit état commun aux formulaires : envoi, erreur, message de succès
function useAction() {
    const [state, setState] = useState({ busy: false, error: null, success: null })
    async function run(fn, successMessage) {
        setState({ busy: true, error: null, success: null })
        try {
            await fn()
            setState({ busy: false, error: null, success: successMessage })
            return true
        } catch (error) {
            setState({ busy: false, error, success: null })
            return false
        }
    }
    return [state, run]
}

// Ouvre le flux Google renvoyé par le serveur (liaison ou ré-authentification)
async function goToGoogle(promise) {
    const { url } = await promise
    window.location.assign(url)
}

// Erreur « reauth_required » : le compte n'a pas de mot de passe, il faut
// confirmer son identité avec Google avant l'action sensible
function ReauthNotice({ error }) {
    const [state, setState] = useState({ busy: false, error: null })

    if (error?.code !== 'reauth_required') return <ErrorBanner error={error} />

    async function confirm() {
        setState({ busy: true, error: null })
        try {
            await goToGoogle(api.googleReauth())
        } catch (err) {
            setState({ busy: false, error: err })
        }
    }

    return (
        <div className='account-reauth'>
            <ErrorBanner error={error} />
            <ErrorBanner error={state.error} />
            <button type="button" className='btn btn-soft btn-sm' onClick={confirm} disabled={state.busy}>
                {state.busy ? 'Redirection…' : 'Confirmer avec Google'}
            </button>
        </div>
    )
}

// Fenêtre qui demande le mot de passe avant une action sensible
function PasswordPrompt({ title, message, confirmLabel, busy, error, onConfirm, onCancel }) {
    const [password, setPassword] = useState('')
    return (
        <div className='modal-backdrop' onClick={onCancel}>
            <form
                className='modal'
                role="dialog"
                aria-modal="true"
                aria-labelledby="password-prompt-title"
                onClick={(e) => e.stopPropagation()}
                onSubmit={(e) => { e.preventDefault(); onConfirm(password) }}
            >
                <h3 id="password-prompt-title">{title}</h3>
                <p className='panel-sub'>{message}</p>
                <PasswordField id="prompt-password" label="Ton mot de passe" value={password} onChange={setPassword} autoComplete="current-password" autoFocus />
                <ErrorBanner error={error} />
                <div className='modal-actions'>
                    <button type="button" className='btn btn-ghost' onClick={onCancel}>Annuler</button>
                    <button className='btn btn-primary' disabled={!password || busy}>{busy ? 'Vérification…' : confirmLabel}</button>
                </div>
            </form>
        </div>
    )
}

function ProfileSection() {
    const { user, setUser } = useAuth()
    const [name, setName] = useState(user.name)
    const [state, run] = useAction()

    function handleSubmit(e) {
        e.preventDefault()
        run(async () => {
            const { user: updated } = await api.updateAccount({ name: name.trim() })
            setUser(updated)
        }, 'Ton nom a été mis à jour.')
    }

    return (
        <section className='panel account-section'>
            <div>
                <h2 className='panel-title'>Profil</h2>
                <p className='panel-sub'>Ton nom apparaît dans l'application.</p>
            </div>
            <form className='account-form' onSubmit={handleSubmit}>
                <div className='field'>
                    <label className='field-label' htmlFor="account-name">Prénom ou pseudo</label>
                    <input id="account-name" className='input' value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" maxLength={60} required />
                </div>
                <div className='field'>
                    <label className='field-label' htmlFor="account-email">Email</label>
                    <input id="account-email" className='input' value={user.email} readOnly aria-readonly="true" />
                </div>
                <ErrorBanner error={state.error} />
                <SuccessBanner message={state.success} />
                <div className='account-actions'>
                    <button className='btn btn-primary btn-sm' disabled={state.busy || !name.trim() || name.trim() === user.name}>
                        Enregistrer
                    </button>
                </div>
            </form>
        </section>
    )
}

function PasswordSection() {
    const { user, setUser } = useAuth()
    const [current, setCurrent] = useState('')
    const [next, setNext] = useState('')
    const [confirm, setConfirm] = useState('')
    const [state, run] = useAction()
    const [mismatch, setMismatch] = useState(false)

    function handleSubmit(e) {
        e.preventDefault()
        if (next !== confirm) {
            setMismatch(true)
            return
        }
        setMismatch(false)
        run(async () => {
            await api.changePassword(user.hasPassword ? current : undefined, next)
            setUser({ ...user, hasPassword: true })
            setCurrent('')
            setNext('')
            setConfirm('')
        }, user.hasPassword
            ? 'Mot de passe modifié. Tes autres appareils ont été déconnectés.'
            : 'Mot de passe défini : tu peux maintenant te connecter avec ton email.')
    }

    return (
        <section className='panel account-section'>
            <div>
                <h2 className='panel-title'>{user.hasPassword ? 'Mot de passe' : 'Définir un mot de passe'}</h2>
                <p className='panel-sub'>
                    {user.hasPassword
                        ? 'Changer ton mot de passe déconnecte tes autres appareils.'
                        : 'Ton compte utilise Google. Ajoute un mot de passe pour pouvoir aussi te connecter avec ton email.'}
                </p>
            </div>
            <form className='account-form' onSubmit={handleSubmit}>
                {/* Aide les gestionnaires de mots de passe à associer le bon compte */}
                <input type="text" name="username" autoComplete="username" value={user.email} readOnly hidden />
                {user.hasPassword && (
                    <PasswordField id="pw-current" label="Mot de passe actuel" value={current} onChange={setCurrent} autoComplete="current-password" />
                )}
                <PasswordField id="pw-new" label="Nouveau mot de passe" value={next} onChange={setNext} autoComplete="new-password" minLength={10} hint="Au moins 10 caractères." />
                <PasswordField id="pw-confirm" label="Confirme le nouveau mot de passe" value={confirm} onChange={setConfirm} autoComplete="new-password" minLength={10} />
                {mismatch
                    ? <ErrorBanner error="Les deux mots de passe ne correspondent pas." />
                    : <ReauthNotice error={state.error} />}
                <SuccessBanner message={state.success} />
                <div className='account-actions'>
                    <button className='btn btn-primary btn-sm' disabled={state.busy || !next || !confirm || (user.hasPassword && !current)}>
                        {user.hasPassword ? 'Changer le mot de passe' : 'Définir le mot de passe'}
                    </button>
                </div>
            </form>
        </section>
    )
}

function GoogleSection({ notice }) {
    const { user, setUser, googleEnabled } = useAuth()
    const [prompt, setPrompt] = useState(null) // 'link' | 'unlink'
    const [state, setState] = useState({ busy: false, error: null, success: null })

    if (!googleEnabled && !user.google) return null

    async function handleConfirm(password) {
        setState({ busy: true, error: null, success: null })
        try {
            if (prompt === 'link') {
                // La page part vers Google : on garde l'état « occupé »
                await goToGoogle(api.linkGoogle(password))
                return
            }
            const { user: updated } = await api.unlinkGoogle(password)
            setUser(updated)
            setPrompt(null)
            setState({ busy: false, error: null, success: 'Ton compte Google a été dissocié.' })
        } catch (error) {
            setState({ busy: false, error, success: null })
        }
    }

    function open(kind) {
        setState({ busy: false, error: null, success: null })
        setPrompt(kind)
    }

    return (
        <section className='panel account-section'>
            <div>
                <h2 className='panel-title'>Connexion avec Google</h2>
                <p className='panel-sub'>
                    {user.google
                        ? 'Ton compte Google est associé : tu peux te connecter en un clic.'
                        : 'Associe ton compte Google pour te connecter sans mot de passe.'}
                </p>
            </div>
            {notice}
            <SuccessBanner message={state.success} />
            <div className='account-row'>
                <span className={`account-status ${user.google ? 'on' : ''}`}>
                    <Icon name={user.google ? 'check' : 'x'} size={14} />
                    {user.google ? 'Associé' : 'Non associé'}
                </span>
                {user.google ? (
                    <button className='btn btn-ghost btn-sm' onClick={() => open('unlink')} disabled={!user.hasPassword}>
                        Dissocier
                    </button>
                ) : (
                    <button className='btn btn-soft btn-sm' onClick={() => open('link')} disabled={!user.hasPassword}>
                        Associer Google
                    </button>
                )}
            </div>
            {!user.hasPassword && (
                <p className='field-hint'>
                    {user.google
                        ? 'Définis d\'abord un mot de passe pour pouvoir dissocier Google.'
                        : 'Définis d\'abord un mot de passe pour pouvoir associer Google.'}
                </p>
            )}

            {prompt && (
                <PasswordPrompt
                    title={prompt === 'link' ? 'Associer ton compte Google' : 'Dissocier ton compte Google'}
                    message={prompt === 'link'
                        ? 'Par sécurité, confirme ton mot de passe. Tu seras ensuite redirigé vers Google.'
                        : 'Par sécurité, confirme ton mot de passe. Tu devras ensuite te connecter avec ton email.'}
                    confirmLabel={prompt === 'link' ? 'Continuer vers Google' : 'Dissocier'}
                    busy={state.busy}
                    error={state.error}
                    onConfirm={handleConfirm}
                    onCancel={() => setPrompt(null)}
                />
            )}
        </section>
    )
}

function SessionsSection() {
    const [state, run] = useAction()
    return (
        <section className='panel account-section'>
            <div>
                <h2 className='panel-title'>Appareils connectés</h2>
                <p className='panel-sub'>Tu as oublié de te déconnecter ailleurs ? Déconnecte tous tes autres appareils. Celui-ci reste connecté.</p>
            </div>
            <ErrorBanner error={state.error} />
            <SuccessBanner message={state.success} />
            <div className='account-actions'>
                <button className='btn btn-ghost btn-sm' onClick={() => run(api.logoutOthers, 'Tes autres appareils ont été déconnectés.')} disabled={state.busy}>
                    Déconnecter les autres appareils
                </button>
            </div>
        </section>
    )
}

function DeleteSection() {
    const { user, signedOut } = useAuth()
    const [open, setOpen] = useState(false)
    const [password, setPassword] = useState('')
    const [confirm, setConfirm] = useState('')
    const [state, run] = useAction()

    const canDelete = user.hasPassword ? password.length > 0 : confirm === 'SUPPRIMER'

    async function handleDelete(e) {
        e.preventDefault()
        const ok = await run(() => api.deleteAccount(user.hasPassword ? { password } : { confirm }))
        if (ok) signedOut()
    }

    function close() {
        setOpen(false)
        setPassword('')
        setConfirm('')
    }

    return (
        <section className='panel account-section account-danger'>
            <div>
                <h2 className='panel-title'>Supprimer mon compte</h2>
                <p className='panel-sub'>Ton compte, tes cours, tes tests, tes résultats et tes flashcards seront définitivement supprimés.</p>
            </div>
            <div className='account-actions'>
                <button className='btn btn-sm account-danger-btn' onClick={() => setOpen(true)}>Supprimer mon compte</button>
            </div>

            {open && (
                <div className='modal-backdrop' onClick={close}>
                    <form className='modal' role="dialog" aria-modal="true" aria-labelledby="delete-title" onClick={(e) => e.stopPropagation()} onSubmit={handleDelete}>
                        <h3 id="delete-title">Supprimer définitivement ton compte ?</h3>
                        <p className='panel-sub'>Cette action est irréversible : toutes tes données seront effacées.</p>
                        {user.hasPassword ? (
                            <PasswordField id="delete-password" label="Confirme avec ton mot de passe" value={password} onChange={setPassword} autoComplete="current-password" autoFocus />
                        ) : (
                            <div className='field'>
                                <label className='field-label' htmlFor="delete-confirm">Tape SUPPRIMER pour confirmer</label>
                                <input id="delete-confirm" className='input' value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" autoFocus />
                            </div>
                        )}
                        <ReauthNotice error={state.error} />
                        <div className='modal-actions'>
                            <button type="button" className='btn btn-ghost' onClick={close}>Annuler</button>
                            <button className='btn account-danger-btn' disabled={!canDelete || state.busy}>
                                {state.busy ? 'Suppression…' : 'Supprimer'}
                            </button>
                        </div>
                    </form>
                </div>
            )}
        </section>
    )
}

function AccountPage({ query }) {
    const linked = query.get('google') === 'lie'
    const reauthOk = query.get('reauth') === 'ok'
    const errorCode = query.get('erreur')
    const notice = linked
        ? <SuccessBanner message="Ton compte Google est maintenant associé." />
        : errorCode && errorCode !== 'reauth' ? <ErrorBanner error={authErrorMessage(errorCode)} /> : null

    return (
        <div className='page account-page'>
            {reauthOk && <SuccessBanner message="Identité confirmée, tu peux continuer (10 min)." />}
            {errorCode === 'reauth' && <ErrorBanner error={authErrorMessage('reauth')} />}
            <ProfileSection />
            <PasswordSection />
            <GoogleSection notice={notice} />
            <SessionsSection />
            <DeleteSection />
        </div>
    )
}

export default AccountPage
