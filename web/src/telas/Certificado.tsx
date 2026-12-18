import { useState, type FormEvent } from 'react';
import { api } from '../api';
import { ir } from '../rota';
import type { CertificadoPublico } from '../tipos';
import { useCarregar } from '../usar-carregar';

/**
 * #/certificado/:codigo: verificação pública. Quem recebe o certificado (um empregador, por
 * exemplo) digita o código impresso no PDF e confere se é verdadeiro.
 */
export function VerificarCertificado({ codigo }: { codigo?: string }) {
  const [digitado, setDigitado] = useState(codigo ?? '');
  const { dados, erro, carregando } = useCarregar<CertificadoPublico | null>(
    () => (codigo ? api.certificado(codigo) : Promise.resolve(null)),
    [codigo],
  );

  function buscar(e: FormEvent) {
    e.preventDefault();
    ir(`/certificado/${digitado.trim().toUpperCase()}`);
  }

  return (
    <main className="pagina pagina-estreita">
      <h1 className="revelar">Verificar certificado</h1>
      <form className="linha-form revelar" onSubmit={buscar}>
        <div className="campo">
          <label htmlFor="codigo-cert">Código (está no rodapé do certificado)</label>
          <input
            id="codigo-cert"
            placeholder="ABCD-EFGH-12"
            required
            value={digitado}
            onChange={(e) => setDigitado(e.target.value.toUpperCase())}
          />
        </div>
        <button className="botao botao-cheio">Verificar</button>
      </form>

      {codigo && !carregando && (
        dados ? (
          <section className="certificado-ok painel revelar" role="status">
            <span className="certificado-selo" aria-hidden="true">✓</span>
            <h2>Certificado válido</h2>
            <p>
              <strong>{dados.nome_aluno}</strong> concluiu o curso <strong>{dados.curso_titulo}</strong> ({dados.carga_horas} h), da
              escola {dados.escola}, em {new Date(dados.emitido_em).toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' })}.
            </p>
            <small>Código {dados.codigo}</small>
          </section>
        ) : (
          <p className="erro" role="alert">
            {erro.includes('não encontrad') || erro.includes('inválid') ? 'Nenhum certificado com este código.' : erro || 'Nenhum certificado com este código.'}
          </p>
        )
      )}
    </main>
  );
}
