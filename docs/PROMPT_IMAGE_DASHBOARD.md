# Prompt pour générer une image du dashboard ArbiRange

Copie-colle le texte ci-dessous (en anglais pour de meilleurs résultats avec les générateurs d’images) dans Midjourney, DALL·E, Ideogram, Stable Diffusion, etc.

---

## Version courte (idéale pour Midjourney / contraintes de longueur)

```
Modern DeFi web dashboard UI mockup, single page. Top: title "ArbiRange Vault", subtitle with network name and contract address. Two side-by-side cards: left "TVL & Position" with lines Total assets, Idle (withdrawable), Position NFT id, Paused, Operator address; right "Your position" with Your shares, Your asset balance, Deposit input field with Approve and Deposit buttons, Withdraw input with Withdraw button. Below: Admin card with Pause and Unpause buttons; then "Recent events" table with columns Event and Details (Rebalance, Deposit, Withdraw rows). Clean, professional, dark or light theme, crypto dashboard style, desktop browser window, high fidelity UI, no blur.
```

---

## Version détaillée (pour plus de précision)

```
Generate a realistic, high-fidelity mockup of a DeFi web application dashboard.

Layout (single scrollable page, desktop view):
- Header: Large title "ArbiRange Vault". Below it, a small line of text: "Network: [network name] · Vault: 0x…" (short Ethereum-style address).
- Main content in a centered container, max width, padding:
  - First row: two cards side by side (equal width).
    - Left card, title "TVL & Position": list of key-value lines — "Total assets: X.XX", "Idle (withdrawable): X.XX", "Position NFT id: 0 or 1", "Paused: No", "Operator: 0x…" (with a small blockie or address pill). Card has subtle shadow, rounded corners.
    - Right card, title "Your position": "Your shares: X.XX", "Your asset balance: X.XX"; then a form label "Deposit (asset units)" with a text input and two buttons "Approve asset" (outline) and "Deposit" (primary); below, "Withdraw (asset units)" with input and "Withdraw" button; small hint text "Withdraw is limited to idle balance."
  - Second row: one full-width card, title "Admin", short description "Pause / unpause (admin only).", two small buttons: "Pause" (warning/orange) and "Unpause" (green).
  - Third row: one full-width card, title "Recent events", a simple table with two columns "Event" and "Details", a few rows like "Rebalance | tickLower=… tickUpper=…", "Deposit | assets=… shares=…", "Withdraw | assets=… shares=…".

Style: Clean, modern SaaS or crypto dashboard. Use either a dark theme (dark background, light text, accent color for buttons) or a light theme (white/light gray background). Typography clear and readable. No blur, no fantasy elements; it should look like a real web app (Next.js / Tailwind / DaisyUI style). Optional: browser chrome (URL bar showing localhost:3000/vault or app.arbirange.xyz) to reinforce "dashboard in a browser".
```

---

## Conseils d’usage

- **Midjourney** : privilégie la version courte ; ajoute en fin `--style raw` ou `--v 6` pour un rendu plus fidèle. Tu peux préciser `light mode` ou `dark mode` si tu veux un thème précis.
- **DALL·E / ChatGPT** : la version détaillée donne de bons résultats ; tu peux ajouter « in the style of a Figma or Tailwind UI screenshot » pour un rendu plus interface.
- **Ideogram** : supporte bien le texte dans l’image ; tu peux garder la version détaillée pour que les libellés (TVL, Deposit, etc.) soient lisibles.
- Si l’IA invente des éléments (graphiques, logos), tu peux préciser : « No charts, no logos, only the cards and form elements described above. »
