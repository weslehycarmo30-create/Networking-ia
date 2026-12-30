# Servidor do piloto (Supabase)

**Estado:** o banco está escrito e testado, mas **não foi aplicado em lugar nenhum**. O projeto `olimpo-piloto` já existe no Supabase (São Paulo, plano gratuito) e está vazio. O app continua sendo só a demonstração local.

## O que já existe

- `supabase/migrations/`: tabelas e regras de acesso das decisões D-01, D-02 e D-05.
- `supabase/tests/pilot_rules.sql`: confere, com contas fictícias, quem pode fazer o quê. Roda no GitHub (`database.yml`) num Postgres descartável.

| Decisão | Como o banco garante |
|---|---|
| D-01 | Só entra quem tem um código válido, declara ter 18 anos ou mais e aceita as regras. Cada código vale uma vez, por até 30 dias, e só o hash dele é guardado. |
| D-02 | Sem conta, ou com conta mas sem convite, a pessoa não lê nada. Membros leem salas, mensagens e perfil básico. E-mail, data de entrada e convite não aparecem para outros participantes. Conexões só são lidas pelas duas pessoas. |
| D-05 | Login do Supabase por link no e-mail. Papéis: participante, moderador e administrador. |

Também já estão no banco: bloqueio entre pessoas, denúncias, remoção de mensagem e suspensão de conta pela moderação, exclusão da própria conta, limite de 20 mensagens por minuto e envio repetido sem duplicar.

## O que falta

1. **Aplicar a migração** no projeto `olimpo-piloto` (precisa do "sim" do proprietário) e rodar a verificação de segurança do Supabase.
2. Adaptador do app para o Supabase e telas de entrada, convite e saída. Os contratos de `src/services/contracts.ts` são síncronos e precisam passar a aceitar espera pela rede.
3. Telas de moderação e de códigos de convite.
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

## Primeiro administrador

Depois de aplicar a migração, o proprietário roda uma vez no SQL Editor do Supabase:

```sql
select private.new_invite('admin', 7, null);
```

O resultado é um código que só aparece ali. Quem entra com ele vira administrador, então não deve ser compartilhado. Os outros convites são criados pelo app, sempre para participantes.
