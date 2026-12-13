# Commonplace Timeline

A simple, personal relative timeline for recording moments in history. Built with plain HTML, CSS, and JavaScript and stored locally in the browser.

## Run locally

```sh
python3 -m http.server 4173
```

Open `http://localhost:4173`.

## Host on Cloudflare Pages

1. Push this repository to GitHub.
2. In Cloudflare Dashboard, open **Workers & Pages → Create → Pages**.
3. Connect the GitHub repository.
4. Use these build settings:
   - Framework preset: **None**
   - Build command: leave blank
   - Build output directory: `/`

## GitHub Pages

This repository can also be hosted with GitHub Pages by selecting **Deploy from a branch** and choosing the repository's `main` branch and `/ (root)` folder.
