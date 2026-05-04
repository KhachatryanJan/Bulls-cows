export function getFBInstant() {
  if (typeof window === 'undefined') return null
  return window.FBInstant || null
}

export function isFBInstant() {
  return !!getFBInstant()
}

export async function fbInitializeAndStart() {
  const FB = getFBInstant()
  if (!FB) return { ok: false, reason: 'not_instant' }

  try {
    await FB.initializeAsync()
    try {
      FB.setLoadingProgress(100)
    } catch {
      // ignore
    }
    await FB.startGameAsync()
    return { ok: true }
  } catch (e) {
    return { ok: false, reason: 'init_failed', error: e }
  }
}

export function fbPlayerName() {
  const FB = getFBInstant()
  if (!FB) return ''
  try {
    return String(FB.player.getName?.() || '')
  } catch {
    return ''
  }
}

export function fbEntryPointData() {
  const FB = getFBInstant()
  if (!FB) return null
  try {
    return FB.getEntryPointData?.() ?? null
  } catch {
    return null
  }
}

export async function fbChooseContext() {
  const FB = getFBInstant()
  if (!FB?.context?.chooseAsync) return { ok: false, reason: 'no_context_api' }
  try {
    await FB.context.chooseAsync()
    return { ok: true }
  } catch (e) {
    return { ok: false, reason: 'choose_failed', error: e }
  }
}

export async function fbUpdateInvite({ roomId, text }) {
  const FB = getFBInstant()
  if (!FB?.updateAsync) return { ok: false, reason: 'no_update_api' }
  try {
    await FB.updateAsync({
      action: 'CUSTOM',
      template: 'invite',
      cta: 'Play',
      text: text || 'Արի խաղանք Bulls & Cows',
      data: { roomId },
      strategy: 'IMMEDIATE',
      notification: 'NO_PUSH',
    })
    return { ok: true }
  } catch (e) {
    return { ok: false, reason: 'update_failed', error: e }
  }
}

