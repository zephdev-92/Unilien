import { useState } from 'react'
import { useForm, useFieldArray } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { Box, Stack, Flex, Text, Switch, Collapsible } from '@chakra-ui/react'
import { AccessibleInput, AccessibleButton, AccessibleSelect } from '@/components/ui'
import { logger } from '@/lib/logger'
import type { Employer, EmergencyContact, PchType } from '@/types'
import { PCH_TYPE_LABELS, PCH_TARIFFS_2026, calcEnveloppePchTotale, totalPchHours } from '@/lib/pch/pchTariffs'
import { useHealthConsent } from '@/hooks/useHealthConsent'
import { HealthDataConsentModal } from '@/components/profile/HealthDataConsentModal'

const addressSchema = z.object({
  street: z.string().min(1, 'La rue est obligatoire'),
  city: z.string().min(1, 'La ville est obligatoire'),
  postalCode: z.string().regex(/^\d{5}$/, 'Code postal invalide (5 chiffres)'),
  country: z.string().default('France'),
})

const handicapCategories = [
  { value: '', label: 'Sélectionnez un type' },
  { value: 'moteur', label: 'Handicap moteur' },
  { value: 'visuel', label: 'Handicap visuel' },
  { value: 'auditif', label: 'Handicap auditif' },
  { value: 'cognitif', label: 'Handicap cognitif' },
  { value: 'psychique', label: 'Handicap psychique' },
  { value: 'polyhandicap', label: 'Polyhandicap' },
  { value: 'maladie_invalidante', label: 'Maladie invalidante' },
  { value: 'autre', label: 'Autre' },
]

const PCH_TYPES = Object.keys(PCH_TARIFFS_2026) as [PchType, ...PchType[]]

const pchAllocationSchema = z.object({
  type: z.enum(PCH_TYPES, { message: 'Choisissez un dispositif' }),
  hours: z.preprocess(
    (v) => (v === '' || v === undefined || Number.isNaN(v) ? undefined : Number(v)),
    z.number({ message: 'Heures requises' }).min(0, 'Minimum 0 h').max(744, 'Maximum 744 h/mois'),
  ),
})

const employerSchema = z.object({
  address: addressSchema,
  handicapType: z.string().optional(),
  handicapName: z.string().optional(),
  specificNeeds: z.string().optional(),
  cesuNumber: z.string().optional(),
  pchBeneficiary: z.boolean(),
  pchMonthlyAmount: z.preprocess(
    (v) => (v === '' || v === undefined || Number.isNaN(v) ? undefined : Number(v)),
    z.number().optional(),
  ),
  pchAllocations: z
    .array(pchAllocationSchema)
    .refine((list) => new Set(list.map((a) => a.type)).size === list.length, 'Chaque dispositif ne peut être ajouté qu\'une fois'),
})

type EmployerFormData = z.infer<typeof employerSchema>

interface EmployerSectionProps {
  employer?: Employer
  onSave: (data: Partial<Employer>) => Promise<void>
  section?: 'all' | 'situation' | 'emergency'
}

// Mock data for development
const defaultEmployer: Partial<Employer> = {
  address: {
    street: '',
    city: '',
    postalCode: '',
    country: 'France',
  },
  handicapType: '',
  handicapName: '',
  specificNeeds: '',
  cesuNumber: '',
  pchBeneficiary: false,
  pchMonthlyAmount: undefined,
  pchAllocations: [],
  emergencyContacts: [],
}

export function EmployerSection({ employer = defaultEmployer as Employer, onSave, section = 'all' }: EmployerSectionProps) {
  const [isLoading, setIsLoading] = useState(false)
  const [successMessage, setSuccessMessage] = useState<string | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const [showConsentModal, setShowConsentModal] = useState(false)
  const { hasConsent, loading: consentLoading, grantConsent } = useHealthConsent()
  const [emergencyContacts, setEmergencyContacts] = useState<EmergencyContact[]>(
    employer.emergencyContacts || []
  )

  const {
    register,
    control,
    handleSubmit,
    watch,
    setValue,
    formState: { errors },
  } = useForm<EmployerFormData>({
    resolver: zodResolver(employerSchema),
    defaultValues: {
      address: {
        street: employer.address?.street || '',
        city: employer.address?.city || '',
        postalCode: employer.address?.postalCode || '',
        country: employer.address?.country || 'France',
      },
      handicapType: employer.handicapType || '',
      handicapName: employer.handicapName || '',
      specificNeeds: employer.specificNeeds || '',
      cesuNumber: employer.cesuNumber || '',
      pchBeneficiary: employer.pchBeneficiary || false,
      pchMonthlyAmount: employer.pchMonthlyAmount,
      pchAllocations: employer.pchAllocations ?? [],
    },
  })

  const pchBeneficiary = watch('pchBeneficiary')
  const { fields: pchFields, append: appendPch, remove: removePch } = useFieldArray({ control, name: 'pchAllocations' })
  const pchAllocations = watch('pchAllocations') ?? []
  // Lignes complètes uniquement (heures saisies) pour l'estimation
  const filledPch = pchAllocations.filter((a) => a.type in PCH_TARIFFS_2026 && Number.isFinite(a.hours))
  const pchTotalHours = totalPchHours(filledPch)
  const pchEnveloppe = filledPch.length ? calcEnveloppePchTotale(filledPch) : null
  const unusedPchTypes = PCH_TYPES.filter((t) => !pchAllocations.some((a) => a.type === t))

  const onSubmit = async (data: EmployerFormData) => {
    try {
      setIsLoading(true)
      setSuccessMessage(null)
      setFormError(null)
      await onSave({
        ...data,
        emergencyContacts,
      })
      setSuccessMessage('Informations mises à jour avec succès')
      setTimeout(() => setSuccessMessage(null), 3000)
    } catch (error) {
      logger.error('Erreur mise à jour employeur:', error)
      setFormError('Erreur lors de la sauvegarde. Veuillez reessayer.')
    } finally {
      setIsLoading(false)
    }
  }

  const onValidationError = (validationErrors: Record<string, unknown>) => {
    const fields: string[] = []
    const addrErrors = validationErrors.address as Record<string, unknown> | undefined
    if (addrErrors?.street) fields.push('rue')
    if (addrErrors?.city) fields.push('ville')
    if (addrErrors?.postalCode) fields.push('code postal')
    const msg = fields.length > 0
      ? `Champs invalides : ${fields.join(', ')}`
      : 'Veuillez verifier les champs du formulaire'
    setFormError(msg)
    setTimeout(() => setFormError(null), 5000)
    logger.error('Validation employeur:', validationErrors)
  }

  const addEmergencyContact = () => {
    setEmergencyContacts([
      ...emergencyContacts,
      { name: '', phone: '', relationship: '' },
    ])
  }

  const removeEmergencyContact = (index: number) => {
    setEmergencyContacts(emergencyContacts.filter((_, i) => i !== index))
  }

  const updateEmergencyContact = (
    index: number,
    field: keyof EmergencyContact,
    value: string
  ) => {
    const updated = [...emergencyContacts]
    updated[index] = { ...updated[index], [field]: value }
    setEmergencyContacts(updated)
  }

  const showSituation = section === 'all' || section === 'situation'
  const showEmergency = section === 'all' || section === 'emergency'

  return (
    <Box as="form" onSubmit={handleSubmit(onSubmit, onValidationError)}>
    <Stack gap={6}>
      {/* Adresse */}
      {showSituation && (
      <Box
        bg="bg.surface"
        borderRadius="12px"
        borderWidth="1px"
        borderColor="border.default"
        p={6}
      >
        <Text fontSize="xl" fontWeight="semibold" mb={6}>
          Adresse
        </Text>

        <Stack gap={5}>
          <AccessibleInput
            label="Rue"
            type="text"
            autoComplete="street-address"
            error={errors.address?.street?.message}
            required
            {...register('address.street')}
          />

          <Flex gap={4} direction={{ base: 'column', md: 'row' }}>
            <Box flex={2}>
              <AccessibleInput
                label="Ville"
                type="text"
                autoComplete="address-level2"
                error={errors.address?.city?.message}
                required
                {...register('address.city')}
              />
            </Box>
            <Box flex={1}>
              <AccessibleInput
                label="Code postal"
                type="text"
                autoComplete="postal-code"
                error={errors.address?.postalCode?.message}
                required
                {...register('address.postalCode')}
              />
            </Box>
          </Flex>
        </Stack>
      </Box>
      )}

      {/* Informations médicales — consentement RGPD requis */}
      {showSituation && (
      <Box
        bg="bg.surface"
        borderRadius="12px"
        borderWidth="1px"
        borderColor="border.default"
        p={6}
      >
        <Text fontSize="xl" fontWeight="semibold" mb={6}>
          Informations complémentaires
        </Text>

        {!consentLoading && !hasConsent ? (
          <Box
            p={5}
            bg="warning.subtle"
            borderRadius="10px"
            borderWidth="1px"
            borderColor="warning.muted"
            textAlign="center"
          >
            <Text fontSize="sm" color="warning.fg" mb={1} fontWeight="600">
              Consentement requis
            </Text>
            <Text fontSize="sm" color="warning.fg" mb={4} lineHeight="1.6">
              La saisie de vos informations de santé (handicap, besoins, PCH) nécessite
              votre consentement explicite conformément à l'article 9 du RGPD.
            </Text>
            <AccessibleButton
              colorPalette="orange"
              size="sm"
              onClick={() => setShowConsentModal(true)}
            >
              Donner mon consentement
            </AccessibleButton>
          </Box>
        ) : (
        <Stack gap={5}>
          <AccessibleSelect
            label="Type de handicap"
            options={handicapCategories}
            helperText="Optionnel - aide les auxiliaires à mieux vous accompagner"
            {...register('handicapType')}
          />

          <AccessibleInput
            label="Nom ou précision du handicap"
            type="text"
            placeholder="Ex: Paraplégie, DMLA, Autisme..."
            helperText="Précisez votre situation si vous le souhaitez"
            {...register('handicapName')}
          />

          {/* Panneau depliable : Besoins, CESU & convention */}
          <Collapsible.Root>
            <Collapsible.Trigger asChild>
              <Box
                as="button"
                type="button"
                w="full"
                p={3}
                bg="bg.page"
                borderRadius="10px"
                borderWidth="1px"
                borderColor="border.default"
                cursor="pointer"
                _hover={{ bg: 'bg.surface.hover' }}
                textAlign="left"
              >
                <Flex justify="space-between" align="center">
                  <Text fontSize="sm" fontWeight="medium" color="text.secondary">
                    Besoins, CESU & convention
                  </Text>
                  <Box color="text.muted">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" width="16" height="16">
                      <polyline points="6 9 12 15 18 9" />
                    </svg>
                  </Box>
                </Flex>
              </Box>
            </Collapsible.Trigger>
            <Collapsible.Content>
              <Stack gap={5} pt={4}>
                <AccessibleInput
                  label="Besoins specifiques"
                  type="text"
                  placeholder="Precisions sur vos besoins..."
                  helperText="Optionnel"
                  {...register('specificNeeds')}
                />

                <AccessibleInput
                  label="Numero CESU"
                  type="text"
                  placeholder="Votre numero CESU"
                  helperText="Cheque Emploi Service Universel"
                  {...register('cesuNumber')}
                />

                <Box p={3} bg="brand.subtle" borderRadius="10px" borderWidth="1px" borderColor="brand.200">
                  <Text fontSize="sm" color="brand.700">
                    <Text as="span" fontWeight="medium">Convention applicable :</Text>{' '}
                    IDCC 3239 — Convention collective du particulier employeur
                  </Text>
                </Box>
              </Stack>
            </Collapsible.Content>
          </Collapsible.Root>

          <Flex
            justify="space-between"
            align="center"
            p={4}
            bg="bg.page"
            borderRadius="10px"
          >
            <Box>
              <Text fontWeight="medium">Bénéficiaire PCH</Text>
              <Text fontSize="sm" color="text.muted">
                Prestation de Compensation du Handicap
              </Text>
            </Box>
            <Switch.Root
              checked={pchBeneficiary}
              onCheckedChange={(details) => setValue('pchBeneficiary', details.checked)}
            >
              <Switch.HiddenInput aria-label="Bénéficiaire PCH" />
              <Switch.Control>
                <Switch.Thumb />
              </Switch.Control>
            </Switch.Root>
          </Flex>

          {pchBeneficiary && (
            <>
              <AccessibleInput
                label="Montant PCH mensuel (€)"
                type="number"
                placeholder="Ex: 1200"
                helperText="Montant total alloué par le Conseil Départemental"
                {...register('pchMonthlyAmount', { valueAsNumber: true })}
              />

              <Box>
                <Text fontWeight="medium">Dispositifs PCH</Text>
                <Text fontSize="sm" color="text.muted" mb={3}>
                  Heures accordées par votre plan de compensation, pour chaque dispositif
                </Text>
                <Stack gap={3}>
                  {pchFields.map((field, index) => (
                    <Flex key={field.id} gap={3} align="start" direction={{ base: 'column', sm: 'row' }}>
                      <Box flex={2} w="full">
                        <AccessibleSelect
                          label={`Dispositif ${index + 1}`}
                          // le type de la ligne + ceux pas encore utilisés (pas de doublon)
                          options={PCH_TYPES
                            .filter((t) => t === pchAllocations[index]?.type || unusedPchTypes.includes(t))
                            .map((t) => ({ value: t, label: PCH_TYPE_LABELS[t] }))}
                          error={errors.pchAllocations?.[index]?.type?.message}
                          {...register(`pchAllocations.${index}.type`)}
                        />
                      </Box>
                      <Box flex={1} w="full">
                        <AccessibleInput
                          label="Heures / mois"
                          type="number"
                          placeholder="Ex: 60"
                          error={errors.pchAllocations?.[index]?.hours?.message}
                          {...register(`pchAllocations.${index}.hours`, { valueAsNumber: true })}
                        />
                      </Box>
                      <AccessibleButton
                        size="sm"
                        variant="ghost"
                        colorPalette="red"
                        mt={{ base: 0, sm: 7 }}
                        onClick={() => removePch(index)}
                        accessibleLabel={`Supprimer le dispositif ${index + 1}`}
                      >
                        Supprimer
                      </AccessibleButton>
                    </Flex>
                  ))}
                  {unusedPchTypes.length > 0 && (
                    <AccessibleButton
                      size="sm"
                      variant="outline"
                      alignSelf="flex-start"
                      onClick={() => appendPch({ type: unusedPchTypes[0], hours: Number.NaN })}
                    >
                      + Ajouter un dispositif
                    </AccessibleButton>
                  )}
                </Stack>
              </Box>

              {pchEnveloppe !== null && (
                <Box
                  p={3}
                  bg="brand.subtle"
                  borderRadius="10px"
                  borderWidth="1px"
                  borderColor="brand.200"
                >
                  <Text fontSize="sm" color="brand.700">
                    <Text as="span" fontWeight="medium">Total :</Text>{' '}
                    {pchTotalHours.toLocaleString('fr-FR')} h/mois
                    {' — '}
                    <Text as="span" fontWeight="medium">Enveloppe estimée :</Text>{' '}
                    {Math.round(pchEnveloppe).toLocaleString('fr-FR')} €/mois
                  </Text>
                </Box>
              )}
            </>
          )}
        </Stack>
        )}

        <HealthDataConsentModal
          isOpen={showConsentModal}
          onClose={() => setShowConsentModal(false)}
          onConsent={grantConsent}
        />
      </Box>
      )}

      {/* Contacts d'urgence */}
      {showEmergency && (
      <Box
        bg="bg.surface"
        borderRadius="12px"
        borderWidth="1px"
        borderColor="border.default"
        p={6}
      >
        <Flex justify="space-between" align="center" mb={6}>
          <Box>
            <Text fontSize="xl" fontWeight="semibold">
              Contacts d'urgence
            </Text>
            <Text fontSize="sm" color="text.muted">
              Personnes à contacter en cas d'urgence
            </Text>
          </Box>
          <AccessibleButton
            size="sm"
            variant="outline"
            onClick={addEmergencyContact}
          >
            + Ajouter
          </AccessibleButton>
        </Flex>

        {emergencyContacts.length === 0 ? (
          <Text color="text.muted" textAlign="center" py={4}>
            Aucun contact d'urgence enregistré
          </Text>
        ) : (
          <Stack gap={4}>
            {emergencyContacts.map((contact, index) => (
              <Box
                key={index}
                p={4}
                bg="bg.page"
                borderRadius="10px"
                borderWidth="1px"
                borderColor="border.default"
              >
                <Flex justify="space-between" align="start" mb={4}>
                  <Text fontWeight="medium">Contact {index + 1}</Text>
                  <AccessibleButton
                    size="xs"
                    variant="ghost"
                    colorPalette="red"
                    onClick={() => removeEmergencyContact(index)}
                    accessibleLabel={`Supprimer le contact ${index + 1}`}
                  >
                    Supprimer
                  </AccessibleButton>
                </Flex>
                <Stack gap={3}>
                  <AccessibleInput
                    label="Nom"
                    type="text"
                    value={contact.name}
                    onChange={(e) =>
                      updateEmergencyContact(index, 'name', e.target.value)
                    }
                  />
                  <AccessibleInput
                    label="Téléphone"
                    type="tel"
                    value={contact.phone}
                    onChange={(e) =>
                      updateEmergencyContact(index, 'phone', e.target.value)
                    }
                  />
                  <AccessibleInput
                    label="Relation"
                    type="text"
                    placeholder="Ex: Fils, voisin..."
                    value={contact.relationship}
                    onChange={(e) =>
                      updateEmergencyContact(index, 'relationship', e.target.value)
                    }
                  />
                </Stack>
              </Box>
            ))}
          </Stack>
        )}
      </Box>
      )}

      {/* Bouton sauvegarder */}
      <Flex justify="flex-end" align="center" gap={3}>
        {formError && (
          <Text color="red.500" fontSize="sm" role="alert">
            {formError}
          </Text>
        )}
        {successMessage && (
          <Text color="success.fg" fontSize="sm" role="status">
            {successMessage}
          </Text>
        )}
        <AccessibleButton
          type="submit"
          colorPalette="brand"
          loading={isLoading}
          loadingText="Enregistrement..."
        >
          Enregistrer les modifications
        </AccessibleButton>
      </Flex>
    </Stack>
    </Box>
  )
}

export default EmployerSection
