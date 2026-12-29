# OLIMPO na Play Store: o que existe e o que falta

Atualizado em 26/12/2026. As regras da Play abaixo foram conferidas nas páginas oficiais nessa data (links em cada item).

## Escolha: Capacitor, não TWA

O Capacitor empacota o site dentro do app, então ele abre sem internet e guarda os dados locais como hoje, sem depender do Chrome do aparelho. O TWA exigiria publicar um arquivo de verificação na raiz do domínio (`weslehycarmo30-create.github.io/.well-known/`), que este repositório não controla, e só serviria de janela para o site.

## O que já está pronto

- **Pasta `android/`:** gerada pelo Capacitor 9.2.1.
  - `targetSdk` 37, acima do mínimo de 36 exigido pela Play.
  - `minSdk` 26, o menor que o Capacitor 9 aceita; não dá para descer a 24.
- **Permissão:** só `INTERNET`, uma permissão normal, que não aparece para a pessoa. Hoje o app não usa a rede, mas o servidor futuro vai precisar.
- **Ícone e abertura:** a marca atual (anel bronze e "O" sobre `#101820`), desenhada em vetor, com versão monocromática para ícones temáticos. Nenhuma imagem do Capacitor ficou.
- **ID provisório:** `io.github.weslehycarmo30.olimpo`, num só lugar, o `capacitor.config.json`, de onde o Gradle o lê.
  - O pacote Java (`namespace`) é só o nome do código e não precisa mudar junto.
  - **Atenção:** a Play não deixa trocar o ID depois do primeiro envio, então escolha o definitivo antes.
- **Build:** `npm run android:sync` gera o site com caminho base `/` e o copia para o projeto Android.
- **Workflow `.github/workflows/android.yml`:** roda manualmente e em PRs que mexem no Android. Ele gera o AAB **sem assinatura** e sem segredos, confere que o pacote não está assinado e o guarda como artefato por 14 dias. Esse AAB não pode ser enviado à Play.
- **Testes estáticos:** `tests/android-project.test.ts` confere o ID, o nível de API, as permissões e os ícones sem compilar Android.

## Idiomas e ficha da loja

- **App:** português, inglês e espanhol, com o idioma do aparelho na primeira visita e um seletor no cabeçalho (detalhes em `docs/IDIOMAS.md`).
- **Textos da ficha:** `android/fastlane/metadata/android/{pt-BR,en-US,es-419}/`, com título, descrição curta, descrição completa e novidades da versão 1. Estão no formato do fastlane, mas hoje são copiados à mão para o Play Console.
- **Imagens:** o workflow **Imagens da Play Store** (`.github/workflows/store-assets.yml`) gera, no GitHub, nos três idiomas e com dados fictícios: o ícone 512 × 512, o gráfico de recursos 1024 × 500 e 5 capturas de celular 1080 × 1920. Elas ficam como artefato `olimpo-play-store-images`, sem commit e sem envio à loja.
- **Espanhol:** a ficha usa `es-419` (América Latina). Para a Espanha, copie a pasta como `es-ES`.
- **Textos legais em inglês e espanhol:** `docs/legal/en/` e `docs/legal/es/` são traduções de rascunho **sem revisão** e precisam de revisão humana.

## O que falta antes de publicar

### Só o proprietário pode fazer

1. **Contato oficial:** preencher `docs/legal/CONTATO.md` (responsável, e-mail e contato de segurança infantil) e revisar os rascunhos de política de privacidade e de segurança infantil, de preferência com apoio jurídico.
2. **Conta de desenvolvedor Google Play:** criar e verificar a identidade.
3. **Teste fechado:** contas pessoais criadas depois de 13/11/2023 precisam de um teste fechado com **pelo menos 12 testadores, inscritos sem parar por 14 dias**, antes de pedir acesso à produção. Quem sai e volta reinicia a contagem. ([fonte](https://support.google.com/googleplay/android-developer/answer/14151465))
4. **Assinatura:** ativar o Play App Signing e criar a chave de envio (upload key). A chave fica com o proprietário, nunca no repositório. Depois, um segredo do GitHub pode assinar o AAB no workflow.
5. **ID definitivo do app:** decidir antes do primeiro envio.
6. **Decisões D-01, D-02 e D-05:** veja a seção no fim deste documento.

### Exigências da Play para apps com conversa entre pessoas

**Conteúdo gerado por usuários (UGC)**, que inclui salas de conversa ([fonte](https://support.google.com/googleplay/android-developer/answer/9876937)):

- A pessoa precisa **aceitar termos de uso** antes de publicar qualquer conteúdo. Os termos definem o que é proibido.
- **Moderação contínua**, com **denúncia de conteúdo e de pessoas** e **bloqueio de pessoas** dentro do app, e ação sobre o que for denunciado. Apps com interação 1:1, como mensagens diretas ou menções, precisam de bloqueio.
- São exemplos de violação: proteção insuficiente contra assédio, principalmente de menores, e deixar denúncias sem resposta.

**Padrões de segurança infantil** ([fonte](https://support.google.com/googleplay/android-developer/answer/14747720)):

- **A quem se aplica:** apps nas categorias Social ou Encontros, e apps de conversa anônima ou aleatória, **mesmo que sejam só para adultos**.
- **O que exige:**
  - uma página pública contra abuso e exploração sexual infantil (CSAE), que cite o app;
  - um canal de feedback dentro do app;
  - ação sobre CSAM conforme a lei;
  - um contato responsável informado no Play Console.

**Exclusão de conta** ([fonte](https://support.google.com/googleplay/android-developer/answer/13327111)):

- Assim que houver contas, é obrigatório oferecer um caminho no app para excluir a conta e os dados, mais um link na web para pedir a exclusão.

**Declarações no Play Console** ([fonte](https://support.google.com/googleplay/android-developer/answer/9859455)):

- política de privacidade pública, também acessível dentro do app;
- formulário de Segurança dos dados, que precisa continuar correto a cada versão;
- questionário de classificação de conteúdo;
- público-alvo;
- declaração de anúncios.

**Nível de API** ([fonte](https://developer.android.com/google/play/requirements/target-sdk)):

- Desde 31/08/2026, apps novos e atualizações precisam mirar a API 36 ou mais. O projeto mira a 37, então já atende.

### Situação de hoje frente a essas regras

| Exigência | Hoje |
|---|---|
| Termos aceitos antes de publicar | **Existe:** regras de uso aceitas antes da primeira conversa (rascunho do texto em `src/data/community-rules.ts`) |
| Denúncia de conteúdo e de pessoas | Existe (Sinalizar e Feedback e denúncia), mas fica só no aparelho e ninguém recebe; o app diz isso |
| Bloqueio de pessoas | **Existe:** bloquear pelo perfil ou pela mensagem; quem está bloqueado some das conversas, das listas e da busca; desfazer em Meu perfil › Pessoas bloqueadas. Fica só no aparelho |
| Moderação com resposta | Não existe (depende da D-04) |
| Página CSAE e contato responsável | Rascunho em `docs/legal/SEGURANCA-INFANTIL.md`; contato a definir em `docs/legal/CONTATO.md` |
| Exclusão de conta | Não se aplica enquanto não houver contas |
| Política de privacidade | Rascunho em `docs/legal/POLITICA-DE-PRIVACIDADE.md`, ainda não publicado |
| Canal de feedback no app | **Existe:** Meu perfil › Feedback e denúncia, guardado só no aparelho |
| Pessoas reais conversando | Não: as pessoas e conversas são fictícias |

**O que ainda falta para essas funções valerem de verdade:** servidor que receba denúncias e feedback, moderadores que respondam (D-04), bloqueio guardado na conta e não só no aparelho (D-05), contato oficial preenchido e as duas páginas publicadas num endereço público.

**Conclusão:** o app pode entrar num **teste fechado como demonstração**, deixando claro na ficha que o conteúdo é fictício. Uma versão com pessoas reais conversando só deve ir para produção com servidor, contas, termos, denúncia que chegue a moderadores, bloqueio e página CSAE.

## O que cada decisão muda no app Android

- **D-01 (quem participa):** a recomendação é um piloto fechado, só para adultos e por convite. Isso define o público-alvo e a classificação na Play (18+). Também pede uma verificação de idade neutra no cadastro e um teste fechado com convidados, o que combina com os 12 testadores exigidos.
- **D-02 (o que fica visível):** a recomendação é mostrar o conteúdo só para membros logados, sem salas privadas. Isso define o que entra no formulário de Segurança dos dados e evita mensagens privadas 1:1 no piloto; elas trariam regras de bloqueio mais rígidas. A Play ainda exige bloqueio e denúncia por ser conteúdo de usuários.
- **D-05 (como a pessoa entra):** a recomendação é link por e-mail via Supabase, com papéis de participante, moderador e administrador. Isso cria contas, e com elas a obrigação de excluir a conta pelo app e pela web e de informar o login aos revisores da Play. Também acrescenta e-mail e identificadores ao formulário de Segurança dos dados. O link mágico precisa abrir o app, e para isso o domínio precisa de verificação (App Links).
