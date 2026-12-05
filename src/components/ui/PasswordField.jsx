import { useState } from 'react'
import { Icon } from './ui'

// Champ mot de passe avec bouton afficher / masquer
function PasswordField({ id, label, value, onChange, autoComplete, minLength, hint, required = true, autoFocus }) {
    const [visible, setVisible] = useState(false)
    const hintId = hint ? `${id}-hint` : undefined

    return (
        <div className='field'>
            <label className='field-label' htmlFor={id}>{label}</label>
            <div className='password-input'>
                <input
                    id={id}
                    className='input'
                    type={visible ? 'text' : 'password'}
                    value={value}
                    onChange={(e) => onChange(e.target.value)}
                    autoComplete={autoComplete}
                    minLength={minLength}
                    maxLength={128}
                    required={required}
                    autoFocus={autoFocus}
                    aria-describedby={hintId}
                    spellCheck={false}
                />
                <button
                    type="button"
                    className='password-toggle'
                    onClick={() => setVisible(!visible)}
                    aria-label={visible ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
                    aria-pressed={visible}
                >
                    <Icon name={visible ? 'eyeOff' : 'eye'} size={18} />
                </button>
            </div>
            {hint && <span id={hintId} className='field-hint'>{hint}</span>}
        </div>
    )
}

export default PasswordField
