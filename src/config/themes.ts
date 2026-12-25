export const ARTWORKS = ['summit', 'sail', 'gate', 'aurora', 'eclipse'] as const
export type Artwork = typeof ARTWORKS[number]

export function artworkUrl(id: Artwork) {
  return '/art/' + id + '.webp'
}
