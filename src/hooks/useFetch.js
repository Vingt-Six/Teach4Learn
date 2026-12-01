import { useCallback, useEffect, useState } from 'react'

// Charge une ressource de l'API et expose de quoi la recharger ou la modifier localement.
export function useFetch(fetcher, deps) {
    const [state, setState] = useState({ data: null, error: null, loading: true })
    const [version, setVersion] = useState(0)

    useEffect(() => {
        let cancelled = false
        fetcher()
            .then((data) => !cancelled && setState({ data, error: null, loading: false }))
            .catch((error) => !cancelled && setState({ data: null, error, loading: false }))
        return () => { cancelled = true }
    }, [...deps, version]) // eslint-disable-line react-hooks/exhaustive-deps

    const reload = useCallback(() => setVersion((v) => v + 1), [])
    const setData = useCallback((update) => {
        setState((s) => ({ ...s, data: typeof update === 'function' ? update(s.data) : update }))
    }, [])

    return { ...state, reload, setData }
}
