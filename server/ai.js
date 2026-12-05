import fs from 'node:fs'
import path from 'node:path'
import Anthropic from '@anthropic-ai/sdk'
import { extractDocxText } from './docx.js'
import { UPLOADS_DIR } from './db.js'

const client = new Anthropic()
// Modèle Claude utilisé : modifiable via CLAUDE_MODEL dans le fichier .env
const MODEL = process.env.CLAUDE_MODEL || 'claude-sonnet-5-5'

const IMAGE_TYPES = {
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.gif': 'image/gif',
}

export const SUPPORTED_EXTENSIONS = ['.pdf', '.docx', '.txt', '.md', ...Object.keys(IMAGE_TYPES)]

// Transforme les fichiers du cours en blocs de contenu lisibles par Claude.
// Les PDF et images sont envoyés tels quels (Claude lit le texte ET les schémas),
// les .docx sont convertis en texte.
async function courseBlocks(course) {
    const blocks = []
    for (const file of course.files) {
        const filePath = path.join(UPLOADS_DIR, course.id, file.storedName)
        const ext = path.extname(file.name).toLowerCase()

        if (ext === '.pdf') {
            blocks.push({
                type: 'document',
                title: file.name,
                source: { type: 'base64', media_type: 'application/pdf', data: fs.readFileSync(filePath).toString('base64') },
            })
        } else if (IMAGE_TYPES[ext]) {
            blocks.push({ type: 'text', text: `Image du cours : ${file.name}` })
            blocks.push({
                type: 'image',
                source: { type: 'base64', media_type: IMAGE_TYPES[ext], data: fs.readFileSync(filePath).toString('base64') },
            })
        } else {
            const text = ext === '.docx'
                ? await extractDocxText(fs.readFileSync(filePath))
                : fs.readFileSync(filePath, 'utf8')
            if (!text.trim()) continue
            blocks.push({
                type: 'document',
                title: file.name,
                source: { type: 'text', media_type: 'text/plain', data: text },
            })
        }
    }
    if (blocks.length === 0) {
        throw new Error("Impossible de lire le contenu de ce cours.")
    }
    // Le cours est identique d'une génération à l'autre : on le met en cache
    // pour que les générations suivantes coûtent moins cher et aillent plus vite.
    blocks[blocks.length - 1].cache_control = { type: 'ephemeral' }
    return blocks
}

const SYSTEM = `Tu es un professeur expérimenté qui prépare des entraînements à partir du cours d'un étudiant.
Tout ce que tu produis doit pouvoir être vérifié dans le cours fourni : n'invente pas de notions qui n'y sont pas.
Couvre l'ensemble du cours plutôt que de te concentrer sur le début. Écris dans la langue du cours (français par défaut).`

// Appel Claude avec sortie JSON garantie par un schéma.
async function generateJson({ content, schema, effort = 'medium' }) {
    if (!process.env.ANTHROPIC_API_KEY) {
        throw new Error("Clé API Anthropic manquante : ajoute ANTHROPIC_API_KEY dans le fichier .env puis relance le serveur.")
    }
    const stream = client.beta.messages.stream({
        model: MODEL,
        max_tokens: 64000,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        system: SYSTEM,
        output_config: {
            effort,
            format: { type: 'json_schema', schema },
        },
        messages: [{ role: 'user', content }],
    })
    const message = await stream.finalMessage()

    if (message.stop_reason === 'refusal') {
        throw new Error("L'IA a refusé de traiter ce contenu.")
    }
    if (message.stop_reason === 'max_tokens') {
        throw new Error('La réponse de l\'IA était trop longue. Essaie avec moins de questions.')
    }
    const text = message.content.filter((b) => b.type === 'text').at(-1)?.text
    if (!text) throw new Error("L'IA n'a pas renvoyé de résultat.")
    return JSON.parse(text)
}

// ---------- Examens ----------

export const EXAM_TYPES = {
    qcm: {
        label: 'QCM',
        instructions: 'Uniquement des questions de type "qcm" : 4 propositions, une seule bonne réponse, des distracteurs plausibles.',
    },
    vrai_faux: {
        label: 'Vrai ou Faux',
        instructions: 'Uniquement des questions de type "vrai_faux" : une affirmation, vraie ou fausse. Équilibre à peu près les vraies et les fausses, et évite les pièges sur un seul mot.',
    },
    ouvertes: {
        label: 'Questions ouvertes',
        instructions: 'Uniquement des questions de type "ouverte" : l\'étudiant rédige une réponse de quelques phrases. Donne dans expected_answer une réponse modèle complète avec les éléments attendus.',
    },
    trous: {
        label: 'Texte à trous',
        instructions: 'Uniquement des questions de type "trou" : une phrase tirée du cours où un mot ou groupe de mots clé est remplacé par "____" (un seul trou par phrase). Mets dans accepted_answers toutes les formulations acceptables (synonymes, singulier/pluriel, avec ou sans article).',
    },
    examen_blanc: {
        label: 'Examen blanc',
        instructions: 'Un examen blanc complet qui mélange les types : environ 40 % "qcm", 20 % "vrai_faux", 15 % "trou" et 25 % "ouverte". Ordonne les questions du plus simple au plus exigeant, comme un vrai sujet d\'examen.',
    },
}

const DIFFICULTY = {
    facile: 'Niveau facile : définitions et notions essentielles, formulations directes.',
    moyen: 'Niveau moyen : compréhension et application des notions, pas seulement la mémorisation.',
    difficile: 'Niveau difficile : questions qui demandent de relier plusieurs notions, de raisonner ou d\'appliquer à un cas concret ; distracteurs subtils.',
}

const QUESTION_SCHEMA = {
    type: 'object',
    properties: {
        type: { type: 'string', enum: ['qcm', 'vrai_faux', 'ouverte', 'trou'] },
        question: { type: 'string', description: 'Énoncé. Pour "trou", la phrase avec "____" à la place du mot manquant.' },
        options: { type: 'array', items: { type: 'string' }, description: '4 propositions pour "qcm", tableau vide sinon.' },
        correct_index: { type: 'integer', description: 'Index de la bonne proposition pour "qcm", -1 sinon.' },
        correct_bool: { type: 'boolean', description: 'Réponse pour "vrai_faux" ; false pour les autres types.' },
        accepted_answers: { type: 'array', items: { type: 'string' }, description: 'Réponses acceptées pour "trou", tableau vide sinon.' },
        expected_answer: { type: 'string', description: 'Réponse modèle pour "ouverte", chaîne vide sinon.' },
        explanation: { type: 'string', description: 'Explication courte de la bonne réponse, appuyée sur le cours.' },
        topic: { type: 'string', description: 'Chapitre ou notion du cours concerné, en quelques mots.' },
    },
    required: ['type', 'question', 'options', 'correct_index', 'correct_bool', 'accepted_answers', 'expected_answer', 'explanation', 'topic'],
    additionalProperties: false,
}

const EXAM_SCHEMA = {
    type: 'object',
    properties: {
        title: { type: 'string', description: 'Titre court de l\'entraînement.' },
        questions: { type: 'array', items: QUESTION_SCHEMA },
    },
    required: ['title', 'questions'],
    additionalProperties: false,
}

export async function generateExam(course, { type, count, difficulty }) {
    const content = [
        ...(await courseBlocks(course)),
        {
            type: 'text',
            text: `Crée un entraînement de exactement ${count} questions à partir de ce cours.
${EXAM_TYPES[type].instructions}
${DIFFICULTY[difficulty]}`,
        },
    ]
    const result = await generateJson({ content, schema: EXAM_SCHEMA })
    return { title: result.title, questions: result.questions.map(cleanQuestion) }
}

function cleanQuestion(q) {
    if (q.type === 'qcm' && (q.correct_index < 0 || q.correct_index >= q.options.length)) {
        q.correct_index = 0
    }
    return q
}

// ---------- Correction des questions ouvertes ----------

const GRADING_SCHEMA = {
    type: 'object',
    properties: {
        results: {
            type: 'array',
            items: {
                type: 'object',
                properties: {
                    index: { type: 'integer' },
                    score: { type: 'number', description: 'Note entre 0 et 1 (0.5 = à moitié juste).' },
                    feedback: { type: 'string', description: 'Retour bienveillant et précis : ce qui est juste, ce qui manque.' },
                },
                required: ['index', 'score', 'feedback'],
                additionalProperties: false,
            },
        },
    },
    required: ['results'],
    additionalProperties: false,
}

export async function gradeOpenAnswers(items) {
    const list = items.map((it) => `### Question ${it.index}
Énoncé : ${it.question}
Réponse modèle : ${it.expected_answer}
Réponse de l'étudiant : ${it.answer?.trim() || '(pas de réponse)'}`).join('\n\n')

    const result = await generateJson({
        effort: 'low',
        schema: GRADING_SCHEMA,
        content: `Corrige ces réponses d'étudiant en les comparant à la réponse modèle. Sois juste : accorde les points si l'idée est là même avec d'autres mots, et donne une note partielle si la réponse est incomplète. Une réponse vide vaut 0.

${list}`,
    })
    return new Map(result.results.map((r) => [r.index, { score: Math.max(0, Math.min(1, r.score)), feedback: r.feedback }]))
}

// ---------- Flashcards ----------

const FLASHCARDS_SCHEMA = {
    type: 'object',
    properties: {
        cards: {
            type: 'array',
            items: {
                type: 'object',
                properties: {
                    front: { type: 'string', description: 'Recto : une question, un terme ou une notion à retrouver.' },
                    back: { type: 'string', description: 'Verso : la réponse, courte et autonome.' },
                    topic: { type: 'string', description: 'Chapitre ou notion du cours, en quelques mots.' },
                },
                required: ['front', 'back', 'topic'],
                additionalProperties: false,
            },
        },
    },
    required: ['cards'],
    additionalProperties: false,
}

export async function generateFlashcards(course, { count, existing }) {
    const avoid = existing.length
        ? `\n\nL'étudiant a déjà ces flashcards, n'en refais pas de semblables :\n${existing.map((c) => `- ${c.front}`).join('\n')}`
        : ''
    const content = [
        ...(await courseBlocks(course)),
        {
            type: 'text',
            text: `Crée ${count} flashcards pour réviser ce cours. Une seule idée par carte, un recto qui se comprend sans contexte, un verso concis (une à trois phrases maximum). Couvre les définitions, les notions clés, les dates, les formules et les relations importantes.${avoid}`,
        },
    ]
    const result = await generateJson({ content, schema: FLASHCARDS_SCHEMA })
    return result.cards
}
