# Como publicar o Penumbra

Guia para quem nunca publicou nada. A versão em inglês está em [PUBLISHING.md](PUBLISHING.md).

## Como funciona

1. Você prepara a versão no seu computador e envia uma **tag**, que é uma etiqueta como `v1.3.0`.
2. O GitHub Actions, um computador do próprio GitHub, testa tudo, gera o instalador e cria um **rascunho** de Release.
3. Você abre o rascunho, confere e clica em **Publish release**. Só nesse clique os jogadores recebem a versão.

Use sempre o instalador da página de Releases. O que você gera em casa com `npm run dist` serve para testes e não se atualiza sozinho.

## Primeira vez

Faça uma vez só.

### 1. Proteja a sua conta

Quem controla a sua conta do GitHub consegue enviar uma atualização para todos os jogadores. Crie a conta em [github.com](https://github.com) e ligue a verificação em duas etapas em **Settings → Password and authentication**.

Em **Settings → Emails**, ligue **Keep my email addresses private** e **Block command line pushes that expose my email**. A página mostra um endereço que termina em `@users.noreply.github.com`. Anote esse endereço.

### 2. Crie o repositório

Clique em **+ → New repository**.

- **Repository name:** `penumbra`, ou outro nome.
- **Public.** O jogo só encontra atualizações em um repositório público.
- Não marque README, .gitignore nem licença: eles já estão na pasta.

Clique em **Create repository**.

### 3. Envie o projeto

Abra o PowerShell na pasta do jogo e troque os trechos em maiúsculas. O nome e o e-mail aparecem publicamente em cada envio, por isso use o endereço `noreply` do passo 1.

```
git init -b main
git config user.name "SEU-USUARIO"
git config user.email "SEU-ENDERECO@users.noreply.github.com"
git add .
git commit -m "Penumbra 1.3.0"
git remote add origin https://github.com/SEU-USUARIO/penumbra.git
git push -u origin main
```

No primeiro envio o navegador abre para você entrar no GitHub. Nunca escreva senha ou token dentro dos arquivos do projeto.

### 4. Confira

Na aba **Actions**, a verificação **Checks** deve ficar verde em alguns minutos. Não há mais nada para configurar: o GitHub fornece sozinho a permissão de criar a Release.

## Publicar uma versão

### 1. Escreva as novidades

Abra `CHANGELOG.md` (inglês) e `CHANGELOG.pt-BR.md` (português) e acrescente no topo de cada um:

```
## [1.4.0] - 2027-01-20

- O que mudou, em palavras que um jogador entenda
```

Esse texto aparece na janela de atualização do jogo.

| Tipo de mudança | Exemplo |
| --- | --- |
| Só correções | 1.3.0 → 1.3.1 |
| Algo novo | 1.3.0 → 1.4.0 |
| Mudança muito grande | 1.3.0 → 2.0.0 |

### 2. Teste

```
npm run build
npm run e2e
npm run e2e:update
```

O último comando ensaia uma atualização inteira neste computador. Ele usa um aplicativo separado, chamado "Penumbra Test", e não toca no Penumbra instalado nem no seu ELO. Leva alguns minutos e remove tudo no final.

### 3. Prepare

```
git add .
git commit -m "Descreva a mudança"
npm run release -- 1.4.0
```

O comando confere os textos, roda os testes, troca o número da versão e cria a tag. Ele não envia nada. Se algo estiver errado, ele para e diz o motivo.

Para a primeira publicação, use `npm run release -- 1.3.0`.

### 4. Envie

Copie a linha que o comando mostrou no fim:

```
git push origin main v1.4.0
```

Acompanhe em **Actions → Release**. Quando terminar, existe um rascunho em **Releases**. Os jogadores ainda não veem nada.

### 5. Confira e publique

1. Em **Releases**, abra o rascunho.
2. Confira se há três arquivos: o `.exe`, o `.exe.blockmap` e o `latest.yml`. Não renomeie nem apague nenhum deles, porque as atualizações dependem dos três.
3. Baixe o `.exe`, instale e jogue um pouco.
4. Clique em **Publish release**.

A partir daí, cada jogador é avisado na próxima vez que abrir o jogo.

### 6. Teste a atualização

Com a versão anterior instalada, abra **Configurações → Procurar atualizações**. A nova versão deve aparecer, baixar e instalar.

Na primeira publicação ainda não há versão anterior com atualizador. Instale a 1.3.0 e procure atualizações: o jogo deve responder que você já tem a versão mais recente. Isso prova que ele encontra o repositório.

## Se algo der errado

| Situação | O que fazer |
| --- | --- |
| O **Release** ficou vermelho | Abra-o em **Actions** e leia o passo com erro. Nada foi publicado |
| O rascunho tem um problema | Apague o rascunho, corrija e use o próximo número, por exemplo 1.4.1 |
| Uma versão publicada tem um defeito | Corrija e publique um número maior. O jogo nunca volta para uma versão anterior sozinho |
| O defeito é grave | Apague também a Release com problema, para ninguém mais baixar enquanto você corrige |

Nunca use o mesmo número duas vezes depois de publicado. Não mude o nome do repositório nem o `appId` em `electron-builder.config.mjs`: os jogos já instalados dependem deles.

## Assinatura digital

Sem assinatura, o Windows mostra um aviso ao instalar ("O Windows protegeu o computador") e o nome do editor aparece como desconhecido. O jogo funciona mesmo assim.

As atualizações já são protegidas de outra forma: vêm por HTTPS, só deste repositório, e o arquivo é recusado se não bater com a impressão digital SHA-512 publicada. A assinatura acrescenta uma prova de quem fez o arquivo, mesmo se a conta do GitHub for invadida.

Se você comprar um certificado em arquivo `.pfx`, cadastre em **Settings → Secrets and variables → Actions → New repository secret**:

| Nome | Valor |
| --- | --- |
| `CSC_LINK` | O arquivo `.pfx` convertido em texto base64 |
| `CSC_KEY_PASSWORD` | A senha do arquivo |

Hoje muitos certificados ficam em um dispositivo ou na nuvem do vendedor e não viram arquivo. Nesse caso o passo de assinatura em `.github/workflows/release.yml` precisa ser adaptado ao serviço contratado.
