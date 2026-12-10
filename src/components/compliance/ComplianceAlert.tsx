/**
 * Composant d'alerte de conformité
 * Affiche les erreurs bloquantes et avertissements de manière accessible
 */

import {
  Box,
  Stack,
  Flex,
  Text,
  Collapsible,
  Badge,
} from '@chakra-ui/react'
import type { ComplianceResult, ComplianceError, ComplianceWarning } from '@/types'
import { AccessibleButton } from '@/components/ui'

interface ComplianceAlertProps {
  result: ComplianceResult
  onDismiss?: () => void
}

export function ComplianceAlert({
  result,
  onDismiss,
}: ComplianceAlertProps) {
  if (result.valid && result.warnings.length === 0) {
    return null
  }

  const hasErrors = result.errors.length > 0
  const hasWarnings = result.warnings.length > 0

  return (
    <Box
      role="alert"
      aria-live="polite"
      borderRadius="12px"
      overflow="hidden"
    >
      {/* Erreurs bloquantes */}
      {hasErrors && (
        <Box
          bg="danger.subtle"
          borderWidth="1px"
          borderColor="danger.muted"
          p={4}
          mb={hasWarnings ? 3 : 0}
        >
          <Flex align="center" gap={2} mb={2}>
            <Text fontSize="xl" aria-hidden="true">
              🚫
            </Text>
            <Text fontWeight="bold" color="danger.fg" fontSize="lg">
              Intervention non conforme
            </Text>
            <Badge colorPalette="red" ml="auto">
              {result.errors.length} erreur{result.errors.length > 1 ? 's' : ''}
            </Badge>
          </Flex>

          <Stack gap={2}>
            {result.errors.map((error, index) => (
              <ErrorItem key={`${error.code}-${index}`} error={error} />
            ))}
          </Stack>
        </Box>
      )}

      {/* Avertissements */}
      {hasWarnings && (
        <Box
          bg="warning.subtle"
          borderWidth="1px"
          borderColor="warning.muted"
          p={4}
        >
          <Flex align="center" gap={2} mb={2}>
            <Text fontSize="xl" aria-hidden="true">
              ⚠️
            </Text>
            <Text fontWeight="bold" color="warning.fg" fontSize="lg">
              Attention
            </Text>
            <Badge colorPalette="orange" ml="auto">
              {result.warnings.length} avertissement{result.warnings.length > 1 ? 's' : ''}
            </Badge>
          </Flex>

          <Stack gap={2}>
            {result.warnings.map((warning, index) => (
              <WarningItem key={`${warning.code}-${index}`} warning={warning} />
            ))}
          </Stack>

          {onDismiss && (
            <Flex justify="flex-end" mt={3}>
              <AccessibleButton
                size="sm"
                variant="ghost"
                onClick={onDismiss}
              >
                Continuer quand même
              </AccessibleButton>
            </Flex>
          )}
        </Box>
      )}
    </Box>
  )
}

// Composant pour une erreur
function ErrorItem({ error }: { error: ComplianceError }) {
  return (
    <Collapsible.Root>
      <Collapsible.Trigger asChild>
        <Box
          as="button"
          w="full"
          textAlign="left"
          p={3}
          bg="bg.surface"
          borderRadius="10px"
          borderWidth="1px"
          borderColor="danger.muted"
          _hover={{ borderColor: 'red.400' }}
          _focusVisible={{
            outline: '2px solid',
            outlineColor: 'red.500',
            outlineOffset: '2px',
          }}
        >
          <Text color="danger.fg" fontWeight="medium">
            {error.message}
          </Text>
          <Text color="danger.fg" fontSize="sm" mt={1}>
            Cliquez pour voir la règle applicable
          </Text>
        </Box>
      </Collapsible.Trigger>
      <Collapsible.Content>
        <Box
          p={3}
          bg="danger.muted"
          borderRadius="10px"
          borderTopRadius={0}
          mt={-1}
        >
          <Text fontSize="sm" color="danger.fg" fontStyle="italic">
            📖 {error.rule}
          </Text>
        </Box>
      </Collapsible.Content>
    </Collapsible.Root>
  )
}

// Composant pour un avertissement
function WarningItem({ warning }: { warning: ComplianceWarning }) {
  return (
    <Collapsible.Root>
      <Collapsible.Trigger asChild>
        <Box
          as="button"
          w="full"
          textAlign="left"
          p={3}
          bg="bg.surface"
          borderRadius="10px"
          borderWidth="1px"
          borderColor="warning.muted"
          _hover={{ borderColor: 'orange.400' }}
          _focusVisible={{
            outline: '2px solid',
            outlineColor: 'orange.500',
            outlineOffset: '2px',
          }}
        >
          <Text color="warning.fg" fontWeight="medium">
            {warning.message}
          </Text>
          <Text color="warning.fg" fontSize="sm" mt={1}>
            Cliquez pour voir la règle applicable
          </Text>
        </Box>
      </Collapsible.Trigger>
      <Collapsible.Content>
        <Box
          p={3}
          bg="warning.muted"
          borderRadius="10px"
          borderTopRadius={0}
          mt={-1}
        >
          <Text fontSize="sm" color="warning.fg" fontStyle="italic">
            📖 {warning.rule}
          </Text>
        </Box>
      </Collapsible.Content>
    </Collapsible.Root>
  )
}

export default ComplianceAlert
