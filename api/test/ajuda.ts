import request from 'supertest';
import { criarApp, type OpcoesApp } from '../src/app.js';
import type { Banco } from '../src/banco.js';
import { bancoMemoria } from '../src/banco-memoria.js';
import { cadastrarDemo, DEMO } from '../src/demo.js';
import { correioMemoria } from '../src/email.js';
import { migrar } from '../src/migrar.js';

/** Relógio dos testes: começa numa quinta, 14/01/2027 12:00 UTC, e só anda quando o teste manda. */
export const INICIO = new Date('2027-01-14T12:00:00Z');

/** Senha "forte" no formato, mas que o checador falso diz ter vazado. */
export const SENHA_VAZADA = 'Cavalo-Bateria-Grampo-1';
export { DEMO };

export async function criarAmbiente(op: Partial<OpcoesApp> = {}) {
  const banco: Banco = await bancoMemoria();
  await migrar(banco, () => {});
  await cadastrarDemo(banco, INICIO);
  let agora = INICIO;
  const correio = correioMemoria();
  const app = criarApp(banco, {
    agora: () => agora,
    correio,
    checarVazada: async (s) => (s === SENHA_VAZADA ? 12345 : 0),
    pastaSite: '/nao-existe',
    ...op,
  });

  /** Um "navegador": guarda o cookie entre as requisições. */
  const navegador = () => request.agent(app);

  async function logado(email: string, senha: string) {
    const n = navegador();
    const r = await n.post('/api/auth/login').send({ email, senha });
    if (r.status !== 200) throw new Error(`login de ${email} falhou: ${r.status} ${JSON.stringify(r.body)}`);
    return n;
  }

  async function idAula(titulo: string) {
    const { rows } = await banco.query<{ id: number }>('SELECT id FROM aulas WHERE titulo = $1', [titulo]);
    if (!rows[0]) throw new Error(`aula ${titulo} não existe`);
    return rows[0].id;
  }

  return {
    banco,
    app,
    correio,
    navegador,
    logado,
    idAula,
    admin: () => logado(DEMO.admin.email, DEMO.admin.senha),
    aluna: () => logado(DEMO.aluno.email, DEMO.aluno.senha),
    visitante: () => logado(DEMO.visitante.email, DEMO.visitante.senha),
    /** Faz o relógio andar. */
    avancar(ms: number) {
      agora = new Date(agora.getTime() + ms);
    },
    agora: () => agora,
  };
}

export const MIN = 60_000;
export const DIA = 24 * 60 * MIN;
