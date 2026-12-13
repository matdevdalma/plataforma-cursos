-- =====================================================================
-- Fase 3: interação e comunidade
-- Comentários nas aulas, feed da comunidade, curtidas, denúncias, anotações,
-- avaliações e os eventos de pontos (ranking, níveis e conquistas saem deles).
-- =====================================================================

-- Post do feed da comunidade. "avisos" só a equipe publica.
CREATE TABLE posts (
  id           INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  usuario_id   INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  categoria    TEXT NOT NULL CHECK (categoria IN ('duvidas', 'resultados', 'conversa', 'avisos')),
  texto        TEXT NOT NULL CHECK (length(texto) BETWEEN 1 AND 3000),
  -- Caminho da foto no armazenamento privado (fotos/u<id>-<aleatório>.jpg). Sai com link que expira.
  foto         TEXT CHECK (foto ~ '^fotos/u[0-9]+-[0-9a-f]{32}\.jpg$'),
  fixado_em    TIMESTAMPTZ,
  criado_em    TIMESTAMPTZ NOT NULL,
  -- Remoção é "suave": some para os alunos, mas fica o registro (quem removeu e quando).
  removido_em  TIMESTAMPTZ,
  removido_por INTEGER REFERENCES usuarios(id) ON DELETE SET NULL
);
CREATE INDEX posts_feed ON posts (criado_em DESC) WHERE removido_em IS NULL;

-- Comentário: OU numa aula OU num post (nunca os dois). Respostas têm pai_id (um nível só,
-- como no YouTube: resposta de resposta vira resposta do mesmo comentário).
CREATE TABLE comentarios (
  id           INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  usuario_id   INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  aula_id      INTEGER REFERENCES aulas(id) ON DELETE CASCADE,
  post_id      INTEGER REFERENCES posts(id) ON DELETE CASCADE,
  pai_id       INTEGER REFERENCES comentarios(id) ON DELETE CASCADE,
  texto        TEXT NOT NULL CHECK (length(texto) BETWEEN 1 AND 2000),
  criado_em    TIMESTAMPTZ NOT NULL,
  -- A equipe marca uma RESPOSTA como útil: a dúvida fica "resolvida" e quem respondeu ganha pontos.
  util_em      TIMESTAMPTZ,
  removido_em  TIMESTAMPTZ,
  removido_por INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
  CHECK ((aula_id IS NULL) <> (post_id IS NULL))
);
CREATE INDEX comentarios_aula ON comentarios (aula_id, criado_em) WHERE aula_id IS NOT NULL;
CREATE INDEX comentarios_post ON comentarios (post_id, criado_em) WHERE post_id IS NOT NULL;
CREATE INDEX comentarios_pai ON comentarios (pai_id) WHERE pai_id IS NOT NULL;
CREATE INDEX comentarios_autor ON comentarios (usuario_id, criado_em);

-- Curtidas: a chave primária impede curtir duas vezes.
CREATE TABLE curtidas_comentario (
  comentario_id INTEGER NOT NULL REFERENCES comentarios(id) ON DELETE CASCADE,
  usuario_id    INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  PRIMARY KEY (comentario_id, usuario_id)
);
CREATE TABLE curtidas_post (
  post_id    INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  PRIMARY KEY (post_id, usuario_id)
);

-- Denúncia de um comentário ou post. Cada pessoa denuncia o mesmo conteúdo uma vez só.
-- Com 3 denúncias abertas, o conteúdo fica oculto até a moderação decidir.
CREATE TABLE denuncias (
  id            INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  usuario_id    INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  comentario_id INTEGER REFERENCES comentarios(id) ON DELETE CASCADE,
  post_id       INTEGER REFERENCES posts(id) ON DELETE CASCADE,
  motivo        TEXT NOT NULL CHECK (length(motivo) BETWEEN 1 AND 300),
  criada_em     TIMESTAMPTZ NOT NULL,
  resolvida_em  TIMESTAMPTZ,
  resolvida_por INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
  decisao       TEXT CHECK (decisao IN ('removido', 'mantido')),
  CHECK ((comentario_id IS NULL) <> (post_id IS NULL)),
  UNIQUE (usuario_id, comentario_id),
  UNIQUE (usuario_id, post_id)
);
CREATE INDEX denuncias_abertas ON denuncias (criada_em) WHERE resolvida_em IS NULL;

-- Anotação pessoal com marca de tempo (clicar leva àquele segundo do vídeo). Só o dono vê.
CREATE TABLE anotacoes (
  id         INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  aula_id    INTEGER NOT NULL REFERENCES aulas(id) ON DELETE CASCADE,
  segundo    INTEGER NOT NULL CHECK (segundo >= 0),
  texto      TEXT NOT NULL CHECK (length(texto) BETWEEN 1 AND 1000),
  criada_em  TIMESTAMPTZ NOT NULL
);
CREATE INDEX anotacoes_dono ON anotacoes (usuario_id, aula_id, segundo);

-- Avaliações. Uma por pessoa (a chave primária garante); avaliar de novo só troca a nota.
CREATE TABLE avaliacoes_aula (
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  aula_id    INTEGER NOT NULL REFERENCES aulas(id) ON DELETE CASCADE,
  estrelas   SMALLINT NOT NULL CHECK (estrelas BETWEEN 1 AND 5),
  em         TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (usuario_id, aula_id)
);
CREATE TABLE avaliacoes_curso (
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  curso_id   INTEGER NOT NULL REFERENCES cursos(id) ON DELETE CASCADE,
  estrelas   SMALLINT NOT NULL CHECK (estrelas BETWEEN 1 AND 5),
  -- Depoimento aparece na página do curso (prova social). A moderação pode ocultar.
  depoimento TEXT NOT NULL DEFAULT '' CHECK (length(depoimento) <= 1000),
  em         TIMESTAMPTZ NOT NULL,
  oculto_em  TIMESTAMPTZ,
  PRIMARY KEY (usuario_id, curso_id)
);

-- Cada ponto ganho é um EVENTO com referência (ex.: tipo "aula", ref "12").
-- UNIQUE (usuario, tipo, ref): o mesmo feito nunca rende pontos duas vezes, mesmo que
-- o pedido chegue repetido ou o aluno desmarque e marque a aula de novo.
-- Ranking semanal/mensal = somar os eventos do período. Nada de "total" guardado que desatualiza.
CREATE TABLE pontos_eventos (
  id         INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  tipo       TEXT NOT NULL,
  ref        TEXT NOT NULL,
  pontos     INTEGER NOT NULL,
  em         TIMESTAMPTZ NOT NULL,
  UNIQUE (usuario_id, tipo, ref)
);
CREATE INDEX pontos_periodo ON pontos_eventos (em);
