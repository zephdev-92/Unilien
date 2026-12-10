import {
  Dialog,
  Portal,
  Box,
  Stack,
  Flex,
  Text,
  Steps,
  Checkbox,
} from '@chakra-ui/react'
import { format, addMonths } from 'date-fns'
import { AccessibleInput, AccessibleSelect, AccessibleButton } from '@/components/ui'
import { useNewContractForm } from '@/hooks/useNewContractForm'
import { ContractLeaveHistorySection } from './ContractLeaveHistorySection'

interface NewContractModalProps {
  isOpen: boolean
  onClose: () => void
  employerId: string
  onSuccess: () => void
}

export function NewContractModal({
  isOpen,
  onClose,
  employerId,
  onSuccess,
}: NewContractModalProps) {
  const {
    step,
    setStep,
    foundEmployee,
    setFoundEmployee,
    isSearching,
    isSubmitting,
    searchError,
    submitError,
    showNewEmployeeForm,
    openNewEmployeeForm,
    isCreatingEmployee,
    createdEmployee,
    createEmployeeError,
    onCreateEmployee,
    searchForm,
    newEmployeeForm,
    contractForm,
    watchContractType,
    isRetroactive,
    leaveYearInfo,
    suggestedMonths,
    leavePreview,
    monthlyEstimate,
    reset,
    onSearch,
    onSubmitContract,
  } = useNewContractForm({ employerId, onSuccess })

  const handleClose = () => {
    reset()
    onClose()
  }

  return (
    <Dialog.Root open={isOpen} onOpenChange={(e) => !e.open && handleClose()}>
      <Portal>
        <Dialog.Backdrop bg="blackAlpha.600" />
        <Dialog.Positioner>
          <Dialog.Content
            bg="bg.surface"
            borderRadius="12px"
            maxW="500px"
            w="90vw"
            maxH="90vh"
            overflow="auto"
          >
            <Dialog.Header p={6} borderBottomWidth="1px" borderColor="border.default">
              <Dialog.Title fontSize="lg" fontWeight={700} color="brand.500">
                Ajouter un auxiliaire
              </Dialog.Title>
              <Dialog.CloseTrigger position="absolute" top={4} right={4} asChild>
                <AccessibleButton variant="ghost" size="sm" accessibleLabel="Fermer" color="brand.500">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" width="18" height="18"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                </AccessibleButton>
              </Dialog.CloseTrigger>
            </Dialog.Header>

            <Dialog.Body p={6}>
              <Steps.Root step={step} count={2} mb={6}>
                <Steps.List>
                  <Steps.Item index={0}>
                    <Steps.Trigger>
                      <Steps.Indicator />
                      <Steps.Title>Rechercher</Steps.Title>
                    </Steps.Trigger>
                    <Steps.Separator />
                  </Steps.Item>
                  <Steps.Item index={1}>
                    <Steps.Trigger>
                      <Steps.Indicator />
                      <Steps.Title>Contrat</Steps.Title>
                    </Steps.Trigger>
                  </Steps.Item>
                </Steps.List>
              </Steps.Root>

              {/* Etape 1 : Recherche auxiliaire */}
              {step === 0 && (
                <Stack gap={4}>
                  <form onSubmit={searchForm.handleSubmit(onSearch)}>
                    <Stack gap={4}>
                      <Text color="text.muted">
                        Recherchez l'auxiliaire par son adresse email.
                      </Text>

                      <AccessibleInput
                        label="Email de l'auxiliaire"
                        type="email"
                        placeholder="auxiliaire@email.com"
                        error={searchForm.formState.errors.email?.message}
                        required
                        {...searchForm.register('email')}
                      />

                      {searchError && !showNewEmployeeForm && (
                        <Box p={4} bg="warning.subtle" borderRadius="10px">
                          <Text color="warning.fg">{searchError}</Text>
                        </Box>
                      )}

                      <AccessibleButton
                        type="submit"
                        bg="brand.500"
                        color="white"
                        _hover={{ bg: 'brand.600' }}
                        loading={isSearching}
                        loadingText="Recherche..."
                      >
                        Rechercher
                      </AccessibleButton>
                    </Stack>
                  </form>

                  {!showNewEmployeeForm && !createdEmployee && (
                    <AccessibleButton variant="ghost" size="sm" alignSelf="center" onClick={openNewEmployeeForm}>
                      Il n'a pas encore de compte ? Ajouter sans l'inviter
                    </AccessibleButton>
                  )}

                  {/* Ajout d'un auxiliaire sans compte — invitation facultative */}
                  {showNewEmployeeForm && !createdEmployee && (
                    <Box
                      as="form"
                      p={5}
                      bg="brand.subtle"
                      borderRadius="12px"
                      borderWidth="1px"
                      borderColor="brand.200"
                      onSubmit={newEmployeeForm.handleSubmit(onCreateEmployee)}
                    >
                      <Text fontWeight="semibold" color="brand.700" mb={1}>
                        Nouvel auxiliaire
                      </Text>
                      <Text fontSize="sm" color="brand.700" mb={4}>
                        Vous pourrez le planifier tout de suite. Il n'accèdera à Unilien qu'une fois invité.
                      </Text>

                      <Stack gap={3}>
                        <Flex gap={3}>
                          <Box flex={1}>
                            <AccessibleInput
                              label="Prénom"
                              required
                              autoComplete="off"
                              error={newEmployeeForm.formState.errors.firstName?.message}
                              {...newEmployeeForm.register('firstName')}
                            />
                          </Box>
                          <Box flex={1}>
                            <AccessibleInput
                              label="Nom"
                              required
                              autoComplete="off"
                              error={newEmployeeForm.formState.errors.lastName?.message}
                              {...newEmployeeForm.register('lastName')}
                            />
                          </Box>
                        </Flex>
                        <AccessibleInput
                          label="Email"
                          type="email"
                          placeholder="auxiliaire@email.com"
                          error={newEmployeeForm.formState.errors.email?.message}
                          {...newEmployeeForm.register('email')}
                        />
                        <AccessibleInput
                          label="Téléphone"
                          type="tel"
                          placeholder="06 12 34 56 78"
                          helperText="Email ou téléphone : au moins l'un des deux"
                          error={newEmployeeForm.formState.errors.phone?.message}
                          {...newEmployeeForm.register('phone')}
                        />

                        {newEmployeeForm.watch('email') && (
                          <Checkbox.Root
                            checked={newEmployeeForm.watch('sendInvite')}
                            onCheckedChange={(e) => newEmployeeForm.setValue('sendInvite', !!e.checked)}
                          >
                            <Checkbox.HiddenInput />
                            <Checkbox.Control />
                            <Checkbox.Label fontSize="sm">
                              Envoyer l'invitation par email maintenant
                            </Checkbox.Label>
                          </Checkbox.Root>
                        )}

                        {createEmployeeError && (
                          <Box p={3} bg="danger.subtle" borderRadius="10px" role="alert">
                            <Text fontSize="sm" color="danger.fg">{createEmployeeError}</Text>
                          </Box>
                        )}

                        <AccessibleButton
                          type="submit"
                          colorPalette="brand"
                          size="sm"
                          loading={isCreatingEmployee}
                          loadingText="Ajout..."
                        >
                          {newEmployeeForm.watch('email') && newEmployeeForm.watch('sendInvite')
                            ? "Ajouter et envoyer l'invitation"
                            : "Ajouter l'auxiliaire"}
                        </AccessibleButton>
                      </Stack>
                    </Box>
                  )}

                  {createdEmployee && foundEmployee && (
                    <Box
                      p={5}
                      bg="accent.subtle"
                      borderRadius="12px"
                      borderWidth="1px"
                      borderColor="success.muted"
                      role="status"
                    >
                      <Text fontWeight="semibold" color="success.fg" mb={2}>
                        {foundEmployee.firstName} {foundEmployee.lastName} a été ajouté
                      </Text>
                      <Text fontSize="sm" color="success.fg" mb={4}>
                        {createdEmployee.invited
                          ? <>Une invitation a été envoyée à <strong>{createdEmployee.email}</strong>.</>
                          : <>Aucune invitation envoyée : vous pourrez l'inviter plus tard depuis sa fiche dans l'équipe.</>}
                      </Text>
                      <AccessibleButton
                        colorPalette="green"
                        size="sm"
                        onClick={() => setStep(1)}
                      >
                        Configurer le contrat
                      </AccessibleButton>
                    </Box>
                  )}
                </Stack>
              )}

              {/* Etape 2 : Details du contrat */}
              {step === 1 && foundEmployee && (
                <form id="contract-form" onSubmit={contractForm.handleSubmit(onSubmitContract)}>
                  <Stack gap={4}>
                    <Box p={4} bg="accent.subtle" borderRadius="10px">
                      <Flex justify="space-between" align="center">
                        <Box>
                          <Text fontWeight="semibold" color="success.fg">
                            Auxiliaire {createdEmployee ? 'ajouté' : 'trouvé'}
                          </Text>
                          <Text fontSize="lg" color="success.fg">
                            {foundEmployee.firstName} {foundEmployee.lastName}
                          </Text>
                        </Box>
                        <AccessibleButton
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            setStep(0)
                            setFoundEmployee(null)
                          }}
                        >
                          Modifier
                        </AccessibleButton>
                      </Flex>
                    </Box>

                    <AccessibleSelect
                      label="Type de contrat"
                      options={[
                        { value: 'CDI', label: 'CDI - Contrat a duree indeterminee' },
                        { value: 'CDD', label: 'CDD - Contrat a duree determinee' },
                      ]}
                      error={contractForm.formState.errors.contractType?.message}
                      required
                      {...contractForm.register('contractType')}
                    />

                    <AccessibleInput
                      label="Date de debut"
                      type="date"
                      error={contractForm.formState.errors.startDate?.message}
                      required
                      {...contractForm.register('startDate')}
                    />

                    {watchContractType === 'CDD' && (
                      <AccessibleInput
                        label="Date de fin"
                        type="date"
                        helperText="Obligatoire pour un CDD"
                        error={contractForm.formState.errors.endDate?.message}
                        required
                        defaultValue={format(addMonths(new Date(), 6), 'yyyy-MM-dd')}
                        {...contractForm.register('endDate')}
                      />
                    )}

                    <Flex gap={4}>
                      <Box flex={1}>
                        <AccessibleInput
                          label="Heures/semaine"
                          type="number"
                          helperText="Heures contractuelles"
                          error={contractForm.formState.errors.weeklyHours?.message}
                          required
                          {...contractForm.register('weeklyHours')}
                        />
                      </Box>
                      <Box flex={1}>
                        <AccessibleInput
                          label="Taux horaire brut (€)"
                          type="number"
                          step="0.01"
                          helperText="Minimum SMIC brut: 11,65€"
                          error={contractForm.formState.errors.hourlyRate?.message}
                          required
                          {...contractForm.register('hourlyRate')}
                        />
                      </Box>
                    </Flex>

                    <Box p={4} bg="bg.page" borderRadius="10px">
                      <Text fontWeight="medium" mb={2}>
                        Estimation mensuelle
                      </Text>
                      <Text color="text.secondary">
                        {contractForm.watch('weeklyHours') || 0}h × 4,33 semaines ×{' '}
                        {contractForm.watch('hourlyRate') || 0}€ ={' '}
                        <Text as="span" fontWeight="bold">
                          {monthlyEstimate}€ brut/mois
                        </Text>
                      </Text>
                    </Box>

                    {isRetroactive && (
                      <ContractLeaveHistorySection
                        leaveYearInfo={leaveYearInfo}
                        suggestedMonths={suggestedMonths}
                        leavePreview={leavePreview}
                        register={contractForm.register}
                        errors={contractForm.formState.errors}
                      />
                    )}

                    {submitError && (
                      <Box p={4} bg="danger.subtle" borderRadius="10px">
                        <Text color="danger.fg">{submitError}</Text>
                      </Box>
                    )}
                  </Stack>
                </form>
              )}
            </Dialog.Body>

            <Dialog.Footer p={6} borderTopWidth="1px" borderColor="border.default">
              <Flex gap={3} justify="flex-end">
                <AccessibleButton
                  variant="ghost"
                  color="brand.500"
                  onClick={handleClose}
                  disabled={isSearching || isSubmitting || isCreatingEmployee}
                >
                  Annuler
                </AccessibleButton>

                {step === 1 && (
                  <AccessibleButton
                    type="submit"
                    form="contract-form"
                    bg="brand.500"
                    color="white"
                    _hover={{ bg: 'brand.600' }}
                    loading={isSubmitting}
                    loadingText="Creation..."
                  >
                    Creer le contrat
                  </AccessibleButton>
                )}
              </Flex>
            </Dialog.Footer>
          </Dialog.Content>
        </Dialog.Positioner>
      </Portal>
    </Dialog.Root>
  )
}

export default NewContractModal
