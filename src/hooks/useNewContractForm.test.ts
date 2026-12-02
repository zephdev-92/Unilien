import { describe, it, expect, beforeEach, vi } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { useNewContractForm } from './useNewContractForm'

const mockSearch = vi.fn()
const mockHasActive = vi.fn()

vi.mock('@/services/auxiliaryService', () => ({
  searchAuxiliaryByEmail: (...args: unknown[]) => mockSearch(...args),
  hasActiveContract: (...args: unknown[]) => mockHasActive(...args),
  createContract: vi.fn(),
  createEmployeeAccount: vi.fn(),
}))

describe('useNewContractForm — recherche par email', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockSearch.mockResolvedValue({ id: 'emp-2', firstName: 'Alice', lastName: 'Auxi' })
  })

  it("bloque si l'auxiliaire a déjà un contrat actif avec l'employeur", async () => {
    mockHasActive.mockResolvedValue(true)
    const { result } = renderHook(() => useNewContractForm({ employerId: 'emp-1', onSuccess: vi.fn() }))

    await act(() => result.current.onSearch({ email: 'alice@test.fr' }))

    expect(mockHasActive).toHaveBeenCalledWith('emp-1', 'emp-2')
    expect(result.current.searchError).toBe('Alice Auxi fait déjà partie de votre équipe (contrat actif).')
    expect(result.current.step).toBe(0)
  })

  it('passe à la saisie du contrat sinon', async () => {
    mockHasActive.mockResolvedValue(false)
    const { result } = renderHook(() => useNewContractForm({ employerId: 'emp-1', onSuccess: vi.fn() }))

    await act(() => result.current.onSearch({ email: 'alice@test.fr' }))

    expect(result.current.searchError).toBeNull()
    expect(result.current.step).toBe(1)
  })
})
