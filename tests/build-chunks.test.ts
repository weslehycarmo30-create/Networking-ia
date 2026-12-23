// OLIMPO-099: how the build splits libraries into chunks (vite.chunks.ts).
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { chunkFor, packageOf } from '../vite.chunks'

describe('divisão do build em pedaços', () => {
  it('reconhece o pacote em caminhos Unix, Windows e com escopo', () => {
    assert.equal(packageOf('/repo/node_modules/three/build/three.module.js'), 'three')
    assert.equal(packageOf('C:\\repo\\node_modules\\@react-three\\fiber\\dist\\index.js'), '@react-three/fiber')
    assert.equal(packageOf('/repo/node_modules/.pnpm/node_modules/react/index.js'), 'react')
    assert.equal(packageOf('/repo/src/ui/App.tsx'), undefined)
  })

  it('bibliotecas 3D vão para o pedaço da cena, carregado só com o 3D', () => {
    assert.equal(chunkFor('/repo/node_modules/three/build/three.module.js'), 'scene-vendor')
    assert.equal(chunkFor('/repo/node_modules/@react-three/fiber/dist/index.js'), 'scene-vendor')
  })

  it('o React tem pedaço próprio, para o app 2D não depender do pedaço 3D', () => {
    for (const name of ['react', 'react-dom', 'scheduler']) {
      assert.equal(chunkFor(`/repo/node_modules/${name}/index.js`), 'react-vendor')
    }
  })

  it('código do app e pacotes parecidos ficam onde o Vite decidir', () => {
    assert.equal(chunkFor('/repo/src/scenes/City3D.tsx'), undefined)
    assert.equal(chunkFor('/repo/node_modules/three-stdlib/index.js'), undefined)
    assert.equal(chunkFor('/repo/node_modules/react-is/index.js'), undefined)
  })
})
