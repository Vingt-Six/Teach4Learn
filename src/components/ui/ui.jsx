import { useEffect, useState } from 'react'
import './ui.css'

const paths = {
    back: <path d="m15 18-6-6 6-6" />,
    plus: <><path d="M12 5v14" /><path d="M5 12h14" /></>,
    edit: <><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" /></>,
    trash: <><path d="M3 6h18" /><path d="M8 6V4h8v2" /><path d="M19 6l-1 14H6L5 6" /></>,
    check: <path d="M20 6 9 17l-5-5" />,
    x: <><path d="M18 6 6 18" /><path d="m6 6 12 12" /></>,
    clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
    sparkle: <path d="M12 3l1.9 5.6L19.5 10l-5.6 1.9L12 17.5l-1.9-5.6L4.5 10l5.6-1.4Z" />,
    cards: <><rect x="3" y="7" width="14" height="14" rx="2" /><path d="M7 3h12a2 2 0 0 1 2 2v12" /></>,
    file: <><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z" /><path d="M14 2v6h6" /></>,
    shuffle: <><path d="M16 3h5v5" /><path d="M4 20 21 3" /><path d="M21 16v5h-5" /><path d="M15 15l6 6" /><path d="M4 4l5 5" /></>,
    rotate: <><path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 3v5h5" /></>,
    arrowRight: <><path d="M5 12h14" /><path d="m12 5 7 7-7 7" /></>,
    alert: <><circle cx="12" cy="12" r="9" /><path d="M12 8v4" /><path d="M12 16h.01" /></>,
    upload: <><path d="M12 16V4" /><path d="m7 9 5-5 5 5" /><path d="M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" /></>,
    eye: <><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z" /><circle cx="12" cy="12" r="3" /></>,
    eyeOff: <><path d="M10.6 5.1A10 10 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-2.4 3.3" /><path d="M6.6 6.6C3.8 8.4 2 12 2 12s3.6 7 10 7a9.7 9.7 0 0 0 5.4-1.6" /><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" /><path d="m2 2 20 20" /></>,
    user: <><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></>,
    logout: <><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" /><path d="m16 17 5-5-5-5" /><path d="M21 12H9" /></>,
    shield: <path d="M12 3 4 6v6c0 5 3.4 8.4 8 9 4.6-.6 8-4 8-9V6Z" />,
    lock: <><rect x="4" y="11" width="16" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></>,
}

export function Icon({ name, size = 18 }) {
    return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            {paths[name]}
        </svg>
    )
}

export function ErrorBanner({ error }) {
    if (!error) return null
    return (
        <div className='error-banner' role="alert">
            <Icon name="alert" />
            <span>{error.message ?? String(error)}</span>
        </div>
    )
}

export function PageLoading() {
    return <div className='page-loading'><div className='spinner' /></div>
}

// Écran affiché pendant que l'IA lit le cours : les générations prennent souvent
// 30 s à 2 min, on fait défiler des étapes pour montrer que ça avance.
export function AiLoader({ title, steps }) {
    const [step, setStep] = useState(0)

    useEffect(() => {
        const timer = setInterval(() => setStep((s) => Math.min(s + 1, steps.length - 1)), 7000)
        return () => clearInterval(timer)
    }, [steps.length])

    return (
        <div className='ai-loader' role="status" aria-live="polite">
            <div className='ai-loader-card'>
                <div className='ai-loader-orb' />
                <h3>{title}</h3>
                <p>{steps[step]}</p>
            </div>
        </div>
    )
}

export function ConfirmModal({ title, message, confirmLabel = 'Supprimer', onConfirm, onCancel }) {
    return (
        <div className='modal-backdrop' onClick={onCancel}>
            <div className='modal' role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
                <h3>{title}</h3>
                <p className='panel-sub'>{message}</p>
                <div className='modal-actions'>
                    <button className='btn btn-ghost' onClick={onCancel}>Annuler</button>
                    <button className='btn btn-primary' onClick={onConfirm} autoFocus>{confirmLabel}</button>
                </div>
            </div>
        </div>
    )
}
