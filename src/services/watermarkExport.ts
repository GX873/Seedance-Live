import {
  BlobSource, BufferTarget, Conversion, Input, MP4, WEBM, QTFF, MATROSKA,
  Mp4OutputFormat, Output, QUALITY_HIGH, WebMOutputFormat,
} from 'mediabunny'
import type { TextWatermark } from '@/types'
import { drawWatermark, normalizeWatermark } from '@/lib/watermark'

export async function exportWatermarkedVideo(
  source: Blob, style: TextWatermark, signal: AbortSignal, progress: (fraction: number) => void,
): Promise<Blob> {
  signal.throwIfAborted()
  const mark = normalizeWatermark(style)
  if (!mark.text) throw new Error('Empty watermark')
  const input = new Input({ source: new BlobSource(source), formats: [MP4, WEBM, QTFF, MATROSKA] })
  const canvas = document.createElement('canvas')
  try {
    const ctx = canvas.getContext('2d', { alpha: false })
    if (!ctx) throw new Error('Canvas unavailable')
    // Keep the source timestamps and pass through compatible audio without re-recording playback.
    for (const codec of ['avc', 'vp9'] as const) {
      signal.throwIfAborted()
      const format = codec === 'avc' ? new Mp4OutputFormat() : new WebMOutputFormat()
      const target = new BufferTarget()
      const conversion = await Conversion.init({
        input, output: new Output({ format, target }), showWarnings: false,
        video: {
          codec, quality: QUALITY_HIGH, allowTransformationMetadata: false,
          process(sample) {
            if (canvas.width !== sample.displayWidth) canvas.width = sample.displayWidth
            if (canvas.height !== sample.displayHeight) canvas.height = sample.displayHeight
            sample.draw(ctx, 0, 0)
            drawWatermark(ctx, mark)
            return canvas
          },
        },
      })
      // A conversion can be valid with only audio or only video. Never silently drop either.
      if (!conversion.isValid || !conversion.utilizedTracks.some(track => track.isVideoTrack()) ||
          conversion.discardedTracks.some(({ track }) => track.isAudioTrack() || track.isVideoTrack())) {
        await conversion.cancel()
        continue
      }
      const cancel = () => { void conversion.cancel() }
      signal.addEventListener('abort', cancel, { once: true })
      try {
        signal.throwIfAborted()
        conversion.onProgress = progress
        await conversion.execute()
        signal.throwIfAborted()
        if (!target.buffer?.byteLength) throw new Error('Empty video')
        return new Blob([target.buffer], { type: format.mimeType })
      } finally {
        signal.removeEventListener('abort', cancel)
      }
    }
    throw new Error('No compatible video and audio encoder')
  } finally {
    input.dispose()
    canvas.width = canvas.height = 0
  }
}
