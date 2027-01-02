# Servidor do piloto (Supabase)

**Estado em 30/12/2026:** as três migrações estão aplicadas no projeto `olimpo-piloto` do Supabase (São Paulo, plano gratuito). Não há contas, convites nem mensagens lá. O app publicado continua sendo só a demonstração local.

**Para abrir o piloto, siga o [roteiro](ROTEIRO_PILOTO.md).**

## O que já existe

- `supabase/migrations/`: tabelas e regras de acesso das decisões D-01, D-02 e D-05.
- `supabase/tests/pilot_rules.sql`: confere, com contas fictícias, quem pode fazer o quê. Roda no GitHub (`database.yml`) num Postgres descartável.

### Migrações

| Arquivo | O que faz | Versão registrada no servidor | md5 do arquivo (LF) |
|---|---|---|---|
| `20261229120000_pilot_foundation.sql` | A base | `20261230022431` | `a2016423db6bb72565176885c6b54ce3` |
| `20261230120000_message_changes.sql` | `messages.updated_at`, para as salas buscarem só o que mudou | `20261230030039` | `2efb31b73363857fcf59876a1b2adfc8` |
| `20261230130000_report_conflicts.sql` | Quem é denunciado não participa da própria denúncia; cancelar convite | `20261230095042` | `210775f534d795f56d33515e9acf5e2b` |
| `20270102120000_staff_log_once.sql` | Repetir uma suspensão, reativação ou mudança de função não grava outra linha no registro; dois administradores não tiram um ao outro ao mesmo tempo | **ainda não aplicada** | `36078cae1445329701fc9eb2f8d0a853` |

- **Os três arquivos aplicados estão congelados.** O quarto espera o "sim" do proprietário; o app funciona com ou sem ele. Toda mudança no banco é um arquivo novo, aplicado só com um novo "sim" do proprietário.
- **Não reaplicar.** O número registrado no servidor é o da hora da aplicação e difere do nome do arquivo, mas o conteúdo é o mesmo. Compare pelo **nome**, não pelo número.
- **Não usar `supabase db push`** neste projeto enquanto os números diferirem: a ferramenta compara números e trataria as três como pendentes. Aplique só o arquivo novo e confira a lista de migrações antes e depois. Se um dia for preciso usar a ferramenta, acerte antes o registro com `supabase migration repair`, que muda só o histórico, também com o "sim" do proprietário.

| Decisão | Como o banco garante |
|---|---|
| D-01 | Só entra quem tem um código válido, declara ter 18 anos ou mais e aceita as regras. Cada código vale uma vez, por até 30 dias, e só o hash dele é guardado. |
| D-02 | Sem conta, ou com conta mas sem convite, a pessoa não lê nada. Membros leem salas, mensagens e perfil básico. E-mail, data de entrada e convite não aparecem para outros participantes. Conexões só são lidas pelas duas pessoas. |
| D-05 | Login do Supabase por link no e-mail. Papéis: participante, moderador e administrador. |

Também já estão no banco: bloqueio entre pessoas, denúncias, remoção de mensagem e suspensão de conta pela moderação, exclusão da própria conta, limite de 20 mensagens por minuto e envio repetido sem duplicar.

## O que falta

1. **Primeiro acesso real**, pelo [roteiro](ROTEIRO_PILOTO.md): o app ainda não falou com este servidor.
2. **Envio de e-mail para convidados.** O e-mail embutido do Supabase só envia para membros da organização e no máximo 2 mensagens por hora. Convidar outras pessoas exige um serviço de e-mail próprio (SMTP). Veja o roteiro.
3. Conexões, mensagens salvas e busca de membros nas telas do piloto. As tabelas já existem.
4. Encontros, avisos e preferências no servidor.
5. **D-03, o que resta:** exportação, prazo das mensagens e prazo dos outros dados de contas ativas.
6. **D-04:** quem responde às denúncias e em quanto tempo.
7. Antes de convidar alguém: política de privacidade refeita para um app com contas, regras publicadas e contato oficial.

## O que fica depois que uma conta é excluída (D-03, parte aprovada)

Só duas coisas, por **90 dias** a partir da exclusão. Perfil, mensagens, conexões, reações e a participação somem na hora.

| Dado | Como funciona |
|---|---|
| Denúncia e sua cópia (`reports`, `report_evidence`) | Ficam sem ligação com o perfil excluído, seja o do autor ou o de quem denunciou. Se os dois saírem, vale a data da primeira exclusão. A cópia só é lida pela equipe. Quem denunciou continua vendo a própria denúncia nesse prazo, sem saber que a outra pessoa saiu. |
| Código do e-mail suspenso (`private.suspended_emails`) | Só é gravado se a conta estava **suspensa**. `redeem_invite` recusa o e-mail com a mesma resposta de um convite inválido e não gasta o convite. Maiúsculas e espaços nas pontas não mudam o código. |

- **Contas ativas:** nada muda. A denúncia entre contas ativas não tem prazo; isso é a parte pendente da D-03.
- **O código não é um hash simples.** É um HMAC com um segredo sorteado dentro do banco (`private.secrets`) quando a migração roda. O segredo não está no repositório, e nenhum papel do app, nem administrador, lê o segredo ou os códigos. Quem administra o projeto no Supabase consegue ler.
- **Registro da moderação (`moderation_log`).** As linhas sobre a pessoa e as mensagens dela, incluindo texto removido, agora somem com a conta, porque só os dois dados acima foram aprovados.
- **Excluir pelo painel do Supabase** tem o mesmo efeito que excluir pelo app.
- **No app:** `account_deleted_at` não pode ser lida, então a consulta de `reports` precisa citar as colunas (`select=*` é recusado).

### Limpeza automática

O próprio banco apaga o que venceu, de hora em hora (`pg_cron`, tarefa `olimpo-purge-expired`). Mesmo antes de ela rodar, o que passou de 90 dias já não aparece nem impede a entrada. Se o `pg_cron` não puder ser ligado, a migração para com erro.

**Projeto gratuito pausado:** o Supabase pausa projetos gratuitos com pouca atividade em 7 dias e avisa por e-mail cerca de uma semana antes. Pausado, o banco não roda a limpeza, então **dados vencidos podem continuar guardados além dos 90 dias**. O app também não os alcança. Quando o projeto é reativado, eles já aparecem como vencidos e são apagados na limpeza seguinte, em até uma hora. O Supabase permite reativar por até 1 ano. Para cumprir o prazo sem depender disso, é preciso manter o projeto ativo ou usar um plano pago, que não pausa. Fonte: <https://supabase.com/docs/guides/platform/free-project-pausing>.

### Limites conhecidos

- O código reconhece **aquele** e-mail. Outro endereço, um apelido como `nome+1`, ou trocar o e-mail da conta antes de excluí-la contorna a recusa. O convite continua sendo a proteção principal: o administrador deve saber para quem manda cada um.
- Se o autor apagar a mensagem **antes** da denúncia, a cópia sai vazia.
- Quem denuncia pode escrever dados pessoais na observação; ela fica com a denúncia.
- O segredo não deve ser trocado: os códigos gravados antes deixariam de funcionar.

## Entrada no app

O app já tem as telas de entrada por e-mail, convite, conta suspensa, saída e exclusão, nos três idiomas. Elas só entram na compilação quando estas duas variáveis existem:

| Variável | Valor |
|---|---|
| `OLIMPO_SUPABASE_URL` | Endereço do projeto |
| `OLIMPO_SUPABASE_PUBLISHABLE_KEY` | Chave **pública** (`sb_publishable_…`) |

- **Sem as variáveis**, a compilação é a demonstração, sem nenhum código do servidor. É assim que o site é publicado hoje.
- **Só uma delas, endereço sem https ou chave secreta** interrompem a compilação. Tudo que vai no app é público.
- **O link do e-mail** só funciona no navegador em que foi pedido (PKCE). Um link aberto em outro navegador não entra, e o app explica.
- **No Android**, o link não volta para o app: a entrada é pelo código digitado.

### Salas, perfis, bloqueio e denúncia

- **Telas próprias.** O piloto não usa as telas da demonstração, então nenhuma pessoa, contagem ou encontro fictício aparece junto de pessoas reais. O que ainda não foi ligado fica fora das telas, e a faixa do topo diz o que falta.
- **Mensagens novas por consulta, não em tempo real.** A sala pergunta a cada 8 segundos só o que mudou (`messages.updated_at`), e só com a página visível. Sem mudanças, a resposta é quase vazia. A cada 5 minutos relê a sala, o que também retira mensagens de contas excluídas e percebe uma suspensão. Se o servidor não responde, espera cada vez mais, até 64 segundos. Tempo real exigiria uma conexão permanente por pessoa, com limite de conexões no plano gratuito, e mais código para reconectar. Se o piloto crescer, dá para trocar só essa parte.
- **Volta da internet.** O celular avisa que voltou antes de a rede funcionar. Toda leitura que falha é tentada de novo sozinha (2, 4, 8, 16, 32 e depois 60 segundos), na hora quando a rede ou o app volta, e por botão. O que a pessoa envia nunca é reenviado sozinho.
- **Texto digitado.** Fica no campo até o servidor confirmar e é guardado no aparelho por sala. Sobrevive a queda de internet e a sessão vencida. É apagado quando a pessoa sai ou exclui a conta. Repetir um envio que falhou não duplica a mensagem.
- **Bloqueio.** Esconde mensagens, reações e citações da pessoa bloqueada na tela de quem bloqueou, e as salas só abrem depois que a lista de bloqueios chega. A pessoa bloqueada ainda pode ler o que o outro escreve, porque as salas são de todos os membros (D-02). O filtro é feito no app, não no banco.
- **Denúncia.** O app nunca pede a cópia da denúncia, e o banco a recusa a quem não é da equipe.

### Tela da equipe

Aparece como "Equipe" só para moderador e administrador. A tela esconde o que não se aplica, mas **quem decide é o banco**, que confere a função a cada pedido.

| Ação | Moderador | Administrador |
|---|---|---|
| Ler denúncias abertas com a cópia, membros e registro | Sim | Sim |
| Encerrar denúncia como resolvida ou improcedente | Sim | Sim |
| Remover mensagem de qualquer pessoa, na denúncia ou na sala | Sim | Sim |
| Suspender e reativar | Só participantes | Qualquer pessoa, menos a si |
| Mudar função | Não | Qualquer pessoa, menos a si |
| Criar convite de participante (3, 7 ou 30 dias), ver e cancelar os não usados | Não | Sim |

- **Confirmação.** Tudo isso, menos ler e criar convite, pede confirmação e fica no registro. Uma denúncia encerrada não pode ser reaberta.
- **Convite.** O código aparece uma vez. O banco guarda só o hash. Qualquer administrador vê e cancela convites não usados, inclusive o primeiro, criado no SQL Editor. Um convite já usado não pode ser cancelado.
- **Conta excluída.** A denúncia continua com a cópia, sem o nome, e só pode ser encerrada. Some 90 dias depois da exclusão.
- **Duas pessoas ao mesmo tempo.** Se outra pessoa já agiu, o banco recusa, e a tela explica e atualiza a lista.
- **Denúncia sobre alguém da equipe.** Quem é alvo, seja moderador ou administrador, não lê a denúncia nem a cópia, não a encerra e não vê o encerramento no registro, nem pela API. Ao tentar, recebe a mesma resposta de uma denúncia que não existe. Editar ou remover a mensagem denunciada não muda a cópia. A remoção de uma mensagem dessa pessoa por outra da equipe continua no registro, porque já é visível na sala.
- **Quem denunciou não encerra a própria denúncia**, a menos que não haja outra pessoa ativa na equipe que possa fazer isso (sem contar o alvo). Assim, um piloto com uma só pessoa na equipe não trava.
- **Uma só pessoa na equipe:** uma denúncia sobre ela não aparece para ninguém no app. O proprietário só a vê no painel do Supabase. Por isso, tenha ao menos duas pessoas na equipe antes de convidar participantes.
- **Velocidade.** Com 20 mil denúncias num banco de teste, abrir a lista levou cerca de 10 ms. A lista de denúncias sobre a própria pessoa é calculada uma vez por consulta, não por linha.

### O que configurar no painel antes de usar

1. **Authentication › URL Configuration:** endereço do site em *Site URL* e em *Redirect URLs*.
2. **SMTP próprio**, para o e-mail chegar a quem não é da organização: <https://supabase.com/docs/guides/auth/auth-smtp>.
3. **Modelos de e-mail** *Magic link or OTP* e *Confirm sign up* com `{{ .Token }}`, além do link. Sem isso, não há código e o Android não entra. Projetos gratuitos criados desde 03/06/2026 só podem mudar os modelos com SMTP próprio: <https://supabase.com/docs/guides/auth/auth-email-templates>.

### O que só o servidor real pode provar

Já conferido no `olimpo-piloto`, com contas fictícias em ensaios desfeitos no fim:

- **29/12/2026:** tabelas com RLS, nada acessível sem conta, recusa de convite errado ou usado, recusa de autor falso e de autopromoção, suspensão, cópia da denúncia depois da exclusão, prazo de 90 dias e tarefa do `pg_cron` ativa.
- **30/12/2026:** reação atualiza a mensagem; quem é alvo não lê a denúncia, não a encerra e não a vê no registro; outra pessoa da equipe a encerra; participante não cria convite; convite cancelado some.
- **Verificação de segurança do Supabase, 30/12/2026:** só dois avisos informativos, sobre `private.secrets` e `private.suspended_emails` terem RLS sem política. É proposital: ninguém deve ler essas tabelas pelo app.

Os ensaios rodaram dentro do banco, não pela API nem pelo app.

Os testes usam um servidor simulado (`tests/pilot-account.test.ts`, `tests/pilot-community.test.ts` e `tests/pilot-staff.test.ts`). Falta conferir no projeto:

- a chegada do e-mail, o retorno do link e o código, inclusive o código de um pedido feito com PKCE;
- os códigos e textos de erro exatos do Supabase, e os limites de envio;
- a renovação da sessão com duas abas e a saída;
- a entrada, a recusa do e-mail suspenso e a exclusão pela API, com as permissões do projeto;
- as consultas com junção (autor, reações, bloqueados e denúncias com a cópia) e os textos de erro da API do projeto;
- a entrada pelo app Android.

## Primeiro administrador

O passo a passo está no [roteiro](ROTEIRO_PILOTO.md). O proprietário roda uma vez no SQL Editor do Supabase:

```sql
select private.new_invite('admin', 7, null);
```

O resultado é um código que só aparece ali. Quem entra com ele vira administrador, então não deve ser compartilhado. Os outros convites são criados pelo app, sempre para participantes.
