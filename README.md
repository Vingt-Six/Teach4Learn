# Fast4Learn

Dépose ton cours (PDF, Word, texte ou photos) : l'IA (Claude) le lit et génère des entraînements — QCM, vrai/faux, questions ouvertes, texte à trous, examen blanc chronométré — ainsi que des flashcards que tu peux modifier. Chaque utilisateur a son compte et ne voit que ses propres cours.

## Lancer le projet

1. Copie `.env.example` en `.env` et remplis au minimum `ANTHROPIC_API_KEY` (https://platform.claude.com/settings/keys).
2. `npm install`
3. `npm run create-admin` → crée (ou reprend) ton compte administrateur. Les cours importés avant l'ajout des comptes lui sont rattachés.
4. `npm run dev` → ouvre **http://localhost:5173**.

## Connexion avec Google (facultatif)

1. Sur https://console.cloud.google.com/apis/credentials : « Créer des identifiants » → « ID client OAuth » → type « Application Web ».
2. URI de redirection autorisée : `http://localhost:5173/api/auth/google/callback` (en production : `https://ton-domaine/api/auth/google/callback`).
3. Mets `GOOGLE_CLIENT_ID` et `GOOGLE_CLIENT_SECRET` dans `.env`, relance `npm run dev` : le bouton « Continuer avec Google » apparaît.
4. Facultatif : `ADMIN_EMAIL=ton-email@gmail.com` fait de ce compte Google un administrateur à sa connexion.

## Sécurité (résumé)

- Sessions côté serveur (jeton aléatoire, seul son hash est stocké), cookie `HttpOnly` / `SameSite=Lax` / `Secure` en production.
- Mots de passe hachés avec scrypt ; ralentissement progressif des tentatives + « appareil de confiance » (pas de blocage à distance d'un compte).
- Google : OpenID Connect avec `state`, `nonce` et PKCE ; pas de liaison automatique de comptes ; ré-authentification pour les actions sensibles.
- Données isolées par utilisateur (un autre compte reçoit « introuvable »), contrôle d'origine anti-CSRF, en-têtes `helmet`, quotas sur l'IA et les imports, vérification du contenu des fichiers.
- Pas encore de service d'email : pas de vérification d'adresse ni de « mot de passe oublié » par mail.

## Commandes

- `npm run dev` — site + API en développement
- `npm test` — tests d'intégration de l'API (165 tests)
- `npm run build` puis `npm start` — production : le serveur sert le site et l'API sur le même port (mettre `NODE_ENV=production`, `APP_URL`, `TRUST_PROXY`)
- `npm run create-admin` — créer / reprendre un compte administrateur

## Organisation

- `server/` — API Express (la clé API reste secrète côté serveur).
  - `auth/` — mots de passe, sessions, Google, ralentissement des connexions.
  - `routes/` — `auth`, `account` (Mon compte), `admin`, `learning` (cours, examens, flashcards).
  - `ai.js` — appels à Claude ; `docx.js` — lecture sûre des fichiers Word.
  - `tests/` — tests automatisés ; `data/` — base JSON + fichiers importés (non versionné).
- `src/` — l'interface React (`pages/`, `auth/`, `api.js`, `router.js`).
