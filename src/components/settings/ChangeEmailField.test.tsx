import { describe, it, expect, vi, beforeEach } from 'vitest'
import { screen, fireEvent } from '@testing-library/react'
import { renderWithProviders } from '@/test/helpers'
import { ChangeEmailField } from './ChangeEmailField'

const { updateUser } = vi.hoisted(() => ({ updateUser: vi.fn() }))
vi.mock('@/lib/supabase/client', () => ({ supabase: { auth: { updateUser } } }))

const type = (value: string) =>
  fireEvent.change(screen.getByLabelText(/adresse e-mail/i), { target: { value } })
const submit = () => fireEvent.click(screen.getByRole('button', { name: /changer l'email/i }))

describe('ChangeEmailField', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    window.location.hash = ''
  })

  it("ne propose le changement que si l'adresse est différente", () => {
    renderWithProviders(<ChangeEmailField email="old@test.fr" />)
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
    type(' OLD@test.fr ')
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  it('demande la confirmation sur les deux adresses', async () => {
    updateUser.mockResolvedValue({ error: null })
    renderWithProviders(<ChangeEmailField email="old@test.fr" />)
    type('New@test.fr')
    submit()

    expect(await screen.findByRole('status')).toHaveTextContent('old@test.fr et à new@test.fr')
    expect(updateUser).toHaveBeenCalledWith(
      { email: 'new@test.fr' },
      { emailRedirectTo: `${window.location.origin}/parametres` },
    )
  })

  it('refuse une adresse invalide sans appeler Supabase', async () => {
    renderWithProviders(<ChangeEmailField email="old@test.fr" />)
    type('pas-un-email')
    submit()

    expect(await screen.findByText('Adresse email invalide.')).toBeInTheDocument()
    expect(updateUser).not.toHaveBeenCalled()
  })

  it('traduit une adresse déjà utilisée', async () => {
    updateUser.mockResolvedValue({ error: { code: 'email_exists', message: 'already registered' } })
    renderWithProviders(<ChangeEmailField email="old@test.fr" />)
    type('pris@test.fr')
    submit()

    expect(await screen.findByText(/ne peut pas être utilisée/i)).toBeInTheDocument()
  })

  it('signale la seconde confirmation au retour du premier lien', () => {
    window.location.hash = '#message=Confirmation+link+accepted'
    renderWithProviders(<ChangeEmailField email="old@test.fr" />)
    expect(screen.getByRole('status')).toHaveTextContent("l'autre adresse")
  })
})
