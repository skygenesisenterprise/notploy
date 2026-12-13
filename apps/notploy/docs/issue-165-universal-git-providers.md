# Fournisseurs Git universels (#165)

Référence : [Notploy #165](https://github.com/skygenesisenterprise/notploy/issues/165)

État : **passe 2**. La passe 1 a ajouté les tags au contrat. La passe 2 ajoute
l'application GitHub officielle et les sept forges de la feuille de route.

## 1. Application GitHub officielle

### Identité de l'application

| Élément | Valeur |
| --- | --- |
| Nom | Notploy |
| App ID | 6197887 |
| Client ID | `Iv23liJtpQnzN0XXm3uy` |
| Slug | `notploy` |
| Propriétaire | `skygenesisenterprise` |
| URL d'installation | `https://github.com/apps/notploy/installations/new` |

App ID, Client ID et slug sont des **identifiants publics**. La clé privée et le
client secret ne sont ni dans le dépôt, ni dans une image Self, ni dans une
ligne `github` : ils restent dans le service d'intégration.

### Deux modes, un seul formulaire

| Mode | Quand | Où sont les secrets |
| --- | --- | --- |
| `official` (défaut sur github.com) | Une instance qui joint le service d'intégration | Dans le service, jamais chez l'instance |
| `custom` (repli) | GitHub Enterprise, hôte privé, ou opérateur qui refuse le service | Dans la ligne `github` de l'instance (manifest actuel) |

`resolveGithubAppMode` décide : officiel seulement sur `github.com` et seulement
si `NOTPLOY_INTEGRATIONS_TOKEN` est défini. Tout le reste garde le manifest.

L'interface « Add Git Provider » est conservée : sélecteur de type, champ
endpoint, bascule organisation, section des capacités. Deux changements :

- le libellé du bouton devient **Install App** en mode officiel ;
- une bascule **Use my own GitHub App** ouvre le mode manifest.

### Flux officiel

1. `github.startOfficialInstallation` crée la ligne `git_provider` + `github`
   (`githubAppMode = "official"`, sans clé privée).
2. Le serveur demande au service d'intégration une **demande de connexion**
   (`requestId`, expiration, URL de setup de cette instance) et l'enregistre
   dans `githubConnectionRequestId` / `githubConnectionRequestExpiresAt`.
3. Le navigateur va sur
   `https://github.com/apps/notploy/installations/new?state=gh_official:<gitProviderId>:<userId>:<requestId>`.
4. GitHub redirige vers l'URL de setup de l'application, c'est-à-dire le
   service d'intégration. Le service vérifie la signature GitHub, échange le
   code côté serveur, vérifie les droits de l'utilisateur sur l'installation,
   puis renvoie le navigateur vers l'instance avec `receipt`.
5. `/api/providers/github/setup` (action `gh_official`) vérifie que la demande
   correspond à cette ligne, qu'elle n'est pas expirée et que l'utilisateur est
   le même. Il appelle ensuite le service pour **vérifier le receipt** :
   l'`installation_id` de l'URL n'est jamais cru seul.
6. Le service renvoie l'installation vérifiée : identifiant, compte, secret
   webhook propre à la connexion. L'instance les enregistre.

Une installation d'organisation en attente d'approbation (`setup_action=request`)
n'est pas marquée connectée : la page renvoie une erreur explicite.

### Jetons et webhooks

- `authGithub` est devenu asynchrone. En mode officiel, il demande un jeton
  d'installation court au service (`getOfficialInstallationToken`), avec cache
  limité à la moitié de la durée de vie. En mode custom, il signe son propre JWT
  comme avant.
- Le clonage utilise le même jeton (`cloneGithubRepository`).
- Le service route les livraisons vers l'instance et signe avec le secret fourni
  à l'étape 6 ; la route `/api/deploy/github` existante vérifie ce secret, sans
  changement.

### Configuration

| Variable | Rôle | Défaut |
| --- | --- | --- |
| `NOTPLOY_INTEGRATIONS_TOKEN` | Jeton de l'instance auprès du service | — (mode custom) |
| `NOTPLOY_INTEGRATIONS_URL` | Base du service | `https://integrations.notploy.com` |
| `NOTPLOY_GITHUB_APP_SLUG` | Slug de l'App, si différent | `notploy` |

Sans `NOTPLOY_INTEGRATIONS_TOKEN`, l'UI propose seulement le mode custom. Aucun
échec silencieux : `requestOfficialInstallation` lève une erreur explicite.

### Ce qui reste à livrer côté service

Le service d'intégration lui-même n'est pas dans ce dépôt. Son contrat est fixé
par `packages/server/src/services/github-broker.ts` :

- `POST /v1/github/connection-requests` → `{ requestId, expiresAt }`
- `POST /v1/github/connection-requests/{requestId}/verify` → `{ installationId, accountLogin, accountType, webhookSecret }`
- `POST /v1/github/installations/{installationId}/token` → `{ token, expiresAt }`

Il doit aussi gérer les événements `installation` / `installation_repositories`
et router les livraisons signées. Non testé de bout en bout ici.

## 2. Nouveaux fournisseurs

Une table unique, `git_forge_connection`, porte les credentials des sept forges :
URL, URL interne, namespace, région, projet, emplacement, mode d'authentification,
utilisateur, e-mail, token, secret. Une table au lieu de sept.

| Fournisseur | Type | Ce qui marche | Limites assumées |
| --- | --- | --- | --- |
| Forgejo | `forgejo` | Dépôts, recherche, organisations, branches, tags, commits, droits, URL de clone | API Gitea supposée compatible |
| Codeberg | `codeberg` | Identique, endpoint par défaut `https://codeberg.org` | — |
| Azure DevOps | `azuredevops` | Dépôts, recherche (filtre client), branches, tags, commits, URL de clone | Droits par dépôt non exposés ; pas de webhooks |
| Bitbucket Data Center | `bitbucketdatacenter` | Dépôts, recherche (filtre client), branches, tags, commits, URL de clone | Clone seulement avec identifiant + mot de passe |
| Gerrit | `gerrit` | Projets, branches, tags, commits, URL de clone | Pas de droits ni de webhooks ; modèle « change », pas « PR » |
| AWS CodeCommit | `codecommit` | Dépôts, branches, commits (SigV4 signé localement) | Pas d'API de tags ; clone impossible sans credential helper AWS |
| Secure Source Manager | `securesourcemanager` | Liste des dépôts uniquement | Endpoints branches/tags/commits non validés : capacités à `false` |

Les capacités sont déclarées explicitement. `fullGitCapabilities` n'est plus
utilisé par aucun adaptateur, donc ajouter une capacité au contrat ne l'accorde
plus à tous les forges. Un test vérifie que `getTags` existe si et seulement si
`capabilities.tags` est vrai.

### Déploiement depuis ces forges

Pas encore offert. Les services stockent leur source dans une colonne
`sourceType` énumérée (`github`, `gitlab`, `bitbucket`, `gitea`) et chaque
fournisseur a son propre composant de sélection. Les nouveaux forges sont donc
connectables, listables, et exposent une URL de clone, mais
`useDeploymentSourceOptions` les filtre explicitement : proposer une source qui
ne peut pas s'enregistrer serait pire que de ne rien proposer.

Prochaine étape : ajouter une colonne `forgeSource` (JSON) à `application` et
`compose`, un composant de sélection générique, et une branche `cloneForgeRepository`
dans les quatre points de clonage (`services/application.ts`,
`services/compose.ts`, `services/patch-repo.ts`, `utils/docker/domain.ts`).

## 3. Migration

| Fichier | Contenu |
| --- | --- |
| `drizzle/0221_parallel_callisto.sql` | Valeurs d'enum `gitProviderType`, table `git_forge_connection` |
| `drizzle/0222_clean_shiver_man.sql` | Colonnes `githubAppMode`, `githubOfficialAccountLogin`, `githubConnectionRequestId`, `githubConnectionRequestExpiresAt` |

Les deux sont additives : aucune donnée existante n'est supprimée ni renommée,
donc une instance qui n'utilise pas les nouveaux forges continue de fonctionner.

## 4. Tests

```bash
cd apps/notploy
npx vitest run --config __test__/vitest.config.ts __test__/git-provider
```

111 tests passent. Nouveaux fichiers :

- `__test__/git-provider/github-official-app.test.ts` (15 tests) : choix du mode,
  hôte github.com, slug et URL d'installation, state aller-retour, statut
  d'installation (suspension, révocation, approbation en attente), échec fermé du
  client sans jeton.
- `__test__/git-provider/git-provider-tags.test.ts` (6 tests) : contrat
  capacité/implémentation, tags Gitea et Bitbucket, refus sans credentials.

Un test échoue déjà avant ces changements :
`git-provider-idor.test.ts` (« throws a TRPCError… »), à cause de deux copies de
`@trpc/server` résolues dans le processus de test.

## 5. Ce qui n'est pas vérifié

- Aucun test contre le vrai GitHub ni contre le service d'intégration.
- Aucun test de bout en bout des adaptateurs Azure DevOps, Bitbucket DC, Gerrit,
  CodeCommit et Secure Source Manager : les chemins d'URL suivent la
  documentation, mais les réponses réelles ne sont pas couvertes.
- L'interface n'a pas été ouverte dans un navigateur : le rendu du dialogue
  (bascule officiel/custom, champs des nouveaux forges) n'a pas été regardé.
