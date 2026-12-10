import { describe, it, expect, vi } from 'vitest'
import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderWithProviders } from '@/test/helpers'
import { CalendarColorPicker } from './CalendarColorPicker'

describe('CalendarColorPicker', () => {
  it('sélectionne une couleur', async () => {
    const onChange = vi.fn()
    renderWithProviders(<CalendarColorPicker onChange={onChange} />)
    await userEvent.setup().click(screen.getByRole('button', { name: 'Violet' }))
    expect(onChange).toHaveBeenCalledWith('purple')
  })

  it('re-cliquer sur la couleur active la retire', async () => {
    const onChange = vi.fn()
    renderWithProviders(<CalendarColorPicker value="purple" onChange={onChange} />)
    const btn = screen.getByRole('button', { name: 'Violet' })
    expect(btn).toHaveAttribute('aria-pressed', 'true')
    await userEvent.setup().click(btn)
    expect(onChange).toHaveBeenCalledWith(null)
  })
})
