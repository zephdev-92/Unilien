import { useState } from 'react'
import { Box, Flex, Stack, Text } from '@chakra-ui/react'
import { AccessibleButton, AccessibleInput } from '@/components/ui'
import { logger } from '@/lib/logger'
import { toaster } from '@/lib/toaster'
import { sendEmployeeInvitation } from '@/services/auxiliaryService'

interface PendingInvitationPanelProps {
  employerId: string
  employeeId: string
  /** Email déjà connu du salarié (sinon champ à remplir pour l'inviter) */
  email?: string
  onInvited: () => void
}

/**
 * Salarié ajouté sans compte : l'employeur l'invite par email, ou copie un
 * lien d'invitation à lui envoyer lui-même (SMS, WhatsApp...).
 */
export function PendingInvitationPanel({ employerId, employeeId, email, onInvited }: PendingInvitationPanelProps) {
  const [emailInput, setEmailInput] = useState(email ?? '')
  const [pending, setPending] = useState<'email' | 'link' | 'none' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [link, setLink] = useState<string | null>(null)

  const newEmail = emailInput.trim().toLowerCase()
  const emailChanged = newEmail !== '' && newEmail !== (email ?? '').toLowerCase()

  const invite = async (delivery: 'email' | 'link' | 'none') => {
    setPending(delivery)
    setError(null)
    try {
      const result = await sendEmployeeInvitation({
        employerId,
        employeeId,
        delivery,
        email: emailInput.trim() || undefined,
      })
      if (delivery === 'email') {
        toaster.success({ title: 'Invitation envoyée', description: emailInput.trim() })
        onInvited()
      } else if (delivery === 'none') {
        setLink(null) // annulé côté serveur
        toaster.success({ title: 'Email enregistré', description: emailInput.trim() })
        onInvited()
      } else if (result.link) {
        setLink(result.link)
        // Le lien reste affiché si le presse-papiers est refusé
        await navigator.clipboard?.writeText(result.link)?.then(
          () => toaster.success({ title: "Lien d'invitation copié" }),
          () => undefined,
        )
      }
    } catch (err) {
      logger.error('Erreur invitation auxiliaire:', err)
      setError(err instanceof Error ? err.message : "Erreur lors de l'invitation")
    } finally {
      setPending(null)
    }
  }

  return (
    <Box p={4} bg="brand.subtle" borderRadius="10px" borderWidth="1px" borderColor="brand.200">
      <Text fontWeight="semibold" color="brand.700">Pas encore inscrit</Text>
      <Text fontSize="sm" color="brand.700" mb={3}>
        Vous pouvez déjà le planifier. Invitez-le pour qu'il accède à son planning.
      </Text>

      <Stack gap={3}>
        <AccessibleInput
          label="Email du salarié"
          type="email"
          placeholder="auxiliaire@email.com"
          value={emailInput}
          onChange={(e) => setEmailInput(e.target.value)}
        />

        {error && (
          <Text fontSize="sm" color="danger.fg" role="alert">{error}</Text>
        )}

        <Flex gap={2} flexWrap="wrap">
          <AccessibleButton
            size="sm"
            colorPalette="brand"
            onClick={() => invite('email')}
            loading={pending === 'email'}
            disabled={!emailInput.trim() || pending !== null}
          >
            Envoyer par email
          </AccessibleButton>
          <AccessibleButton
            size="sm"
            variant="outline"
            onClick={() => invite('link')}
            loading={pending === 'link'}
            disabled={!emailInput.trim() || pending !== null}
          >
            Copier le lien d'invitation
          </AccessibleButton>
          {emailChanged && (
            <AccessibleButton
              size="sm"
              variant="ghost"
              onClick={() => invite('none')}
              loading={pending === 'none'}
              disabled={pending !== null}
            >
              Enregistrer l'email sans inviter
            </AccessibleButton>
          )}
        </Flex>

        {link && (
          <AccessibleInput
            label="Lien à envoyer par SMS ou messagerie (usage unique)"
            value={link}
            readOnly
            onFocus={(e) => e.target.select()}
          />
        )}
      </Stack>
    </Box>
  )
}
