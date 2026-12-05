// Crée (ou promeut) le compte administrateur : npm run create-admin
// - si le serveur tourne, la demande lui est transmise (il est le seul à écrire la base) ;
// - sinon, la base est modifiée directement.
// Le mot de passe n'est jamais écrit sur le disque : seul son hash scrypt est transmis.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import readline from 'node:readline'
import { readDbFile, writeDbFile } from '../db.js'
import { applyAdminSetup } from '../admin-setup.js'
import { REQUESTS_DIR, PID_FILE } from '../admin-requests.js'
import { hashPassword, validatePassword } from '../auth/password.js'
import { normalizeEmail, validateEmail, cleanName, validateName } from '../users.js'

// Sans terminal (entrée redirigée, ex. tests automatisés) : on lit les lignes une par une
let pipedLines = null
async function nextPipedLine() {
    if (!pipedLines) {
        const rl = readline.createInterface({ input: process.stdin })
        pipedLines = rl[Symbol.asyncIterator]()
    }
    const { value, done } = await pipedLines.next()
    return done ? '' : value
}

function ask(question) {
    if (!process.stdin.isTTY) {
        process.stdout.write(question)
        return nextPipedLine().then((line) => {
            process.stdout.write('\n')
            return line
        })
    }
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout })
    return new Promise((resolve) => rl.question(question, (answer) => {
        rl.close()
        resolve(answer)
    }))
}

// Saisie masquée : les caractères tapés ne s'affichent pas
function askHidden(question) {
    const { stdin, stdout } = process
    if (!stdin.isTTY) return ask(question)
    return new Promise((resolve) => {
        stdout.write(question)
        let value = ''
        stdin.setRawMode(true)
        stdin.resume()
        stdin.setEncoding('utf8')
        const onData = (chunk) => {
            for (const char of chunk) {
                if (char === '\r' || char === '\n') {
                    stdin.setRawMode(false)
                    stdin.pause()
                    stdin.off('data', onData)
                    stdout.write('\n')
                    resolve(value)
                    return
                }
                if (char === '\u0003') {
                    stdout.write('\n')
                    process.exit(130)
                }
                if (char === '\u007f' || char === '\b') value = value.slice(0, -1)
                else value += char
            }
        }
        stdin.on('data', onData)
    })
}

function serverIsRunning() {
    try {
        const pid = Number(fs.readFileSync(PID_FILE, 'utf8'))
        process.kill(pid, 0)
        return true
    } catch {
        return false
    }
}

async function sendToServer(request) {
    fs.mkdirSync(REQUESTS_DIR, { recursive: true, mode: 0o700 })
    const id = crypto.randomUUID()
    const tmp = path.join(REQUESTS_DIR, `${id}.tmp`)
    const file = path.join(REQUESTS_DIR, `${id}.json`)
    const resultFile = path.join(REQUESTS_DIR, `${id}.result`)
    fs.writeFileSync(tmp, JSON.stringify(request), { mode: 0o600 })
    fs.renameSync(tmp, file)

    for (let i = 0; i < 100; i++) {
        await new Promise((resolve) => setTimeout(resolve, 100))
        if (fs.existsSync(resultFile)) {
            const result = JSON.parse(fs.readFileSync(resultFile, 'utf8'))
            fs.rmSync(resultFile, { force: true })
            if (!result.ok) throw new Error(result.error)
            return result
        }
    }
    fs.rmSync(file, { force: true })
    throw new Error("Le serveur n'a pas répondu. Arrête-le puis relance cette commande.")
}

async function main() {
    console.log('Création du compte administrateur Fast4Learn\n')

    const email = normalizeEmail(await ask('Email : '))
    const emailError = validateEmail(email)
    if (emailError) throw new Error(emailError)

    const existing = readDbFile().users.find((u) => u.email === email)
    const request = { email }

    if (existing) {
        // Ce compte a pu être créé par quelqu'un d'autre : on montre ce qu'on sait avant de le reprendre
        console.log(`\nUn compte existe déjà avec cet email :`)
        console.log(`  - créé le ${new Date(existing.createdAt).toLocaleString('fr-FR')}`)
        console.log(`  - mot de passe : ${existing.passwordHash ? 'oui' : 'non'}`)
        console.log(`  - compte Google lié : ${existing.googleId ? 'oui' : 'non'}`)
        console.log('Il sera promu administrateur avec un NOUVEAU mot de passe ; Google sera délié et toutes ses sessions fermées.\n')
        const answer = await ask('Continuer ? (o/N) ')
        if (!/^o(ui)?$/i.test(answer.trim())) return console.log('Annulé.')
    } else {
        request.name = cleanName(await ask('Nom affiché : '))
        const nameError = validateName(request.name)
        if (nameError) throw new Error(nameError)
    }

    const password = await askHidden(`${existing ? 'Nouveau mot de passe' : 'Mot de passe'} (10 caractères minimum) : `)
    const passwordError = validatePassword(password)
    if (passwordError) throw new Error(passwordError)
    if (password !== await askHidden('Confirme le mot de passe : ')) {
        throw new Error('Les deux mots de passe ne correspondent pas.')
    }
    request.passwordHash = await hashPassword(password)

    let result
    if (serverIsRunning()) {
        result = await sendToServer(request)
    } else {
        const data = readDbFile()
        result = applyAdminSetup(data, request)
        writeDbFile(data)
    }

    console.log(`\n✅ ${result.created ? 'Compte administrateur créé' : 'Compte promu administrateur'} : ${email}`)
    if (result.orphans) console.log(`   ${result.orphans} élément(s) existant(s) rattaché(s) à ce compte.`)
}

main().then(() => process.exit(0), (err) => {
    console.error(`\n❌ ${err.message}`)
    process.exit(1)
})
