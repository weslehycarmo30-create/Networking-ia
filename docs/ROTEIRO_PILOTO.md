# Como abrir o piloto

Roteiro para o proprietário. São três etapas: você entra sozinho, liga o envio de e-mail e só então chama a segunda pessoa da equipe. Os detalhes técnicos estão em [SERVIDOR.md](SERVIDOR.md).

**Hoje:** o banco está pronto e vazio. O site publicado continua sendo a demonstração. Nada deste roteiro muda o site.

**Nunca mande a ninguém, nem cole numa conversa:** o convite de administrador, o link ou o código que chega por e-mail, a senha do SMTP e qualquer chave `secret` ou `service_role`.

## Etapa 1: entrar sozinho, no seu computador

Funciona sem SMTP, desde que você use **o mesmo e-mail da sua conta no Supabase**. O e-mail embutido só atende membros da organização e envia poucas mensagens por hora (2, quando conferimos). Peça o e-mail uma vez e espere chegar.

### 1. Liberar o endereço do seu computador

1. Abra <https://supabase.com/dashboard/project/_/auth/url-configuration> e escolha o projeto **olimpo-piloto**. Confira sempre o nome do projeto no topo.
2. Em **Site URL**, coloque `http://localhost:5173/`. É provisório: muda quando o piloto for publicado.
3. Em **Redirect URLs**, adicione `http://localhost:5173/`. Salve.

### 2. Gerar o seu convite de administrador

1. Abra <https://supabase.com/dashboard/project/_/sql/new>, no projeto **olimpo-piloto**.
2. Cole e rode **uma vez**:

   ```sql
   select private.new_invite('admin', 7, null);
   ```

3. Guarde o código `XXXX-XXXX-XXXX-XXXX`. Ele aparece só ali, vale 7 dias e serve para uma pessoa. Quem entra com ele vira administrador.

Se perder o código, rode de novo. Depois de entrar, cancele o que sobrou em **Equipe › Convite**.

### 3. Abrir o app ligado ao servidor

1. Em <https://supabase.com/dashboard/project/_/settings/api-keys>, copie a chave **publishable** (começa com `sb_publishable_`). É a única que pode ir no app. O endereço do projeto, `https://….supabase.co`, aparece no botão **Connect**.
2. No PowerShell, na pasta do projeto, com a versão mais recente da branch `codex/olimpo-002-foundation`, rode um de cada vez, trocando os dois valores:

   ```powershell
   $env:OLIMPO_SUPABASE_URL = 'https://SEU-PROJETO.supabase.co'
   ```

   ```powershell
   $env:OLIMPO_SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_...'
   ```

   ```powershell
   npm run dev -- --port 5173 --strictPort
   ```

3. Abra <http://localhost:5173/>. Deve aparecer **"Entrar no piloto"**. Se aparecer a demonstração, os dois valores não foram definidos nessa mesma janela. Se o PowerShell disser que `vite` não é reconhecido, rode `npm ci` e tente de novo.

Os valores somem quando você fecha a janela. Nada é gravado no projeto.

### 4. Entrar

1. Digite seu e-mail e peça a entrada.
2. Abra o link **no mesmo navegador** em que pediu. No celular ou em outro navegador, ele não funciona.
3. Digite o convite, escolha nome e avatar, confirme a idade e aceite as regras.
4. No topo deve aparecer **Equipe**. Se não aparecer, o convite usado não era de administrador.

### 5. Conferir no primeiro acesso

Até aqui, o app só foi testado com um servidor simulado, e as regras, dentro do banco. Esta é a primeira vez que os dois se falam.

| Faça | Deve acontecer |
|---|---|
| Abra as seis salas | Cada uma abre vazia, sem erro |
| Numa sala, escreva, edite, reaja, responda e remova | Tudo aparece em poucos segundos |
| Recarregue a página | Você continua dentro e as mensagens continuam lá |
| Edite o perfil e recarregue | A mudança ficou |
| Abra em **Equipe** as quatro áreas: Denúncias, Membros, Registro e Convite | Abrem sem erro, e você está em Membros como administrador |
| Crie um convite, toque em **Já guardei o código** e cancele-o | Ele sai da lista |
| Abra o app em outra aba e saia da conta nela | A primeira aba também sai |
| Desligue a internet, tente enviar, ligue e envie de novo | O texto não some e a mensagem não duplica |

Deixe a internet, o convite e a saída por último: entrar de novo gasta outro e-mail do limite.

**Se algo falhar**, pare ali e anote o que você fez e a frase que apareceu na tela. Isso basta para procurar a causa.

## Etapa 2: ligar o envio de e-mail (SMTP)

Sem isso, **ninguém além de você consegue entrar**. Não resolva colocando a outra pessoa na organização do Supabase: ela passaria a ter acesso ao painel do projeto, onde os dados ficam.

Decidido em 30/12/2026: por enquanto, **só opções grátis, sem domínio próprio**. O caminho é uma conta Gmail usada apenas para o piloto.

1. **Crie uma conta Gmail nova**, só para isso. Não use a sua: os convidados veem o endereço do remetente, e a senha do passo 3 dá acesso à caixa de e-mail inteira.
2. **Ligue a verificação em duas etapas** nessa conta. O passo 3 depende dela.
3. **Crie uma senha de app** em <https://myaccount.google.com/apppasswords>. Ela tem 16 caracteres e deixa de valer se você trocar a senha da conta.
4. **Preencha os dados** em <https://supabase.com/dashboard/project/_/auth/smtp>. Digite a senha só ali.

   | Campo | Valor |
   |---|---|
   | Servidor | `smtp.gmail.com` |
   | Porta | `465` (se falhar, `587`) |
   | Usuário e e-mail do remetente | o endereço completo da conta nova |
   | Senha | a senha de app, sem espaços |
   | Nome do remetente | OLIMPO |

5. **Mude os modelos de e-mail** em <https://supabase.com/dashboard/project/_/auth/templates>. No plano gratuito, isso só é liberado depois do SMTP. Em **Confirm sign up** e em **Magic link or OTP**, mantenha o link e acrescente:

   ```html
   <p>Ou digite este código no app: {{ .Token }}</p>
   ```

   O código é a única entrada no Android. Também ajuda quando o programa de e-mail abre o link sozinho e o gasta.
6. **Teste** com um segundo e-mail seu, que não seja da organização. Entre pelo código, numa janela anônima. Pode parar na tela do convite: isso já prova o envio. Se não chegar, olhe também o spam.

**Limites deste caminho:** o Supabase passa a 30 e-mails por hora, e o Gmail aceita até 500 por dia, o que sobra para um piloto pequeno. O Google não recomenda senhas de app em geral e pode bloquear a conta se estranhar o uso. A documentação do Supabase descreve o Gmail pago; no gratuito, quem confirma é o teste do passo 6. Para abrir a mais gente, troque por um domínio próprio com um serviço de envio, e desligue nele o rastreamento de links, que estraga o link de entrada.

## Etapa 3: chamar a segunda pessoa da equipe

Faça isso **antes de qualquer participante**. Uma denúncia sobre a única pessoa da equipe não aparece para ninguém no app.

### Antes, dois preparos

1. **O endereço do piloto.** Decidido em 30/12/2026: o piloto terá **endereço separado**, e a demonstração continua onde está. Por enquanto será um endereço grátis `….pages.dev`, da Cloudflare.
   - Use um endereço com outro domínio, não outra página de `weslehycarmo30-create.github.io`. Páginas do mesmo domínio dividem o armazenamento do navegador, onde fica a sessão de quem entrou.
   - Com os dois valores da Etapa 1 definidos na mesma janela, gere os arquivos no PowerShell. Eles ficam em `dist-piloto`, que não vai para o repositório:

     ```powershell
     npm run build -- --base=/ --outDir dist-piloto
     ```

   - Confira que `dist-piloto` abre "Entrar no piloto" antes de publicar: rode `npx vite preview --base=/ --outDir dist-piloto` e abra o endereço que aparecer.
   - Crie uma conta grátis em <https://dash.cloudflare.com/sign-up>. Em **Workers & Pages**, escolha **Create application › Get started › Drag and drop your files**, dê um nome ao projeto e arraste a pasta `dist-piloto`. O nome vira o endereço: `https://NOME.pages.dev/`.
   - Para atualizar o piloto, gere a pasta de novo e use **Create a new deployment** no mesmo projeto. Ele não se atualiza sozinho, como a demonstração faz.
   - O endereço é público. Quem abrir vê a tela de entrada, mas só entra com convite.
   - Depois de publicar, coloque o endereço em **Site URL** e em **Redirect URLs**, com a `/` no fim, e tire `localhost` do **Site URL**.
2. **Quem é a pessoa.** Ela vai ler todas as denúncias, com a cópia e o nome de quem denunciou.

### Depois

1. Em **Equipe › Convite**, crie um convite e mande o código direto a ela. O código aparece uma vez.
2. Ela pede a entrada com o próprio e-mail e usa o código. Entra como participante.
3. Em **Equipe › Membros**, mude a função dela para **Moderador**. Administrador, só se ela também puder criar convites e mudar a sua função.
4. Ela recarrega a página e passa a ver **Equipe**.

### Conferir com duas pessoas

Combinem antes, porque denúncias e ações ficam no registro. Usem textos inofensivos. Aqui, "ela" é a moderadora ou o moderador.

| Façam | Deve acontecer |
|---|---|
| Ela escreve numa sala | Aparece para você em até 10 segundos, sem recarregar |
| Você bloqueia e desbloqueia essa pessoa | As mensagens dela somem e voltam só para você |
| Ela denuncia uma mensagem sua | Você **não** vê a denúncia. Ela vê, com a cópia |
| Ela tenta encerrar essa denúncia | Encerra, porque não há outra pessoa que possa |
| Você denuncia uma mensagem dela | Ela não vê a denúncia. Você consegue encerrar |
| Ela abre **Equipe › Membros** na conta dela | Não há botão para suspender você nem para mudar funções |
| Você suspende e reativa a conta dela | Ela perde o acesso e depois volta |

## Antes de convidar participantes

Ainda falta, e depende de você:

- o contato oficial, em [legal/CONTATO.md](legal/CONTATO.md);
- a política de privacidade refeita para um app com contas, com revisão jurídica. O rascunho atual descreve só a demonstração;
- quem responde às denúncias e em quanto tempo (D-04);
- o prazo de guarda das mensagens e a exportação dos dados (resto da D-03).

## Para não ser pego de surpresa

- **O projeto gratuito pausa** com pouca atividade em 7 dias. O Supabase avisa por e-mail. Para voltar, reative no painel.
- **O único administrador não consegue excluir a própria conta.** Passe a função a outra pessoa antes.
- **Não use `supabase db push`** neste projeto. O motivo está em [SERVIDOR.md](SERVIDOR.md).
