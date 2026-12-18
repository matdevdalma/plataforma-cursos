import type { Banco } from './banco.js';
import type { UsuarioLogado } from './seguranca/sessao.js';

/**
 * Quem pode assistir a uma aula:
 *  - admin e moderador: sempre (precisam ver para moderar);
 *  - aluno com matrícula ATIVA no curso (não revogada e dentro da validade);
 *  - qualquer pessoa logada, se a aula for prévia (degustação) de um curso publicado.
 *
 * Toda regra de acesso mora AQUI. Se cada rota fizesse a própria conta, uma delas
 * esqueceria um detalhe (ex.: matrícula revogada) e o conteúdo vazaria.
 */
export const SQL_MATRICULA_ATIVA = `
  EXISTS (SELECT 1 FROM matriculas m
           WHERE m.usuario_id = $usuario AND m.curso_id = $curso
             AND m.revogada_em IS NULL AND (m.valida_ate IS NULL OR m.valida_ate > $agora))`;

export async function temMatricula(banco: Banco, usuario: UsuarioLogado, cursoId: number, agora: Date) {
  if (usuario.papel !== 'aluno') return true;
  const { rows } = await banco.query<{ ok: boolean }>(
    `SELECT ${SQL_MATRICULA_ATIVA.replaceAll('$usuario', '$1').replaceAll('$curso', '$2').replaceAll('$agora', '$3')} AS ok`,
    [usuario.id, cursoId, agora],
  );
  return rows[0]?.ok === true;
}

export interface AulaComCurso {
  id: number;
  titulo: string;
  descricao: string;
  duracao_seg: number;
  previa: boolean;
  modulo_id: number;
  curso_id: number;
  publicado: boolean;
  liberar_apos_dias: number;
}

/**
 * Liberação programada (drip): o módulo abre N dias depois da matrícula.
 * Devolve a data em que libera, ou null se já está liberado.
 */
export async function liberaEm(banco: Banco, usuario: UsuarioLogado, cursoId: number, dias: number) {
  if (dias <= 0 || usuario.papel !== 'aluno') return null;
  const { rows } = await banco.query<{ criada_em: Date }>(
    'SELECT criada_em FROM matriculas WHERE usuario_id = $1 AND curso_id = $2 AND revogada_em IS NULL',
    [usuario.id, cursoId],
  );
  if (!rows[0]) return null;
  return new Date(new Date(rows[0].criada_em).getTime() + dias * 86_400_000);
}

/** Busca a aula e diz se o usuário pode assisti-la (e, se for o caso, quando o módulo libera). */
export async function acessoAula(banco: Banco, usuario: UsuarioLogado, aulaId: number, agora: Date) {
  const { rows } = await banco.query<AulaComCurso>(
    `SELECT a.id, a.titulo, a.descricao, a.duracao_seg, a.previa, a.modulo_id, m.curso_id, c.publicado, m.liberar_apos_dias
       FROM aulas a JOIN modulos m ON m.id = a.modulo_id JOIN cursos c ON c.id = m.curso_id
      WHERE a.id = $1`,
    [aulaId],
  );
  const aula = rows[0];
  if (!aula) return { aula: null, pode: false, libera_em: null };
  if (usuario.papel !== 'aluno') return { aula, pode: true, libera_em: null };
  // Curso não publicado é invisível para aluno (mesmo com matrícula: está em construção).
  if (!aula.publicado) return { aula: null, pode: false, libera_em: null };
  if (aula.previa) return { aula, pode: true, libera_em: null };
  if (!(await temMatricula(banco, usuario, aula.curso_id, agora))) return { aula, pode: false, libera_em: null };
  const libera = await liberaEm(banco, usuario, aula.curso_id, aula.liberar_apos_dias);
  if (libera && libera > agora) return { aula, pode: false, libera_em: libera };
  return { aula, pode: true, libera_em: null };
}
