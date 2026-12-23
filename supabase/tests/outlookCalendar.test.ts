import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { deleteEvent, hasCalendarScope, upsertEvent } from '../functions/_shared/outlookCalendar'
import { shiftToEvent } from '../functions/_shared/googleCalendar'

const SHIFT_ID = '0b9f6f0e-1111-4222-8333-444455556666'
const event = shiftToEvent({
  id: SHIFT_ID, date: '2026-12-31', start_time: '21:00:00', end_time: '06:00:00',
  status: 'planned', shift_type: 'presence_night', counterpartFirstName: 'Alice',
}, 'https://unilien.app')

const fetchMock = vi.fn()
const reply = (body: unknown, status = 200, headers = {}) =>
  new Response(status === 204 ? null : JSON.stringify(body), { status, headers })
const calls = () => fetchMock.mock.calls.map(([url, init]) => `${init.method ?? 'GET'} ${new URL(url).pathname}`)

describe('outlookCalendar', () => {
  beforeEach(() => {
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it('crée l’événement absent, marqué avec l’id d’intervention, fin le lendemain', async () => {
    fetchMock.mockResolvedValueOnce(reply({ value: [] })).mockResolvedValueOnce(reply({}, 201))
    await upsertEvent('token', 'cal', event)

    expect(calls()).toEqual(['GET /v1.0/me/calendars/cal/events', 'POST /v1.0/me/calendars/cal/events'])
    const filter = new URL(fetchMock.mock.calls[0][0]).searchParams.get('$filter')
    expect(filter).toContain(`ep/value eq '${event.id}'`)
    const body = JSON.parse(fetchMock.mock.calls[1][1].body)
    expect(body.subject).toBe('Présence nuit · Alice')
    expect(body.end).toEqual({ dateTime: '2027-01-01T06:00:00', timeZone: 'Europe/Paris' })
    expect(body.singleValueExtendedProperties[0].value).toBe(event.id)
  })

  it('met à jour l’événement existant et retire les doublons', async () => {
    fetchMock
      .mockResolvedValueOnce(reply({ value: [{ id: 'a' }, { id: 'b' }] }))
      .mockResolvedValueOnce(reply({}))
      .mockResolvedValueOnce(reply(null, 204))
    await upsertEvent('token', 'cal', event)
    expect(calls().slice(1)).toEqual(['PATCH /v1.0/me/events/a', 'DELETE /v1.0/me/events/b'])
  })

  it('ne supprime rien quand l’intervention n’est pas dans l’agenda', async () => {
    fetchMock.mockResolvedValueOnce(reply({ value: [] }))
    await deleteEvent('token', 'cal', SHIFT_ID)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('réessaie après un 429', async () => {
    vi.useFakeTimers()
    fetchMock
      .mockResolvedValueOnce(reply({}, 429, { 'Retry-After': '1' }))
      .mockResolvedValueOnce(reply({ value: [] }))
    const done = deleteEvent('token', 'cal', SHIFT_ID)
    await vi.advanceTimersByTimeAsync(2000)
    await done
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('reconnaît le scope avec ou sans préfixe, pas la lecture seule', () => {
    expect(hasCalendarScope('offline_access https://graph.microsoft.com/Calendars.ReadWrite')).toBe(true)
    expect(hasCalendarScope('Calendars.ReadWrite')).toBe(true)
    expect(hasCalendarScope('Calendars.Read')).toBe(false)
    expect(hasCalendarScope(undefined)).toBe(false)
  })
})
