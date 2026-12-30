# Decisões D-01, D-02 e D-05: recomendações para aprovar

**Data:** 14/12/2026 · **Estado:** as três APROVADAS pelo proprietário em 29/12/2026, na opção recomendada (A). Andamento em [SERVIDOR.md](SERVIDOR.md).

Estas três decisões travam o primeiro piloto com pessoas reais. As outras decisões
(retenção, moderação, notificações, métricas e 3D) continuam em
[OLIMPO_OWNER_DECISIONS.md](../OLIMPO_OWNER_DECISIONS.md) e podem vir depois.

## Como responder

Basta uma linha, por exemplo:

> D-01 aprovo · D-02 aprovo · D-05 aprovo

Se quiser outra opção, escreva a letra: `D-02 opção B`. Também dá para aprovar só uma e deixar
as outras para depois.

## Resumo

| Decisão | Recomendação | Em uma frase |
|---|---|---|
| D-01 Público | **A: piloto fechado, só adultos, por convite** | Entra quem recebeu convite e confirmou ter 18 anos ou mais. |
| D-02 Visibilidade | **A: tudo visível só para quem está dentro** | Quem não tem conta não vê nada; quem tem vê salas e perfis básicos. |
| D-05 Entrada na conta | **A: login por link no e-mail, com Supabase** | A pessoa digita o e-mail, recebe um link e entra, sem senha. |

---

## D-01 — Quem pode participar

**A pergunta:** quem entra no primeiro piloto e quais são as regras de convivência?

### Recomendado: A — piloto fechado, só adultos, por convite

- Só entra quem recebeu um **código de convite** enviado por você.
- Na entrada, a pessoa marca **"tenho 18 anos ou mais"** e **"li e aceito as regras"**.
- As regras cabem numa tela, com cinco itens: respeito; sem spam ou venda insistente; sem
  conteúdo sexual, violento ou ilegal; sem dados pessoais de outras pessoas; denúncias são
  analisadas por você.
- Público: quem cria SaaS, desenvolve software ou constrói com IA, como já está na especificação.

**Por que essa:** com poucas pessoas e todas convidadas, você consegue acompanhar tudo sozinho.
Isso diminui abuso e trabalho de moderação, e as obrigações legais ficam mais simples.

### Alternativas

- **B — aceitar menores de idade.** Exige consentimento dos responsáveis e proteções extras
  (LGPD e ECA). Dá muito mais trabalho e traz mais risco. **Não recomendado agora.**
- **C — aberto para qualquer pessoa.** Cresce mais rápido, mas traz spam e abuso desde o primeiro
  dia, e você teria de moderar em tempo real. Só faz sentido depois que a moderação (D-04)
  estiver resolvida.

### Riscos da opção A

- O crescimento é lento, porque depende de você convidar.
- "Tenho 18 anos" é só uma declaração, não uma verificação. Para um piloto pequeno de adultos isso
  é o normal, mas não impede que alguém minta.

### O que muda no código

- Uma tabela de **códigos de convite**: código, quem criou, se já foi usado e quando vence.
- Na tela de entrada (hoje "Entrar sem conta"): um campo de código de convite e as duas caixas
  de confirmação. Sem convite válido, não entra.
- Uma tela com as regras, com link na entrada e no rodapé.
- A demonstração atual continua existindo como está, para quem só quer ver como funciona.

---

## D-02 — O que fica visível, e para quem

**A pergunta:** quem vê as salas, as mensagens e os perfis? Vai ter sala privada no começo?

### Recomendado: A — tudo visível só para quem está dentro, sem salas privadas

- **Quem não tem conta:** vê só a página inicial e a demonstração com dados fictícios. Não vê
  nenhuma pessoa nem mensagem real.
- **Quem tem conta:** vê as seis salas, as mensagens delas e o **perfil básico** dos outros
  membros: nome de exibição, @apelido, avatar, bio curta, interesses e territórios favoritos.
- **Nunca aparece para os outros:** e-mail, data de entrada, código de convite e dados de
  denúncia.
- **Sem salas privadas e sem mensagens privadas** no piloto. Os convites de conexão continuam,
  mas só as duas pessoas envolvidas os veem.

**Por que essa:** é o mais simples de construir com segurança. Uma regra só ("precisa estar
logado") vale para quase tudo, e o perfil mostra só o necessário para as pessoas se encontrarem.

### Alternativas

- **B — perfis com controle campo a campo e salas privadas desde o início.** Dá mais escolha às
  pessoas, mas cada campo e cada sala precisam de regra própria. Isso leva semanas a mais e aumenta
  a chance de erro de privacidade.
- **C — salas e perfis públicos na internet.** Atrai visitantes, mas expõe o que as pessoas
  escrevem a qualquer um, inclusive a buscadores. Exigiria moderação e regras de privacidade
  prontas. **Não recomendado para o piloto.**

### Riscos da opção A

- Quem ainda não entrou não vê nada real do produto, então a divulgação depende da demonstração.
- Tudo o que alguém escreve numa sala é visto por todos os membros. Isso precisa estar dito nas
  regras.

### O que muda no código

- O perfil ganha dono: cada perfil fica ligado a uma conta, e só o dono pode editar.
- O perfil público mostra só os campos listados acima. O e-mail fica numa tabela separada, que
  ninguém além do próprio dono consegue ler.
- Regras de acesso no servidor: ler sala, mensagem e perfil exige estar logado; escrever mensagem
  exige ser o autor; um convite só pode ser lido pelas duas pessoas envolvidas.
- Pontos e conquistas (gamificação) continuam só no próprio perfil, como hoje.

---

## D-05 — Como a pessoa entra na conta

**A pergunta:** como a pessoa cria a conta, entra e recupera o acesso? Quem pode fazer o quê?

### Recomendado: A — link de acesso por e-mail, usando Supabase

- A pessoa digita o e-mail e recebe um **link de acesso**. Ao clicar, entra. Não existe senha
  para criar, esquecer ou vazar.
- **Recuperar acesso** é a mesma coisa: pedir um novo link.
- **Sair** encerra a sessão naquele aparelho. Você, como administrador, consegue bloquear uma
  conta.
- **Papéis:**
  - **participante:** lê, escreve, convida e denuncia;
  - **moderador:** também oculta mensagens e bloqueia contas;
  - **administrador:** também cria códigos de convite e nomeia moderadores.
  No começo, você é o único administrador e o único moderador.
- **Serviço:** Supabase, que reúne login, banco de dados e regras de acesso no mesmo lugar e tem
  plano gratuito.

**Por que essa:** é a forma mais rápida de ter contas de verdade sem montar servidor próprio. O
login sem senha também reduz o suporte ("esqueci a senha").

### Alternativas

- **B — "Entrar com Google".** É um clique para quem tem conta Google, mas exige configurar
  credenciais no Google e deixa de fora quem não quer usar o Google. Pode ser **somado** à opção
  A depois, sem refazer nada.
- **C — e-mail e senha.** É o modelo mais conhecido, mas traz senha esquecida, senha fraca e mais
  suporte. Não vale a pena no piloto.
- **D — outro serviço (Firebase, Clerk, Auth0) ou servidor próprio.** Funciona, mas você teria
  login num lugar e banco de dados em outro, ou muito mais código para manter.
- **E — não ter contas ainda** e manter só a demonstração. Não custa nada, mas não permite piloto
  com pessoas reais.

### Riscos da opção A

- **Envio de e-mail:** o plano gratuito do Supabase manda poucos e-mails de login por hora. Para o
  piloto pequeno isso basta. Se crescer, é preciso ligar um serviço de e-mail próprio (Resend, por
  exemplo), o que pode ter custo.
- **Projeto gratuito pausa** depois de um tempo sem uso. Para um piloto ativo não é problema, mas
  vale lembrar.
- **Dependência de um fornecedor.** Os dados ficam num Postgres comum, então dá para exportar e
  mudar depois.
- **Regras de acesso mal escritas vazam dados.** Cada tabela precisa de regra e de teste com duas
  contas diferentes antes de convidar alguém. Isso já está previsto no plano de segurança.

### O que muda no código

- Um **novo adaptador** que fala com o Supabase e cumpre os mesmos contratos de
  `src/services/contracts.ts` que a demonstração já usa. As telas mudam pouco; hoje o app chama
  `createDemoServices()` em `src/ui/App.tsx`, e passaria a escolher entre a demonstração e o
  adaptador real.
- Telas novas: "Digite seu e-mail", "Confira seu e-mail" e "Sair".
- No banco: tabelas de perfis, mensagens, conexões, denúncias e convites, cada uma com sua regra
  de acesso (RLS).
- Testes automáticos com duas contas, provando que uma não lê nem altera o que é da outra.
- Só a chave pública do Supabase vai para o navegador. A chave secreta nunca entra no app nem no
  repositório.

---

## Depois da aprovação

1. Registrar a decisão em `OLIMPO_OWNER_DECISIONS.md`, com data, opção e quem aprovou.
2. Criar o projeto no Supabase. Isso precisa da sua conta e do seu "sim", porque cria um serviço
   em seu nome.
3. Construir na ordem: login → perfis → mensagens → convites de conexão → códigos de convite →
   teste com duas contas.
4. Antes de convidar a primeira pessoa, ainda faltam: as regras publicadas (D-01), o mínimo de
   retenção e exclusão de dados (D-03) e quem responde às denúncias (D-04).
