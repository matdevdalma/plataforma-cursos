# Plataforma de Cursos

[![CI](https://github.com/matdevdalma/plataforma-cursos/actions/workflows/ci.yml/badge.svg)](https://github.com/matdevdalma/plataforma-cursos/actions/workflows/ci.yml)

Área de membros para quem vende curso online pelo Instagram, no estilo da Hotmart, mas com o
criador dono da plataforma e sem pagar ~10% por venda. O primeiro uso é o curso **Sushi em Casa**,
do Chef Dalma.

Como isso vira produto (um deploy por criador, custos, o que cobrar): [docs/PRODUTO.md](docs/PRODUTO.md).

![Início da aluna: continuar de onde parou](docs/telas/inicio.png)

## Etapas

| Fase | O quê | Estado |
| ---- | ----- | ------ |
| 1 | Contas com senha forte, sessões, cursos → módulos → aulas, progresso, painel do criador | ✅ |
| 2 | Player protegido: HLS criptografado no Cloudflare R2, link que expira, marca d'água | ✅ |
| 3 | Comentários, avaliações, comunidade, pontos e ranking | ✅ |
| 4 | Venda pelo Mercado Pago (Pix e cartão), cupons, garantia de 7 dias, certificado | próxima |
| 5 | Deploy e estudo | — |

## Destaques da fase 1

**Senha forte de verdade**, sem a regra "maiúscula + número + símbolo", que aceita `Senha@123`:
- mínimo de 10 caracteres + o medidor **zxcvbn** (nota 3 de 4): ele reconhece senhas comuns,
  palavras em português, sequências, teclado e o nome da própria pessoa;
- recusa senhas que **já vazaram**, consultando o Have I Been Pwned por k-anonimato. Só os
  5 primeiros caracteres do hash SHA-1 saem do servidor, nunca a senha;
- é o que recomenda o NIST (SP 800-63B). O navegador usa a mesma biblioteca para o medidor ao
  digitar, mas quem decide é a API.

**Login e sessões**
- hash com scrypt e comparação em tempo constante;
- a mesma resposta para "e-mail não existe" e "senha errada", inclusive no tempo de resposta;
- 5 senhas erradas travam aquele e-mail por 15 min, e existe também um limite por IP;
- a sessão fica num **cookie httpOnly** `__Host-`, Secure e SameSite=Lax. O token não fica no
  `localStorage`, e o banco guarda só o hash dele;
- conferência do cabeçalho `Origin` contra CSRF e CSP sem scripts de fora.

**Antifraude de conta**
- no máximo 3 aparelhos por conta: no 4º, o mais antigo cai;
- trocar ou redefinir a senha derruba os outros aparelhos;
- o painel mostra o aviso "muitos IPs em 30 dias" (sinal de conta compartilhada) e deixa
  suspender a conta, que cai na hora.

**Conteúdo**
- curso → módulos → aulas, com aula grátis (prévia) e materiais de apoio;
- matrícula vitalícia ou com validade, revogável (reembolso);
- "continuar de onde parou" e conclusão automática a partir de 90% assistidos.

**Painel do criador**
- monta o curso arrastando módulos e aulas, também entre módulos, com setas no celular;
- a nova ordem é gravada numa transação que confere se as aulas são mesmo daquele curso;
- libera ou revoga acesso pelo e-mail e muda o nome e a cor da plataforma.

**Testes**
- 69 testes da API, incluindo a conversão real com ffmpeg;
- fumaça num PostgreSQL real em modo produção;
- o site percorrido num navegador de verdade (PC e celular) a cada mudança, no CI: vídeo
  tocando, marca d'água, outro aparelho.

## Destaques da fase 2: player protegido

![Player com marca d'água](docs/telas/player.png)

**O vídeo nunca existe como arquivo para baixar.** Funciona em quatro partes:
1. **Conversão.** O `ffmpeg` converte o MP4 em HLS: pedaços de 4 s em 360p, 720p e 1080p
   (até a altura do original), cada pedaço **criptografado com AES-128**.
2. **Chave e armazenamento.** A chave de 16 bytes vai **só para o banco**. Os arquivos ficam
   num bucket **privado** (Cloudflare R2), então quem copiar o bucket leva pedaços que não abrem.
3. **Uma reprodução por play.** Ao apertar play nasce uma **reprodução** com token próprio. A
   playlist é reescrita para ela: cada pedaço vira um **link pré-assinado que expira em 2 h**
   (SigV4 escrito à mão e testado contra o exemplo oficial da AWS), e a chave sai de uma rota
   que exige **o cookie do mesmo aluno**. Copiar a URL para outro navegador não funciona.
4. **Acesso conferido o tempo todo.** Se o reembolso revogar o acesso no meio da aula, o vídeo
   para no próximo pedido.

**Antifraude de conta**
- **uma reprodução por vez** por conta: começar em outro aparelho derruba o primeiro, com o
  aviso "Sua conta começou a assistir em outro aparelho" e o botão "Assistir aqui";
- o painel conta as **trocas de aparelho** (sinal de conta dividida).

**Conclusão de aula que não dá para burlar**
- o player manda um sinal a cada 30 s;
- o servidor só soma o avanço possível no tempo que passou (até 2x);
- a aula conclui com **85% assistidos de verdade**. Pular para o fim não conta, e isso vai
  importar para os pontos da fase 3.

**Marca d'água dinâmica**
- mostra nome, e-mail e o **código da reprodução** (que leva a quem, quando e de qual IP),
  trocando de lugar a cada poucos segundos;
- uma trama fraca repetida cobre a tela inteira;
- se alguém apagar ou esconder a marca pelo DevTools, ela volta; na 3ª vez, o vídeo pausa;
- a tela cheia é da caixa do player, então a marca vai junto.

**Player próprio**
- velocidade de 0,5x a 2x, qualidade automática ou manual, atalhos de teclado (espaço, J/L,
  ←/→, F, M, < >) e "continuar de onde parou";
- pausa ao trocar de aba, sem menu do botão direito e sem picture-in-picture;
- usa o hls.js na versão light, carregada só na página da aula.

> **Sobre "bloquear captura de tela"**: nenhum site consegue impedir gravação de tela
> ou alguém filmar o monitor com o celular. Nem a Hotmart consegue isso sem DRM pago. O que a
> plataforma faz é impedir o download direto e o compartilhamento de conta e, se o vídeo vazar,
> **identificar quem vazou** pela marca d'água com os dados do aluno.

| Entrar | Aula | Celular |
| ------ | ---- | ------- |
| ![Entrar](docs/telas/entrar.png) | ![Aula](docs/telas/aula.png) | ![Celular](docs/telas/celular.png) |

## Destaques da fase 3: comunidade, pontos e ranking

![Ranking com pódio](docs/telas/ranking.png)

**Na aula**
- comentários em fio (um nível de resposta, como no YouTube), com curtidas;
- a equipe marca uma resposta como **útil**: a dúvida fica "resolvida" e quem respondeu ganha pontos;
- **anotações pessoais** que guardam o segundo do vídeo, e clicar no tempo volta até ele;
- **avaliação da aula** com estrelas, liberada só para quem assistiu pelo menos 30% (medido no servidor).

**Comunidade**
- feed com categorias (Dúvidas, Resultados, Conversa e Avisos, este só da equipe) e posts fixados;
- só quem comprou algum curso entra;
- **foto do resultado**: o navegador reduz a foto antes de enviar, e o servidor aceita só JPEG e
  **apaga os metadados**, porque foto de celular leva o GPS da casa do aluno;
- as fotos ficam privadas e saem com link que expira, como o vídeo.

**Moderação**
- denúncia com motivo; com **3 denúncias** o conteúdo some sozinho até a equipe decidir;
- remover um conteúdo também tira os pontos que ele rendeu;
- limite de 5 publicações por minuto contra spam.

**Pontos que não dá para "farmar"**
- cada ponto é um **evento com referência única** (`UNIQUE (usuário, tipo, ref)`): desmarcar e
  marcar a aula, ou o mesmo pedido chegando duas vezes, nunca soma de novo;
- teto diário para comentários; aula com vídeo só conclui assistindo;
- a equipe não disputa o ranking;
- rankings **semanal, mensal e geral** saem da soma dos eventos do período, no fuso de Brasília.
  Não existe "total" guardado que possa desatualizar.

**Níveis e conquistas**
- 5 níveis (Aprendiz → Shokunin) e 10 conquistas (primeira aula, módulo fechado, 7 dias seguidos,
  ajudou a turma...);
- as conquistas são calculadas a partir dos eventos, então mudar uma regra vale também para o passado.

**Prova social**
- nota e depoimentos na página do curso, de quem concluiu pelo menos 30% das aulas;
- a moderação pode ocultar um depoimento.

| Comentários na aula | Perfil e conquistas |
| ------------------- | ------------------- |
| ![Comentários](docs/telas/comentarios.png) | ![Perfil](docs/telas/perfil.png) |

## Tecnologias

| Parte  | Stack |
| ------ | ----- |
| API    | Node.js 24, Express 5, TypeScript, PostgreSQL (SQL puro), Zod, helmet, zxcvbn-ts |
| Site   | React 19, TypeScript, Vite. A API serve o site, então os dois ficam na mesma origem |
| Testes | Vitest + Supertest com PostgreSQL em memória (PGlite), Playwright |
| Infra  | GitHub Actions, Render (Blueprint), Neon |

## Rodar no seu computador

```bash
npm install
npm run dev        # API em :3333 (banco em memória com o curso demo) + site em :5173
```

Abra http://localhost:5173 e use uma destas contas:

| Conta | E-mail | Senha |
| ----- | ------ | ----- |
| Criador | `chef@demo.local` | `Hashi-Nori-Wasabi-27` |
| Aluna | `aluna@demo.local` | `Arroz-Kombu-Gengibre-9` |

Contas só de demonstração. O "esqueci a senha" mostra o e-mail no terminal.

```bash
npm test                          # testes da API
node web/e2e/fluxo.mjs            # navegador (com npm run dev rodando)
npm run admin:novo -w api -- --nome "Seu Nome" --email voce@exemplo.com   # criador num banco real
```

Variáveis de ambiente: [api/.env.example](api/.env.example).

## Vídeos

Para ter vídeo nas 3 primeiras aulas da demonstração (precisa do [ffmpeg](https://ffmpeg.org/download.html)):

```bash
npm run video:demo -w api     # gera 60 s de demonstração em api/videos/demo (fora do Git)
```

**Publicar o vídeo de uma aula.** Roda no seu computador, que tem ffmpeg e CPU para
converter, apontando para o banco e o R2 de produção no `api/.env`:

```bash
npm run video:publicar -w api -- --aula 12 "C:\videos\aula-arroz.mp4"
```

O id da aula e o comando prontos aparecem no editor do curso. Cada envio vai para uma pasta
nova com chave nova, então trocar o vídeo invalida o antigo.

**Configurar o Cloudflare R2 (uma vez):**
1. Crie um bucket (privado, que é o padrão).
2. Em *Manage API tokens*, crie um token com *Object Read & Write* nesse bucket e preencha
   `R2_CONTA`, `R2_BUCKET`, `R2_CHAVE_ID` e `R2_CHAVE_SEGREDO`.
3. Nas configurações do bucket → **CORS policy**, libere o site para baixar os pedaços:
   ```json
   [{ "AllowedOrigins": ["https://SEU-SITE"], "AllowedMethods": ["GET"], "AllowedHeaders": ["*"], "MaxAgeSeconds": 3600 }]
   ```

## Estrutura

```
api/
  migracoes/       SQL das tabelas (aplicado em ordem, uma vez só)
  src/
    seguranca/     senha, força da senha, sessão/cookie, bloqueio de login, CSRF
    rotas/         auth (conta), cursos (aluno), admin (criador), player (reprodução protegida),
                   comentarios, comunidade (feed + moderação), estudo (anotações, avaliações), ranking
    pontos.ts      ÚNICA porta para dar pontos: regras, teto diário, níveis e conquistas
    social.ts      acesso à comunidade, ritmo anti-spam, nome curto do autor, limpeza do JPEG
    video/         ffmpeg → HLS, armazenamento (pasta local / R2), SigV4, playlists
    acesso.ts      a ÚNICA regra de quem pode assistir a cada aula
    demo.ts        curso de sushi de demonstração
  test/            testes com relógio controlado
web/
  src/telas/       Acesso, Inicio, Curso, Aula, Conta, Admin, AdminCurso
  src/componentes/ Player, MarcaDagua, Comentarios, Social (avatar, estrelas), Fundo vivo, Capa gerada...
  e2e/fluxo.mjs    teste no navegador
```
