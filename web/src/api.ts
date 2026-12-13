import type {
  Aluno, Aula, Config, Reproducao, Curso, CursoAdmin, CursoArvore, CursoResumo, Material, ModuloAdmin, AulaAdmin, Sessao, Usuario,
} from './tipos';

/**
 * Toda conversa com a API passa por aqui.
 * O site e a API ficam na MESMA origem (em produção a API serve o site; em desenvolvimento o
 * Vite repassa /api). Por isso o cookie de sessão vai sozinho em cada pedido: o site nunca
 * vê nem guarda o token (ele é httpOnly).
 */
export class ErroApi extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly problemas: string[] = [],
    public readonly dados: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

let aoPerderSessao: () => void = () => {};
/** A sessão (sessao.tsx) diz o que fazer quando a API responder 401 (sessão caiu). */
export const quandoPerderSessao = (fn: () => void) => {
  aoPerderSessao = fn;
};

async function pedir<T>(metodo: string, caminho: string, corpo?: unknown): Promise<T> {
  let resposta: Response;
  try {
    resposta = await fetch(`/api${caminho}`, {
      method: metodo,
      credentials: 'same-origin',
      headers: corpo === undefined ? {} : { 'Content-Type': 'application/json' },
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
    });
  } catch {
    throw new ErroApi(0, 'Sem conexão com o servidor. Confira a internet.');
  }
  if (resposta.status === 204) return undefined as T;
  // A API sempre responde JSON. Se veio outra coisa (ex.: página HTML de "servidor acordando"
  // ou de erro do proxy), não dá para confiar no conteúdo: vira erro, nunca "dados vazios".
  const dados = await resposta.json().catch(() => null);
  if (dados === null) throw new ErroApi(resposta.status, 'O servidor não respondeu direito. Tente de novo em instantes.');
  if (resposta.status === 401 && caminho !== '/auth/eu' && caminho !== '/auth/login') aoPerderSessao();
  if (!resposta.ok) {
    const problemas = dados.problemas ?? dados.detalhes?.map((d: { mensagem: string }) => d.mensagem) ?? [];
    throw new ErroApi(resposta.status, dados.erro ?? 'Algo deu errado', problemas, dados);
  }
  return dados as T;
}

export const api = {
  // conta
  eu: () => pedir<Usuario>('GET', '/auth/eu'),
  entrar: (email: string, senha: string) => pedir<void>('POST', '/auth/login', { email, senha }),
  cadastrar: (nome: string, email: string, senha: string) => pedir<void>('POST', '/auth/cadastro', { nome, email, senha }),
  sair: () => pedir<void>('POST', '/auth/sair'),
  esqueci: (email: string) => pedir<{ mensagem: string }>('POST', '/auth/esqueci', { email }),
  redefinir: (token: string, senha: string) => pedir<void>('POST', '/auth/redefinir', { token, senha }),
  trocarSenha: (atual: string, nova: string) => pedir<void>('POST', '/auth/senha', { atual, nova }),
  sessoes: () => pedir<Sessao[]>('GET', '/auth/sessoes'),
  encerrarSessao: (id: number) => pedir<void>('DELETE', `/auth/sessoes/${id}`),
  sairDosOutros: () => pedir<void>('POST', '/auth/sair-dos-outros'),

  // aluno
  config: () => pedir<Config>('GET', '/config'),
  cursos: () => pedir<CursoResumo[]>('GET', '/cursos'),
  curso: (slug: string) => pedir<Curso>('GET', `/cursos/${slug}`),
  aula: (id: number) => pedir<Aula>('GET', `/aulas/${id}`),
  marcarConcluida: (id: number, concluida: boolean) => pedir<void>('PUT', `/aulas/${id}/concluida`, { concluida }),

  // player
  iniciarReproducao: (aulaId: number) => pedir<Reproducao>('POST', `/aulas/${aulaId}/reproducao`),
  sinal: (token: string, posicao: number, tocando: boolean) =>
    pedir<{ ativa: boolean; concluida?: boolean; motivo?: string }>('POST', `/reproducoes/${token}/sinal`, { posicao, tocando }),
  /** Ao sair da página: keepalive deixa o pedido terminar mesmo com a aba fechando. */
  encerrarReproducao: (token: string) =>
    void fetch(`/api/reproducoes/${token}/encerrar`, { method: 'POST', credentials: 'same-origin', keepalive: true }).catch(() => {}),

  // criador
  admin: {
    salvarConfig: (c: Partial<Config>) => pedir<Config>('PATCH', '/admin/config', c),
    cursos: () => pedir<CursoAdmin[]>('GET', '/admin/cursos'),
    curso: (id: number) => pedir<CursoArvore>('GET', `/admin/cursos/${id}`),
    criarCurso: (c: Partial<CursoAdmin>) => pedir<CursoAdmin>('POST', '/admin/cursos', c),
    salvarCurso: (id: number, c: Partial<CursoAdmin>) => pedir<CursoAdmin>('PATCH', `/admin/cursos/${id}`, c),
    apagarCurso: (id: number) => pedir<void>('DELETE', `/admin/cursos/${id}`),
    ordem: (id: number, modulos: { id: number; aulas: number[] }[]) => pedir<void>('PUT', `/admin/cursos/${id}/ordem`, { modulos }),
    criarModulo: (cursoId: number, titulo: string) => pedir<ModuloAdmin>('POST', `/admin/cursos/${cursoId}/modulos`, { titulo }),
    salvarModulo: (id: number, titulo: string) => pedir<ModuloAdmin>('PATCH', `/admin/modulos/${id}`, { titulo }),
    apagarModulo: (id: number) => pedir<void>('DELETE', `/admin/modulos/${id}`),
    criarAula: (moduloId: number, a: Partial<AulaAdmin>) => pedir<AulaAdmin>('POST', `/admin/modulos/${moduloId}/aulas`, a),
    salvarAula: (id: number, a: Partial<AulaAdmin>) => pedir<AulaAdmin>('PATCH', `/admin/aulas/${id}`, a),
    apagarAula: (id: number) => pedir<void>('DELETE', `/admin/aulas/${id}`),
    criarMaterial: (aulaId: number, titulo: string, url: string) =>
      pedir<Material>('POST', `/admin/aulas/${aulaId}/materiais`, { titulo, url }),
    apagarMaterial: (id: number) => pedir<void>('DELETE', `/admin/materiais/${id}`),
    alunos: (busca: string) => pedir<Aluno[]>('GET', `/admin/alunos?busca=${encodeURIComponent(busca)}`),
    matricular: (email: string, curso_id: number, valida_ate: string | null) =>
      pedir<void>('POST', '/admin/matriculas', { email, curso_id, valida_ate }),
    revogar: (id: number) => pedir<void>('DELETE', `/admin/matriculas/${id}`),
    usuario: (id: number, d: { papel?: string; bloqueado?: boolean }) => pedir<void>('PATCH', `/admin/usuarios/${id}`, d),
  },
};
