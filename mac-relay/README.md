# Relais Claude Code (Mac mini)

L'app essaie d'abord Claude Code sur le Mac mini, puis l'API Claude si le Mac ne répond pas
en 2,5 secondes, puis des règles sans IA. Ce dossier contient le relais à installer sur le Mac.

## Comment ça marche

- `relay.mjs` écoute seulement sur `127.0.0.1:8787` et lance `claude -p` sans aucun outil,
  dans un dossier vide, pour chaque demande de l'app. Il utilise l'abonnement Claude
  (jeton `claude setup-token`) et jamais une clé API.
- Un tunnel Tailscale Funnel donne au Mac une adresse https publique et fixe, sans ouvrir de port.
- Chaque demande doit porter le secret `RELAY_SECRET`, sinon le relais répond 401.
- Le relais tourne en tâche de fond (launchd) et redémarre avec le Mac.

## Installation

1. Installer Node.js et Claude Code sur le Mac, puis lancer `claude setup-token` et copier le jeton.
2. `bash mac-relay/install.sh` : colle le jeton quand il le demande. Le secret du relais est
   copié dans le presse-papiers à la fin.
3. Tailscale : installer l'app, se connecter, puis `tailscale funnel --bg 8787`.
   L'adresse affichée (`https://<mac>.<tailnet>.ts.net`) est l'adresse du relais.
4. Dans Vercel (Settings > Environment Variables, Production) :
   - `CLAUDE_CODE_RELAY_URL` = l'adresse Tailscale
   - `CLAUDE_CODE_RELAY_SECRET` = le secret copié
   puis redéployer.
5. Vérifier : `https://tda-fighter.vercel.app/api/chat` doit afficher `{"claudeCode":"joignable"}`.

Chaque réponse de l'IA porte l'en-tête `X-AI-Source` (`claude-code` ou `api`).
Journal du relais : `~/Library/Logs/tdaf-relay.log`.

## Règles d'usage

Le jeton de l'abonnement ne sert qu'à l'usage personnel de Steeven. Si l'app est ouverte
à d'autres personnes, il faut retirer le relais et rester sur la clé API (règles d'Anthropic).
