# Synchro Google Agenda / Outlook

Un auxiliaire ou un employeur connecte son compte Google ou Microsoft (un seul à la fois) depuis **Paramètres > Agenda**. Unilien crée un agenda « Unilien » dans son compte et y copie les interventions (J-7 → J+90, hors annulées/absences) :

- **auxiliaire** : ses interventions, titre « Intervention · <prénom employeur> »
- **employeur** : toutes les interventions de son équipe, titre « Intervention · <prénom auxi> »

- **PR 1** : connexion / déconnexion OAuth + remplissage initial
- **PR 2** : synchro automatique à chaque création/modification/suppression d'intervention (triggers DB + pg_net)
- **PR 3** : Outlook (Microsoft Graph), même fonction et mêmes triggers, voir [Outlook](#outlook-microsoft-graph)

## Architecture

| Élément | Rôle |
|---|---|
| `supabase/migrations/007_calendar_connections.sql` | Table `calendar_connections` (1 ligne par user). Client : lecture des colonnes d'état seulement, jamais le token, aucune écriture |
| `supabase/migrations/008_calendar_auto_sync.sql` | Triggers `shifts` (insert/update/delete) et `calendar_connections` (delete) → `net.http_post` vers la fonction, après commit, sans bloquer l'écriture |
| `supabase/functions/google-calendar/` | `POST {action:'connect'}` → URL Google ; `GET ?code&state` → callback ; `POST {action:'disconnect'}` ; appels internes `sync-shift` / `cleanup` (header `x-calendar-sync-secret`) |
| `supabase/functions/_shared/googleCalendar.ts` | Chiffrement du token, state signé, appels API Calendar, construction des événements |
| `src/components/settings/AgendaPanel.tsx` | UI (rôles `employee` et `employer`, pas les aidants) |

**Sécurité**
- Scope `calendar.app.created` : Unilien ne voit et ne modifie que l'agenda qu'il a créé, pas les événements perso.
- Refresh token chiffré AES-GCM avec `CALENDAR_TOKEN_KEY` (hors base) : un dump de la BDD seul ne suffit pas.
- `state` OAuth signé HMAC (user id + expiration 10 min) : anti-CSRF, lie le callback au bon compte.
- Contenu des événements minimal : type, horaire, prénom de l'autre partie, lien vers l'app. Pas d'adresse, de notes ni de donnée de santé.
- Le callback Google n'a pas de JWT : nécessite `FUNCTIONS_VERIFY_JWT=false` (déjà le cas en prod).
- Appels internes (triggers) authentifiés par un secret dérivé de `CALENDAR_TOKEN_KEY` (HMAC), stocké dans le Vault de la base : pas de variable d'env en plus. `sync-shift` relit l'intervention en base et réconcilie (idempotent) : le payload ne décide de rien.

## Mise en place

### 1. Google Cloud Console (projet OAuth existant)

1. **APIs & Services > Library** : activer **Google Calendar API**.
2. **OAuth consent screen > Data access** : ajouter le scope `https://www.googleapis.com/auth/calendar.app.created`. Vérifier son classement (sensible ou non) : un scope sensible exige la vérification de l'app (cf. `docs/OAUTH_PUBLISHER_VERIFICATION.md`) ; sans elle, écran « application non validée » et 100 utilisateurs max.
3. **Credentials** : créer un client OAuth « Web application » dédié (recommandé, pour ne pas mélanger avec le login Google de GoTrue), avec les **Authorized redirect URIs** :
   - prod : `https://api.unilien.app/functions/v1/google-calendar`
   - staging : `https://api-staging.unilien.app/functions/v1/google-calendar`

### 2. VPS (prod `/opt/supabase/docker`, staging `/opt/supabase-staging/docker`)

Dans `.env` :

```bash
GOOGLE_CALENDAR_CLIENT_ID=...
GOOGLE_CALENDAR_CLIENT_SECRET=...
CALENDAR_TOKEN_KEY=$(openssl rand -base64 48)   # une clé différente par stack, ne JAMAIS la changer ensuite
SITE_URL=https://unilien.app                     # staging : https://staging.unilien.app
```

Dans `docker-compose.yml`, service `functions` > `environment` :

```yaml
      GOOGLE_CALENDAR_CLIENT_ID: ${GOOGLE_CALENDAR_CLIENT_ID}
      GOOGLE_CALENDAR_CLIENT_SECRET: ${GOOGLE_CALENDAR_CLIENT_SECRET}
      CALENDAR_TOKEN_KEY: ${CALENDAR_TOKEN_KEY}
      SITE_URL: ${SITE_URL}
```

> **Piège redirect URI** : la fonction construit l'URI de retour avec `SUPABASE_PUBLIC_URL`. En prod, cette variable globale vaut l'IP `http://51.178.81.109:8000` (utilisée par Studio/Storage, ne pas la changer) → Google bloque (`redirect_uri_mismatch`). Dans le service `functions` uniquement : `SUPABASE_PUBLIC_URL: ${API_EXTERNAL_URL}`.

Puis (`restart` ne relit pas `.env`) :

```bash
docker compose up -d --force-recreate --no-deps functions
```

> Changer `CALENDAR_TOKEN_KEY` rend tous les tokens stockés illisibles : les auxis devront reconnecter leur agenda.

### 3. Migrations

```bash
docker exec -i <db-container> psql -U postgres -d postgres < supabase/migrations/007_calendar_connections.sql
docker exec -i <db-container> psql -U postgres -d postgres < supabase/migrations/008_calendar_auto_sync.sql
```

Puis le secret des triggers (sur le VPS, rien ne s'affiche ; `<docker-dir>` et `<db-container>` de la stack) :

```bash
KEY=$(sudo grep '^CALENDAR_TOKEN_KEY=' <docker-dir>/.env | cut -d= -f2-)
HEX=$(printf 'hmac:%s' "$KEY" | sha256sum | cut -d' ' -f1)
SECRET=$(printf 'calendar-sync' | openssl dgst -sha256 -mac HMAC -macopt hexkey:$HEX -binary | base64 | tr '+/' '-_' | tr -d '=\n')
# Le secret passe par stdin (pas dans les arguments de processus) ; base64url → pas de quote à échapper
printf "select vault.create_secret('%s', 'calendar_sync_secret');" "$SECRET" | docker exec -i <db-container> psql -U postgres
unset KEY HEX SECRET
```

Sans ce secret, les triggers ne font rien. Si `CALENDAR_TOKEN_KEY` change, le recalculer (`vault.update_secret`).

### 4. Staging

Le callback passe par `api-staging.unilien.app`, qui n'a pas de basic auth (seul `staging.unilien.app` en a) : rien à exclure dans Caddy.

## Outlook (Microsoft Graph)

Code : `supabase/functions/_shared/outlookCalendar.ts` (mêmes exports que `googleCalendar.ts`). Différences avec Google :

- **Accès large** : pas de scope limité à l'agenda créé. `Calendars.ReadWrite` couvre tous les agendas du compte ; le code ne touche que `calendar_id`. Le panneau Agenda et la page confidentialité le disent. Un vol des tokens **et** de `CALENDAR_TOKEN_KEY` exposerait donc tous les agendas Outlook connectés.
- **Pas de révocation par l'app** : la déconnexion supprime l'agenda et notre token ; l'utilisateur retire l'autorisation depuis son compte Microsoft.
- **Refresh token tournant** : restocké à chaque synchro. Sans aucune synchro pendant ~90 jours, il expire → `sync_error`, reconnexion nécessaire.
- **Id d'événement** : non choisissable, l'id d'intervention est dans une propriété étendue (`UnilienShiftId`).

### Mise en place

1. **Entra admin center > App registrations > New registration** : app dédiée (séparée du login), comptes « any organizational directory **and personal Microsoft accounts** ».
2. **Authentication > Web** (pas SPA : tokens limités à 24 h), redirect URI : les mêmes que Google (`.../functions/v1/google-calendar`, le `state` signé porte le fournisseur).
3. **API permissions > Microsoft Graph > Delegated** : `Calendars.ReadWrite` et `offline_access`.
4. **Certificates & secrets** : créer un secret et **noter sa date d'expiration** : passée cette date, toutes les synchros Outlook échouent.
5. `.env` puis service `functions` du `docker-compose.yml` :

```bash
OUTLOOK_CALENDAR_CLIENT_ID=...
OUTLOOK_CALENDAR_CLIENT_SECRET=...
```

```yaml
      OUTLOOK_CALENDAR_CLIENT_ID: ${OUTLOOK_CALENDAR_CLIENT_ID}
      OUTLOOK_CALENDAR_CLIENT_SECRET: ${OUTLOOK_CALENDAR_CLIENT_SECRET}
```

6. `docker compose up -d --force-recreate --no-deps functions`
7. Migration `009_outlook_calendar.sql`, **avant** la release.

## Test manuel

1. Se connecter en auxiliaire → Paramètres > Agenda → **Connecter Google Agenda**.
2. Accepter → retour sur l'onglet Agenda, toast « Google Agenda connecté ».
3. Dans Google Agenda : un agenda « Unilien » avec les interventions à venir (nuits et gardes 24h finissent le lendemain).
4. Refuser le consentement → toast « Connexion annulée », aucune ligne en base.
5. **Déconnecter** → l'agenda « Unilien » disparaît du compte Google, ligne supprimée.

6. Agenda connecté : créer / déplacer / annuler / supprimer une intervention → l'événement suit en quelques secondes. Vérifier côté base : `select id, status_code from net._http_response order by id desc limit 5` (200 attendu) et `sync_error` vide.

## Limites connues

- Chaque modification rafraîchit le token Google et fait un appel par partie connectée : une création en masse (planning du mois) = autant d'appels. Suffisant au volume actuel ; regrouper par lot si ça devient un problème.
- Une synchro en échec (Google indisponible) n'est pas rejouée : `sync_error` s'affiche jusqu'à la prochaine modification réussie, ou déconnexion/reconnexion.
