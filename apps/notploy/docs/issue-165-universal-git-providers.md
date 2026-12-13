# Fournisseurs Git universels (#165)

Référence : [Notploy #165](https://github.com/skygenesisenterprise/notploy/issues/165)

État : **passe 3**. La passe 1 a ajouté les tags au contrat. La passe 2 a ajouté
les sept forges et une première version de l'application officielle, adossée à
un service central. La passe 3 supprime ce service : chaque instance parle
directement à GitHub avec le *device flow*.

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

App ID, Client ID et slug sont des **identifiants publics**. La clé privée, le
client secret et le secret webhook global ne sont ni dans le dépôt, ni dans une
image Self, ni dans une ligne `github`. Le *device flow* n'en a pas besoin : il
n'envoie que le Client ID public.

### Device flow natif

Chaque instance appelle GitHub directement, en sortie seulement :

| Étape | Requête |
| --- | --- |
| 1. Code d'appareil | `POST https://github.com/login/device/code` avec `client_id` et `scope=offline_access` |
| 2. Attente | `POST https://github.com/login/oauth/access_token` avec `device_code` et `grant_type=urn:ietf:params:oauth:grant-type:device_code` |
| 3. Identité | `GET https://api.github.com/user` |
| 4. Installations | `GET /user/installations` |
| 5. Dépôts | `GET /user/installations/{installation_id}/repositories` |
| 6. Renouvellement | `POST /login/oauth/access_token` avec `grant_type=refresh_token` |

`offline_access` est le seul scope accepté par une GitHub App. Il demande un
jeton utilisateur expirant (8 h) et un jeton de renouvellement (6 mois), même si
l'application n'active pas l'expiration par défaut. Un renouvellement invalide
l'ancien couple : deux renouvellements en parallèle se détruiraient, donc
`refreshGithubUserToken` les sérialise par connexion.

Le flux ne demande **aucune URL de callback**, aucun DNS public, aucun compte
Notploy Cloud et aucun abonnement. Une instance privée avec accès Internet
sortant suffit. Une instance totalement isolée garde les forges internes et les
sources Git génériques.

### Deux modes, un seul formulaire

| Mode | Quand | Credential |
| --- | --- | --- |
| `official` (défaut sur github.com) | Toujours, sans variable d'environnement | Jeton **utilisateur** chiffré, renouvelé localement |
| `custom` | GitHub Enterprise, hôte privé, ou opérateur qui veut son App | Clé privée et secrets de l'App de l'opérateur (manifest actuel) |

`resolveGithubAppMode` choisit `official` sur `github.com`, `custom` partout
ailleurs. `NOTPLOY_GITHUB_APP_SLUG` reste disponible pour un fork de l'App.

Les deux jetons ne sont pas interchangeables :

- un **jeton d'installation** agit pour l'App, avec les seuls droits accordés à
  l'installation ; c'est le mode `custom` ;
- un **jeton utilisateur** agit pour la personne qui a autorisé, limité par ses
  propres droits *et* par ceux de l'App ; c'est le mode `official`.

### Flux officiel dans l'interface

L'interface « Add Git Provider » est conservée : sélecteur de type, champ
endpoint, bascule organisation, section des capacités. Deux changements : le
bouton devient **Install App**, et une bascule **Use my own GitHub App** ouvre
le mode manifest.

1. **Install App** crée la ligne `git_provider` + `github`
   (`githubAppMode = "official"`) et ouvre la page d'installation GitHub.
2. Le serveur demande un code d'appareil et renvoie `userCode`,
   `verificationUri`, `expiresAt` et `intervalSeconds`.
3. Le dialogue affiche le code temporaire et l'URL `github.com/login/device`.
4. Le navigateur interroge `github.pollDeviceFlow` au rythme demandé. Le
   serveur interroge GitHub : `authorization_pending` continue d'attendre,
   `slow_down` ajoute 5 s (plafond 60 s), `expired_token` et `access_denied`
   arrêtent la session.
5. Une fois autorisé, le dialogue liste les installations du compte.
6. `github.completeDeviceFlow` vérifie que l'installation choisie appartient
   bien à la liste renvoyée par GitHub pour ce jeton, puis l'enregistre. Un
   `installation_id` fourni à la main n'est jamais cru.
7. La connexion est alors utilisable par le reste de Notploy.

Fermer le dialogue annule la session et supprime une connexion encore vide.
`github.reauthorizeDeviceFlow` relance le flux sur une connexion existante.

### Jetons et sécurité

- Les jetons utilisateur (accès et renouvellement) sont chiffrés au repos avec
  la même clé AES-256-GCM que les autres secrets (`encryptValue`).
- Un jeton inaccessible (rotation de clé) est traité comme absent : la
  connexion demande une réautorisation au lieu de planter.
- Toute session d'appareil est liée à une connexion, une organisation et un
  utilisateur. Une session d'une autre organisation est indistinguable d'une
  session inexistante (`NOT_FOUND`).
- Le code d'appareil est stocké chiffré, jamais renvoyé à un client.
- `authGithub` est asynchrone : mode officiel = jeton utilisateur renouvelé si
  besoin ; mode custom = JWT signé localement.
- Une erreur 401 de GitHub, un `invalid_grant` ou l'absence de jeton lèvent
  `UNAUTHORIZED` et vident les jetons stockés. Rien ne « semble marcher » à
  moitié.

### Auto-deploy sans passerelle centrale

Le mode officiel ne dépend d'aucun service central pour déployer :

- **Webhooks de dépôt** : possibles avec le jeton utilisateur si la personne a
  les droits d'administration sur le dépôt. `/api/deploy/github` et sa
  vérification de signature ne changent pas.
- **GitHub Actions / CI-CD** : inchangés.
- **App personnalisée** : ses webhooks restent inchangés.
- **Polling Git** : **non livré**. Une instance sans accès entrant ne peut donc
  pas encore détecter un push sans webhook. Le polling demande un ordonnanceur,
  une trace de SHA par service et une déduplication ; le poser à moitié
  déclencherait des déploiements en double ou manqués. À traiter dans une passe
  dédiée.

### Compromis opérationnel

Le mode officiel agit au nom d'une **personne**. Si cette personne quitte
l'organisation GitHub, perd l'accès aux dépôts ou révoque l'App, la connexion
s'arrête : les déploiements échouent avec une demande de réautorisation. C'est
le prix de l'absence de secret partagé. Un opérateur qui veut un compte de
service indépendant doit utiliser le mode `custom`.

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
| `drizzle/0223_loving_maddog.sql` | Table `github_device_authorization`, colonnes de jeton utilisateur sur `github` |

Les trois sont additives. Aucune donnée n'est supprimée ni renommée.

`githubConnectionRequestId` et `githubConnectionRequestExpiresAt` restent en
base pour que les lignes de la passe 2 se chargent encore, mais plus rien ne les
lit ni ne les écrit. Une connexion officielle créée par le service central n'a
ni jeton utilisateur ni installation vérifiée ici : elle apparaît comme « à
réautoriser » et se répare avec **Reauthorize**. Aucune conversion silencieuse
d'un credential machine en credential utilisateur n'est faite.

## 4. Tests

```bash
cd apps/notploy
npx vitest run --config __test__/vitest.config.ts __test__/git-provider
```

139 tests, dont 138 passent. Nouveaux fichiers :

- `__test__/git-provider/github-official-app.test.ts` (24 tests) : identifiants
  publics, disponibilité sans variable d'environnement, choix du mode, URL
  d'installation, parsing du code d'appareil, réponses `pending` / `slow_down` /
  `expired_token` / `access_denied`, expiration du jeton, installations.
- `__test__/git-provider/github-device-flow.test.ts` (18 tests, base et réseau
  simulés) : démarrage sans client secret, code chiffré, refus d'une autre
  organisation, attente, `slow_down`, expiration, refus, stockage chiffré des
  jetons, annulation, vérification de l'installation, jeton vivant, rotation du
  jeton de renouvellement, renouvellement concurrent, révocation.
- `__test__/git-provider/git-provider-tags.test.ts` (6 tests) : contrat
  capacité/implémentation, tags Gitea et Bitbucket, refus sans credentials.

Un test échoue déjà avant ces changements :
`git-provider-idor.test.ts` (« throws a TRPCError… »), à cause de deux copies de
`@trpc/server` résolues dans le processus de test.

## 5. Ce qui n'est pas vérifié

- Aucun appel au vrai GitHub : ni le *device flow*, ni le renouvellement, ni les
  installations réelles. Les tests simulent les réponses selon la documentation.
- Le polling Git et la déduplication des déploiements ne sont pas livrés (§1).
- Aucun test de bout en bout des adaptateurs Azure DevOps, Bitbucket DC, Gerrit,
  CodeCommit et Secure Source Manager.
- L'interface n'a pas été ouverte dans un navigateur : l'affichage du code, du
  statut d'attente et de la liste des installations n'a pas été regardé.
