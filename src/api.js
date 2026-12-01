async function request(path, { method = 'GET', body } = {}) {
    const isForm = body instanceof FormData
    const res = await fetch(`/api${path}`, {
        method,
        headers: body && !isForm ? { 'Content-Type': 'application/json' } : undefined,
        body: body && !isForm ? JSON.stringify(body) : body,
    })
    if (res.status === 204) return null
    const data = await res.json().catch(() => ({}))
    if (!res.ok) {
        throw new Error(data.error || (res.status === 500 || res.status === 504
            ? 'Le serveur ne répond pas. Lance-le avec "npm run dev".'
            : `Erreur ${res.status}`))
    }
    return data
}

export const api = {
    courses: () => request('/courses'),
    course: (id) => request(`/courses/${id}`),
    createCourse: (files, title) => {
        const form = new FormData()
        for (const f of files) form.append('files', f)
        if (title) form.append('title', title)
        return request('/courses', { method: 'POST', body: form })
    },
    renameCourse: (id, title) => request(`/courses/${id}`, { method: 'PATCH', body: { title } }),
    deleteCourse: (id) => request(`/courses/${id}`, { method: 'DELETE' }),

    generateExam: (courseId, options) => request(`/courses/${courseId}/exams`, { method: 'POST', body: options }),
    exam: (id) => request(`/exams/${id}`),
    deleteExam: (id) => request(`/exams/${id}`, { method: 'DELETE' }),

    submitAttempt: (examId, answers, durationSeconds) =>
        request(`/exams/${examId}/attempts`, { method: 'POST', body: { answers, durationSeconds } }),
    attempts: () => request('/attempts'),
    attempt: (id) => request(`/attempts/${id}`),

    flashcards: (courseId) => request(`/courses/${courseId}/flashcards`),
    generateFlashcards: (courseId, count) =>
        request(`/courses/${courseId}/flashcards/generate`, { method: 'POST', body: { count } }),
    addFlashcard: (courseId, card) => request(`/courses/${courseId}/flashcards`, { method: 'POST', body: card }),
    updateFlashcard: (id, changes) => request(`/flashcards/${id}`, { method: 'PATCH', body: changes }),
    deleteFlashcard: (id) => request(`/flashcards/${id}`, { method: 'DELETE' }),
}

export const ACCEPTED_FILES = '.pdf,.docx,.txt,.md,.png,.jpg,.jpeg,.webp,.gif'

export function formatDate(iso) {
    return new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })
}
