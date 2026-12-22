import { createLyricsAxiosInstance } from "@/helpers/networkRequest"
import { loadData, removeData, saveData } from "@/helpers/storage"
import { isAxiosError } from "axios"
import { cleanLyrics, hasConfidentMatch, isSameTitle, LrclibResult, LyricsData, pickBestLyrics } from "@/helpers/lyricsMatching"

export type { LyricsData }

const LRCLIB_API = 'https://lrclib.net/api/get'
const LRCLIB_SEARCH_API = 'https://lrclib.net/api/search'

type GetLyricsParams = {
   trackUrl: string
   track: string
   artist?: string
   lyricId?: string
   duration?: number
   signal?: AbortSignal
}

type CachedLyrics = {
   lyricId: string | null
   lyrics: LyricsData
}

type SearchVariant = {
   artist: string
   track: string
}

class LyricsService {
   async getLyrics(params: GetLyricsParams): Promise<LyricsData | null> {
      const { trackUrl, signal } = params
      const lyricId = params.lyricId?.trim() || null

      if(signal?.aborted) return null

      const cacheKey = this.getCacheKey(trackUrl)
      const cached = loadData<CachedLyrics>(cacheKey)
      const cachedLyrics = cleanLyrics(cached?.lyrics)

      if (cached?.lyricId === lyricId && cachedLyrics) return cachedLyrics

      const lyrics = await this.fetchFromLrclib({ ...params, lyricId: lyricId ?? undefined })

      if (signal?.aborted) return null

      if(lyrics) {
         try {
            saveData(cacheKey, { lyricId, lyrics } satisfies CachedLyrics)
         } catch (error) {
            console.warn('No se pudo guardar la letra', error)
         }
      }

      return lyrics
   }

   removeCachedLyrics(trackUrl: string): boolean {
      return removeData(this.getCacheKey(trackUrl))
   }

   private getCacheKey(trackUrl: string): string {
      return `lyrics:v3:${trackUrl}`
   }

   async fetchFromLrclib({ track, artist, lyricId, duration, signal }: GetLyricsParams): Promise<LyricsData | null> {
      const axiosClient = createLyricsAxiosInstance()
      const variants = this.getVariants(track, artist)

      if (lyricId) {
         const lyrics = await this.fetchLyrics(axiosClient, `${LRCLIB_API}/${encodeURIComponent(lyricId)}`, signal)
         if(lyrics) return lyrics
      }

      if (typeof duration === 'number' && duration > 0) {
         // Se juntan candidatos de todas las variantes y se elige el mejor en conjunto
         const candidates = new Map<string, LrclibResult>()

         for (const variant of variants) {
            const results = await this.searchLrclib(axiosClient, variant, signal)

            for (const result of results) {
               candidates.set(String(result.id ?? `${variant.artist}|${candidates.size}`), result)
            }

            if (hasConfidentMatch([...candidates.values()], duration)) break
         }

         const best = pickBestLyrics([...candidates.values()], duration)
         if (best) return best
      }

      // Sin duración o sin resultados útiles en /search: comportamiento anterior
      for (const variant of variants) {
         const url = `${LRCLIB_API}?artist_name=${encodeURIComponent(variant.artist)}&track_name=${encodeURIComponent(variant.track)}`
         const lyrics = await this.fetchLyrics(axiosClient, url, signal)

         if (lyrics) return lyrics
      }

      return null
   }

   private async searchLrclib(client: ReturnType<typeof createLyricsAxiosInstance>, variant: SearchVariant, signal?: AbortSignal): Promise<LrclibResult[]> {
      const params = new URLSearchParams({ track_name: variant.track })
      if (variant.artist && variant.artist !== 'Desconocido') params.set('artist_name', variant.artist)

      const { data } = await client.get<unknown>(`${LRCLIB_SEARCH_API}?${params}`, { signal })
      if (!Array.isArray(data)) return []

      return (data as LrclibResult[]).filter((item) => isSameTitle(item.trackName, variant.track))
   }

   private async fetchLyrics(client: ReturnType<typeof createLyricsAxiosInstance>, url: string, signal?: AbortSignal): Promise<LyricsData | null> {
      try {
         const { data } = await client.get<Partial<LyricsData> | null>(url, { signal })
         return cleanLyrics(data)
      } catch (error) {
         if(isAxiosError(error) && error.response?.status === 404) return null
         throw error
      }
   }

   private readonly getVariants = (track: string, artist?: string): SearchVariant[] => {
      const trackName = track.trim()
      const artistName = artist?.trim() ?? ''

      if (!trackName) return []

      const variants: SearchVariant[] = [
         { artist: artistName, track: trackName }
      ]

      const parts = trackName.split('-')
      if (parts.length === 2) {
         const [first, second] = parts.map(p => p.trim())

         variants.push(
            { artist: first, track: second },
            { artist: second, track: first }
         )
      }

      if(artistName.includes('/')) {
         for (const name of artistName.split('/')) {
            variants.push({ artist: name.trim(), track: trackName })
         }
      }

      return variants
   }
}

export const lyricsService = new LyricsService()