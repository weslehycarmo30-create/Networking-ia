// Varredura rápida de acessibilidade da tela atual do OLIMPO (OLIMPO-096).
//
// Como usar: abra a demonstração (local ou https://weslehycarmo30-create.github.io/Networking-ia/),
// vá até a tela que quer conferir, abra o console do navegador (F12), cole este arquivo inteiro e
// pressione Enter. O resultado aparece numa tabela; uma lista vazia quer dizer "nada encontrado".
// Repita em cada tela e também com a janela em 320 px de largura.
//
// O que confere: ids repetidos; botões, links e campos sem nome acessível; referências
// aria-labelledby/-describedby/-controls para ids inexistentes; um único h1 visível e títulos sem
// pular nível; rolagem horizontal; alvos de toque menores que 24×24 px (WCAG 2.2, 2.5.8); tabindex
// positivo; e elementos focáveis dentro de aria-hidden.
// O que NÃO substitui: leitor de tela real, contraste renderizado e teste em celular físico.
// Não envia nada para lugar nenhum e não altera a página.
(() => {
  const findings = []
  const visible = (el) => {
    const box = el.getBoundingClientRect()
    const style = getComputedStyle(el)
    return style.display !== 'none' && style.visibility !== 'hidden' && (box.width > 0 || box.height > 0)
  }
  const describe = (el) => {
    const cls = typeof el.className === 'string' && el.className.trim() ? `.${el.className.trim().split(/\s+/)[0]}` : ''
    return `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}${cls} "${(el.textContent || '').trim().slice(0, 40)}"`
  }
  const accessibleName = (el) => {
    const label = el.getAttribute('aria-label')
    if (label) return label.trim()
    const labelledBy = el.getAttribute('aria-labelledby')
    if (labelledBy) return labelledBy.split(/\s+/).map((id) => document.getElementById(id)?.textContent || '').join(' ').trim()
    if (el.id) {
      const forLabel = document.querySelector(`label[for="${CSS.escape(el.id)}"]`)
      if (forLabel) return forLabel.textContent.trim()
    }
    const wrapping = el.closest('label')
    if (wrapping) return wrapping.textContent.trim()
    if (el.getAttribute('title')) return el.getAttribute('title').trim()
    if (el.tagName === 'IMG') return (el.getAttribute('alt') || '').trim()
    if (el.matches('input, textarea')) return '' // placeholder sozinho não é rótulo
    const copy = el.cloneNode(true)
    copy.querySelectorAll('[aria-hidden="true"]').forEach((node) => node.remove())
    return (copy.textContent || '').trim()
  }
  const reachable = (el) => visible(el) && el.tabIndex >= 0 && !el.closest('[aria-hidden="true"]')

  const idCounts = new Map()
  document.querySelectorAll('[id]').forEach((el) => idCounts.set(el.id, (idCounts.get(el.id) || 0) + 1))
  for (const [id, count] of idCounts) if (count > 1) findings.push(`id repetido "${id}" (${count}x)`)

  document.querySelectorAll('button, a[href], [role="button"], [role="link"], [role="tab"], [role="menuitem"]').forEach((el) => {
    if (visible(el) && !accessibleName(el)) findings.push(`controle sem nome acessível: ${describe(el)}`)
  })
  document.querySelectorAll('input:not([type="hidden"]), select, textarea').forEach((el) => {
    if (reachable(el) && !accessibleName(el)) findings.push(`campo sem rótulo: ${describe(el)}`)
  })
  document.querySelectorAll('img').forEach((el) => {
    if (!el.hasAttribute('alt')) findings.push(`imagem sem alt: ${el.src.slice(-50)}`)
  })
  document.querySelectorAll('[aria-labelledby], [aria-describedby], [aria-controls]').forEach((el) => {
    for (const attribute of ['aria-labelledby', 'aria-describedby', 'aria-controls']) {
      const value = el.getAttribute(attribute)
      if (!value) continue
      for (const id of value.split(/\s+/)) {
        if (!document.getElementById(id)) findings.push(`${attribute} aponta para id inexistente "${id}" em ${describe(el)}`)
      }
    }
  })

  const headingsOne = [...document.querySelectorAll('h1')].filter(visible)
  if (headingsOne.length !== 1) findings.push(`${headingsOne.length} h1 visíveis (esperado: 1)`)
  let previous = 0
  document.querySelectorAll('h1, h2, h3, h4, h5, h6').forEach((heading) => {
    if (!visible(heading)) return
    const level = Number(heading.tagName[1])
    if (previous && level > previous + 1) findings.push(`título pula de h${previous} para h${level}: "${heading.textContent.trim().slice(0, 40)}"`)
    previous = level
  })
  if (!document.querySelector('main')) findings.push('a tela não tem <main>')

  if (document.documentElement.scrollWidth > window.innerWidth + 1) {
    findings.push(`rolagem horizontal: conteúdo de ${document.documentElement.scrollWidth}px numa janela de ${window.innerWidth}px`)
  }
  document.querySelectorAll('button, a[href], input, select, textarea, [role="button"]').forEach((el) => {
    if (!reachable(el) || el.closest('p, li')) return // links dentro de texto corrido são exceção na WCAG
    const box = el.getBoundingClientRect()
    if (box.width < 24 || box.height < 24) findings.push(`alvo de toque ${Math.round(box.width)}×${Math.round(box.height)} px: ${describe(el)}`)
  })
  document.querySelectorAll('[tabindex]').forEach((el) => {
    if (Number(el.getAttribute('tabindex')) > 0) findings.push(`tabindex positivo: ${describe(el)}`)
  })
  document.querySelectorAll('[aria-hidden="true"]').forEach((el) => {
    const focusable = [el, ...el.querySelectorAll('button, a[href], input, select, textarea')]
      .filter((node) => node.matches('button, a[href], input, select, textarea') && node.tabIndex >= 0)
    if (focusable.length) findings.push(`elemento focável dentro de aria-hidden: ${describe(focusable[0])}`)
  })

  const screen = document.querySelector('h1')?.textContent.trim().slice(0, 50) || '(sem h1)'
  const unique = [...new Set(findings)]
  console.log(`OLIMPO a11y — ${screen} — ${window.innerWidth}px — ${unique.length} achado(s)`)
  if (unique.length) console.table(unique.map((achado) => ({ achado })))
  return { tela: screen, largura: window.innerWidth, achados: unique }
})()
