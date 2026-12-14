# Copilot Instructions

- [x] Clarify Project Requirements
- [x] Scaffold the Project
- [x] Customize the Project
- [x] Compile the Project
- [x] Create and Run Task
- [x] Launch the Project
- [x] Ensure Documentation is Complete

## Project

A static, local-first personal history timeline built with plain HTML, CSS, and JavaScript. Events persist in Cloudflare D1 and the app is deployed through Cloudflare Pages.

## Guidelines

- Keep the implementation dependency-free.
- Preserve responsive behavior and keyboard accessibility.
- Do not add a framework or backend database service beyond Cloudflare D1 and Pages Functions.
- After changes, run appropriate checks, commit and push to `main`, and ensure the production site is deployed. The pre-commit hook refreshes the footer timestamp. Apply pending D1 migrations before deploying; verify the live build. If automatic deployment is not configured or fails, deploy with Wrangler and report any blocker.
