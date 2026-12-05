import { useCallback, useEffect, useMemo, useState } from 'react'
import { api, UNAUTHORIZED_EVENT } from '../api'
import { AuthContext } from './context'

// Garde l'utilisateur connecté en mémoire. La session elle-même est un cookie
// HttpOnly géré par le serveur : le client n'a jamais accès au jeton.
function AuthProvider({ children }) {
    const [state, setState] = useState({ status: 'loading', user: null, error: null })
    const [googleEnabled, setGoogleEnabled] = useState(false)

    const loadSession = useCallback(() => {
        return api.me()
            .then(({ user }) => setState({ status: 'authenticated', user, error: null }))
            .catch((error) => setState({
                status: 'anonymous',
                user: null,
                // 401 = simplement pas connecté ; autre chose = serveur injoignable
                error: error.status === 401 ? null : error,
            }))
    }, [])

    useEffect(() => {
        loadSession()
        api.authConfig().then((c) => setGoogleEnabled(Boolean(c.google))).catch(() => {})
    }, [loadSession])

    // Un appel API a reçu 401 : la session a expiré ou a été révoquée
    useEffect(() => {
        function onUnauthorized() {
            setState({ status: 'anonymous', user: null, error: null })
        }
        window.addEventListener(UNAUTHORIZED_EVENT, onUnauthorized)
        return () => window.removeEventListener(UNAUTHORIZED_EVENT, onUnauthorized)
    }, [])

    const value = useMemo(() => ({
        ...state,
        googleEnabled,
        isAdmin: state.user?.role === 'admin',
        async login(email, password) {
            const { user } = await api.login(email, password)
            setState({ status: 'authenticated', user, error: null })
        },
        async register(name, email, password) {
            const { user } = await api.register(name, email, password)
            setState({ status: 'authenticated', user, error: null })
        },
        async logout() {
            try {
                await api.logout()
            } finally {
                setState({ status: 'anonymous', user: null, error: null })
            }
        },
        setUser(user) {
            setState((s) => ({ ...s, user }))
        },
        signedOut() {
            setState({ status: 'anonymous', user: null, error: null })
        },
        retry: loadSession,
    }), [state, googleEnabled, loadSession])

    return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export default AuthProvider
