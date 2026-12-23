# Vitral

**Editor de código para macOS com o Claude Code integrado.**
Nasceu de um incômodo: copiar do chat, colar no editor, repetir. No Vitral o agente trabalha dentro do editor, você vê cada mudança antes de aceitar, testa no preview ao vivo e publica no GitHub sem sair da janela.

![macOS](https://img.shields.io/badge/macOS-Apple%20Silicon-black?logo=apple)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)
![Electron](https://img.shields.io/badge/Electron-47848F?logo=electron&logoColor=white)
![Monaco](https://img.shields.io/badge/Monaco%20Editor-0078D4)
![Claude Code](https://img.shields.io/badge/Claude%20Code-D97757)

---

## Recursos

- **Claude Code de verdade dentro do editor**: chat com o agente ao lado do código, com escolha de modelo e de nível de esforço.
- **ChatGPT Image como ferramenta do Claude**: você fala só com o Claude; quando o trabalho pede imagem (textura para 3D, foto, fundo), ele chama o ChatGPT pelo Codex, com o login da assinatura e sem chave de API.
- **Mudança por trecho**: seleciona um pedaço do código, pede a alteração e revisa a **diferença** antes de aceitar.
- **Editor Monaco** (o mesmo motor do VS Code) com explorador de arquivos.
- **Preview ao vivo** do projeto, com troca de tamanho de tela (desktop / celular).
- **Terminal integrado** (xterm.js + node-pty).
- **Aprovações**: comandos sensíveis do agente passam por uma ponte de aprovação antes de rodar.
- **Skills**: atalhos com `/` só para programação (efeito 3D com Three.js, front-end premium, publicação etc.). As outras instaladas no computador ficam escondidas aqui, sem ser apagadas.
- **Plugins só do Vitral**: qualquer plugin do Claude Code colocado na pasta `plugins` dos dados do app carrega sozinho.
- **Mensagens no meio do trabalho**: dá para escrever enquanto o Claude trabalha; a mensagem entra na fila, ele lê na próxima etapa e ajusta o que está fazendo.
- **Gerador de prompts**: um Claude separado escreve e guarda prompts sem ocupar o chat.
- **Memória de programador**: uma pasta de notas em Markdown (compatível com Obsidian) com preferências de código e decisões dos projetos, que o agente consulta.
- **Git e GitHub**: commit, push e sync, e criação do repositório pelo GitHub CLI em dois cliques.
- **Comando por voz**: fala o pedido no microfone usando o ouvido (Whisper) do [Jarvis](https://github.com/artcagliari/jarvis).
- **Interface de vidro** (glassmorphism) feita à mão, sem framework de UI.
- **Projeto novo a partir de um template** já pronto para começar.

## Arquitetura

```
src/                 processo principal (Node/Electron)
  main.ts            projetos, arquivos, Claude Code, git/gh, terminal, voz, memória
  approval.ts        ponte de aprovação de comandos do agente
  image.ts           ponte do ChatGPT Image (Codex CLI) para o Claude
  preload.ts         API segura exposta para a interface (contextBridge)
renderer/            interface
  index.html
  app.ts             editor, chat, diferenças, preview, painel do GitHub
  style.css          tema de vidro
template/            projeto inicial (HTML + CSS + TypeScript)
build.mjs            compila tudo com esbuild
montar-app.sh        empacota o Vitral.app e coloca em Aplicativos
```

Stack: **Electron**, **TypeScript**, **esbuild**, **Monaco Editor**, **xterm.js**, **node-pty**, **Claude Code CLI**, **GitHub CLI**.

## Rodando localmente

Requisitos: macOS em Apple Silicon, Node 20+, o Claude Code instalado e logado e, para publicar, o [GitHub CLI](https://cli.github.com) (`gh auth login`). Para gerar imagens, o Codex (CLI ou a extensão oficial da OpenAI no VS Code) com login do ChatGPT.

```bash
npm install
npm run rebuild    # recompila o node-pty para o Electron
npm start          # compila e abre o editor
```

Para gerar o app nativo:

```bash
./montar-app.sh    # cria o Vitral.app e coloca em Aplicativos
```

---

Projeto pessoal de [@artcagliari](https://github.com/artcagliari). Irmão do [Jarvis](https://github.com/artcagliari/jarvis), o assistente por voz.
