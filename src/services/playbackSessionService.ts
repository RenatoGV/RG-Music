import { loadData, saveData } from "@/helpers/storage"
import TrackPlayer from "@/helpers/track-player-compat"
import { StoredPlayback, Track } from "@/helpers/types"
import { setRestoringSession } from "@/services/sessionPersistence"

async function waitForActiveTrack(expectedIndex: number, expectedUrl: string) {
   const deadline = Date.now() + 2000

   while (Date.now() < deadline) {
      const activeTrack = TrackPlayer.getActiveTrack()
      const activeIndex = TrackPlayer.getActiveTrackIndex()

      if (activeIndex === expectedIndex && activeTrack?.url === expectedUrl) return true

      await new Promise((resolve) => setTimeout(resolve, 50))
   }

   return false
}

async function hasLivePlayback() {
   const deadline = Date.now() + 600

   while (Date.now() < deadline) {
      if (TrackPlayer.getQueue().length > 0) return true
      await new Promise((resolve) => setTimeout(resolve, 100))
   }

   return false
}

const resolveQueue = (playback: StoredPlayback): Track[] => {
   if (playback.queueUrls?.length) {
      const library = new Map((loadData<Track[]>('tracks') ?? []).map((track) => [track.url, track]))
      return playback.queueUrls
         .map((url) => library.get(url))
         .filter((track): track is Track => Boolean(track))
   }

   return playback.queue ?? []
}

export async function restorePlaybackSession() {
   const storedQueue = loadData<StoredPlayback | string>('playback_queue')
   const storedPosition = loadData<number>('playback_position')

   if (!storedQueue) return

   let playback: StoredPlayback
   try {
      playback = typeof storedQueue === 'string' ? (JSON.parse(storedQueue) as StoredPlayback) : storedQueue
   } catch (error) {
      console.warn('No se pudo interpretar la sesión de reproducción guardada', error)
      return
   }

   const savedIndex = typeof playback.currentTrackIndex === 'number' ? playback.currentTrackIndex : 0
   const savedUrl = playback.currentUrl ?? playback.queueUrls?.[savedIndex] ?? playback.queue?.[savedIndex]?.url

   const queue = resolveQueue(playback)
   if (queue.length === 0) return

   // Si el servicio sigue sonando (app cerrada desde Recientes), no se pisa esa reproducción
   if (await hasLivePlayback()) {
      return
   }

   // La canción actual puede haberse eliminado: se busca por URL, no por índice
   const foundIndex = savedUrl ? queue.findIndex((track) => track.url === savedUrl) : -1
   const safeIndex = Math.max(foundIndex, 0)
   const hasPosition = foundIndex >= 0 && typeof storedPosition === 'number' && storedPosition > 0

   setRestoringSession(true) // los eventos de la propia restauración no deben guardar nada
   try {
      await TrackPlayer.reset()
      await TrackPlayer.add(queue)
      await TrackPlayer.skip(safeIndex)

      if (hasPosition) {
         if (await waitForActiveTrack(safeIndex, queue[safeIndex].url)) {
            await TrackPlayer.seekTo(storedPosition)
         } else {
            console.warn('No se pudo confirmar la pista antes de restaurar la posición')
         }
      }
   } finally {
      // Deja guardado el estado ya depurado (sin canciones eliminadas) y conserva la posición
      saveData('playback_queue', {
         queueUrls: queue.map((track) => track.url),
         currentTrackIndex: safeIndex,
         currentUrl: queue[safeIndex].url,
      })
      saveData('playback_position', hasPosition ? storedPosition : 0)

      // Los eventos de la restauración llegan con retraso: se reanuda el guardado un poco después
      setTimeout(() => setRestoringSession(false), 1000)
   }
}
