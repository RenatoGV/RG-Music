import { scheduleAlarmNotification } from "@/helpers/notifications"
import TrackPlayer, { Event } from "@/helpers/track-player-compat"
import { persistPosition, persistPositionNow, persistQueueSoon, persistTransition } from "@/services/sessionPersistence"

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
    
    TrackPlayer.addEventListener(Event.PlaybackActiveTrackChanged, (event) => {
        if (typeof event?.index !== 'number') return
        try {
            persistTransition(event.index)
        } catch (error) {
            console.error('No se pudo guardar la transición de reproducción', error)
        }
    })

    TrackPlayer.addEventListener(Event.QueueChanged, () => persistQueueSoon())

    TrackPlayer.addEventListener(Event.PlaybackProgress, ({ position, mediaId }) => persistPosition(position, mediaId))

    TrackPlayer.addEventListener(Event.PlaybackState, ({ state }) => {
        if (state === 'paused') persistPositionNow()
    })
}
