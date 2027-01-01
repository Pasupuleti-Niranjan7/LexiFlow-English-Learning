# LexiFlow — English Learning Companion

LexiFlow is a mobile-first English learning web app built with React, TypeScript, and Vite. It can be installed on supported phones as a Progressive Web App (PWA), while remaining responsive on tablets and desktops.

## Included features

- **Vocabulary library:** curated words plus web-discovered and manually added words. Each word can include a meaning, part of speech, example sentence, and personal usage note, alongside pronunciation guides, Telugu hints, synonyms, antonyms, and text-to-speech.
- **Dictionary & discovery:** searches Free Dictionary API and Wiktionary, presents a shortest/simple and longest/detailed definition, and automatically saves successful lookups locally. A daily automatic discovery attempt runs when the app opens (with a 24-hour cooldown); manual “Surprise me” is also available.
- **Grammar topic finder:** 17 searchable lessons across tenses and sentence basics, with level filtering, clear usage explanations, sentence formulas, worked examples, common-error corrections, and memory tips.
- **Practice tests:** vocabulary, grammar, and mixed quizzes with answer validation, explanations, score summaries, and an incorrect-answer notebook.
- **Daily Practice and Unlimited Practice:** a daily set of 30 questions in six categories, and an unlimited practice arena with its own history (Practice History on the Progress page).
- **Daily Reading and Daily Word:** a rotating set of reading passages each day, and one suggested word per day that can be saved to your vocabulary.
- **Smart revision:** flashcards with Again / Hard / Good / Easy ratings and a simple interval-based review schedule.
- **Reading:** an original passage with audio playback and comprehension questions.
- **Bookshelf and novel reader:** import EPUB and PDF files from your device; read with bookmarks, notes, a reading journal, reading goals, and reading statistics. Books, covers, and progress are stored in the browser's IndexedDB.
- **Find free books:** a built-in list of five public-domain titles from Project Gutenberg. Each entry opens its official page; you download the EPUB yourself and add it with the normal import. The app never downloads books from these sites.
- **Writing studio:** a saved writing draft, inline highlighting of local rule-based issues, Previous/Next navigation through the issues, linked grammar lessons, and a heuristic writing-quality panel. This is not a full AI grammar checker (see limitations below).
- **Progress:** daily XP, a streak, quiz history, skill totals, and a weekly activity chart based on recorded in-app activity.
- **Local data tools:** data is saved in browser storage and can be exported/imported as JSON. Backups include your learning data, practice history, and (when readable) Bookshelf reading records.
- **Appearance and installability:** dark/light glassmorphism themes, responsive navigation, PWA manifest, and a basic service worker for cached app resources.

## Requirements

- Node.js 20.19+ or 22.12+
- npm

## Run locally

```bash
npm install
npm run dev
```

Vite will print a local URL (usually `http://localhost:5173`). Open it in a browser. To test the mobile layout, use browser device emulation or open the local network URL from a phone on the same network.

## Tests

Automated checks are plain Node scripts. They load the app's TypeScript modules through Vite's SSR loader, with fake IndexedDB and generated EPUB fixtures, and they make no network calls.

```bash
npm install
for f in tests/*.check.mts; do node "$f" || echo "FAILED: $f"; done
```

Each file prints a TAP summary (`# pass N` / `# fail N`). Browser checks need Python with Playwright and a Chromium binary, and a running dev server:

```bash
pip install playwright && python -m playwright install chromium
npm run dev -- --port 5173          # in another terminal
python tests/browser/run_browser_checks.py desktop tablet mobile
python tests/browser/run_pdf_checks.py desktop tablet mobile
python tests/browser/run_daily_checks.py desktop tablet mobile
```

Set `CHROMIUM_PATH` to use an existing Chromium binary. Dictionary lookups in the browser suites are mocked with Playwright routes.

## Production build

```bash
npm run build
npm run preview
```

The generated static site is written to `dist/`.

## Deploy to Vercel

1. Create a Git repository and push the contents of this folder to it.
2. Sign in to Vercel and choose **Add New → Project**.
3. Import the repository.
4. Keep the Vite settings: build command `npm run build`, output directory `dist`.
5. Deploy. No environment variables are needed for the local-first version.

A `vercel.json` file is included. Netlify's `_redirects` file is also included for single-page fallback support.

## Install as a PWA

LexiFlow is a browser-based Progressive Web App. On Android, open the deployed HTTPS site in Chrome and choose **Install app** or **Add to Home screen**. On desktop, use the browser's install control when available. The web app does not require Android Studio or Capacitor.

## Data and privacy notes

- This first release is **local-first**: vocabulary, progress, revision schedules, settings, and writing drafts are saved in the current browser's local storage.
- There is no account system or cloud sync. Web-discovered words and progress are saved locally on this device/browser; export a backup before clearing app data or reinstalling. Use **Settings → Export data** to create a backup before clearing browser data or changing devices.
- Pronunciation playback uses the browser's Speech Synthesis API. Available voices and pronunciation quality depend on the device and browser.
- The writing review uses local rule-based checks for common spelling, grammar, sentence structure, capitalisation, and punctuation patterns. It does not send writing to an AI service and should not be treated as a complete grammar evaluation.
- Revision uses a small interval-based scheduling rule. It is a practical starter system, not a clinically or scientifically validated assessment of memory.

## Known limitations

- The Writing Checker uses local, reliable-only rules. It does not catch every error, and it does not flag some valid or subjective choices. Known gaps include "more happy then", which is not flagged. Its quality panel is a heuristic, and it is not a score of writing ability.
- Find free books covers five titles. Adding a title requires checking its official page first. No book is downloaded automatically. Wikisource is not listed because its licensing could not be verified.
- Public-domain status depends on where you live. The Standard Ebooks licence statement is a U.S. statement.
- The Android build script in `scripts/build-android.mjs` needs `@capacitor/cli`, which is not in `package.json`, so it is not wired up. The app runs as a PWA.
- Backups do not include the per-day caches for Daily Word and completed Daily Reading items. They are recreated each day.

## Project structure

```text
lexiflow/
├── public/
│   ├── _redirects
│   ├── lexiflow.svg
│   ├── manifest.webmanifest
│   └── sw.js
├── src/
│   ├── App.tsx              # app shell, navigation, and the non-Bookshelf pages
│   ├── main.tsx
│   ├── styles.css
│   ├── components/          # dictionary UI, practice, writing tools
│   ├── data/                # lessons, vocabulary, and practice question banks
│   ├── bookshelf/           # EPUB/PDF import, repository (IndexedDB), reader, discovery
│   │   └── discover/        # Find free books: static catalogue and search
│   └── lib/                 # storage, backup, dictionary, practice, writing checks
├── tests/                   # *.check.mts (Node) and browser/ (Playwright)
├── index.html
├── package.json
├── tsconfig.app.json
├── tsconfig.json
├── vercel.json
└── vite.config.ts
```

## Next sensible upgrades

- Add a backend and user authentication for cloud sync across devices.
- Expand the lesson and vocabulary catalogue and add an editor/import workflow for content.
- Add richer writing feedback through a secured server-side AI integration.
- Add audio recordings from a pronunciation provider for consistent word-level audio.
- Add a more advanced spaced-repetition algorithm and configurable daily routines.

## Publish with GitHub Pages (separate repository)

This repository includes `.github/workflows/deploy-pages.yml`. After pushing this project to a **new** GitHub repository named `LexiFlow-English-Learning` under your account:

1. Open the repository on GitHub and go to **Settings → Pages**.
2. Under **Build and deployment**, choose **GitHub Actions** as the source.
3. Push to `main` (or run the workflow manually from **Actions → Deploy LexiFlow to GitHub Pages**).
4. When the workflow succeeds, the app will be available at `https://<your-github-username>.github.io/LexiFlow-English-Learning/`.
5. Open that HTTPS URL in Chrome on Android, tap **⋮ → Install app** or **Add to Home screen**.

The Vite build uses the repository subpath only in the GitHub Actions build. Local development and Vercel builds keep the domain-root path.


## Version 1.5.0 update

- Expanded grammar library with additional lessons on past perfect, present perfect continuous, second and third conditionals, conjunctions, and punctuation.
- Reworked daily practice into six categories with five questions each (30 questions total): phrasal verbs, synonyms, antonyms, idioms, sentence arrangement, and paragraph arrangement.
- Added category-level completion indicators and daily answer persistence.
- Improved light-theme writing and card contrast and reduced glass blur on smaller devices to improve scrolling responsiveness.
- Reading passage vocabulary at intermediate and advanced levels is automatically added to the vocabulary library when a passage is submitted; Telugu meanings are shown on vocabulary cards when provided.
