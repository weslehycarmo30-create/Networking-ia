// OLIMPO-099: the 3D libraries go to a chunk of their own, loaded only with the 3D scene.
// They change only when dependencies are upgraded, so a returning visitor keeps them cached when
// a deploy changes just the scene's own code.
// React needs a chunk of its own too. Without one, Rollup moves React (shared by the app and by
// @react-three/fiber) into the 3D chunk, and the 2D app would then download the 3D libraries at startup.
const scenePackages = new Set(['three', '@react-three/fiber'])
const reactPackages = new Set(['react', 'react-dom', 'scheduler'])

export function packageOf(moduleId: string): string | undefined {
  const path = moduleId.replaceAll('\\', '/')
  const marker = '/node_modules/'
  const at = path.lastIndexOf(marker)
  if (at < 0) return undefined
  const parts = path.slice(at + marker.length).split('/')
  return parts[0].startsWith('@') ? `${parts[0]}/${parts[1]}` : parts[0]
}

export function chunkFor(moduleId: string): string | undefined {
  const name = packageOf(moduleId)
  if (!name) return undefined
  if (reactPackages.has(name)) return 'react-vendor'
  if (scenePackages.has(name)) return 'scene-vendor'
  return undefined
}
