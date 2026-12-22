import { loadData, saveData } from '@/helpers/storage'
import TrackPlayer from '@/helpers/track-player-compat'
import { StoredPlayback } from '@/helpers/types'

// Tras una transición, la posición/índice leídos del reproductor aún son de la pista anterior
const TRANSITION_GUARD_MS = 1500
const QUEUE_DEBOUNCE_MS = 400

let restoring = false
let lastTransitionAt = 0
let queueVersion = 0

export const setRestoringSession = (value: boolean) => { restoring = value }

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

const readSession = (): StoredPlayback | null => {
   const stored = loadData<StoredPlayback | string>('playback_queue')
   if (!stored) return null
   try {
      const playback = typeof stored === 'string' ? JSON.parse(stored) as StoredPlayback : stored
      if (Array.isArray(playback.queueUrls)) return playback
      if (Array.isArray(playback.queue)) {
         return {
            ...playback,
            queueUrls: playback.queue.map((track) => track.url),
            currentUrl: playback.currentUrl ?? playback.queue[playback.currentTrackIndex]?.url,
         }
      }
      return null
   } catch (error) {
      console.warn('No se pudo interpretar la cola de reproducción guardada', error)
      return null
   }
}

export const clearPlaybackSession = () => {
   queueVersion++
   saveData('playback_queue', '')
   saveData('playback_position', '')
}

export const persistQueueNow = (currentUrlHint?: string) => {
   try {
      const queue = TrackPlayer.getQueue()
      if (queue.length === 0) return // nunca pisar la sesión con una cola vacía (reset, dismiss, arranque)

      const urls = queue.map((track) => track.url)
      const currentUrl = currentUrlHint ?? readSession()?.currentUrl ?? TrackPlayer.getActiveTrack()?.url

      let index = currentUrl ? urls.indexOf(currentUrl) : -1
      if (index < 0) {
         const active = TrackPlayer.getActiveTrackIndex()
         index = typeof active === 'number' && active >= 0 && active < urls.length ? active : 0
      }

      saveData('playback_queue', { queueUrls: urls, currentTrackIndex: index, currentUrl: urls[index] })
   } catch (error) {
      console.warn('No se pudo guardar la cola de reproducción', error)
   }
}

// Cambió la pista activa: el evento trae el índice y la URL, no se leen getters nativos
export const persistTransition = (index: number) => {
   if (restoring) return

   lastTransitionAt = Date.now()
   const stored = readSession()
   const url = stored?.queueUrls?.[index]
   if (typeof url !== 'string') {
      return
   }

   saveData('playback_queue', { ...stored, currentTrackIndex: index, currentUrl: url })

   saveData('playback_position', 0)   // pista nueva = empieza en 0
}

// La cola puede cambiar en varios pasos (remove + add): se espera a que se estabilice.
// Devuelve la promesa para que la librería la espere también en segundo plano.
export const persistQueueSoon = async () => {
   const version = ++queueVersion
   await sleep(QUEUE_DEBOUNCE_MS)

   if (version !== queueVersion || restoring) return
   persistQueueNow()
}

export const persistPosition = (position: number, mediaId?: string) => {
   if (restoring || !(position > 0)) return

   // PlaybackProgressUpdated incluye mediaId; sirve para reparar el índice si faltó
   // MediaItemTransition en el runtime headless o si un getter aún va por detrás.
   const stored = readSession()
   let repairedIndex = false
   if (mediaId && stored?.queueUrls?.length) {
      const activeIndex = stored.queueUrls.indexOf(mediaId)
      if (activeIndex >= 0 && (stored.currentTrackIndex !== activeIndex || stored.currentUrl !== mediaId)) {
         saveData('playback_queue', { ...stored, currentTrackIndex: activeIndex, currentUrl: mediaId })
         repairedIndex = true
      }
   }
   if (!repairedIndex && Date.now() - lastTransitionAt < TRANSITION_GUARD_MS) return

   saveData('playback_position', position)
}

export const persistPositionNow = () => {
   if (restoring || Date.now() - lastTransitionAt < TRANSITION_GUARD_MS) return
   try {
      persistPosition(TrackPlayer.getProgress().position)
   } catch (error) {
      console.warn('No se pudo guardar la posición', error)
   }
}
