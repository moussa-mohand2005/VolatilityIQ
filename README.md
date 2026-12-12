# VolatilityIQ

Tableau de bord d’analyse de la volatilité actions. VolatilityIQ mesure l’évolution du risque de Siemens Energy et de SMA Solar Technology, situe chaque titre dans son propre historique et le compare au DAX et au STOXX Europe 600.

[Prise en main](#prise-en-main) · [Configuration](#configuration) · [Déploiement Vercel](#déploiement-vercel) · [Parcours de démonstration](#parcours-de-démonstration) · [Architecture](#architecture) · [Méthode de calcul](#méthode-de-calcul) · [Aperçus](#aperçus) · [Vérifications](#vérifications)

![Vue d’ensemble de VolatilityIQ avec indicateurs de volatilité et graphiques historiques](assets/dashboard.png)

## Prise en main

**Prérequis** — Git et Docker Compose 2.20.0 ou une version plus récente. Sous Windows ou macOS, démarrer Docker Desktop avant d’exécuter les commandes. Le premier lancement en mode réel nécessite une connexion à Internet.

```bash
git clone https://github.com/moussa-mohand2005/VolatilityIQ.git
cd VolatilityIQ
docker compose up -d --build
docker compose logs -f pipeline
```

Le pipeline télécharge les cours depuis Yahoo Finance, exécute les contrôles dbt et publie un instantané dans `./data`. Une fois l’instantané publié, quitter le suivi des logs avec `Ctrl+C` et ouvrir le tableau de bord. Les services restent actifs.

- **Tableau de bord** — [127.0.0.1:8080/dashboard](http://127.0.0.1:8080/dashboard)
- **Disponibilité des données** — [127.0.0.1:8001/health/ready](http://127.0.0.1:8001/health/ready)
- **Contrat de l’API** — [OpenAPI](http://127.0.0.1:8001/api/v1/openapi.json)

## Configuration

Le dépôt démarre avec les réglages par défaut. Le [`compose.yaml`](compose.yaml) racine charge la configuration Docker Compose de chaque dossier. Les fichiers `.env` personnels sont ignorés par Git.

| Fichier local | Réglages | Modèle |
| --- | --- | --- |
| `backend/.env` | Source des données, moteur dbt ou embarqué, répertoire de stockage et jeton d’administration facultatif. | [`backend/.env.example`](backend/.env.example) |
| `frontend/.env` | Adresse publique de l’API à la compilation et cible du proxy de développement Vite. | [`frontend/.env.example`](frontend/.env.example) |

Pour personnaliser les réglages, copier les modèles depuis la racine du dépôt si les fichiers locaux n’existent pas encore.

**PowerShell**

```powershell
Copy-Item backend/.env.example backend/.env
Copy-Item frontend/.env.example frontend/.env
```

**Linux et macOS**

```bash
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env
```

Modifier le fichier de la couche concernée, puis appliquer les changements en relançant `docker compose up -d --build` depuis la racine.

<details>
<summary>Démonstration avec données synthétiques</summary>

Modifier les deux variables suivantes dans `backend/.env`, puis relancer les commandes Docker Compose. Les données synthétiques sont signalées dans l’interface et conservées dans `data/demo` à la racine du projet.

```dotenv
VOLATILITYIQ_MODE=synthetic
VOLATILITYIQ_HOST_DATA_DIR=../data/demo
```

</details>

<details>
<summary>Adresse de l’API côté front-end</summary>

Laisser `VITE_API_BASE_URL` vide dans `frontend/.env` pour utiliser les routes `/api/` du même domaine, via Nginx dans Docker ou le proxy Vite en développement. `API_PROXY_TARGET` permet de changer la destination de ce proxy local.

Pour un front-end hébergé séparément, définir `VITE_API_BASE_URL` avec l’origine HTTPS de l’API avant la compilation. Avec Docker Compose, définir cette variable dans `frontend/.env` et reconstruire le service `web`. Les appels entre origines exigent que le serveur API autorise le domaine du front-end via CORS. Avec une réécriture `/api/` sur le même domaine, laisser la variable vide. Les variables `VITE_*` sont accessibles dans le navigateur.

</details>

## Déploiement Vercel

1. Importer le dépôt dans un projet Vercel Services et conserver la racine du dépôt comme répertoire de projet. Le fichier [`vercel.json`](vercel.json) déclare Vite, FastAPI et la tâche de rafraîchissement.
2. Créer un stockage Vercel Blob **privé** et le connecter à l’environnement **Production** du projet. Le back-end et la tâche planifiée utilisent `BLOB_STORE_ID` et le jeton OIDC de Vercel. Pour valider un environnement Preview, utiliser un stockage dédié.
3. Déployer puis lancer `volatilityiq-refresh` depuis **Schedules** pour initialiser les données. Vérifier que `/health/ready` répond avec un statut HTTP 200, puis ouvrir `/dashboard`.

Le navigateur utilise l’API du même domaine. La tâche s’exécute toutes les 30 minutes et le pipeline vérifie si une mise à jour est due selon le calendrier Xetra. Les instantanés DuckDB et l’état du pipeline sont conservés dans Blob entre les exécutions. Les tests et déclenchements manuels s’ajoutent aux opérations de stockage du forfait. [Limites de Schedules](https://vercel.com/docs/schedules/limits) · [Quotas Blob](https://vercel.com/docs/vercel-blob/usage-and-pricing).

## Parcours de démonstration

Une fois le premier instantané publié, utiliser ce parcours pour examiner les résultats et vérifier leur provenance.

| Page | À essayer | Ce que la page montre |
| --- | --- | --- |
| **Overview** | Passer de Siemens Energy à SMA Solar en gardant la même fenêtre. | La volatilité actuelle, son évolution et le rang de chaque titre dans son propre historique. |
| **Risk Analysis** | Examiner un épisode de repli et la distribution des rendements. | La perte du sommet au creux, les dates de récupération disponibles et les statistiques de risque. |
| **Comparisons** | Ajouter les indices et changer la référence du bêta. | Les performances en base 100, la corrélation et le bêta calculés sur les mêmes séances disponibles. |
| **Regime Monitor** | Consulter les archives du jour puis afficher la reconstitution. | Les changements de régime, les alertes de franchissement et les lacunes de couverture des archives. |
| **Portfolio** | Modifier les poids des deux actions et simuler un choc. | La VaR historique, l’Expected Shortfall et la contribution de chaque titre à la volatilité du portefeuille. |
| **Data Operations** | Ouvrir le détail de la dernière collecte et le catalogue. | La couverture Xetra, les contrôles et rejets, les durées par étape, les tentatives et les dépendances dbt. |
| **Reports** | Générer un rapport, puis l’exporter en PDF, Excel, CSV ou JSON. | Un résultat conservé avec son instantané source, ses paramètres et la version de la méthode de calcul. |
| **Methodology** | Vérifier les conventions de calcul. | Les formules, les seuils de régime et le traitement des séances manquantes. |
| **Settings** | Changer la langue ou les conventions d’affichage. | Une interface en français ou en anglais, avec des formats de dates et de nombres réglables. |

## Architecture

![Pipeline VolatilityIQ, de Yahoo Finance au tableau de bord via Parquet, Pandera, dbt, DuckDB et FastAPI](assets/architecture.png)

Les cours bruts sont archivés en **Bronze**. **Silver** vérifie les clés, la cohérence des observations et la couverture des séances Xetra. **Gold** calcule les rendements et la volatilité. dbt matérialise les tables de service dans DuckDB et exécute ses tests SQL. Le pipeline publie l’instantané seulement après validation. FastAPI lit la base de l’instantané courant et React affiche les résultats.

Le profil `scheduled` active le planificateur Python. Par défaut, il lance la collecte 30 minutes après la clôture Xetra. Le dernier instantané valide reste disponible pendant les mises à jour et en cas d’échec.

```bash
docker compose --profile scheduled up -d scheduler
```

Le répertoire local `data/` conserve les instantanés et les journaux. Les rejets sont isolés dans `data/quarantine/`. Le pipeline remplace le pointeur `current.json` de façon atomique après validation. Le panneau d’administration facultatif utilise une file SQLite et un service `operator` pour exécuter les mises à jour autorisées.

## Méthode de calcul

1. **Rendements** — `ln(Pₜ / Pₜ₋₁)` à partir des clôtures ajustées de séances consécutives. Une séance manquante interrompt la fenêtre.
2. **Volatilité réalisée** — écart-type d’échantillon sur une fenêtre glissante, annualisé par `√252` par défaut. Les fenêtres proposées vont de 20 à 252 séances.
3. **Comparaison historique** — rang percentile de la dernière valeur valide par rapport aux observations strictement antérieures. La référence exige au moins 252 observations valides. Un rang du 75ᵉ au 90ᵉ percentile exclu correspond à un régime élevé avec les seuils par défaut.
4. **Suivi des régimes** — pour chaque séance, le mode par défaut utilise la première archive complète collectée le jour même et une référence arrêtée avant la séance. Les séances sans archive restent visibles comme des lacunes. La reconstitution à partir de la dernière version des cours est identifiée dans l’interface.

**Exemple sur données de marché au 11 décembre 2026** — Avec une fenêtre de 20 séances et une référence de cinq ans, Siemens Energy atteint **58,3 %** de volatilité annualisée au **80,5ᵉ percentile** de son historique, en régime élevé. SMA Solar Technology atteint **56,0 %** au **48,5ᵉ percentile** de son propre historique, dans son régime habituel.

## Aperçus

| Comparaisons | Suivi de la donnée |
| --- | --- |
| [![Comparaison de la volatilité des actions et des indices](assets/comparisons.png)](assets/comparisons.png) | [![État du pipeline de collecte et de validation](assets/data-operations.png)](assets/data-operations.png) |
| Compare les titres et les indices sur les mêmes séances. | Présente la fraîcheur, la couverture et les résultats du dernier traitement. |

## Vérifications

```bash
# Back-end · depuis la racine, dans un environnement Python 3.12 ou 3.13
cd backend
python -m pip install -r requirements-dev.lock -e .
python -m pytest -q
python -m ruff check .

# Front-end · Chrome est utilisé pour les tests navigateur
cd ../frontend
npm ci
npm run lint
npm run test
npm run build
npm run test:e2e
```

Pour inclure le test d’intégration dbt en local, installer aussi `backend/requirements-dbt.lock` dans le même environnement avant de lancer pytest depuis `backend/`.

## Limites

Yahoo Finance peut retarder ou réviser les cours. Le projet conserve les données collectées localement et n’inclut aucun fichier de marché dans le dépôt. L’analyse est descriptive. Des outils d’IA ont assisté l’implémentation et la rédaction.
