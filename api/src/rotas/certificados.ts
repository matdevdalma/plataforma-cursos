import { randomInt } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { temMatricula } from '../acesso.js';
import type { Banco } from '../banco.js';
import { gerarPdf, Pagina } from '../certificado/pdf.js';
import { ErroHttp, naoEncontrado } from '../erros.js';
import { usuarioDe } from '../seguranca/autenticar.js';
import * as v from '../validacao.js';

interface Certificado {
  codigo: string;
  nome_aluno: string;
  curso_titulo: string;
  carga_seg: number;
  emitido_em: Date;
}

/** Código de verificação: 10 letras/números sem os que confundem (0/O, 1/I/L). Ex.: K7QX-M3PA-9D */
function novoCodigo() {
  const letras = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const c = Array.from({ length: 10 }, () => letras[randomInt(letras.length)]).join('');
  return `${c.slice(0, 4)}-${c.slice(4, 8)}-${c.slice(8)}`;
}

const horas = (seg: number) => Math.max(1, Math.ceil(seg / 3600));

/**
 *   GET /cursos/:slug/certificado     PDF (só quem concluiu todas as aulas)
 *   GET /certificados/:codigo         verificação pública (empresa confere se é verdadeiro)
 */
export function rotasCertificados(banco: Banco, op: { agora: () => Date; urlPublica: string }) {
  const r = Router();

  r.get('/cursos/:slug/certificado', async (req, res) => {
    const usuario = usuarioDe(res);
    const agora = op.agora();
    const { rows: cursos } = await banco.query<{ id: number; titulo: string; slug: string }>(
      'SELECT id, titulo, slug FROM cursos WHERE slug = $1 AND publicado',
      [v.slug.parse(req.params.slug)],
    );
    const curso = cursos[0];
    if (!curso) throw naoEncontrado('Curso');
    if (usuario.papel !== 'aluno' || !(await temMatricula(banco, usuario, curso.id, agora))) {
      throw new ErroHttp(403, 'O certificado é para alunos do curso.');
    }
    const { rows: prog } = await banco.query<{ total: number; feitas: number; carga: number }>(
      `SELECT count(*)::int AS total, count(p.concluida_em)::int AS feitas, coalesce(sum(a.duracao_seg), 0)::int AS carga
         FROM aulas a JOIN modulos m ON m.id = a.modulo_id
         LEFT JOIN progresso p ON p.aula_id = a.id AND p.usuario_id = $1
        WHERE m.curso_id = $2`,
      [usuario.id, curso.id],
    );
    const { total = 0, feitas = 0, carga = 0 } = prog[0] ?? {};
    if (total === 0 || feitas < total) {
      throw new ErroHttp(403, `Conclua todas as aulas para receber o certificado (${feitas} de ${total}).`);
    }

    // Emite uma vez só. Pedir de novo devolve o MESMO certificado (mesmo código e data).
    await banco.query(
      `INSERT INTO certificados (codigo, usuario_id, curso_id, nome_aluno, curso_titulo, carga_seg, emitido_em)
       VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (usuario_id, curso_id) DO NOTHING`,
      [novoCodigo(), usuario.id, curso.id, usuario.nome, curso.titulo, carga, agora],
    );
    const { rows } = await banco.query<Certificado>(
      'SELECT codigo, nome_aluno, curso_titulo, carga_seg, emitido_em FROM certificados WHERE usuario_id = $1 AND curso_id = $2',
      [usuario.id, curso.id],
    );
    const { rows: cfg } = await banco.query<{ nome: string; criador: string }>('SELECT nome, criador FROM config');
    const pdf = desenhar(rows[0]!, cfg[0]!, op.urlPublica);
    res
      .type('application/pdf')
      .set('Content-Disposition', `attachment; filename="certificado-${curso.slug}.pdf"`)
      .send(pdf);
  });

  r.get('/certificados/:codigo', async (req, res) => {
    const codigo = z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{2}$/)
      .parse(req.params.codigo);
    const { rows } = await banco.query<Certificado>(
      'SELECT codigo, nome_aluno, curso_titulo, carga_seg, emitido_em FROM certificados WHERE codigo = $1',
      [codigo],
    );
    if (!rows[0]) throw naoEncontrado('Certificado');
    const { rows: cfg } = await banco.query<{ nome: string }>('SELECT nome FROM config');
    const { carga_seg, ...c } = rows[0];
    res.json({ ...c, carga_horas: horas(carga_seg), escola: cfg[0]?.nome });
  });

  return r;
}

/** A4 deitado: papel creme, moldura dupla, um ensō dourado e o código para conferir. */
function desenhar(c: Certificado, cfg: { nome: string; criador: string }, url: string) {
  const p = new Pagina(842, 595);
  const tinta: [number, number, number] = [32, 24, 20];
  const ouro: [number, number, number] = [176, 138, 80];
  const destaque: [number, number, number] = [178, 64, 32];
  const cinza: [number, number, number] = [110, 98, 90];
  p.retangulo(0, 0, 842, 595, { preencher: [250, 245, 236] });
  p.retangulo(22, 22, 798, 551, { contorno: tinta, espessura: 2.2 });
  p.retangulo(31, 31, 780, 533, { contorno: ouro, espessura: 0.8 });
  p.circulo(421, 512, 22, ouro, 2.4);
  p.circulo(421, 512, 15, ouro, 0.6);

  const meio = 421;
  p.texto(cfg.nome.toUpperCase(), meio, 462, { fonte: 'negrito', tamanho: 12, cor: ouro, alinhar: 'centro', espacamento: 3 });
  p.texto('CERTIFICADO DE CONCLUSÃO', meio, 412, { fonte: 'negrito', tamanho: 30, cor: tinta, alinhar: 'centro', espacamento: 1.5 });
  p.texto('Certificamos que', meio, 370, { tamanho: 13, cor: cinza, alinhar: 'centro' });
  p.texto(c.nome_aluno, meio, 322, { fonte: 'negrito', tamanho: 34, cor: destaque, alinhar: 'centro', larguraMax: 700 });
  p.linha(221, 308, 621, 308, ouro, 0.8);
  p.texto('concluiu o curso', meio, 278, { tamanho: 13, cor: cinza, alinhar: 'centro' });
  p.texto(c.curso_titulo, meio, 246, { fonte: 'negrito', tamanho: 20, cor: tinta, alinhar: 'centro', larguraMax: 700 });
  const data = new Date(c.emitido_em).toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'America/Sao_Paulo' });
  const h = horas(c.carga_seg);
  p.texto(`com carga horária de ${h} ${h === 1 ? 'hora' : 'horas'}, em ${data}.`, meio, 216, { tamanho: 12, cor: cinza, alinhar: 'centro' });

  // Assinatura (esquerda) e verificação (direita)
  p.linha(120, 118, 370, 118, tinta, 0.6);
  p.texto(cfg.criador || cfg.nome, 245, 100, { fonte: 'negrito', tamanho: 12, cor: tinta, alinhar: 'centro' });
  p.texto('Criador do curso', 245, 85, { tamanho: 10, cor: cinza, alinhar: 'centro' });
  p.texto('Código de verificação', 597, 128, { tamanho: 9, cor: cinza, alinhar: 'centro' });
  p.texto(c.codigo, 597, 106, { fonte: 'negrito', tamanho: 16, cor: tinta, alinhar: 'centro', espacamento: 1.5 });
  p.texto(`Confira em ${url}/#/certificado/${c.codigo}`, 597, 88, { tamanho: 8, cor: cinza, alinhar: 'centro', larguraMax: 330 });
  return gerarPdf(p, `Certificado: ${c.curso_titulo}`);
}
