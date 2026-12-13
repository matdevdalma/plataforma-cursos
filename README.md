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
| 2 | Player protegido: HLS criptografado no Cloudflare R2, link que expira, marca d'água | próxima |
| 3 | Comentários, avaliações, comunidade, pontos e ranking | — |
| 4 | Venda pelo Mercado Pago (Pix e cartão), cupons, garantia de 7 dias, certificado | — |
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
- 38 testes da API;
- fumaça num PostgreSQL real em modo produção;
- o site percorrido num navegador de verdade (PC e celular) a cada mudança, no CI.

> **Sobre "bloquear captura de tela"** (fase 2): nenhum site consegue impedir gravação de tela
> ou alguém filmar o monitor com o celular. Nem a Hotmart consegue isso sem DRM pago. O que a
> plataforma faz é impedir o download direto e o compartilhamento de conta e, se o vídeo vazar,
> **identificar quem vazou** pela marca d'água com os dados do aluno.

| Entrar | Aula | Celular |
| ------ | ---- | ------- |
| ![Entrar](docs/telas/entrar.png) | ![Aula](docs/telas/aula.png) | ![Celular](docs/telas/celular.png) |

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

## Estrutura

```
api/
  migracoes/       SQL das tabelas (aplicado em ordem, uma vez só)
  src/
    seguranca/     senha, força da senha, sessão/cookie, bloqueio de login, CSRF
    rotas/         auth (conta), cursos (aluno), admin (criador)
    acesso.ts      a ÚNICA regra de quem pode assistir a cada aula
    demo.ts        curso de sushi de demonstração
  test/            testes com relógio controlado
web/
  src/telas/       Acesso, Inicio, Curso, Aula, Conta, Admin, AdminCurso
  src/componentes/ Fundo vivo, Capa gerada, Medidor de senha...
  e2e/fluxo.mjs    teste no navegador
```
