import type { ProviderProfile, StoredAsset, VideoTask } from '@/types'
import { isAssetUrl, isHttpUrl } from './blob'

export type SourceMode = 'url' | 'id'

// 方舟只允许本地图片和音频走 Blob；无效引用不能回退为本地文件。
export function requiresArkReference(asset: StoredAsset): boolean {
  return asset.sourceUrl !== undefined || !asset.blobId || asset.role === 'referenceVideo'
}

export function hasInvalidAssetSource(asset: StoredAsset): boolean {
  return requiresArkReference(asset) && !isAssetSource(asset.sourceUrl)
}

// 原配置不存在时，不能把签名链接、素材 ID 或视频文件交给回退的供应商。
export function assetProviderChanged(task: VideoTask, profile: ProviderProfile, assets: StoredAsset[]): boolean {
  return (task.providerId !== profile.id || task.providerKind !== profile.kind)
    && assets.some(requiresArkReference)
}

// 只检查格式及明显的本机/内网地址，不探测远端，也不重写签名 URL。
export function isAssetSource(source?: string): source is string {
  if (!source || typeof source !== 'string') return false
  if (isAssetUrl(source)) return /^asset:\/\/[a-zA-Z0-9][\w-]*$/.test(source)
  if (!isHttpUrl(source) || /[\s\\\p{Cc}]/u.test(source)) return false
  const authority = source.slice(source.indexOf('//') + 2).split(/[/?#]/, 1)[0]
  if (!authority || authority.includes('@')) return false
  try {
    const host = new URL(source).hostname.replace(/\.$/, '')
    if (host.startsWith('[')) return !/^\[(?:::|f[cd]|fe[89ab]|ff)/.test(host)
    if (!host.includes('.') || /(^|\.)(localhost|local)$/.test(host)) return false
    if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) {
      const [a, b] = host.split('.').map(Number)
      return !(a === 0 || a === 10 || a === 127 || a >= 224 || (a === 169 && b === 254) ||
        (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127))
    }
    return host.split('.').every(label => /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label))
  } catch {
    return false
  }
}

export function assetSourceFromInput(input: string, mode: SourceMode): string | undefined {
  const value = input.trim()
  const source = mode === 'id' && !isAssetUrl(value) ? `asset://${value}` : value
  if (mode === 'url' && !isHttpUrl(source)) return
  return isAssetSource(source) ? source : undefined
}
