/**
 * Gerador de PDF mínimo, escrito à mão (sem biblioteca): uma página, texto e formas.
 * Usa as fontes que TODO leitor de PDF já tem (Helvetica e Helvetica-Bold), com a
 * codificação WinAnsi, que cobre os acentos do português.
 *
 * Um PDF é texto: objetos numerados (catálogo → páginas → página → conteúdo) e, no fim,
 * uma tabela (xref) com a posição em bytes de cada objeto.
 */

// Larguras dos caracteres 32..126 (em milésimos do tamanho da fonte), das métricas oficiais (AFM).
const LARGURAS = {
  normal: [
    278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556,
    278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667,
    611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833,
    556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
  ],
  negrito: [
    278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556,
    333, 333, 584, 584, 584, 611, 975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667,
    611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556, 333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889,
    611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584,
  ],
};
// Fora da faixa ASCII: o que o WinAnsi tem além do Latin-1.
const EXTRAS: Record<string, [number, number]> = { '—': [0x97, 1000], '–': [0x96, 556], '“': [0x93, 333], '”': [0x94, 333], '’': [0x92, 222], '•': [0x95, 350] };

export type Fonte = keyof typeof LARGURAS;

/** Texto → bytes WinAnsi (acentos do Latin-1 já são iguais) e largura em pontos. */
function codificar(texto: string, fonte: Fonte, tamanho: number) {
  const bytes: number[] = [];
  let largura = 0;
  for (const ch of texto.normalize('NFC')) {
    const extra = EXTRAS[ch];
    const cod = ch.charCodeAt(0);
    if (extra) {
      bytes.push(extra[0]);
      largura += extra[1];
    } else if (cod >= 32 && cod <= 126) {
      bytes.push(cod);
      largura += LARGURAS[fonte][cod - 32]!;
    } else if (cod >= 0xa0 && cod <= 0xff) {
      bytes.push(cod);
      // Letra acentuada tem a largura da letra sem acento (é assim na Helvetica).
      const base = ch.normalize('NFD')[0]!.charCodeAt(0);
      largura += base >= 32 && base <= 126 ? LARGURAS[fonte][base - 32]! : 556;
    } else {
      bytes.push(0x3f); // "?" para o que a fonte não tem (emoji etc.)
      largura += 556;
    }
  }
  // Dentro de ( ) no PDF, \ ( e ) precisam de escape.
  const literal = bytes.map((b) => (b === 0x5c || b === 0x28 || b === 0x29 ? `\\${String.fromCharCode(b)}` : String.fromCharCode(b))).join('');
  return { literal, largura: (largura * tamanho) / 1000 };
}

type Cor = [number, number, number];
const cor = ([r, g, b]: Cor) => `${(r / 255).toFixed(3)} ${(g / 255).toFixed(3)} ${(b / 255).toFixed(3)}`;

export class Pagina {
  private ops: string[] = [];
  constructor(
    readonly largura: number,
    readonly altura: number,
  ) {}

  retangulo(x: number, y: number, l: number, a: number, op: { preencher?: Cor; contorno?: Cor; espessura?: number }) {
    if (op.preencher) this.ops.push(`${cor(op.preencher)} rg ${x} ${y} ${l} ${a} re f`);
    if (op.contorno) this.ops.push(`${op.espessura ?? 1} w ${cor(op.contorno)} RG ${x} ${y} ${l} ${a} re S`);
  }

  linha(x1: number, y1: number, x2: number, y2: number, c: Cor, espessura = 1) {
    this.ops.push(`${espessura} w ${cor(c)} RG ${x1} ${y1} m ${x2} ${y2} l S`);
  }

  /** Círculo aproximado por 4 curvas de Bézier. */
  circulo(cx: number, cy: number, r: number, c: Cor, espessura = 1) {
    const k = 0.5523 * r;
    this.ops.push(
      `${espessura} w ${cor(c)} RG ${cx + r} ${cy} m ` +
        `${cx + r} ${cy + k} ${cx + k} ${cy + r} ${cx} ${cy + r} c ${cx - k} ${cy + r} ${cx - r} ${cy + k} ${cx - r} ${cy} c ` +
        `${cx - r} ${cy - k} ${cx - k} ${cy - r} ${cx} ${cy - r} c ${cx + k} ${cy - r} ${cx + r} ${cy - k} ${cx + r} ${cy} c S`,
    );
  }

  /** Texto; alinhar "centro" centraliza em x. Diminui a fonte sozinho se não couber em larguraMax. */
  texto(t: string, x: number, y: number, op: { fonte?: Fonte; tamanho: number; cor?: Cor; alinhar?: 'esquerda' | 'centro'; larguraMax?: number; espacamento?: number }) {
    const fonte = op.fonte ?? 'normal';
    let tamanho = op.tamanho;
    let c = codificar(t, fonte, tamanho);
    while (op.larguraMax && c.largura > op.larguraMax && tamanho > 8) {
      tamanho -= 1;
      c = codificar(t, fonte, tamanho);
    }
    const esp = op.espacamento ?? 0;
    const larguraTotal = c.largura + esp * Math.max(0, [...t].length - 1);
    const x0 = op.alinhar === 'centro' ? x - larguraTotal / 2 : x;
    this.ops.push(
      `BT /${fonte === 'negrito' ? 'F2' : 'F1'} ${tamanho} Tf ${esp} Tc ${cor(op.cor ?? [0, 0, 0])} rg ${x0.toFixed(2)} ${y.toFixed(2)} Td (${c.literal}) Tj ET`,
    );
  }

  conteudo() {
    return this.ops.join('\n');
  }
}

/** Monta o arquivo PDF (uma página). */
export function gerarPdf(pagina: Pagina, titulo: string): Buffer {
  const conteudo = Buffer.from(pagina.conteudo(), 'latin1');
  const objetos = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pagina.largura} ${pagina.altura}] /Contents 4 0 R ` +
      '/Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >>',
    `<< /Length ${conteudo.length} >>\nstream\n${conteudo.toString('latin1')}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
    `<< /Title (${codificar(titulo, 'normal', 1).literal}) /Producer (Plataforma de cursos) >>`,
  ];
  let pdf = '%PDF-1.4\n%\xe2\xe3\xcf\xd3\n';
  const posicoes: number[] = [];
  objetos.forEach((o, i) => {
    posicoes.push(Buffer.byteLength(pdf, 'latin1'));
    pdf += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = Buffer.byteLength(pdf, 'latin1');
  pdf += `xref\n0 ${objetos.length + 1}\n0000000000 65535 f \n`;
  for (const p of posicoes) pdf += `${String(p).padStart(10, '0')} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objetos.length + 1} /Root 1 0 R /Info ${objetos.length} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, 'latin1');
}
