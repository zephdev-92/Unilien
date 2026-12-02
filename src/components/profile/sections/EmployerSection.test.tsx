import { describe, it, expect, vi } from 'vitest'
import { screen, fireEvent, waitFor } from '@testing-library/react'
import { renderWithProviders } from '@/test/helpers'
import { EmployerSection } from './EmployerSection'
import type { Employer } from '@/types'

vi.mock('@/hooks/useHealthConsent', () => ({
  useHealthConsent: () => ({ hasConsent: true, loading: false, grantConsent: vi.fn() }),
}))

vi.mock('@/components/profile/HealthDataConsentModal', () => ({
  HealthDataConsentModal: () => null,
}))

const employer: Employer = {
  profileId: 'emp-1',
  address: { street: '1 rue A', city: 'Paris', postalCode: '75001', country: 'France' },
  pchBeneficiary: true,
  pchAllocations: [
    { type: 'emploiDirect', hours: 500 },
    { type: 'aidantFamilial', hours: 100 },
  ],
  emergencyContacts: [],
}

describe('EmployerSection — dispositifs PCH multiples', () => {
  it('affiche le total des heures et l\'enveloppe cumulée', () => {
    renderWithProviders(<EmployerSection employer={employer} onSave={vi.fn()} section="situation" />)

    expect(screen.getByLabelText('Dispositif 1')).toBeInTheDocument()
    expect(screen.getByLabelText('Dispositif 2')).toBeInTheDocument()
    // 500h × 20,04 + 100h × 4,96 = 10 516 €
    expect(screen.getByText(/600\s?h\/mois/)).toBeInTheDocument()
    expect(screen.getByText(/10\s?516\s?€\/mois/)).toBeInTheDocument()
  })

  it('ajoute un dispositif non encore utilisé', () => {
    renderWithProviders(<EmployerSection employer={employer} onSave={vi.fn()} section="situation" />)

    fireEvent.click(screen.getByRole('button', { name: /ajouter un dispositif/i }))

    // 1er type libre = mandataire ; les types déjà pris ne sont pas proposés
    const select = screen.getByLabelText('Dispositif 3') as HTMLSelectElement
    expect(select.value).toBe('mandataire')
    expect([...select.options].map((o) => o.value)).not.toContain('emploiDirect')
  })

  it('envoie la liste des dispositifs à l\'enregistrement', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined)
    renderWithProviders(<EmployerSection employer={employer} onSave={onSave} section="situation" />)

    fireEvent.click(screen.getByRole('button', { name: /supprimer le dispositif 2/i }))
    fireEvent.click(screen.getByRole('button', { name: /enregistrer les modifications/i }))

    await waitFor(() => expect(onSave).toHaveBeenCalled())
    expect(onSave.mock.calls[0][0].pchAllocations).toEqual([{ type: 'emploiDirect', hours: 500 }])
  })
})
