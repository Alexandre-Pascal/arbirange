# ArbiRange — Plan technique maître (Technical Master Plan)

**Version:** 1.0  
**Contexte:** DeFi robo-advisor — Vault on-chain + Bot off-chain + Dashboard (Scaffold-ETH 2, Arbitrum, Uniswap V3).  
**Objectif:** Blueprint exécutable pour un déploiement production avec capital réel.

---

## 1. Vue d’ensemble du système

### 1.1 Architecture des composants

```
┌─────────────────────────────────────────────────────────────────────────────────┐
│                              ARBIRANGE SYSTEM                                     │
├─────────────────────────────────────────────────────────────────────────────────┤
│                                                                                   │
│  ┌──────────────┐    ┌──────────────┐    ┌──────────────┐    ┌──────────────┐   │
│  │   Frontend   │    │     Bot      │    │    Vault     │    │ Infra /      │   │
│  │  (Next.js)   │◄──►│  (Node/TS)   │◄──►│  (Solidity)  │◄──►│   DevOps     │   │
│  │  Dashboard   │    │  Rebalance   │    │  + ERC4626   │    │  CI/CD       │   │
│  └──────┬───────┘    └──────┬───────┘    └──────┬───────┘    └──────────────┘   │
│         │                   │                   │                                 │
│         │                   │                   ▼                                 │
│         │                   │           ┌──────────────┐                         │
│         │                   └──────────►│ Uniswap V3   │                         │
│         │                               │ (Arbitrum)   │                         │
│         │                               └──────────────┘                         │
│         │                                                                         │
│         ▼                   ▼                   ▼                                 │
│  ┌──────────────────────────────────────────────────────────────────────────┐   │
│  │                    Arbitrum One / Arbitrum Sepolia                        │   │
│  └──────────────────────────────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────────────────────────────┘
```

### 1.2 Hypothèses explicites

| # | Hypothèse | Impact |
|---|-----------|--------|
| A1 | Un seul pool Uniswap V3 par vault (une paire token0/token1 + fee tier fixe). | Pas de multi-pool dans un même vault ; simplification du storage et du bot. |
| A2 | Le bot s’exécute sur une VPS dédiée (ou équivalent), pas uniquement en serverless. | Latence et contrôle des clés ; nécessité d’un hardening VPS. |
| A3 | Les dépôts/retraits sont en ERC-20 (ex. USDC/WETH ou paire configurée). | Pas de dépôt en ETH natif dans la première version sauf si explicitement prévu. |
| A4 | Pas de cross-chain ; tout reste sur Arbitrum. | Pas de bridge ni de messaging inter-chaînes. |
| A5 | Le vault est non-custodial pour l’utilisateur : les fonds sont dans le contrat ; le bot ne peut que signer des tx autorisées par le contrat. | Modèle dual-wallet : Operator (bot) + Admin (humain/multisig). |
| A6 | Scaffold-ETH 2 Foundry flavor : déploiement via `packages/foundry`, frontend `packages/nextjs`, bot dans `packages/bot`. | Alignement avec la structure actuelle du repo. |

---

## 2. Composant 1 — Smart Contract (Vault.sol)

### 2.1 Responsabilités

- Détention des actifs (ERC-20) et des positions Uniswap V3 (NFT LP).
- Émission de shares ERC-20 (modèle type ERC-4626).
- Définir qui peut déposer/retirer (utilisateurs) et qui peut exécuter les actions de gestion (Operator = bot).
- Exposer les entrées/sorties pour mint/burn LP (Uniswap V3) via un rôle Operator.
- Gestion des pauses et kill switch (Admin).
- Pas de logique de décision de rebalance : uniquement exécution de paramètres fournis par l’Operator.

### 2.2 Design technique détaillé

#### 2.2.1 Rôles et contrôle d’accès

| Rôle | Responsabilités | Implémentation suggérée |
|------|-----------------|--------------------------|
| **Admin** | Pause, unpause, setOperator, setFeeRecipient, paramètres de sécurité (min/max ticks, limites). | `Ownable` ou `AccessControl` — rôle `DEFAULT_ADMIN_ROLE`. |
| **Operator** | `rebalance(int24 tickLower, int24 tickUpper, uint128 liquidity)`, `collectFees()`, éventuellement `sweep` de tokens non gérés. | Rôle dédié `OPERATOR_ROLE` (EOA ou contract du bot). |
| **User** | `deposit` / `withdraw` / `mint` / `redeem` (ERC-4626). | Pas de rôle particulier ; respect des limites du contrat. |

Modifiers à prévoir :

- `whenNotPaused()` sur deposit/withdraw et sur les fonctions Operator.
- `onlyOperator()` sur `rebalance`, `collectFees`, `sweep`.
- `onlyAdmin()` sur `pause`, `unpause`, `setOperator`, `setFeeRecipient`, `setRebalanceBounds`.

#### 2.2.2 Layout de stockage (ordre Solidity pour upgrades si besoin)

```text
// Slot 0: inherited (Ownable / AccessControl)
// Pause
bool public paused;

// Uniswap V3
IUniswapV3Pool public pool;
INonfungiblePositionManager public positionManager;
uint256 public tokenIdPosition;   // 0 = pas de position

// Tokens
IERC20 public token0;
IERC20 public token1;
uint24 public feeTier;

// Bounds (optionnel, pour limiter les erreurs du bot)
int24 public tickLowerMin;
int24 public tickUpperMax;
int24 public tickLowerMax;
int24 public tickUpperMin;

// Admin / Operator
address public operator;
address public feeRecipient;

// ERC-4626 / shares
IERC20 public asset;              // "underlying" (ex. USDC ou un des deux tokens)
string public name;
string public symbol;
uint8 public decimals;
// + totalAssets, totalSupply, balanceOf (ERC20), allowances
```

- **Convention ERC-4626 (à fixer au déploiement) :**  
  - Option A : `asset = token0` (ex. USDC). `totalAssets()` = balance token0 du vault + valeur en token0 de la position LP (calculée via `liquidity`, `tickLower`/`tickUpper` et prix courant du pool).  
  - Option B : `asset = token1` (ex. WETH). Même idée en token1.  
  - Pour un vault "symétrique", choisir une base (ex. token0) et convertir token1 en équivalent token0 via le prix du pool pour `totalAssets()`.  
  - Dépôts/retraits en `asset` uniquement ; les éventuelles conversions (token1 → token0) pour un withdraw sont gérées soit par un rebalance préalable (Operator), soit par un swap interne (augmente la complexité et le risque).

#### 2.2.3 Événements

- `Deposit(address indexed sender, address indexed owner, uint256 assets, uint256 shares)`
- `Withdraw(address indexed sender, address indexed receiver, address indexed owner, uint256 assets, uint256 shares)`
- `Rebalance(int24 tickLower, int24 tickUpper, uint128 liquidity, uint256 amount0, uint256 amount1)`
- `FeesCollected(uint256 amount0, uint256 amount1)`
- `Paused(address account)`
- `Unpaused(address account)`
- `OperatorSet(address indexed previous, address indexed current)`
- `FeesCollected(uint256 amount0, uint256 amount1)` (si distinct de Rebalance)

#### 2.2.4 Flux de données principaux

1. **Deposit**  
   User approuve `asset` au Vault → `deposit(assets, receiver)` → transferFrom(asset) → mint(shares) → pas de placement automatique en LP ; les fonds restent en asset jusqu’à un `rebalance` (ou un premier "seed" par Operator).

2. **Rebalance (Operator)**  
   Bot appelle `rebalance(tickLower, tickUpper, liquidity)` (et éventuellement amount0/amount1 désirés).  
   - Si une position existe déjà : `decreaseLiquidity` puis `collect` sur le NonfungiblePositionManager, puis soit fermeture soit réutilisation du même `tokenId`.  
   - Ensuite : approve token0/token1 au NonfungiblePositionManager, `mint` ou `increaseLiquidity`.  
   - Mise à jour de `tokenIdPosition` si nouvelle position.  
   - Émettre `Rebalance(...)`.

3. **Withdraw**  
   User appelle `redeem(shares, receiver, owner)` ou `withdraw(assets, receiver, owner)`.  
   Le contrat doit avoir assez d’`asset` (et si besoin convertir de la LP en token en diminuant la liquidité puis en collectant). Si les actifs sont tous en LP, le withdraw peut nécessiter un **rebalance partiel** (diminution de liquidité) exécuté par l’Operator avant, ou une logique interne de "withdraw en deux temps" (request → execution). Pour la v1, on peut imposer que le withdraw ne soit servi qu’à hauteur des actifs déjà en balance (hors LP), et exiger un rebalance préalable pour ramener de la liquidité en asset.

4. **Collect fees**  
   Operator appelle `collectFees()` : `positionManager.collect()` vers le Vault, puis éventuellement transfer au `feeRecipient` ou réinjection en LP (selon spec produit).

### 2.3 Cas limites critiques (Smart Contract)

| Cas | Risque | Mitigation |
|-----|--------|------------|
| Tick range hors limites du pool | Revert ou position inutilisable | Vérifier `tickLower < tickUpper`, et que les ticks sont valides pour le pool (`tickLower >= tickMin`, `tickUpper <= tickMax` du pool). Bounds admin (tickLowerMin/Max, etc.) pour limiter les plages. |
| Slippage sur mint/increaseLiquidity | Perte de valeur | Utiliser `amount0Min`/`amount1Min` dérivés des prix courants avec une marge (ex. 0.5–1 %). Le bot calcule ces min et les passe en paramètre ou le contrat les dérive d’un paramètre `slippageBps`. |
| Position déjà existante et tokenId invalide | Perte de référence | Vérifier `positionManager.ownerOf(tokenId) == address(this)` avant toute opération ; si tokenId == 0, considérer "pas de position". |
| Total assets = 0 au premier deposit | Division par zéro sur conversion shares | Suivre ERC-4626 : premier dépôt = 1:1 assets/shares (ou convention "virtual shares" comme en OpenZeppelin). |
| Reentrancy sur deposit/withdraw/rebalance | Vol ou corruption | Checks-Effects-Interactions ; pas d’external call avant mise à jour d’état. Utiliser ReentrancyGuard sur les entrées utilisateur et Operator. |
| ERC-20 non standard (fee-on-transfer, rebasing) | totalAssets() faux | Déclarer support uniquement pour des tokens standards (USDC, WETH, etc.) ; documenter la liste. |

### 2.4 Scénarios de défaillance et atténuation

- **Operator compromis :** Ne peut pas voler les fonds hors des règles du contrat (ticks, pool). Limiter les dégâts : bounds de ticks stricts, pause par Admin, retrait du rôle Operator.
- **Bug dans la logique de rebalance :** Pause immédiate ; corrections via upgrade (si pattern upgradeable) ou déploiement d’un nouveau vault et migration (hors scope v1).
- **Pool Uniswap délisté ou modifié :** Le contrat reste déterministe ; Admin peut décider de ne plus faire de rebalance et de ramener toute la liquidité en asset (via rebalances successifs) puis migration manuelle.

---

## 3. Composant 2 — Intégration Uniswap V3

### 3.1 Responsabilités

- Utiliser le **NonfungiblePositionManager** (Uniswap V3) sur Arbitrum pour mint/increase/decrease/collect.
- Choisir le fee tier (0.01 %, 0.05 %, 0.30 %) selon la paire et la volatilité.
- Calcul des ticks et de la liquidité (formules Uniswap V3) pour les appels du Vault.

### 3.2 Adresses Arbitrum (référence)

- **Uniswap V3 Factory:** `0x1F98431c8aD98523631AE4a59f267346ea31F984`
- **NonfungiblePositionManager:** `0xC36442b4a4522E871399CD717aBDD847Ab11FE88`
- **SwapRouter (si besoin de swap avant/après):** `0xE592427A0AEce92De3Edee1F18E0157C05861564`

### 3.3 Tick math et liquidité

- **Price → Tick :**  
  \( \text{price} = 1.0001^{\text{tick}} \)  
  Donc \( \text{tick} = \lfloor \log_{1.0001}(\text{price}) \rfloor \).  
  Dépend de quelle token est token0 (ordre dans le pool).
- **Liquidité \( L \):**  
  Pour une position [tickLower, tickUpper] et des montants amount0, amount1, utiliser les formules du White Paper V3 (liquidity from amounts). Le SDK `@uniswap/v3-sdk` expose `Position.fromAmounts()` (ou équivalent) : le bot utilisera le SDK pour calculer `liquidity` et les amount0/amount1 à passer au contrat.
- **Fee tiers:**  
  - 0.01 % : paires très stables (ex. USDC/USDT).  
  - 0.05 % : paires courantes (ex. ETH/USDC).  
  - 0.30 % : paires plus volatiles.  
  Un vault = un fee tier fixe (configuré au déploiement).

### 3.4 Flux de position (côté contrat)

1. **Création de position :**  
   `positionManager.mint(params)` avec `params.token0`, `params.token1`, `params.fee`, `params.tickLower`, `params.tickUpper`, `params.amount0Desired`, `params.amount1Desired`, `params.amount0Min`, `params.amount1Min`, `params.recipient = address(this)`, `params.deadline`.
2. **Augmentation :**  
   `positionManager.increaseLiquidity(increaseParams)` avec `tokenId`, amount0/amount1 et min.
3. **Diminution :**  
   `positionManager.decreaseLiquidity(decreaseParams)` puis `positionManager.collect(collectParams)` pour récupérer token0/token1.
4. **Fermeture complète :**  
   decreaseLiquidity à 100 %, collect, puis le contrat peut brûler le NFT si souhaité (`positionManager.burn(tokenId)`).

### 3.5 Edge cases

- **Tick spacing :** Les ticks doivent être des multiples du `tickSpacing` du pool (dépend du fee tier). Le bot doit arrondir tickLower/tickUpper au tickSpacing.
- **Montants min :** Toujours passer amount0Min/amount1Min pour éviter le sandwich (le bot les calcule avec slippage, ex. 0.5 %).
- **Dust :** Après decreaseLiquidity, des wei peuvent rester dans la position ; un `collect` avec amount0Max/amount1Max = type(uint128).max récupère tout.

---

## 4. Composant 3 — Bot (Off-chain)

### 4.1 Responsabilités

- Lire l’état du Vault et du pool Uniswap V3 (balances, position, prix courant, tick).
- Décider si un rebalance est profitable (modèle de rentabilité + seuils).
- Estimer le gas et vérifier que le rebalance reste rentable après coût gas.
- Envoyer les transactions `rebalance(...)` et `collectFees()` en tant qu’Operator (wallet dédiée).
- Respecter les règles de kill switch (pause, limites, pas de tx si marché anormal).

### 4.2 Modèle de rentabilité

- **Revenus attendus :**  
  - Fees Uniswap V3 accumulées dans la position (collect).  
  - Réduction d’impermanent loss ou recentrage de la range par rapport au prix actuel (objectif : garder le prix dans la range le plus longtemps possible).
- **Coûts :**  
  - Gas (estimation en ETH puis conversion en USD ou en unité d’asset).  
  - Slippage implicite (écart amount0Min/amount1Min par rapport au spot).
- **Condition de déclenchement (exemple) :**  
  - `expectedFeesOrBenefit > gasCostInBaseAsset + slippageBuffer`  
  - ET prix actuel hors range (ou proche des bords) → recentrage profitable.  
  - ET pas de pause, pas de dépassement des bounds Admin.

Formule concrète (à calibrer) :

- `netBenefit = (feesAccrued + valueOfRecentering) - (gasCost + slippageCost)`  
- Seuil : `netBenefit > MIN_REBALANCE_PROFIT_USD` (ex. 5–20 USD) et `netBenefit / gasCost > MIN_PROFIT_RATIO` (ex. 2x).

### 4.3 Estimation du gas

- Utiliser `publicClient.estimateContractGas` (viem) pour l’appel `rebalance(...)` avec les paramètres candidats.
- Récupérer le prix du gas (ex. `getGasPrice` ou `getFeeHistory`) et calculer `gasCostWei = gasLimit * gasPrice` (avec buffer 10–20 %).
- Convertir en USD ou en `asset` via un prix (oracle interne ou API) pour comparer au `netBenefit`.

### 4.4 Seuils de rebalance

- **Tick / price :**  
  - Rebalance si `currentTick` hors de [tickLower, tickUpper] (position "hors range") ou si proche d’une borne (ex. à moins de 5 % de la range).  
- **Temps :**  
  - Cooldown minimum entre deux rebalances (ex. 1 bloc ou 12 secondes sur Arbitrum) pour éviter spam et surcoût gas.
- **Taille :**  
  - Ne pas rebalance si la position est trop petite (coût gas > valeur de la position) : seuil minimal en TVL ou en liquidité.

### 4.5 Kill switch (règles d’arrêt)

- Ne jamais envoyer de tx si :  
  - `vault.paused() == true`.  
  - Le contrat a révoqué le rôle Operator.  
  - Prix ou spread anormal (ex. écart > X % par rapport à une référence CEX ou autre oracle).  
  - Gas price > seuil max (ex. 2x la médiane des 10 derniers blocs).  
- Option : mode "dry-run" où le bot logue les décisions sans envoyer de tx (variable d’env `DRY_RUN=true`).

### 4.6 Flux de données (Bot)

1. Polling (ex. toutes les 12–30 s) : lire `vault.tokenIdPosition()`, `pool.slot0()`, `vault.totalAssets()`, `positionManager.positions(tokenId)`.
2. Calcul du tick actuel et des amounts dans la position ; estimation des fees non collectées (via `pool.liquidity()` et formules ou sous-graph).
3. Calcul des nouveaux tickLower/tickUpper (stratégie : centrer sur le prix actuel avec une largeur de range configurable).
4. Calcul de la liquidité cible (amount0, amount1 disponibles dans le vault + position actuelle).
5. Simulation : `netBenefit`, `gasCost`, comparaison aux seuils.
6. Si OK : construire et signer la tx `rebalance(tickLower, tickUpper, liquidity)` (avec amount0Min/amount1Min dérivés dans le contrat ou passés en paramètre si le contrat le permet).
7. Envoyer la tx ; surveiller la réception et les events `Rebalance`.

### 4.7 Dépendances techniques

- **packages/bot :** viem (RPC, wallet, estimation gas), @uniswap/v3-sdk (tick, Position, price), dotenv (config). Pas d’autres dépendances externes non justifiées.

---

## 5. Composant 4 — Frontend (Dashboard)

### 5.1 Responsabilités

- Afficher TVL, prix du pool, position actuelle (tick range, liquidité), historique des rebalances (events).
- Connexion wallet (RainbowKit/Wagmi) ; dépôt / retrait (ERC-4626) via `useScaffoldWriteContract` / `useScaffoldReadContract`.
- Affichage des rôles (Admin / Operator) et statut pause pour les admins.
- Pas de logique métier de rebalance ; lecture seule pour la stratégie.

### 5.2 Design technique

- **Hooks SE-2 :** `useScaffoldReadContract` (Vault : totalAssets, balanceOf, paused, tokenIdPosition, pool, operator) ; `useScaffoldEventHistory` pour `Rebalance`, `Deposit`, `Withdraw`.
- **Réseau :** Cible Arbitrum (et Arbitrum Sepolia en test). Adapter `scaffold.config.ts` : `targetNetworks` incluant `chains.arbitrum` et `chains.arbitrumSepolia` selon l’environnement.
- **Données Uniswap :** Lire le pool (slot0, liquidity) via des appels read vers les contrats Uniswap ou un sous-graph si besoin (optionnel pour v1).

### 5.3 Cas limites

- Pas de wallet connecté : afficher "Connect wallet" et pas d’appels write.
- Réseau incorrect : afficher un bandeau "Switch to Arbitrum" (RainbowKit gère le switch).
- Données manquantes (RPC lent) : états loading/error dans les hooks ; pas de crash.

---

## 6. Composant 5 — Infrastructure et DevOps

### 6.1 Cycle de vie des environnements

| Stage | Environnement | Objectif de validation |
|-------|----------------|-------------------------|
| **Local fork** | Anvil fork Arbitrum (ou Arbitrum Sepolia) | Tests d’intégration contrat + bot : déploiement Vault, dépôt, rebalance simulé, withdraw. Pas de coût gas réel. |
| **Arbitrum Sepolia** | Testnet public | Déploiement réel ; bot avec wallet testnet ; vérification end-to-end (deposit → rebalance → collect → withdraw). Vérifier gas et événements sur block explorer. |
| **Arbitrum One** | Mainnet | Déploiement production ; capital réel ; monitoring et alertes actifs. |

### 6.2 CI/CD (GitHub Actions)

- **On push/PR (main ou develop) :**  
  - `yarn compile` (Foundry).  
  - `yarn foundry:test` (tests unitaires et d’intégration Foundry).  
  - `yarn next:build` (build Next.js).  
  - Lint/format (ex. `yarn lint`, `yarn format`).
- **Deploy contracts :**  
  - Workflow manuel ou sur tag (ex. `v1.0.0`) : `yarn deploy --network arbitrumSepolia` ou `--network arbitrum`.  
  - Stocker les adresses déployées (artefact ou GitHub env) pour le frontend et le bot.
- **Deploy frontend :**  
  - Vercel (ex. `yarn vercel:yolo --prod`) sur merge main, ou déploiement VPS si hébergement custom.  
  - Variables d’environnement : `NEXT_PUBLIC_ALCHEMY_API_KEY`, chaîne cible, adresse du Vault.
- **Bot :**  
  - Pas de déploiement automatique du bot avec des clés mainnet ; déploiement manuel ou via pipeline séparé avec secrets (Operator key) sur une VPS désignée.

### 6.3 VPS (hébergement du bot)

- **Hardening :**  
  - Utilisateur non-root pour l’exécution du bot.  
  - Clés SSH uniquement (désactiver mot de passe).  
  - Firewall (ufw) : ports 22 (SSH), 80/443 si API de health check ; rien d’autre exposé.  
  - Mise à jour automatique de sécurité (unattended-upgrades).  
  - Variables d’environnement (RPC URL, clé Operator) dans des fichiers protégés (chmod 600) ou gestionnaire de secrets (ex. HashiCorp Vault), jamais en clair dans le code.
- **Process :**  
  - Process manager (systemd ou PM2) pour redémarrage du bot en cas de crash ; logs vers fichier ou stdout pour agrégation.

### 6.4 Monitoring et logging

- **Logging :**  
  - Bot : logs structurés (JSON) avec timestamp, action (poll, rebalance_submit, rebalance_success/fail), gasUsed, blockNumber, erreur éventuelle.  
  - Rotation des logs (logrotate) pour éviter saturation disque.
- **Monitoring :**  
  - Health check : endpoint HTTP (optionnel) qui renvoie OK si le bot a réussi au moins un cycle de polling dans les N dernières minutes.  
  - Alertes (ex. Telegram/Discord ou PagerDuty) si : 3 rebalances consécutifs en échec, pause du contrat détectée, balance Operator en ETH < seuil (risque de ne plus pouvoir payer le gas).  
  - Dashboard optionnel : Grafana + Prometheus (compteurs de rebalances, gas utilisé, TVL lu depuis le contrat).

---

## 7. Modèle de sécurité dual-wallet

### 7.1 Rôles

- **Admin wallet (cold ou multisig) :**  
  - Pause / unpause, setOperator, setFeeRecipient, modification des bounds.  
  - Clé hors de la VPS du bot ; pas utilisée pour des tx fréquentes.
- **Operator wallet (hot, sur VPS) :**  
  - Uniquement les appels `rebalance` et `collectFees` (et sweep si défini).  
  - Stocke le minimum d’ETH nécessaire pour le gas (recharge manuelle ou script sécurisé).  
  - Pas d’accès aux fonds du vault : le vault détient les tokens et les NFT ; l’Operator ne peut que déplacer la liquidité selon les paramètres autorisés par le contrat.

### 7.2 Atténuation

- Limiter les montants ou la fréquence côté contrat (bounds, cooldown) pour réduire la surface d’attaque si l’Operator est compromise.
- Alerting si le nombre de tx signées par l’Operator dépasse un seuil sur une fenêtre courte (possible abus).

---

## 8. Matrice de risques

| Catégorie | Risque | Probabilité | Impact | Mitigation |
|-----------|--------|-------------|--------|------------|
| **Technique** | RPC Arbitrum indisponible ou lent | Moyenne | Moyen | Plusieurs RPC (fallback Alchemy + public), retry avec backoff ; pause du bot si trop d’échecs. |
| **Technique** | Bot crash ou OOM | Faible | Moyen | Process manager (systemd/PM2), restart automatique ; alerting sur health check. |
| **Technique** | Gas spike sur Arbitrum | Faible | Faible | Seuil max gas dans le bot (kill switch) ; pas de rebalance si gas > seuil. |
| **Marché** | Prix hors range prolongé (IL) | Moyenne | Élevé | Stratégie de range adaptée (largeur, recentrage) ; documentation du risque pour les utilisateurs. |
| **Marché** | Liquidité pool insuffisante / slippage élevé | Faible | Moyen | amount0Min/amount1Min ; limite de TVL par vault ou par rebalance. |
| **Smart contract** | Bug dans la logique de shares (ERC-4626) | Faible | Élevé | Tests unitaires et fuzz ; audit externe avant mainnet. |
| **Smart contract** | Vulnérabilité dans l’intégration Uniswap (mint/collect) | Faible | Élevé | Vérification des paramètres (ticks, amounts) ; tests sur fork. |
| **Smart contract** | Reentrancy ou front-running | Faible | Élevé | ReentrancyGuard ; slippage ; pas de logique sensible après un call externe sans effet de bord sécurisé. |
| **Opérationnel** | Clé Operator compromise | Faible | Moyen | Pas d’accès aux fonds utilisateurs ; bounds stricts ; révoquer Operator et pause immédiate. |
| **Opérationnel** | Erreur de configuration (mauvais pool, wrong chain) | Moyenne | Élevé | Checklist de déploiement ; tests sur Sepolia ; vérification des adresses (pool, positionManager) en déploiement. |
| **Opérationnel** | Perte de clé Admin | Faible | Critique | Utiliser multisig pour Admin ; pas de single EOA critique. |

---

## 9. Synthèse des livrables par composant

| Composant | Livrables concrets |
|-----------|--------------------|
| **Smart Contract** | `Vault.sol` (roles, pause, ERC-4626, rebalance/collect via Operator), interfaces Uniswap V3, tests Foundry, script de déploiement Foundry. |
| **Uniswap V3** | Intégration dans Vault (NonfungiblePositionManager), choix du fee tier et formules de tick/liquidité documentées ; usage du SDK dans le bot. |
| **Bot** | Service Node/TS dans `packages/bot` : boucle de décision (profitabilité, gas, seuils), construction des tx rebalance/collect, kill switch, config (env) par réseau. |
| **Frontend** | Pages dashboard (TVL, position, events), dépôt/retrait via hooks SE-2, support Arbitrum/Arbitrum Sepolia dans scaffold.config. |
| **Infrastructure** | GitHub Actions (compile, test, deploy), doc de déploiement VPS et hardening, logging structuré et alertes (Telegram/Discord ou équivalent). |

---

## 10. Diagrammes ASCII supplémentaires

### 10.1 Flux Rebalance (séquence)

```
Bot                    Vault                    NonfungiblePositionManager    Pool
 │                        │                                    │                │
 │  rebalance(tL,tU,L)    │                                    │                │
 │──────────────────────►│                                    │                │
 │                        │  decreaseLiquidity (if any)        │                │
 │                        │───────────────────────────────────►│                │
 │                        │  collect()                          │                │
 │                        │───────────────────────────────────►│                │
 │                        │  mint() or increaseLiquidity()      │                │
 │                        │───────────────────────────────────►│                │
 │                        │  (pool swap if needed)              │                │
 │                        │                        ────────────│───────────────►│
 │                        │  Rebalance(tL,tU,L,...)             │                │
 │  ◄────────────────────│  (event)                             │                │
 │                        │                                    │                │
```

### 10.2 Dual-wallet et permissions

```
                    ┌─────────────────────────────────────┐
                    │              Vault.sol               │
                    │  - Holds: token0, token1, NFT LP    │
                    │  - onlyOperator: rebalance, collect │
                    │  - onlyAdmin: pause, setOperator     │
                    └─────────────────────────────────────┘
                         │                    ▲
                         │ rebalance/collect   │ pause/setOperator
                         ▼                    │
                    ┌──────────┐        ┌──────────┐
                    │ Operator │        │  Admin   │
                    │ (hot VPS)│        │(cold/msig)│
                    └──────────┘        └──────────┘
```

---

### 10.3 Ordre d’implémentation recommandé

1. **Phase 1 — Contrats et tests**  
   Déployer sur fork Anvil (Arbitrum) : Vault.sol avec rôles, pause, intégration NonfungiblePositionManager (mint/decrease/collect), ERC-4626 (asset = token0 ou token1). Tests Foundry : deposit, rebalance, collect, withdraw, pause, bounds.

2. **Phase 2 — Bot**  
   Implémenter dans `packages/bot` : lecture état (viem + @uniswap/v3-sdk), calcul tick/liquidité, modèle de profitabilité et seuils, estimation gas, kill switch, envoi `rebalance`/`collectFees`. Tester contre le fork puis contre Arbitrum Sepolia.

3. **Phase 3 — Frontend**  
   Dashboard (TVL, position, events), dépôt/retrait avec hooks SE-2, configuration `targetNetworks` pour Arbitrum Sepolia puis Arbitrum One.

4. **Phase 4 — Infra**  
   GitHub Actions (compile, test, deploy), déploiement VPS du bot (hardening, secrets), logging et alertes. Checklist de déploiement mainnet (adresses, multisig Admin, plafond TVL initial).

5. **Phase 5 — Production**  
   Déploiement Arbitrum One, capital limité au départ, monitoring actif, procédure de pause et de révocation Operator documentée.

---

### 10.4 Vérification des contrats (Etherscan)

- Dans `packages/foundry/foundry.toml`, ajouter les clés Etherscan pour Arbitrum et Arbitrum Sepolia (ex. `arbitrum = { key = "${ETHERSCAN_API_KEY}" }`, `arbitrumSepolia = { key = "${ETHERSCAN_API_KEY}" }`).
- Après déploiement : `yarn verify --network arbitrum` (ou `arbitrumSepolia`) pour publier les sources et permettre la lecture des fonctions/events sur l’explorer.

---

*Document généré pour le projet ArbiRange — à utiliser comme référence unique pour l’implémentation et les revues de sécurité.*
