import { describe, it, expect, vi, beforeEach } from 'vitest'
import { screen, fireEvent, waitFor } from '@testing-library/react'
import { renderWithProviders } from '@/test/helpers'
import { AgendaPanel } from './AgendaPanel'
import {
  getCalendarConnection,
  startCalendarConnection,
  disconnectCalendar,
} from '@/services/calendarSyncService'
import { toaster } from '@/lib/toaster'

vi.mock('@/services/calendarSyncService', () => ({
  getCalendarConnection: vi.fn(),
  startCalendarConnection: vi.fn(),
  disconnectCalendar: vi.fn(),
}))

const connected = {
  provider: 'google' as const,
  lastSyncedAt: new Date('2026-12-18T10:30:00'),
  syncError: null,
  createdAt: new Date('2026-12-18T10:00:00'),
}

describe('AgendaPanel', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    // Le Toaster réel est monté par renderWithProviders : on espionne sans le remplacer
    vi.spyOn(toaster, 'create')
    vi.spyOn(toaster, 'success')
    vi.spyOn(toaster, 'error')
    window.history.replaceState(null, '', '/parametres#agenda')
  })

  it('propose la connexion quand aucun agenda n’est connecté', async () => {
    vi.mocked(getCalendarConnection).mockResolvedValue(null)
    vi.mocked(startCalendarConnection).mockRejectedValue(new Error('Google injoignable'))
    renderWithProviders(<AgendaPanel />)

    fireEvent.click(await screen.findByRole('button', { name: /connecter google agenda/i }))

    await waitFor(() => expect(toaster.error).toHaveBeenCalledWith({ title: 'Google injoignable' }))
    expect(startCalendarConnection).toHaveBeenCalledWith('google')
  })

  it('prévient de l’accès large de Microsoft et connecte Outlook', async () => {
    vi.mocked(getCalendarConnection).mockResolvedValue(null)
    vi.mocked(startCalendarConnection).mockRejectedValue(new Error('Microsoft injoignable'))
    renderWithProviders(<AgendaPanel />)

    fireEvent.click(await screen.findByRole('button', { name: /connecter outlook/i }))

    expect(screen.getByText(/couvre tous vos agendas/i)).toBeInTheDocument()
    await waitFor(() => expect(startCalendarConnection).toHaveBeenCalledWith('outlook'))
  })

  it('affiche une connexion Outlook sous son nom', async () => {
    vi.mocked(getCalendarConnection).mockResolvedValue({ ...connected, provider: 'outlook' })
    renderWithProviders(<AgendaPanel />)

    expect(await screen.findByText('Outlook connecté')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /déconnecter outlook/i })).toBeInTheDocument()
  })

  it('affiche l’état connecté et permet de déconnecter', async () => {
    vi.mocked(getCalendarConnection).mockResolvedValue(connected)
    vi.mocked(disconnectCalendar).mockResolvedValue()
    renderWithProviders(<AgendaPanel />)

    expect(await screen.findByText('Google Agenda connecté')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /déconnecter google agenda/i }))

    await waitFor(() => expect(disconnectCalendar).toHaveBeenCalled())
    expect(await screen.findByRole('button', { name: /^connecter google agenda/i })).toBeInTheDocument()
  })

  it('signale une erreur de synchronisation', async () => {
    vi.mocked(getCalendarConnection).mockResolvedValue({ ...connected, syncError: 'La synchronisation initiale a échoué.' })
    renderWithProviders(<AgendaPanel />)

    expect(await screen.findByText(/la synchronisation initiale a échoué/i)).toBeInTheDocument()
  })

  it('affiche le résultat du callback OAuth puis nettoie l’URL', async () => {
    window.history.replaceState(null, '', '/parametres?calendar=connected#agenda')
    vi.mocked(getCalendarConnection).mockResolvedValue(connected)
    renderWithProviders(<AgendaPanel />)

    await waitFor(() => expect(toaster.create).toHaveBeenCalledWith(expect.objectContaining({ type: 'success' })))
    expect(window.location.search).toBe('')
    expect(window.location.hash).toBe('#agenda')
  })
})
