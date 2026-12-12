# ALTYO v4.3 — Plateforme de Coaching Sportif Multisport & Cartographie 2D/3D

## Nouveautés de la version 4.3
- **Multi-utilisateurs & Authentification** : inscription/connexion e-mail, OAuth Google (via Supabase), réinitialisation de mot de passe, suppression de compte et mode démonstration isolé.
- **7 espaces dédiés** : Accueil (widgets personnalisables & disponibilité), Coaching IA (12 disciplines, générateur de cycles, bibliothèque de séances, récupération/nutrition/mental), Calendrier adaptatif (glisser-déposer + indisponibilités), Activités & GPS (multi-import GPX/TCX, dédoublonnage, splits km & km-effort), Cartographie 2D/3D (OpenStreetMap, Topo, Satellite + terrain 3D inclinable + rejeu + comparaison de 2 traces), Performance & Objectifs, Profil & Montres.
- **Tests automatisés Vitest** : exécutés automatiquement avant chaque compilation APK dans GitHub Actions.

## Compilation de l'APK Android sur GitHub Actions
1. Décompressez `ALTYO-4.3-GitHub-Ready.zip`.
2. Envoyez **tous les fichiers et dossiers à la racine** de votre dépôt GitHub (vérifiez que `.github/workflows/build-apk.yml` et `package.json` sont à la racine).
3. Dans **Actions** -> **Build ALTYO v4.3 APK**, lancez le workflow et téléchargez l'artefact **`ALTYO-v4.3-debug-apk`**.

## Configuration des secrets API (Settings -> Secrets and variables -> Actions)
- `VITE_SUPABASE_URL` & `VITE_SUPABASE_ANON_KEY` : authentification cloud et synchronisation base de données (`supabase/migrations/20261212_altyo_v43_multisport.sql`).
- `VITE_STRAVA_CLIENT_ID`, `VITE_POLAR_CLIENT_ID`, `VITE_GARMIN_CLIENT_ID`, `VITE_COROS_CLIENT_ID`, `VITE_SUUNTO_CLIENT_ID`, `VITE_WAHOO_CLIENT_ID`, `VITE_FITBIT_CLIENT_ID` : activation des connecteurs OAuth externes.
