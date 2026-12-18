import { useEffect, useRef } from 'react';

/**
 * Pop-up de confirmação no visual do site (no lugar do confirm() cinza do navegador).
 * Usa o <dialog> nativo: showModal() já prende o foco dentro dele, escurece o fundo
 * e fecha com Esc, sem biblioteca.
 */
export function Confirmar({
  aberto,
  titulo,
  texto,
  confirmar,
  cancelar = 'Cancelar',
  aoConfirmar,
  aoFechar,
}: {
  aberto: boolean;
  titulo: string;
  texto?: string;
  confirmar: string;
  cancelar?: string;
  aoConfirmar: () => void;
  aoFechar: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (aberto && !d.open) d.showModal();
    if (!aberto && d.open) d.close();
  }, [aberto]);

  return (
    <dialog
      ref={ref}
      className="confirmar"
      aria-labelledby="confirmar-titulo"
      onClose={aoFechar}
      // Clique no fundo escuro (fora da caixa) também cancela.
      onClick={(e) => e.target === e.currentTarget && aoFechar()}
    >
      <div className="confirmar-caixa">
        <h2 id="confirmar-titulo">{titulo}</h2>
        {texto && <p>{texto}</p>}
        <div className="confirmar-botoes">
          {/* O foco começa em "Cancelar": Enter sem querer não confirma. */}
          <button className="botao" autoFocus onClick={aoFechar}>
            {cancelar}
          </button>
          <button className="botao botao-cheio" onClick={aoConfirmar}>
            {confirmar}
          </button>
        </div>
      </div>
    </dialog>
  );
}
