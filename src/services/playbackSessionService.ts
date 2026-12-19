import { loadData } from "@/helpers/storage"
import TrackPlayer from "@/helpers/track-player-compat"
import { StoredPlayback, Track } from "@/helpers/types"

async function waitForActiveTrack(expectedIndex: number, expectedUrl: string) {
   const deadline = Date.now() + 2000

   while (Date.now() < deadline) {
      const activeTrack = TrackPlayer.getActiveTrack()
      const activeIndex = TrackPlayer.getActiveTrackIndex()

      if (activeIndex === expectedIndex && activeTrack?.url === expectedUrl) {
         return true
      }

      await new Promise((resolve) => setTimeout(resolve, 50))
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

   const playback = typeof storedQueue === 'string'
      ? (JSON.parse(storedQueue)) as StoredPlayback
      : storedQueue

   const savedIndex = typeof playback.currentTrackIndex === 'number' ? playback.currentTrackIndex : 0
   const savedUrl = playback.queueUrls?.[savedIndex] ?? playback.queue?.[savedIndex]?.url

   const queue = resolveQueue(playback)
   if (queue.length === 0) return

   // La canción actual puede haberse eliminado: se busca por URL, no por índice
   const foundIndex = savedUrl ? queue.findIndex((track) => track.url === savedUrl) : -1
   const safeIndex = Math.max(foundIndex, 0)

   TrackPlayer.reset()
   TrackPlayer.add(queue)
   TrackPlayer.skip(safeIndex)

   if (foundIndex >= 0 && typeof storedPosition === 'number' && storedPosition > 0) {
      const trackIsActive = await waitForActiveTrack(safeIndex, queue[safeIndex].url)

      if (!trackIsActive) {
         console.warn('No se pudo confirmar la pista antes de restaurar la posición')
         return
      }

      TrackPlayer.seekTo(storedPosition)
   }
}