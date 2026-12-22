export type LrclibResult = {
   id?: number | null
   trackName?: string | null
   duration?: number | null
   instrumental?: boolean | null
   plainLyrics?: string | null
   syncedLyrics?: string | null
}

export type LyricsData = {
   plainLyrics: string | null
   syncedLyrics: string | null
}

// Una synced gana si no es más de N s peor que la más cercana
const SYNCED_PREFERENCE_WINDOW_SECONDS = 3
// Una synced cuya última línea cae más allá del final de la pista (+ margen) no encaja
const SYNCED_OVERRUN_SLACK_SECONDS = 3
// Con una synced así de cerca ya no hace falta seguir buscando
const CONFIDENT_DIFF_SECONDS = 1.5
// Líneas con texto real que debe tener una letra para considerarla útil
const MIN_MEANINGFUL_LINES = 2

const TIME_TAG = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g
const NON_TEXT = /[\s\u266A\u266B\u266C\u2669.,;:!?'"()[\]{}*#_\-–—…]/g

const countMeaningfulLines = (text: string): number => text.split('\n').filter((line) => line.replace(TIME_TAG, '').replace(NON_TEXT, '').length >= 2).length

export const hasUsableText = (text?: string | null): text is string => Boolean(text) && countMeaningfulLines(text as string) >= MIN_MEANINGFUL_LINES

// Descarta letras vacías, "♪" sueltos o solo con marcas de tiempo
export const cleanLyrics = (item?: { plainLyrics?: string | null; syncedLyrics?: string | null } | null): LyricsData | null => {
   const plainLyrics = hasUsableText(item?.plainLyrics) ? item?.plainLyrics ?? null : null
   const syncedLyrics = hasUsableText(item?.syncedLyrics) ? item?.syncedLyrics ?? null : null

   return plainLyrics || syncedLyrics ? { plainLyrics, syncedLyrics } : null
}

export const getLastTimestamp = (synced?: string | null): number | null => {
   if (!synced) return null

   let last: number | null = null
   for (const match of synced.matchAll(TIME_TAG)) {
      const seconds = Number(match[1]) * 60 + Number(match[2]) + (match[3] ? Number(`0.${match[3]}`) : 0)
      if (last === null || seconds > last) last = seconds
   }

   return last
}

type Scored = { item: LrclibResult; lyrics: LyricsData; diff: number; tier: 0 | 1 | 2 }

const score = (item: LrclibResult, lyrics: LyricsData, target: number): Scored => {
   const diff = typeof item.duration === 'number' ? Math.abs(item.duration - target) : Number.POSITIVE_INFINITY

   if (!lyrics.syncedLyrics) return { item, lyrics, diff, tier: 1 } // solo letra plana

   const last = getLastTimestamp(lyrics.syncedLyrics)
   const overruns = last !== null && last > target + SYNCED_OVERRUN_SLACK_SECONDS
   return { item, lyrics, diff, tier: overruns ? 2 : 0 } // 0: synced que encaja, 2: synced desfasada
}

const usable = (items: LrclibResult[], target: number): Scored[] =>
   items.flatMap((item) => {
      const lyrics = cleanLyrics(item)
      return lyrics ? [score(item, lyrics, target)] : []
   })

export const pickBestLyrics = (items: LrclibResult[], target: number): LyricsData | null => {
   const scored = usable(items, target)
   if (scored.length === 0) return null

   const bestDiff = Math.min(...scored.map((entry) => entry.diff))
   const pool = Number.isFinite(bestDiff) ? scored.filter((entry) => entry.diff <= bestDiff + SYNCED_PREFERENCE_WINDOW_SECONDS) : scored

   pool.sort((a, b) => a.tier - b.tier || a.diff - b.diff)
   return pool[0].lyrics
}

export const hasConfidentMatch = (items: LrclibResult[], target: number): boolean => usable(items, target).some((entry) => entry.tier === 0 && entry.diff <= CONFIDENT_DIFF_SECONDS && Boolean(entry.lyrics.syncedLyrics))

const normalizeTitle = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '')

// Evita que una variante invertida (artista/título intercambiados) cuele otra canción
// solo porque dura parecido. Acepta (feat. X), remaster, etc. por inclusión.
export const isSameTitle = (resultTitle: string | null | undefined, wanted: string): boolean => {
   if (!resultTitle) return true

   const a = normalizeTitle(resultTitle)
   const b = normalizeTitle(wanted)

   if (!a || !b) return true
   
   return a.includes(b) || b.includes(a)
}