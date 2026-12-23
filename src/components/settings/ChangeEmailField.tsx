import { useState } from 'react'
import { Field, Input } from '@chakra-ui/react'
import { GhostButton } from '@/components/ui'
import { logger } from '@/lib/logger'
import { requestEmailChange } from '@/services/profileService'

/** Email du compte : le changement n'est effectif qu'après confirmation par lien. */
export function ChangeEmailField({ email }: { email: string }) {
  const [value, setValue] = useState(email)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Retour du 1er des deux liens de confirmation (GoTrue redirige avec #message=...)
  const [info, setInfo] = useState<string | null>(() =>
    window.location.hash.includes('message=')
      ? "Première confirmation reçue. Cliquez aussi sur le lien envoyé à l'autre adresse."
      : null,
  )

  const newEmail = value.trim().toLowerCase()
  const changed = newEmail !== '' && newEmail !== email.toLowerCase()

  const handleSubmit = async () => {
    setSending(true)
    setError(null)
    setInfo(null)
    try {
      await requestEmailChange(newEmail)
      setInfo(
        email
          ? `Liens envoyés à ${email} et à ${newEmail} : cliquez sur les deux pour valider. D'ici là, votre adresse actuelle reste active.`
          : `Lien envoyé à ${newEmail} : cliquez dessus pour valider.`,
      )
    } catch (err) {
      logger.error("Erreur changement d'email:", err)
      setError(err instanceof Error ? err.message : "Erreur lors du changement d'email.")
    } finally {
      setSending(false)
    }
  }

  return (
    <Field.Root invalid={!!error}>
      <Field.Label>Adresse e-mail</Field.Label>
      <Input type="email" autoComplete="email" value={value} onChange={(e) => setValue(e.target.value)} />
      {error && <Field.ErrorText role="alert">{error}</Field.ErrorText>}
      {info && <Field.HelperText role="status">{info}</Field.HelperText>}
      {changed && (
        <GhostButton size="sm" onClick={handleSubmit} disabled={sending}>
          {sending ? 'Envoi…' : "Changer l'email"}
        </GhostButton>
      )}
    </Field.Root>
  )
}
