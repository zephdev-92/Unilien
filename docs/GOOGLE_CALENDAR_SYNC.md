# Synchro Google Agenda des auxiliaires

Un auxiliaire ou un employeur connecte son compte Google depuis **Paramètres > Agenda**. Unilien crée un agenda « Unilien » dans son compte et y copie les interventions (J-7 → J+90, hors annulées/absences) :

- **auxiliaire** : ses interventions, titre « Intervention · <prénom employeur> »
- **employeur** : toutes les interventions de son équipe, titre « Intervention · <prénom auxi> »

- **PR 1** (ce document) : connexion / déconnexion OAuth + remplissage initial
- **PR 2** : synchro automatique à chaque création/modification/suppression d'intervention
- **PR 3** : Outlook (Microsoft Graph)

## Architecture

| Élément | Rôle |
|---|---|
| `supabase/migrations/007_calendar_connections.sql` | Table `calendar_connections` (1 ligne par user). Client : lecture des colonnes d'état seulement, jamais le token, aucune écriture |
| `supabase/functions/google-calendar/` | `POST {action:'connect'}` → URL Google ; `GET ?code&state` → callback ; `POST {action:'disconnect'}` |
| `supabase/functions/_shared/googleCalendar.ts` | Chiffrement du token, state signé, appels API Calendar, construction des événements |
| `src/components/settings/AgendaPanel.tsx` | UI (rôles `employee` et `employer`, pas les aidants) |

**Sécurité**
- Scope `calendar.app.created` : Unilien ne voit et ne modifie que l'agenda qu'il a créé, pas les événements perso.
- Refresh token chiffré AES-GCM avec `CALENDAR_TOKEN_KEY` (hors base) : un dump de la BDD seul ne suffit pas.
- `state` OAuth signé HMAC (user id + expiration 10 min) : anti-CSRF, lie le callback au bon compte.
- Contenu des événements minimal : type, horaire, prénom de l'autre partie, lien vers l'app. Pas d'adresse, de notes ni de donnée de santé.
- Le callback Google n'a pas de JWT : nécessite `FUNCTIONS_VERIFY_JWT=false` (déjà le cas en prod).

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

Puis (`restart` ne relit pas `.env`) :

```bash
docker compose up -d --force-recreate --no-deps functions
```

> Changer `CALENDAR_TOKEN_KEY` rend tous les tokens stockés illisibles : les auxis devront reconnecter leur agenda.

### 3. Migration

```bash
docker exec -i <db-container> psql -U postgres -d postgres < supabase/migrations/007_calendar_connections.sql
```

### 4. Staging

Le callback passe par `api-staging.unilien.app`, qui n'a pas de basic auth (seul `staging.unilien.app` en a) : rien à exclure dans Caddy.

## Test manuel

1. Se connecter en auxiliaire → Paramètres > Agenda → **Connecter Google Agenda**.
2. Accepter → retour sur l'onglet Agenda, toast « Google Agenda connecté ».
3. Dans Google Agenda : un agenda « Unilien » avec les interventions à venir (nuits et gardes 24h finissent le lendemain).
4. Refuser le consentement → toast « Connexion annulée », aucune ligne en base.
5. **Déconnecter** → l'agenda « Unilien » disparaît du compte Google, ligne supprimée.

## Limites connues

- Pas encore de synchro des modifications (PR 2) : il faut déconnecter/reconnecter pour rafraîchir.
- Suppression du compte Unilien : la ligne part en cascade, mais l'agenda « Unilien » reste chez Google (à traiter en PR 2).
