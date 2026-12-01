# Fast4Learn

Dépose ton cours (PDF, Word, texte ou photos) : l'IA (Claude) le lit et génère des entraînements — QCM, vrai/faux, questions ouvertes, texte à trous, examen blanc chronométré — ainsi que des flashcards que tu peux modifier.

## Lancer le projet

1. Copie `.env.example` en `.env` et mets ta clé API Anthropic (https://platform.claude.com/settings/keys) :
   ```
   ANTHROPIC_API_KEY=sk-ant-...
   ```
2. `npm install`
3. `npm run dev` → lance le site (Vite) **et** le serveur API (port 3001) en même temps.

## Organisation

- `server/` — petite API Express qui garde la clé secrète.
  - `ai.js` — appels à Claude : génération des tests, correction des questions ouvertes, flashcards.
  - `index.js` — routes (cours, examens, tentatives, flashcards).
  - `data/` — base JSON locale + fichiers importés (non versionné).
- `src/` — l'interface React.
  - `pages/` — cours, examen, résultat, flashcards, historique.
  - `api.js` — appels au serveur, `router.js` — navigation (`#/cours/…`).
