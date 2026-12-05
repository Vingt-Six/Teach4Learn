<p align="center">
  <img src="docs/banner.svg" alt="Fast4Learn — transforme ton cours en examen blanc" width="100%">
</p>

<p align="center">
  <b>Dépose ton cours, l'IA en fait un examen blanc, des QCM et des flashcards.</b><br>
  <sub>PDF · Word · texte · photos → entraînement corrigé et expliqué, en moins de 2 minutes.</sub>
</p>

<p align="center">
  <img alt="React 19" src="https://img.shields.io/badge/React-19-61DAFB?style=for-the-badge&logo=react&logoColor=white&labelColor=241F3D">
  <img alt="Vite" src="https://img.shields.io/badge/Vite-8-646CFF?style=for-the-badge&logo=vite&logoColor=white&labelColor=241F3D">
  <img alt="Node.js" src="https://img.shields.io/badge/Node.js-24-5FA04E?style=for-the-badge&logo=nodedotjs&logoColor=white&labelColor=241F3D">
  <img alt="Express 5" src="https://img.shields.io/badge/Express-5-665FAF?style=for-the-badge&logo=express&logoColor=white&labelColor=241F3D">
  <img alt="Claude" src="https://img.shields.io/badge/IA-Claude-D97757?style=for-the-badge&logo=anthropic&logoColor=white&labelColor=241F3D">
  <img alt="Tests" src="https://img.shields.io/badge/tests-165%20%E2%9C%93-2E9E6B?style=for-the-badge&labelColor=241F3D">
</p>

<p align="center">
  <a href="#-fonctionnalités">Fonctionnalités</a> •
  <a href="#-aperçu">Aperçu</a> •
  <a href="#-sécurité">Sécurité</a> •
  <a href="#-architecture">Architecture</a>
</p>

---

## ✨ Fonctionnalités

<table>
  <tr>
    <td width="50%" valign="top">
      <h3>📄 Import de cours</h3>
      Glisse-dépose un ou plusieurs fichiers : <b>PDF, Word, texte, Markdown ou photos</b>. L'IA lit tout, y compris les schémas et les tableaux.
    </td>
    <td width="50%" valign="top">
      <h3>🧠 5 types d'entraînement</h3>
      <b>QCM</b>, <b>Vrai ou Faux</b>, <b>Questions ouvertes</b> corrigées par l'IA, <b>Texte à trous</b> et <b>Examen blanc</b> chronométré. Tu choisis le nombre de questions et la difficulté.
    </td>
  </tr>
  <tr>
    <td valign="top">
      <h3>📊 Correction détaillée</h3>
      Score, explication pour chaque question, commentaire de l'IA sur tes réponses rédigées et <b>analyse par notion</b> pour repérer tes points faibles.
    </td>
    <td valign="top">
      <h3>🃏 Flashcards</h3>
      Générées depuis ton cours, puis <b>modifiables</b> : ajout, édition, suppression. Révision recto/verso avec raccourcis clavier ; les cartes mal connues reviennent en premier.
    </td>
  </tr>
  <tr>
    <td valign="top">
      <h3>🔐 Comptes utilisateurs</h3>
      Inscription par email ou <b>avec Google</b>. Chaque utilisateur ne voit que ses propres cours, tests et flashcards.
    </td>
    <td valign="top">
      <h3>🛡️ Espace admin</h3>
      Statistiques et gestion des utilisateurs : nommer admin, désactiver ou supprimer un compte.
    </td>
  </tr>
</table>

---

## 📸 Aperçu

<p align="center">
  <img src="docs/screenshots/accueil.png" alt="Accueil : zone d'import du cours" width="100%">
  <br><sub><b>Accueil</b> — glisse ton cours, choisis ce que tu veux générer</sub>
</p>

<table>
  <tr>
    <td width="50%" align="center">
      <img src="docs/screenshots/cours.png" alt="Page d'un cours : choix du type de test">
      <br><sub><b>Choix du test</b> — type, nombre de questions, difficulté, chrono</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/screenshots/examen.png" alt="Passage d'un examen blanc">
      <br><sub><b>Examen</b> — une question à la fois, navigation et minuteur</sub>
    </td>
  </tr>
  <tr>
    <td align="center">
      <img src="docs/screenshots/resultat.png" alt="Résultat avec score et analyse par notion">
      <br><sub><b>Résultat</b> — score, notions à retravailler, correction</sub>
    </td>
    <td align="center">
      <img src="docs/screenshots/flashcards.png" alt="Révision des flashcards">
      <br><sub><b>Flashcards</b> — retourne la carte, « Je savais » ou « À revoir »</sub>
    </td>
  </tr>
  <tr>
    <td align="center">
      <img src="docs/screenshots/connexion.png" alt="Page de connexion avec Google">
      <br><sub><b>Connexion</b> — email ou Google</sub>
    </td>
    <td align="center">
      <img src="docs/screenshots/admin.png" alt="Espace administrateur">
      <br><sub><b>Admin</b> — statistiques et gestion des comptes</sub>
    </td>
  </tr>
</table>

<details>
<summary>📱 Version mobile</summary>
<br>
<p align="center"><img src="docs/screenshots/mobile.png" alt="Inscription sur mobile" width="300"></p>
</details>

---

## 🛡️ Sécurité

Le système de comptes a été relu par un agent dédié à la sécurité (référentiel OWASP ASVS niveau 2) et couvert par **165 tests automatisés**.

| Domaine | Mesures |
|---|---|
| **Sessions** | Jeton aléatoire de 32 octets dont seule l'empreinte SHA-256 est stockée · cookie `HttpOnly`, `SameSite=Lax`, `Secure` + `__Host-` en production · expiration glissante et absolue |
| **Mots de passe** | scrypt (N=2¹⁷) · comparaison en temps constant · même message d'erreur que le compte existe ou non |
| **Force brute** | Limites par IP · ralentissement progressif par email · « appareil de confiance » pour qu'on ne puisse pas bloquer un compte à distance |
| **Google** | OpenID Connect avec `state`, `nonce` et PKCE · pas de liaison automatique de comptes · ré-authentification pour les actions sensibles |
| **Données** | Isolation stricte par utilisateur (une ressource d'autrui répond « introuvable ») · réponses d'examen masquées avant la correction |
| **Requêtes** | Contrôle de l'origine (anti-CSRF) · en-têtes `helmet` avec CSP stricte |
| **Fichiers** | Vérification du contenu réel · limites de taille et d'imports simultanés · protection contre les bombes zip |
| **Coûts IA** | Quotas par utilisateur, réduits pour les nouveaux comptes, et plafond global par jour |

---

## 🏗️ Architecture

```
 Navigateur                     Serveur Node (Express)                 Services
┌─────────────┐   /api/*   ┌──────────────────────────────┐        ┌──────────────┐
│  React 19   │ ─────────► │ auth · sessions · quotas     │ ─────► │ Claude (IA)  │
│  + Vite     │ ◄───────── │ cours · examens · flashcards │        └──────────────┘
└─────────────┘   cookie   │            │                 │        ┌──────────────┐
                           │            ▼                 │ ─────► │ Google OAuth │
                           │   server/data (JSON + PDF)   │        └──────────────┘
                           └──────────────────────────────┘
```

La clé API Claude ne quitte jamais le serveur : le navigateur ne parle qu'à l'API Fast4Learn.

```
fast4learn/
├── src/                    # Interface React
│   ├── pages/              # cours, examen, résultat, flashcards, compte, admin…
│   ├── components/         # sidebar, topbar, import, composants d'interface
│   ├── auth/               # état de connexion
│   └── api.js              # appels au serveur
├── server/                 # API Express
│   ├── auth/               # mots de passe, sessions, Google, anti force brute
│   ├── routes/             # auth, account, admin, learning
│   ├── ai.js               # génération des tests et flashcards avec Claude
│   └── tests/              # tests d'intégration
└── docs/                   # bannière et captures du README
```

---

<p align="center">
  <sub>Fait avec 💜 par Marouane · propulsé par <a href="https://www.anthropic.com/claude">Claude</a></sub>
</p>
