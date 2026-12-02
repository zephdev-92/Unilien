/**
 * Message `{ error }` renvoyé par une Edge Function. Sur un statut non-2xx,
 * supabase-js ne remplit pas `data` : le corps reste dans `error.context`
 * (Response), et `error.message` vaut un générique « non-2xx status code ».
 */
export async function getEdgeFunctionError(error: unknown, fallback: string): Promise<string> {
  const context = (error as { context?: unknown } | null)?.context
  if (context instanceof Response) {
    const body = (await context.clone().json().catch(() => null)) as { error?: unknown } | null
    if (typeof body?.error === 'string' && body.error) return body.error
  }
  return fallback
}
