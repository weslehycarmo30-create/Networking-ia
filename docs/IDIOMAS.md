# Idiomas do OLIMPO

O app tem português (Brasil), inglês e espanhol.

- **Catálogos:** `src/i18n/pt-BR.ts`, `en.ts` e `es.ts`. A chave é o próprio texto em português, e os três catálogos têm as mesmas chaves.
- **No código:** `t('Texto em português')`, ou `t('Olá, {nome}', { nome })` com variáveis entre chaves.
- **Qual idioma vale:**
  1. `?lang=pt-BR|en|es` no endereço, usado por capturas de tela e testes de navegador;
  2. a escolha salva no seletor do cabeçalho (chave `olimpo:locale`, separada dos dados da demonstração);
  3. o idioma do aparelho;
  4. português, se nenhum dos anteriores existir.
- **Trocar de idioma recarrega a página.** Dados gravados (mensagens, rascunhos, denúncias) não mudam de idioma. As mensagens iniciais das salas ficam gravadas em português e são traduzidas só na hora de exibir.
- **Testes:** `tests/i18n.test.ts` falha quando falta uma chave num catálogo, quando uma tradução perde ou ganha uma `{variável}` e quando o código usa `t()` com um texto que não está nos catálogos. Fora do navegador (testes e build) o idioma é sempre português, mesmo que a máquina esteja em inglês.
- **Textos legais** (política de privacidade, segurança infantil, regras de uso): as traduções são rascunhos e precisam de revisão humana antes de publicar.
- **Dados de demonstração** (salas, perfis, encontros, sugestões de conversa) e **erros dos serviços** também são traduzidos. A busca nas salas procura no texto exibido, então as mensagens iniciais são encontradas no idioma da tela.
- **Não há IA no app.** As "sugestões para começar" são frases fixas de cada sala, traduzidas nos três catálogos; nada é gerado nem simulado por modelo de linguagem.
