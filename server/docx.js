import zlib from 'node:zlib'
import mammoth from 'mammoth'

// Un .docx est une archive zip. Pour se protéger des « bombes zip », on ne laisse pas
// mammoth décompresser l'archive d'origine : on décompresse nous-mêmes les seules parties
// XML utiles, avec un plafond strict de taille, puis on lui passe une archive reconstruite
// sans compression.

const MAX_ENTRIES = 5000
const MAX_DECLARED_TOTAL = 100 * 1024 * 1024
const MAX_ENTRY_OUTPUT = 50 * 1024 * 1024
const MAX_REAL_TOTAL = 100 * 1024 * 1024

function readCentralDirectory(buf) {
    // Fin du répertoire central : signature 0x06054b50, dans les 64 derniers Ko
    let eocd = -1
    for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 0xffff); i--) {
        if (buf.readUInt32LE(i) === 0x06054b50) {
            eocd = i
            break
        }
    }
    if (eocd < 0) throw new Error('zip invalide')
    const count = buf.readUInt16LE(eocd + 10)
    const cdOffset = buf.readUInt32LE(eocd + 16)
    // Valeurs saturées = archive zip64 : jamais nécessaire pour un document Word
    if (count === 0xffff || cdOffset === 0xffffffff || count > MAX_ENTRIES) throw new Error('zip refusé')

    const entries = []
    let offset = cdOffset
    for (let n = 0; n < count; n++) {
        if (offset + 46 > buf.length || buf.readUInt32LE(offset) !== 0x02014b50) throw new Error('zip invalide')
        const nameLength = buf.readUInt16LE(offset + 28)
        const entry = {
            flags: buf.readUInt16LE(offset + 8),
            method: buf.readUInt16LE(offset + 10),
            compressedSize: buf.readUInt32LE(offset + 20),
            size: buf.readUInt32LE(offset + 24),
            localOffset: buf.readUInt32LE(offset + 42),
            name: buf.toString('utf8', offset + 46, offset + 46 + nameLength),
        }
        if (entry.size === 0xffffffff || entry.compressedSize === 0xffffffff) throw new Error('zip refusé')
        entries.push(entry)
        offset += 46 + nameLength + buf.readUInt16LE(offset + 30) + buf.readUInt16LE(offset + 32)
    }
    return entries
}

// Premier filtre, rapide, à l'import : tailles décompressées *déclarées* raisonnables
export function docxIsReasonable(buf) {
    try {
        const entries = readCentralDirectory(buf)
        return entries.reduce((sum, e) => sum + e.size, 0) <= MAX_DECLARED_TOTAL
    } catch {
        return false
    }
}

function inflateEntry(buf, entry) {
    if (entry.flags & 0x1) throw new Error('archive chiffrée')
    const local = entry.localOffset
    if (local + 30 > buf.length || buf.readUInt32LE(local) !== 0x04034b50) throw new Error('zip invalide')
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28)
    const data = buf.subarray(start, start + entry.compressedSize)
    if (data.length !== entry.compressedSize) throw new Error('zip tronqué')

    if (entry.method === 0) {
        if (data.length > MAX_ENTRY_OUTPUT) throw new Error('partie trop grande')
        return data
    }
    // Plafond réel (et non déclaré) de la taille décompressée
    if (entry.method === 8) return zlib.inflateRawSync(data, { maxOutputLength: MAX_ENTRY_OUTPUT })
    throw new Error('méthode de compression non gérée')
}

// Reconstruit une archive zip sans compression (méthode 0) à partir des parties extraites
function buildStoredZip(files) {
    const locals = []
    const centrals = []
    let offset = 0
    for (const { name, data } of files) {
        const nameBuf = Buffer.from(name, 'utf8')
        const crc = zlib.crc32(data)

        const local = Buffer.alloc(30)
        local.writeUInt32LE(0x04034b50, 0)
        local.writeUInt16LE(20, 4)
        local.writeUInt16LE(0x0800, 6) // noms en UTF-8
        local.writeUInt16LE(0, 8)
        local.writeUInt16LE(0x21, 12) // 1er janvier 1980
        local.writeUInt32LE(crc, 14)
        local.writeUInt32LE(data.length, 18)
        local.writeUInt32LE(data.length, 22)
        local.writeUInt16LE(nameBuf.length, 26)
        locals.push(local, nameBuf, data)

        const central = Buffer.alloc(46)
        central.writeUInt32LE(0x02014b50, 0)
        central.writeUInt16LE(20, 4)
        central.writeUInt16LE(20, 6)
        central.writeUInt16LE(0x0800, 8)
        central.writeUInt16LE(0, 10)
        central.writeUInt16LE(0x21, 14)
        central.writeUInt32LE(crc, 16)
        central.writeUInt32LE(data.length, 20)
        central.writeUInt32LE(data.length, 24)
        central.writeUInt16LE(nameBuf.length, 28)
        central.writeUInt32LE(offset, 42)
        centrals.push(central, nameBuf)

        offset += 30 + nameBuf.length + data.length
    }
    const cdSize = centrals.reduce((sum, b) => sum + b.length, 0)
    const end = Buffer.alloc(22)
    end.writeUInt32LE(0x06054b50, 0)
    end.writeUInt16LE(files.length, 8)
    end.writeUInt16LE(files.length, 10)
    end.writeUInt32LE(cdSize, 12)
    end.writeUInt32LE(offset, 16)
    return Buffer.concat([...locals, ...centrals, end])
}

export async function extractDocxText(buf) {
    try {
        const files = []
        let total = 0
        for (const entry of readCentralDirectory(buf)) {
            // Seules les parties XML servent au texte (les images sont ignorées)
            if (!/\.(xml|rels)$/i.test(entry.name)) continue
            const data = inflateEntry(buf, entry)
            total += data.length
            if (total > MAX_REAL_TOTAL) throw new Error('document trop volumineux')
            files.push({ name: entry.name, data })
        }
        const { value } = await mammoth.extractRawText({ buffer: buildStoredZip(files) })
        return value
    } catch (err) {
        console.warn('Lecture .docx refusée :', err.message)
        throw new Error('Impossible de lire ce fichier Word.', { cause: err })
    }
}
