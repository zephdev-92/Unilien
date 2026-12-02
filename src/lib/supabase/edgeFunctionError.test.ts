import { describe, it, expect } from 'vitest'
import { getEdgeFunctionError } from './edgeFunctionError'

describe('getEdgeFunctionError', () => {
  it('lit le message du corps de la réponse', async () => {
    const error = { context: new Response(JSON.stringify({ error: 'Salarié introuvable.' }), { status: 404 }) }
    expect(await getEdgeFunctionError(error, 'fallback')).toBe('Salarié introuvable.')
  })

  it('retombe sur le message par défaut (corps non JSON, sans context)', async () => {
    expect(await getEdgeFunctionError({ context: new Response('oops', { status: 500 }) }, 'fallback')).toBe('fallback')
    expect(await getEdgeFunctionError(new Error('non-2xx'), 'fallback')).toBe('fallback')
    expect(await getEdgeFunctionError(null, 'fallback')).toBe('fallback')
  })
})
