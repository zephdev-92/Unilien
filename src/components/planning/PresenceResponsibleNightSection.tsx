import { Box, Flex, Text } from '@chakra-ui/react'
import { AccessibleInput } from '@/components/ui'
import { REQUALIFICATION_THRESHOLD } from '@/hooks/useShiftRequalification'
import { formatHoursCompact } from '@/lib/formatHours'

interface EditProps {
  mode: 'edit'
  durationHours: number
  nightInterventionsCount: number
  isRequalified: boolean
  onInterventionCountChange: (count: number) => void
}

interface ViewProps {
  mode: 'view'
  displayDuration: number
  nightInterventionsCount: number | null
  isRequalified: boolean | null
}

type Props = EditProps | ViewProps

/**
 * Affiche le panneau de présence responsable de nuit (Art. 148 IDCC 3239).
 * - Mode `edit` : saisie des interventions + alerte requalification + résumé indemnité
 * - Mode `view` : affichage compact lecture seule
 */
export function PresenceResponsibleNightSection(props: Props) {
  if (props.mode === 'view') {
    const { displayDuration, nightInterventionsCount, isRequalified } = props
    return (
      <Box p={3} bg="purple.50" borderRadius="10px">
        <Text fontSize="sm" fontWeight="medium" color="purple.800" mb={2}>
          Présence responsable de nuit
        </Text>
        {nightInterventionsCount != null && nightInterventionsCount > 0 && (
          <Text fontSize="sm" color="text.secondary" mb={1}>
            {nightInterventionsCount} intervention{nightInterventionsCount > 1 ? 's' : ''} pendant la nuit
          </Text>
        )}
        {isRequalified && (
          <Box p={2} bg="warning.muted" borderRadius="10px" mt={1} mb={2}>
            <Text fontSize="xs" fontWeight="bold" color="warning.fg">
              Requalifié en travail effectif (Art. 148 IDCC 3239)
            </Text>
          </Box>
        )}
        <Flex justify="space-between" align="center">
          <Text fontSize="sm" color="text.muted">
            {isRequalified ? 'Rémunération (100%)' : 'Indemnité forfaitaire (×1/4)'}
          </Text>
          <Text fontSize="sm" fontWeight="bold" color={isRequalified ? 'warning.fg' : 'purple.700'}>
            {isRequalified
              ? `${formatHoursCompact(displayDuration)} effectives`
              : `${formatHoursCompact(displayDuration * 0.25)} équiv.`
            }
          </Text>
        </Flex>
      </Box>
    )
  }

  const { durationHours, nightInterventionsCount, isRequalified, onInterventionCountChange } = props
  return (
    <Box p={4} bg="purple.50" borderRadius="12px" borderWidth="1px" borderColor="purple.200">
      <Text fontWeight="medium" color="purple.800" mb={2}>
        Présence responsable de nuit
      </Text>
      <Text fontSize="sm" color="purple.700" mb={3}>
        L'auxiliaire dort sur place et intervient si besoin.
        Indemnité forfaitaire d'au moins 1/4 du salaire horaire (Art. 148 IDCC 3239).
      </Text>
      <Box mb={3}>
        <AccessibleInput
          label="Nombre d'interventions pendant la nuit"
          type="number"
          helperText="Chaque intervention (change, aide, urgence...) doit être comptée"
          value={nightInterventionsCount}
          onChange={(e) => onInterventionCountChange(Math.max(0, parseInt(e.target.value) || 0))}
        />
      </Box>
      {isRequalified && (
        <Box p={3} bg="warning.muted" borderRadius="10px" borderWidth="1px" borderColor="warning.muted" mb={3}>
          <Text fontWeight="bold" color="warning.fg" fontSize="sm">
            Requalification en travail effectif
          </Text>
          <Text fontSize="xs" color="warning.fg" mt={1}>
            {nightInterventionsCount} interventions (seuil : {REQUALIFICATION_THRESHOLD}).
            Toute la plage est requalifiée en travail effectif et rémunérée à 100%
            au lieu du forfaitaire 1/4 (Art. 148 IDCC 3239).
          </Text>
        </Box>
      )}
      {durationHours > 0 && (
        <Box p={3} bg="bg.surface" borderRadius="10px">
          <Flex justify="space-between" align="center">
            <Text fontSize="sm" color="text.muted">Durée de présence</Text>
            <Text fontSize="sm" fontWeight="medium">{formatHoursCompact(durationHours)}</Text>
          </Flex>
          <Flex justify="space-between" align="center" mt={1}>
            <Text fontSize="sm" color="text.muted">
              {isRequalified ? 'Rémunération (100% — requalifié)' : 'Indemnité forfaitaire (×1/4)'}
            </Text>
            <Text fontSize="sm" fontWeight="bold" color={isRequalified ? 'warning.fg' : 'purple.700'}>
              {isRequalified
                ? `${formatHoursCompact(durationHours)} effectives`
                : `${formatHoursCompact(durationHours * 0.25)} équiv.`
              }
            </Text>
          </Flex>
          {nightInterventionsCount > 0 && !isRequalified && (
            <Text fontSize="xs" color="text.muted" mt={2}>
              {nightInterventionsCount} intervention{nightInterventionsCount > 1 ? 's' : ''} — les interventions sont rémunérées en travail effectif avec majoration nuit (+20%)
            </Text>
          )}
        </Box>
      )}
    </Box>
  )
}
