-- =====================================================================
-- Fase 4: venda e extras
-- Pedidos (Mercado Pago), cupons, garantia, certificado, liberação programada
-- (drip), quiz por módulo e o que a LGPD pede (excluir conta).
-- =====================================================================

-- Garantia (dias para pedir reembolso). O CDC (art. 49) exige 7 dias em compra pela internet.
ALTER TABLE config ADD COLUMN garantia_dias SMALLINT NOT NULL DEFAULT 7 CHECK (garantia_dias BETWEEN 7 AND 60);

-- Acesso por tempo: NULL = vitalício; 365 = um ano a partir da compra.
ALTER TABLE cursos ADD COLUMN acesso_dias INTEGER CHECK (acesso_dias > 0);

-- Liberação programada (drip): o módulo abre N dias depois da matrícula. 0 = já liberado.
ALTER TABLE modulos ADD COLUMN liberar_apos_dias INTEGER NOT NULL DEFAULT 0 CHECK (liberar_apos_dias BETWEEN 0 AND 3650);

-- LGPD: conta excluída vira anônima (os pedidos ficam, a lei fiscal exige guardar).
ALTER TABLE usuarios ADD COLUMN excluido_em TIMESTAMPTZ;

CREATE TABLE cupons (
  id          INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  codigo      TEXT NOT NULL UNIQUE CHECK (codigo ~ '^[A-Z0-9_-]{3,30}$'),
  -- percentual: valor = 1..100 (%). valor: valor = centavos de desconto.
  tipo        TEXT NOT NULL CHECK (tipo IN ('percentual', 'valor')),
  valor       INTEGER NOT NULL CHECK (valor > 0),
  curso_id    INTEGER REFERENCES cursos(id) ON DELETE CASCADE, -- NULL = vale para todos
  valido_ate  TIMESTAMPTZ,
  max_usos    INTEGER CHECK (max_usos > 0),
  usos        INTEGER NOT NULL DEFAULT 0,
  ativo       BOOLEAN NOT NULL DEFAULT true,
  criado_em   TIMESTAMPTZ NOT NULL,
  CHECK (tipo <> 'percentual' OR valor <= 100)
);

-- Pedido = uma tentativa de compra. O "codigo" é a referência externa enviada ao Mercado Pago
-- e o que aparece na página de "obrigado" (aleatório: ninguém adivinha o pedido de outro).
CREATE TABLE pedidos (
  id                INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  codigo            TEXT NOT NULL UNIQUE,
  curso_id          INTEGER NOT NULL REFERENCES cursos(id),
  usuario_id        INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
  nome              TEXT NOT NULL,
  email             TEXT NOT NULL CHECK (email = lower(email)),
  cupom_id          INTEGER REFERENCES cupons(id) ON DELETE SET NULL,
  -- Dinheiro sempre em centavos (inteiro). O total é o que o pagamento PRECISA ter.
  preco_centavos    INTEGER NOT NULL CHECK (preco_centavos >= 0),
  desconto_centavos INTEGER NOT NULL DEFAULT 0 CHECK (desconto_centavos >= 0),
  total_centavos    INTEGER NOT NULL CHECK (total_centavos >= 0),
  status            TEXT NOT NULL DEFAULT 'pendente'
                    CHECK (status IN ('pendente', 'aprovado', 'recusado', 'cancelado', 'reembolsado', 'contestado')),
  provedor          TEXT NOT NULL CHECK (provedor IN ('mercadopago', 'simulado', 'gratis')),
  -- Id do pagamento no provedor. UNIQUE: o mesmo pagamento nunca libera dois pedidos.
  pagamento_id      TEXT UNIQUE,
  metodo            TEXT,
  criado_em         TIMESTAMPTZ NOT NULL,
  aprovado_em       TIMESTAMPTZ,
  reembolsado_em    TIMESTAMPTZ,
  motivo_reembolso  TEXT,
  -- Conta criada por esta compra (o e-mail leva o link para criar a senha).
  conta_nova        BOOLEAN NOT NULL DEFAULT false
);
CREATE INDEX pedidos_email ON pedidos (email);
CREATE INDEX pedidos_aprovados ON pedidos (aprovado_em) WHERE status = 'aprovado';

-- A matrícula sabe de qual pedido veio: reembolso/chargeback revoga exatamente ela.
ALTER TABLE matriculas ADD COLUMN pedido_id INTEGER REFERENCES pedidos(id) ON DELETE SET NULL;

-- Cada aviso (webhook) recebido. Serve de registro e para ignorar repetição do mesmo aviso.
CREATE TABLE avisos_pagamento (
  id           INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  provedor     TEXT NOT NULL,
  aviso_id     TEXT NOT NULL,
  pagamento_id TEXT NOT NULL,
  recebido_em  TIMESTAMPTZ NOT NULL,
  resultado    TEXT NOT NULL DEFAULT '',
  UNIQUE (provedor, aviso_id)
);

-- Certificado. Guarda o nome e o curso COMO ESTAVAM na emissão: o documento não muda depois.
CREATE TABLE certificados (
  id           INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  codigo       TEXT NOT NULL UNIQUE,
  usuario_id   INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  curso_id     INTEGER NOT NULL REFERENCES cursos(id) ON DELETE CASCADE,
  nome_aluno   TEXT NOT NULL,
  curso_titulo TEXT NOT NULL,
  carga_seg    INTEGER NOT NULL,
  emitido_em   TIMESTAMPTZ NOT NULL,
  UNIQUE (usuario_id, curso_id)
);

-- Quiz do fim do módulo: perguntas de múltipla escolha.
CREATE TABLE perguntas (
  id         INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  modulo_id  INTEGER NOT NULL REFERENCES modulos(id) ON DELETE CASCADE,
  enunciado  TEXT NOT NULL CHECK (length(enunciado) BETWEEN 3 AND 500),
  opcoes     TEXT[] NOT NULL CHECK (array_length(opcoes, 1) BETWEEN 2 AND 5),
  correta    SMALLINT NOT NULL CHECK (correta >= 0),
  explicacao TEXT NOT NULL DEFAULT '',
  ordem      INTEGER NOT NULL
);
CREATE INDEX perguntas_modulo ON perguntas (modulo_id, ordem);

CREATE TABLE quiz_tentativas (
  id         INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  modulo_id  INTEGER NOT NULL REFERENCES modulos(id) ON DELETE CASCADE,
  acertos    INTEGER NOT NULL,
  total      INTEGER NOT NULL,
  em         TIMESTAMPTZ NOT NULL
);
CREATE INDEX quiz_tentativas_dono ON quiz_tentativas (usuario_id, modulo_id);
