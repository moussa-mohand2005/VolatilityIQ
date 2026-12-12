# VolatilityIQ

Tableau de bord de risque pour Siemens Energy et SMA Solar Technology. La vue principale montre comment la volatilité réalisée a évolué et situe son dernier niveau dans l’historique du titre. Les comparaisons avec le DAX et le STOXX Europe 600 utilisent la même fenêtre et la même séance Xetra.

![Tableau de bord VolatilityIQ en mode démonstration, avec données synthétiques](docs/dashboard-demo.png)

## Lancer en local avec Docker

Dans PowerShell, depuis la racine du projet et avec Docker Desktop en cours d’exécution :

```powershell
$env:VOLATILITYIQ_MODE = 'synthetic'
$env:VOLATILITYIQ_HOST_DATA_DIR = './data/demo'
docker compose up -d --build
docker compose logs pipeline
```

Ouvrir [le tableau de bord](http://127.0.0.1:8080/dashboard). Le premier chargement dépend de la publication de l’instantané. Le mode synthétique génère des séries déterministes signalées dans l’interface. Il ne nécessite aucun accès au fournisseur de marché une fois les images construites.

Pour travailler avec les données de marché, utiliser un répertoire distinct et relancer Compose :

```powershell
$env:VOLATILITYIQ_MODE = 'real'
$env:VOLATILITYIQ_HOST_DATA_DIR = './data'
docker compose up -d --force-recreate
docker compose logs pipeline
```

L’API est accessible sur `127.0.0.1:8001`. Sa [route de disponibilité](http://127.0.0.1:8001/health/ready) vérifie la lecture de la base de l’instantané courant. Le [schéma OpenAPI](http://127.0.0.1:8001/api/v1/openapi.json) décrit le contrat de réponse.

## Exploitation

```powershell
docker compose run --rm pipeline python -m volatilityiq.cli validate
docker compose run --rm pipeline python -m volatilityiq.cli runs
docker compose --profile scheduled up -d scheduler
```

Le planificateur est facultatif. Il vérifie les créneaux à partir du calendrier Xetra et déclenche la collecte 30 minutes après la clôture. Il réutilise le verrou du pipeline. Il conserve le nombre de tentatives et attend 15 minutes après un échec ou une publication qui ne couvre pas la séance. Après trois tentatives de planification, il attend la séance suivante. La collecte elle-même retente jusqu’à deux fois les erreurs transitoires de connexion ou de délai.

La page [Data Operations](http://127.0.0.1:8080/data-operations) lit les journaux réellement produits par le pipeline. Elle affiche le dernier instantané, les fichiers, les observations par instrument, les étapes, les reprises et les échecs. Les commandes d’écriture s’exécutent dans le pipeline ou via la CLI locale. Un échec d’une collecte d’action laisse l’instantané précédent accessible. Les indices indisponibles restent vides dans la comparaison.

La section Performance agrège les 30 dernières exécutions disponibles. Elle affiche leur durée, les lignes passées en validation, les résultats et les médianes par étape. Le temps de réponse mesure l’appel au fournisseur dans l’adaptateur, y compris le décodage effectué pendant cet appel. Il exclut le délai avant une nouvelle tentative. Les anciens journaux restent visibles avec leurs mesures enregistrées. Le catalogue lit le nombre de lignes Bronze depuis les métadonnées Parquet et indique le stockage par couche.

Docker utilise dbt par défaut. `dbt build` matérialise les relations de service et exécute les tests SQL avant publication. Data Operations affiche les résultats et les dépendances extraits des artefacts dbt. Pour le chemin minimal, définir `$env:VOLATILITYIQ_TRANSFORM_ENGINE = 'embedded'` avant le démarrage. En installation Python directe, utiliser `backend/requirements-dbt.lock` et définir `VOLATILITYIQ_TRANSFORM_ENGINE=dbt` pour activer les modèles.

Les entrées rejetées sont conservées localement dans `data/quarantine/<run_id>/`. L’API expose les codes de contrôle, les positions et les compteurs de rejet. Les valeurs brutes restent dans les fichiers locaux.

Regime Monitor utilise par défaut les archives collectées le jour de la séance. Le planificateur enrichit cet historique à chaque collecte réussie. La page indique la couverture et propose aussi une reconstitution depuis l’instantané courant.

Reports génère des rapports de volatilité, de risque, de comparaison à un indice, de portefeuille et de qualité en français ou en anglais. L’historique conserve les résultats et leur provenance. Les rapports s’exportent en PDF, CSV, Excel, JSON et, si un graphique est sélectionné, PNG.

Settings conserve la langue de l’interface et de ses graphiques, les séparateurs numériques et le format des dates dans ce navigateur. La langue des rapports se règle indépendamment. Les dates de séance sont des dates du calendrier Xetra et les horodatages opérationnels indiquent leur fuseau.

### Administration locale

Pour activer les opérations dans Data Operations, définir un jeton local d’au moins 32 caractères et démarrer le profil `admin` :

```powershell
$env:VOLATILITYIQ_ADMIN_TOKEN = Read-Host 'Jeton opérateur' -MaskInput
docker compose --profile admin up -d --build
```

Le panneau permet de mettre en file une mise à jour, un rattrapage depuis une date, une mise à jour ciblée, une revalidation ou une reconstruction depuis Bronze. L’API valide le jeton et enregistre la demande dans SQLite. Le service `operator` exécute le travail à part. Le navigateur garde le jeton en mémoire jusqu’à la fermeture de la session ou au rechargement. Une demande interrompue reste consultable et peut être relancée explicitement.

Une mise à jour ciblée utilise le même fournisseur que l’instantané courant. Le pipeline relit les autres instruments depuis Bronze et conserve leurs dates de collecte. Une reconstruction réutilise toutes les sources archivées et conserve la date d’analyse du snapshot d’origine.

La section Configuration des données de Settings permet à l’administrateur de sélectionner la source, de suspendre les collectes planifiées, et de régler le délai après clôture, le nombre de tentatives et leur intervalle. La planification lit la politique à chaque passage. Après un changement de fournisseur, une actualisation complète publie le premier instantané du nouveau fournisseur.

La durée de conservation est illimitée par défaut. Une durée explicite déclenche un nettoyage des instantanés redondants après chaque publication réussie. Le pipeline conserve l’instantané actif, le précédent, le dernier de chaque fournisseur et les premières versions contemporaines utilisées par Regime Monitor. Une collecte effectuée après minuit dans le fuseau Xetra ne couvre pas la séance dans le mode archives du jour.

## Méthode et architecture

La volatilité réalisée est l’écart-type d’échantillon des rendements logarithmiques quotidiens, multiplié par la racine du nombre de séances par an (252 par défaut). Les rendements utilisent les clôtures ajustées. Une séance manquante interrompt la fenêtre de calcul. Le percentile situe la dernière volatilité valide parmi les observations strictement antérieures, avec un minimum de 252 observations dans la période de référence.

Yahoo Finance via yfinance fournit les cours quotidiens, archivés en Parquet dans la couche Bronze. Pandera et le calendrier Xetra valident les séries Silver. Python calcule les mesures Gold et dbt les matérialise dans DuckDB. Le pipeline publie un instantané après validation. FastAPI le lit en lecture seule et React avec Plotly affiche les résultats.

Le 10 décembre 2026, sur une fenêtre de 20 séances et une référence de cinq ans, Siemens Energy affichait une volatilité annualisée de **58,1 %**, au **79,9e percentile** de son historique (régime élevé). SMA Solar Technology affichait **64,6 %**, au **63,3e percentile** de son propre historique (régime habituel).

Les données de marché restent dans le répertoire local ignoré par Git. La source peut retarder ou réviser ses cours. La redistribution des données exige une autorisation adaptée. Des outils d’IA ont assisté l’implémentation et la rédaction. Les tests ci-dessous permettent de reproduire les vérifications.

## Vérifications de développement

```powershell
cd backend
python -m pytest -q
python -m ruff check .
cd ../frontend
npm ci
npm run test
npm run lint
npm run build
npm run test:e2e
```

Les vérifications Python supposent un environnement installé avec `backend/requirements-dev.lock` et le paquet `backend` en mode éditable. Les tests navigateur utilisent Chrome et des réponses déterministes.
