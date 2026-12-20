# Bibliotheques tierces du site

## mermaid.min.js

- Projet : Mermaid (https://mermaid.js.org), licence MIT, version **11.4.1**, build `dist/mermaid.min.js` (autonome, sans fichier annexe).
- Source : `https://cdn.jsdelivr.net/npm/mermaid@11.4.1/dist/mermaid.min.js` (telecharge une fois, puis servi par le site).
- Somme SHA-384 (SRI) : `sha384-rbtjAdnIQE/aQJGEgXrVUlMibdfTSa4PQju4HDhN3sR2PmaKFzhEafuePsl9H/9I`, reprise dans `../diagrammes.js`. Le test `tests/static.test.mjs` echoue si le fichier et cette somme divergent.
- Le fichier est declare binaire dans `.gitattributes` : ne jamais le reformater.

Mise a jour : telecharger la nouvelle version au meme endroit, recalculer la somme
(`node -e "console.log('sha384-'+require('crypto').createHash('sha384').update(require('fs').readFileSync('mermaid.min.js')).digest('base64'))"`),
la reporter dans `diagrammes.js`, puis verifier les diagrammes du site.
