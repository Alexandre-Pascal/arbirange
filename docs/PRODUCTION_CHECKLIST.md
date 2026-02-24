# Checklist et procédures — Production (Arbitrum One)

Ce document accompagne le déploiement du Vault ArbiRange en production sur Arbitrum One et décrit les procédures d’urgence.

## 1. Checklist avant déploiement mainnet

- [ ] **Admin** : utiliser un **multisig** (Gnosis Safe ou équivalent) comme Admin du Vault (décision D7).
- [ ] **Operator** : EOA dédiée au bot, sans autres usages ; clé stockée de façon sécurisée sur la VPS du bot.
- [ ] **Adresses on-chain** : double-vérifier toutes les adresses dans le script de déploiement et dans la config du bot :
  - Pool Uniswap V3 (paire + fee tier)
  - Nonfungible Position Manager (Uniswap)
  - token0 / token1 (ex. USDC, WETH)
  - Fee recipient
- [ ] **Réseau** : `foundry.toml` et `scaffold.config.ts` incluent `arbitrum` ; RPC et clés API (Alchemy, Etherscan) configurés.
- [ ] **Etherscan** : `foundry.toml` contient `arbitrum = { key = "${ETHERSCAN_API_KEY}" }` ; lancer `yarn verify --network arbitrum` après déploiement.
- [ ] **TVL initial** : décider d’un plafond optionnel pour la phase de rodage ; documenter et appliquer via communication (ou mécanisme on-chain si prévu).
- [ ] **Tests** : `yarn foundry:test` et `yarn next:build` passent ; déploiement et vérification déjà validés sur Arbitrum Sepolia.

## 2. Procédure : pause d’urgence

Si un incident exige de bloquer les dépôts/retraits et les rebalances :

1. **Qui** : un signataire (ou le multisig) du rôle Admin.
2. **Action** : appeler sur le contrat Vault :
   - `pause()`
3. **Effet** : les fonctions `deposit`, `withdraw`, `rebalance`, etc. sont bloquées jusqu’à `unpause()`.
4. **Bot** : le bot détecte `paused() == true` et n’envoie plus de transactions de rebalance ; aucune action bot requise pour la pause elle-même.
5. **Communication** : informer les utilisateurs (dashboard, annonce) que le Vault est en pause et jusqu’à nouvel ordre.

Pour reprendre le fonctionnement après analyse : appeler `unpause()` depuis le multisig Admin.

## 3. Procédure : révocation de l’Operator (compromission ou rotation)

Si la clé Operator est compromise ou doit être remplacée :

1. **Pause recommandée** : mettre le Vault en pause (`pause()`) pour éviter toute tx du bot pendant la transition.
2. **Révocation** : depuis le multisig Admin, appeler sur le Vault :
   - `setOperator(nouvelleAdresse)`  
   ou, si le contrat utilise AccessControl :
   - révoquer `OPERATOR_ROLE` à l’ancienne adresse et l’accorder à la nouvelle.
3. **Nouvelle EOA** : créer une nouvelle wallet Operator ; la financer en ETH pour le gas sur Arbitrum.
4. **Bot** : redéployer ou reconfigurer le bot avec la nouvelle clé privée Operator ; mettre à jour `OPERATOR_PRIVATE_KEY` (et toute adresse en config) sur la VPS.
5. **Reprise** : appeler `unpause()` une fois le bot opérationnel avec la nouvelle clé.

Documenter la nouvelle adresse Operator et les changements de config pour traçabilité.

## 4. Vérification post-déploiement

- [ ] Contrat Vault vérifié sur Arbiscan : `yarn verify --network arbitrum`.
- [ ] Frontend (Vercel ou hébergement) configuré pour la cible `arbitrum` et les adresses à jour.
- [ ] Bot déployé sur la VPS avec la config production (RPC, adresses, clé Operator), monitoring et alertes actifs (cf. `docs/DEPLOY_BOT.md`).

---

Références : `docs/ARBIRANGE_TECHNICAL_MASTER_PLAN.md`, `docs/DEPLOY_BOT.md`, plan d’implémentation (Phase 5).
