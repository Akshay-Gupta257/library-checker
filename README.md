\# Library Checker

Check a library before you use it. Enter a GitHub repo, npm package and version to see stars, last code update and known security issues.



\## How it works

\- Built with Codex, using Produck's MCP search tool to find the API routes

\- The app calls GitHub and OSV through Produck's REST /call endpoint

\- If Produck hits GitHub's rate limit, it asks GitHub directly



\## Run

PowerShell:

$env:PRODUCK\_API\_KEY = "your-key"

node server.js

Open http://localhost:3000



\## Limitation

It checks only the package and version entered, not every dependency.

