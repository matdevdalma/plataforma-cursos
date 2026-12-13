-- =====================================================================
-- Plataforma de cursos: tabelas da fase 1 (contas, sessões, cursos, progresso)
-- Um deploy atende UM criador de conteúdo (single-tenant). Vender para outro
-- criador = subir outra cópia com outro banco e outra configuração.
-- =====================================================================

-- Configuração visível do site (nome, cores, textos). Uma linha só (id = 1).
CREATE TABLE config (
  id            SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  nome          TEXT NOT NULL DEFAULT 'Minha Escola',
  slogan        TEXT NOT NULL DEFAULT '',
  criador       TEXT NOT NULL DEFAULT '',
  instagram     TEXT NOT NULL DEFAULT '',
  cor_primaria  TEXT NOT NULL DEFAULT '#e4572e' CHECK (cor_primaria ~ '^#[0-9a-fA-F]{6}$'),
  cadastro_aberto BOOLEAN NOT NULL DEFAULT true
);
INSERT INTO config (id) VALUES (1);

CREATE TABLE usuarios (
  id          INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  nome        TEXT NOT NULL,
  -- O e-mail é guardado sempre em minúsculas (a API normaliza), então UNIQUE basta.
  email       TEXT NOT NULL UNIQUE CHECK (email = lower(email)),
  senha_hash  TEXT NOT NULL,
  -- CPF é opcional na fase 1. Vai aparecer na marca d'água do vídeo e no pagamento.
  cpf         TEXT CHECK (cpf ~ '^\d{11}$'),
  papel       TEXT NOT NULL DEFAULT 'aluno' CHECK (papel IN ('aluno', 'moderador', 'admin')),
  criado_em   TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- Conta bloqueada pelo admin (fraude, chargeback). Não consegue entrar.
  bloqueado_em TIMESTAMPTZ
);

-- Sessão = um aparelho logado. O navegador guarda só um token aleatório num cookie httpOnly;
-- aqui fica o HASH dele (se o banco vazar, ninguém consegue usar as sessões).
CREATE TABLE sessoes (
  id          INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  usuario_id  INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  token_hash  TEXT NOT NULL UNIQUE,
  criada_em   TIMESTAMPTZ NOT NULL,
  usada_em    TIMESTAMPTZ NOT NULL,
  expira_em   TIMESTAMPTZ NOT NULL,
  revogada_em TIMESTAMPTZ,
  ip          TEXT NOT NULL DEFAULT '',
  aparelho    TEXT NOT NULL DEFAULT ''
);
CREATE INDEX sessoes_usuario ON sessoes (usuario_id) WHERE revogada_em IS NULL;

-- Cada tentativa de login (certa ou errada). Serve para bloquear quem tenta adivinhar senha
-- e, mais tarde, para o painel de fraude (muitos IPs na mesma conta).
CREATE TABLE tentativas_login (
  id       INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email    TEXT NOT NULL,
  ip       TEXT NOT NULL,
  sucesso  BOOLEAN NOT NULL,
  em       TIMESTAMPTZ NOT NULL
);
CREATE INDEX tentativas_email_em ON tentativas_login (email, em);

-- "Esqueci a senha": token de uso único, guardado como hash, vale 30 minutos.
CREATE TABLE redefinicoes_senha (
  id          INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  usuario_id  INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  token_hash  TEXT NOT NULL UNIQUE,
  expira_em   TIMESTAMPTZ NOT NULL,
  usado_em    TIMESTAMPTZ
);

-- ----------------------------- Conteúdo -----------------------------

CREATE TABLE cursos (
  id          INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  slug        TEXT NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  titulo      TEXT NOT NULL,
  subtitulo   TEXT NOT NULL DEFAULT '',
  descricao   TEXT NOT NULL DEFAULT '',
  capa_url    TEXT,
  -- Preço em centavos (inteiro: dinheiro nunca em float). Usado na fase de vendas.
  preco_centavos INTEGER NOT NULL DEFAULT 0 CHECK (preco_centavos >= 0),
  publicado   BOOLEAN NOT NULL DEFAULT false,
  criado_em   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE modulos (
  id        INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  curso_id  INTEGER NOT NULL REFERENCES cursos(id) ON DELETE CASCADE,
  titulo    TEXT NOT NULL,
  ordem     INTEGER NOT NULL
);
CREATE INDEX modulos_curso ON modulos (curso_id, ordem);

CREATE TABLE aulas (
  id          INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  modulo_id   INTEGER NOT NULL REFERENCES modulos(id) ON DELETE CASCADE,
  titulo      TEXT NOT NULL,
  descricao   TEXT NOT NULL DEFAULT '',
  -- Duração do vídeo em segundos (0 = ainda sem vídeo). Com ela sabemos quando chegou a 90%.
  duracao_seg INTEGER NOT NULL DEFAULT 0 CHECK (duracao_seg >= 0),
  -- Aula "degustação": qualquer pessoa logada assiste, mesmo sem comprar. Ajuda a vender.
  previa      BOOLEAN NOT NULL DEFAULT false,
  ordem       INTEGER NOT NULL
);
CREATE INDEX aulas_modulo ON aulas (modulo_id, ordem);

-- Material de apoio (PDF de receita, lista de compras). Na fase 1 é um link;
-- na fase 2 o arquivo vai para o armazenamento privado (R2).
CREATE TABLE materiais (
  id       INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  aula_id  INTEGER NOT NULL REFERENCES aulas(id) ON DELETE CASCADE,
  titulo   TEXT NOT NULL,
  url      TEXT NOT NULL CHECK (url ~ '^https?://')
);

-- Quem tem acesso a qual curso. Vem de uma compra (fase 4), de um cupom ou o admin libera na mão.
CREATE TABLE matriculas (
  id          INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  usuario_id  INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  curso_id    INTEGER NOT NULL REFERENCES cursos(id) ON DELETE CASCADE,
  origem      TEXT NOT NULL CHECK (origem IN ('manual', 'compra', 'cortesia')),
  criada_em   TIMESTAMPTZ NOT NULL,
  -- NULL = acesso vitalício. Com data = acesso por tempo (ex.: 1 ano).
  valida_ate  TIMESTAMPTZ,
  -- Reembolso/chargeback revoga sem apagar (fica o histórico).
  revogada_em TIMESTAMPTZ,
  UNIQUE (usuario_id, curso_id)
);

-- Onde o aluno parou em cada aula. Uma linha por (aluno, aula).
CREATE TABLE progresso (
  usuario_id    INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  aula_id       INTEGER NOT NULL REFERENCES aulas(id) ON DELETE CASCADE,
  segundos      INTEGER NOT NULL DEFAULT 0 CHECK (segundos >= 0),
  concluida_em  TIMESTAMPTZ,
  atualizado_em TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (usuario_id, aula_id)
);
