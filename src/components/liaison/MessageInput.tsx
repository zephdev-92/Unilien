import { useState, useCallback, useRef, useEffect } from 'react'
import {
  Box,
  Flex,
  Textarea,
  IconButton,
  Text,
  Badge,
  VisuallyHidden,
} from '@chakra-ui/react'
import { useSpeechRecognition } from '@/hooks/useSpeechRecognition'
import { logger } from '@/lib/logger'
import {
  validateAttachmentFiles,
  formatSize,
  getAttachmentType,
} from '@/services/attachmentService'

// ============================================
// PROPS
// ============================================

export interface MessageInputProps {
  onSend: (content: string, files?: File[]) => Promise<void>
  onTyping?: (isTyping: boolean) => void
  disabled?: boolean
  placeholder?: string
}

// ============================================
// ICONS
// ============================================

function SendIcon() {
  return (
    <svg
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <line x1="22" y1="2" x2="11" y2="13" />
      <polygon points="22 2 15 22 11 13 2 9 22 2" />
    </svg>
  )
}

function MicIcon() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
    >
      <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" />
      <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
      <line x1="12" y1="19" x2="12" y2="23" />
      <line x1="8" y1="23" x2="16" y2="23" />
    </svg>
  )
}

function MicOffIcon() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
    >
      <line x1="1" y1="1" x2="23" y2="23" />
      <path d="M9 9v3a3 3 0 0 0 5.12 2.12M15 9.34V4a3 3 0 0 0-5.94-.6" />
      <path d="M17 16.95A7 7 0 0 1 5 12v-2m14 0v2c0 .87-.16 1.71-.46 2.49" />
      <line x1="12" y1="19" x2="12" y2="23" />
      <line x1="8" y1="23" x2="16" y2="23" />
    </svg>
  )
}

function CloseIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <line x1="18" y1="6" x2="6" y2="18" />
      <line x1="6" y1="6" x2="18" y2="18" />
    </svg>
  )
}

// ============================================
// COMPONENT
// ============================================

export function MessageInput({
  onSend,
  onTyping,
  disabled = false,
  placeholder = 'Écrire un message…',
}: MessageInputProps) {
  const [content, setContent] = useState('')
  const [isSending, setIsSending] = useState(false)
  const [files, setFiles] = useState<File[]>([])
  const [fileError, setFileError] = useState<string | null>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Content before voice input started (to append voice transcript to)
  const contentBeforeVoiceRef = useRef('')

  // Direct speech recognition integration
  const {
    isSupported: isVoiceSupported,
    isListening,
    transcript,
    error: voiceError,
    startListening,
    stopListening,
    reset: resetVoice,
  } = useSpeechRecognition({
    lang: 'fr-FR',
    continuous: true,
    interimResults: true,
  })

  // Real-time: write transcript into the textarea as the user speaks
  useEffect(() => {
    if (isListening && transcript) {
      const base = contentBeforeVoiceRef.current
      setContent(base ? `${base} ${transcript}` : transcript)
    }
  }, [isListening, transcript])

  // Auto-resize textarea
  useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto'
      textareaRef.current.style.height = `${Math.min(textareaRef.current.scrollHeight, 150)}px`
    }
  }, [content])

  // Cleanup typing timeout
  useEffect(() => {
    return () => {
      if (typingTimeoutRef.current) {
        clearTimeout(typingTimeoutRef.current)
      }
    }
  }, [])

  // Handle typing indicator
  const handleTyping = useCallback(() => {
    onTyping?.(true)

    if (typingTimeoutRef.current) {
      clearTimeout(typingTimeoutRef.current)
    }

    typingTimeoutRef.current = setTimeout(() => {
      onTyping?.(false)
    }, 2000)
  }, [onTyping])

  // Handle content change (manual typing)
  const handleChange = useCallback((e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setContent(e.target.value)
    handleTyping()
  }, [handleTyping])

  // Handle file selection
  const handleFileSelect = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFiles = Array.from(e.target.files || [])
    if (selectedFiles.length === 0) return

    const allFiles = [...files, ...selectedFiles]
    const validation = validateAttachmentFiles(allFiles)

    if (!validation.valid) {
      setFileError(validation.error!)
      return
    }

    setFileError(null)
    setFiles(allFiles)

    // Reset input so same file can be re-selected
    if (fileInputRef.current) {
      fileInputRef.current.value = ''
    }
  }, [files])

  // Remove a file from the list
  const handleRemoveFile = useCallback((index: number) => {
    setFiles((prev) => prev.filter((_, i) => i !== index))
    setFileError(null)
  }, [])

  // Handle send
  const handleSend = useCallback(async () => {
    const trimmedContent = content.trim()
    if ((!trimmedContent && files.length === 0) || isSending || disabled) return

    // Stop voice if active
    if (isListening) {
      stopListening()
      resetVoice()
    }

    setIsSending(true)
    onTyping?.(false)

    try {
      await onSend(trimmedContent || '', files.length > 0 ? files : undefined)
      setContent('')
      setFiles([])
      setFileError(null)
      contentBeforeVoiceRef.current = ''

      if (textareaRef.current) {
        textareaRef.current.style.height = 'auto'
      }
    } catch (error) {
      logger.error('Erreur envoi message:', error)
    } finally {
      setIsSending(false)
    }
  }, [content, files, isSending, disabled, isListening, onSend, onTyping, stopListening, resetVoice])

  // Handle keyboard shortcuts
  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      handleSend()
    }
  }, [handleSend])

  // Toggle voice recognition
  const handleVoiceToggle = useCallback(() => {
    if (isListening) {
      // Stopping: keep what's in the textarea, reset voice state
      stopListening()
      resetVoice()
      contentBeforeVoiceRef.current = ''
      textareaRef.current?.focus()
    } else {
      // Starting: remember current content, start recognition
      contentBeforeVoiceRef.current = content
      startListening()
    }
  }, [isListening, content, startListening, stopListening, resetVoice])

  const canSend = (content.trim().length > 0 || files.length > 0) && !isSending && !disabled

  return (
    <Box
      bg="bg.surface"
      borderTopWidth="1px"
      borderColor="border.default"
      p={4}
    >
      {/* Voice error banner */}
      {voiceError && (
        <Box
          bg="danger.subtle"
          borderRadius="10px"
          p={2}
          mb={3}
          borderWidth="1px"
          borderColor="danger.muted"
        >
          <Text fontSize="sm" color="danger.fg" role="alert">
            {voiceError}
          </Text>
        </Box>
      )}

      {/* File error banner */}
      {fileError && (
        <Box
          bg="warning.subtle"
          borderRadius="10px"
          p={2}
          mb={3}
          borderWidth="1px"
          borderColor="warning.muted"
        >
          <Text fontSize="sm" color="warning.fg" role="alert">
            {fileError}
          </Text>
        </Box>
      )}

      {/* File previews */}
      {files.length > 0 && (
        <Flex gap={2} mb={3} flexWrap="wrap">
          {files.map((file, index) => (
            <Flex
              key={`${file.name}-${index}`}
              align="center"
              gap={2}
              bg="bg.page"
              borderWidth="1px"
              borderColor="border.default"
              borderRadius="10px"
              px={3}
              py={1.5}
              fontSize="sm"
            >
              <Text color="text.muted" flexShrink={0}>
                {getAttachmentType(file) === 'image' ? '🖼' : '📄'}
              </Text>
              <Text color="text.secondary" truncate maxW="150px">
                {file.name}
              </Text>
              <Text color="text.muted" fontSize="xs" flexShrink={0}>
                {formatSize(file.size)}
              </Text>
              <IconButton
                aria-label={`Retirer ${file.name}`}
                size="xs"
                variant="ghost"
                colorPalette="gray"
                onClick={() => handleRemoveFile(index)}
                minW="24px"
                minH="24px"
              >
                <CloseIcon />
              </IconButton>
            </Flex>
          ))}
        </Flex>
      )}

      {/* Hidden file input */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="image/jpeg,image/png,image/webp,image/gif,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        style={{ display: 'none' }}
        onChange={handleFileSelect}
        aria-label="Sélectionner des fichiers"
      />

      <Flex gap={3} align="center">
        {/* Attach file button — prototype: 38x38 */}
        <IconButton
          aria-label="Joindre un fichier"
          variant="ghost"
          color="text.muted"
          onClick={() => fileInputRef.current?.click()}
          disabled={disabled || isSending}
          w="38px"
          h="38px"
          minW="38px"
          minH="38px"
          p={0}
          borderRadius="full"
          flexShrink={0}
          _hover={{ bg: 'bg.page', color: 'brand.500' }}
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"/></svg>
        </IconButton>

        {/* Voice input button — toujours affiché, opacifié si non supporté */}
        <Box position="relative" opacity={isVoiceSupported ? 1 : 0.4}>
          <IconButton
            aria-label={
              !isVoiceSupported
                ? 'Saisie vocale (non supportée par ce navigateur)'
                : isListening
                ? 'Arrêter la saisie vocale'
                : 'Saisie vocale'
            }
            aria-pressed={isListening}
            variant={isListening ? 'solid' : 'ghost'}
            colorPalette={isListening ? 'red' : 'blue'}
            onClick={handleVoiceToggle}
            disabled={disabled || isSending}
            w="38px"
            h="38px"
            minW="38px"
            minH="38px"
            p={0}
            flexShrink={0}
            css={{
              ...(isListening && {
                animation: 'voicePulse 1.5s ease-in-out infinite',
                '@keyframes voicePulse': {
                  '0%': { boxShadow: '0 0 0 0 rgba(229, 62, 62, 0.4)' },
                  '70%': { boxShadow: '0 0 0 10px rgba(229, 62, 62, 0)' },
                  '100%': { boxShadow: '0 0 0 0 rgba(229, 62, 62, 0)' },
                },
              }),
              '@media (prefers-reduced-motion: reduce)': {
                animation: 'none',
              },
            }}
          >
            {isListening ? <MicOffIcon /> : <MicIcon />}
          </IconButton>

          {isListening && (
            <Badge
              colorPalette="red"
              position="absolute"
              top="-4px"
              right="-4px"
              borderRadius="full"
              fontSize="2xs"
              px={1.5}
            >
              REC
            </Badge>
          )}
        </Box>

        {/* Text input */}
        <Box flex={1} position="relative">
          <Textarea
            ref={textareaRef}
            value={content}
            onChange={handleChange}
            onKeyDown={handleKeyDown}
            placeholder={isListening ? 'Parlez maintenant...' : placeholder}
            disabled={disabled || isSending}
            rows={1}
            resize="none"
            minH="44px"
            maxH="150px"
            borderRadius="xl"
            py={3}
            px={4}
            bg={isListening ? 'danger.subtle' : 'bg.page'}
            borderColor={isListening ? 'danger.muted' : 'border.default'}
            _focus={{
              bg: 'bg.surface',
              borderColor: isListening ? 'red.500' : 'brand.500',
              boxShadow: `0 0 0 1px var(--chakra-colors-${isListening ? 'red' : 'blue'}-500)`,
            }}
            css={{
              '&::-webkit-scrollbar': {
                width: '6px',
              },
              '&::-webkit-scrollbar-thumb': {
                backgroundColor: 'var(--chakra-colors-border-default)',
                borderRadius: '3px',
              },
              ...(isListening && {
                transition: 'background-color 0.3s, border-color 0.3s',
              }),
            }}
          />

          {/* Character count */}
          {content.length > 500 && (
            <Text
              position="absolute"
              bottom={1}
              right={2}
              fontSize="xs"
              color={content.length > 2000 ? 'danger.500' : 'text.muted'}
            >
              {content.length}/2000
            </Text>
          )}
        </Box>

        {/* Send button — prototype: 40x40, brand.500 */}
        <IconButton
          aria-label="Envoyer le message"
          bg="brand.500"
          color="white"
          variant="solid"
          onClick={handleSend}
          disabled={!canSend}
          loading={isSending}
          w="40px"
          h="40px"
          minW="40px"
          minH="40px"
          p={0}
          borderRadius="full"
          flexShrink={0}
          _hover={canSend ? { bg: 'brand.600' } : undefined}
          css={{
            transition: 'all 0.2s',
            '&:focus-visible': {
              boxShadow: '0 0 0 3px rgba(78,100,120,0.3)',
            },
          }}
        >
          <SendIcon />
        </IconButton>
      </Flex>

      {/* Keyboard hint */}
      <Text fontSize="xs" color="text.muted" mt={2} textAlign="center">
        {isListening
          ? 'Parlez... Le texte apparaît en temps réel. Cliquez sur le micro pour arrêter.'
          : 'Entrée pour envoyer, Maj+Entrée pour nouvelle ligne'}
      </Text>

      {/* Screen reader announcements */}
      <VisuallyHidden>
        <div aria-live="polite" aria-atomic="true">
          {isSending && 'Envoi du message en cours...'}
          {isListening && 'Saisie vocale activée. Parlez maintenant.'}
        </div>
      </VisuallyHidden>
    </Box>
  )
}

export default MessageInput
