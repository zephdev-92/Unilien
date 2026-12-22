import { useCallback, useEffect, useState } from 'react'
import { Box, VStack, HStack, Text, Button, Card, Spinner, Center } from '@chakra-ui/react'
import { format } from 'date-fns'
import { fr } from 'date-fns/locale'
import { PrimaryButton } from '@/components/ui'
import { toaster } from '@/lib/toaster'
import { logger } from '@/lib/logger'
import {
  getCalendarConnection,
  startCalendarConnection,
  disconnectCalendar,
  type CalendarConnection,
  type CalendarProvider,
} from '@/services/calendarSyncService'
import { PanelHeader } from './SettingsShared'

const PROVIDERS = {
  google: {
    name: 'Google Agenda',
    disconnected: 'L’agenda « Unilien » a été supprimé de votre compte Google.',
  },
  outlook: {
    name: 'Outlook',
    // Microsoft ne permet pas à l'app de retirer elle-même son autorisation
    disconnected: 'L’agenda « Unilien » a été supprimé. Pour retirer aussi l’autorisation, ouvrez les applications autorisées de votre compte Microsoft.',
  },
} as const

const CALLBACK_MESSAGES = {
  connected: { type: 'success', title: 'Agenda connecté', description: 'Vos interventions apparaissent dans l’agenda « Unilien ».' },
  denied: { type: 'warning', title: 'Connexion annulée', description: 'L’accès à votre agenda n’a pas été autorisé.' },
  error: { type: 'error', title: 'Connexion impossible', description: 'Réessayez dans quelques minutes.' },
} as const

export function AgendaPanel() {
  const [connection, setConnection] = useState<CalendarConnection | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState<CalendarProvider | null>(null)

  const refresh = useCallback(async () => {
    try {
      setConnection(await getCalendarConnection())
    } catch (err) {
      logger.error('Erreur chargement connexion agenda:', err)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    refresh()
    // Retour du callback OAuth : /parametres?calendar=<résultat>#agenda
    const url = new URL(window.location.href)
    const result = url.searchParams.get('calendar') as keyof typeof CALLBACK_MESSAGES | null
    if (result && result in CALLBACK_MESSAGES) {
      toaster.create(CALLBACK_MESSAGES[result])
      url.searchParams.delete('calendar')
      window.history.replaceState(null, '', url.toString())
    }
  }, [refresh])

  const handleConnect = async (provider: CalendarProvider) => {
    setBusy(provider)
    try {
      window.location.assign(await startCalendarConnection(provider))
    } catch (err) {
      toaster.error({ title: err instanceof Error ? err.message : 'Connexion impossible' })
      setBusy(null)
    }
  }

  const handleDisconnect = async ({ provider }: CalendarConnection) => {
    setBusy(provider)
    try {
      await disconnectCalendar()
      setConnection(null)
      toaster.success({ title: `${PROVIDERS[provider].name} déconnecté`, description: PROVIDERS[provider].disconnected })
    } catch (err) {
      toaster.error({ title: err instanceof Error ? err.message : 'Erreur lors de la déconnexion' })
    } finally {
      setBusy(null)
    }
  }

  return (
    <VStack gap={6} align="stretch">
      <PanelHeader
        title="Agenda"
        subtitle="Retrouvez vos interventions dans votre agenda Google ou Outlook, mises à jour automatiquement."
      />

      <Card.Root>
        <Card.Body>
          {loading ? (
            <Center py={4} role="status" aria-live="polite"><Spinner size="md" color="brand.500" /></Center>
          ) : connection ? (
            <VStack align="stretch" gap={4}>
              <Box>
                <Text fontWeight="semibold">{PROVIDERS[connection.provider].name} connecté</Text>
                <Text fontSize="sm" color="text.muted">
                  Depuis le {format(connection.createdAt, 'd MMMM yyyy', { locale: fr })}
                  {connection.lastSyncedAt && ` · dernière synchronisation le ${format(connection.lastSyncedAt, "d MMMM 'à' HH'h'mm", { locale: fr })}`}
                </Text>
              </Box>
              {connection.syncError && (
                <Box px={4} py={3} borderRadius="md" bg="danger.subtle" borderWidth="1px" borderColor="danger.muted">
                  <Text fontSize="sm" color="danger.fg">{connection.syncError} Déconnectez puis reconnectez votre agenda.</Text>
                </Box>
              )}
              <HStack>
                <Button variant="outline" onClick={() => handleDisconnect(connection)} loading={busy !== null}>
                  Déconnecter {PROVIDERS[connection.provider].name}
                </Button>
              </HStack>
            </VStack>
          ) : (
            <VStack align="stretch" gap={4}>
              <Text fontSize="sm" color="text.muted">
                Unilien crée un agenda « Unilien » dans votre compte. Seuls l’horaire, le type
                d’intervention et un prénom (employeur ou auxiliaire) y sont copiés — jamais d’adresse
                ni d’information médicale.
              </Text>
              <Text fontSize="sm" color="text.muted">
                <strong>Google</strong> : Unilien n’a accès qu’à cet agenda, vos autres événements restent privés.
              </Text>
              <Text fontSize="sm" color="text.muted">
                <strong>Outlook</strong> : Microsoft ne propose pas d’accès limité à un seul agenda. L’autorisation
                demandée couvre tous vos agendas, mais Unilien ne lit et ne modifie que l’agenda « Unilien ».
              </Text>
              <HStack flexWrap="wrap">
                {(['google', 'outlook'] as const).map((provider) => (
                  <PrimaryButton
                    key={provider}
                    onClick={() => handleConnect(provider)}
                    loading={busy === provider}
                    disabled={busy !== null}
                  >
                    Connecter {PROVIDERS[provider].name}
                  </PrimaryButton>
                ))}
              </HStack>
            </VStack>
          )}
        </Card.Body>
      </Card.Root>
    </VStack>
  )
}
