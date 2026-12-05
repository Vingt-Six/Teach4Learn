import { useState } from 'react'
import './AuthPage.css'
import { authErrorMessage, GOOGLE_LOGIN_URL } from '../../api'
import { useAuth } from '../../auth/context'
import { ErrorBanner, Icon } from '../../components/ui/ui'
import PasswordField from '../../components/ui/PasswordField'

const features = [
    { icon: 'sparkle', text: "L'IA transforme ton cours en QCM, examens blancs et flashcards" },
    { icon: 'check', text: 'Correction détaillée et suivi de tes points faibles' },
    { icon: 'lock', text: 'Tes cours restent privés, liés à ton compte' },
]

function GoogleLogo() {
    return (
        <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
            <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5Z" />
            <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7Z" />
            <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2A11.9 11.9 0 0 1 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44Z" />
            <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3a12 12 0 0 1-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5Z" />
        </svg>
    )
}

function AuthPage({ mode, errorCode }) {
    const { login, register, googleEnabled, error: sessionError, retry } = useAuth()
    const isRegister = mode === 'register'

    const [name, setName] = useState('')
    const [email, setEmail] = useState('')
    const [password, setPassword] = useState('')
    const [submitting, setSubmitting] = useState(false)
    const [error, setError] = useState(null)

    const urlError = errorCode ? authErrorMessage(errorCode) : null

    async function handleSubmit(e) {
        e.preventDefault()
        setSubmitting(true)
        setError(null)
        try {
            if (isRegister) await register(name.trim(), email.trim(), password)
            else await login(email.trim(), password)
            // La connexion réussie démonte cette page : pas de setState après coup
        } catch (err) {
            setError(err)
            setSubmitting(false)
        }
    }

    return (
        <div className='auth-page'>
            <aside className='auth-brand'>
                <a href="#/" className='auth-logo'>
                    <span className='sidebar-logo-mark'>4</span>
                    <span>Fast4Learn</span>
                </a>
                <div className='auth-brand-body'>
                    <h1>Révise plus vite, retiens mieux.</h1>
                    <ul className='auth-features'>
                        {features.map((f) => (
                            <li key={f.text}>
                                <span className='auth-feature-icon'><Icon name={f.icon} size={16} /></span>
                                {f.text}
                            </li>
                        ))}
                    </ul>
                </div>
            </aside>

            <main className='auth-main'>
                <div className='auth-card'>
                    <h2>{isRegister ? 'Crée ton compte' : 'Content de te revoir'}</h2>
                    <p className='panel-sub'>
                        {isRegister
                            ? 'Quelques secondes et tu peux importer ton premier cours.'
                            : 'Connecte-toi pour retrouver tes cours et tes flashcards.'}
                    </p>

                    {sessionError && (
                        <div className='auth-alert'>
                            <ErrorBanner error={sessionError} />
                            <button className='btn btn-ghost btn-sm' onClick={retry}>Réessayer</button>
                        </div>
                    )}
                    {urlError && <ErrorBanner error={urlError} />}

                    {googleEnabled && (
                        <>
                            <a className='btn btn-ghost auth-google' href={GOOGLE_LOGIN_URL}>
                                <GoogleLogo />
                                Continuer avec Google
                            </a>
                            <div className='auth-divider'><span>ou avec ton email</span></div>
                        </>
                    )}

                    <form className='auth-form' onSubmit={handleSubmit}>
                        {isRegister && (
                            <div className='field'>
                                <label className='field-label' htmlFor="auth-name">Prénom ou pseudo</label>
                                <input
                                    id="auth-name"
                                    className='input'
                                    value={name}
                                    onChange={(e) => setName(e.target.value)}
                                    autoComplete="name"
                                    maxLength={60}
                                    required
                                    autoFocus
                                />
                            </div>
                        )}
                        <div className='field'>
                            <label className='field-label' htmlFor="auth-email">Email</label>
                            <input
                                id="auth-email"
                                className='input'
                                type="email"
                                value={email}
                                onChange={(e) => setEmail(e.target.value)}
                                autoComplete={isRegister ? 'email' : 'username'}
                                maxLength={254}
                                required
                                autoFocus={!isRegister}
                            />
                        </div>
                        <PasswordField
                            id="auth-password"
                            label="Mot de passe"
                            value={password}
                            onChange={setPassword}
                            autoComplete={isRegister ? 'new-password' : 'current-password'}
                            minLength={isRegister ? 10 : undefined}
                            hint={isRegister ? 'Au moins 10 caractères. Une phrase facile à retenir, c\'est parfait.' : undefined}
                        />

                        <div aria-live="polite">
                            <ErrorBanner error={error} />
                        </div>

                        <button className='btn btn-primary auth-submit' disabled={submitting}>
                            {submitting
                                ? (isRegister ? 'Création du compte…' : 'Connexion…')
                                : (isRegister ? 'Créer mon compte' : 'Se connecter')}
                        </button>
                    </form>

                    <p className='auth-switch'>
                        {isRegister ? (
                            <>Déjà un compte ? <a href="#/connexion">Se connecter</a></>
                        ) : (
                            <>Pas encore de compte ? <a href="#/inscription">S'inscrire</a></>
                        )}
                    </p>
                </div>
            </main>
        </div>
    )
}

export default AuthPage
