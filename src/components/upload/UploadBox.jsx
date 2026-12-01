import { useRef, useState } from 'react'
import './UploadBox.css'
import { api, ACCEPTED_FILES } from '../../api'
import { navigate } from '../../router'
import { Icon, ErrorBanner } from '../ui/ui'

const MAX_TOTAL = 30 * 1024 * 1024
const EXTENSIONS = ACCEPTED_FILES.split(',')

function formatSize(bytes) {
    return bytes > 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} Mo` : `${Math.ceil(bytes / 1024)} Ko`
}

// Zone de dépôt : on peut glisser un ou plusieurs fichiers (tout le cours),
// puis on crée le cours et on part sur sa page pour choisir quoi générer.
function UploadBox({ preset }) {
    const inputRef = useRef(null)
    const [files, setFiles] = useState([])
    const [title, setTitle] = useState('')
    const [dragging, setDragging] = useState(false)
    const [uploading, setUploading] = useState(false)
    const [error, setError] = useState(null)

    function addFiles(list) {
        setError(null)
        const incoming = [...list]
        const rejected = incoming.filter((f) => !EXTENSIONS.some((ext) => f.name.toLowerCase().endsWith(ext)))
        if (rejected.length) {
            setError(new Error(`Format non supporté : ${rejected.map((f) => f.name).join(', ')}`))
        }
        setFiles((current) => {
            const next = [...current]
            for (const f of incoming) {
                if (!rejected.includes(f) && !next.some((n) => n.name === f.name && n.size === f.size)) next.push(f)
            }
            return next.slice(0, 10)
        })
    }

    function handleDrop(e) {
        e.preventDefault()
        setDragging(false)
        addFiles(e.dataTransfer.files)
    }

    async function handleImport() {
        const total = files.reduce((sum, f) => sum + f.size, 0)
        if (total > MAX_TOTAL) {
            setError(new Error('Les fichiers dépassent 30 Mo au total.'))
            return
        }
        setUploading(true)
        setError(null)
        try {
            const course = await api.createCourse(files, title)
            navigate(`/cours/${course.id}${preset ? `?type=${preset}` : ''}`)
        } catch (err) {
            setError(err)
            setUploading(false)
        }
    }

    return (
        <div className='upload'>
            <div
                className={`upload-box ${dragging ? 'dragging' : ''}`}
                onClick={() => inputRef.current.click()}
                onDragOver={(e) => { e.preventDefault(); setDragging(true) }}
                onDragLeave={() => setDragging(false)}
                onDrop={handleDrop}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && inputRef.current.click()}
            >
                <div className='upload-box-icon'>
                    <Icon name="upload" size={26} />
                </div>
                <p className='upload-box-title'>Glisse ton cours ici ou clique pour l'importer</p>
                <p className='upload-box-sub'>PDF, Word, texte ou photos · plusieurs fichiers possibles · 30 Mo max</p>
                <span className='upload-box-btn'>Choisir des fichiers</span>
                <input
                    ref={inputRef}
                    type="file"
                    multiple
                    accept={ACCEPTED_FILES}
                    hidden
                    onChange={(e) => { addFiles(e.target.files); e.target.value = '' }}
                />
            </div>

            {files.length > 0 && (
                <div className='upload-selected'>
                    <ul className='upload-files'>
                        {files.map((f) => (
                            <li key={f.name + f.size}>
                                <Icon name="file" size={16} />
                                <span className='upload-file-name'>{f.name}</span>
                                <span className='muted'>{formatSize(f.size)}</span>
                                <button
                                    className='icon-btn'
                                    aria-label={`Retirer ${f.name}`}
                                    onClick={() => setFiles(files.filter((x) => x !== f))}
                                >
                                    <Icon name="x" size={16} />
                                </button>
                            </li>
                        ))}
                    </ul>
                    <div className='upload-actions'>
                        <input
                            className='input'
                            placeholder="Nom du cours (facultatif)"
                            value={title}
                            onChange={(e) => setTitle(e.target.value)}
                        />
                        <button className='btn btn-primary' onClick={handleImport} disabled={uploading}>
                            {uploading ? 'Import…' : 'Importer le cours'}
                            {!uploading && <Icon name="arrowRight" size={16} />}
                        </button>
                    </div>
                </div>
            )}

            <ErrorBanner error={error} />
        </div>
    )
}

export default UploadBox
