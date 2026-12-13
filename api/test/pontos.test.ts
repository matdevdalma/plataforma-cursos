import { describe, expect, it } from 'vitest';
import { diaDe, inicioDoPeriodo, nivelDe } from '../src/pontos.js';
import { DIA, MIN, criarAmbiente } from './ajuda.js';
import { registrarVideo } from '../src/video/publicar.js';

/** Soma dos pontos de um usuário (direto no banco). */
async function pontosDe(amb: Awaited<ReturnType<typeof criarAmbiente>>, email: string) {
  const { rows } = await amb.banco.query<{ n: number }>(
    'SELECT coalesce(sum(pe.pontos), 0)::int AS n FROM pontos_eventos pe JOIN usuarios u ON u.id = pe.usuario_id WHERE u.email = $1',
    [email],
  );
  return rows[0]!.n;
}

describe('regras de tempo', () => {
  it('o dia é o de Brasília e a semana começa na segunda', () => {
    // 02:00 UTC de sexta = 23:00 de quinta em Brasília
    expect(diaDe(new Date('2027-01-15T02:00:00Z'))).toBe('2027-01-14');
    // quinta 14/01/2027 → semana desde segunda 11/01 00:00 de Brasília (03:00 UTC)
    expect(inicioDoPeriodo('semana', new Date('2027-01-14T12:00:00Z')).toISOString()).toBe('2027-01-11T03:00:00.000Z');
    // domingo ainda é da semana que começou na segunda anterior
    expect(inicioDoPeriodo('semana', new Date('2027-01-17T20:00:00Z')).toISOString()).toBe('2027-01-11T03:00:00.000Z');
    expect(inicioDoPeriodo('mes', new Date('2027-02-01T02:00:00Z')).toISOString()).toBe('2027-01-01T03:00:00.000Z');
  });

  it('níveis por faixa de pontos', () => {
    expect(nivelDe(0)).toMatchObject({ numero: 1, nome: 'Aprendiz', proximo: { minimo: 100 } });
    expect(nivelDe(100).nome).toBe('Ajudante de bancada');
    expect(nivelDe(99_999)).toMatchObject({ nome: 'Shokunin', proximo: null });
  });
});

describe('pontos', () => {
  it('aula, módulo e sequência de dias, sem nunca contar duas vezes', async () => {
    const amb = await criarAmbiente();
    const ana = await amb.aluna();
    const email = 'aluna@demo.local';
    const inicial = await pontosDe(amb, email);
    const afiacao = await amb.idAula('Afiação e cuidado com a faca');
    const cortes = await amb.idAula('Cortes para sashimi e niguiri');

    let r = await ana.put(`/api/aulas/${afiacao}/concluida`).send({ concluida: true });
    expect(r.body).toEqual({ concluida: true, pontos: 10 });
    // Desmarcar e marcar de novo não rende de novo.
    await ana.put(`/api/aulas/${afiacao}/concluida`).send({ concluida: false });
    r = await ana.put(`/api/aulas/${afiacao}/concluida`).send({ concluida: true });
    expect(r.body.pontos).toBe(0);

    // No dia seguinte: fecha o módulo "Cortes e facas" (+50) e emenda 2 dias seguidos (+5).
    amb.avancar(DIA);
    r = await ana.put(`/api/aulas/${cortes}/concluida`).send({ concluida: true });
    expect(r.body.pontos).toBe(10 + 50 + 5);
    expect(await pontosDe(amb, email)).toBe(inicial + 75);
  });

  it('aula com vídeo não conclui pelo botão (só assistindo)', async () => {
    const amb = await criarAmbiente();
    const id = await amb.idAula('Hossomaki passo a passo');
    await registrarVideo(amb.banco, id, { pasta: 'aulas/x', chave: Buffer.alloc(16), qualidades: ['360'], duracao: 600 }, amb.agora());
    const ana = await amb.aluna();
    const r = await ana.put(`/api/aulas/${id}/concluida`).send({ concluida: true });
    expect(r.status).toBe(409);
  });

  it('a equipe não pontua; comentário tem teto por dia', async () => {
    const amb = await criarAmbiente();
    const chef = await amb.admin();
    const aula = await amb.idAula('O arroz perfeito (shari)');
    const c = await chef.post(`/api/aulas/${aula}/comentarios`).send({ texto: 'Sou a equipe' });
    expect(c.body.pontos).toBe(0);

    const ana = await amb.aluna();
    const ganhos: number[] = [];
    for (let i = 0; i < 12; i++) {
      amb.avancar(MIN); // respeita o ritmo de 5 por minuto
      const r = await ana.post(`/api/aulas/${aula}/comentarios`).send({ texto: `Comentário ${i}` });
      expect(r.status).toBe(201);
      ganhos.push(r.body.pontos);
    }
    expect(ganhos.filter((p) => p === 2)).toHaveLength(10);
    expect(ganhos.slice(10)).toEqual([0, 0]);
  });

  it('ranking: semana × geral, minha posição e a equipe fora', async () => {
    const amb = await criarAmbiente();
    const ana = await amb.aluna();
    const geral = await ana.get('/api/ranking?periodo=geral');
    expect(geral.status).toBe(200);
    // A Carla (turma de demonstração) fez o curso inteiro: lidera o geral.
    expect(geral.body.lista[0]).toMatchObject({ posicao: 1, nome: 'Carla M.' });
    expect(geral.body.lista.some((l: { nome: string }) => l.nome.startsWith('Chef'))).toBe(false);
    expect(geral.body.eu).toMatchObject({ eu: true, nome: 'Ana S.' });

    // Na semana, quem estudou nos últimos dias sobe.
    const semana = await ana.get('/api/ranking?periodo=semana');
    expect(semana.body.lista[0].nome).not.toBe('Carla M.');
    const pontosSemana = semana.body.lista.reduce((s: number, l: { pontos: number }) => s + l.pontos, 0);
    const pontosGeral = geral.body.lista.reduce((s: number, l: { pontos: number }) => s + l.pontos, 0);
    expect(pontosSemana).toBeLessThan(pontosGeral);
  });

  it('perfil: nível, conquistas e histórico só no próprio', async () => {
    const amb = await criarAmbiente();
    const ana = await amb.aluna();
    const meu = await ana.get('/api/perfil');
    expect(meu.body.nome).toBe('Ana Souza');
    expect(meu.body.historico.length).toBeGreaterThan(0);
    const conquista = (p: { conquistas: { id: string; obtida: boolean }[] }, id: string) => p.conquistas.find((c) => c.id === id)?.obtida;
    expect(conquista(meu.body, 'primeira-aula')).toBe(true);
    expect(conquista(meu.body, 'modulo')).toBe(true);
    expect(conquista(meu.body, 'curso')).toBe(false);

    const { rows } = await amb.banco.query<{ id: number }>(`SELECT id FROM usuarios WHERE nome = 'Carla Menezes'`);
    const outro = await ana.get(`/api/perfil/${rows[0]!.id}`);
    expect(outro.body.nome).toBe('Carla M.');
    expect(outro.body.historico).toBeUndefined();
    expect(conquista(outro.body, 'curso')).toBe(true);
    expect(outro.body.posicao_geral).toBe(1);
  });
});
