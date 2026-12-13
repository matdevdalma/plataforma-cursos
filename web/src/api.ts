import type {
  Aluno, Anotacao, Aula, AvaliacaoAula, AvaliacaoCurso, Categoria, ComentarioRaiz, Config, Denuncia, Perfil, Periodo, Post,
  PostCompleto, Ranking, Reproducao, Curso, CursoAdmin, CursoArvore, CursoResumo, Material, ModuloAdmin, AulaAdmin, Sessao, Usuario,
  CertificadoPublico, Cupom, MeuPedido, PagamentoSimulado, PaginaVenda, PainelCriador, PedidoPublico, PerguntaAdmin, Preco, Quiz,
  RelatorioVendas, ResultadoQuiz,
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
  const binario = corpo instanceof Blob;
  try {
    resposta = await fetch(`/api${caminho}`, {
      method: metodo,
      credentials: 'same-origin',
      headers: corpo === undefined ? {} : { 'Content-Type': binario ? corpo.type : 'application/json' },
      body: corpo === undefined ? undefined : binario ? corpo : JSON.stringify(corpo),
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
  marcarConcluida: (id: number, concluida: boolean) => pedir<{ concluida: boolean; pontos: number }>('PUT', `/aulas/${id}/concluida`, { concluida }),

  // comentários (aula ou post da comunidade)
  comentarios: (aulaId: number) => pedir<ComentarioRaiz[]>('GET', `/aulas/${aulaId}/comentarios`),
  comentar: (alvo: Alvo, texto: string, pai_id?: number) =>
    pedir<{ id: number; pontos: number }>('POST', `${caminhoAlvo(alvo)}/comentarios`, { texto, pai_id }),
  curtirComentario: (id: number, curtir: boolean) => pedir<{ curti: boolean; curtidas: number }>('PUT', `/comentarios/${id}/curtida`, { curtir }),
  marcarUtil: (id: number, util: boolean) => pedir<void>('PUT', `/comentarios/${id}/util`, { util }),
  denunciarComentario: (id: number, motivo: string) => pedir<void>('POST', `/comentarios/${id}/denuncia`, { motivo }),
  apagarComentario: (id: number) => pedir<void>('DELETE', `/comentarios/${id}`),

  // anotações e avaliações
  anotacoes: (aulaId: number) => pedir<Anotacao[]>('GET', `/aulas/${aulaId}/anotacoes`),
  anotar: (aulaId: number, segundo: number, texto: string) => pedir<Anotacao>('POST', `/aulas/${aulaId}/anotacoes`, { segundo, texto }),
  apagarAnotacao: (id: number) => pedir<void>('DELETE', `/anotacoes/${id}`),
  avaliarAula: (aulaId: number, estrelas: number) => pedir<AvaliacaoAula & { pontos: number }>('PUT', `/aulas/${aulaId}/avaliacao`, { estrelas }),
  avaliarCurso: (slug: string, estrelas: number, depoimento: string) =>
    pedir<AvaliacaoCurso & { pontos: number }>('PUT', `/cursos/${slug}/avaliacao`, { estrelas, depoimento }),

  // comunidade
  posts: (categoria: Categoria | '', antes?: number) =>
    pedir<{ posts: Post[]; mais: number | null }>('GET', `/comunidade/posts?categoria=${categoria}${antes ? `&antes=${antes}` : ''}`),
  post: (id: number) => pedir<PostCompleto>('GET', `/comunidade/posts/${id}`),
  enviarFoto: (foto: Blob) => pedir<{ foto: string; url: string }>('POST', '/comunidade/fotos', foto),
  publicar: (categoria: Categoria, texto: string, foto: string | null) =>
    pedir<{ id: number; pontos: number }>('POST', '/comunidade/posts', { categoria, texto, foto }),
  curtirPost: (id: number, curtir: boolean) => pedir<{ curti: boolean; curtidas: number }>('PUT', `/comunidade/posts/${id}/curtida`, { curtir }),
  fixarPost: (id: number, fixado: boolean) => pedir<void>('PUT', `/comunidade/posts/${id}/fixado`, { fixado }),
  denunciarPost: (id: number, motivo: string) => pedir<void>('POST', `/comunidade/posts/${id}/denuncia`, { motivo }),
  apagarPost: (id: number) => pedir<void>('DELETE', `/comunidade/posts/${id}`),

  // ranking e perfil
  ranking: (periodo: Periodo) => pedir<Ranking>('GET', `/ranking?periodo=${periodo}`),
  perfil: (id?: number) => pedir<Perfil>('GET', id ? `/perfil/${id}` : '/perfil'),

  // moderação (equipe)
  denuncias: () => pedir<Denuncia[]>('GET', '/moderacao/denuncias'),
  decidir: (tipo: 'comentario' | 'post', id: number, decisao: 'remover' | 'manter') =>
    pedir<void>('POST', '/moderacao/decisao', { tipo, id, decisao }),
  ocultarDepoimento: (curso_id: number, usuario_id: number, oculto: boolean) =>
    pedir<void>('PUT', '/moderacao/depoimentos', { curso_id, usuario_id, oculto }),

  // player
  iniciarReproducao: (aulaId: number) => pedir<Reproducao>('POST', `/aulas/${aulaId}/reproducao`),
  sinal: (token: string, posicao: number, tocando: boolean) =>
    pedir<{ ativa: boolean; concluida?: boolean; pontos?: number; motivo?: string }>('POST', `/reproducoes/${token}/sinal`, { posicao, tocando }),
  /** Ao sair da página: keepalive deixa o pedido terminar mesmo com a aba fechando. */
  encerrarReproducao: (token: string) =>
    void fetch(`/api/reproducoes/${token}/encerrar`, { method: 'POST', credentials: 'same-origin', keepalive: true }).catch(() => {}),

  // venda (abertas, sem login)
  venda: (slug: string) => pedir<PaginaVenda>('GET', `/vendas/${slug}`),
  validarCupom: (curso: string, cupom: string) => pedir<Preco>('POST', '/cupons/validar', { curso, cupom }),
  checkout: (d: { curso: string; nome?: string; email?: string; cupom?: string; aceite: true }) =>
    pedir<{ codigo: string; url: string }>('POST', '/checkout', d),
  pedido: (codigo: string) => pedir<PedidoPublico>('GET', `/pedidos/${codigo}`),
  pagamentoSimulado: (codigo: string) => pedir<PagamentoSimulado>('GET', `/pagamentos/simulado/${codigo}`),
  pagarSimulado: (codigo: string, resultado: 'pix' | 'cartao' | 'recusado') =>
    pedir<{ resultado: string }>('POST', `/pagamentos/simulado/${codigo}`, { resultado }),
  certificado: (codigo: string) => pedir<CertificadoPublico>('GET', `/certificados/${encodeURIComponent(codigo)}`),

  // compras, quiz e LGPD (logado)
  meusPedidos: () => pedir<MeuPedido[]>('GET', '/meus-pedidos'),
  pedirReembolso: (codigo: string, motivo: string) => pedir<void>('POST', `/meus-pedidos/${codigo}/reembolso`, { motivo }),
  quiz: (moduloId: number) => pedir<Quiz>('GET', `/modulos/${moduloId}/quiz`),
  responderQuiz: (moduloId: number, respostas: number[]) => pedir<ResultadoQuiz>('POST', `/modulos/${moduloId}/quiz`, { respostas }),
  excluirConta: (senha: string) => pedir<void>('POST', '/conta/excluir', { senha }),

  // criador
  admin: {
    painel: (curso?: number) => pedir<PainelCriador>('GET', `/admin/painel${curso ? `?curso=${curso}` : ''}`),
    vendas: (dias: number) => pedir<RelatorioVendas>('GET', `/admin/vendas?dias=${dias}`),
    reembolsar: (codigo: string, motivo: string) => pedir<void>('POST', `/admin/pedidos/${codigo}/reembolso`, { motivo }),
    cupons: () => pedir<Cupom[]>('GET', '/admin/cupons'),
    criarCupom: (c: Pick<Cupom, 'codigo' | 'tipo' | 'valor' | 'curso_id' | 'valido_ate' | 'max_usos'>) => pedir<Cupom>('POST', '/admin/cupons', c),
    ativarCupom: (id: number, ativo: boolean) => pedir<Cupom>('PATCH', `/admin/cupons/${id}`, { ativo }),
    quiz: (moduloId: number) => pedir<PerguntaAdmin[]>('GET', `/admin/modulos/${moduloId}/quiz`),
    salvarQuiz: (moduloId: number, perguntas: PerguntaAdmin[]) =>
      pedir<{ perguntas: number }>('PUT', `/admin/modulos/${moduloId}/quiz`, { perguntas }),
    salvarConfig: (c: Partial<Config>) => pedir<Config>('PATCH', '/admin/config', c),
    cursos: () => pedir<CursoAdmin[]>('GET', '/admin/cursos'),
    curso: (id: number) => pedir<CursoArvore>('GET', `/admin/cursos/${id}`),
    criarCurso: (c: Partial<CursoAdmin>) => pedir<CursoAdmin>('POST', '/admin/cursos', c),
    salvarCurso: (id: number, c: Partial<CursoAdmin>) => pedir<CursoAdmin>('PATCH', `/admin/cursos/${id}`, c),
    apagarCurso: (id: number) => pedir<void>('DELETE', `/admin/cursos/${id}`),
    ordem: (id: number, modulos: { id: number; aulas: number[] }[]) => pedir<void>('PUT', `/admin/cursos/${id}/ordem`, { modulos }),
    criarModulo: (cursoId: number, titulo: string) => pedir<ModuloAdmin>('POST', `/admin/cursos/${cursoId}/modulos`, { titulo }),
    salvarModulo: (id: number, m: Partial<Pick<ModuloAdmin, 'titulo' | 'liberar_apos_dias'>>) => pedir<ModuloAdmin>('PATCH', `/admin/modulos/${id}`, m),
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

/** Onde fica um comentário: numa aula ou num post da comunidade. */
export type Alvo = { aula: number } | { post: number };
const caminhoAlvo = (a: Alvo) => ('aula' in a ? `/aulas/${a.aula}` : `/comunidade/posts/${a.post}`);
