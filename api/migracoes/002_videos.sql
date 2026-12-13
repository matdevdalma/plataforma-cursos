-- =====================================================================
-- Fase 2: vídeos protegidos e reproduções (antifraude)
-- =====================================================================

-- Um vídeo por aula, já convertido para HLS criptografado (AES-128).
-- Os pedaços (.ts) e playlists ficam no armazenamento (R2 privado ou pasta local).
-- A CHAVE que abre os pedaços fica SÓ aqui no banco: quem copiar o bucket inteiro
-- leva arquivos que não abrem.
CREATE TABLE videos (
  aula_id      INTEGER PRIMARY KEY REFERENCES aulas(id) ON DELETE CASCADE,
  pasta        TEXT NOT NULL,             -- ex.: aulas/12/k3j2x9 (nome aleatório a cada envio)
  chave        BYTEA NOT NULL CHECK (length(chave) = 16),
  qualidades   TEXT[] NOT NULL,           -- ex.: {360,720,1080}
  duracao_seg  INTEGER NOT NULL CHECK (duracao_seg > 0),
  publicado_em TIMESTAMPTZ NOT NULL
);

-- Cada vez que alguém aperta play nasce uma reprodução. Ela é a "credencial" do player:
-- playlist e chave só saem para a reprodução ativa, do mesmo usuário do cookie.
CREATE TABLE reproducoes (
  id            INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  token_hash    TEXT NOT NULL UNIQUE,
  usuario_id    INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  aula_id       INTEGER NOT NULL REFERENCES aulas(id) ON DELETE CASCADE,
  sessao_id     INTEGER NOT NULL REFERENCES sessoes(id) ON DELETE CASCADE,
  ip            TEXT NOT NULL DEFAULT '',
  iniciada_em   TIMESTAMPTZ NOT NULL,
  ultimo_sinal  TIMESTAMPTZ NOT NULL,
  posicao_seg   INTEGER NOT NULL DEFAULT 0,
  -- Segundos de vídeo REALMENTE assistidos (conferidos contra o relógio do servidor).
  -- É isso que conclui a aula, não a posição: pular para o fim não vale.
  assistido_seg INTEGER NOT NULL DEFAULT 0,
  encerrada_em  TIMESTAMPTZ,
  motivo        TEXT CHECK (motivo IN ('outro_aparelho', 'sem_sinal', 'saiu'))
);
-- "Só uma reprodução ativa por conta" consulta isto o tempo todo.
CREATE INDEX reproducoes_ativas ON reproducoes (usuario_id) WHERE encerrada_em IS NULL;
CREATE INDEX reproducoes_aula ON reproducoes (usuario_id, aula_id);
