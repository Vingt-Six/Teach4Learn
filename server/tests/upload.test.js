import { describe, it, before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { TestServer, MINI_PDF, findFiles, rawRequest } from './helpers.js'

// Zip minimal (entrées « stockées », vides) dont le répertoire central annonce les
// tailles décompressées données : suffisant pour tester la détection de bombe zip.
function zipWithDeclaredSizes(sizes) {
    const locals = []
    const centrals = []
    let offset = 0
    sizes.forEach((size, i) => {
        const name = Buffer.from(`f${i}.xml`)
        const local = Buffer.alloc(30)
        local.writeUInt32LE(0x04034b50, 0)
        local.writeUInt16LE(20, 4)
        local.writeUInt32LE(0, 18) // taille compressée
        local.writeUInt32LE(size, 22) // taille décompressée annoncée
        local.writeUInt16LE(name.length, 26)
        const central = Buffer.alloc(46)
        central.writeUInt32LE(0x02014b50, 0)
        central.writeUInt16LE(20, 4)
        central.writeUInt16LE(20, 6)
        central.writeUInt32LE(0, 20)
        central.writeUInt32LE(size, 24)
        central.writeUInt16LE(name.length, 28)
        central.writeUInt32LE(offset, 42)
        locals.push(local, name)
        centrals.push(central, name)
        offset += local.length + name.length
    })
    const cd = Buffer.concat(centrals)
    const eocd = Buffer.alloc(22)
    eocd.writeUInt32LE(0x06054b50, 0)
    eocd.writeUInt16LE(Math.min(sizes.length, 0xfffe), 8)
    eocd.writeUInt16LE(Math.min(sizes.length, 0xfffe), 10)
    eocd.writeUInt32LE(cd.length, 12)
    eocd.writeUInt32LE(offset, 16)
    return Buffer.concat([...locals, cd, eocd])
}

describe('Import de fichiers', () => {
    const server = new TestServer()
    let c
    before(async () => {
        await server.start()
        c = server.client()
        await c.register()
    })
    after(() => server.cleanup())

    it('vrai petit PDF accepté, stocké sous un nom généré', async () => {
        const res = await c.upload([{ name: 'Mon cours.pdf', content: MINI_PDF }])
        assert.equal(res.status, 201, JSON.stringify(res.data))
        assert.equal(res.data.files[0].name, 'Mon cours.pdf')
        const stored = path.join(server.uploadsDir, res.data.id, '0.pdf')
        assert.ok(fs.existsSync(stored))
        assert.deepEqual(fs.readFileSync(stored), MINI_PDF)
    })

    it('TXT UTF-8 (avec accents) accepté', async () => {
        const res = await c.upload([{ name: 'résumé.txt', content: Buffer.from('Leçon : les équations\n', 'utf8') }])
        assert.equal(res.status, 201, JSON.stringify(res.data))
        assert.equal(res.data.files[0].name, 'résumé.txt')
    })

    const rejected = [
        ['.pdf dont le contenu n\'est pas un PDF', 'faux.pdf', Buffer.from('ceci n\'est pas un pdf')],
        ['.png dont le contenu est du texte', 'image.png', Buffer.from('texte')],
        ['.docx qui n\'est pas un zip', 'doc.docx', Buffer.from('%PDF-1.4 pas un docx')],
        ['.txt contenant un octet nul', 'binaire.txt', Buffer.from([0x41, 0x00, 0x42])],
        ['.txt en UTF-8 invalide', 'latin.txt', Buffer.from([0x63, 0x61, 0x66, 0xe9])],
        ['extension interdite .exe', 'virus.exe', Buffer.from('MZ')],
        ['extension interdite .html', 'page.html', Buffer.from('<script>alert(1)</script>')],
        ['extension interdite .js', 'script.js', Buffer.from('alert(1)')],
        ['double extension .pdf.exe', 'cours.pdf.exe', Buffer.from('%PDF-1.4')],
        ['sans extension', 'fichier', Buffer.from('texte')],
    ]
    for (const [label, name, content] of rejected) {
        it(`${label} → 400, rien n'est créé`, async () => {
            const before = fs.readdirSync(server.uploadsDir).length
            const coursesBefore = server.readDb().courses.length
            const res = await c.upload([{ name, content }])
            assert.equal(res.status, 400, `${name} : ${res.status}`)
            assert.equal(typeof res.data.error, 'string')
            assert.equal(fs.readdirSync(server.uploadsDir).length, before)
            assert.equal(server.readDb().courses.length, coursesBefore)
        })
    }

    it('un fichier invalide parmi des valides → tout est refusé', async () => {
        const before = fs.readdirSync(server.uploadsDir).length
        const res = await c.upload([
            { name: 'ok.txt', content: 'bonjour' },
            { name: 'ko.pdf', content: 'pas un pdf' },
        ])
        assert.equal(res.status, 400)
        assert.equal(fs.readdirSync(server.uploadsDir).length, before)
    })

    it('aucun fichier → 400', async () => {
        const form = new FormData()
        form.append('title', 'vide')
        const res = await c.request('POST', '/api/courses', { body: form })
        assert.equal(res.status, 400)
    })

    it('nom de fichier avec ../ : rien n\'est écrit hors du dossier d\'uploads', async () => {
        const marker = `evasion-${Date.now()}`
        const names = [
            `../../${marker}.txt`,
            `../${marker}.txt`,
            `..\\..\\${marker}.txt`,
            `/tmp/${marker}.txt`,
            `....//....//${marker}.txt`,
        ]
        for (const name of names) {
            const res = await c.upload([{ name, content: 'contenu' }])
            assert.ok([201, 400].includes(res.status), `${name} : ${res.status}`)
            if (res.status === 201) {
                const dir = path.join(server.uploadsDir, res.data.id)
                assert.deepEqual(fs.readdirSync(dir), ['0.txt'], 'nom de stockage généré')
            }
        }
        // Le marqueur ne doit apparaître nulle part sur le disque comme nom de fichier
        const leaked = [
            ...findFiles(server.dataDir, (n) => n.includes(marker)),
            ...fs.readdirSync(path.dirname(server.dataDir)).filter((n) => n.includes(marker)),
            ...fs.readdirSync(os.tmpdir()).filter((n) => n.includes(marker)),
            ...(fs.existsSync('/tmp') ? fs.readdirSync('/tmp').filter((n) => n.includes(marker)) : []),
        ]
        assert.deepEqual(leaked, [])
        // Tous les fichiers stockés sont bien dans uploads/<uuid>/<n>.<ext>
        for (const file of findFiles(server.uploadsDir, () => true)) {
            const rel = path.relative(server.uploadsDir, file)
            assert.match(rel, /^[0-9a-f-]{36}[/\\]\d+\.[a-z]+$/, rel)
        }
    })

    it('envoi trop gros (> 31 Mo) → 413', async () => {
        const big = Buffer.alloc(32 * 1024 * 1024, 0x61)
        const res = await c.upload([{ name: 'gros.txt', content: big }])
        assert.equal(res.status, 413)
    })

    it('Content-Length annoncé > 31 Mo → 413 avant lecture du corps', async () => {
        const res = await rawRequest(server, {
            path: '/api/courses',
            headers: {
                cookie: c.cookieHeader,
                origin: server.appUrl,
                'content-type': 'multipart/form-data; boundary=xyz',
                'content-length': String(40 * 1024 * 1024),
            },
            chunked: true,
            body: '--xyz\r\n',
        })
        assert.equal(res.status, 413)
    })

    it('envoi sans Content-Length (chunked) → 411', async () => {
        const res = await rawRequest(server, {
            path: '/api/courses',
            headers: {
                cookie: c.cookieHeader,
                origin: server.appUrl,
                'content-type': 'multipart/form-data; boundary=xyz',
                'transfer-encoding': 'chunked',
            },
            chunked: true,
            body: '--xyz\r\n',
        })
        assert.equal(res.status, 411)
    })

    it('docx « bombe zip » (répertoire central annonçant > 100 Mo) → 400', async () => {
        const res = await c.upload([{ name: 'bombe.docx', content: zipWithDeclaredSizes([60 * 1024 * 1024, 60 * 1024 * 1024]) }])
        assert.equal(res.status, 400, JSON.stringify(res.data))
        // Contrôle : le même zip avec des tailles raisonnables est accepté
        const ok = await c.upload([{ name: 'petit.docx', content: zipWithDeclaredSizes([1000, 2000]) }])
        assert.equal(ok.status, 201, JSON.stringify(ok.data))
    })

    it('docx avec plus de 5000 entrées → 400', async () => {
        const sizes = Array.from({ length: 5001 }, () => 1)
        const res = await c.upload([{ name: 'entrees.docx', content: zipWithDeclaredSizes(sizes) }])
        assert.equal(res.status, 400)
    })
})
