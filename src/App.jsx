import { useEffect, useState } from 'react'
import './App.css'
import { socket } from './socket'
import {
  fbChooseContext,
  fbEntryPointData,
  fbInitializeAndStart,
  fbPlayerName,
  fbUpdateInvite,
  isFBInstant,
} from './fbInstant'

function isValidSecret(value) {
  // 2–9 digits, only 1–9, no repeats, no 0
  if (!/^[1-9]+$/.test(value)) return false
  if (value.length < 2 || value.length > 9) return false
  const seen = new Set()
  for (const ch of value) {
    if (seen.has(ch)) return false
    seen.add(ch)
  }
  return true
}

function scoreGuess(guess, secret) {
  const g = String(guess)
  const s = String(secret)
  let bulls = 0

  const freqG = new Map()
  const freqS = new Map()

  const len = Math.min(g.length, s.length)
  for (let i = 0; i < len; i += 1) {
    if (g[i] === s[i]) bulls += 1
    freqG.set(g[i], (freqG.get(g[i]) ?? 0) + 1)
    freqS.set(s[i], (freqS.get(s[i]) ?? 0) + 1)
  }

 
    let common = 0
  for (const [digit, countG] of freqG.entries()) {
    const countS = freqS.get(digit) ?? 0
    common += Math.min(countG, countS)
  }

  const cows = common
  return { bulls, cows }
}


function generateCandidates(length) {
  // All permutations of digits 1–9 of given length, no repeats.
  const digits = ['1', '2', '3', '4', '5', '6', '7', '8', '9']
  const result = []

  function backtrack(path, remaining) {
    if (path.length === length) {
      result.push(path.join(''))
      return
    }
    for (let i = 0; i < remaining.length; i += 1) {
      const d = remaining[i]
      const nextRemaining = [...remaining.slice(0, i), ...remaining.slice(i + 1)]
      backtrack([...path, d], nextRemaining)
    }
  }

  backtrack([], digits)
  return result
}

function chooseBotGuess(candidates) {
  // Simple but effective: pick first remaining candidate.
  return candidates[0] ?? '12'
}

function App() {
  const [phase, setPhase] = useState('lobby') // lobby | setupP1 | setupP2 | play | done
  const [mode, setMode] = useState('vsBot') // vsBot | twoPlayer
  const [names, setNames] = useState({ p1: 'Player 1', p2: 'Bot' })
  const [secrets, setSecrets] = useState({ p1: '', p2: '' })
  const [turn, setTurn] = useState('p1') // p1 | p2
  const [winner, setWinner] = useState(null) // p1 | p2 | null
  const [history, setHistory] = useState({ p1: [], p2: [] }) // each item: { guess, bulls, cows }
  const [draftSecret, setDraftSecret] = useState('')
  const [draftGuess, setDraftGuess] = useState('')
  const [error, setError] = useState('')

  const [botState, setBotState] = useState({ candidates: [], lastGuess: null })
  const [online, setOnline] = useState({
    roomId: '',
    roomState: null,
    error: '',
    guess: '',
    secret: '',
    joinCode: '',
    shareMsg: '',
  })

  const isBotGame = mode === 'vsBot'
  const [instant, setInstant] = useState({ active: false, ready: false, error: '' })

  function buildRoomInviteUrl(roomId) {
    if (typeof window === 'undefined') return ''
    const u = new URL(window.location.href)
    u.searchParams.set('room', String(roomId || '').trim().toUpperCase())
    return u.toString()
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text)
      return true
    } catch {
      return false
    }
  }

  async function shareInvite(roomId) {
    const url = buildRoomInviteUrl(roomId)
    const title = 'Bulls & Cows'
    const text = 'Արի խաղանք Bulls & Cows։ Բացիր link-ը ու Join արա։'

    if (navigator.share) {
      try {
        await navigator.share({ title, text, url })
        setOnline((p) => ({ ...p, shareMsg: 'Shared ✅' }))
        return
      } catch {
        // user canceled or share failed -> fallback below
      }
    }

    const ok = await copyText(url)
    setOnline((p) => ({ ...p, shareMsg: ok ? 'Link copied ✅' : 'Could not copy link' }))
  }

  function shareToFacebook(roomId) {
    const url = buildRoomInviteUrl(roomId)
    const shareUrl = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`
    window.open(shareUrl, '_blank', 'noopener,noreferrer')
  }

  useEffect(() => {
    function onRoomState(payload) {
      setOnline((prev) => ({ ...prev, roomState: payload, error: '' }))
    }

    function onRoomCreated({ roomId }) {
      setOnline((prev) => ({ ...prev, roomId, joinCode: roomId, error: '' }))
    }

    function onRoomError({ message }) {
      setOnline((prev) => ({ ...prev, error: message || 'Server error' }))
    }

    socket.on('room_state', onRoomState)
    socket.on('room_created', onRoomCreated)
    socket.on('room_error', onRoomError)

    return () => {
      socket.off('room_state', onRoomState)
      socket.off('room_created', onRoomCreated)
      socket.off('room_error', onRoomError)
    }
  }, [])

  useEffect(() => {
    let cancelled = false

    async function boot() {
      const active = isFBInstant()
      if (!active) {
        if (typeof window !== 'undefined') {
          const url = new URL(window.location.href)
          const room = url.searchParams.get('room')
          if (room) {
            const joinCode = String(room).trim().toUpperCase().slice(0, 6)
            setOnline((p) => ({ ...p, joinCode }))
          }
        }
        return
      }

      setInstant({ active: true, ready: false, error: '' })
      const res = await fbInitializeAndStart()
      if (cancelled) return
      if (!res.ok) {
        setInstant({ active: true, ready: false, error: 'FBInstant init failed' })
        return
      }

      setInstant({ active: true, ready: true, error: '' })

      const p1 = fbPlayerName()
      if (p1) setNames((n) => ({ ...n, p1 }))

      const ep = fbEntryPointData()
      const roomId = ep?.roomId
      if (roomId) {
        const joinCode = String(roomId).trim().toUpperCase().slice(0, 6)
        setOnline((p) => ({ ...p, joinCode }))
      }
    }

    boot()
    return () => {
      cancelled = true
    }
  }, [])

  function resetGame(nextMode = mode) {
    setMode(nextMode)
    setPhase('lobby')
    setSecrets({ p1: '', p2: '' })
    setTurn('p1')
    setWinner(null)
    setHistory({ p1: [], p2: [] })
    setDraftSecret('')
    setDraftGuess('')
    setError('')
    setBotState({ candidates: [], lastGuess: null })
    setNames((prev) => ({
      p1: prev.p1?.trim() ? prev.p1 : 'Player 1',
      p2: nextMode === 'vsBot' ? 'Bot' : prev.p2?.trim() ? prev.p2 : 'Player 2',
    }))
    setOnline((prev) => ({ ...prev, shareMsg: '' }))
  }

  function startFromLobby() {
    setError('')
    if (!names.p1.trim()) {
      setError('Գրիր Player 1 անունը։')
      return
    }
    if (!isBotGame && !names.p2.trim()) {
      setError('Գրիր Player 2 անունը։')
      return
    }
    setPhase('setupP1')
    setDraftSecret('')
  }

  function confirmSecret(playerKey) {
    setError('')
    const value = draftSecret.trim()
    if (!isValidSecret(value)) {
      setError('Գաղտնի թիվը պետք է լինի 2–9 նիշ, միայն 1–9, առանց կրկնվող թվանշանների։')
      return
    }

    if (playerKey === 'p1') {
      if (isBotGame) {
        const length = value.length
        const candidates = generateCandidates(length)
        const botSecret = chooseBotGuess(candidates)
        setSecrets((prev) => ({ ...prev, p1: value, p2: botSecret }))
        setBotState({ candidates, lastGuess: null })
        setDraftSecret('')
        setPhase('play')
        setTurn('p1')
        setDraftGuess('')
        return
      }
      setSecrets((prev) => ({ ...prev, p1: value }))
      setDraftSecret('')
      setPhase('setupP2')
      return
    }

    setSecrets((prev) => ({ ...prev, p2: value }))
    setDraftSecret('')
    setPhase('play')
    setTurn('p1')
    setDraftGuess('')
  }

  function submitGuess(currentPlayer, guessValue) {
    setError('')
    const value = String(guessValue).trim()
    if (!isValidSecret(value)) {
      setError('Գուշակումը պետք է լինի 2–9 նիշ, միայն 1–9, առանց կրկնվող թվանշանների։')
      return
    }

    const opponent = currentPlayer === 'p1' ? 'p2' : 'p1'
    const opponentSecret = secrets[opponent]
    const { bulls, cows } = scoreGuess(value, opponentSecret)

    setHistory((prev) => ({
      ...prev,
      [currentPlayer]: [{ guess: value, bulls, cows }, ...prev[currentPlayer]],
    }))

    if (bulls === opponentSecret.length) {
      setWinner(currentPlayer)
      setPhase('done')
      return
    }

    setTurn(opponent)
    setDraftGuess('')
  }

  function maybePlayBotTurn(nextTurn) {
    if (!isBotGame) return
    if (nextTurn !== 'p2') return
    if (phase !== 'play') return

    // Bot makes a guess, then we filter candidates using the feedback.
    setTimeout(() => {
      setBotState((prev) => {
        const guess = chooseBotGuess(prev.candidates)
        const { bulls, cows } = scoreGuess(guess, secrets.p1)

        setHistory((h) => ({
          ...h,
          p2: [{ guess, bulls, cows }, ...h.p2],
        }))

        if (bulls === secrets.p1.length) {
          setWinner('p2')
          setPhase('done')
          return { ...prev, lastGuess: guess }
        }

        const nextCandidates = prev.candidates.filter((c) => {
          const r = scoreGuess(guess, c)
          return r.bulls === bulls && r.cows === cows
        })

        setTurn('p1')
        return { candidates: nextCandidates, lastGuess: guess }
      })
    }, 500)
  }

  function connectOnline() {
    if (!socket.connected) socket.connect()
  }

  function createRoomOnce() {
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        cleanup()
        reject(new Error('Room create timeout'))
      }, 8000)

      function cleanup() {
        clearTimeout(timeout)
        socket.off('room_created', onCreated)
        socket.off('room_error', onErr)
      }

      function onCreated({ roomId }) {
        cleanup()
        resolve(roomId)
      }

      function onErr({ message }) {
        cleanup()
        reject(new Error(message || 'Server error'))
      }

      socket.on('room_created', onCreated)
      socket.on('room_error', onErr)
      socket.emit('create_room', { name: names.p1 })
    })
  }

  async function inviteFriendsInstant() {
    setOnline((p) => ({ ...p, shareMsg: '' }))
    if (!instant.active || !instant.ready) {
      setOnline((p) => ({ ...p, shareMsg: 'FBInstant not ready' }))
      return
    }

    const chooseRes = await fbChooseContext()
    if (!chooseRes.ok) {
      setOnline((p) => ({ ...p, shareMsg: 'Invite canceled/failed' }))
      return
    }

    try {
      connectOnline()
      const roomId = await createRoomOnce()
      setOnline((p) => ({ ...p, roomId, joinCode: roomId, shareMsg: 'Room created' }))
      await fbUpdateInvite({ roomId, text: 'Արի խաղանք Bulls & Cows։ Սեղմիր Play ու Join արա։' })
      setOnline((p) => ({ ...p, shareMsg: 'Invite sent ✅' }))
    } catch (e) {
      setOnline((p) => ({ ...p, shareMsg: e?.message || 'Invite failed' }))
    }
  }

  function createOnlineRoom() {
    connectOnline()
    socket.emit('create_room', { name: names.p1 })
    setOnline((p) => ({ ...p, shareMsg: '' }))
  }

  function joinOnlineRoom() {
    connectOnline()
    socket.emit('join_room', { roomId: online.joinCode.trim().toUpperCase(), name: names.p1 })
    setOnline((p) => ({ ...p, shareMsg: '' }))
  }

  function setOnlineSecret() {
    if (!online.roomId) return
    socket.emit('set_secret', { roomId: online.roomId, secret: online.secret.trim() })
    setOnline((prev) => ({ ...prev, secret: '' }))
  }

  function submitOnlineGuess() {
    if (!online.roomId) return
    socket.emit('make_guess', { roomId: online.roomId, guess: online.guess.trim() })
    setOnline((prev) => ({ ...prev, guess: '' }))
  }

  // Trigger bot when it becomes its turn.
  useEffect(() => {
    maybePlayBotTurn(turn)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [turn, phase])

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <div className="logoMark" aria-hidden="true">
            BC
          </div>
          <div>
            <div className="brandTitle">Bulls & Cows</div>
                <div className="brandSub">Թիվ գուշակելու խաղ (առանց 0, առանց կրկնվող)</div>
          </div>
        </div>
        <button className="ghost" onClick={() => resetGame()}>
          Reset
        </button>
      </header>

      <main className="card">
        {phase === 'lobby' && (
          <>
            <h1>Սկսե՞նք</h1>
            <div className="grid">
              <div className="panel">
                <div className="label">Mode</div>
                <div className="seg">
                  <button
                    className={mode === 'vsBot' ? 'segBtn active' : 'segBtn'}
                    onClick={() => resetGame('vsBot')}
                    type="button"
                  >
                    Vs Bot
                  </button>
                  <button
                    className={mode === 'twoPlayer' ? 'segBtn active' : 'segBtn'}
                    onClick={() => resetGame('twoPlayer')}
                    type="button"
                  >
                    2 Players
                  </button>
                </div>
              </div>

              <div className="panel">
                <div className="label">Անուններ</div>
                <div className="row">
                  <input
                    className="input"
                    value={names.p1}
                    onChange={(e) => setNames((p) => ({ ...p, p1: e.target.value }))}
                    placeholder="Player 1"
                  />
                  <input
                    className="input"
                    value={names.p2}
                    onChange={(e) => setNames((p) => ({ ...p, p2: e.target.value }))}
                    placeholder={isBotGame ? 'Bot' : 'Player 2'}
                    disabled={isBotGame}
                  />
                </div>
              </div>
            </div>

            {error && <div className="error">{error}</div>}

            <div className="actions">
              <button className="primary" onClick={startFromLobby}>
                Start
              </button>
            </div>

            <div className="rules">
              <div className="ruleTitle">Կանոններ</div>
              <ul>
                <li>Յուրաքանչյուրը պահում է գաղտնի թիվ՝ 2–9 նիշ, միայն 1–9, առանց կրկնվող թվանշանների</li>
                <li>Հերթով գուշակում եք հակառակորդի թիվը</li>
                <li>
                  Պատասխանը՝ <b>bulls,cows</b> (bulls՝ ճիշտ թվանշան ճիշտ տեղում,
                  cows՝ ճիշտ թվանշան սխալ տեղում)
                </li>
                <li>Հաղթում ես, երբ bulls-ի քանակը հավասար է գաղտնի թվի երկարությանը</li>
              </ul>
            </div>

            <div className="rules">
              <div className="ruleTitle">Online Beta (localhost:3001)</div>
              <div className="row">
                <button className="ghost" onClick={createOnlineRoom} type="button">
                  Create Room
                </button>
                <input
                  className="input mono"
                  value={online.joinCode}
                  onChange={(e) =>
                    setOnline((prev) => ({ ...prev, joinCode: e.target.value.toUpperCase() }))
                  }
                  placeholder="ROOM CODE"
                  maxLength={6}
                />
                <button className="ghost" onClick={joinOnlineRoom} type="button">
                  Join
                </button>
              </div>
              {instant.active && (
                <div className="row" style={{ marginTop: 8 }}>
                  <button className="primary" type="button" onClick={inviteFriendsInstant}>
                    Invite friends (Instant Games)
                  </button>
                  {instant.error && <div className="error">{instant.error}</div>}
                </div>
              )}
              <div className="small">Room: {online.roomId || '-'}</div>
              {online.error && <div className="error">{online.error}</div>}
              {online.roomId && (
                <>
                  <div className="row" style={{ marginTop: 8 }}>
                    <button
                      className="ghost"
                      type="button"
                      onClick={async () => {
                        const url = buildRoomInviteUrl(online.roomId)
                        const ok = await copyText(url)
                        setOnline((p) => ({ ...p, shareMsg: ok ? 'Link copied ✅' : 'Could not copy link' }))
                      }}
                    >
                      Copy invite link
                    </button>
                    <button className="ghost" type="button" onClick={() => shareInvite(online.roomId)}>
                      Share
                    </button>
                    <button className="ghost" type="button" onClick={() => shareToFacebook(online.roomId)}>
                      Facebook
                    </button>
                  </div>
                  <div className="small mono" style={{ marginTop: 6, overflowWrap: 'anywhere' }}>
                    {buildRoomInviteUrl(online.roomId)}
                  </div>
                  {online.shareMsg && <div className="small" style={{ marginTop: 6 }}>{online.shareMsg}</div>}
                </>
              )}
              {online.roomState && (
                <>
                  <div className="small">
                    Status: <b>{online.roomState.status}</b> · Turn: <b>{online.roomState.turn}</b>
                  </div>
                  <div className="row" style={{ marginTop: 8 }}>
                    <input
                      className="input mono"
                      value={online.secret}
                      onChange={(e) => setOnline((prev) => ({ ...prev, secret: e.target.value }))}
                      placeholder="Set secret"
                      maxLength={9}
                    />
                    <button className="ghost" type="button" onClick={setOnlineSecret}>
                      Send Secret
                    </button>
                  </div>
                  <div className="row" style={{ marginTop: 8 }}>
                    <input
                      className="input mono"
                      value={online.guess}
                      onChange={(e) => setOnline((prev) => ({ ...prev, guess: e.target.value }))}
                      placeholder="Make guess"
                      maxLength={9}
                    />
                    <button className="ghost" type="button" onClick={submitOnlineGuess}>
                      Guess
                    </button>
                  </div>
                </>
              )}
            </div>
          </>
        )}

        {(phase === 'setupP1' || phase === 'setupP2') && (
          <>
            <h1>Գաղտնի թիվ</h1>
            <div className="hint">
              {phase === 'setupP1'
                ? `${names.p1}՝ դիր քո գաղտնի թիվը`
                : `${names.p2}՝ դիր քո գաղտնի թիվը`}
            </div>

            <div className="panel">
              <div className="row">
                <input
                  className="input mono"
                  inputMode="numeric"
                  type="password"
                  value={draftSecret}
                  onChange={(e) => setDraftSecret(e.target.value)}
                  placeholder="օր. 123 կամ 5738 (միայն 1–9)"
                  maxLength={9}
                />
                <button
                  className="primary"
                  onClick={() => confirmSecret(phase === 'setupP1' ? 'p1' : 'p2')}
                >
                  Confirm
                </button>
              </div>
              <div className="small">
                Խորհուրդ՝ սարքի փոխանցում (մյուսը չտեսնի թիվը)։
              </div>
            </div>

            {error && <div className="error">{error}</div>}
          </>
        )}

        {phase === 'play' && (
          <>
            <h1>Խաղ</h1>
            <div className="status">
              Հերթը՝ <b>{turn === 'p1' ? names.p1 : names.p2}</b>
              {isBotGame && turn === 'p2' && (
                <span className="pill">Bot մտածում է…</span>
              )}
            </div>

            <div className="grid2">
              <section className="panel">
                <div className="panelTitle">{names.p1}</div>
                <div className="small">Քո փորձերը</div>
                <div className="history">
                  {history.p1.length === 0 ? (
                    <div className="muted">Դեռ փորձ չկա</div>
                  ) : (
                    history.p1.map((h, idx) => (
                      <div className="histRow" key={`${h.guess}-${idx}`}>
                        <span className="mono">{h.guess}</span>
                        <span className="badge">
                          {h.bulls},{h.cows}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </section>

              <section className="panel">
                <div className="panelTitle">{names.p2}</div>
                <div className="small">{isBotGame ? 'Bot-ի փորձերը' : 'Player 2-ի փորձերը'}</div>
                <div className="history">
                  {history.p2.length === 0 ? (
                    <div className="muted">Դեռ փորձ չկա</div>
                  ) : (
                    history.p2.map((h, idx) => (
                      <div className="histRow" key={`${h.guess}-${idx}`}>
                        <span className="mono">{h.guess}</span>
                        <span className="badge">
                          {h.bulls},{h.cows}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </section>
            </div>

            <div className="guessBox">
              <div className="label">Գուշակել</div>
              <div className="row">
                <input
                  className="input mono"
                  inputMode="numeric"
                  value={draftGuess}
                  onChange={(e) => setDraftGuess(e.target.value)}
                  placeholder="Գրիր թիվ (միայն 1–9, առանց կրկնվող)"
                  maxLength={9}
                  disabled={isBotGame && turn === 'p2'}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') submitGuess(turn, draftGuess)
                  }}
                />
                <button
                  className="primary"
                  onClick={() => submitGuess(turn, draftGuess)}
                  disabled={isBotGame && turn === 'p2'}
                >
                  Submit
                </button>
              </div>
              {error && <div className="error">{error}</div>}
              <div className="small">Օրինակ՝ եթե գաղտնի թիվը 4275 է, գուշակումը 4375 → արդյունք 3,0</div>
            </div>
          </>
        )}

        {phase === 'done' && (
          <>
            <h1>Վերջ</h1>
            <div className="win">
              Հաղթող՝ <b>{winner === 'p1' ? names.p1 : names.p2}</b>
            </div>
            <div className="small">
              {names.p1} փորձեր՝ <b>{history.p1.length}</b> · {names.p2} փորձեր՝{' '}
              <b>{history.p2.length}</b>
            </div>

            <div className="actions">
              <button className="primary" onClick={() => resetGame(mode)}>
                Play again
              </button>
              <button className="ghost" onClick={() => resetGame('vsBot')}>
                Vs Bot
              </button>
              <button className="ghost" onClick={() => resetGame('twoPlayer')}>
                2 Players
              </button>
            </div>

            {isBotGame && (
              <div className="small muted">
                Bot candidates left: <b>{botState.candidates.length}</b>
              </div>
            )}
          </>
        )}
      </main>
    </div>
  )
}

export default App
