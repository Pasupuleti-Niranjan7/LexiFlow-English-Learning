# LexiFlow deployment notes

## GitHub Pages

A GitHub Actions workflow is included at `.github/workflows/deploy-pages.yml`. Create a **new** repository named `LexiFlow-English-Learning`, push this folder to its `main` branch, and set **Settings → Pages → Build and deployment → Source** to **GitHub Actions**. The workflow builds the Vite app with the correct repository base path and publishes `dist/`.

Expected URL: `https://<github-username>.github.io/LexiFlow-English-Learning/`.

## Vercel

`vercel.json` contains the standard Vite build settings. Import the new GitHub repository into a **new Vercel project**; do not select or overwrite any existing project. Build command: `npm run build`; output directory: `dist`.

## Android

See the Android APK instructions in `README.md`. A debug APK requires Android Studio, Android SDK and Gradle on the build computer.
