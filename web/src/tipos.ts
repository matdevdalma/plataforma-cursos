export type Papel = 'aluno' | 'moderador' | 'admin';

export interface Usuario {
  id: number;
  nome: string;
  email: string;
  papel: Papel;
  tem_cpf: boolean;
}

export interface Config {
  nome: string;
  slogan: string;
  criador: string;
  instagram: string;
  cor_primaria: string;
  cadastro_aberto: boolean;
}

export interface CursoResumo {
  id: number;
  slug: string;
  titulo: string;
  subtitulo: string;
  capa_url: string | null;
  preco_centavos: number;
  total_aulas: number;
  duracao_total: number;
  concluidas: number;
  tem_acesso: boolean;
  continuar_aula_id: number | null;
  nota: number | null;
  avaliacoes: number;
}

export interface AulaItem {
  id: number;
  titulo: string;
  duracao_seg: number;
  previa: boolean;
  segundos: number;
  concluida: boolean;
}

export interface Modulo {
  id: number;
  titulo: string;
  aulas: AulaItem[];
}

export interface Curso extends Omit<CursoResumo, 'total_aulas' | 'duracao_total' | 'concluidas' | 'continuar_aula_id' | 'nota' | 'avaliacoes'> {
  descricao: string;
  publicado: boolean;
  modulos: Modulo[];
  avaliacoes: AvaliacaoCurso;
}

export interface Material {
  id: number;
  titulo: string;
  url: string;
}

export interface Aula {
  id: number;
  titulo: string;
  descricao: string;
  duracao_seg: number;
  previa: boolean;
  modulo_titulo: string;
  curso: { id: number; slug: string; titulo: string };
  materiais: Material[];
  anterior_id: number | null;
  proxima_id: number | null;
  progresso: { segundos: number; concluida: boolean };
  video: { qualidades: string[]; duracao_seg: number } | null;
  avaliacao: AvaliacaoAula;
  total_comentarios: number;
}

export interface Reproducao {
  token: string;
  master: string;
  posicao: number;
  marca: { nome: string; email: string; codigo: string };
}

export interface Sessao {
  id: number;
  criada_em: string;
  usada_em: string;
  ip: string;
  aparelho: string;
  atual: boolean;
}

// ------------------------------------------------------------------ admin
export interface CursoAdmin {
  id: number;
  slug: string;
  titulo: string;
  subtitulo: string;
  descricao: string;
  capa_url: string | null;
  preco_centavos: number;
  publicado: boolean;
  total_modulos?: number;
  total_aulas?: number;
  alunos?: number;
}

export interface AulaAdmin {
  id: number;
  modulo_id: number;
  titulo: string;
  descricao: string;
  duracao_seg: number;
  previa: boolean;
  ordem: number;
  materiais: Material[];
  video: { qualidades: string[]; publicado_em: string } | null;
}

export interface ModuloAdmin {
  id: number;
  titulo: string;
  ordem: number;
  aulas: AulaAdmin[];
}

export interface CursoArvore extends CursoAdmin {
  modulos: ModuloAdmin[];
}

export interface MatriculaAdmin {
  id: number;
  curso_id: number;
  curso: string;
  origem: string;
  valida_ate: string | null;
  revogada_em: string | null;
}

export interface Aluno {
  id: number;
  nome: string;
  email: string;
  papel: Papel;
  criado_em: string;
  bloqueado_em: string | null;
  ultimo_acesso: string | null;
  ips_30d: number;
  trocas_aparelho_30d: number;
  matriculas: MatriculaAdmin[];
}

// ------------------------------------------------------------------ comunidade (fase 3)
export interface Autor {
  id: number;
  nome: string;
  equipe: boolean;
  nivel: string | null;
}

export interface Comentario {
  id: number;
  removido: boolean;
  texto: string;
  autor: Autor | null;
  criado_em: string;
  curtidas: number;
  curti: boolean;
  util: boolean;
  meu: boolean;
  denunciei: boolean;
  denuncias?: number;
}

export interface ComentarioRaiz extends Comentario {
  resolvido: boolean;
  respostas: Comentario[];
}

export type Categoria = 'duvidas' | 'resultados' | 'conversa' | 'avisos';

export interface Post {
  id: number;
  categoria: Categoria;
  texto: string;
  foto_url: string | null;
  fixado: boolean;
  criado_em: string;
  autor: Autor;
  curtidas: number;
  curti: boolean;
  denunciei: boolean;
  respostas: number;
  meu: boolean;
  denuncias?: number;
}

export interface PostCompleto extends Post {
  comentarios: ComentarioRaiz[];
}

export interface Anotacao {
  id: number;
  segundo: number;
  texto: string;
  criada_em: string;
}

export interface AvaliacaoAula {
  media: number | null;
  total: number;
  minha: number | null;
  pode: boolean;
}

export interface Depoimento {
  usuario_id: number;
  nome: string;
  estrelas: number;
  depoimento: string;
  em: string;
  oculto?: boolean;
}

export interface AvaliacaoCurso {
  media: number | null;
  total: number;
  minha: { estrelas: number; depoimento: string } | null;
  pode: boolean;
  depoimentos: Depoimento[];
}

export interface Nivel {
  numero: number;
  nome: string;
  pontos: number;
  minimo: number;
  proximo: { nome: string; minimo: number } | null;
}

export interface Conquista {
  id: string;
  emoji: string;
  nome: string;
  descricao: string;
  obtida: boolean;
}

export interface Perfil {
  id: number;
  nome: string;
  equipe: boolean;
  desde: string;
  nivel: Nivel;
  conquistas: Conquista[];
  posicao_geral: number | null;
  historico?: { tipo: string; pontos: number; em: string }[];
}

export type Periodo = 'semana' | 'mes' | 'geral';

export interface LinhaRanking {
  posicao: number;
  id: number;
  nome: string;
  pontos: number;
  nivel: string;
  eu: boolean;
}

export interface Ranking {
  periodo: Periodo;
  desde: string;
  lista: LinhaRanking[];
  eu: LinhaRanking | null;
}

export interface Denuncia {
  tipo: 'comentario' | 'post';
  id: number;
  texto: string;
  autor: { id: number; nome: string };
  link: string;
  motivos: string[];
  quantas: number;
  oculto: boolean;
  primeira: string;
}
