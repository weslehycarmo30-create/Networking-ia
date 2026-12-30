# O que falta para o lançamento do OLIMPO (atualizado em 23/12/2026)

Hoje o OLIMPO é uma demonstração que roda só no navegador: não há servidor, banco, contas nem bloqueio de pessoas. As permissões e a proteção contra perda de dados existem no adaptador local e têm testes (`tests/permissions.test.ts`, `tests/two-tabs-race.test.ts`), mas precisam ser refeitas no servidor quando ele existir.

## Decisões do proprietário (aprovadas em 29/12/2026)

O banco com essas regras está aplicado no projeto do piloto, ainda sem contas: [SERVIDOR.md](SERVIDOR.md). Para abrir o piloto: [ROTEIRO_PILOTO.md](ROTEIRO_PILOTO.md).

- **D-01 — quem participa:** recomendo piloto fechado, só para adultos, com entrada por código de convite.
- **D-02 — o que fica visível:** recomendo conteúdo visível só para membros logados, perfil básico e nenhuma sala privada no piloto.
- **D-05 — como a pessoa entra:** recomendo login por link enviado ao e-mail (Supabase), com papéis de participante, moderador e administrador.

Detalhes, alternativas e riscos: [DECISOES_D01_D02_D05.md](DECISOES_D01_D02_D05.md). D-03, D-04, D-06, D-07 e D-08 estão em [OLIMPO_OWNER_DECISIONS.md](../OLIMPO_OWNER_DECISIONS.md).

## Trabalho técnico que depende dessas decisões

1. Servidor e banco com regras por pessoa (RLS): ninguém lê nem altera conexões, conversas ou perfis de outra pessoa, inclusive depois de desfazer a conexão. Isso depende de D-01, D-02 e D-05.
2. Bloqueio de pessoas: ainda não existe, nem na demonstração (depende de D-04).
3. Envio com id gerado no cliente e repetição segura, para que internet caindo ou um envio repetido não dupliquem nem percam mensagens. Hoje não há rede, então isso não se aplica à demonstração.
4. Sessão expirada: tratar depois de D-05.

## Validações que só uma pessoa consegue fazer

- Leitor de tela real.
- Celular físico, incluindo a taxa de quadros do 3D e a troca de app no meio do 3D.
- Prévia do link no WhatsApp e no LinkedIn.
