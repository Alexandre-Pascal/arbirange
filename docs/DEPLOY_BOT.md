# Déploiement du bot ArbiRange (VPS)

Ce document décrit comment déployer et opérer le bot de rebalance (`packages/bot`) sur une VPS, avec durcissement, process management, logs et alertes.

## Prérequis

- Serveur Linux (Ubuntu 22.04 LTS recommandé)
- Accès root ou sudo pour l’installation initiale
- Clé privée Operator (EOA dédiée au bot, pas la clé Admin)
- Variables d’environnement du bot (voir `packages/bot/.env.example`)

## 1. Sécurité et durcissement

### 1.1 Utilisateur non-root

Ne pas exécuter le bot en root. Créer un utilisateur dédié :

```bash
sudo adduser --disabled-password --gecos "" arbirange-bot
sudo usermod -aG sudo arbirange-bot  # optionnel, si besoin de droits admin limités
```

Déployer le code et les secrets dans le home de cet utilisateur (ex. `/home/arbirange-bot/app`).

### 1.2 SSH : accès par clé uniquement

- Désactiver la connexion SSH par mot de passe :
  - Dans `/etc/ssh/sshd_config` : `PasswordAuthentication no`, `PermitRootLogin no` (ou `prohibit-password`).
  - Redémarrer SSH : `sudo systemctl restart sshd`.
- Utiliser uniquement des clés SSH pour l’accès. Stocker la clé privée en lieu sûr (poste local, coffre).

### 1.3 Pare-feu (ufw)

N’ouvrir que le strict nécessaire :

```bash
sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw allow 22/tcp    # SSH
sudo ufw allow 80/tcp    # optionnel : health check HTTP
sudo ufw allow 443/tcp   # optionnel : health check HTTPS
sudo ufw enable
```

Si le health check est sur un autre port, adapter les règles.

### 1.4 Mises à jour automatiques (unattended-upgrades)

Réduire la surface d’attaque en appliquant les correctifs de sécurité :

```bash
sudo apt update && sudo apt install -y unattended-upgrades
sudo dpkg-reconfigure -plow unattended-upgrades  # activer
```

Configurer selon la politique (mises à jour de sécurité uniquement recommandé).

### 1.5 Secrets

- **Ne jamais** commiter de clés dans le dépôt.
- Fichier `.env` :
  - Créer sur la VPS : `cp .env.example .env` puis éditer.
  - Permissions : `chmod 600 .env` et propriétaire = utilisateur du bot.
- Alternative : utiliser un gestionnaire de secrets (HashiCorp Vault, secrets du cloud provider, etc.) et injecter les variables au démarrage du process.

## 2. Process et démarrage automatique

### 2.1 Option A : systemd

Créer une unit systemd (ex. `/etc/systemd/system/arbirange-bot.service`) :

```ini
[Unit]
Description=ArbiRange rebalance bot
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=arbirange-bot
Group=arbirange-bot
WorkingDirectory=/home/arbirange-bot/app/packages/bot
EnvironmentFile=/home/arbirange-bot/app/packages/bot/.env
ExecStart=/usr/bin/node dist/index.js
Restart=on-failure
RestartSec=10
StandardOutput=journal
StandardError=journal
SyslogIdentifier=arbirange-bot

[Install]
WantedBy=multi-user.target
```

Activer et démarrer :

```bash
sudo systemctl daemon-reload
sudo systemctl enable arbirange-bot
sudo systemctl start arbirange-bot
sudo systemctl status arbirange-bot
```

Les logs sont dans le journal : `journalctl -u arbirange-bot -f`.

### 2.2 Option B : PM2

Si vous préférez PM2 pour restarts et logs :

```bash
npm install -g pm2
cd packages/bot && yarn build
pm2 start dist/index.js --name arbirange-bot
pm2 save
pm2 startup  # suivre les instructions pour activer au boot
```

Logs : `pm2 logs arbirange-bot`. Rotation des logs : configurer `pm2 install pm2-logrotate` ou utiliser logrotate sur les fichiers PM2.

### 2.3 Redémarrage automatique

- **systemd** : `Restart=on-failure` assure le redémarrage en cas de crash.
- **PM2** : redémarrage par défaut ; utiliser `pm2 startup` pour persister après reboot.

## 3. Logs structurés et rotation

### 3.1 Format

Le bot peut écrire des logs en JSON (timestamp, niveau, message, champs métier) pour faciliter l’agrégation (ex. ELK, Loki, cloud logging). Adapter `packages/bot` pour sortir une ligne JSON par événement si besoin.

### 3.2 Rotation (logrotate)

Si les logs sont écrits dans des fichiers (ex. via PM2 ou redirection) :

```text
# /etc/logrotate.d/arbirange-bot
/home/arbirange-bot/app/packages/bot/logs/*.log {
    daily
    rotate 14
    compress
    delaycompress
    missingok
    notifempty
    copytruncate
}
```

Ajuster le chemin et les options selon votre setup.

## 4. Health check (optionnel)

Pour le monitoring externe, exposer un endpoint HTTP simple :

- **Condition OK** : dernière exécution du cycle de polling (read → strategy → profitability → rebalance) s’est terminée avec succès dans les N dernières minutes (ex. 5).
- **Condition KO** : timeout ou erreur répétée.

Implémentation possible dans `packages/bot` : un petit serveur HTTP (ex. sur le port 8080) qui renvoie 200 si `lastSuccessfulCycleAt` est récent, 503 sinon. Documenter l’URL et le seuil (ex. `/health`, seuil 5 min). Protéger par firewall (accès interne ou reverse proxy uniquement si besoin).

## 5. Alertes

Configurer des alertes pour réagir rapidement aux incidents. Canaux suggérés : Telegram, Discord ou email.

### 5.1 Événements à alerter

| Événement | Action suggérée |
|-----------|------------------|
| **3 rebalances consécutifs en échec** | Vérifier RPC, gas, et état du Vault (pause, bounds). |
| **Vault en pause détecté** | Alerte Admin ; le bot ne doit pas tenter de rebalance. |
| **Balance ETH de l’Operator sous un seuil** | Recharger le wallet Operator pour éviter l’échec des tx. |
| **Health check KO** (si implémenté) | Vérifier le process (crash, OOM) et les logs. |

### 5.2 Implémentation

- Dans le bot : après chaque cycle, mettre à jour un compteur d’échecs consécutifs ; si ≥ 3, envoyer une alerte (webhook Telegram/Discord ou client SMTP).
- Pour la balance Operator : dans la boucle ou un job périodique, comparer la balance à un seuil (ex. 0.01 ETH) et alerter si en dessous.
- Vault en pause : déjà lu par le bot ; en cas de `paused() == true`, logger et alerter une fois.

Stockage des webhooks / clés d’API dans des variables d’environnement (ou secret manager), jamais en clair dans le code.

## 6. Checklist de déploiement

- [ ] Utilisateur non-root créé, code et `.env` dans son home
- [ ] SSH en key-only, root login désactivé
- [ ] ufw activé, seuls 22 (et 80/443 si besoin) ouverts
- [ ] unattended-upgrades activé
- [ ] `.env` avec `chmod 600`, contenant au minimum : `RPC_URL`, `VAULT_ADDRESS`, `POOL_ADDRESS`, `POSITION_MANAGER_ADDRESS`, `OPERATOR_PRIVATE_KEY`, et options (DRY_RUN, seuils, etc.)
- [ ] Bot compilé (`yarn build` dans `packages/bot`), process démarré (systemd ou PM2)
- [ ] Redémarrage automatique vérifié (crash + reboot)
- [ ] Logs accessibles et rotation configurée si besoin
- [ ] Health check déployé et testé (optionnel)
- [ ] Alertes configurées (échecs consécutifs, pause, balance Operator)

## 7. Procédures opérationnelles

- **Arrêt propre** : `sudo systemctl stop arbirange-bot` (ou `pm2 stop arbirange-bot`). Pas de retrait de fonds par le bot ; les fonds restent dans le Vault.
- **Incident (Operator compromise)** : voir plan technique et contrat — Admin doit révoquer l’Operator (`setOperator` ou rôle) et éventuellement mettre le Vault en pause. Ensuite déployer le bot avec une nouvelle clé Operator et réattribuer le rôle.
- **Pause d’urgence** : l’Admin (multisig recommandé en prod) appelle `pause()` sur le Vault ; le bot détecte la pause et n’envoie plus de rebalance. Documenter qui peut appeler pause et comment.

---

Pour la configuration détaillée du bot (seuils, RPC, adresses), se référer à `packages/bot/.env.example` et au plan technique (`docs/ARBIRANGE_TECHNICAL_MASTER_PLAN.md`).
