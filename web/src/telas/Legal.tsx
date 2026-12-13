import { useSessao } from '../sessao';

/**
 * Termos de uso e política de privacidade (LGPD). O texto usa a config do criador
 * (nome da escola, responsável, garantia), então serve para qualquer cliente da plataforma.
 */
export function Termos() {
  const { config } = useSessao();
  const escola = config?.nome ?? 'a escola';
  const garantia = config?.garantia_dias ?? 7;
  return (
    <main className="pagina pagina-estreita documento">
      <h1>Termos de uso</h1>
      <p className="dica">Valem para quem usa o site de {escola} e para quem compra os cursos.</p>

      <h2>1. O que você compra</h2>
      <p>
        Uma licença <strong>pessoal e intransferível</strong> para assistir ao curso pelo tempo indicado na página de vendas. O conteúdo
        (vídeos, textos, receitas e materiais) continua sendo de {config?.criador || escola}.
      </p>

      <h2>2. Sua conta</h2>
      <p>
        A conta é só sua. É proibido compartilhar o login, gravar a tela, baixar ou redistribuir as aulas. Os vídeos têm marca d'água
        com dados da conta: se um conteúdo vazar, sabemos de onde veio. Compartilhamento ou vazamento leva à suspensão do acesso,
        sem reembolso, e pode gerar responsabilização pela Lei 9.610/98 (direitos autorais).
      </p>
      <p>Para proteger sua conta, ela fica conectada em no máximo 3 aparelhos e reproduz um vídeo por vez.</p>

      <h2>3. Pagamento e garantia</h2>
      <p>
        O pagamento é processado pelo Mercado Pago. O acesso é liberado quando o pagamento é aprovado. Você tem{' '}
        <strong>{garantia} dias</strong> a partir da compra para pedir o reembolso integral, sem justificativa (Código de Defesa do
        Consumidor, art. 49), em <em>Minha conta → Minhas compras</em>. Com o reembolso o acesso ao curso termina.
      </p>

      <h2>4. Comunidade</h2>
      <p>
        Comentários, posts e fotos são seus, e você nos autoriza a exibi-los dentro da plataforma. Não publique conteúdo ofensivo,
        propaganda, dados de outras pessoas ou material de terceiros. A equipe pode remover publicações e suspender contas que
        desrespeitem estas regras.
      </p>

      <h2>5. Mudanças</h2>
      <p>Se estes termos mudarem, avisamos na plataforma. Continuar usando o site depois do aviso significa aceitar a nova versão.</p>
    </main>
  );
}

export function Privacidade() {
  const { config } = useSessao();
  const escola = config?.nome ?? 'a escola';
  return (
    <main className="pagina pagina-estreita documento">
      <h1>Política de privacidade</h1>
      <p className="dica">Como {escola} trata os seus dados, conforme a Lei Geral de Proteção de Dados (Lei 13.709/18).</p>

      <h2>Quais dados guardamos e por quê</h2>
      <ul>
        <li>
          <strong>Nome e e-mail</strong>: para criar a sua conta, liberar o curso e mandar avisos sobre ela (execução do contrato).
        </li>
        <li>
          <strong>Senha</strong>: guardada só como hash (scrypt). Nem a equipe consegue lê-la.
        </li>
        <li>
          <strong>IP e aparelho de cada acesso</strong>: para proteger a conta contra invasão e compartilhamento (legítimo interesse).
        </li>
        <li>
          <strong>Progresso, anotações, avaliações, comentários e pontos</strong>: para o curso funcionar (continuar de onde parou,
          ranking, certificado).
        </li>
        <li>
          <strong>Pedidos</strong>: valor, data e forma de pagamento, guardados pelo prazo da lei fiscal. Os dados do cartão ficam só
          no Mercado Pago; nós nunca os recebemos.
        </li>
      </ul>

      <h2>Cookies</h2>
      <p>Usamos um único cookie, o de sessão, que mantém você conectado. Não há cookies de propaganda nem de rastreamento.</p>

      <h2>Com quem compartilhamos</h2>
      <p>
        Só com quem faz o serviço funcionar: o Mercado Pago (pagamento), o serviço de e-mail (avisos da conta) e a hospedagem. Não
        vendemos nem alugamos dados.
      </p>

      <h2>Seus direitos</h2>
      <p>
        Em <em>Minha conta</em> você pode <strong>baixar todos os seus dados</strong> (arquivo JSON) e <strong>excluir a sua conta</strong>.
        Ao excluir, apagamos as anotações, pontos e avaliações, tiramos seu nome dos comentários e encerramos os acessos. Os pedidos
        ficam guardados sem ligação com a conta, como exige a lei fiscal.
      </p>
      {config?.instagram && (
        <p>
          Dúvidas sobre os seus dados: fale com {config.criador || escola} pelo Instagram{' '}
          <a href={`https://instagram.com/${config.instagram}`} target="_blank" rel="noreferrer">
            @{config.instagram}
          </a>
          .
        </p>
      )}
    </main>
  );
}
