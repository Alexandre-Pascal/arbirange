# ArbiRange — Récapitulatif objectif et avancement

**Dernière mise à jour :** février 2025  

Ce document résume l’objectif du projet et l’état d’avancement de chaque composant. Pour le détail technique, voir `docs/ARBIRANGE_TECHNICAL_MASTER_PLAN.md`.

---

## 1. Objectif du projet

**ArbiRange** est un **robo-advisor DeFi** qui gère automatiquement une position de liquidité Uniswap V3 sur Arbitrum au nom des déposants.

### En une phrase

Les utilisateurs déposent un actif (ex. USDC) dans un **Vault** ; un **bot** place et recentre régulièrement ces fonds dans une position LP Uniswap V3 (range) pour capter des frais et optimiser l’exposition au prix ; les utilisateurs peuvent retirer selon la valeur de leur part (shares ERC-4626).

### Objectifs concrets

| Objectif | Description |
|--------|-------------|
| **Vault non-custodial** | Les fonds restent dans un contrat on-chain. Le bot ne fait qu’exécuter des appels autorisés (rebalance, collecte de frais). |
| **ERC-4626** | Dépôts/retraits en « asset » (token0), émission de shares ; `totalAssets()` = idle + valeur de la position LP en token0. |
| **Rebalance automatisé** | Un bot (off-chain) lit l’état du Vault et du pool, décide quand recentrer la range (tick hors range ou proche du bord), et appelle `Vault.rebalance(tickLower, tickUpper, …)`. |
| **Séparation des rôles** | **Admin** (pause, operator, fee recipient, bounds) ; **Operator** (bot) : rebalance, collectFees ; **Utilisateurs** : deposit, withdraw, redeem. |
| **Cible production** | Arbitrum One, avec déploiement testnet (Arbitrum Sepolia) et checklist/procédures (pause, rotation Operator). |

### Ce que le projet ne fait pas (v1)

- Pas de dépôt en ETH natif (uniquement ERC-20).
- Pas de cross-chain (tout sur Arbitrum).
- Retrait limité à l’**idle** (token0 disponible) ; pour retirer plus, un rebalance doit d’abord ramener de la liquidité en token0.

---

## 2. Architecture en bref

```
┌─────────────────┐     ┌─────────────────┐     ┌─────────────────┐
│   Dashboard     │     │   Bot           │     │   Vault        │
│   (Next.js)     │◄───►│   (Node/TS)     │◄───►│   (Solidity)   │
│   /vault        │     │   rebalance     │     │   ERC-4626 +   │
└────────┬────────┘     └────────┬────────┘     │   LP Uniswap V3│
         │                        │              └────────┬────────┘
         │                        │                       │
         │                        └──────────────────────┼──────────► Uniswap V3
         │                                                 │           (Pool + NFT Position Manager)
         └────────────────────────────────────────────────┴──────────► Arbitrum
```

- **packages/nextjs** : frontend (dashboard Vault, dépôt/retrait, infos position, pause).
- **packages/bot** : boucle qui lit Vault + pool + position, décide rebalance ou skip, envoie `rebalance()` si profitable et kill-switch OK.
- **packages/foundry** : contrat `Vault.sol`, interfaces, libs (TickMath, LiquidityAmounts), scripts de déploiement, tests et mocks (MockERC20, MockPool, MockPositionManager) pour le local.

---

## 3. Avancement par phase

Le plan d’implémentation est décrit en 5 phases dans le plan technique. État actuel :

---

### Phase 1 — Contrats et tests

| Élément | Statut | Détail |
|--------|--------|--------|
| **Vault.sol** | ✅ Fait | ERC-4626 (asset = token0), rôles (AccessControl), pause, `deposit` / `withdraw` / `redeem`, `totalAssets` (idle + valeur LP), `idleAssetBalance`, `maxWithdraw` / `maxRedeem`, bounds ticks. |
| **Rebalance** | ✅ Fait | Decrease + collect + burn de l’ancienne position, puis mint d’une nouvelle avec tout l’idle (tickLower/tickUpper fournis par le bot). |
| **collectFees** | ✅ Fait | Collecte des frais de la position vers le Vault, envoi au `feeRecipient` si configuré. |
| **Interfaces / libs** | ✅ Fait | `INonfungiblePositionManagerMinimal`, TickMath, LiquidityAmounts, FullMath, FixedPoint96. |
| **Script de déploiement** | ✅ Fait | `DeployVault.s.sol` : en local (chainId 31337) déploie mocks (MockERC20 x2, MockPool, MockPositionManager) + Vault ; en testnet/mainnet utilise des adresses env (pool, position manager, token0, token1). |
| **Tests Foundry** | ✅ Fait | `Vault.t.sol` avec mocks : deposit, rebalance, withdraw/redeem, pause, bounds. |
| **Mocks pour local** | ✅ Fait | MockERC20 (mint), MockPool (slot0/tickSpacing), MockPositionManager (mint/decreaseLiquidity/collect/burn). |

**Phase 1 : terminée.** Le Vault est déployable en local (Anvil) et testable avec les mocks.

---

### Phase 2 — Bot

| Élément | Statut | Détail |
|--------|--------|--------|
| **Config** | ✅ Fait | Chargement depuis `.env` (chainId, RPC, adresses Vault/pool/position manager, clé Operator, dryRun, pollIntervalMs, rangeWidthPercent, maxGasPriceGwei, cooldownBlocks, etc.). |
| **Reader** | ✅ Fait | Lecture Vault (tokenIdPosition, totalAssets, paused, operator, pool), pool (slot0, liquidity, tickSpacing), position (tickLower, tickUpper, liquidity). Sur chainId 31337 : appels `readContract` en parallèle (pas de multicall) ; sinon multicall. |
| **Strategy** | ✅ Fait | `computeRangeTicks` : range centrée sur le tick actuel du pool, largeur configurable (rangeWidthPercent), ticks alignés au tickSpacing. |
| **Profitability** | ✅ Fait | Rebalance si : pas de position ou liquidité nulle, ou tick hors range, ou proche du bord (10 %) ; skip si gas trop élevé ou pas d’assets. |
| **Kill switch** | ✅ Fait | Pas de tx si dryRun, vault en pause, ou adresse du bot ≠ operator. |
| **Runner** | ✅ Fait | Boucle infinie : `runCycle` (read state → profitability → kill switch → si OK appel `Vault.rebalance(tickLower, tickUpper, 0, 0, 0)`), puis attente `pollIntervalMs`. Support chainId 31337, 42161, 421614. |
| **Commentaires / doc** | ✅ Fait | Commentaires en anglais dans tous les fichiers du bot. |

**Phase 2 : terminée.** Le bot tourne en local contre le Vault déployé avec mocks (dépôt → rebalance → position NFT créée).

---

### Phase 3 — Frontend (dashboard)

| Élément | Statut | Détail |
|--------|--------|--------|
| **Page /vault** | ✅ Fait | TVL (totalAssets), idle (withdrawable), position NFT id, état pause, réseau, adresse du Vault. |
| **Deposit** | ✅ Fait | Approve token0 + `deposit` via hooks SE-2, désactivation si montant > balance. |
| **Withdraw / redeem** | ✅ Fait | Retrait limité à l’idle (maxWithdraw / maxRedeem). |
| **Pause / Unpause** | ✅ Fait | Boutons pour Admin (pause/unpause). |
| **Events** | ✅ Fait | Affichage des événements récents (Deposit, Withdraw, Rebalance, etc.) via `useVaultRecentEvents` (getLogs sur les derniers blocs, chainId 31337). |
| **Gestion erreurs / UX** | ✅ Fait | Alerte « Data not loading » avec étapes, désactivation des boutons si pas connecté ou données manquantes. |

**Phase 3 : terminée.** Le dashboard permet de déposer, voir l’état du Vault et la position, et retirer (dans la limite de l’idle).

---

### Phase 4 — Infra / CI-CD

| Élément | Statut | Détail |
|--------|--------|--------|
| **CI (lint, build)** | ✅ Fait | Workflow GitHub Actions (ex. `ci.yml`) : lint Next.js + Foundry, build frontend, tests Foundry. |
| **Deploy contracts** | ✅ Fait | Workflow (ex. `deploy-contracts.yml`) pour déploiement des contrats (réseau selon config). |
| **Documentation déploiement bot** | ✅ Fait | `docs/DEPLOY_BOT.md` : VPS, durcissement, utilisateur dédié, SSH, pare-feu, secrets, systemd ou PM2, logs, alertes. |
| **Checklist mainnet** | ✅ Fait | `docs/PRODUCTION_CHECKLIST.md` : Admin multisig, Operator EOA, adresses, Etherscan, TVL initial, procédures pause et rotation Operator. |

**Phase 4 : terminée.** CI/CD et docs opérationnelles pour déploiement et production.

---

### Phase 5 — Production (Arbitrum One)

| Élément | Statut | Détail |
|--------|--------|--------|
| **Réseau Arbitrum (config)** | ⏳ À faire | Ajouter Arbitrum One (et Sepolia si besoin) dans `foundry.toml` et `packages/nextjs/scaffold.config.ts`, RPC et clés API. |
| **Déploiement testnet (Sepolia)** | ⏳ À faire | Déployer Vault sur Arbitrum Sepolia avec vrais pool/NPM/tokens (ou mocks selon choix), vérifier avec `yarn verify --network arbitrumSepolia`. |
| **Déploiement mainnet** | ⏳ À faire | Déployer sur Arbitrum One, vérifier sur Arbiscan, configurer frontend et bot pour la prod. |
| **Admin multisig / Operator** | ⏳ À faire | Utiliser un multisig comme Admin ; créer et financer une EOA Operator dédiée au bot. |
| **Bot en prod (VPS)** | ⏳ À faire | Déployer le bot sur une VPS avec la config production, monitoring et alertes (cf. `docs/DEPLOY_BOT.md`). |
| **Monitoring / alertes** | ⏳ À faire | Mettre en place surveillance (santé du bot, échecs de tx, pause du Vault, etc.). |

**Phase 5 : en attente.** Tout le code et la doc sont prêts ; il reste le déploiement testnet/mainnet, la config des rôles et l’hébergement du bot en production.

---

## 4. Synthèse

| Phase | Contenu | Avancement |
|-------|---------|------------|
| **1** | Contrats (Vault, interfaces, libs), déploiement local, tests, mocks | ✅ Terminée |
| **2** | Bot (config, reader, strategy, profitability, kill switch, runner) | ✅ Terminée |
| **3** | Dashboard (/vault, deposit/withdraw, pause, events) | ✅ Terminée |
| **4** | CI/CD, workflows, docs VPS et checklist production | ✅ Terminée |
| **5** | Déploiement Arbitrum Sepolia + Arbitrum One, multisig, bot VPS, monitoring | ⏳ À faire |

En local (Anvil + `yarn deploy --file DeployVault.s.sol` + `yarn start` + bot avec `.env` 31337), le flux complet fonctionne : dépôt → rebalance par le bot → position LP créée (via mocks) → affichage TVL/idle/position sur le dashboard.

---

## 5. Références

- **Plan technique détaillé :** `docs/ARBIRANGE_TECHNICAL_MASTER_PLAN.md`
- **Checklist et procédures production :** `docs/PRODUCTION_CHECKLIST.md`
- **Déploiement du bot (VPS) :** `docs/DEPLOY_BOT.md`
