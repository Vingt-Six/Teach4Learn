# Suivi Claude

## Demande — 1er décembre 2026

> alors maintenant, j'aimerais que tu fasses un système de connexion, propre et pousser, t'es un dev senior et senior egalement en cybersécurité. possibilité de s'inscrire et se connecter (ajouter egalement la possibilité de s'inscrire et se connecter avec google), j'aimerai que tu crées un compte admin qui sera le mien. les cours, flashcard et tout lié a l'utilisateur bref le truc classique. le site est très bien niveau design et tout, ne change rien par rapport a ça. essayez d'être plusieurs agents afin de pas vous marcher dessus, un qui fait, un autre qui relis, un qui test,... .  je veux aussi dans le fichier suivisclaude.md tu note mon prompt et en dessous ce que t'as fais

## Ce qui a été fait

### Organisation en plusieurs agents

1. **Cahier des charges commun** (Claude, coordinateur) : choix d'architecture et contrat d'API fixés avant de coder, pour que les agents ne se marchent pas dessus.
2. **Deux agents développeurs en parallèle**, chacun sur ses propres fichiers :
   - agent **serveur** → uniquement `server/` ;
   - agent **interface** → uniquement `src/`.
3. **Un agent relecteur sécurité** (lecture seule, référentiel OWASP ASVS niveau 2) : 1ʳᵉ revue → 1 constat élevé, 4 moyens, 6 faibles. Contre-revue après corrections → 15/18 corrigés et 1 régression trouvée, puis corrigés à leur tour.
4. **Un agent testeur** : écrit et lance la suite de tests automatisés (`server/tests/`), mise à jour à chaque série de corrections. Résultat final : **165 tests, 165 réussis**.
5. **Trois séries de corrections** : implémentation → revue + tests → corrections → contre-revue + tests → corrections finales → tests.
6. Vérification finale par Claude :
   - tests, lint et build ;
   - captures d'écran des pages de connexion, d'inscription (y compris sur mobile), de l'accueil, de Mon compte et de l'admin, avec des données temporaires.

### Fonctionnalités

- **Inscription / connexion** par email + mot de passe, et **avec Google**.
- **Données par utilisateur** : cours, examens, résultats et flashcards appartiennent à leur compte. Un autre utilisateur reçoit « introuvable ».
- **Mon compte** :
  - changer son nom et son mot de passe ;
  - lier / délier Google ;
  - déconnecter les autres appareils ;
  - supprimer son compte et toutes ses données.
- **Administration** (lien « Admin » visible seulement pour les admins) :
  - statistiques ;
  - liste des utilisateurs ;
  - nommer / retirer admin, désactiver / réactiver, supprimer.
  - Impossible d'agir sur soi-même ou de supprimer le dernier admin.
- **Compte admin** : `npm run create-admin` (saisie masquée du mot de passe). Il rattache aussi à l'admin les cours importés avant l'ajout des comptes. Option `ADMIN_EMAIL` pour la connexion Google.
- **Topbar** : « Bon retour {prénom} », menu de l'avatar (Mon compte, Administration, Se déconnecter).
- **Design existant inchangé** ; les nouvelles pages réutilisent les mêmes couleurs, polices et composants.

### Sécurité

- **Sessions** :
  - jeton aléatoire de 32 octets, seul son hash SHA-256 est stocké ;
  - cookie `HttpOnly`, `SameSite=Lax`, `Secure` + préfixe `__Host-` en production ;
  - expiration après 7 jours d'inactivité / 30 jours maximum ;
  - révocation au changement de mot de passe, à la désactivation et à la suppression.
- **Mots de passe** :
  - scrypt (N=2¹⁷), comparaison en temps constant ;
  - 10 à 128 caractères ;
  - message d'erreur unique (pas de fuite sur l'existence d'un compte).
- **Anti force brute** :
  - limites par IP et par IP + email ;
  - ralentissement progressif par email, identique que le compte existe ou non ;
  - cookie « appareil de confiance » pour que personne ne puisse bloquer ton compte à distance.
- **Google (OpenID Connect)** :
  - `state` + `nonce` + PKCE, vérification de l'ID token et de l'email vérifié ;
  - pas de liaison automatique avec un compte existant (protection contre le pré-détournement de compte) ;
  - liaison / déliaison protégées par mot de passe ;
  - ré-authentification Google pour les actions sensibles des comptes sans mot de passe.
- **CSRF** : contrôle de l'origine des requêtes, en plus de `SameSite`.
- **En-têtes de sécurité** : `helmet` (CSP stricte, interdiction d'affichage dans une iframe).
- **Imports de fichiers** :
  - vérification du contenu réel (signature binaire) ;
  - limite de taille avant lecture ;
  - au plus 2 imports simultanés par utilisateur ;
  - protection contre les « bombes zip » dans les .docx.
- **Coût de l'IA** : quotas par utilisateur (réduits pour les comptes de moins de 24 h) et quota global par jour.
- **Examens** : les réponses ne sont plus envoyées au navigateur avant la correction.
- **Fichiers de données** : permissions restreintes (`600` / `700`) ; secrets jamais écrits dans les logs.

### Fichiers principaux

- Serveur :
  - `server/auth/` (password, sessions, google, middleware, throttle) ;
  - `server/routes/` (auth, account, admin, learning) ;
  - `server/config.js`, `limits.js`, `users.js`, `docx.js`, `admin-setup.js`, `admin-requests.js` ;
  - `server/scripts/create-admin.js` ;
  - `server/tests/`.
- Interface :
  - `src/auth/` ;
  - `src/pages/auth/`, `src/pages/account/`, `src/pages/admin/` ;
  - `src/components/ui/PasswordField.jsx` ;
  - mises à jour de `api.js`, `App.jsx`, `Topbar`, `Sidebar`.
- Configuration : `.env.example` (toutes les variables, commentées), `README.md`, `package.json` (scripts `create-admin` et `test`).

### À faire de ton côté

1. **Créer ton compte admin** : `npm run create-admin` (ton mot de passe ne passe jamais par Claude). Tes cours actuels y seront rattachés.
2. **Connexion Google** (facultatif) : créer un « ID client OAuth » sur Google Cloud (voir `README.md`) et remplir `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`.
3. Relancer `npm run dev`.

### Limites connues / prochaines étapes

- Pas de service d'email : pas de vérification d'adresse ni de « mot de passe oublié » par mail.
- Le retour Google réussi n'a pas pu être testé automatiquement (il faut de vrais identifiants Google) : à tester à la main.
- Base JSON = un seul serveur. Pour plusieurs instances, passer à une vraie base (ex. Postgres / Supabase).

# Suivi 2.0

## Demande — 5 décembre 2026

> en gros je veux que les utilisateurs puissent se connecter avec leurs comptes google. et j'aimerais bien comprendre l'utilisation de la base de données, parce que là c'est en local mais si je souhaite mettre un nom de domaine et que tout le monde puisse avoir accès je sais pas comment faire, et comprendre comment les autres font quand ils intègrent de l'ia sur leurs site. avant de faire quoi que ce soit peux tu m'expliquer stp dans le fichier suivisclaude.md j'ai mis un point "suivi 2.0" peux tu m'expliquer facilement et peut-être mettre des exemples ou quoi stp.

## Explications (rien n'a été modifié dans le code)

### 1. Comment ton site marche aujourd'hui

Ton site est fait de **3 morceaux** qui tournent tous sur ton Mac :

```
   Ton navigateur                 Ton Mac
 ┌────────────────┐      ┌──────────────────────────┐        ┌──────────────┐
 │  Le site       │ ───► │  Le serveur Node         │ ─────► │  Claude      │
 │  (React)       │ ◄─── │  (server/index.js)       │ ◄───── │  (Anthropic) │
 │  ce que tu vois│      │  - vérifie qui tu es     │        └──────────────┘
 └────────────────┘      │  - garde la clé API      │
                         │  - lit/écrit les données │
                         │         │                │
                         │         ▼                │
                         │  server/data/            │
                         │   ├─ db.json  (la base)  │
                         │   └─ uploads/ (tes PDF)  │
                         └──────────────────────────┘
```

- **Le site** (le « front ») : les pages, les boutons, le design. Il ne contient **aucun secret**.
- **Le serveur** (le « back ») : le cerveau. Il vérifie que tu es connecté, garde ta clé Claude secrète, enregistre les cours, appelle l'IA.
- **Les données** : pour l'instant un simple fichier `db.json` + un dossier avec les PDF.

Tout ça est sur **ta machine** : si ton Mac est éteint, le site n'existe plus pour personne.

---

### 2. La base de données, c'est quoi ?

C'est **l'endroit où le site se souvient des choses** : qui est inscrit, quels cours chacun a importés, ses flashcards, ses scores…

#### Aujourd'hui : un fichier JSON (comme un cahier)

`db.json` ressemble à ça (exemple simplifié) :

```json
{
  "users": [
    { "id": "u1", "name": "Marouane", "email": "marouane@gmail.com", "role": "admin" },
    { "id": "u2", "name": "Lina",     "email": "lina@gmail.com",     "role": "user"  }
  ],
  "courses": [
    { "id": "c1", "userId": "u1", "title": "Biologie – chapitre 3" },
    { "id": "c2", "userId": "u2", "title": "Histoire – la Révolution" }
  ],
  "flashcards": [
    { "id": "f1", "userId": "u1", "courseId": "c1", "front": "Pigment vert ?", "back": "La chlorophylle" }
  ]
}
```

Le `userId` est ce qui relie chaque cours à son propriétaire : c'est comme ça que Lina ne voit jamais tes cours.

**Avantage** : ultra simple, rien à installer.
**Limites dès qu'on met en ligne** :
- un seul serveur peut écrire dedans (si 2 serveurs tournent en même temps, ils s'écrasent mutuellement) ;
- chaque modification réécrit **tout** le fichier → lent quand il y a beaucoup d'utilisateurs ;
- pas de sauvegarde automatique : si le disque de l'hébergeur est effacé, tout est perdu ;
- beaucoup d'hébergeurs **effacent le disque** à chaque mise à jour du site.

#### En ligne : une « vraie » base de données (comme un tableur partagé et blindé)

Les sites pros utilisent une base comme **PostgreSQL** (« Postgres »). Les données sont rangées en **tableaux** :

Table `users`

| id | name     | email               | role  |
|----|----------|---------------------|-------|
| u1 | Marouane | marouane@gmail.com  | admin |
| u2 | Lina     | lina@gmail.com      | user  |

Table `courses`

| id | user_id | title                     |
|----|---------|---------------------------|
| c1 | u1      | Biologie – chapitre 3     |
| c2 | u2      | Histoire – la Révolution  |

Le serveur lui pose des questions dans un langage appelé **SQL**, par exemple « donne-moi les cours de Marouane » :

```sql
SELECT * FROM courses WHERE user_id = 'u1';
```

Ce qu'elle apporte : plusieurs serveurs peuvent l'utiliser en même temps, elle reste rapide avec des milliers d'utilisateurs, elle est **sauvegardée automatiquement**, et elle est hébergée à part (ton serveur peut redémarrer sans rien perdre).

#### Et les fichiers PDF ?

On ne met pas les PDF dans la base : on les met dans un **stockage de fichiers** (« bucket »), une sorte de Google Drive pour serveurs (ex. Supabase Storage, Cloudflare R2, Amazon S3). La base garde juste le chemin : `cours c1 → fichier "u1/c1/0.pdf"`.

#### Où trouver une base Postgres en ligne ?

Des services s'en occupent pour toi (tu crées un projet, ils te donnent une « adresse de connexion » à mettre dans `.env`) :
- **Supabase** : Postgres + stockage de fichiers + connexion (dont Google) au même endroit. Formule gratuite pour démarrer (voir les limites dans la réponse précédente : 500 Mo de base, 1 Go de fichiers, projet mis en pause après 1 semaine sans activité).
- **Neon** : Postgres seul, formule gratuite aussi.
- **Railway** : peut héberger à la fois ton serveur et une base Postgres.

---

### 3. Mettre le site en ligne avec un nom de domaine

Il faut **4 pièces** :

```
 Utilisateur
     │  tape  https://fast4learn.fr
     ▼
 ① Nom de domaine ──(pointe vers)──► ② Hébergeur : ton serveur Node tourne 24h/24
     (ex. OVH, Cloudflare,                │  sert le site + l'API
      ~10 à 15 €/an)                      │
                                          ├──► ③ Base de données Postgres (Supabase / Neon…)
                                          ├──► ④ Stockage des PDF (Supabase Storage / R2…)
                                          └──► Claude (Anthropic)
```

1. **Le nom de domaine** (`fast4learn.fr`) : c'est juste une **adresse**, comme une adresse postale. Tu l'achètes chez un registrar (OVH, Gandi, Cloudflare, Namecheap…), puis tu dis « cette adresse pointe vers mon hébergeur » (réglage appelé **DNS**, l'hébergeur te dit exactement quoi copier).
2. **L'hébergeur** : un ordinateur allumé en permanence dans un datacenter, qui fait tourner ton `npm start`. Exemples simples : **Railway**, **Render**, **Fly.io** (à partir de quelques dollars par mois). Tu relies ton dépôt GitHub : à chaque `git push`, le site se met à jour tout seul. Le **HTTPS** (le cadenas) est fourni automatiquement.
3. **La base de données** : voir partie 2.
4. **Le stockage des fichiers** : voir partie 2.

Les secrets (clé Claude, identifiants Google…) ne sont **jamais** dans le code : tu les colles dans l'interface de l'hébergeur, rubrique « Variables d'environnement » (c'est l'équivalent en ligne de ton `.env`).

#### Exemple concret de mise en ligne (ce qu'on ferait ensemble)

1. Mettre le projet sur GitHub (le `.env` reste chez toi, il est ignoré).
2. Créer un projet Supabase → récupérer l'adresse de la base + activer le stockage.
3. Adapter le serveur pour utiliser Postgres + le stockage au lieu de `db.json` + `uploads/` *(c'est le gros du travail de code)*.
4. Créer le service sur Railway/Render, relié à GitHub, et remplir les variables : `ANTHROPIC_API_KEY`, `APP_URL=https://fast4learn.fr`, `NODE_ENV=production`, `TRUST_PROXY=1`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `DATABASE_URL`…
5. Acheter le domaine et le faire pointer vers l'hébergeur.
6. Dans Google Cloud : ajouter `https://fast4learn.fr/api/auth/google/callback` comme URI de redirection, et **publier l'application** (voir partie 4).

---

### 4. La connexion Google pour tout le monde

Ton site sait **déjà** gérer la connexion Google (c'est codé et sécurisé). Ce qui manque, c'est la partie **réglages chez Google** :

1. Sur Google Cloud, tu crées un « ID client OAuth ». Google te donne deux valeurs : `GOOGLE_CLIENT_ID` (public) et `GOOGLE_CLIENT_SECRET` (secret) → à mettre dans `.env` (en local) ou chez l'hébergeur (en ligne).
2. Tu déclares les adresses de retour autorisées :
   - en local : `http://localhost:5173/api/auth/google/callback`
   - en ligne : `https://fast4learn.fr/api/auth/google/callback`
3. **Point important** : au début, ton application Google est en mode **« Test »** → seules les adresses que tu ajoutes à la main comme « utilisateurs de test » peuvent se connecter. Pour que **n'importe qui** puisse se connecter, il faut passer l'écran de consentement en **« En production »**. Comme ton site ne demande que le nom et l'email (les infos de base), Google ne demande en général pas de vérification lourde ; il faut juste remplir le nom de l'app, un email de contact et, idéalement, une page « Politique de confidentialité ».

Comment ça se passe pour l'utilisateur :
```
Clic « Continuer avec Google » → page Google « Choisis un compte » → retour sur ton site, connecté
```
Ton site ne voit **jamais** le mot de passe Google : Google lui confirme juste « c'est bien lina@gmail.com ».

---

### 5. Comment les autres sites intègrent l'IA

Presque tous font exactement comme toi :

```
 Navigateur ──► Leur serveur ──► API de l'IA (Claude, GPT…)
                    │
                    ├─ vérifie que l'utilisateur est connecté
                    ├─ vérifie son quota / son abonnement
                    ├─ ajoute la clé API secrète
                    └─ enregistre le résultat en base
```

Les règles d'or :
1. **La clé API n'est jamais dans le navigateur** : sinon n'importe qui la copie et dépense ton argent. Elle reste sur le serveur (c'est déjà le cas chez toi).
2. **On paie à l'usage** : l'IA facture au nombre de « tokens » (≈ morceaux de mots) lus et écrits.
3. **On met des limites** : quotas par utilisateur, plafond par jour (déjà en place chez toi), et une limite de dépense dans la console Anthropic.
4. **On fait payer si besoin** : formule gratuite limitée + abonnement (souvent avec Stripe) pour plus de générations.

#### Exemple de coût (ordre de grandeur, tarifs Anthropic actuels)

Un cours de ~20 pages ≈ 30 000 tokens lus, un QCM de 10 questions ≈ 5 000 tokens écrits :

| Modèle            | Prix lu / écrit (par million de tokens) | Coût d'une génération |
|-------------------|------------------------------------------|-----------------------|
| Claude Haiku 5.5  | 0,10 $ / 0,50 $                          | ≈ 0,006 $ (moins d'1 centime) |
| Claude Sonnet 5.5 | 2 $ / 10 $                               | ≈ 0,11 $              |

Donc avec Haiku, 1 000 générations ≈ 6 $ ; avec Sonnet ≈ 110 $. Quand on refait un test sur le **même** cours, le cours est en cache et coûte beaucoup moins cher (déjà activé chez toi).

---

### 6. Les choix possibles (à décider ensemble)

| Option | Pour qui | Ce qu'il faut changer | Coût mensuel indicatif |
|---|---|---|---|
| **A. Simple** : serveur + `db.json` sur un hébergeur avec disque persistant | toi + quelques proches | presque rien | hébergeur ~5 $ + domaine + IA |
| **B. Recommandée** : serveur sur Railway/Render + **Postgres** et **stockage** chez Supabase, en gardant ton système de connexion actuel (Google inclus) | ouvert à tout le monde | remplacer `db.json`/`uploads` par Postgres + stockage | hébergeur ~5 $ + Supabase gratuit au début + domaine + IA |
| **C. Tout Supabase** (y compris leur système de connexion) | gros projet | réécrire aussi toute la connexion | idem B, plus de travail |

**Mon conseil : l'option B.** Ton système de connexion est déjà solide et testé (165 tests) ; on change seulement l'endroit où sont rangées les données, et le site devient prêt pour un vrai nom de domaine.

---

### 7. Petit glossaire

- **Front / Back** : le site affiché / le serveur qui fait le travail.
- **API** : la « porte » par laquelle le site parle au serveur (ou ton serveur parle à Claude).
- **Base de données** : la mémoire du site. **Postgres** = la plus utilisée. **SQL** = la langue pour l'interroger.
- **Hébergeur** : l'ordinateur en ligne qui fait tourner ton serveur 24h/24.
- **Nom de domaine / DNS** : l'adresse du site / l'annuaire qui relie l'adresse à l'hébergeur.
- **Variables d'environnement** : les réglages secrets (clés, mots de passe) donnés au serveur, jamais dans le code.
- **OAuth / « Se connecter avec Google »** : Google confirme l'identité de l'utilisateur sans donner son mot de passe à ton site.
- **Token (IA)** : unité de texte facturée par l'IA (≈ ¾ de mot).