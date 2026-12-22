import { Lyrics } from '@/components/player/Lyrics'
import TrackPlayer from '@/helpers/track-player-compat'
import type { Track } from '@/helpers/types'
import { View } from 'react-native'

interface PlayerLyricsViewProps {
   track: Track
}

const PlayerLyricsView = ({ track }: Readonly<PlayerLyricsViewProps>) => (
   <View style={{ flex: 1, paddingBottom: 20 }}>
      <Lyrics
         trackUrl={track.url}
         artist={track.artist}
         track={track.title}
         lyricId={track.lyric_id}
         duration={track.duration ?? (TrackPlayer.getProgress().duration || undefined)}
      />
   </View>
)

export default PlayerLyricsView
