import crypto from 'node:crypto'
import { promisify } from 'node:util'
import { LIMITS } from '../config.js'
import { HttpError } from '../http.js'

const scryptRaw = promisify(crypto.scrypt)

// Chaque calcul utilise ~128 Mo : on en limite le nombre simultané, et la file
// d'attente est bornée, pour qu'une rafale de connexions n'épuise pas la mémoire.
const MAX_CONCURRENT = LIMITS.scryptConcurrency
const MAX_WAITING = 50
let running = 0
const waiting = []

async function scrypt(...args) {
    // Le créneau libéré est transmis directement au suivant dans la file
    if (running >= MAX_CONCURRENT) {
        if (waiting.length >= MAX_WAITING) throw new HttpError(503, 'Serveur occupé, réessaie.')
        await new Promise((resolve) => waiting.push(resolve))
    } else running++
    try {
        return await scryptRaw(...args)
    } finally {
        const next = waiting.shift()
        if (next) next()
        else running--
    }
}

// Paramètres scrypt recommandés par l'OWASP (N=2^17, r=8, p=1) : ~128 Mo de mémoire par calcul
const PARAMS = { N: 2 ** 17, r: 8, p: 1 }
const KEY_LENGTH = 64
const maxmem = (N, r) => 128 * N * r + 32 * 1024 * 1024

export const PASSWORD_MIN = 10
export const PASSWORD_MAX = 128
// Au-delà, la requête est rejetée avant tout calcul (connexion comprise)
export const PASSWORD_HARD_MAX = 1024

export function validatePassword(password) {
    if (typeof password !== 'string') return 'Mot de passe invalide.'
    const length = [...password].length
    if (length < PASSWORD_MIN) return `Le mot de passe doit faire au moins ${PASSWORD_MIN} caractères.`
    if (length > PASSWORD_MAX) return `Le mot de passe doit faire au plus ${PASSWORD_MAX} caractères.`
    return null
}

export async function hashPassword(password) {
    const salt = crypto.randomBytes(16)
    const { N, r, p } = PARAMS
    const hash = await scrypt(password.normalize('NFKC'), salt, KEY_LENGTH, { N, r, p, maxmem: maxmem(N, r) })
    return ['scrypt', N, r, p, salt.toString('base64'), hash.toString('base64')].join('$')
}

export async function verifyPassword(password, stored) {
    if (typeof password !== 'string' || typeof stored !== 'string') return false
    const [algo, N, r, p, saltB64, hashB64] = stored.split('$')
    if (algo !== 'scrypt' || !saltB64 || !hashB64) return false
    const expected = Buffer.from(hashB64, 'base64')
    const params = { N: Number(N), r: Number(r), p: Number(p) }
    const actual = await scrypt(password.normalize('NFKC'), Buffer.from(saltB64, 'base64'), expected.length, {
        ...params,
        maxmem: maxmem(params.N, params.r),
    })
    return crypto.timingSafeEqual(actual, expected)
}

// Hash calculé une fois, utilisé quand l'email n'existe pas : la réponse prend
// le même temps que pour un vrai compte (pas d'énumération des comptes par chronométrage).
// Pré-calculé au démarrage (initDummyHash) pour que la première requête ne soit pas plus lente.
let dummyHash
export async function initDummyHash() {
    dummyHash ??= await hashPassword(crypto.randomBytes(16).toString('hex'))
}

export async function verifyDummy(password) {
    await initDummyHash()
    await verifyPassword(typeof password === 'string' ? password : '', dummyHash)
    return false
}
