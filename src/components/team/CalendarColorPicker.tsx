import { Box, Flex, Text, chakra } from '@chakra-ui/react'
import { CALENDAR_COLORS } from '@/lib/constants/calendarColors'

interface Props {
  value?: string
  onChange: (color: string | null) => void
  disabled?: boolean
}

/** Choix de la couleur d'un auxiliaire sur le calendrier (re-cliquer retire la couleur). */
export function CalendarColorPicker({ value, onChange, disabled }: Props) {
  return (
    <Box>
      <Text fontSize="sm" fontWeight="medium" mb={2} id="calendar-color-label">
        Couleur sur le planning
      </Text>
      <Flex gap={2} wrap="wrap" role="group" aria-labelledby="calendar-color-label">
        {CALENDAR_COLORS.map((c) => {
          const selected = value === c.value
          return (
            <chakra.button
              key={c.value}
              type="button"
              aria-label={c.label}
              aria-pressed={selected}
              title={c.label}
              disabled={disabled}
              onClick={() => onChange(selected ? null : c.value)}
              w="28px"
              h="28px"
              borderRadius="full"
              bg={`${c.value}.solid`}
              borderWidth="3px"
              borderColor={selected ? 'text.default' : 'transparent'}
              outlineOffset="2px"
              cursor={disabled ? 'not-allowed' : 'pointer'}
              opacity={disabled ? 0.5 : 1}
              _focusVisible={{ outline: '2px solid', outlineColor: 'brand.500' }}
            />
          )
        })}
      </Flex>
    </Box>
  )
}
