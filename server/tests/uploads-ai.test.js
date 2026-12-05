// Imports simultanés, .docx « menteur », quota IA des comptes récents
import { describe, it, before, after } from 'node:test'
import assert from 'node:assert/strict'
import zlib from 'node:zlib'
import { TestServer, openUpload } from './helpers.js'

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

// Archive zip (méthode deflate) à partir de { name, data, declaredSize? }.
// declaredSize permet de mentir sur la taille décompressée dans les en-têtes.
function buildZip(entries) {
    const locals = []
    const centrals = []
    let offset = 0
    for (const { name, data, declaredSize } of entries) {
        const nameBuf = Buffer.from(name)
        const compressed = zlib.deflateRawSync(data)
        const size = declaredSize ?? data.length
        const crc = zlib.crc32(data)
        const local = Buffer.alloc(30)
        local.writeUInt32LE(0x04034b50, 0)
        local.writeUInt16LE(20, 4)
        local.writeUInt16LE(8, 8)
        local.writeUInt32LE(crc, 14)
        local.writeUInt32LE(compressed.length, 18)
        local.writeUInt32LE(size, 22)
        local.writeUInt16LE(nameBuf.length, 26)
        const central = Buffer.alloc(46)
        central.writeUInt32LE(0x02014b50, 0)
        central.writeUInt16LE(20, 4)
        central.writeUInt16LE(20, 6)
        central.writeUInt16LE(8, 10)
        central.writeUInt32LE(crc, 16)
        central.writeUInt32LE(compressed.length, 20)
        central.writeUInt32LE(size, 24)
        central.writeUInt16LE(nameBuf.length, 28)
        central.writeUInt32LE(offset, 42)
        locals.push(local, nameBuf, compressed)
        centrals.push(central, nameBuf)
        offset += 30 + nameBuf.length + compressed.length
    }
    const cd = Buffer.concat(centrals)
    const end = Buffer.alloc(22)
    end.writeUInt32LE(0x06054b50, 0)
    end.writeUInt16LE(entries.length, 8)
    end.writeUInt16LE(entries.length, 10)
    end.writeUInt32LE(cd.length, 12)
    end.writeUInt32LE(offset, 16)
    return Buffer.concat([...locals, cd, end])
}

const CONTENT_TYPES = '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
    + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
    + '<Default Extension="xml" ContentType="application/xml"/>'
    + '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'
const RELS = '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
    + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'
const documentXml = (text) => '<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
    + `<w:body><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:body></w:document>`

function docx(documentData, declaredSize) {
    return buildZip([
        { name: '[Content_Types].xml', data: Buffer.from(CONTENT_TYPES) },
        { name: '_rels/.rels', data: Buffer.from(RELS) },
        { name: 'word/document.xml', data: documentData, declaredSize },
    ])
}

describe('Imports simultanés', () => {
    const server = new TestServer({ UPLOAD_MAX_INFLIGHT_MB: '2' })
    before(() => server.start())
    after(() => server.cleanup())

    it('3e import simultané d\'un même utilisateur → 429 ; à nouveau possible ensuite', async () => {
        const c = server.client()
        await c.register()
        const first = openUpload(server, c, { length: 100 * 1024 })
        const second = openUpload(server, c, { length: 100 * 1024 })
        await delay(300)
        try {
            assert.equal(first.status, null, 'import 1 toujours en cours')
            assert.equal(second.status, null, 'import 2 toujours en cours')
            const third = await c.upload([{ name: 'trois.txt', content: 'troisième' }])
            assert.equal(third.status, 429)
            // Un autre utilisateur n'est pas concerné
            const d = server.client()
            await d.register()
            assert.equal((await d.upload([{ name: 'autre.txt', content: 'autre' }])).status, 201)
        } finally {
            first.abort()
            second.abort()
        }
        await delay(300)
        assert.equal((await c.upload([{ name: 'apres.txt', content: 'après' }])).status, 201)
    })

    it('plafond global d\'octets en cours de réception (UPLOAD_MAX_INFLIGHT_MB) → 503', async () => {
        const a = server.client()
        await a.register()
        const big = openUpload(server, a, { length: Math.round(1.8 * 1024 * 1024) })
        await delay(300)
        const b = server.client()
        await b.register()
        try {
            const res = await b.upload([{ name: 'b.txt', content: Buffer.alloc(400 * 1024, 0x61) }])
            assert.equal(res.status, 503)
        } finally {
            big.abort()
        }
        await delay(300)
        assert.equal((await b.upload([{ name: 'b.txt', content: Buffer.alloc(400 * 1024, 0x61) }])).status, 201)
    })
})

describe('.docx dont les tailles déclarées mentent', () => {
    const server = new TestServer()
    let c
    before(async () => {
        await server.start()
        c = server.client()
        await c.register()
    })
    after(() => server.cleanup())

    it('docx honnête : import accepté, extraction réussie (la génération échoue ensuite faute de clé API)', async () => {
        const up = await c.upload([{ name: 'honnete.docx', content: docx(Buffer.from(documentXml('Bonjour le cours'))) }])
        assert.equal(up.status, 201, JSON.stringify(up.data))
        const res = await c.post(`/api/courses/${up.data.id}/exams`, { type: 'qcm' })
        assert.ok(res.status >= 400)
        assert.match(res.data.error, /Anthropic/i, `l'extraction aurait dû réussir : ${res.data.error}`)
    })

    it('docx menteur (déclare 1 Ko, > 50 Mo réels) : import accepté puis « Impossible de lire ce fichier Word. »', async () => {
        const huge = Buffer.alloc(60 * 1024 * 1024, 0x20) // ~60 Mo d'espaces, très compressible
        const content = docx(huge, 1024)
        assert.ok(content.length < 1024 * 1024, 'archive compacte')
        const up = await c.upload([{ name: 'menteur.docx', content }])
        assert.equal(up.status, 201, JSON.stringify(up.data))

        const res = await c.post(`/api/courses/${up.data.id}/exams`, { type: 'qcm' })
        assert.ok(res.status >= 400 && res.status !== 429, `statut ${res.status}`)
        assert.equal(res.data.error, 'Impossible de lire ce fichier Word.')
        // Le serveur répond toujours
        assert.equal((await c.get('/api/auth/me')).status, 200)
    })
})

describe('Quota IA réduit pour les comptes récents', () => {
    const server = new TestServer({ AI_NEW_ACCOUNT_RATE_LIMIT_PER_HOUR: '1', AI_RATE_LIMIT_PER_HOUR: '1000' })
    before(() => server.start())
    after(() => server.cleanup())

    it('compte de moins de 24 h : 2e génération → 429 ; compte ancien : non', async () => {
        const fresh = server.client()
        await fresh.register({ email: 'nouveau@exemple.fr' })
        const course = (await fresh.upload([{ name: 'c.txt', content: 'cours' }])).data.id
        // Sans clé Anthropic : échec 500 mais le quota est consommé
        assert.notEqual((await fresh.post(`/api/courses/${course}/exams`, { type: 'qcm' })).status, 429)
        const second = await fresh.post(`/api/courses/${course}/flashcards/generate`, {})
        assert.equal(second.status, 429)

        const old = server.client()
        await old.register({ email: 'ancien@exemple.fr' })
        await server.editDb((db) => {
            db.users.find((u) => u.email === 'ancien@exemple.fr').createdAt = new Date(Date.now() - 2 * 24 * 3600e3).toISOString()
        })
        const courseOld = (await old.upload([{ name: 'c.txt', content: 'cours' }])).data.id
        for (let i = 0; i < 3; i++) {
            assert.notEqual((await old.post(`/api/courses/${courseOld}/exams`, { type: 'qcm' })).status, 429)
        }
    })
})
