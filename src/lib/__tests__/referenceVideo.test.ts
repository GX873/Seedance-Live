import { describe, expect, it } from 'vitest'
import { isVideoSource, videoSourceFromInput } from '@/lib/referenceVideo'

describe('reference video sources', () => {
  it('preserves signed paths, encoding, case and repeated query parameters', () => {
    const url = 'https://Media.example.invalid:8443/a%2Fb?part=1&part=2&sig=a%2BB%3D'
    expect(videoSourceFromInput(`  ${url}  `, 'url')).toBe(url)
    expect(isVideoSource('http://cdn.example.invalid/demo.mov')).toBe(true)
    expect(isVideoSource('https://[2001:db8::1]/movie')).toBe(true)
  })

  it('adds exactly one prefix to an asset ID and never guesses an ID from a bad URL', () => {
    expect(videoSourceFromInput(' aB-123_4 ', 'id')).toBe('asset://aB-123_4')
    expect(videoSourceFromInput('asset://aB-123_4', 'id')).toBe('asset://aB-123_4')
    expect(videoSourceFromInput('aB-123_4', 'url')).toBeUndefined()
    expect(videoSourceFromInput('https://media.example.invalid/file', 'id')).toBeUndefined()
    expect(videoSourceFromInput('file.mp4', 'id')).toBeUndefined()
  })

  it('rejects local, malformed and credential-bearing references without fetching them', () => {
    for (const value of [
      undefined, '', 'asset://', 'asset://asset://x', 'asset://a?b', 'asset://a b', 'asset://a/b',
      'file:///clip.mov', 'blob:https://example.invalid/abc', 'data:video/mp4;base64,AA==',
      'ftp://example.invalid/clip.mp4', 'https:///example.invalid', 'https://user:pass@example.invalid/file',
      'https://media.example.invalid/a b', 'https://cdn.example.invalid:99999/a', 'https://..',
      'http://localhost/a', 'http://127.1/a', 'http://10.0.0.2/', 'http://172.20.0.1/a',
      'https://192.168.1.1/v', 'https://[::1]/a', 'https://[fd00::1]/a', 'https://server.local/a',
    ]) expect(isVideoSource(value), value).toBe(false)
  })
})
