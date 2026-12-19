<p align="center">
  <img src="assets/logo-sams-claro.png#gh-light-mode-only" alt="SAM Simplificado" width="320">
  <img src="assets/logo-sams-escuro.png#gh-dark-mode-only" alt="SAM Simplificado" width="320">
</p>

# SAM Simplificado

Aplicativo para instrutores lançarem as lições das aulas de música (Método, MSA, Hinos, Escalas e Provas) escolhendo tudo em listas. Os registros ficam numa planilha do Google ("Banco de Dados - SAM") e depois são enviados ao **SAM** (Sistema de Administração Musical), que não tem API, usando o login de cada instrutor.

## Como funciona

- A **tela** é um site instalável (PWA) hospedado no GitHub Pages: `index.html`.
- O **servidor** é um **Google Apps Script** (pasta `src/`) ligado à planilha. A tela conversa com ele por requisições web.
- O instrutor entra só com o e-mail, registra presença e lições pelo celular e tudo fica como *pendente* na aba `Registros`.
- Quem tem permissão simula e envia a aula ao SAM. O envio acontece no servidor, com o login do próprio instrutor de cada lição.
- O botão **Sincronizar com o SAM** traz alunos, turmas e usuários do SAM para a planilha.
- Só aulas com data de hoje ou anterior são enviadas ao SAM. Dá para registrar com data futura, mas o envio é recusado com aviso.

## Estrutura

```
index.html            tela do aplicativo (GitHub Pages)
config.js             endereço do servidor (único arquivo a editar)
manifest.webmanifest  dados para instalar como app
sw.js                 service worker (instalação e abertura rápida)
assets/               logo (SVG e PNG, claro e escuro), favicon e ícones
src/                  código do Apps Script
  WebApp.gs      servidor: login, listas, registros, permissões, porta de entrada (doPost)
  Envio.gs       envio e simulação para o SAM
  BuscarInfo.gs  sincronização de alunos, turmas e usuários
  Organizar.gs   menu "Organizar" que ordena a planilha
  Index.html     a mesma tela, para quem preferir abrir direto pelo Apps Script
docs/                 como montar a planilha
```

## Instalação

**1. Servidor (Apps Script)**
1. Crie a planilha do Google com as abas de [docs/PLANILHA.md](docs/PLANILHA.md).
2. Na planilha, abra **Extensões > Apps Script** e crie um arquivo para cada item de `src/` (os `.gs` como Script e o `Index.html` como HTML, com o nome `Index`).
3. Em `WebApp.gs`, troque `COLE_AQUI_O_ID_DA_SUA_PLANILHA` pelo ID da planilha (o trecho da URL entre `/d/` e `/edit`).
4. Em **Configurações do projeto > Propriedades do script**, crie `BUSCA_LOGIN` e `BUSCA_SENHA` (login do SAM usado na sincronização). As senhas nunca ficam no código.
5. **Implantar > Nova implantação > App da Web**, executando **como você** e com acesso para **qualquer pessoa**. Copie o endereço que termina em `/exec`.
6. A cada mudança no código do Apps Script, publique uma **nova versão** da implantação.

**2. Tela (GitHub Pages)**
1. No `config.js` da raiz, troque `COLE_AQUI_A_URL_DO_WEB_APP` pelo endereço `/exec` copiado acima.
2. No repositório, vá em **Settings > Pages**, escolha *Deploy from a branch*, branch `main`, pasta `/ (root)` e salve.
3. Abra `https://SEU-USUARIO.github.io/sam-simplificado/` e, no celular, use **Instalar app** (Android/Chrome) ou **Compartilhar > Adicionar à Tela de Início** (iPhone/Safari).

## Cuidados

- Mantenha a planilha **privada**: ela guarda os logins e senhas do SAM dos instrutores.
- O endereço do servidor aparece no `index.html` público. Isso é esperado: o acesso é só pelo e-mail, para poucos usuários.
- Antes de usar de verdade, teste com o botão **Simular Teste**. Lições de teste enviadas ao SAM precisam ser apagadas manualmente por lá (Histórico > Apagar).

## Licença

Defina a licença antes de divulgar o repositório. Sem licença, todos os direitos ficam reservados ao autor.
