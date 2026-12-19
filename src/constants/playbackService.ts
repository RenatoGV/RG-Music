import { scheduleAlarmNotification } from "@/helpers/notifications"
import { loadData, saveData } from "@/helpers/storage"
import TrackPlayer, { Event } from "@/helpers/track-player-compat"
import { StoredPlayback } from "@/helpers/types"

export const playbackService = () => {
    TrackPlayer.registerRemoteHandlers({
        play: (command) => command.performDefault(),
        pause: (command) => command.performDefault(),
        next: (command) => command.performDefault(),
        previous: (command) => command.performDefault(),
    })

    TrackPlayer.addEventListener(Event.PlaybackError, async() => {
        const track = TrackPlayer.getActiveTrack()
        await scheduleAlarmNotification({title: 'Error al reproducir', message: `No se pudo reproducir ${track?.title}`})
        TrackPlayer.skipToNext()
    })
    
    const persistSession = (savePosition = true) => {
        try {
            const queue = TrackPlayer.getQueue()
            const index = TrackPlayer.getActiveTrackIndex()

            if (queue.length === 0 || typeof index !== 'number' || index < 0) {
                return
            }

            saveData('playback_queue', {
                queueUrls: queue.map((track) => track.url),
                currentTrackIndex: index,
            })

            if (savePosition) saveData('playback_position', TrackPlayer.getProgress().position)
        } catch (error) {
            console.warn('No se pudo guardar la sesión de reproducción', error)
        }
    }

    TrackPlayer.addEventListener(Event.PlaybackActiveTrackChanged, ({ track, index }) => {
        if (track == null) return

        const stored = loadData<StoredPlayback>('playback_queue')

        if (stored?.queueUrls && stored.queueUrls[index] === track.url) {
            // La cola ya está guardada: solo cambia el índice (no depende de getQueue)
            saveData('playback_queue', { ...stored, currentTrackIndex: index })
        } else {
            // La cola cambió por otra vía: reconstruirla desde el reproductor
            persistSession(false)
        }

        // Canción nueva = empieza en 0 (evita restaurar la posición de la canción anterior)
        saveData('playback_position', 0)
    })

    TrackPlayer.addEventListener(Event.PlaybackActiveTrackChanged, ({ track }) => {
        if (track == null) return
        persistSession(true)
    })

    TrackPlayer.addEventListener(Event.QueueChanged, () => persistSession(false))

    TrackPlayer.addEventListener(Event.PlaybackProgress, ({ position }) => {
        if (position > 0) saveData('playback_position', position)
    })
}
