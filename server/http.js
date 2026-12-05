export class HttpError extends Error {
    // `code` : identifiant stable lu par le client (ex. "reauth_required")
    constructor(status, message, code = null) {
        super(message)
        this.status = status
        this.code = code
    }
}

// Les routes async renvoient leurs erreurs au gestionnaire global
export const route = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next)

export function parseCookies(header = '') {
    const cookies = {}
    for (const part of header.split(';')) {
        const index = part.indexOf('=')
        if (index < 0) continue
        const name = part.slice(0, index).trim()
        const value = part.slice(index + 1).trim()
        if (!name || name in cookies) continue
        try {
            cookies[name] = decodeURIComponent(value)
        } catch {
            cookies[name] = value
        }
    }
    return cookies
}
