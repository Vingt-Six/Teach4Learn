# Fast4Learn — Agencement du projet

> Document de cadrage. Objectif : poser la structure du projet avant de coder quoi que ce soit.

## 1. Concept en une phrase

L'utilisateur dépose son cours (PDF, et plus tard d'autres formats), une IA l'analyse et génère un **examen blanc** (QCM / questions ouvertes / vrai-faux) pour que l'utilisateur s'entraîne, avec correction et score à la fin.

## 2. Parcours utilisateur (flow MVP)

1. **Accueil** — présentation + bouton "Importer un cours"
2. **Import** — upload d'un PDF (drag & drop ou sélection fichier)
3. **Traitement** — extraction du texte du PDF → envoi à l'IA → génération des questions (écran de chargement)
4. **Configuration de l'examen** (optionnel en V1, sinon valeurs par défaut) — nombre de questions, type (QCM / vrai-faux / mixte), niveau de difficulté
5. **Passage de l'examen** — questions affichées une par une ou en liste, timer optionnel
6. **Résultats** — score, bonnes/mauvaises réponses, explications générées par l'IA
7. **Historique** (V2) — retrouver ses anciens examens par cours

## 3. Fonctionnalités par version

### MVP (V1) — faire fonctionner le cœur du produit
- Upload d'un PDF
- Extraction du texte
- Génération d'un QCM via API IA (ex. Claude)
- Affichage de l'examen + correction automatique
- Score final affiché

### V2 — rendre l'app utilisable au quotidien
- Comptes utilisateurs (connexion/inscription)
- Sauvegarde des cours et examens générés
- Historique des tentatives + suivi de progression
- Plusieurs types de questions (vrai/faux, réponse courte)
- Choix du niveau de difficulté / nombre de questions

### V3 — différenciation
- Explication détaillée par question ratée (régénérée par l'IA)
- Statistiques de progression par matière
- Export du résultat (PDF récap)
- Support multi-fichiers (plusieurs PDF = un seul cours)
- Mode révision ciblée sur les points faibles

## 4. Stack technique

### Déjà en place
- **Frontend** : React 19 + Vite (projet déjà initialisé dans ce repo)

### À choisir / ajouter
| Besoin | Options envisagées |
|---|---|
| Extraction texte PDF | `pdf.js` (côté client) ou traitement côté serveur (`pdf-parse`, etc.) |
| Génération des questions | API IA (Claude via Anthropic API) |
| Backend / API | Node.js (Express/Fastify) ou serverless (Vercel/Supabase Functions) |
| Base de données (V2+) | Supabase (Postgres) — pratique pour auth + DB + storage en un seul outil |
| Auth (V2) | Supabase Auth |
| Stockage des PDF | Supabase Storage ou local en V1 (pas de persistance) |
| Hébergement frontend | Vercel / Netlify |

> Remarque : en V1, on peut tout faire **sans backend ni base de données** — extraction du PDF et appel IA directement depuis le frontend (ou une simple fonction serverless pour cacher la clé API). La base de données n'est nécessaire qu'à partir de la V2 (comptes + historique).

## 5. Architecture (cible, une fois le backend ajouté)

```
Utilisateur
   │
   ▼
Frontend (React)
   │  upload PDF
   ▼
Backend / Fonction serverless
   │  1. extrait le texte du PDF
   │  2. construit un prompt structuré
   │  3. appelle l'API IA
   │  4. renvoie les questions en JSON
   ▼
Frontend
   │  affiche l'examen, gère les réponses, calcule le score
   ▼
(V2) Base de données — sauvegarde cours / examens / résultats
```

## 6. Arborescence de dossiers proposée (frontend)

```
src/
  components/        # composants réutilisables (Button, Loader, QuestionCard...)
  pages/              # Accueil, Import, Examen, Resultats
  features/
    upload/           # logique d'upload + extraction PDF
    exam/             # génération, affichage, correction de l'examen
  services/
    aiService.js      # appel à l'API IA
    pdfService.js      # extraction du texte PDF
  hooks/              # hooks custom (useExam, useUpload...)
  assets/            # (existant)
  App.jsx
  main.jsx
```

## 7. Modèle de données (esquisse, pour la V2)

**Course** (cours importé)
- id, titre, fichier_source, texte_extrait, date_creation, user_id

**Exam** (examen généré)
- id, course_id, questions (JSON), date_creation

**Attempt** (tentative de l'utilisateur)
- id, exam_id, reponses (JSON), score, date

## 8. Prochaines étapes

1. Valider ce découpage avec l'utilisateur (ce document)
2. Définir précisément le format JSON des questions générées par l'IA (contrat entre backend et frontend)
3. Construire le flow V1 écran par écran, sans backend ni DB
4. Brancher l'extraction PDF + l'appel IA
5. Itérer vers la V2 (auth + sauvegarde) une fois le MVP validé
