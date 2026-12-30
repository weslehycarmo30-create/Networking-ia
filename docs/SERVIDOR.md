# Servidor do piloto (Supabase)

**Estado:** o banco está escrito e testado, mas **não foi aplicado em lugar nenhum**. O app continua sendo só a demonstração local.

## O que já existe

- `supabase/migrations/`: tabelas e regras de acesso das decisões D-01, D-02 e D-05.
- `supabase/tests/pilot_rules.sql`: confere, com seis contas fictícias, quem pode fazer o quê. Roda no GitHub (`database.yml`) num Postgres descartável.

| Decisão | Como o banco garante |
|---|---|
| D-01 | Só entra quem tem um código válido, declara ter 18 anos ou mais e aceita as regras. Cada código vale uma vez, por até 30 dias, e só o hash dele é guardado. |
| D-02 | Sem conta, ou com conta mas sem convite, a pessoa não lê nada. Membros leem salas, mensagens e perfil básico. E-mail, data de entrada e convite não aparecem para outros participantes. Conexões só são lidas pelas duas pessoas. |
| D-05 | Login do Supabase por link no e-mail. Papéis: participante, moderador e administrador. |

Também já estão no banco: bloqueio entre pessoas, denúncias, remoção de mensagem e suspensão de conta pela moderação, exclusão da própria conta, limite de 20 mensagens por minuto e envio repetido sem duplicar.

## O que falta

1. **Criar o projeto no Supabase** (precisa do "sim" do proprietário) e aplicar a migração.
2. Adaptador do app para o Supabase e telas de entrada, convite e saída. Os contratos de `src/services/contracts.ts` são síncronos e precisam passar a aceitar espera pela rede.
3. Telas de moderação e de códigos de convite.
4. Encontros, avisos e preferências no servidor.
5. **D-03:** por quanto tempo guardar cada dado. Veja "Pontos que dependem da D-03".
6. **D-04:** quem responde às denúncias e em quanto tempo.
7. Antes de convidar alguém: política de privacidade refeita para um app com contas, regras publicadas e contato oficial.

## Pontos que dependem da D-03

O banco não apaga nada sozinho por prazo. Estes pontos esperam a decisão do proprietário:

- **Cópia do que foi denunciado (`report_evidence`).** A denúncia guarda o autor e o texto da mensagem, ou o nome e a bio do perfil, como estavam na hora. Só a equipe lê; quem denunciou não. Editar ou remover o original não muda a cópia. **O prazo de guarda depende da D-03.** Até lá, a cópia fica enquanto existirem a denúncia e as contas de quem escreveu e de quem denunciou; se uma das duas contas for excluída, a cópia some junto. Se o autor apagar a mensagem **antes** da denúncia, a cópia sai vazia.
- **Texto removido pela moderação (`moderation_log`).** Continua guardado para a equipe mesmo depois que o autor exclui a conta.
- **Risco conhecido: suspensão contornável.** Uma pessoa suspensa pode excluir a conta e entrar de novo com outro convite, sem a equipe ser avisada. O direito de excluir a conta foi mantido. Impedir ou avisar exigiria guardar algum dado depois da exclusão, como um hash do e-mail, e isso é D-03. Até a decisão, a proteção é o convite: só o administrador cria códigos e deve saber para quem manda cada um.

## Primeiro administrador

Depois de aplicar a migração, o proprietário roda uma vez no SQL Editor do Supabase:

```sql
select private.new_invite('admin', 7, null);
```

O resultado é um código que só aparece ali. Quem entra com ele vira administrador, então não deve ser compartilhado. Os outros convites são criados pelo app, sempre para participantes.
