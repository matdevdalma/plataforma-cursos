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

export interface Curso extends Omit<CursoResumo, 'total_aulas' | 'duracao_total' | 'concluidas' | 'continuar_aula_id'> {
  descricao: string;
  publicado: boolean;
  modulos: Modulo[];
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
