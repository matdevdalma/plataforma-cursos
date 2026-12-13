import { useId, useState, type InputHTMLAttributes, type ReactNode } from 'react';

/** Campo com rótulo. type="password" ganha o botão de mostrar/ocultar. */
export function Campo({ rotulo, extra, ...props }: InputHTMLAttributes<HTMLInputElement> & { rotulo: string; extra?: ReactNode }) {
  const id = useId();
  const [ver, setVer] = useState(false);
  const senha = props.type === 'password';
  return (
    <div className="campo">
      <label htmlFor={id}>{rotulo}</label>
      <div className="campo-caixa">
        <input id={id} {...props} type={senha && ver ? 'text' : props.type} />
        {senha && (
          <button type="button" className="campo-ver" onClick={() => setVer((v) => !v)} aria-label={ver ? 'Ocultar senha' : 'Mostrar senha'}>
            {ver ? 'ocultar' : 'mostrar'}
          </button>
        )}
      </div>
      {extra}
    </div>
  );
}

/** Erro da API: a mensagem principal e, se houver, a lista (ex.: o que falta na senha). */
export function MensagemErro({ erro }: { erro: { mensagem: string; problemas: string[] } | null }) {
  if (!erro) return null;
  return (
    <div className="erro" role="alert">
      <strong>{erro.mensagem}</strong>
      {erro.problemas.length > 0 && (
        <ul>
          {erro.problemas.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
