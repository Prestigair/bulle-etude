# Bulle — ta bulle d'étude (version web 0.1)

Site web pensé pour le téléphone, installable sur l'écran d'accueil (PWA). Aucune étape de compilation : ce sont des fichiers statiques (HTML, CSS, JavaScript) à mettre sur n'importe quel hébergement HTTPS.

## Onglets
- **Séance** : créer une séance (examen, tâches, objectif d'exercices, son ou liste de lecture, rythme étude/pause, nombre de blocs). Minuterie, pauses intégrées avec idées de pause, consigne + notes obligatoires-ish au retour de pause, compteur d'exercices, bilan final (concentration, commentaire).
- **Sons** : pluie, bruits blanc/rose/brun, océan, ruisseau, feu, ondes binaurales (générés en direct, aucune licence). Listes de lecture. Import de tes propres fichiers audio. Catégorie Musique prête pour un catalogue acheté plus tard.
- **Coach** : documents (photos de cahier ou PDF, lus une fois par Claude), conversations avec indices par niveaux et jamais la réponse avant une tentative, auto-explication, photos dans le chat, micro et lecture à voix haute, mode mains libres, 9 langues/registres dont le québécois familier. Les notions ratées reviennent en quiz espacés (1, 3, 7, 14, 30 jours, dernière révision la veille de l'examen).
- **Suivi** : examens (date, pondération, note visée, note obtenue), temps d'étude vs note (nuage de points + tendance), 14 derniers jours, série de jours, sorties de la bulle, exercices/heure, points/heure, détail de chaque séance avec les notes de retour de pause.

## Mode focus : ce que le web peut faire, et ce qui attend l'appli native
Fait : plein écran, écran toujours allumé, comptage des sorties de l'appli et du temps passé dehors, avertissement si on ferme en pleine séance, notifications de fin de pause.
Pas possible sur le web : bloquer les autres applis, couper les notifications du téléphone, verrouiller le téléphone sur Bulle. Ça demandera l'appli native (iOS Screen Time / FamilyControls, Android accessibilité + Ne pas déranger).

## Coach : coûts et sécurité
- Clé API Claude à mettre dans Réglages (console.anthropic.com, payé à l'usage). Elle reste sur le téléphone.
- Pour une version vendue : faire passer les appels par un petit serveur (la clé ne doit jamais être dans l'appli des clients).

## Structure
- `index.html`, `styles.css`, `manifest.webmanifest`, `sw.js` (hors ligne)
- `js/store.js` données (localStorage + IndexedDB) — seul module à remplacer pour une synchro cloud
- `js/session.js`, `js/focus.js`, `js/sounds.js`, `js/soundsview.js`, `js/coach.js`, `js/speech.js`, `js/tracking.js`, `js/charts.js`, `js/settings.js`, `js/app.js`
- `vendor/anthropic.js` SDK officiel Anthropic (1.20.0) empaqueté pour le navigateur

## Tester sur ordinateur
`npx serve .` puis ouvrir l'adresse affichée. Le micro et l'installation demandent HTTPS sur téléphone.
