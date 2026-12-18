import { useCallback, useEffect, useState } from 'react'
import { Box, VStack, HStack, Text, Button, Card, Spinner, Center } from '@chakra-ui/react'
import { format } from 'date-fns'
import { fr } from 'date-fns/locale'
import { PrimaryButton } from '@/components/ui'
import { toaster } from '@/lib/toaster'
import { logger } from '@/lib/logger'
import {
  getCalendarConnection,
  startGoogleCalendarConnection,
  disconnectGoogleCalendar,
  type CalendarConnection,
} from '@/services/calendarSyncService'
import { PanelHeader } from './SettingsShared'

const CALLBACK_MESSAGES = {
  connected: { type: 'success', title: 'Google Agenda connecté', description: 'Vos interventions apparaissent dans l’agenda « Unilien ».' },
  denied: { type: 'warning', title: 'Connexion annulée', description: 'L’accès à Google Agenda n’a pas été autorisé.' },
  error: { type: 'error', title: 'Connexion impossible', description: 'Réessayez dans quelques minutes.' },
} as const

export function AgendaPanel() {
  const [connection, setConnection] = useState<CalendarConnection | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)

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

  const handleConnect = async () => {
    setBusy(true)
    try {
      window.location.assign(await startGoogleCalendarConnection())
    } catch (err) {
      toaster.error({ title: err instanceof Error ? err.message : 'Connexion impossible' })
      setBusy(false)
    }
  }

  const handleDisconnect = async () => {
    setBusy(true)
    try {
      await disconnectGoogleCalendar()
      setConnection(null)
      toaster.success({ title: 'Google Agenda déconnecté', description: 'L’agenda « Unilien » a été supprimé de votre compte Google.' })
    } catch (err) {
      toaster.error({ title: err instanceof Error ? err.message : 'Erreur lors de la déconnexion' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <VStack gap={6} align="stretch">
      <PanelHeader
        title="Agenda"
        subtitle="Retrouvez vos interventions dans votre agenda Google, mises à jour automatiquement."
      />

      <Card.Root>
        <Card.Body>
          {loading ? (
            <Center py={4} role="status" aria-live="polite"><Spinner size="md" color="brand.500" /></Center>
          ) : connection ? (
            <VStack align="stretch" gap={4}>
              <Box>
                <Text fontWeight="semibold">Google Agenda connecté</Text>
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
                <Button variant="outline" onClick={handleDisconnect} loading={busy}>
                  Déconnecter Google Agenda
                </Button>
              </HStack>
            </VStack>
          ) : (
            <VStack align="stretch" gap={4}>
              <Text fontSize="sm" color="text.muted">
                Unilien crée un agenda « Unilien » dans votre compte Google et n’a accès qu’à celui-là :
                vos autres événements restent privés. Seuls l’horaire, le type d’intervention et un prénom
                (employeur ou auxiliaire) y sont copiés — jamais d’adresse ni d’information médicale.
              </Text>
              <HStack>
                <PrimaryButton onClick={handleConnect} loading={busy}>
                  Connecter Google Agenda
                </PrimaryButton>
              </HStack>
            </VStack>
          )}
        </Card.Body>
      </Card.Root>
    </VStack>
  )
}
