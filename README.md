# VolatilityIQ

Tableau de bord d’analyse de la volatilité actions. VolatilityIQ mesure l’évolution du risque de Siemens Energy et de SMA Solar Technology, situe chaque titre dans son propre historique et le compare au DAX et au STOXX Europe 600.

[Prise en main](#prise-en-main) · [Architecture](#architecture) · [Méthode de calcul](#méthode-de-calcul) · [Aperçus](#aperçus) · [Vérifications](#vérifications)

![Vue d’ensemble de VolatilityIQ avec indicateurs de volatilité et graphiques historiques](assets/dashboard.png)

## Prise en main

Installer Docker avec Compose, puis exécuter ces commandes à la racine du dépôt. Le premier démarrage télécharge les cours depuis Yahoo Finance et publie un instantané local.

```bash
docker compose up -d --build
docker compose logs -f pipeline
```

- **Tableau de bord** — [127.0.0.1:8080/dashboard](http://127.0.0.1:8080/dashboard)
- **Disponibilité des données** — [127.0.0.1:8001/health/ready](http://127.0.0.1:8001/health/ready)
- **Contrat de l’API** — [OpenAPI](http://127.0.0.1:8001/api/v1/openapi.json)

<details>
<summary>Démonstration avec données synthétiques</summary>

Créer un fichier local `.env` contenant les deux variables suivantes, puis relancer les mêmes commandes. Les données synthétiques sont signalées dans l’interface et conservées dans un répertoire distinct.

```dotenv
VOLATILITYIQ_MODE=synthetic
VOLATILITYIQ_HOST_DATA_DIR=./data/demo
```

</details>

## Architecture

![Pipeline VolatilityIQ, de Yahoo Finance au tableau de bord via Parquet, Pandera, dbt, DuckDB et FastAPI](assets/architecture.png)

Les cours bruts sont archivés en **Bronze**. **Silver** vérifie les clés, la cohérence des observations et la couverture des séances Xetra. **Gold** calcule les rendements et la volatilité. dbt matérialise les tables de service dans DuckDB et exécute ses tests SQL. Le pipeline publie l’instantané seulement après validation. FastAPI lit la base de l’instantané courant et React affiche les résultats.

Le profil `scheduled` active le planificateur Python. Par défaut, il lance la collecte 30 minutes après la clôture Xetra. Le dernier instantané valide reste disponible pendant les mises à jour et en cas d’échec.

```bash
docker compose --profile scheduled up -d scheduler
```

Le répertoire local `data/` conserve les instantanés, les journaux et les rejets. Le panneau d’administration facultatif utilise une file SQLite et un service `operator` pour exécuter les mises à jour autorisées.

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

Les autres vues permettent de suivre les changements de régime, d’examiner les mesures de risque, de simuler un portefeuille et d’exporter des rapports.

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
