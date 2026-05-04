import cors from 'cors'
import express from 'express'
import { createServer } from 'node:http'
import { Server } from 'socket.io'

const PORT = Number(process.env.PORT || 3001)
const CORS_ORIGIN = process.env.CORS_ORIGIN || '*'
const app = express()
app.use(cors())
app.use(express.json())

app.get('/health', (_req, res) => {
  res.json({ ok: true })
})

const httpServer = createServer(app)
const io = new Server(httpServer, {
  cors: {
    origin: CORS_ORIGIN,
    methods: ['GET', 'POST'],
  },
})

const rooms = new Map()

function isValidSecret(value) {
  if (!/^[1-9]+$/.test(value)) return false
  if (value.length < 2 || value.length > 9) return false
  return new Set(value).size === value.length
}

function scoreGuess(guess, secret) {
  const g = String(guess)
  const s = String(secret)
  let bulls = 0
  const freqG = new Map()
  const freqS = new Map()

  for (let i = 0; i < s.length; i += 1) {
    if (g[i] === s[i]) bulls += 1
    freqG.set(g[i], (freqG.get(g[i]) ?? 0) + 1)
    freqS.set(s[i], (freqS.get(s[i]) ?? 0) + 1)
  }

  let common = 0
  for (const [digit, countG] of freqG.entries()) {
    common += Math.min(countG, freqS.get(digit) ?? 0)
  }

  return { bulls, cows: common }
}

function createRoomId() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  let id = ''
  for (let i = 0; i < 6; i += 1) {
    id += chars[Math.floor(Math.random() * chars.length)]
  }
  return rooms.has(id) ? createRoomId() : id
}

function publicRoomState(room) {
  return {
    id: room.id,
    status: room.status,
    turn: room.turn,
    winner: room.winner,
    players: {
      p1: room.players.p1 ? { name: room.players.p1.name, ready: !!room.secrets.p1 } : null,
      p2: room.players.p2 ? { name: room.players.p2.name, ready: !!room.secrets.p2 } : null,
    },
    history: room.history,
  }
}

function broadcastRoom(roomId) {
  const room = rooms.get(roomId)
  if (!room) return
  io.to(roomId).emit('room_state', publicRoomState(room))
}

function playerKeyBySocket(room, socketId) {
  if (room.players.p1?.socketId === socketId) return 'p1'
  if (room.players.p2?.socketId === socketId) return 'p2'
  return null
}

io.on('connection', (socket) => {
  socket.on('create_room', ({ name }) => {
    const roomId = createRoomId()
    const room = {
      id: roomId,
      status: 'waiting',
      turn: 'p1',
      winner: null,
      players: {
        p1: { socketId: socket.id, name: String(name || 'Player 1').trim() || 'Player 1' },
        p2: null,
      },
      secrets: { p1: null, p2: null },
      history: { p1: [], p2: [] },
    }

    rooms.set(roomId, room)
    socket.join(roomId)
    socket.emit('room_created', { roomId })
    broadcastRoom(roomId)
  })

  socket.on('join_room', ({ roomId, name }) => {
    const room = rooms.get(String(roomId || '').trim())
    if (!room) {
      socket.emit('room_error', { message: 'Room not found.' })
      return
    }
    if (room.players.p2) {
      socket.emit('room_error', { message: 'Room is full.' })
      return
    }

    room.players.p2 = { socketId: socket.id, name: String(name || 'Player 2').trim() || 'Player 2' }
    socket.join(room.id)
    broadcastRoom(room.id)
  })

  socket.on('set_secret', ({ roomId, secret }) => {
    const room = rooms.get(String(roomId || '').trim())
    if (!room) return
    const key = playerKeyBySocket(room, socket.id)
    if (!key) return

    const value = String(secret || '').trim()
    if (!isValidSecret(value)) {
      socket.emit('room_error', { message: 'Invalid secret format.' })
      return
    }
    room.secrets[key] = value
    if (room.secrets.p1 && room.secrets.p2) {
      room.status = 'playing'
      room.turn = 'p1'
      room.winner = null
      room.history = { p1: [], p2: [] }
    }
    broadcastRoom(room.id)
  })

  socket.on('make_guess', ({ roomId, guess }) => {
    const room = rooms.get(String(roomId || '').trim())
    if (!room || room.status !== 'playing') return
    const key = playerKeyBySocket(room, socket.id)
    if (!key || room.turn !== key) return

    const value = String(guess || '').trim()
    if (!isValidSecret(value)) {
      socket.emit('room_error', { message: 'Invalid guess format.' })
      return
    }

    const opponent = key === 'p1' ? 'p2' : 'p1'
    const targetSecret = room.secrets[opponent]
    if (!targetSecret || value.length !== targetSecret.length) {
      socket.emit('room_error', { message: 'Guess length must match opponent secret length.' })
      return
    }

    const { bulls, cows } = scoreGuess(value, targetSecret)
    room.history[key].unshift({ guess: value, bulls, cows })

    if (bulls === targetSecret.length) {
      room.status = 'finished'
      room.winner = key
    } else {
      room.turn = opponent
    }
    broadcastRoom(room.id)
  })

  socket.on('disconnect', () => {
    for (const room of rooms.values()) {
      let changed = false
      if (room.players.p1?.socketId === socket.id) {
        room.players.p1 = null
        room.status = 'finished'
        room.winner = 'p2'
        changed = true
      } else if (room.players.p2?.socketId === socket.id) {
        room.players.p2 = null
        room.status = 'finished'
        room.winner = 'p1'
        changed = true
      }
      if (changed) {
        broadcastRoom(room.id)
      }
    }
  })
})

httpServer.listen(PORT, () => {
  console.log(`Server listening on http://localhost:${PORT}`)
})
