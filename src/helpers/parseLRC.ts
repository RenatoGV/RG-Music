interface LyricLine {
   time: number
   content: string
}

// Acepta [m:ss], [mm:ss], [mm:ss.x], [mm:ss.xx], [mm:ss.xxx] y varias marcas por línea
const TIME_TAG = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g

export const parseLRC = (lrcText: string): LyricLine[] => {
   const entries: LyricLine[] = [{ time: 0, content: '♪' }]

   for (const line of lrcText.split('\n')) {
      const tags = [...line.matchAll(TIME_TAG)]
      if (tags.length === 0) continue

      const content = line.replace(TIME_TAG, '').trim() || '♪'

      for (const tag of tags) {
         const fraction = tag[3] ? Number(`0.${tag[3]}`) : 0
         entries.push({ time: Number(tag[1]) * 60 + Number(tag[2]) + fraction, content })
      }
   }

   entries.sort((a, b) => a.time - b.time)

   const lyricLines: LyricLine[] = []

   for (const entry of entries) {
      if (entry.content === '♪' && lyricLines.at(-1)?.content === '♪') continue
      lyricLines.push(entry)
   }

   return lyricLines.filter((line, index) => {
      if (line.content !== '♪') return true

      const nextLine = lyricLines[index + 1]

      // Si es la última línea, su duración depende del final del track
      if (!nextLine) return true

      return Math.round((nextLine.time - line.time) * 1000) >= 5000
   })
}