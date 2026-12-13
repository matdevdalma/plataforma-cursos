import { useState } from 'react';
import type { Autor } from '../tipos';

/**
 * Peças pequenas da parte social: avatar, nome com selo, estrelas e o menu de denúncia.
 */

/** Avatar com as iniciais. A cor sai do id (cada pessoa tem sempre a mesma), em tons quentes. */
export function Avatar({ autor, tamanho = 36 }: { autor: Pick<Autor, 'id' | 'nome' | 'equipe'> | null; tamanho?: number }) {
  if (!autor) return <span className="avatar avatar-vazio" style={{ width: tamanho, height: tamanho }} aria-hidden="true" />;
  const iniciais = autor.nome
    .replace(/\.$/, '')
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join('');
  const tom = (autor.id * 47) % 60; // 0–60: vermelho → laranja → dourado
  return (
    <span
      className={`avatar${autor.equipe ? ' avatar-equipe' : ''}`}
      style={{ width: tamanho, height: tamanho, fontSize: tamanho * 0.38, ['--tom' as string]: tom }}
      aria-hidden="true"
    >
      {iniciais}
    </span>
  );
}

export function NomeAutor({ autor }: { autor: Autor }) {
  return (
    <span className="autor">
      <a href={`#/perfil/${autor.id}`} className="autor-nome">
        {autor.nome}
      </a>
      {autor.equipe ? <span className="selo selo-equipe">Equipe</span> : autor.nivel && <span className="selo">{autor.nivel}</span>}
    </span>
  );
}

/** Estrelas só para mostrar (aceita meia estrela: 4,5). */
export function Estrelas({ valor, tamanho = 16 }: { valor: number; tamanho?: number }) {
  return (
    <span className="estrelas" style={{ fontSize: tamanho, ['--valor' as string]: valor / 5 }} role="img" aria-label={`${valor.toLocaleString('pt-BR')} de 5 estrelas`}>
      ★★★★★
    </span>
  );
}

/** Escolher a nota: passa o mouse para pré-visualizar, clica para dar. */
export function EscolherEstrelas({ valor, aoEscolher, desabilitado }: { valor: number | null; aoEscolher: (n: number) => void; desabilitado?: boolean }) {
  const [sobre, setSobre] = useState(0);
  const mostrado = sobre || valor || 0;
  return (
    <div className="escolher-estrelas" role="radiogroup" aria-label="Sua nota" onPointerLeave={() => setSobre(0)}>
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          role="radio"
          aria-checked={valor === n}
          aria-label={`${n} estrela${n > 1 ? 's' : ''}`}
          className={n <= mostrado ? 'acesa' : ''}
          disabled={desabilitado}
          onPointerEnter={() => setSobre(n)}
          onClick={() => aoEscolher(n)}
        >
          ★
        </button>
      ))}
    </div>
  );
}

const MOTIVOS = ['Spam ou propaganda', 'Ofensivo ou desrespeitoso', 'Fora do assunto', 'Golpe ou link suspeito'];

/** "Denunciar" vira uma lista de motivos ali mesmo (sem janela do navegador). */
export function Denunciar({ aoDenunciar, feito }: { aoDenunciar: (motivo: string) => Promise<void>; feito: boolean }) {
  const [aberto, setAberto] = useState(false);
  const [enviado, setEnviado] = useState(feito);
  if (enviado) return <span className="acao-feita">Denunciado</span>;
  if (!aberto) {
    return (
      <button className="acao" onClick={() => setAberto(true)}>
        Denunciar
      </button>
    );
  }
  return (
    <span className="motivos">
      {MOTIVOS.map((m) => (
        <button
          key={m}
          className="acao"
          onClick={() =>
            void aoDenunciar(m).then(() => {
              setEnviado(true);
              setAberto(false);
            })
          }
        >
          {m}
        </button>
      ))}
      <button className="acao" onClick={() => setAberto(false)}>
        Cancelar
      </button>
    </span>
  );
}
